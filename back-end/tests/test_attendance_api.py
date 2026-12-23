import pytest

import api.attendance as AttendanceApi
from conftest import FakeApplicationsCollection, at_the_door
from datatypes import MarketPhase
from market_documents import market_by_slug, market_name_slug


def running_market_at(slug):
    return market_by_slug(AttendanceApi.markets_collection, slug, (MarketPhase.MARKET_DAYS,))


def _market_with_assignment():
    return {
        "id": "market-123",
        "name": "Test Market",
        "creationDate": "2026-01-01T00:00:00Z",
        "roles": {"user-123": "owner"},
        "modificationList": [],
        "isDraft": False,
        "phase": "market_days",
        "assignmentObject": {
            "assignmentDate": "",
            "vendorAssignments": [
                {
                    "email": "vendor@example.com",
                    "date": "2026-05-01",
                    "tableCode": "A1",
                    "tableChoice": "Full Table",
                    "section": "A",
                    "tier": "Gold",
                    "location": "Main Hall",
                }
            ],
            "assignmentStatistics": None,
        },
    }


def test_record_attendance_validates_input(monkeypatch):
    result, status = AttendanceApi.record_attendance(at_the_door(""), "v@example.com", "2026-05-01")
    assert status == 400
    result, status = AttendanceApi.record_attendance(at_the_door("m"), "", "2026-05-01")
    assert status == 400
    result, status = AttendanceApi.record_attendance(at_the_door("m"), "v@example.com", "")
    assert status == 400


def test_record_attendance_404_when_market_missing(monkeypatch):
    monkeypatch.setattr(AttendanceApi.markets_collection, "find_one", lambda *_a: None)
    result, status = AttendanceApi.record_attendance(
        at_the_door("missing"), "v@example.com", "2026-05-01")
    assert status == 404
    assert result["error"] == "Market not found"


def test_record_attendance_404_when_no_assignment_for_vendor_on_date(monkeypatch):
    monkeypatch.setattr(AttendanceApi.markets_collection, "find_one", lambda *_a: _market_with_assignment())
    result, status = AttendanceApi.record_attendance(
        at_the_door("market-123"), "other@example.com", "2026-05-01")
    assert status == 404
    assert "No assignment" in result["error"]


def test_record_attendance_upserts_with_timestamp(monkeypatch):
    fake_coll = FakeApplicationsCollection()
    monkeypatch.setattr(AttendanceApi.markets_collection, "find_one", lambda *_a: _market_with_assignment())
    monkeypatch.setattr(AttendanceApi, "attendance_collection", fake_coll)

    result, status = AttendanceApi.record_attendance(
        at_the_door("market-123"), "Vendor@Example.com", "2026-05-01")
    assert status == 200
    assert result["message"] == "Checked in"
    assert "checkedInAt" in result and result["checkedInAt"]
    [stored] = fake_coll.documents
    assert {key: stored[key] for key in ("market_id", "vendor_email", "date")} == {
        "market_id": "market-123",
        "vendor_email": "vendor@example.com",
        "date": "2026-05-01",
    }
    assert stored["checked_in_at"] == result["checkedInAt"]
    assert stored["table_code"] == "A1"

    result2, status2 = AttendanceApi.record_attendance(
        at_the_door("market-123"), "vendor@example.com", "2026-05-01")
    assert status2 == 200
    assert len(fake_coll.documents) == 1
    assert fake_coll.documents[0]["checked_in_at"] == result2["checkedInAt"]


def test_get_attendance_for_market_returns_camel_case_records(monkeypatch):
    fake_coll = FakeApplicationsCollection()
    fake_coll.documents.extend([
        {"market_id": "m1", "vendor_email": "a@example.com", "date": "2026-05-01", "checked_in_at": "2026-05-01T09:00:00"},
        {"market_id": "m1", "vendor_email": "b@example.com", "date": "2026-05-01", "checked_in_at": "2026-05-01T09:10:00"},
        {"market_id": "m2", "vendor_email": "c@example.com", "date": "2026-05-01", "checked_in_at": "2026-05-01T09:20:00"},
    ])
    monkeypatch.setattr(AttendanceApi, "attendance_collection", fake_coll)

    result, status = AttendanceApi.get_attendance_for_market("m1")
    assert status == 200
    assert len(result) == 2
    assert result[0]["marketId"] == "m1"
    assert result[0]["vendorEmail"] == "a@example.com"
    assert result[0]["checkedInAt"] == "2026-05-01T09:00:00"


