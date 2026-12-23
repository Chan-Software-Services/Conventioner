from types import SimpleNamespace

import pytest

from market_documents import MARKETS_COLLECTION
from test_choosing_reviewers_deals_the_open_applications import (
    MARKET, the_market, the_people_sign_in,
)
from test_every_order_of_a_deal import (  # noqa: F401  (collected here, over this world)
    TestAChangeAtEveryStepOfAnArrival, TestAChangeAtEveryStepOfAReturn,
    TestAnArrivalAtEveryStepOfAChange, TestAReturnAtEveryStepOfAChange, TestEveryLetGoLooksAgain,
    TestTheMarketsHold, TestTwoArrivalsAtOnce,
)

import api.markets as MarketsApi
import review_team as ReviewTeam


@pytest.fixture
def world(monkeypatch, real_db, applications, market_records):
    markets = real_db[MARKETS_COLLECTION]
    assert MarketsApi.markets_collection.full_name == ReviewTeam.markets_collection.full_name == (
        markets.full_name)

    def market(phase=None, **overrides):
        markets.delete_many({"id": MARKET})
        markets.insert_one(the_market(**({"phase": phase} if phase else {}), **overrides))
        return markets

    the_people_sign_in(monkeypatch)
    world = SimpleNamespace(
        market=market, applications=applications, history=market_records.history, markets=markets)
    market()
    return world
