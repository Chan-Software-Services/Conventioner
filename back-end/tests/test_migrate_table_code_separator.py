import copy
from types import SimpleNamespace

from datatypes import table_code_sort_key
from migrate_table_code_separator import migrate, rewritten_code


class FakeCollection:
    def __init__(self, docs):
        self.docs = docs

    def find(self, query):
        assert query == {"assignmentObject.vendorAssignments.0": {"$exists": True}}
        return [
            copy.deepcopy(doc)
            for doc in self.docs
            if (doc.get("assignmentObject") or {}).get("vendorAssignments")
        ]

    def update_one(self, query, update):
        for doc in self.docs:
            if doc["_id"] != query["_id"]:
                continue
            for path, value in update["$set"].items():
                target = doc
                parts = path.split(".")
                for part in parts[:-1]:
                    target = target[int(part)] if part.isdigit() else target[part]
                target[parts[-1]] = value
            return SimpleNamespace(modified_count=1)
        raise AssertionError(f"no such document: {query}")


class FakeDatabase:
    def __init__(self, docs):
        self.markets = FakeCollection(docs)


def market(section_names, codes, unassigned=None):
    return {
        "_id": 1,
        "id": "m1",
        "setupObject": {"sections": [{"name": name} for name in section_names]},
        "assignmentObject": {
            "vendorAssignments": [{"tableCode": code} for code in codes],
            "assignmentStatistics": {"unassignedTables": unassigned or {}},
        },
    }


def codes(db):
    return [p["tableCode"] for p in db.markets.docs[0]["assignmentObject"]["vendorAssignments"]]


class TestRewritingOneCode:
    def test_separates_a_concatenated_code(self):
        assert rewritten_code("Front Row1", ["Front Row"]) == "Front Row 1"

    def test_leaves_a_code_that_already_carries_its_separator(self):
        assert rewritten_code("Front Row 1", ["Front Row"]) is None

    def test_leaves_a_code_no_section_claims(self):
        assert rewritten_code("Balcony7", ["Front Row"]) is None

    def test_prefers_the_longest_matching_section_name(self):
        assert rewritten_code("Hall 21", ["Hall", "Hall 2"]) == "Hall 2 1"

    def test_leaves_a_code_whose_remainder_is_not_a_number(self):
        assert rewritten_code("Front RowA", ["Front Row"]) is None


class TestMigratingAMarket:
    def test_rewrites_every_placement(self):
        db = FakeDatabase([market(["Front Row"], ["Front Row1", "Front Row2"])])
        migrate(db)
        assert codes(db) == ["Front Row 1", "Front Row 2"]

    def test_is_idempotent(self):
        db = FakeDatabase([market(["Front Row"], ["Front Row1"])])
        migrate(db)
        migrate(db)
        assert codes(db) == ["Front Row 1"]

    def test_rewrites_the_unassigned_table_entries_too(self):
        db = FakeDatabase([
            market(
                ["Front Row"],
                ["Front Row1"],
                unassigned={"2026-11-21": [{"tableCode": "Front Row2", "tableChoice": "Full Table"}]},
            )
        ])
        migrate(db)
        entries = db.markets.docs[0]["assignmentObject"]["assignmentStatistics"]["unassignedTables"]
        assert entries["2026-11-21"][0]["tableCode"] == "Front Row 2"

    def test_leaves_a_market_whose_sections_are_gone(self):
        db = FakeDatabase([market([], ["Front Row1"])])
        migrate(db)
        assert codes(db) == ["Front Row1"]


class TestOrderingTableCodes:
    def test_counts_the_way_a_person_counts(self):
        codes = ["Front Row 1", "Front Row 10", "Front Row 11", "Front Row 2", "Front Row 3"]

        assert sorted(codes, key=table_code_sort_key) == [
            "Front Row 1", "Front Row 2", "Front Row 3", "Front Row 10", "Front Row 11",
        ]

    def test_keeps_sections_apart(self):
        codes = ["Garden 2", "Front Row 10", "Garden 1", "Front Row 2"]

        assert sorted(codes, key=table_code_sort_key) == [
            "Front Row 2", "Front Row 10", "Garden 1", "Garden 2",
        ]

    def test_lists_a_code_with_no_number_rather_than_refusing_it(self):
        assert sorted(["Stage", "Front Row 2"], key=table_code_sort_key) == ["Front Row 2", "Stage"]

    def test_handles_a_section_name_that_ends_in_a_digit(self):
        assert sorted(["Hall 2 10", "Hall 2 2"], key=table_code_sort_key) == ["Hall 2 2", "Hall 2 10"]
