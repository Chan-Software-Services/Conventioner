"""What an organization may ask of the assignment solver and of TypeSafe in a day (T832).

An organization runs the assignment at most 50 times a UTC day, through the POST that stores a run
or the GET that only computes one when its asker may allocate tables; the 51st is refused 429 with
the wait to the next 00:00 UTC. It asks TypeSafe through the Google Form proposal at most 20 times a
day; the 21st is made by the rules alone. A run that fails still counts, and two organizations count
apart.
"""
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from conftest import (
    FakeMarketsCollection,
    FakeOrganizations,
    install_organizations,
    sessions_load_through_get_user,
    skip_without_real_dependencies,
    stored_market,
)
from test_the_placement_endpoint import SETUP_OBJECT

skip_without_real_dependencies()

import api.markets as MarketsApi
import api.placements as PlacementsApi
import api.users as UsersApi
import app as app_module
import sign_in_limits
import usage_limits
from assignment.assignment import NOTHING_TO_ASSIGN
from datatypes import MarketPhase

OWNER_EMAIL = "owner@example.com"
OWNER_ID = "user-1"
ORG = "org-1"
OTHER_ORG = "org-2"
ORGANIZATION = "Hill Market Co"
MARKET = "market-123"
RUNS = usage_limits.ASSIGNMENT_RUNS_PER_ORGANIZATION_DAY


@pytest.fixture(autouse=True)
def limits_on(monkeypatch):
    monkeypatch.delenv("DISABLE_USAGE_LIMITS", raising=False)


def _organization(organization_id, name):
    return {
        "_id": organization_id, "id": organization_id, "name": name,
        "people": {OWNER_ID: "owner"}, "markets": [],
    }


@pytest.fixture
def client(monkeypatch):
    """Signed in as the owner of a market in Assignment, which belongs to ``ORG``, with no
    approved applications: a run of it fails, and fails the same way every time."""
    monkeypatch.setattr(app_module.login_manager, "session_protection", None)
    sessions_load_through_get_user(monkeypatch)
    monkeypatch.setattr(
        UsersApi, "get_user",
        lambda email: SimpleNamespace(
            id=OWNER_ID, email=email, is_active=True, is_authenticated=True,
            is_anonymous=False, get_id=lambda e=email: e,
        ) if email == OWNER_EMAIL else None,
    )
    monkeypatch.setattr(
        MarketsApi, "markets_collection",
        FakeMarketsCollection(stored_market(
            phase=MarketPhase.ASSIGNMENT, setupObject=SETUP_OBJECT, organizationId=ORG)),
    )
    install_organizations(monkeypatch, FakeOrganizations(
        _organization(ORG, ORGANIZATION), _organization(OTHER_ORG, "Dale Fair")))
    monkeypatch.setattr(PlacementsApi, "solver_vendors_for", lambda _market: [])
    monkeypatch.setattr(MarketsApi, "solver_vendors_for", lambda _market: [])
    test_client = app_module.app.test_client()
    with test_client.session_transaction() as session:
        session["_user_id"] = OWNER_EMAIL
        session["_fresh"] = True
    return test_client


def run(client):
    return client.post(f"/markets/{MARKET}/assignment")


def compute(client):
    return client.get(f"/markets/{MARKET}/assignment")


def seconds_to_midnight_utc():
    now = datetime.now(timezone.utc)
    midnight = datetime(now.year, now.month, now.day, tzinfo=timezone.utc).timestamp() + 86400
    return midnight - now.timestamp()


