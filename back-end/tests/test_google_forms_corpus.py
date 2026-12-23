import csv
import hashlib
import importlib.util
import json
import os
from collections import Counter

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
CORPUS = os.path.join(HERE, "test_data", "google_forms")

_spec = importlib.util.spec_from_file_location(
    "synthetic_form_exports", os.path.join(HERE, "fixtures", "synthetic_form_exports.py"))
generator = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(generator)

SHAPES = {
    "days-as-one-question": (294, 12, "8c65f977205563ba", 6, {"Full table": 170, "Half table": 117}),
    "four-day-grid": (361, 30, "2f3edddd593cd11b", 22,
                      {"Full table only": 154, "Either": 106, "Half table only": 99}),
    "no-timestamp": (237, 28, "198e45b6d32a99fd", 23,
                     {"Full table": 87, "Either": 66, "Half table": 65, "Full table, Either": 11,
                      "Half table, Either": 6, "Full table, Half table": 2}),
    "five-day-grid": (237, 30, "8c07a995dbc30840", 25,
                      {"Full table": 89, "Either": 86, "Half table": 62}),
    "team-status-column": (250, 35, "65b7f619ebd722f4", 30,
                           {"Full table": 87, "Either": 85, "Half table": 75, "TEST": 1}),
}


def _read(name):
    with open(os.path.join(CORPUS, f"{name}.csv"), newline="", encoding="utf-8") as handle:
        return list(csv.reader(handle))


def test_the_corpus_is_exactly_the_generators_files():
    made = sorted(form.file for form in generator.FORMS)
    assert sorted(os.listdir(CORPUS)) == made
    assert sorted(f"{name}.csv" for name in SHAPES) == made


@pytest.mark.parametrize("name", SHAPES)
def test_each_copy_keeps_its_rows_and_header(name):
    rows, columns, header_hash, _, _ = SHAPES[name]
    export = _read(name)
    assert len(export) - 1 == rows
    assert len(export[0]) == columns
    assert hashlib.sha256(json.dumps(export[0]).encode()).hexdigest()[:16] == header_hash


@pytest.mark.parametrize("name", SHAPES)
def test_each_copy_keeps_how_often_its_table_sizes_were_chosen(name):
    _, _, _, column, counts = SHAPES[name]
    export = _read(name)
    assert "half table or full table" in export[0][column].lower()
    answers = Counter(row[column] for row in export[1:])
    assert {answer: answers[answer] for answer in counts} == counts
