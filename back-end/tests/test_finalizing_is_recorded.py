import pytest

import api.markets as MarketsApi
from datatypes import MarketPhase


def _doc(**overrides):
    base = {"id": "m-1", "name": "A Market", "phase": MarketPhase.DRAFT.value}
    base.update(overrides)
    return base


class TestWhatTheTransitionStamps:
    def test_opening_applications_from_draft_stamps_the_form(self):
        update = MarketsApi.finalization_update(
            MarketPhase.DRAFT.value, MarketPhase.APPLICATIONS.value, _doc()
        )

        assert list(update) == ["applicationForm"]
        assert update["applicationForm"]["publishedAt"]

    def test_it_stamps_onto_an_existing_form_without_disturbing_its_fields(self):
        document = _doc(applicationForm={"fields": [{"key": "shop", "label": "Shop", "type": "text"}]})

        update = MarketsApi.finalization_update(
            MarketPhase.DRAFT.value, MarketPhase.APPLICATIONS.value, document
        )

        assert list(update) == ["applicationForm.publishedAt"]
        assert update["applicationForm.publishedAt"]

    def test_a_market_with_no_stored_form_still_gets_a_stamp(self):
        update = MarketsApi.finalization_update(
            MarketPhase.DRAFT.value, MarketPhase.APPLICATIONS.value, _doc(applicationForm=None)
        )

        assert update["applicationForm"]["fields"] == []
        assert update["applicationForm"]["publishedAt"]

    def test_returning_to_draft_clears_the_stamp(self):
        document = _doc(
            phase=MarketPhase.APPLICATIONS.value,
            applicationForm={"fields": [], "publishedAt": "2026-09-01T00:00:00+00:00"},
        )

        update = MarketsApi.finalization_update(
            MarketPhase.APPLICATIONS.value, MarketPhase.DRAFT.value, document
        )

        assert update == {"applicationForm.publishedAt": None}

    def test_publishing_straight_from_draft_does_not_stamp(self):
        update = MarketsApi.finalization_update(
            MarketPhase.DRAFT.value, MarketPhase.ARCHIVED.value, _doc()
        )

        assert update == {}

    @pytest.mark.parametrize(
        "from_phase,to_phase",
        [
            (MarketPhase.APPLICATIONS.value, MarketPhase.ASSIGNMENT.value),
            (MarketPhase.ASSIGNMENT.value, MarketPhase.MARKET_DAYS.value),
            (MarketPhase.MARKET_DAYS.value, MarketPhase.ARCHIVED.value),
        ],
    )
    def test_every_other_move_leaves_the_stamp_alone(self, from_phase, to_phase):
        document = _doc(phase=from_phase, applicationForm={"fields": [], "publishedAt": "2026-09-01T00:00:00+00:00"})

        assert MarketsApi.finalization_update(from_phase, to_phase, document) == {}

    def test_returning_to_draft_with_no_form_writes_nothing(self):
        update = MarketsApi.finalization_update(
            MarketPhase.APPLICATIONS.value, MarketPhase.DRAFT.value, _doc(applicationForm=None)
        )

        assert update == {}