class TestTheAssignmentRuns:
    def test_the_fiftieth_run_is_let_through_and_the_next_is_refused(self, client):
        for _ in range(RUNS):
            response = run(client)
            assert response.status_code == 400
            assert response.get_json() == {"error": NOTHING_TO_ASSIGN}

        refused = run(client)

        assert refused.status_code == 429
        wait = sign_in_limits.wait_in_words(int(refused.headers["Retry-After"]))
        assert refused.get_json() == {"error": (
            f"{ORGANIZATION} has run the assignment {RUNS} times today, the most a day allows. "
            f"It can run again in {wait}.")}

    def test_the_wait_runs_to_the_next_midnight_utc(self, client):
        for _ in range(RUNS):
            run(client)

        refused = run(client)

        assert abs(int(refused.headers["Retry-After"]) - seconds_to_midnight_utc()) <= 2

    def test_a_run_the_solver_never_saw_still_counts(self, client):
        """Every one of these failed (nothing to assign); the count does not wait on the solver."""
        for _ in range(RUNS):
            assert run(client).status_code == 400

        assert run(client).status_code == 429

    def test_the_computing_get_counts_with_the_storing_post(self, client):
        for _ in range(RUNS // 2):
            run(client)
            compute(client)

        assert compute(client).status_code == 429
        assert run(client).status_code == 429

    def test_a_refused_run_is_counted_too(self, client):
        for _ in range(RUNS + 5):
            run(client)

        [counter] = sign_in_limits.attempts_collection.docs.values()
        assert counter[sign_in_limits.COUNT_FIELD] == RUNS + 5

    def test_two_organizations_count_apart(self, client, monkeypatch):
        for _ in range(RUNS):
            run(client)
        assert run(client).status_code == 429

        MarketsApi.markets_collection.doc["organizationId"] = OTHER_ORG

        assert run(client).status_code == 400

    def test_a_caller_who_may_not_run_it_is_refused_before_it_counts(self, client, monkeypatch):
        monkeypatch.setattr(
            MarketsApi.markets_collection, "doc",
            {**MarketsApi.markets_collection.doc, "roles": {"user-other": "owner"}})
        monkeypatch.setattr(UsersApi, "get_user", lambda email: SimpleNamespace(
            id="user-stranger", email=email, is_active=True, is_authenticated=True,
            is_anonymous=False, get_id=lambda e=email: e))

        for _ in range(RUNS + 3):
            assert run(client).status_code == 403

        assert sign_in_limits.attempts_collection.docs == {}

    def test_a_viewers_computing_get_spends_none_of_the_organizations_runs(
            self, client, monkeypatch):
        """Anyone with a role reads the GET; only an editor may run the assignment, so a viewer's
        fifty reads must not leave every editor of the organization refused until midnight."""
        monkeypatch.setattr(
            MarketsApi.markets_collection, "doc",
            {**MarketsApi.markets_collection.doc,
             "roles": {OWNER_ID: "owner", "user-viewer": "viewer"}})
        owner = UsersApi.get_user
        monkeypatch.setattr(UsersApi, "get_user", lambda email: SimpleNamespace(
            id="user-viewer", email=email, is_active=True, is_authenticated=True,
            is_anonymous=False, get_id=lambda e=email: e))

        for _ in range(RUNS + 3):
            assert compute(client).status_code == 400

        assert sign_in_limits.attempts_collection.docs == {}
        monkeypatch.setattr(UsersApi, "get_user", owner)
        assert run(client).status_code == 400

    def test_a_market_out_of_its_phase_is_refused_before_it_counts(self, client):
        MarketsApi.markets_collection.doc["phase"] = MarketPhase.APPLICATIONS.value
        MarketsApi.markets_collection.doc["isDraft"] = False

        for _ in range(RUNS + 3):
            assert run(client).status_code == 409

        assert sign_in_limits.attempts_collection.docs == {}

    def test_the_switch_that_turns_the_limits_off_counts_nothing(self, client, monkeypatch):
        monkeypatch.setenv("DISABLE_USAGE_LIMITS", "true")

        for _ in range(RUNS + 3):
            assert run(client).status_code == 400

        assert sign_in_limits.attempts_collection.docs == {}


# --- TypeSafe ---------------------------------------------------------------------------------

import csv
import io

import csv_proposal as CsvProposal
import typesafe_client as TypeSafe

TEAM_NOTES = "Comments (internal)"
LIMIT_HEADER = "Max days\nYou will be limited to 2 days in total."
PROPOSALS = usage_limits.TYPESAFE_PROPOSALS_PER_ORGANIZATION_DAY


def _csv(asks=True):
    """A file with a team's notes column and a stated ceiling the rules cannot read, so a key
    would ask TypeSafe two questions of it; without them it asks none."""
    headers = ["Timestamp", "Email Address", "Full Name", "Business name"]
    if asks:
        headers += [LIMIT_HEADER, TEAM_NOTES]
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(headers)
    for i in range(12):
        row = [f"1/{i + 1}/2026 9:00:00", f"p{i}@mail.test", f"Wren Okafor{i}", f"Shop {i}"]
        if asks:
            note = "late form" if i == 3 else ""
            row += ["2 days" if i % 2 else "1 day", note]
        writer.writerow(row)
    return out.getvalue()


def _draft(organization_id=ORG):
    return {"id": MARKET, "phase": "draft", "applicationForm": {"fields": []},
            "organizationId": organization_id}


class Asker:
    def __init__(self):
        self.calls = 0

    def __call__(self, state, instructions, criteria):
        self.calls += 1
        if instructions == TypeSafe.TEAM_COLUMN.instructions:
            return {"form_question": 0.05, "review_column": 0.95}
        return {"none": 0.02, "2": 0.93}


@pytest.fixture
def asker(monkeypatch):
    stub = Asker()
    monkeypatch.setattr(TypeSafe, "asker", lambda: stub)
    return stub


def propose(organization_id=ORG, content=None):
    result, status = CsvProposal.propose(_draft(organization_id), content or _csv())
    assert status == 200
    return result


def checks(result):
    rows = [check for column in result["columns"] for check in column["check"]]
    return rows + result["plan"]["check"]


class TestTheTypeSafeProposals:
    def test_the_twentieth_asks_and_the_twenty_first_is_made_by_the_rules_alone(self, asker):
        for _ in range(PROPOSALS):
            assert propose()["typesafe"] == {"asked": True}
        asked = asker.calls

        result = propose()

        assert asker.calls == asked
        assert result["typesafe"]["asked"] is False
        assert result["typesafe"]["dailyUsed"] is True
        assert 0 < result["typesafe"]["retryAfter"] <= 86400
        assert result["typesafe"]["retryAfter"] == pytest.approx(
            seconds_to_midnight_utc(), abs=2)

    def test_past_the_cap_the_rows_and_the_plan_TypeSafe_would_have_settled_say_so(self, asker):
        for _ in range(PROPOSALS + 1):
            result = propose()

        said = [column for column in result["columns"]
                if usage_limits.TYPESAFE_USED_CHECK in column["check"]]
        assert [column["header"] for column in said] == [TEAM_NOTES]
        assert usage_limits.TYPESAFE_USED_CHECK in result["plan"]["check"]
        assert result["plan"]["ceiling"] is None

    def test_an_asked_proposal_carries_none_of_it(self, asker):
        result = propose()

        assert usage_limits.TYPESAFE_USED_CHECK not in checks(result)
        assert "dailyUsed" not in result["typesafe"]

    def test_a_proposal_that_asks_nothing_is_not_counted(self, asker):
        for _ in range(PROPOSALS + 5):
            assert propose(content=_csv(asks=False))["typesafe"] == {"asked": False}

        assert asker.calls == 0
        assert sign_in_limits.attempts_collection.docs == {}

    def test_an_unconfigured_TypeSafe_is_not_counted(self, monkeypatch):
        monkeypatch.setattr(TypeSafe, "asker", lambda: None)

        for _ in range(PROPOSALS + 5):
            assert propose()["typesafe"] == {"asked": False}

        assert sign_in_limits.attempts_collection.docs == {}

    def test_two_organizations_count_apart(self, asker):
        for _ in range(PROPOSALS + 1):
            propose()

        assert propose(OTHER_ORG)["typesafe"] == {"asked": True}

    def test_the_switch_that_turns_the_limits_off_counts_nothing(self, asker, monkeypatch):
        monkeypatch.setenv("DISABLE_USAGE_LIMITS", "true")

        for _ in range(PROPOSALS + 3):
            assert propose()["typesafe"] == {"asked": True}

        assert sign_in_limits.attempts_collection.docs == {}
