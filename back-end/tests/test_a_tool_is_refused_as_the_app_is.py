"""A write tool is refused in the app's own words, and stores what the app's own refusal stores (T847, ticket 09).

One table of cases, each run twice: as the organizer's browser asks the route, and as the AI asks the
tool.
Both must say the same sentence, and leave the same stored markets, which here is the markets as they
were: a refusal stores nothing.
The stale revision is the one refusal the tool says more of: it adds what to do next.
"""
import copy

import pytest

import api.markets as MarketsApi
from tool_write_world import (  # noqa: F401 - fixtures
    PLAN, SAT, TABLE_TYPES, a_connector_of_this_test, call, client, connection, markets,
    organizations, refused, token, world)

READ_AGAIN = " Read the market again before changing it."

THE_SAME_PLAN = copy.deepcopy(PLAN)
A_TIER = [{"id": 0, "name": "Platinum"}]


def a_plan_with(**parts):
    return {**copy.deepcopy(PLAN), **parts}


def plan_route(market_id, plan, revision=5, **more):
    body = {"setupObject": plan, **more}
    if revision is not None:
        body["planRevision"] = revision
    return "PUT", f"/markets/{market_id}/plan", body


#: (id, tool, its arguments, the route the app's own screen would send for the same change)
CASES = [
    # A Viewer may change nothing.
    ("rename, a viewer", "rename_market", {"market_id": "market-viewer", "name": "New"},
     ("PUT", "/markets/market-viewer/name", {"name": "New"})),
    ("plan, a viewer", "save_market_plan",
     {"market_id": "market-viewer", "plan_revision": 5, "tiers": A_TIER},
     plan_route("market-viewer", a_plan_with(tiers=A_TIER))),
    ("how vendors apply, a viewer", "choose_how_vendors_apply",
     {"market_id": "market-viewer", "plan_revision": 5,
      "how_vendors_apply": "from your Google Form's responses"},
     plan_route("market-viewer", a_plan_with(), intakeMode="csv")),
    ("table types, a viewer", "save_table_types",
     {"market_id": "market-viewer", "table_types": TABLE_TYPES},
     ("PUT", "/markets/market-viewer/table-types", {"tableTypes": TABLE_TYPES})),
    # An archived market is read-only.
    ("rename, archived", "rename_market", {"market_id": "market-archived", "name": "New"},
     ("PUT", "/markets/market-archived/name", {"name": "New"})),
    ("plan, archived", "save_market_plan",
     {"market_id": "market-archived", "plan_revision": 5, "tiers": A_TIER},
     plan_route("market-archived", a_plan_with(tiers=A_TIER))),
    ("how vendors apply, archived", "choose_how_vendors_apply",
     {"market_id": "market-archived", "plan_revision": 5,
      "how_vendors_apply": "from your Google Form's responses"},
     plan_route("market-archived", a_plan_with(), intakeMode="csv")),
    ("table types, archived", "save_table_types",
     {"market_id": "market-archived", "table_types": TABLE_TYPES},
     ("PUT", "/markets/market-archived/table-types", {"tableTypes": TABLE_TYPES})),
    # The setup settles on leaving draft.
    ("rename, settled", "rename_market", {"market_id": "market-settled", "name": "New"},
     ("PUT", "/markets/market-settled/name", {"name": "New"})),
    ("plan, settled", "save_market_plan",
     {"market_id": "market-settled", "plan_revision": 5, "tiers": A_TIER},
     plan_route("market-settled", a_plan_with(tiers=A_TIER))),
    ("how vendors apply, settled", "choose_how_vendors_apply",
     {"market_id": "market-settled", "plan_revision": 5,
      "how_vendors_apply": "from your Google Form's responses"},
     plan_route("market-settled", a_plan_with(), intakeMode="csv")),
    ("table types, settled", "save_table_types",
     {"market_id": "market-settled", "table_types": TABLE_TYPES},
     ("PUT", "/markets/market-settled/table-types", {"tableTypes": TABLE_TYPES})),
    # A copy older than the stored plan.
    ("plan, a stale revision", "save_market_plan",
     {"market_id": "market-1", "plan_revision": 1, "tiers": A_TIER},
     plan_route("market-1", a_plan_with(tiers=A_TIER), revision=1)),
    ("how vendors apply, a stale revision", "choose_how_vendors_apply",
     {"market_id": "market-1", "plan_revision": 1,
      "how_vendors_apply": "from your Google Form's responses"},
     plan_route("market-1", a_plan_with(), revision=1, intakeMode="csv")),
    # A body the app refuses.
    ("rename, a blank name", "rename_market", {"market_id": "market-1", "name": "  "},
     ("PUT", "/markets/market-1/name", {"name": "  "})),
    ("rename, a taken address", "rename_market", {"market_id": "market-1", "name": "Fair market-viewer"},
     ("PUT", "/markets/market-1/name", {"name": "Fair market-viewer"})),
    ("plan, an invalid body", "save_market_plan",
     {"market_id": "market-1", "plan_revision": 5, "tiers": [{"id": "first", "name": "Gold"}]},
     plan_route("market-1", a_plan_with(tiers=[{"id": "first", "name": "Gold"}]))),
    ("table types, an invalid body", "save_table_types",
     {"market_id": "market-1", "table_types": [{"id": "type-1"}]},
     ("PUT", "/markets/market-1/table-types", {"tableTypes": [{"id": "type-1"}]})),
    ("how vendors apply, a way there is not", "choose_how_vendors_apply",
     {"market_id": "market-1", "plan_revision": 5, "how_vendors_apply": "carrier pigeon"},
     plan_route("market-1", a_plan_with(), intakeMode="carrier pigeon")),
    # Creating.
    ("create, an organization the organizer is not in", "create_market",
     {"organization_id": "org-2", "name": "Fresh Fair", "how_vendors_apply": "on the market's page"},
     ("POST", "/markets", {"name": "Fresh Fair", "organizationId": "org-2", "intakeMode": "form"})),
    ("create, an organization there is not", "create_market",
     {"organization_id": "org-none", "name": "Fresh Fair", "how_vendors_apply": "on the market's page"},
     ("POST", "/markets", {"name": "Fresh Fair", "organizationId": "org-none", "intakeMode": "form"})),
    ("create, a taken address", "create_market",
     {"organization_id": "org-1", "name": "Fair market-1", "how_vendors_apply": "on the market's page"},
     ("POST", "/markets", {"name": "Fair market-1", "organizationId": "org-1", "intakeMode": "form"})),
    ("create, a blank name", "create_market",
     {"organization_id": "org-1", "name": " ", "how_vendors_apply": "on the market's page"},
     ("POST", "/markets", {"name": " ", "organizationId": "org-1", "intakeMode": "form"})),
]


