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
    return jsonify({"error": config.OFF_SENTENCE}), 404


@connected_apps_bp.route(METADATA_PATH, methods=["GET"])
def authorization_server_metadata():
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


CODE_CHALLENGE = re.compile(r"[A-Za-z0-9\-._~]{43,128}")

TOO_MANY = "Too many connection requests. Try again in {wait}."

UNSUPPORTED_RESPONSE_TYPE = "Only the authorization code flow is supported."
BAD_CHALLENGE = "A code challenge of method S256 is required."
NO_RESOURCE = "The resource the app wants a token for is required."
WRONG_RESOURCE = "This server only issues tokens for its own MCP resource."


def _refused(reason: str):
    return redirect(f"{frontend_url()}/connect/refused?reason={reason}", code=302)


def _back_with(error: str, description: str, redirect_uri: str, state):
    return redirect(consent.error_redirect(redirect_uri, state, error, description), code=302)


@connected_apps_bp.route("/oauth/authorize", methods=["GET"])
def authorize():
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
    if not config.enabled():
        return off_response()
    address = consent.deny(request_id)
    if address is None:
        return _ended()
    return jsonify({"redirect": address})


TOKEN_FORM_ONLY = "The request must be form-encoded (application/x-www-form-urlencoded)."
INVALID_CODE = "The code is not valid, or does not match this request."


def _oauth_error(error: str, description: str, status: int = 400):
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
    if not config.enabled():
        return off_response()
    if not _is_form():
        return _oauth_error("invalid_request", TOKEN_FORM_ONLY)
    ConnectedApps.revoke(request.form.get("token"), request.form.get("client_id"))
    return jsonify({})


@connected_apps_bp.route("/connected-apps", methods=["GET"])
@login_required
def list_connected_apps():
    if not config.enabled():
        return off_response()
    return jsonify(ConnectedApps.listing(current_user.id))


@connected_apps_bp.route("/connected-apps/<connection_id>", methods=["DELETE"])
@login_required
def disconnect_app(connection_id):
    if not config.enabled():
        return off_response()
    if not ConnectedApps.end(connection_id, current_user.id):
        return jsonify({"error": "That app is not connected."}), 404
    return jsonify({"message": "Disconnected."})


@connected_apps_bp.route("/mcp", methods=["GET", "POST", "DELETE"])
def the_connector():
    if not config.enabled():
        return off_response()
    return connector.ask()


@connected_apps_bp.route("/.well-known/oauth-protected-resource/mcp", methods=["GET"])
def the_connector_metadata():
    if not config.enabled():
        return off_response()
    return connector.metadata()
