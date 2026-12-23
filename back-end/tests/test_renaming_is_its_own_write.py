import pytest

from conftest import FakeSlugMarketsCollection, stored_market

import api.markets as MarketsApi
import market_write as MarketWrite
import api.permissions as PermissionsApi
from client_errors import BadRequestError
from datatypes import MarketPhase, MarketRole


@pytest.fixture
def market(monkeypatch):
    checked = {}

    def permission(_user, _market, role, *_args, **_kwargs):
        checked["role"] = role
        return True

    def at(phase=MarketPhase.DRAFT):
        fake = FakeSlugMarketsCollection(
            [
                stored_market(phase=phase, name="Spring Market", id="market-123"),
                stored_market(name="Café Market", id="market-cafe"),
            ]
        )
        monkeypatch.setattr(MarketsApi, "markets_collection", fake)
        monkeypatch.setattr(MarketWrite, "markets_collection", MarketsApi.markets_collection)
        return fake

    monkeypatch.setattr(PermissionsApi, "user_has_permission", permission)
    at.checked = checked
    return at


def test_a_draft_is_renamed_and_its_address_moves_with_it(market):
    collection = market()

    MarketsApi.rename_market("market-123", "Autumn Market", "user-1")

    assert collection.last_update["$set"] == {"name": "Autumn Market", "slug": "autumn-market"}


def test_it_requires_the_role_renaming_always_required(market):
    market()

    MarketsApi.rename_market("market-123", "Autumn Market", "user-1")

    assert market.checked["role"] == MarketRole.EDITOR


@pytest.mark.parametrize(
    "phase", [p for p in MarketPhase if p not in (MarketPhase.DRAFT, MarketPhase.ARCHIVED)]
)
def test_after_draft_the_name_is_the_address_that_was_shared(market, phase):
    collection = market(phase=phase)

    with pytest.raises(BadRequestError, match="already been shared"):
        MarketsApi.rename_market("market-123", "Autumn Market", "user-1")

    assert collection.last_update is None


def test_a_taken_address_is_refused(market):
    collection = market()

    with pytest.raises(BadRequestError, match="web address"):
        MarketsApi.rename_market("market-123", "Cafe Market", "user-1")

    assert collection.last_update is None


@pytest.mark.parametrize("name", ["", "   "])
def test_a_market_must_be_called_something(market, name):
    market()

    with pytest.raises(BadRequestError, match="name"):
        MarketsApi.rename_market("market-123", name, "user-1")
