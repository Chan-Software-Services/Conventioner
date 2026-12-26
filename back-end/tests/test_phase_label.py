import pytest

from datatypes import IntakeMode, MarketPhase, phase_label


FRONT_END_PHASE_LABELS = {
    MarketPhase.DRAFT: "Draft",
    MarketPhase.APPLICATIONS: "Applications",
    MarketPhase.ASSIGNMENT: "Assignment",
    MarketPhase.OFFERS: "Offers",
    MarketPhase.MARKET_DAYS: "Market Days",
    MarketPhase.ARCHIVED: "Archived",
}


@pytest.mark.parametrize("phase", list(MarketPhase))
def test_every_phase_reads_the_way_the_front_end_names_it(phase: MarketPhase) -> None:
    assert phase_label(phase) == FRONT_END_PHASE_LABELS[phase]


def test_every_phase_is_covered() -> None:
    assert set(FRONT_END_PHASE_LABELS) == set(MarketPhase)


def test_the_stage_is_review_on_a_google_form_market() -> None:
    assert phase_label(MarketPhase.APPLICATIONS, IntakeMode.CSV) == "Review"
    assert phase_label(MarketPhase.APPLICATIONS, IntakeMode.FORM) == "Applications"
    assert phase_label(MarketPhase.ASSIGNMENT, IntakeMode.CSV) == "Assignment"


def test_no_label_leaks_the_stored_spelling() -> None:
    for phase in MarketPhase:
        assert "_" not in phase_label(phase)
