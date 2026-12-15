"""The routes of the connector's authorization server (T847).

This one answers what a client asks first: where to sign in and where to get a token
(RFC 8414). It needs no sign-in and asks for nothing, so a client that has never seen this server
can read it. While ``API_URL`` is unset the connector is off and it answers 404 with
``OFF_SENTENCE``, as every route of the connector does.
"""
from flask import Blueprint, jsonify

from connected_apps import config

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
