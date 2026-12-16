"""A tool's change is the organizer's in the market's history, and says which app made it (T847, ticket 09).

Each write tool asks the app's own route as the organizer, so the entry it leaves is the one the route
leaves, under the organizer: the route's row, its kind and its detail.
What the entry adds is ``via``, the app's name and the connection, written by the history while a
connected app's request runs.
A change made in the app has none, and the organization's entry of a market a tool created has one.
"""
from connected_apps import store as Store
from connection_helpers import EMAIL
from tool_write_world import (  # noqa: F401 - fixtures
    TABLE_TYPES, THE_APP, a_connector_of_this_test, answered, call, client, connection,
    markets, organizations, token, world)


def entries(market_records, **owner):
    [(key, value)] = owner.items()
    return [entry for entry in market_records.history.documents if entry.get(key) == value]


def via_of(connection):
    return {"app": THE_APP, "connection": Store.check(connection["access_token"])["connection_id"]}


class TestEachToolsChangeIsOneEntryUnderTheOrganizer:
    def test_rename_market(self, client, connection, market_records):
        call(client, connection["access_token"], "rename_market",
             market_id="market-1", name="Renamed Fair")

        [entry] = entries(market_records, market_id="market-1")
        assert (entry["actor"], entry["action"], entry["kind"]) == (
            EMAIL, "change-setup", "renamed")
        assert entry["detail"] == {
            "before": {"name": "Fair market-1"}, "after": {"name": "Renamed Fair"}}
        assert entry["via"] == via_of(connection)

    def test_save_market_plan(self, client, connection, market_records):
        call(client, connection["access_token"], "save_market_plan",
             market_id="market-1", plan_revision=5, tiers=[{"id": 0, "name": "Platinum"}])

        [entry] = entries(market_records, market_id="market-1")
        assert (entry["actor"], entry["action"], entry["kind"]) == (EMAIL, "change-setup", "plan")
        assert entry["via"] == via_of(connection)

    def test_choose_how_vendors_apply(self, client, connection, market_records):
        call(client, connection["access_token"], "choose_how_vendors_apply",
             market_id="market-1", plan_revision=5, how_vendors_apply="from your Google Form's responses")

        [entry] = entries(market_records, market_id="market-1")
        assert (entry["actor"], entry["action"], entry["kind"]) == (EMAIL, "change-setup", "plan")
        assert entry["detail"]["after"]["intake_mode"] == "csv"
        assert entry["via"] == via_of(connection)

    def test_save_table_types(self, client, connection, market_records):
        call(client, connection["access_token"], "save_table_types",
             market_id="market-1", table_types=TABLE_TYPES)

        [entry] = entries(market_records, market_id="market-1")
        assert (entry["actor"], entry["action"], entry["kind"]) == (
            EMAIL, "change-setup", "table_types")
        assert entry["via"] == via_of(connection)

    def test_save_application_form(self, client, connection, market_records):
        saved = answered(call(client, connection["access_token"], "save_application_form",
                              market_id="market-1", form_revision=3, unasked_essentials=[],
                              questions=[{"key": "booth", "label": "Booth", "type": "text",
                                          "required": False, "options": [], "order": 0}]))

        assert saved["formRevision"] == 4
        assert [question["key"] for question in saved["questions"]] == ["booth"]

        [entry] = entries(market_records, market_id="market-1")
        assert (entry["actor"], entry["action"], entry["kind"]) == (EMAIL, "change-form", "form")
        assert entry["via"] == via_of(connection)

    def test_save_review_highlights(self, client, connection, market_records):
        call(client, connection["access_token"], "save_review_highlights",
             market_id="market-1", keys=[], nothing_leads_the_card=True)

        [entry] = entries(market_records, market_id="market-1")
        assert (entry["actor"], entry["action"], entry["kind"]) == (
            EMAIL, "change-form", "review_highlights")
        assert entry["via"] == via_of(connection)

    def test_save_automatic_rejections(self, client, connection, market_records):
        call(client, connection["access_token"], "save_automatic_rejections",
             market_id="market-1", rules=[], no_automatic_rejections=True)

        [entry] = entries(market_records, market_id="market-1")
        assert (entry["actor"], entry["action"], entry["kind"]) == (
            EMAIL, "change-form", "rejection_rules")
        assert entry["via"] == via_of(connection)

    def test_open_applications_is_the_phase_move_the_app_records(
            self, client, connection, market_records):
        for tool, arguments in [
                ("save_review_highlights", {"keys": [], "nothing_leads_the_card": True}),
                ("save_automatic_rejections", {"rules": [], "no_automatic_rejections": True})]:
            answered(call(client, connection["access_token"], tool, market_id="market-1", **arguments))

        opened = answered(call(client, connection["access_token"], "open_applications",
                               market_id="market-1"))

        [*_, entry] = entries(market_records, market_id="market-1")
        assert (entry["actor"], entry["action"], entry["kind"]) == (EMAIL, "move-phase", None)
        assert entry["detail"] == {
            "before": {"phase": "draft"}, "after": {"phase": "applications"}}
        assert entry["via"] == via_of(connection)
        assert opened["phase"] == "Applications"

    def test_create_market_is_the_organizations_entry_and_has_via(
            self, client, connection, market_records):
        made = answered(call(client, connection["access_token"], "create_market",
                             organization_id="org-1", name="New Fair",
                             how_vendors_apply="on the market's page"))

        [entry] = entries(market_records, organization_id="org-1")
        assert (entry["actor"], entry["action"]) == (EMAIL, "create-market")
        assert entry["subject"] == {"market_id": made["marketId"]}
        assert entry["via"] == via_of(connection)
        assert entries(market_records, market_id=made["marketId"]) == []


class TestAChangeMadeInTheAppHasNoVia:
    def test_a_rename_in_the_browser(self, world, market_records):
        answer = world.put("/markets/market-1/name", json={"name": "Renamed In App"})
        assert answer.status_code == 200, answer.get_json()

        [entry] = entries(market_records, market_id="market-1")
        assert entry["kind"] == "renamed"
        assert "via" not in entry

    def test_a_browser_change_after_a_tool_asked_has_no_via(
            self, client, connection, world, market_records):
        call(client, connection["access_token"], "rename_market",
             market_id="market-1", name="By The App")
        assert world.put("/markets/market-1/name", json={"name": "By Hand"}).status_code == 200

        [by_the_app, by_hand] = entries(market_records, market_id="market-1")
        assert "via" in by_the_app
        assert "via" not in by_hand
