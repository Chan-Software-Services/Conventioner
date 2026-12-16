"""The MCP endpoint of the connector, built on its first request (T847).

``/mcp`` is the official MCP SDK, an ASGI application, served on ordinary Flask routes through
``a2wsgi``'s bridge: the Vercel entry stays WSGI, so every other route is served as before, and only
the two connector paths cross the bridge.
The SDK and the bridge cost about half a second of CPU to import, so nothing here imports them until
``get()`` first builds the connector, under a lock: a cold start of any other route pays nothing, and
``import app`` imports no ``mcp`` module.

The SDK runs stateless and answers JSON, so no session lives in memory and any instance answers any
call.
Its session manager must be entered once, on an event loop that stays alive, so the connector starts a
loop thread that holds it open and waits for it to say it is up; a start that fails answers 503 and
leaves the next request to build again.

Before the SDK sees a ``tools/call``, ``ask`` challenges it here: a write tool without the
``markets:write`` scope gets ``403 insufficient_scope`` (so the client asks the organizer to allow
changes), and each call is counted against its connection's limit.
The bearer is therefore read twice, here and by the SDK's verifier; a request this cannot place is
handed over as it is, for the SDK to refuse with its own 401.
"""
import asyncio
import io
import json
import threading
from concurrent.futures import Future
from dataclasses import dataclass
from typing import Any, Dict, List, Optional
from urllib.parse import urlsplit

from flask import Response, jsonify, request

import sign_in_limits
from connected_apps import config, guide, tools
from connected_apps import store as ConnectedApps

START_SECONDS = 5
STARTING_SENTENCE = "The connector is starting. Try again."
TOO_MANY_CALLS = "Too many requests from this app. Try again in {wait}."
RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource/mcp"


class ConnectorStarting(Exception):
    """The connector's event loop did not come up in time, or failed to."""


@dataclass
class Connector:
    bridge: Any
    loop: asyncio.AbstractEventLoop


_lock = threading.Lock()
_connector: Optional[Connector] = None


def get() -> Connector:
    """The connector, built by the first caller while any other waits; raises ``ConnectorStarting``."""
    global _connector
    if _connector is not None:
        return _connector
    with _lock:
        if _connector is None:
            _connector = _build()
    return _connector


def _build() -> Connector:
    from a2wsgi import ASGIMiddleware
    from mcp.server import MCPServer
    from mcp.server.mcpserver.prompts import Prompt
    from mcp.server.auth.settings import AuthSettings
    from mcp.server.transport_security import TransportSecuritySettings

    server = MCPServer(
        "conventioner", instructions=guide.INSTRUCTIONS,
        auth=AuthSettings(
            issuer_url=config.issuer(), resource_server_url=config.resource(),
            required_scopes=[config.READ_SCOPE], validate_token_resource=True),
        token_verifier=_verifier())
    for tool in tools.TOOLS:
        _register(server, tool)
    server.add_prompt(Prompt.from_function(
        guide.set_up_a_market, name=guide.PROMPT_NAME, description=guide.PROMPT_DESCRIPTION))
    asgi = server.streamable_http_app(
        stateless_http=True, json_response=True, streamable_http_path="/mcp",
        transport_security=TransportSecuritySettings(
            allowed_hosts=[urlsplit(config.resource()).netloc], allowed_origins=[]))
    loop = asyncio.new_event_loop()
    threading.Thread(target=loop.run_forever, name="connector-loop", daemon=True).start()
    up: Future = Future()
    asyncio.run_coroutine_threadsafe(_hold_open(server, up), loop)
    try:
        up.result(timeout=START_SECONDS)
    except Exception as failure:
        loop.call_soon_threadsafe(loop.stop)
        raise ConnectorStarting(STARTING_SENTENCE) from failure
    return Connector(ASGIMiddleware(asgi, loop=loop), loop)


async def _hold_open(server, up: Future) -> None:
    """Enter the SDK's session manager and stay in it, saying whether it came up."""
    try:
        async with server.session_manager.run():
            up.set_result(True)
            await asyncio.Event().wait()
    except BaseException as failure:
        if not up.done():
            up.set_exception(failure)
        raise


def _verifier():
    from mcp.server.auth.provider import AccessToken

    class Verifier:
        async def verify_token(self, token: str) -> Optional[AccessToken]:
            connection = await asyncio.to_thread(ConnectedApps.check, token)
            if connection is None:
                return None
            return AccessToken(
                token=token, client_id=connection["client_id"], scopes=connection["scopes"],
                resource=connection["resource"], subject=connection["user_id"],
                claims={
                    "connection_id": connection["connection_id"],
                    "client_name": connection["client_name"]})

    return Verifier()


