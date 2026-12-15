"""The routes of the connector's authorization server (T847).

The metadata answers what a client asks first: where to sign in and where to get a token
(RFC 8414). It needs no sign-in and asks for nothing, so a client that has never seen this server
can read it.

``GET /oauth/authorize`` is where an app sends the organizer's browser. It is public, counted per
caller, and trusts nothing the app says: a client document that cannot be read, or a ``redirect_uri``
it did not register, sends the browser to the front end's own ``/connect/refused`` and never to the
app; every later fault goes back to the (now trusted) redirect as an OAuth error. A good request is
kept (``connected_apps.consent``) and the browser goes on to the consent screen, ``/connect/<id>``.
The three routes under ``/oauth/requests/<request_id>`` are that screen's: they are signed in, and
the two writes ride the request-origin check.

While ``API_URL`` is unset the connector is off and every route answers 404 with ``OFF_SENTENCE``.
"""
import re

from flask import Blueprint, jsonify, redirect, request
from flask_login import current_user, login_required

import api.permissions as PermissionsApi
import sign_in_limits
from connected_apps import client_documents as ClientDocuments
from connected_apps import config, consent
from utils.email import frontend_url

connected_apps_bp = Blueprint("connected_apps", __name__)

METADATA_PATH = "/.well-known/oauth-authorization-server"


def off_response():
    """The answer of every route of the connector while it is off."""
    return jsonify({"error": config.OFF_SENTENCE}), 404


@connected_apps_bp.route(METADATA_PATH, methods=["GET"])
def authorization_server_metadata():
    """The authorization server's metadata, built from ``API_URL`` and nothing else."""
    issuer = config.issuer()
    if issuer is None:
        return off_response()
    response = jsonify({
        "issuer": issuer,
        "authorization_endpoint": config.endpoint("/oauth/authorize"),
        "token_endpoint": config.endpoint("/oauth/token"),
        "revocation_endpoint": config.endpoint("/oauth/revoke"),
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "revocation_endpoint_auth_methods_supported": ["none"],
        "scopes_supported": list(config.SCOPES),
        "client_id_metadata_document_supported": True,
        "authorization_response_iss_parameter_supported": True,
    })
    response.headers["Cache-Control"] = "public, max-age=300"
    return response


#: A PKCE challenge is 43 to 128 unreserved characters (RFC 7636): the S256 of a verifier is 43.
CODE_CHALLENGE = re.compile(r"[A-Za-z0-9\-._~]{43,128}")

TOO_MANY = "Too many connection requests. Try again in {wait}."

# What an app is told, never what it sent: an address it chose must not be echoed into a page.
UNSUPPORTED_RESPONSE_TYPE = "Only the authorization code flow is supported."
BAD_CHALLENGE = "A code challenge of method S256 is required."
NO_RESOURCE = "The resource the app wants a token for is required."
WRONG_RESOURCE = "This server only issues tokens for its own MCP resource."


def _refused(reason: str):
    """Send the browser to the front end's own page, never to the app (``reason``: client|redirect)."""
    return redirect(f"{frontend_url()}/connect/refused?reason={reason}", code=302)


def _back_with(error: str, description: str, redirect_uri: str, state):
    return redirect(consent.error_redirect(redirect_uri, state, error, description), code=302)


@connected_apps_bp.route("/oauth/authorize", methods=["GET"])
def authorize():
    """An app asks for the organizer's consent; see the module's docstring."""
    if not config.enabled():
        return off_response()
    too_many = sign_in_limits.too_many(
        sign_in_limits.count_attempt(
            sign_in_limits.CONNECT_AUTHORIZE_PER_CALLER, sign_in_limits.caller()),
        TOO_MANY, key="error")
    if too_many is not None:
        return too_many

    query = request.args
    client_id = query.get("client_id")
    try:
        document = ClientDocuments.read(client_id)
    except ClientDocuments.ClientDocumentRefused:
        return _refused("client")
    redirect_uri = query.get("redirect_uri")
    if not consent.redirect_matches(document["redirect_uris"], redirect_uri):
        return _refused("redirect")

    state = query.get("state")

    def back(error, description):
        return _back_with(error, description, redirect_uri, state)

    if query.get("response_type") != "code":
        return back("unsupported_response_type", UNSUPPORTED_RESPONSE_TYPE)
    challenge = query.get("code_challenge") or ""
    if not CODE_CHALLENGE.fullmatch(challenge) or query.get("code_challenge_method") != "S256":
        return back("invalid_request", BAD_CHALLENGE)
    resource = query.get("resource")
    if not resource:
        return back("invalid_request", NO_RESOURCE)
    if resource != config.resource():
        return back("invalid_target", WRONG_RESOURCE)

    request_id = consent.ask(
        client_id=client_id, client_name=document["client_name"], redirect_uri=redirect_uri,
        code_challenge=challenge, scopes=consent.normalise_scopes(query.get("scope")),
        state=state, resource=resource)
    return redirect(f"{frontend_url()}/connect/{request_id}", code=302)


def _ended():
    return jsonify({"error": consent.ENDED_SENTENCE}), 404


@connected_apps_bp.route("/oauth/requests/<request_id>", methods=["GET"])
@login_required
def read_request(request_id):
    """What the consent screen shows: the app, where it is from and returns to, and whom it acts as."""
    if not config.enabled():
        return off_response()
    asked = consent.read(request_id)
    if asked is None:
        return _ended()
    organizations = sorted(
        organization.name for organization in PermissionsApi.get_user_organizations(current_user.email))
    return jsonify({
        "clientName": asked["client_name"],
        "clientHost": consent.host_of(asked["client_id"]),
        "redirectHost": consent.host_of(asked["redirect_uri"]),
        "asksToChange": config.WRITE_SCOPE in asked["scopes"],
        "organizations": organizations,
    })


@connected_apps_bp.route("/oauth/requests/<request_id>/allow", methods=["POST"])
@login_required
def allow_request(request_id):
    """The organizer allows the app: the address to send the browser on to, with a code."""
    if not config.enabled():
        return off_response()
    body = request.get_json(silent=True)
    changes = isinstance(body, dict) and body.get("changes") is True
    address = consent.allow(
        request_id, changes=changes, user_id=current_user.id, login_id=current_user.login_id)
    if address is None:
        return _ended()
    return jsonify({"redirect": address})


@connected_apps_bp.route("/oauth/requests/<request_id>/deny", methods=["POST"])
@login_required
def deny_request(request_id):
    """The organizer cancels: the address to send the browser on to, with ``access_denied``."""
    if not config.enabled():
        return off_response()
    address = consent.deny(request_id)
    if address is None:
        return _ended()
    return jsonify({"redirect": address})
