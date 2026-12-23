import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import api.applications as ApplicationsApi  # noqa: E402
import guards  # noqa: E402
from datatypes import Market, MarketPhase, MarketRole  # noqa: E402
from guards import NoApplicationsYetGuard, VALID_TRANSITIONS, evaluate_transition  # noqa: E402


def _market(phase=MarketPhase.APPLICATIONS):
    return Market(
        id="market-1",
        name="Test Market",
        creation_date="2026-01-01",
        roles={"user-1": MarketRole.OWNER},
        modification_list=[],
        assignment_object={},
        phase=phase,
    )


@pytest.fixture
def application_count(monkeypatch):
    def _set(n):
        monkeypatch.setattr(
            ApplicationsApi, "count_applications_for_market", lambda market_id: n,
        )
    return _set


class TestTheEdgeExists:
    def test_the_stage_can_return_to_draft(self):
        assert ("applications", "draft") in VALID_TRANSITIONS

    def test_no_other_phase_may_return_to_draft(self):
        into_draft = {frm for frm, to in VALID_TRANSITIONS if to == "draft"}

        assert into_draft == {"applications"}


class TestTheGuard:
    def test_it_passes_while_nobody_has_applied(self, application_count):
        application_count(0)

        result = NoApplicationsYetGuard().evaluate(_market(), None)

        assert result.passed

    def test_it_blocks_once_one_application_exists(self, application_count):
        application_count(1)

        result = NoApplicationsYetGuard().evaluate(_market(), None)

        assert not result.passed

    def test_the_refusal_says_how_many_and_reads_as_one_application(self, application_count):
        application_count(1)

        message = NoApplicationsYetGuard().evaluate(_market(), None).message

        assert "1 application is" in message

    def test_the_refusal_pluralises(self, application_count):
        application_count(232)

        message = NoApplicationsYetGuard().evaluate(_market(), None).message

        assert "232 applications are" in message


class TestTheEdgeIsGuarded:
    def test_the_transition_is_refused_when_an_application_exists(self, application_count):
        application_count(1)

        blockers = evaluate_transition(_market(), MarketPhase.DRAFT, None)

        assert blockers, "returning to draft must be refused once someone has applied"
        assert any(b.id == "no_applications_yet" for b in blockers)

    def test_the_transition_is_allowed_when_none_does(self, application_count):
        application_count(0)

        assert evaluate_transition(_market(), MarketPhase.DRAFT, None) == []

    def test_the_guard_is_registered_on_the_edge(self):
        assert ("applications", "draft") in guards.TRANSITION_GUARDS


class TestWhatItDoesNotChange:
    def test_a_market_with_applications_still_cannot_reach_draft(self, application_count):
        application_count(1)

        assert evaluate_transition(_market(), MarketPhase.DRAFT, None) != []

    def test_opening_applications_again_is_still_possible(self):
        assert ("draft", "applications") in VALID_TRANSITIONS
