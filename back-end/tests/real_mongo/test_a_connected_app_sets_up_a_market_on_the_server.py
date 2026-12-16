"""A connected app signs in and sets up a market, end to end, on a real server (T847, ticket 11).

The app is served on a loopback port, as an AI app meets it, and the MCP SDK's own client does what
Claude or ChatGPT does: it finds the authorization server, registers by the client's document (a
fake fetch answers for its address), sends the organizer to the consent page, takes the code back
and lists the tools.
The test stands in for the organizer's browser only at the consent page: the signed-in organizer
follows the authorize redirect and allows the request, the way the consent page's buttons do.
Then the app sets a market up through the tools, from creating it to opening applications, and the
market is in Applications and the history holds each change under the organizer, with the app.

The same file proves a second organizer's connection reaches nothing of the first's, and a
connection that was not allowed to make changes is refused on every write tool.
"""
import asyncio
import json
import threading
from urllib.parse import parse_qsl, urlsplit

import httpx2
import pytest
from werkzeug.serving import make_server

from conftest import STUBBED_MODULES
from connected_apps import client_documents, config, connector, tools
from utils.deployment import INSECURE_LOCAL_DEV_VAR, PLATFORM_SIGNALS
from utils.email import FRONTEND_URL_VAR

FRONTEND_URL = "https://app.example.test"
CLIENT_ID = "https://client.example.test/client.json"
THE_APP = "Claude"
THE_PAGE = "on the market's page"
FIRST = "fixture-first-organizer@example.com"
SECOND = "fixture-second-organizer@example.com"
ORG = "org-first"

SAT, SUN = "2099-08-01", "2099-08-02"
THE_PLAN = {
    "market_dates": [{"date": SAT}, {"date": SUN}],
    "tiers": [{"id": 0, "name": "Gold"}],
    "locations": [{"name": "Hall"}],
    "sections": [
        {"name": "Front", "count": 4, "location": {"name": "Hall"}, "tier": {"id": 0, "name": "Gold"}},
        {"name": "Back", "count": 6, "location": {"name": "Hall"}, "tier": {"id": 0, "name": "Gold"}},
    ],
}
THE_TABLE_TYPES = [{"id": "type-1", "name": "Standard", "widthMm": 1800, "depthMm": 750}]
THE_QUESTIONS = [
    {"key": "booth", "label": "What will you sell?", "type": "text", "required": True,
     "options": [], "order": 0}]

READ_TOOLS = ("list_markets", "list_organizations")
READS_OF_A_MARKET = ("get_market_setup", "get_application_form", "get_market_counts")
WRITES = {
    "create_market": {"organization_id": ORG, "name": "Someone's Fair", "how_vendors_apply": THE_PAGE},
    "rename_market": {"name": "Renamed Fair"},
    "save_market_plan": {"plan_revision": 0, **THE_PLAN},
    "choose_how_vendors_apply": {"plan_revision": 0, "how_vendors_apply": THE_PAGE},
    "save_table_types": {"table_types": THE_TABLE_TYPES},
    "save_application_form": {"form_revision": 0, "questions": [], "unasked_essentials": []},
    "save_review_highlights": {"keys": [], "nothing_leads_the_card": True},
    "save_automatic_rejections": {"rules": [], "no_automatic_rejections": True},
    "open_applications": {},
}


