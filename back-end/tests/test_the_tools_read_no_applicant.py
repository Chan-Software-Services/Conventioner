"""The read tools answer a market's setup, form, counts and organizations, and no applicant (T847, ticket 08).

Each tool asks one of the app's own routes as the organizer and answers the fields its row names, so
what the route holds but the row does not name never reaches the AI.
The market here holds everything the spec leaves out by construction: applications with their
addresses, names and answers, example columns, an import mapping, a colleague with access and a review
team.
Each answer is read twice: by its exact keys, and as text for every string that would name a person.
A market that is not the organizer's is the app's own sentence, as the app tells its organizer.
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
from connected_apps import connector, in_process
from connection_helpers import (
    API_URL, EMAIL, account, connect, organizer_fixture)
from datatypes import MarketPhase

JSON_ASKING = {"Content-Type": "application/json", "Accept": "application/json, text/event-stream"}

APPLICANT = "applicant-one@example.test"
APPLICANT_NAME = "Fixture Applicant"
APPLICANT_ANSWER = "Handmade fixture candles"
COLLEAGUE = "colleague@example.test"
REVIEWER = "reviewer@example.test"
EXAMPLE_COLUMN = "Fixture example header"
MAPPING_HEADER = "Fixture mapped header"
WHAT_NO_ONE_MAY_READ = (
    APPLICANT, APPLICANT_NAME, APPLICANT_ANSWER, COLLEAGUE, REVIEWER, EXAMPLE_COLUMN, MAPPING_HEADER)

SAT, SUN = "2099-08-01", "2099-08-02"
PLAN = {
    "priority": [],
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
QUESTIONS = [
    {"key": "what_you_sell", "label": "What do you sell?", "type": "text", "required": False,
     "options": [], "order": 0},
]


def a_market(market_id, phase=MarketPhase.DRAFT, roles=None, **overrides):
    fields = dict(
        id=market_id, _id=f"mongo-{market_id}", name="Spring Fair", intakeMode="form",
        roles=roles or {"user-1": "owner"}, setupObject=copy.deepcopy(PLAN),
        applicationForm={"fields": copy.deepcopy(QUESTIONS), "essentialOptions": None,
                         "unaskedEssentials": []},
        formRevision=3, planRevision=5, reviewHighlights=["what_you_sell"],
        exampleColumns=[{
            "headers": [EXAMPLE_COLUMN], "key": "what_you_sell", "label": "What do you sell?",
            "type": "text", "question": True,
            "answers": {"select": [APPLICANT_ANSWER], "multiSelect": []}}],
        importMapping={
            "targets": {"applicant_email": [MAPPING_HEADER]}, "headers": [MAPPING_HEADER],
            "resolutions": {}, "savedAt": "2099-06-01T00:00:00+00:00", "madeBy": "import"},
        reviewTeam={"reviewers": [{"userId": "user-3", "email": REVIEWER}], "turn": 0},
        organizationId="org-1")
    fields.update(overrides)
    return stored_market(phase, **fields)


def an_application(application_id, market_id="market-1"):
    return {
        "id": application_id, "market_id": market_id, "applicant_email": APPLICANT,
        "form_data": {
            "essential_full_name": APPLICANT_NAME, "essential_available_dates": [SAT, SUN],
            "essential_max_dates": 2, "essential_table_choice": "full",
            "essential_tier_preference": {SAT: ["Gold"], SUN: ["Gold"]},
            "essential_section_ranking": ["Front", "Back"], "what_you_sell": APPLICANT_ANSWER},
        "status": "open", "application_type": "main",
        "submitted_at": "2099-06-01T12:00:00Z", "updated_at": "2099-06-01T12:00:00Z"}


@pytest.fixture(autouse=True)
def a_connector_of_this_test(monkeypatch):
    monkeypatch.setattr(connector, "_connector", None)
    yield
    built = connector._connector
    if built is not None and built.loop is not None:
        built.loop.call_soon_threadsafe(built.loop.stop)


@pytest.fixture
def world(monkeypatch, applications):
    held = {
        EMAIL: account(EMAIL, "user-1", "login-1"),
        COLLEAGUE: account(COLLEAGUE, "user-2", "login-2"),
        REVIEWER: account(REVIEWER, "user-3", "login-3")}
    signed_in_as = organizer_fixture(monkeypatch, held)
    install_organizations(monkeypatch, FakeOrganizations({
        "_id": "mongo-org-1", "id": "org-1", "name": "Fixture Org",
        "people": {"user-1": "owner", "user-2": "admin"}, "markets": ["market-1"]}))
    monkeypatch.setattr(OrgsApi, "markets_collection", SimpleNamespace(find=lambda *a, **k: []))
    monkeypatch.setattr(MarketsApi, "markets_collection", FakeSlugMarketsCollection([
        a_market("market-1"),
        a_market("market-2", name="Not Mine", roles={"someone": "owner"}, organizationId=None)]))
    applications.documents.extend([an_application("app-1"), an_application("app-2")])
    browser = signed_in_as(EMAIL)
    return browser


@pytest.fixture
def token(world):
    return connect(world, app_module.app.test_client())["access_token"]


@pytest.fixture
def client():
    return app_module.app.test_client()


def call(client, token, name, **arguments):
    """A ``tools/call`` of ``/mcp``: the JSON-RPC result of the call."""
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
            "params": {"name": name, "arguments": arguments}}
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


READS = {
    "list_organizations": {},
    "get_market_setup": {"market_id": "market-1"},
    "get_application_form": {"market_id": "market-1"},
    "get_market_counts": {"market_id": "market-1"},
}


class TestNoReadToolAnswersAnApplicantOrAKeyOutsideItsAllowlist:
    @pytest.mark.parametrize("name", list(READS))
    def test_no_person_but_the_organizer_is_named(self, client, token, name):
        text = json.dumps(answered(call(client, token, name, **READS[name])))

        for secret in WHAT_NO_ONE_MAY_READ:
            assert secret not in text, f"{name} answered {secret!r}"

    def test_the_organizations_are_their_ids_names_and_the_organizers_role(self, client, token):
        assert answered(call(client, token, "list_organizations")) == {
            "organizations": [{"id": "org-1", "name": "Fixture Org", "yourRole": "owner"}]}

    def test_the_setup_is_the_projection(self, client, token):
        setup = answered(call(client, token, "get_market_setup", market_id="market-1"))

        assert set(setup) == {
            "id", "name", "address", "phase", "howVendorsApply", "plan", "planRevision",
            "formRevision", "reviewHighlights", "nothingLeadsTheCard", "rejectionRules",
            "noAutomaticRejections", "setupLockReason", "applicationFormLockReason",
            "yourRefusals", "whatIsLeft"}
        assert set(setup["plan"]) == {
            "marketDates", "tiers", "locations", "sections", "pricing", "tableTypes"}
        assert set(setup["yourRefusals"]) == {"change-setup", "change-form", "move-phase"}
        assert setup["id"] == "market-1"
        assert setup["name"] == "Spring Fair"
        assert setup["address"] == "/spring-fair"
        assert setup["phase"] == "Draft"
        assert setup["howVendorsApply"] == "on the market's page"
        assert setup["planRevision"] == 5
        assert setup["formRevision"] == 3
        assert setup["reviewHighlights"] == ["what_you_sell"]
        assert setup["plan"]["marketDates"] == PLAN["marketDates"]
        assert setup["plan"]["tiers"] == PLAN["tiers"]
        assert setup["plan"]["locations"] == PLAN["locations"]
        assert setup["plan"]["sections"] == PLAN["sections"]
        assert setup["yourRefusals"] == {"change-setup": None, "change-form": None, "move-phase": None}

    def test_a_google_form_market_says_how_its_vendors_apply_and_what_its_stage_is_called(
            self, client, world, token, monkeypatch):
        monkeypatch.setattr(MarketsApi, "markets_collection", FakeSlugMarketsCollection([
            a_market("market-1", MarketPhase.APPLICATIONS, intakeMode="csv")]))

        setup = answered(call(client, token, "get_market_setup", market_id="market-1"))

        assert setup["howVendorsApply"] == "from your Google Form's responses"
        assert setup["phase"] == "Review"

    def test_the_form_is_the_projection(self, client, token):
        form = answered(call(client, token, "get_application_form", market_id="market-1"))

        assert set(form) == {
            "questions", "unaskedEssentials", "essentialQuestions", "editable", "lockReason",
            "formRevision"}
        assert [question["key"] for question in form["questions"]] == ["what_you_sell"]
        assert form["unaskedEssentials"] == []
        assert form["editable"] is False
        assert form["formRevision"] == 3
        assert all(set(question) == {"key", "label"} for question in form["essentialQuestions"])
        assert form["essentialQuestions"][0]["key"] == "essential_full_name"

    def test_the_counts_are_the_applicants_by_state_and_the_room(self, client, token):
        counts = answered(call(client, token, "get_market_counts", market_id="market-1"))

        assert set(counts) == {"applicants", "room"}
        assert set(counts["applicants"]) == {
            "total", "addedByHand", "states", "openedAt", "closedAt"}
        assert counts["applicants"]["total"] == 2
        assert sum(counts["applicants"]["states"].values()) == 2
        assert set(counts["room"]) == {"dates", "tiers"}


class TestAnotherOrganizersMarketIsTheAppsOwnRefusal:
    @pytest.mark.parametrize("name", ["get_market_setup", "get_application_form", "get_market_counts"])
    def test_the_sentence_is_the_apps(self, client, world, token, name):
        asked_by_the_app = {
            "get_market_setup": "/markets/market-2",
            "get_application_form": "/markets/market-2/application-form",
            "get_market_counts": "/markets/market-2/stats"}[name]
        the_apps = world.get(asked_by_the_app)
        assert the_apps.status_code in (403, 404)

        sentence = refused(call(client, token, name, market_id="market-2"))

        assert sentence == the_apps.get_json()["error"]
        assert "Not Mine" not in sentence


class TestAMarketIdIsOneSegmentOfTheRoute:
    @pytest.mark.parametrize("market_id", [
        "market-1?", "market-1/stats", "market-1/plan?", "market-1#", "market-1%2Fstats", "%"])
    def test_an_id_that_would_change_the_route_is_a_market_that_does_not_exist(
            self, client, world, token, monkeypatch, market_id):
        asked = []
        real = in_process.Asker._ask
        monkeypatch.setattr(
            in_process.Asker, "_ask",
            lambda self, method, path, body: asked.append(path) or real(self, method, path, body))
        not_found = world.get("/markets/no-such-market/stats")
        assert not_found.status_code == 404

        sentence = refused(call(client, token, "get_market_counts", market_id=market_id))

        assert sentence == not_found.get_json()["error"]
        assert asked and all(path.startswith("/markets/no-such-market") for path in asked), asked


class TestWhatIsLeft:
    def test_it_lists_each_blocker_of_opening_applications(self, client, world, token):
        blockers = world.get("/markets/market-1").get_json()["market"]["transitionBlockers"]
        assert blockers["applications"], "the fixture should leave something to do"

        setup = answered(call(client, token, "get_market_setup", market_id="market-1"))

        assert setup["whatIsLeft"] == [blocker["message"] for blocker in blockers["applications"]]

    def test_it_is_empty_when_nothing_blocks(self, client, world, token, monkeypatch):
        monkeypatch.setattr(MarketsApi, "markets_collection", FakeSlugMarketsCollection([
            a_market("market-1", nothingLeadsTheCard=True, noAutomaticRejections=True)]))
        read = world.get("/markets/market-1").get_json()["market"]
        assert read["transitionBlockers"]["applications"] == [], read["transitionBlockers"]

        setup = answered(call(client, token, "get_market_setup", market_id="market-1"))

        assert setup["whatIsLeft"] == []
