"""What the connector answers at ``/mcp`` and what it refuses (T847, ticket 07).

An app that holds a token made through the connection store asks ``/mcp`` as the organizer: the SDK's
own client reads their markets, and a hand-made request of the older protocol is answered as JSON
too. Every request the token does not stand for is met with the challenge the spec gives: 401 with
``resource_metadata`` for no token, an expired one, one for another resource and one whose connection
ended; 403 ``insufficient_scope`` for a write tool without ``markets:write``; and the JSON-RPC error
with its sentence past the call limit. A request that carries an ``Origin`` is a browser's and gets
403, and the connector off is 404.
"""
import asyncio
import json
import threading
from datetime import timedelta

import httpx2
import pytest
from werkzeug.serving import make_server

from conftest import (
    FakeOrganizations, FakeSlugMarketsCollection, install_organizations,
    skip_without_real_dependencies, stored_market)

skip_without_real_dependencies()

import app as app_module
import api.markets as MarketsApi
import sign_in_limits
from connected_apps import config, connector, guide, tools
from connected_apps import store as Store
from connection_helpers import (
    API_URL, EMAIL, RESOURCE, account, connect, move_the_clock, organizer_fixture)

METADATA_URL = f"{API_URL}/.well-known/oauth-protected-resource/mcp"
JSON_ASKING = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}


@pytest.fixture(autouse=True)
def a_connector_of_this_test(monkeypatch):
    """Each test builds its own connector, and the one it built is stopped after it."""
    monkeypatch.setattr(connector, "_connector", None)
    yield
    built = connector._connector
    if built is not None and built.loop is not None:
        built.loop.call_soon_threadsafe(built.loop.stop)


@pytest.fixture
def organizer(monkeypatch):
    held = {EMAIL: account(EMAIL, "user-1", "login-1")}
    signed_in_as = organizer_fixture(monkeypatch, held)
    install_organizations(monkeypatch, FakeOrganizations())
    held_by_organizer = signed_in_as(EMAIL)
    monkeypatch.setattr(MarketsApi, "markets_collection", FakeSlugMarketsCollection([
        stored_market(id="market-1", _id="mongo-1", name="Spring Fair", roles={"user-1": "owner"}),
        stored_market(id="market-2", _id="mongo-2", name="Not Mine", roles={"someone": "owner"}),
    ]))
    held_by_organizer.users = signed_in_as.users
    return held_by_organizer


@pytest.fixture
def token(organizer):
    return connect(organizer, app_module.app.test_client())["access_token"]


@pytest.fixture
def client():
    return app_module.app.test_client()


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def rpc(method, params=None, request_id=1):
    return {"jsonrpc": "2.0", "id": request_id, "method": method, "params": params or {}}


def mcp(client, body, token=None, protocol="2025-06-18", **headers):
    """A POST to /mcp as a hand-made client of the older protocol makes it."""
    asked = {**JSON_ASKING, "MCP-Protocol-Version": protocol, **headers}
    if token is not None:
        asked.update(bearer(token))
    answer = client.post("/mcp", data=json.dumps(body), headers=asked, base_url=API_URL)
    answer.get_data()
    return answer


def calls_list_markets():
    return rpc("tools/call", {"name": "list_markets", "arguments": {}})