@pytest.fixture
def the_app_served(boot_indexes, signed_in, connected_apps_held, monkeypatch, real_db):
    """The app on a loopback port with the connector on, and two organizers on the real server; the
    first owns an organization. Returns the address the app is served at."""
    import app as app_module

    for signal in PLATFORM_SIGNALS:
        monkeypatch.delenv(signal, raising=False)
    server = make_server("127.0.0.1", 0, app_module.app, threaded=True)
    address = f"http://127.0.0.1:{server.server_port}"
    monkeypatch.setenv(INSECURE_LOCAL_DEV_VAR, "true")
    monkeypatch.setenv("API_URL", address)
    monkeypatch.setenv(FRONTEND_URL_VAR, FRONTEND_URL)
    monkeypatch.setattr(connector, "_connector", None)
    redirect_uri = f"{address}/callback"

    def the_client_document(client_id):
        assert client_id == CLIENT_ID
        document = {"client_id": CLIENT_ID, "client_name": THE_APP, "redirect_uris": [redirect_uri],
                    "token_endpoint_auth_method": "none",
                    "grant_types": ["authorization_code", "refresh_token"],
                    "response_types": ["code"]}
        return json.dumps(document).encode(), {"cache-control": ["max-age=600"]}

    monkeypatch.setattr(client_documents, "_fetch", the_client_document)

    first, second = signed_in(FIRST), signed_in(SECOND)
    real_db["organizations"].insert_one({
        "id": ORG, "name": "First Organizers", "people": {first.account_id: "owner"},
        "markets": [], "theme": None,
        "approval": {"at": "2026-01-01T00:00:00Z", "by": None, "via": "operator"}})

    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield TheServedApp(address, redirect_uri, first, second, connected_apps_held[0])
    server.shutdown()
    thread.join(timeout=5)
    built = connector._connector
    if built is not None and built.loop is not None:
        built.loop.call_soon_threadsafe(built.loop.stop)


class TheServedApp:
    def __init__(self, address, redirect_uri, first, second, connections):
        self.address, self.redirect_uri = address, redirect_uri
        self.first, self.second, self.connections = first, second, connections


class AConnectedApp:
    """One connection the SDK client makes as an organizer allows it: what the browser does at the
    consent page is ``allow``, and the tools are called through ``tool``."""

    def __init__(self, served, organizer, changes=True):
        self.served, self.organizer, self.changes = served, organizer, changes
        self.refused_at_the_consent_page = None

    async def _redirect(self, authorization_url):
        self._authorize = authorization_url

    async def _callback(self):
        from mcp.shared.auth import AuthorizationCodeResult

        authorize = urlsplit(self._authorize)
        asked = self.organizer.get(f"{authorize.path}?{authorize.query}")
        assert asked.status_code == 302, asked.get_data(as_text=True)
        consent_page = urlsplit(asked.headers["Location"])
        assert consent_page.path.startswith("/connect/"), consent_page
        request_id = consent_page.path.rsplit("/", 1)[1]
        allowed = self.organizer.post(
            f"/oauth/requests/{request_id}/allow", json={"changes": self.changes})
        assert allowed.status_code == 200, allowed.get_data(as_text=True)
        back = dict(parse_qsl(urlsplit(allowed.get_json()["redirect"]).query))
        return AuthorizationCodeResult(code=back["code"], state=back["state"], iss=back.get("iss"))

    def _provider(self):
        from mcp.client.auth import OAuthClientProvider, TokenStorage
        from mcp.shared.auth import OAuthClientInformationFull, OAuthClientMetadata, OAuthToken

        class Held(TokenStorage):
            tokens = client_info = None

            async def get_tokens(self):
                return self.tokens

            async def set_tokens(self, tokens: OAuthToken):
                self.tokens = tokens

            async def get_client_info(self):
                return self.client_info

            async def set_client_info(self, client_info: OAuthClientInformationFull):
                self.client_info = client_info

        scope = "markets:read markets:write" if self.changes else "markets:read"
        metadata = OAuthClientMetadata(
            client_name=THE_APP, redirect_uris=[self.served.redirect_uri],
            grant_types=["authorization_code", "refresh_token"], response_types=["code"],
            token_endpoint_auth_method="none", scope=scope)
        self.storage = Held()
        return OAuthClientProvider(
            server_url=f"{self.served.address}/mcp", client_metadata=metadata, storage=self.storage,
            redirect_handler=self._redirect, callback_handler=self._callback,
            client_metadata_url=CLIENT_ID)

    def run(self, steps):
        """Run ``steps(client)``, an async function, on a client signed in through the whole flow."""
        from mcp.client import Client
        from mcp.client.streamable_http import streamable_http_client

        async def go():
            async with httpx2.AsyncClient(auth=self._provider(), follow_redirects=False) as http:
                transport = streamable_http_client(f"{self.served.address}/mcp", http_client=http)
                async with Client(transport) as client:
                    return await steps(client)

        return asyncio.run(go())


