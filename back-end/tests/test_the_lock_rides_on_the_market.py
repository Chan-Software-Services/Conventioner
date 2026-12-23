from types import SimpleNamespace

import pytest

import api.markets as MarketsApi
import api.organizations as OrgsApi
import api.permissions as PermissionsApi
import api.users as UsersApi
from datatypes import MarketPhase, MarketRole

USER_ID = "user-1"
USER_EMAIL = "owner@example.com"


class FakeMarketsCollection:
    def __init__(self, doc):
        self.doc = doc

    def find_one(self, query, projection=None):
        return dict(self.doc) if query.get("id") == self.doc["id"] else None


def _stored(phase: MarketPhase, intake_mode: str = "csv") -> dict:
    return {
        "intakeMode": intake_mode,
        "_id": "mongo-m1",
        "id": "m1",
        "name": "Riverside",
        "creationDate": "2026-01-01T00:00:00Z",
        "roles": {USER_ID: MarketRole.OWNER.value},
        "modificationList": [],
        "assignmentObject": {"vendorAssignments": [], "assignmentStatistics": None},
        "phase": phase.value,
        "isDraft": phase == MarketPhase.DRAFT,
    }


@pytest.fixture
def serve(monkeypatch, applications):
    monkeypatch.setattr(
        UsersApi, "get_user", lambda _email: SimpleNamespace(id=USER_ID, email=USER_EMAIL)
    )
    monkeypatch.setattr(UsersApi, "get_user_by_id", lambda _uid: None)
    monkeypatch.setattr(OrgsApi, "get_organization", lambda _oid: None)
    monkeypatch.setattr(
        PermissionsApi, "get_user_market_role", lambda *_args, **_kwargs: MarketRole.OWNER
    )

    def read(phase: MarketPhase, applications_submitted: int = 0, intake_mode: str = "csv") -> dict:
        monkeypatch.setattr(
            MarketsApi, "markets_collection", FakeMarketsCollection(_stored(phase, intake_mode)))
        applications.count = applications_submitted
        return MarketsApi.get_market_for_user(USER_EMAIL, "m1")

    return read


def test_a_draft_nobody_has_applied_to_is_editable(serve):
    assert serve(MarketPhase.DRAFT)["applicationFormLockReason"] is None


def test_a_draft_somebody_has_applied_to_is_locked_for_good(serve):
    reason = serve(MarketPhase.DRAFT, applications_submitted=1)["applicationFormLockReason"]

    assert "already been submitted" in reason


@pytest.mark.parametrize(
    "phase",
    [phase for phase in MarketPhase if phase not in (MarketPhase.DRAFT, MarketPhase.ARCHIVED)],
)
def test_every_phase_after_draft_is_locked_in_the_words_of_its_path(serve, phase):
    form = serve(phase, intake_mode="form")["applicationFormLockReason"]
    csv = serve(phase, intake_mode="csv")["applicationFormLockReason"]

    assert form.startswith("The application form is fixed")
    assert "once applications have opened" in form
    assert csv.startswith("The questions are fixed")
    assert "once its responses have been imported" in csv


def test_it_cannot_be_written(monkeypatch):
    from conftest import client_market

    market = client_market(application_form_lock_reason="nothing to see here")

    assert "application_form_lock_reason" not in market.model_dump()


@pytest.mark.parametrize(
    "phase", [MarketPhase.OFFERS, MarketPhase.MARKET_DAYS, MarketPhase.ARCHIVED]
)
def test_once_the_assignment_is_settled_the_rules_say_so(serve, phase):
    reason = serve(phase)["assignmentRulesLockReason"]
    assert ("archived" if phase is MarketPhase.ARCHIVED else "settled") in reason


def test_an_archived_markets_form_says_it_is_archived(serve):
    reason = serve(MarketPhase.ARCHIVED)["applicationFormLockReason"]
    assert reason == MarketsApi.ARCHIVED_REFUSAL


@pytest.mark.parametrize(
    "phase",
    [
        MarketPhase.DRAFT,
        MarketPhase.APPLICATIONS,
        MarketPhase.ASSIGNMENT,
    ],
)
def test_up_to_and_including_the_assignment_the_rules_are_open(serve, phase):
    assert serve(phase)["assignmentRulesLockReason"] is None


def test_the_market_says_what_changed_since_its_assignment_ran(serve, monkeypatch):
    import assignment.made_from as MadeFrom

    monkeypatch.setattr(MarketsApi, "changed_since_run", lambda _market: ["rules", "plan"])
    assert serve(MarketPhase.ASSIGNMENT)["assignmentOutOfDate"] == ["rules", "plan"]
    assert MadeFrom.GROUPS == ("rules", "plan", "applications", "review")


def test_a_market_with_no_assignment_is_not_out_of_date(serve):
    assert serve(MarketPhase.ASSIGNMENT)["assignmentOutOfDate"] == []


@pytest.mark.parametrize("phase", [MarketPhase.APPLICATIONS, MarketPhase.MARKET_DAYS, MarketPhase.ARCHIVED])
def test_outside_assignment_the_market_is_read_without_its_applications(serve, monkeypatch, phase):
    import assignment.made_from as MadeFrom

    def unexpected(*_args):
        raise AssertionError("fingerprints computed outside assignment")

    monkeypatch.setattr(MarketsApi, "changed_since_run", unexpected)
    monkeypatch.setattr(MadeFrom, "approved_solver_vendors", unexpected)
    assert serve(phase)["assignmentOutOfDate"] == []
