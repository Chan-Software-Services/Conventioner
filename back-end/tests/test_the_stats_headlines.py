import copy

import pytest

from conftest import FakeMarketsCollection, stored_market
from test_a_vendors_payments import PLAN
from test_the_payments_page import EDITOR, MARKET, PAID, SEATS, pay

import api.markets as MarketsApi
import api.payments as PaymentsApi
import api.permissions as PermissionsApi
import api.placements as PlacementsApi
import market_stats as MarketStats
from datatypes import MarketPhase
import market_write as MarketWrite

VENDORS = sorted({email for email, *_ in SEATS} | set(PAID) | {"eve@example.com"})


def _live(plan=PLAN):
    return FakeMarketsCollection(stored_market(phase=MarketPhase.MARKET_DAYS, setupObject=copy.deepcopy(plan)))


@pytest.fixture
def applied(monkeypatch, applications):
    monkeypatch.setattr(PermissionsApi, "user_has_permission", lambda *_a, **_k: True)
    for email in VENDORS:
        applications.insert_one({"id": f"app-{email}", "market_id": MARKET,
                                 "applicant_email": email, "form_data": {},
                                 "status": "reviewer_approved", "application_type": "main"})

    def on(live):
        monkeypatch.setattr(MarketsApi, "markets_collection", live)
        monkeypatch.setattr(MarketWrite, "markets_collection", live)
        return live
    return on


def _seat_and_pay():
    for email, date, table, choice in SEATS:
        PlacementsApi.write_placement(
            MARKET, {"email": email, "date": date, "table_code": table, "table_choice": choice},
            EDITOR)
    for email, cents in PAID.items():
        pay(email, cents)


NOT_APPROVED = [
    ("fay@example.com", "under_review", "2099-05-07", "Landing 2"),
    ("gus@example.com", "reviewer_rejected", "2099-05-08", "Landing 2"),
]


def _place_the_not_approved(applications):
    for email, status, date, table in NOT_APPROVED:
        applications.insert_one({"id": f"app-{email}", "market_id": MARKET,
                                 "applicant_email": email, "form_data": {},
                                 "status": status, "application_type": "main"})
        PlacementsApi.write_placement(
            MARKET, {"email": email, "date": date, "table_code": table,
                     "table_choice": "Full Table"},
            EDITOR)


def headlines():
    market = MarketsApi.load_market_context(MARKET).market
    return MarketStats.stats_for_market(market)["headlines"]


class TestThePlacements:
    def test_each_figure_is_the_assignments_pages(self, applied, market_records):
        applied(_live())
        _seat_and_pay()

        strip, status = MarketsApi.get_assignment_statistics(MARKET, EDITOR)
        tables, _ = MarketsApi.get_market_tables(MARKET, EDITOR)
        assert status == 200
        empty = [row for row in tables["rows"] if not any(row["assignmentSlots"])]

        assert headlines()["placements"] == {
            "tableDaysUsed": strip["totalAssignedTables"],
            "tableDays": strip["totalTables"],
            "tableDaysFree": len(empty),
            "unassigned": len(strip["unassignedVendors"]),
        }
        assert headlines()["placements"] == {
            "tableDaysUsed": 4, "tableDays": 8, "tableDaysFree": 4, "unassigned": 2}

    def test_an_applicant_placed_while_not_approved_is_counted_as_the_page_counts_them(
            self, applied, applications, market_records):
        applied(_live())
        _seat_and_pay()
        _place_the_not_approved(applications)

        strip, status = MarketsApi.get_assignment_statistics(MARKET, EDITOR)
        tables, _ = MarketsApi.get_market_tables(MARKET, EDITOR)
        assert status == 200
        empty = [row for row in tables["rows"] if not any(row["assignmentSlots"])]

        assert headlines()["placements"] == {
            "tableDaysUsed": strip["totalAssignedTables"],
            "tableDays": strip["totalTables"],
            "tableDaysFree": len(empty),
            "unassigned": len(strip["unassignedVendors"]),
        }
        assert headlines()["placements"] == {
            "tableDaysUsed": 6, "tableDays": 8, "tableDaysFree": 2, "unassigned": 2}

    def test_nothing_is_counted_before_an_assignment_is_stored(self, applied, market_records):
        applied(_live())

        assert headlines()["placements"] is None


class TestTheMoney:
    def test_each_figure_is_the_payments_pages(self, applied, market_records):
        applied(_live())
        _seat_and_pay()

        totals = PaymentsApi.market_payments(MARKET, EDITOR)["totals"]
        assert headlines()["money"] == {
            "currency": "CAD",
            "owedCents": totals["owedCents"],
            "paidCents": totals["paidCents"],
            "stillOwedCents": totals["stillOwedCents"],
        } == {"currency": "CAD", "owedCents": 11750, "paidCents": 10000, "stillOwedCents": 3500}

    def test_an_applicant_placed_while_not_approved_is_counted_as_the_page_counts_them(
            self, applied, applications, market_records):
        applied(_live())
        _seat_and_pay()
        _place_the_not_approved(applications)

        totals = PaymentsApi.market_payments(MARKET, EDITOR)["totals"]
        assert headlines()["money"] == {
            "currency": "CAD",
            "owedCents": totals["owedCents"],
            "paidCents": totals["paidCents"],
            "stillOwedCents": totals["stillOwedCents"],
        } == {"currency": "CAD", "owedCents": 17750, "paidCents": 10000, "stillOwedCents": 9500}

    def test_a_market_without_prices_tells_no_money(self, applied, market_records):
        applied(_live({**PLAN, "pricing": None}))
        _seat_and_pay()

        assert headlines()["money"] is None
        assert headlines()["placements"] is not None

    def test_a_priced_market_with_nobody_to_count_tells_no_money(self, applied, market_records):
        applied(_live())

        assert headlines()["money"] is None