class TestTheSdkClientReadsTheMarkets:
    @pytest.fixture
    def loopback(self, organizer):
        """The app served on a loopback port, as a client of the protocol meets it."""
        server = make_server("127.0.0.1", 0, app_module.app, threaded=True)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        yield f"http://127.0.0.1:{server.server_port}"
        server.shutdown()
        thread.join(timeout=5)

    def _list(self, loopback, token):
        from mcp.client import Client
        from mcp.client.streamable_http import streamable_http_client

        async def run():
            headers = {**bearer(token), "Host": API_URL.removeprefix("https://")}
            async with httpx2.AsyncClient(headers=headers) as http:
                transport = streamable_http_client(f"{loopback}/mcp", http_client=http)
                async with Client(transport) as client:
                    return (
                        client.protocol_version, await client.list_tools(),
                        await client.call_tool("list_markets", {}))

        return asyncio.run(run())

    def test_list_markets_answers_the_organizers_markets_by_the_projection(self, loopback, token):
        protocol, listed, result = self._list(loopback, token)

        assert protocol == "2026-07-28"
        assert [tool.name for tool in listed.tools] == [
            "list_markets", "list_organizations", "get_market_setup", "get_application_form",
            "get_market_counts", "create_market", "rename_market", "save_market_plan",
            "choose_how_vendors_apply", "save_table_types", "save_application_form",
            "save_review_highlights", "save_automatic_rejections", "open_applications"]
        assert not result.is_error
        (text,) = [block.text for block in result.content]
        assert json.loads(text) == {"markets": [{
            "id": "market-1", "name": "Spring Fair", "organization": None,
            "phase": "draft", "marketDates": []}]}


class TestTheServerGuidesTheAi:
    def _answer(self, client, token, method, params=None):
        answer = mcp(client, rpc(method, params), token)
        assert answer.status_code == 200, answer.get_data(as_text=True)
        return answer.get_json()["result"]

    def test_the_instructions_are_served_at_discovery(self, client, token):
        result = self._answer(client, token, "initialize", {
            "protocolVersion": "2025-06-18", "capabilities": {},
            "clientInfo": {"name": "a-client", "version": "1"}})

        assert result["instructions"] == guide.INSTRUCTIONS
        assert "set_up_a_market" in result["instructions"]
        assert "planRevision or formRevision" in result["instructions"]

    def test_the_prompt_is_listed_with_an_optional_market(self, client, token):
        (prompt,) = self._answer(client, token, "prompts/list")["prompts"]

        assert prompt["name"] == "set_up_a_market"
        assert [(a["name"], a.get("required", False)) for a in prompt["arguments"]] == [
            ("market_id", False)]

    def test_the_prompt_walks_the_steps_in_the_apps_order(self, client, token):
        got = self._answer(client, token, "prompts/get", {"name": "set_up_a_market"})
        (message,) = got["messages"]
        text = message["content"]["text"]

        assert message["role"] == "user"
        order = [
            "list_organizations", "create_market", "choose_how_vendors_apply", "Dates", "Tiers",
            "Locations", "Sections", "Prices", "save_table_types", "Your questions",
            "save_review_highlights", "save_automatic_rejections", "whatIsLeft",
            "open_applications", "/markets/<id>/import"]
        places = [text.index(word) for word in order]
        assert places == sorted(places)
        assert "Help the organizer set up a market" in text

    def test_the_prompt_says_what_the_market_guide_says(self):
        import pathlib

        market_guide = (pathlib.Path(__file__).resolve().parents[2]
                        / "front-end/src/utils/marketGuide.ts").read_text()
        text = guide.set_up_a_market()

        for phrase in (
                "Your form asks only the essential questions so far. Add any of your own on Your "
                "questions, ${then} on Review setup.",
                "Plan the market and its application form, then open applications",
                "Plan the market, from your Google Form's responses or by hand, then import the "
                "responses"):
            assert phrase in market_guide, f"the market guide no longer says {phrase!r}"
        assert "Decide what reviewers read first" in (
            pathlib.Path(__file__).resolve().parents[1] / "guards.py").read_text()
        for step in ("Your questions", "Review setup"):
            assert step in market_guide and step in text
        assert "add any of the organizer's own on Your questions, then decide what reviewers read first on Review setup" in text
        assert "only the essential questions" not in text
        assert "A market whose vendors apply on its page is planned with its application form, then applications are opened" in text
        assert "planned from the form's responses or by hand, then the responses are imported" in text

    def test_the_prompt_names_the_market_it_is_given(self, client, token):
        got = self._answer(
            client, token, "prompts/get",
            {"name": "set_up_a_market", "arguments": {"market_id": "market-1"}})

        text = got["messages"][0]["content"]["text"]
        assert "market-1" in text
        assert "get_market_setup" in text