def _register(server, tool: tools.Tool) -> None:
    from mcp.server.auth.middleware.auth_context import get_access_token
    from mcp.types import ToolAnnotations

    def connection() -> Dict[str, Any]:
        token = get_access_token()
        assert token is not None and token.claims is not None
        return {
            "connection_id": token.claims["connection_id"], "user_id": token.subject,
            "client_id": token.client_id, "client_name": token.claims["client_name"]}

    annotations = ToolAnnotations(
        read_only_hint=tool.read_only, open_world_hint=False,
        destructive_hint=None if tool.read_only else tool.destructive,
        idempotent_hint=None if tool.read_only else tool.idempotent)
    server.add_tool(
        tools.as_a_result(tool, connection), name=tool.name, description=tool.description,
        annotations=annotations, structured_output=False)


def _tool_calls() -> List[Dict[str, Any]]:
    """Each ``tools/call`` of this request, as ``{"name", "id"}``: from the body, else the
    ``Mcp-Method`` and ``Mcp-Name`` headers of protocol 2026-07-28."""
    data = request.get_data()
    request.environ["wsgi.input"] = io.BytesIO(data)
    try:
        body = json.loads(data)
    except ValueError:
        body = None
    messages = body if isinstance(body, list) else [body]
    calls = []
    for message in messages:
        if not isinstance(message, dict) or message.get("method") != "tools/call":
            continue
        params = message.get("params")
        name = params.get("name") if isinstance(params, dict) else None
        calls.append({"name": name, "id": message.get("id")})
    if not calls and request.headers.get("Mcp-Method") == "tools/call":
        calls.append({"name": request.headers.get("Mcp-Name"), "id": None})
    return calls


def _bearer() -> Optional[str]:
    header = request.headers.get("Authorization", "")
    scheme, _, token = header.partition(" ")
    return token.strip() if scheme.lower() == "bearer" and token.strip() else None


def _challenge(calls: List[Dict[str, Any]]) -> Optional[Response]:
    """The answer to a ``tools/call`` this refuses before the SDK, or None to hand it over."""
    token = _bearer()
    connection = ConnectedApps.check(token) if token else None
    if connection is None or connection["resource"] != config.resource():
        return None
    for call in calls:
        tool = tools.tool_named(call["name"])
        if tool is not None and tool.writes and config.WRITE_SCOPE not in connection["scopes"]:
            response = jsonify({
                "error": "insufficient_scope",
                "error_description": "Changing a market needs the markets:write scope."})
            response.status_code = 403
            response.headers["WWW-Authenticate"] = (
                f'Bearer error="insufficient_scope", '
                f'scope="{config.READ_SCOPE} {config.WRITE_SCOPE}", '
                f'resource_metadata="{config.endpoint(RESOURCE_METADATA_PATH)}"')
            return response
    for call in calls:
        retry_after = sign_in_limits.count_attempt(
            sign_in_limits.CONNECT_CALLS_PER_CONNECTION, connection["connection_id"])
        if retry_after is not None:
            sentence = TOO_MANY_CALLS.format(wait=sign_in_limits.wait_in_words(retry_after))
            response = jsonify({
                "jsonrpc": "2.0", "id": call["id"], "error": {"code": -32000, "message": sentence}})
            response.headers["Retry-After"] = str(retry_after)
            return response
    return None


def metadata() -> Response:
    """The protected resource's metadata (RFC 9728): this resource, its authorization server and the
    scopes it names.

    Served here and not by the SDK, which names the scopes it *requires* of every request; the
    resource requires only ``markets:read`` and names ``markets:write`` too, so an app asks for both.
    Nothing of it needs the connector built.
    """
    return jsonify({
        "resource": config.resource(),
        "authorization_servers": [config.issuer()],
        "scopes_supported": list(config.RESOURCE_SCOPES),
        "bearer_methods_supported": ["header"],
    })


def ask() -> Response:
    """Answer a request to ``/mcp`` or its metadata: the SDK's, after this's challenges."""
    try:
        connector = get()
    except ConnectorStarting:
        response = jsonify({"error": STARTING_SENTENCE})
        response.status_code = 503
        return response
    if request.method == "POST":
        calls = _tool_calls()
        if calls:
            refused = _challenge(calls)
            if refused is not None:
                return refused
    return Response.from_app(connector.bridge, request.environ)
