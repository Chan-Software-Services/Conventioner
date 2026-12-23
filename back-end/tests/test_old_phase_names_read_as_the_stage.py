import pytest

import api.applicants as ApplicantsApi
import api.market_actions as Actions
import api.markets as MarketsApi
from conftest import FakeMarketsCollection, let_in, stored_market
from datatypes import (
    Application,
    ApplicationStatus,
    MarketPhase,
    applications_stopped_from_market_document,
    phase_from_market_document,
)
from market_documents import market_from_document
import market_write as MarketWrite


def _old(phase, intake_mode, **overrides):
    doc = stored_market(MarketPhase.APPLICATIONS, intakeMode=intake_mode, **overrides)
    doc["phase"] = phase
    doc["isDraft"] = False
    return doc


@pytest.fixture
def imported(applications):
    applications.insert_one(Application(
        market_id="market-123", applicant_email="vendor@example.com", form_data={},
        status=ApplicationStatus.OPEN,
    ).model_dump())


@pytest.mark.parametrize("phase", ["applications_open", "applications_closed", "review"])
def test_each_old_name_reads_as_the_stage_on_a_form_market(phase):
    assert phase_from_market_document(_old(phase, "form")) is MarketPhase.APPLICATIONS


@pytest.mark.parametrize("phase", ["applications_open", "applications_closed", "review"])
def test_each_old_name_reads_as_review_on_a_google_form_market_holding_responses(phase, imported):
    assert phase_from_market_document(_old(phase, "csv")) is MarketPhase.APPLICATIONS


def test_a_google_form_market_that_imported_nothing_reads_as_draft():
    assert phase_from_market_document(_old("applications_open", "csv")) is MarketPhase.DRAFT
    assert phase_from_market_document(_old("applications_open", None)) is MarketPhase.DRAFT


@pytest.mark.parametrize("phase, stopped", [
    ("applications_open", False), ("applications_closed", True), ("review", True),
])
def test_a_form_market_whose_applications_had_closed_reads_as_stopped(phase, stopped):
    doc = _old(phase, "form")

    assert applications_stopped_from_market_document(doc) is stopped
    assert market_from_document(doc).applications_stopped is stopped
    assert ApplicantsApi.takes_applications(doc) is not stopped


def test_the_stored_fact_wins_once_written():
    doc = _old("applications_closed", "form", applicationsStopped=False)

    assert applications_stopped_from_market_document(doc) is False
    assert ApplicantsApi.takes_applications(doc) is True


def test_a_google_form_market_is_never_read_as_stopped(imported):
    assert applications_stopped_from_market_document(_old("review", "csv")) is False


def test_reading_writes_nothing(monkeypatch):
    markets = FakeMarketsCollection(_old("review", "form"))
    monkeypatch.setattr(MarketsApi, "markets_collection", markets)

    MarketsApi.load_market_context("market-123")

    assert markets.last_update is None
    assert markets.doc["phase"] == "review"


def test_a_move_from_an_old_name_writes_the_new_one(monkeypatch):
    markets = FakeMarketsCollection(_old("review", "form"))
    monkeypatch.setattr(MarketWrite, "markets_collection", markets)

    MarketsApi.apply_phase_transition(markets.doc, "draft", by="owner@example.com")

    assert markets.doc["phase"] == "draft"
    assert markets.last_update["$push"]["phaseHistory"]["$each"][0]["phase"] == "applications"


def test_a_stop_is_taken_on_a_market_still_stored_under_an_old_name(monkeypatch):
    from conftest import FakeSlugMarketsCollection
    import db_config

    markets = FakeSlugMarketsCollection(_old("applications_open", "form"))

    class _Db(dict):
        def __getitem__(self, _name):
            return markets
    monkeypatch.setattr(db_config, "get_database", lambda *_a, **_kw: _Db())
    monkeypatch.setattr(MarketWrite, "markets_collection", markets)

    body, status = ApplicantsApi.set_applications_stopped(
        "market-123", True, let_in(Actions.STOP_APPLICATIONS, "market-123", "owner@example.com"))

    assert status == 200, body
    [stored] = markets.docs
    assert (stored["phase"], stored["applicationsStopped"]) == ("applications_open", True)


def test_a_history_naming_the_old_phases_reads_as_having_entered_the_stage():
    import phase_record as PhaseRecord

    doc = stored_market(MarketPhase.ARCHIVED, phaseHistory=[
        {"phase": "draft", "enteredAt": "2026-10-01T00:00:00+00:00", "by": "owner@example.com"},
        {"phase": "applications_open", "enteredAt": "2026-10-02T00:00:00+00:00", "by": None},
        {"phase": "review", "enteredAt": "2026-10-03T00:00:00+00:00", "by": None},
        {"phase": "archived", "enteredAt": "2026-10-04T00:00:00+00:00", "by": None},
    ])

    reached = PhaseRecord.phases_reached(doc, lambda _id: False)

    assert reached.complete
    assert reached.phases == {"draft", "applications", "archived"}