def said(result):
    """What a tool answered, as JSON; a refusal fails the test with its sentence."""
    (block,) = result.content
    assert not result.is_error, block.text
    return json.loads(block.text)


@pytest.mark.skipif(bool(STUBBED_MODULES), reason="needs the real back-end dependencies")
class TestAConnectedAppSetsUpAMarket:
    def test_the_app_signs_in_and_sets_a_market_up_to_open_applications(
            self, the_app_served, real_db, market_records):
        served = the_app_served
        app_run = AConnectedApp(served, served.first)

        async def steps(client):
            listed = await client.list_tools()
            assert [t.name for t in listed.tools] == [t.name for t in tools.TOOLS]
            assert said(await client.call_tool("list_markets", {})) == {"markets": []}
            made = said(await client.call_tool("create_market", {
                "organization_id": ORG, "name": "Connector Check", "how_vendors_apply": THE_PAGE}))
            market_id = made["marketId"]
            assert made["phase"] == "Draft"

            async def setup():
                return said(await client.call_tool("get_market_setup", {"market_id": market_id}))

            said(await client.call_tool("choose_how_vendors_apply", {
                "market_id": market_id, "plan_revision": made["planRevision"],
                "how_vendors_apply": THE_PAGE}))
            now = await setup()
            saved = said(await client.call_tool("save_market_plan", {
                "market_id": market_id, "plan_revision": now["planRevision"], **THE_PLAN}))
            assert [s["name"] for s in saved["plan"]["sections"]] == ["Front", "Back"]
            said(await client.call_tool("save_table_types", {
                "market_id": market_id, "table_types": THE_TABLE_TYPES}))
            now = await setup()
            form = said(await client.call_tool("save_application_form", {
                "market_id": market_id, "form_revision": now["formRevision"],
                "questions": THE_QUESTIONS, "unasked_essentials": []}))
            assert [q["key"] for q in form["questions"]] == ["booth"]
            said(await client.call_tool("save_review_highlights", {
                "market_id": market_id, "keys": [], "nothing_leads_the_card": True}))
            said(await client.call_tool("save_automatic_rejections", {
                "market_id": market_id, "rules": [], "no_automatic_rejections": True}))
            ready = await setup()
            assert ready["whatIsLeft"] == [], ready["whatIsLeft"]
            opened = said(await client.call_tool("open_applications", {"market_id": market_id}))
            assert opened["phase"] == "Applications"
            return market_id, said(await client.call_tool("list_markets", {}))["markets"]

        market_id, listed = app_run.run(steps)

        assert [market["id"] for market in listed] == [market_id]
        stored = real_db["markets"].find_one({"id": market_id}, {"_id": 0})
        assert stored["phase"] == "applications"
        assert stored["roles"] == {served.first.account_id: "owner"}
        assert market_id in real_db["organizations"].find_one({"id": ORG})["markets"]

        connection = served.connections.find_one({"user_id": served.first.account_id})
        via = {"app": THE_APP, "connection": connection["_id"]}
        kinds = [(entry["action"], entry.get("kind")) for entry in
                 market_records.history.find({"market_id": market_id}, {"_id": 0}).sort("at", 1)]
        assert kinds == [
            ("change-setup", "plan"), ("change-setup", "plan"), ("change-setup", "table_types"),
            ("change-form", "form"), ("change-form", "review_highlights"),
            ("change-form", "rejection_rules"), ("move-phase", None)]
        for entry in market_records.history.find({"market_id": market_id}):
            assert entry["actor"] == FIRST
            assert entry["via"] == via
        [made] = market_records.history.find({"organization_id": ORG, "action": "create-market"})
        assert (made["actor"], made["via"]) == (FIRST, via)

    def test_a_second_organizers_connection_reaches_nothing_of_the_firsts(
            self, the_app_served, real_db):
        served = the_app_served
        mine = AConnectedApp(served, served.first)

        async def first_sets_up(client):
            made = said(await client.call_tool("create_market", {
                "organization_id": ORG, "name": "Private Fair", "how_vendors_apply": THE_PAGE}))
            return made["marketId"]

        market_id = mine.run(first_sets_up)
        before = real_db["markets"].find_one({"id": market_id}, {"_id": 0})
        arguments = {name: {"market_id": market_id, **extra} for name, extra in WRITES.items()
                     if name != "create_market"}
        arguments["create_market"] = WRITES["create_market"]
        arguments.update({name: {"market_id": market_id} for name in READS_OF_A_MARKET})

        async def second_tries(client):
            return {"list": said(await client.call_tool("list_markets", {})),
                    "organizations": said(await client.call_tool("list_organizations", {})),
                    "answers": {name: await client.call_tool(name, args)
                                for name, args in arguments.items()}}

        theirs = AConnectedApp(served, served.second).run(second_tries)

        assert theirs["list"] == {"markets": []} and theirs["organizations"] == {"organizations": []}
        for name, result in theirs["answers"].items():
            assert result.is_error, name
        # The tool says what the app says to that person on that route, and nothing of the market.
        for name, result in theirs["answers"].items():
            (block,) = result.content
            assert "Private Fair" not in block.text, name
        assert real_db["markets"].find_one({"id": market_id}, {"_id": 0}) == before

        def as_the_app_refuses(path, method="get", **body):
            sent = getattr(served.second, method)(path, **({"json": body} if body else {}))
            return sent.get_json()["error"]

        market = f"/markets/{market_id}"
        first_asked = {
            "get_market_setup": ("get", market, {}),
            "get_application_form": ("get", f"{market}/application-form", {}),
            "get_market_counts": ("get", f"{market}/stats", {}),
            "rename_market": ("put", f"{market}/name", {"name": "Renamed Fair"}),
            "save_market_plan": ("get", market, {}),
            "choose_how_vendors_apply": ("get", market, {}),
            "save_table_types": ("put", f"{market}/table-types", {"tableTypes": THE_TABLE_TYPES}),
            "save_application_form": (
                "put", f"{market}/application-form",
                {"fields": [], "unaskedEssentials": [], "formRevision": 0}),
            "save_review_highlights": (
                "put", f"{market}/review-highlights", {"keys": [], "nothingLeadsTheCard": True}),
            "save_automatic_rejections": (
                "put", f"{market}/rejection-rules", {"rules": [], "noAutomaticRejections": True}),
            "open_applications": ("post", f"{market}/transition", {"toPhase": "applications"}),
            "create_market": ("post", "/markets", {
                "name": "Someone's Fair", "organizationId": ORG, "intakeMode": "form",
                "creationDate": "2099-01-01T00:00:00+00:00"}),
        }
        assert set(first_asked) == set(theirs["answers"])
        for name, (method, path, body) in first_asked.items():
            assert theirs["answers"][name].content[0].text == as_the_app_refuses(
                path, method, **body), name

    def test_a_connection_that_may_not_change_anything_is_refused_on_every_write_tool(
            self, the_app_served, real_db):
        served = the_app_served

        async def steps(client):
            return [await client.call_tool("list_markets", {}),
                    await client.call_tool("list_organizations", {})]

        read_only = AConnectedApp(served, served.first, changes=False)
        reads = read_only.run(steps)

        assert [r.is_error for r in reads] == [False, False]
        the_connection = served.connections.find_one({})
        assert config.READ_SCOPE in the_connection["scopes"]
        assert config.WRITE_SCOPE not in the_connection["scopes"]
        write_tools = [tool.name for tool in tools.TOOLS if not tool.read_only]
        assert write_tools == list(WRITES)

        token = read_only.storage.tokens.access_token
        for name in write_tools:
            body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                    "params": {"name": name, "arguments": {"market_id": "any-market", **WRITES[name]}}}
            answer = httpx2.post(
                f"{served.address}/mcp", json=body, headers={
                    "Authorization": f"Bearer {token}", "MCP-Protocol-Version": "2025-06-18",
                    "Accept": "application/json, text/event-stream"})
            assert answer.status_code == 403, (name, answer.text)
            assert answer.json()["error"] == "insufficient_scope", name
            assert config.WRITE_SCOPE in answer.headers["WWW-Authenticate"], name
        assert real_db["markets"].count_documents({}) == 0