class TestAnOlderProtocolIsAnsweredAsJson:
    def test_initialize(self, client, token):
        answer = mcp(client, rpc("initialize", {
            "protocolVersion": "2025-06-18", "capabilities": {},
            "clientInfo": {"name": "an-older-client", "version": "1"}}), token)

        assert answer.status_code == 200, answer.get_data(as_text=True)
        assert answer.mimetype == "application/json"
        assert answer.get_json()["result"]["serverInfo"]["name"]

    def test_tools_list_names_every_row_of_the_table(self, client, token):
        answer = mcp(client, rpc("tools/list"), token)

        assert answer.status_code == 200, answer.get_data(as_text=True)
        assert answer.mimetype == "application/json"
        listed = answer.get_json()["result"]["tools"]
        assert [tool["name"] for tool in listed] == [tool.name for tool in tools.TOOLS]
        assert listed[0]["annotations"]["readOnlyHint"] is True

    def test_tools_list_says_which_calls_change_things_and_which_cannot_be_repeated(
            self, client, token):
        answer = mcp(client, rpc("tools/list"), token)

        annotations = {tool["name"]: tool["annotations"] for tool in answer.get_json()["result"]["tools"]}
        writes = [row.name for row in tools.TOOLS if not row.read_only]
        assert "open_applications" in writes
        assert all(annotations[name]["readOnlyHint"] is False for name in writes)
        assert annotations["open_applications"]["destructiveHint"] is True
        assert annotations["open_applications"]["idempotentHint"] is False
        assert annotations["save_application_form"]["idempotentHint"] is True

    def test_a_call_to_list_markets(self, client, token):
        answer = mcp(client, calls_list_markets(), token)

        assert answer.status_code == 200, answer.get_data(as_text=True)
        (block,) = answer.get_json()["result"]["content"]
        assert [m["name"] for m in json.loads(block["text"])["markets"]] == ["Spring Fair"]


def the_challenge(answer):
    """What a 401's ``WWW-Authenticate`` carries, by name."""
    header = answer.headers["WWW-Authenticate"]
    assert header.startswith("Bearer ")
    return dict(part.strip().split("=", 1) for part in header.removeprefix("Bearer ").split(", "))


class TestAnythingElseIsChallenged:
    def _challenged(self, answer):
        assert answer.status_code == 401, answer.get_data(as_text=True)
        assert the_challenge(answer)["resource_metadata"] == f'"{METADATA_URL}"'

    def test_no_token(self, client, token):
        self._challenged(mcp(client, calls_list_markets()))

    def test_a_token_that_is_not_one(self, client, token):
        self._challenged(mcp(client, calls_list_markets(), "not-a-token"))

    def test_an_expired_token(self, client, token, monkeypatch):
        move_the_clock(monkeypatch, timedelta(hours=2))

        self._challenged(mcp(client, calls_list_markets(), token))

    def test_a_token_for_another_resource(self, client, token):
        Store.connections_collection.update_one(
            {}, {"$set": {"resource": f"{API_URL}/somewhere-else"}})

        self._challenged(mcp(client, calls_list_markets(), token))

    def test_a_connection_that_ended(self, client, token, organizer):
        assert organizer.post("/logout-everywhere").status_code == 200

        self._challenged(mcp(client, calls_list_markets(), token))

    def test_a_login_id_that_changed(self, client, token, organizer):
        organizer.users.documents[0]["login_id"] = "login-2"

        self._challenged(mcp(client, calls_list_markets(), token))

    def test_a_challenge_without_a_body_too(self, client, token):
        answer = client.get("/mcp", base_url=API_URL)
        answer.get_data()

        self._challenged(answer)