def what_is_stored(markets, organizations):
    return copy.deepcopy((markets.docs, organizations.docs))


@pytest.mark.parametrize("name, tool, arguments, route", CASES, ids=[case[0] for case in CASES])
def test_the_tool_says_what_the_route_says_and_stores_what_it_stores(
        name, tool, arguments, route, world, client, token, markets, organizations):
    method, path, body = route
    before = what_is_stored(markets, organizations)

    in_the_app = world.open(path, method=method, json={**body, "creationDate": "2099-01-01T00:00:00Z"}
                            if method == "POST" else body)
    stored_by_the_route = what_is_stored(markets, organizations)

    through_the_tool = refused(call(client, token, tool, **arguments))
    stored_by_the_tool = what_is_stored(markets, organizations)

    assert in_the_app.status_code >= 400, "the route accepted what the case says it refuses"
    sentence = in_the_app.get_json()["error"]
    adds = READ_AGAIN if in_the_app.get_json().get("code") == "market_changed" else ""
    assert through_the_tool == sentence + adds
    assert stored_by_the_route == before
    assert stored_by_the_tool == stored_by_the_route


def test_a_route_that_throws_is_a_refusal_with_no_detail(
        world, client, token, monkeypatch):
    def throws(*_args, **_kwargs):
        raise RuntimeError("fixture detail that must not reach the AI")

    monkeypatch.setattr(MarketsApi, "rename_market", throws)

    saying = refused(call(client, token, "rename_market", market_id="market-1", name="New"))

    assert saying == "Internal server error"
