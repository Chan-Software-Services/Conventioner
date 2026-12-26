import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import assignment.made_from as MadeFrom  # noqa: E402
import guards  # noqa: E402
from conftest import FakeSlugMarketsCollection, assignment_object, stored_market  # noqa: E402
from datatypes import Market, MarketPhase, MarketRole, market_name_slug  # noqa: E402
from guards import VALID_TRANSITIONS, evaluate_transition  # noqa: E402
from market_documents import applicant_intake_market_by_slug  # noqa: E402

SLUG = market_name_slug("Test Market")


def _market(phase=MarketPhase.ASSIGNMENT, assignments=("vendor@example.com",)):
    return Market(
        id="market-1",
        name="Test Market",
        creation_date="2026-01-01",
        roles={"user-1": MarketRole.OWNER},
        modification_list=[],
        assignment_object=assignment_object(
            "run",
            [
                {
                    "email": e, "date": "2026-05-01", "tableCode": "A1",
                    "tableChoice": "Full Table", "section": "Main Hall",
                    "tier": "Standard", "location": "Hall",
                }
                for e in assignments
            ],
            made_from=MadeFrom.fingerprint(None, [], []),
            published_revision=0,
        ),
        results_published=True,
        phase=phase,
    )


class TestTheEdge:
    def test_assignment_can_reach_market_days(self):
        assert ("assignment", "market_days") in VALID_TRANSITIONS

    def test_the_old_offers_route_is_untouched(self):
        assert ("offers", "market_days") in VALID_TRANSITIONS

    def test_archiving_from_every_phase_still_works(self):
        for phase in MarketPhase:
            if phase == MarketPhase.ARCHIVED:
                continue
            assert (phase.value, "archived") in VALID_TRANSITIONS

    def test_draft_to_archived_survives_as_abandonment(self):
        assert ("draft", "archived") in VALID_TRANSITIONS


class TestTheEntryInvariant:
    def test_it_is_an_entry_invariant(self):
        assert "market_days" in guards.PHASE_ENTRY_INVARIANTS
        assert guards.PHASE_ENTRY_INVARIANTS["market_days"]

    def test_publishing_a_computed_assignment_is_allowed(self):
        assert evaluate_transition(_market(), MarketPhase.MARKET_DAYS, None) == []

    def test_publishing_without_an_assignment_is_refused(self):
        blockers = evaluate_transition(_market(assignments=()), MarketPhase.MARKET_DAYS, None)

        assert blockers
        assert any(b.id == "assignment_computed" for b in blockers)

    def test_it_checks_something_the_solver_actually_writes(self):
        blocked = evaluate_transition(_market(assignments=()), MarketPhase.MARKET_DAYS, None)
        allowed = evaluate_transition(_market(), MarketPhase.MARKET_DAYS, None)

        assert blocked and not allowed

    def test_every_inbound_edge_carries_it(self):
        for frm, to in VALID_TRANSITIONS:
            if to != "market_days":
                continue
            assert guards.TRANSITION_GUARDS.get((frm, to)), (
                f"{frm} -> market_days bypasses the entry invariant"
            )


class TestWhatEachPublicSurfaceServes:
    def _collection(self, phase):
        doc = stored_market(phase=phase)
        doc["intakeMode"] = "form"
        return FakeSlugMarketsCollection(doc)

    def test_applicant_intake_serves_a_market_taking_applications(self):
        found = applicant_intake_market_by_slug(
            self._collection(MarketPhase.APPLICATIONS), SLUG,
        )
        assert found

    @pytest.mark.parametrize("phase", [
        MarketPhase.APPLICATIONS,
        MarketPhase.ASSIGNMENT,
        MarketPhase.MARKET_DAYS,
        MarketPhase.ARCHIVED,
    ])
    def test_the_applicant_surface_stays_up_once_applications_close(self, phase):
        assert applicant_intake_market_by_slug(self._collection(phase), SLUG)

    def test_the_applicant_surface_does_not_serve_a_draft(self):
        assert applicant_intake_market_by_slug(self._collection(MarketPhase.DRAFT), SLUG) is None