class TestTheMetadata:
    def test_it_names_the_resource_its_authorization_server_and_its_scopes(
            self, client, organizer):
        answer = client.get("/.well-known/oauth-protected-resource/mcp", base_url=API_URL)

        assert answer.status_code == 200, answer.get_data(as_text=True)
        metadata = answer.get_json()
        assert metadata["resource"] == RESOURCE
        assert metadata["authorization_servers"] == [config.issuer()]
        assert metadata["scopes_supported"] == ["markets:read", "markets:write"]
        assert metadata["bearer_methods_supported"] == ["header"]


class TestAWriteToolNeedsTheWriteScope:
    @pytest.fixture
    def a_write_tool(self, monkeypatch):
        ran = []

        def change_a_market(app):
            ran.append(True)
            return {"changed": True}

        row = tools.Tool(
            name="change_a_market", description="Stands in for a tool that changes a market.",
            scope=config.WRITE_SCOPE, read_only=False, run=change_a_market,
            routes=(("PUT", "/markets/<market_id>"),))
        monkeypatch.setattr(tools, "TOOLS", (*tools.TOOLS, row))
        return ran

    def _call(self, client, token):
        return mcp(client, rpc("tools/call", {"name": "change_a_market", "arguments": {}}), token)

    def test_a_read_only_connection_gets_403_naming_both_scopes(
            self, organizer, client, a_write_tool):
        token = connect(organizer, app_module.app.test_client(), changes=False)["access_token"]

        answer = self._call(client, token)

        assert answer.status_code == 403, answer.get_data(as_text=True)
        challenge = the_challenge(answer)
        assert challenge["error"] == '"insufficient_scope"'
        assert challenge["scope"] == '"markets:read markets:write"'
        assert challenge["resource_metadata"] == f'"{METADATA_URL}"'
        assert a_write_tool == []

    def test_the_tool_refuses_again_when_the_challenge_misreads_the_body(
            self, organizer, client, a_write_tool, monkeypatch):
        token = connect(organizer, app_module.app.test_client(), changes=False)["access_token"]
        monkeypatch.setattr(connector, "_challenge", lambda calls: None)

        answer = self._call(client, token)

        assert answer.status_code == 200, answer.get_data(as_text=True)
        result = answer.get_json()["result"]
        assert result["isError"] is True
        assert result["content"][0]["text"] == "Changing a market needs the markets:write scope."
        assert a_write_tool == []

    def test_a_connection_that_may_change_reaches_the_tool(self, client, token, a_write_tool):
        answer = self._call(client, token)

        assert answer.status_code == 200, answer.get_data(as_text=True)
        assert a_write_tool == [True]


class TestTheCallLimit:
    def test_past_it_the_answer_is_the_json_rpc_error_with_its_sentence(
            self, client, token, monkeypatch):
        monkeypatch.setattr(
            sign_in_limits, "CONNECT_CALLS_PER_CONNECTION",
            sign_in_limits.SignInLimit(
                "connect:calls:connection", attempts=1, window=timedelta(minutes=10)))

        within = mcp(client, calls_list_markets(), token)
        past = mcp(client, calls_list_markets(), token)

        assert "error" not in within.get_json()
        assert past.status_code == 200
        error = past.get_json()["error"]
        assert error["message"].startswith("Too many requests from this app. Try again in ")
        assert past.get_json()["id"] == 1
        assert int(past.headers["Retry-After"]) > 0


class TestWhoMayAsk:
    def test_a_request_with_an_origin_gets_403(self, client, token):
        answer = mcp(client, calls_list_markets(), token, Origin="https://evil.example.test")

        assert answer.status_code == 403, answer.get_data(as_text=True)

    def test_the_connector_off_is_404(self, client, token, monkeypatch):
        monkeypatch.delenv("API_URL")

        answer = mcp(client, calls_list_markets(), token)
        metadata = client.get("/.well-known/oauth-protected-resource/mcp")
        metadata.get_data()

        assert answer.status_code == 404
        assert metadata.status_code == 404