def _mongo_matches(doc, query):
    for key, condition in (query or {}).items():
        if key == "$nor":
            if any(_mongo_matches(doc, clause) for clause in condition):
                return False
            continue
        present = key in doc
        if isinstance(condition, dict):
            if "$exists" in condition and present != condition["$exists"]:
                return False
            if "$ne" in condition and doc.get(key) == condition["$ne"]:
                return False
        elif not present or doc[key] != condition:
            return False
    return True


class FakeSlugMarketsCollection:
    def __init__(self, docs):
        self.docs = docs
        self.scanned = []
        self.queries = []

    def find(self, query, projection=None):
        matched = [dict(d) for d in self.docs if _mongo_matches(d, query)]
        self.scanned = [d["id"] for d in matched]
        self.queries.append(query)
        if projection:
            matched = [{k: v for k, v in d.items() if k in projection} for d in matched]
        return iter(matched)

    def find_one(self, query):
        for doc in self.docs:
            if _mongo_matches(doc, query):
                return dict(doc)
        return None


def _slug_market(name, **overrides):
    doc = {"id": name, "name": name, "slug": market_name_slug(name)}
    doc.update(overrides)
    return doc


def test_the_slug_lookup_skips_legacy_draft_without_phase(monkeypatch):
    fake = FakeSlugMarketsCollection([_slug_market("Legacy Draft", isDraft=True)])
    monkeypatch.setattr(AttendanceApi, "markets_collection", fake)

    assert running_market_at("legacy-draft") is None


def test_a_legacy_published_market_is_not_served_until_it_is_migrated(monkeypatch):
    fake = FakeSlugMarketsCollection([_slug_market("Legacy Published", isDraft=False)])
    monkeypatch.setattr(AttendanceApi, "markets_collection", fake)

    assert running_market_at("legacy-published") is None
    assert fake.scanned == ["Legacy Published"], "the prefilter must still let Python judge it"


def test_the_slug_lookup_skips_draft_phase(monkeypatch):
    fake = FakeSlugMarketsCollection([_slug_market("Draft Market", phase="draft", isDraft=True)])
    monkeypatch.setattr(AttendanceApi, "markets_collection", fake)

    assert running_market_at("draft-market") is None


def test_the_slug_lookup_finds_a_running_market(monkeypatch):
    fake = FakeSlugMarketsCollection([
        _slug_market("Draft Market", phase="draft", isDraft=True),
        _slug_market("Live Market", phase="market_days", isDraft=False),
    ])
    monkeypatch.setattr(AttendanceApi, "markets_collection", fake)

    found = running_market_at("live-market")
    assert found is not None and found["name"] == "Live Market"


class TestSlugLookupPrunesInMongo:
    def test_unambiguous_drafts_are_never_decoded(self, monkeypatch):
        fake = FakeSlugMarketsCollection([
            _slug_market("Phase Draft", phase="draft", isDraft=True),
            _slug_market("Legacy Draft", isDraft=True),
            _slug_market("Live Market", phase="market_days", isDraft=False),
        ])
        monkeypatch.setattr(AttendanceApi, "markets_collection", fake)

        running_market_at("live-market")

        assert fake.scanned == ["Live Market"]

    def test_a_draft_the_prune_cannot_rule_out_is_still_rejected_in_python(self, monkeypatch):
        fake = FakeSlugMarketsCollection([_slug_market("Bare Market")])
        monkeypatch.setattr(AttendanceApi, "markets_collection", fake)

        assert running_market_at("bare-market") is None
        assert fake.scanned == ["Bare Market"]

    @pytest.mark.parametrize(
        "overrides",
        [
            {"phase": "market_days", "isDraft": False},
            {"phase": "applications", "isDraft": True},
            {"isDraft": False},
            {"phase": "phase_from_a_future_build", "isDraft": False},
        ],
    )
    def test_the_prune_never_hides_a_market_python_must_judge(self, monkeypatch, overrides):
        fake = FakeSlugMarketsCollection([_slug_market("Live Market", **overrides)])
        monkeypatch.setattr(AttendanceApi, "markets_collection", fake)

        running_market_at("live-market")

        assert fake.scanned == ["Live Market"], "the prefilter hid a document Python had to judge"


