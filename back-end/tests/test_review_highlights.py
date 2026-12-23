import pytest

import api.markets as MarketsApi
import market_write as MarketWrite
import api.permissions as PermissionsApi
from conftest import FakeMarketsCollection, stored_market
from client_errors import ForbiddenError
from datatypes import MarketPhase, MarketRole


@pytest.fixture
def markets(monkeypatch):
    fake = FakeMarketsCollection(stored_market(MarketPhase.APPLICATIONS))
    monkeypatch.setattr(MarketsApi, "markets_collection", fake)
    monkeypatch.setattr(MarketWrite, "markets_collection", MarketsApi.markets_collection)
    monkeypatch.setattr(PermissionsApi, "user_has_permission", lambda *_a, **_kw: True)
    return fake


class TestSavingThem:
    def test_it_writes_the_persisted_camelCase_key(self, markets):
        MarketsApi.save_review_highlights(
            "market-123", ["business_name", "essential_full_name"], "user-1"
        )

        assert markets.last_update == {"$set": {
            "reviewHighlights": ["business_name", "essential_full_name"],
            "nothingLeadsTheCard": False,
        }}

    def test_a_repeated_key_is_kept_once_in_the_order_it_was_first_marked(self, markets):
        stored = MarketsApi.save_review_highlights(
            "market-123", ["b", "a", "b", " a ", "c"], "user-1"
        )

        assert stored["reviewHighlights"] == ["b", "a", "c"]

    def test_blank_keys_are_dropped_rather_than_stored(self, markets):
        stored = MarketsApi.save_review_highlights("market-123", ["", "  ", "a"], "user-1")
        assert stored["reviewHighlights"] == ["a"]

    def test_clearing_them_is_a_write_of_the_empty_list(self, markets):
        stored = MarketsApi.save_review_highlights("market-123", [], "user-1")
        assert stored == {"reviewHighlights": [], "nothingLeadsTheCard": False}
        assert markets.last_update == {"$set": {"reviewHighlights": [], "nothingLeadsTheCard": False}}

    def test_it_is_refused_to_anyone_below_editor(self, markets, monkeypatch):
        monkeypatch.setattr(
            PermissionsApi,
            "user_has_permission",
            lambda _user, _market, role, *_a, **_kw: role != MarketRole.EDITOR,
        )

        with pytest.raises(ForbiddenError):
            MarketsApi.save_review_highlights("market-123", ["a"], "user-1")

    def test_an_unknown_market_is_not_found(self, monkeypatch):
        monkeypatch.setattr(MarketsApi, "markets_collection", FakeMarketsCollection(None))
        monkeypatch.setattr(MarketWrite, "markets_collection", MarketsApi.markets_collection)

        with pytest.raises(MarketsApi.MarketNotFoundError):
            MarketsApi.save_review_highlights("market-123", ["a"], "user-1")

    def test_a_locked_form_does_NOT_lock_the_highlights(self, markets, monkeypatch):
        monkeypatch.setattr(
            MarketsApi.ApplicationsApi, "count_applications_for_market", lambda _id: 3
        )
        assert MarketsApi.application_form_lock_reason(
            MarketsApi.market_from_document(stored_market(MarketPhase.APPLICATIONS))
        )

        assert MarketsApi.save_review_highlights("market-123", ["a"], "user-1")["reviewHighlights"] == ["a"]
