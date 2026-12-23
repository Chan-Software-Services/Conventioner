import os
import sys
from datetime import datetime

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from csv_import import normalized_submitted_at  # noqa: E402


class TestTheFormatsAFormActuallyWrites:
    @pytest.mark.parametrize("raw,expected", [
        ("9/12/2025 18:22:56", "2025-09-12T18:22:56"),
        ("9/27/2025 9:04:01", "2025-09-27T09:04:01"),
        ("9/27/2025 23:49:25", "2025-09-27T23:49:25"),
        ("09/12/2025 18:22:56", "2025-09-12T18:22:56"),
        ("9/12/2025 6:22:56 PM", "2025-09-12T18:22:56"),
        ("9/12/2025 6:22:56 AM", "2025-09-12T06:22:56"),
        ("9/12/2025", "2025-09-12T00:00:00"),
    ])
    def test_it_becomes_iso(self, raw, expected):
        assert normalized_submitted_at(raw) == expected

    def test_iso_is_left_alone(self):
        assert normalized_submitted_at("2026-07-01T00:00:00+00:00") == "2026-07-01T00:00:00+00:00"

    def test_blank_is_absent_rather_than_wrong(self):
        assert normalized_submitted_at("") is None
        assert normalized_submitted_at("   ") is None
        assert normalized_submitted_at(None) is None

    def test_something_that_is_not_a_time_is_refused(self):
        with pytest.raises(ValueError):
            normalized_submitted_at("last tuesday")
        with pytest.raises(ValueError):
            normalized_submitted_at("13/45/2025 99:99:99")


class TestWhatNormalisingBuys:
    def test_the_solver_can_read_every_normalised_value(self):
        from assignment.assignment import _as_magnitude

        for raw in ("9/12/2025 18:22:56", "9/27/2025 9:04:01", "9/27/2025 23:49:25"):
            assert _as_magnitude(normalized_submitted_at(raw)) is not None, (
                f"{raw!r} still scores math.inf, so the priority rule still orders nothing"
            )

    def test_text_order_now_matches_time_order(self):
        raw = [
            "9/27/2025 23:49:25",
            "9/12/2025 18:22:56",
            "9/27/2025 9:04:01",
            "10/1/2025 8:00:00",
        ]
        iso = [normalized_submitted_at(r) for r in raw]

        assert sorted(iso) == [normalized_submitted_at(r) for r in sorted(
            raw, key=lambda s: datetime.strptime(s, "%m/%d/%Y %H:%M:%S")
        )]

    def test_the_five_day_fixture_orders_chronologically_as_text(self):
        import csv

        path = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                            "test_data", "google_forms", "five-day-grid.csv")
        with open(path, newline="", encoding="utf-8") as handle:
            rows = list(csv.reader(handle))
        stamps = [r[1] for r in rows[1:] if len(r) > 1 and r[1]]
        iso = [normalized_submitted_at(s) for s in stamps]

        by_text = sorted(iso)
        by_time = sorted(iso, key=lambda s: datetime.fromisoformat(s))

        assert by_text == by_time
