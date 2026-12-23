import csv
import os

import pytest

from csv_import import column_groups

FIXTURE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "test_data", "google_forms",
                       "five-day-grid.csv")

MARKET_DAYS = [
    "Monday, October 20",
    "Tuesday, October 21",
    "Wednesday, October 22",
    "Thursday, October 23",
    "Friday, October 24",
]


@pytest.fixture(scope="module")
def rows():
    with open(FIXTURE, newline="", encoding="utf-8") as handle:
        return list(csv.reader(handle))


@pytest.fixture(scope="module")
def headers(rows):
    return rows[0]


class TestTheFixtureStillHasTheShapesItExistsFor:
    def test_the_grid_headers_span_several_lines(self, headers):
        multiline = [h for h in headers if "\n" in h]
        assert len(multiline) >= 5, "the multi-line grid headers are the whole point of this fixture"

    def test_timestamps_are_unpadded_month_and_hour(self, rows):
        stamps = [r[1] for r in rows[1:] if len(r) > 1 and r[1]]
        assert stamps
        assert any(s.split("/")[0].lstrip("0") == s.split("/")[0] and len(s.split("/")[0]) == 1
                   for s in stamps)
        assert any(len(s.split(" ")[1].split(":")[0]) == 1 for s in stamps)

    def test_a_grid_cell_holds_a_set_of_values_and_none_means_unavailable(self, rows):
        cells = {r[19] for r in rows[1:] if len(r) > 19}
        assert "None" in cells
        assert any("," in c for c in cells)

    def test_free_text_answers_do_not_match_the_contract_vocabulary(self, rows):
        choices = {r[25] for r in rows[1:] if len(r) > 25 and r[25]}
        assert choices == {"Full table", "Half table", "Either"}

    def test_it_carries_a_market_sized_number_of_rows(self, rows):
        assert len(rows) - 1 == 237

    def test_it_names_nobody(self, rows):
        emails = [r[2] for r in rows[1:] if len(r) > 2 and "@" in r[2]]
        assert emails
        assert all(e.endswith("@example.com") for e in emails)


class TestGridDetectionOnAFormsHeader:
    def test_the_five_day_columns_are_one_question(self, headers):
        groups = column_groups(headers)

        day_groups = [g for g in groups if len(g.columns) == 5]
        assert day_groups, (
            "the day grid was not detected as one question - a form's grid header spans lines, and "
            "the pattern must match across them"
        )
        assert day_groups[0].columns == [19, 20, 21, 22, 23]

    def test_each_column_carries_the_day_it_asks_about(self, headers):
        group = next(g for g in column_groups(headers) if len(g.columns) == 5)

        assert group.options == MARKET_DAYS

    def test_the_stem_reads_as_one_line(self, headers):
        group = next(g for g in column_groups(headers) if len(g.columns) == 5)

        assert "\n" not in group.stem
        assert group.stem.startswith("For each market day, tick every table tier")
        assert "  " not in group.stem, "collapsed whitespace, not just stripped newlines"

    def test_no_other_columns_are_swept_into_a_group(self, headers):
        grouped = {index for group in column_groups(headers) for index in group.columns}

        assert grouped == {19, 20, 21, 22, 23}


class TestALoneBracketedColumnIsStillNotAGroup:
    def test_even_when_its_question_spans_lines(self):
        headers = [
            "Email Address",
            "Which days can you attend?\n\nNOTE:\n- Pick one.\n [Monday, November 17]",
        ]

        assert column_groups(headers) == []