class TestSlugLookupQueriesTheStoredSlug:
    def _fake(self, monkeypatch, *docs):
        fake = FakeSlugMarketsCollection(list(docs))
        monkeypatch.setattr(AttendanceApi, "markets_collection", fake)
        return fake

    def test_the_query_names_the_slug(self, monkeypatch):
        fake = self._fake(
            monkeypatch,
            _slug_market("Other Market", phase="market_days", isDraft=False, setupObject={"big": 1}),
            _slug_market("Live Market", phase="market_days", isDraft=False, setupObject={"big": 1}),
        )

        running_market_at("live-market")

        assert [q.get("slug") for q in fake.queries] == ["live-market"]
        assert fake.scanned == ["Live Market"], "no other market was fetched to answer"

    def test_a_slug_that_matches_nothing_fetches_nothing(self, monkeypatch):
        fake = self._fake(
            monkeypatch,
            _slug_market("Live Market", phase="market_days", isDraft=False),
        )

        assert running_market_at("no-such-market") is None
        assert fake.scanned == [], "a miss must not cost a pass over the collection"

    def test_the_match_is_returned_whole(self, monkeypatch):
        self._fake(
            monkeypatch,
            _slug_market(
                "Live Market",
                phase="market_days",
                isDraft=False,
                setupObject={"marketDates": [{"date": "2026-05-01"}]},
                assignmentObject={"vendorAssignments": []},
            ),
        )

        found = running_market_at("live-market")

        assert found["setupObject"] == {"marketDates": [{"date": "2026-05-01"}]}
        assert found["assignmentObject"] == {"vendorAssignments": []}

    def test_a_market_with_no_stored_slug_is_not_reachable(self, monkeypatch):
        doc = _slug_market("Live Market", phase="market_days", isDraft=False)
        del doc["slug"]
        self._fake(monkeypatch, doc)

        assert running_market_at("live-market") is None

    def test_a_stored_slug_that_contradicts_the_name_serves_nothing(self, monkeypatch):
        self._fake(
            monkeypatch,
            _slug_market("Live Market", phase="market_days", isDraft=False, slug="other-market"),
        )

        assert running_market_at("other-market") is None

    def test_the_document_returned_is_the_one_the_draft_test_ran_on(self, monkeypatch):
        fake = self._fake(
            monkeypatch, _slug_market("Live Market", phase="market_days", isDraft=False)
        )
        fake.find_one = lambda query: pytest.fail("the lookup must not re-fetch the market")

        found = running_market_at("live-market")

        assert found["name"] == "Live Market"


class TestUndoingACheckInOnTheWrongDay:
    def _collection(self, monkeypatch, docs):
        collection = FakeApplicationsCollection()
        collection.documents.extend(docs)
        monkeypatch.setattr(AttendanceApi, "attendance_collection", collection)
        monkeypatch.setattr(AttendanceApi.markets_collection, "find_one",
                            lambda *_a: _market_with_assignment())
        return collection

    def test_removes_the_record_for_that_vendor_on_that_day(self, monkeypatch):
        collection = self._collection(monkeypatch, [
            {"market_id": "m", "vendor_email": "v@example.com", "date": "2026-05-01",
             "checked_in_at": "2026-05-01T10:00:00Z"},
            {"market_id": "m", "vendor_email": "v@example.com", "date": "2026-05-02",
             "checked_in_at": "2026-05-02T10:00:00Z"},
        ])

        result, status = AttendanceApi.undo_attendance(
            at_the_door("m"), "V@Example.com", "2026-05-01")

        assert status == 200
        assert result["message"] == "Check-in undone"
        assert [d["date"] for d in collection.documents] == ["2026-05-02"]

    def test_says_so_when_there_was_no_check_in_to_undo(self, monkeypatch):
        self._collection(monkeypatch, [])

        result, status = AttendanceApi.undo_attendance(
            at_the_door("m"), "v@example.com", "2026-05-01")

        assert status == 404
        assert "No check-in found" in result["error"]

    @pytest.mark.parametrize("market_id,email,date", [
        ("", "v@example.com", "2026-05-01"),
        ("m", "", "2026-05-01"),
        ("m", "v@example.com", ""),
    ])
    def test_refuses_an_incomplete_request(self, monkeypatch, market_id, email, date):
        self._collection(monkeypatch, [])

        _result, status = AttendanceApi.undo_attendance(at_the_door(market_id), email, date)

        assert status == 400
