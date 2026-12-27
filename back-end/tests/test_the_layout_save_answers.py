import copy
import json
from pathlib import Path

import pytest

from conftest import stored_market
from test_the_plan_holds_layouts import MARKET_ID, client, market  # noqa: F401

import api.markets as MarketsApi
import layout as Layout
from api.floorplans_save import STALE_LAYOUT
from assignment.utils import convert_keys_to_camel_case
from datatypes import MarketPhase
from market_documents import market_from_document

CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "layout_save_answers.json").read_text("utf-8"))

UPPER = {"id": "loc-upper", "name": "Upper Hall"}
GOLD_TIER = {"id": 0, "name": "Gold"}


def _tables_in(floorplan, section_id):
    return sum(table["sectionId"] == section_id for table in floorplan["tables"])


def _plan(floorplan):
    return {
        "priority": [], "marketDates": [{"date": "2099-08-01"}],
        "tiers": [GOLD_TIER],
        "locations": [UPPER, {"id": "loc-lower", "name": "Lower Hall"}],
        "sections": [
            {"id": "gold", "name": "Gold row", "count": _tables_in(floorplan, "gold"),
             "location": UPPER, "tier": GOLD_TIER},
            {"id": "silver", "name": "Silver row", "count": _tables_in(floorplan, "silver"),
             "location": UPPER, "tier": GOLD_TIER},
        ],
        "tableTypes": [
            {"id": "six-foot", "name": "Standard 6 ft", "widthMm": 1830, "depthMm": 760},
            {"id": "round", "name": "Round", "widthMm": 1500, "depthMm": 1500},
        ],
        "assignmentOptions": {},
        "floorplans": [copy.deepcopy(floorplan)],
    }


def _hold(market, case):
    phase = MarketPhase.ASSIGNMENT if case["settled"] else MarketPhase.DRAFT
    market.doc = stored_market(
        phase, roles={"user-owner": "owner"}, setupObject=_plan(case["held"]))


def _layout_held(market):
    [floorplan] = market_from_document(market.doc).setup_object.floorplans
    return convert_keys_to_camel_case(floorplan.model_dump())


def _words(market):
    return {
        "stale": STALE_LAYOUT,
        "settled": MarketsApi.setup_lock_reason(market_from_document(market.doc)),
        "numbering": Layout.NUMBERING,
        "uncalibrated": Layout.NOT_CALIBRATED,
    }


class TestTheSaveRouteAnswersTheSharedCases:

    @pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
    def test_each_case_is_answered_and_stored_as_the_table_says(
            self, client, market, case):  # noqa: F811
        _hold(market, case)
        before = _layout_held(market)

        response = client.post("/floorplans/save-to-market", json={
            "market_id": MARKET_ID, "floorplan": case["sent"], "revision": case["revision"]})

        answer = response.get_json()
        assert response.status_code == case["status"], answer
        if case["refusal"]:
            assert answer["error"] == _words(market)[case["refusal"]]
            assert _layout_held(market) == before
        else:
            assert _layout_held(market) == before | case["stored"]
            assert answer["floorplan"] == _layout_held(market)
