"""What the write tools' tests share: an organizer with a connected app, and markets of every kind a
write may meet (T847, ticket 09).

The organizer owns ``market-1`` (a draft with a plan); ``market-viewer`` is one they only view,
``market-editor`` one they may edit but not move, ``market-csv`` a draft that takes a Google Form's
responses, ``market-settled`` is past draft and ``market-archived`` is archived.
``call`` is a ``tools/call`` of ``/mcp``; ``answered`` and ``refused`` read its result.
"""
import copy
import json
from types import SimpleNamespace

import pytest

from conftest import (
    FakeOrganizations, FakeSlugMarketsCollection, install_organizations,
    skip_without_real_dependencies, stored_market)

skip_without_real_dependencies()

import app as app_module
import api.markets as MarketsApi
import api.organizations as OrgsApi
import market_write as MarketWrite
from connected_apps import connector
from connection_helpers import API_URL, EMAIL, account, connect, organizer_fixture
from datatypes import MarketPhase

JSON_ASKING = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}

SAT, SUN = "2099-08-01", "2099-08-02"
PLAN = {
    "priority": [{"id": 0, "target": None, "ordering": []}],
    "marketDates": [{"date": SAT}, {"date": SUN}],
    "tiers": [{"id": 0, "name": "Gold"}, {"id": 1, "name": "Silver"}],
    "locations": [{"name": "Hall"}],
    "sections": [
        {"name": "Front", "count": 4, "location": {"name": "Hall"},
         "tier": {"id": 0, "name": "Gold"}},
        {"name": "Back", "count": 6, "location": {"name": "Hall"},
         "tier": {"id": 1, "name": "Silver"}},
    ],
    "assignmentOptions": {},
    "floorplans": [],
}
TABLE_TYPES = [{"id": "type-1", "name": "Standard", "widthMm": 1800, "depthMm": 750}]
THE_APP = "Claude"


def a_market(market_id, phase=MarketPhase.DRAFT, roles=None, **overrides):
    fields = dict(
        id=market_id, _id=f"mongo-{market_id}", name=f"Fair {market_id}", intakeMode="form",
        roles=roles or {"user-1": "owner"}, setupObject=copy.deepcopy(PLAN),
        applicationForm={"fields": [], "essentialOptions": None, "unaskedEssentials": []},
        formRevision=3, planRevision=5, organizationId="org-1")
    fields.update(overrides)
    return stored_market(phase, **fields)


class MarketsThatStore(FakeSlugMarketsCollection):
    """The markets collection, which keeps what a creation inserts, as the server does."""

    def insert_one(self, document):
        self.docs.append({"_id": f"mongo-{document['id']}", **copy.deepcopy(document)})
        return SimpleNamespace(inserted_id="fake-id")

    def stored(self, market_id):
        return next(copy.deepcopy(doc) for doc in self.docs if doc["id"] == market_id)


@pytest.fixture(autouse=True)
def a_connector_of_this_test(monkeypatch):
    monkeypatch.setattr(connector, "_connector", None)
    yield
    built = connector._connector
    if built is not None and built.loop is not None:
        built.loop.call_soon_threadsafe(built.loop.stop)


@pytest.fixture
def organizations(monkeypatch):
    held = FakeOrganizations(
        {"_id": "mongo-org-1", "id": "org-1", "name": "Fixture Org",
         "people": {"user-1": "owner"}, "markets": ["market-1"]},
        {"_id": "mongo-org-2", "id": "org-2", "name": "Someone Else's",
         "people": {"user-9": "owner"}, "markets": []})
    install_organizations(monkeypatch, held)
    return held


@pytest.fixture
def markets(monkeypatch, organizations):
    held = MarketsThatStore([
        a_market("market-1"),
        a_market("market-viewer", roles={"user-9": "owner", "user-1": "viewer"}, organizationId="org-2"),
        a_market("market-editor", roles={"user-9": "owner", "user-1": "editor"}, organizationId="org-2"),
        a_market("market-csv", intakeMode="csv"),
        a_market("market-settled", MarketPhase.APPLICATIONS),
        a_market("market-archived", MarketPhase.ARCHIVED)])
    monkeypatch.setattr(MarketsApi, "markets_collection", held)
    monkeypatch.setattr(MarketWrite, "markets_collection", held)
    monkeypatch.setattr(OrgsApi, "markets_collection", SimpleNamespace(find=lambda *a, **k: []))
    return held


@pytest.fixture
def world(monkeypatch, applications, markets):
    held = {EMAIL: account(EMAIL, "user-1", "login-1")}
    signed_in_as = organizer_fixture(monkeypatch, held)
    return signed_in_as(EMAIL)


@pytest.fixture
def connection(world):
    return connect(world, app_module.app.test_client())


@pytest.fixture
def token(connection):
    return connection["access_token"]


@pytest.fixture
def client():
    return app_module.app.test_client()


def call(client, token, tool, **arguments):
    """A ``tools/call`` of ``/mcp``: the JSON-RPC result of the call."""
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
            "params": {"name": tool, "arguments": arguments}}
    answer = client.post(
        "/mcp", data=json.dumps(body), base_url=API_URL,
        headers={**JSON_ASKING, "MCP-Protocol-Version": "2025-06-18",
                 "Authorization": f"Bearer {token}"})
    answer.get_data()
    assert answer.status_code == 200, answer.get_data(as_text=True)
    return answer.get_json()["result"]


def answered(result):
    assert not result.get("isError"), result
    (block,) = result["content"]
    return json.loads(block["text"])


def refused(result):
    assert result.get("isError") is True, result
    (block,) = result["content"]
    return block["text"]
