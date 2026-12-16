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

``POST /oauth/token`` is where the app exchanges its code, or its refresh token, for tokens
(``connected_apps.store``), and ``POST /oauth/revoke`` where it gives one back (RFC 7009). Both are
public, take only a form (``application/x-www-form-urlencoded``), and carry no cookie: the app is
told apart by what it holds. The token endpoint's grant answers and OAuth errors carry
``Cache-Control: no-store``, and it is counted per caller. ``GET /connected-apps`` and
``DELETE /connected-apps/<id>`` are the organizer's own list of what they connected, and Disconnect.

``/mcp`` and ``/.well-known/oauth-protected-resource/mcp`` are the connector itself
(``connected_apps.connector``): the MCP SDK served on ``/mcp``, and the resource's metadata. They are public too: the SDK answers an
app that holds no good token with a 401 naming that metadata, and the metadata is what a client reads
to find this authorization server.

While ``API_URL`` is unset the connector is off and every route answers 404 with ``OFF_SENTENCE``.
"""
import re

from flask import Blueprint, jsonify, redirect, request
from flask_login import current_user, login_required

import api.permissions as PermissionsApi
import sign_in_limits
from connected_apps import client_documents as ClientDocuments
from connected_apps import config, connector, consent
from connected_apps import store as ConnectedApps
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


TOKEN_FORM_ONLY = "The request must be form-encoded (application/x-www-form-urlencoded)."
INVALID_CODE = "The code is not valid, or does not match this request."


def _oauth_error(error: str, description: str, status: int = 400):
    """An OAuth error answer (RFC 6749 section 5.2): never cached, like the endpoint's token answers."""
    response = jsonify({"error": error, "error_description": description})
    response.status_code = status
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return response


def _is_form() -> bool:
    return request.mimetype == "application/x-www-form-urlencoded"


def _no_store(response):
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return response


def _exchange_code(form):
    code = form.get("code")
    redirect_uri = form.get("redirect_uri")
    client_id = form.get("client_id")
    verifier = form.get("code_verifier")
    resource = form.get("resource")
    missing = [name for name, value in (
        ("code", code), ("redirect_uri", redirect_uri), ("client_id", client_id),
        ("code_verifier", verifier), ("resource", resource)) if not value]
    if missing:
        return _oauth_error("invalid_request", f"Missing parameter: {missing[0]}.")
    asked = consent.redeem(
        code, client_id=client_id, redirect_uri=redirect_uri, resource=resource,
        code_verifier=verifier)
    if asked is None:
        # A code presented again ends the connection it made (RFC 6749 section 4.1.2).
        ConnectedApps.end_connection(consent.replayed(code))
        return _oauth_error("invalid_grant", INVALID_CODE)
    made = ConnectedApps.connect(asked)
    if made is None:
        return _oauth_error("invalid_grant", INVALID_CODE)
    connection_id, answer = made
    consent.connected(code, connection_id)
    return _no_store(jsonify(answer))


def _refresh(form):
    refresh_token = form.get("refresh_token")
    client_id = form.get("client_id")
    if not refresh_token or not client_id:
        return _oauth_error(
            "invalid_request", f"Missing parameter: {'refresh_token' if not refresh_token else 'client_id'}.")
    try:
        answer = ConnectedApps.rotate(refresh_token, client_id, form.get("scope"), form.get("resource"))
    except ConnectedApps.Refused as refused:
        return _oauth_error(refused.error, refused.description)
    return _no_store(jsonify(answer))


@connected_apps_bp.route("/oauth/token", methods=["POST"])
def token():
    """Exchange a code or a refresh token for tokens; see the module's docstring."""
    if not config.enabled():
        return off_response()
    too_many = sign_in_limits.too_many(
        sign_in_limits.count_attempt(
            sign_in_limits.CONNECT_TOKEN_PER_CALLER, sign_in_limits.caller()),
        TOO_MANY, key="error")
    if too_many is not None:
        return too_many
    if not _is_form():
        return _oauth_error("invalid_request", TOKEN_FORM_ONLY)
    form = request.form
    grant_type = form.get("grant_type")
    if grant_type == "authorization_code":
        return _exchange_code(form)
    if grant_type == "refresh_token":
        return _refresh(form)
    if not grant_type:
        return _oauth_error("invalid_request", "Missing parameter: grant_type.")
    return _oauth_error(
        "unsupported_grant_type", "Only authorization_code and refresh_token are supported.")


@connected_apps_bp.route("/oauth/revoke", methods=["POST"])
def revoke():
    """Give a token back (RFC 7009): always 200 with an empty object, whatever the token was."""
    if not config.enabled():
        return off_response()
    if not _is_form():
        return _oauth_error("invalid_request", TOKEN_FORM_ONLY)
    ConnectedApps.revoke(request.form.get("token"), request.form.get("client_id"))
    return jsonify({})


@connected_apps_bp.route("/connected-apps", methods=["GET"])
@login_required
def list_connected_apps():
    """What the signed-in organizer has connected, newest first."""
    if not config.enabled():
        return off_response()
    return jsonify(ConnectedApps.listing(current_user.id))


@connected_apps_bp.route("/connected-apps/<connection_id>", methods=["DELETE"])
@login_required
def disconnect_app(connection_id):
    """Disconnect one of the organizer's own connected apps; 404 for any other's."""
    if not config.enabled():
        return off_response()
    if not ConnectedApps.end(connection_id, current_user.id):
        return jsonify({"error": "That app is not connected."}), 404
    return jsonify({"message": "Disconnected."})


@connected_apps_bp.route("/mcp", methods=["GET", "POST", "DELETE"])
def the_connector():
    """The MCP endpoint: the SDK's, behind ``connector.ask``."""
    if not config.enabled():
        return off_response()
    return connector.ask()


@connected_apps_bp.route("/.well-known/oauth-protected-resource/mcp", methods=["GET"])
def the_connector_metadata():
    """The protected resource's metadata (RFC 9728), which an app finds from a 401's challenge."""
    if not config.enabled():
        return off_response()
    return connector.metadata()
