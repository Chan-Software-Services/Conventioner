import pytest
from pymongo.errors import DuplicateKeyError

import vendor_notes as VendorNotes


@pytest.fixture(autouse=True)
def notes(monkeypatch):
    from conftest import FakeApplicationsCollection

    fake = FakeApplicationsCollection()
    monkeypatch.setattr(VendorNotes, "vendor_notes_collection", fake)
    return fake


def test_a_note_is_written_with_who_and_when_and_read_back_by_vendor():
    VendorNotes.write_note("m1", "Ana@Example.com", "Promised an extra chair", "org@example.com")

    note = VendorNotes.notes_for_market("m1")["ana@example.com"]
    assert note["note"] == "Promised an extra chair"
    assert note["noteEditedBy"] == "org@example.com"
    assert note["noteEditedAt"]


def _stored(market_id="m1", vendor="ana@example.com"):
    return VendorNotes.notes_for_market(market_id)[vendor]


def test_a_save_naming_the_stored_note_replaces_the_one_note(notes):
    VendorNotes.write_note("m1", "ana@example.com", "Chair needed", "a@example.com")
    before_and_after = VendorNotes.write_note(
        "m1", "ana@example.com", "Chair arranged", "b@example.com", "Chair needed")

    note = _stored()
    assert (note["note"], note["noteEditedBy"]) == ("Chair arranged", "b@example.com")
    assert before_and_after == ("Chair needed", "Chair arranged")
    assert len(notes.documents) == 1


def test_a_save_naming_another_note_than_the_stored_one_is_refused_and_writes_nothing():
    VendorNotes.write_note("m1", "ana@example.com", "Chair needed", "a@example.com")
    VendorNotes.write_note("m1", "ana@example.com", "Chair arranged", "b@example.com",
                           "Chair needed")
    as_it_stood = _stored()

    with pytest.raises(VendorNotes.NoteChanged) as refused:
        VendorNotes.write_note("m1", "ana@example.com", "Chair declined", "c@example.com",
                               "Chair needed")

    assert refused.value.status == 409
    assert refused.value.body() == {
        "error": "This note changed while you were writing, so yours was not saved.",
        "code": "note_changed",
    }
    assert _stored() == as_it_stood


@pytest.mark.parametrize("named", [None])
def test_a_save_naming_no_note_over_an_existing_one_says_the_page_is_older_than_the_app(named):
    VendorNotes.write_note("m1", "ana@example.com", "Chair needed", "a@example.com")

    with pytest.raises(VendorNotes.NoteChanged) as refused:
        VendorNotes.write_note("m1", "ana@example.com", "Mine", "b@example.com", named)

    assert refused.value.body() == {
        "error": "This page is older than the app, so your note was not saved. "
                 "Copy your words, then reload the page.",
        "code": "note_changed",
    }
    assert _stored()["note"] == "Chair needed"


@pytest.mark.parametrize("named", [None, ""])
@pytest.mark.parametrize("held", [{}, {"note": None}, {"note": ""}],
                         ids=["missing", "null", "empty"])
def test_a_blank_edited_from_matches_a_missing_null_or_empty_note(notes, held, named):
    notes.insert_one({"market_id": "m1", "vendor_email": "ana@example.com", **held})

    VendorNotes.write_note("m1", "ana@example.com", "First words", "a@example.com", named)

    assert _stored()["note"] == "First words"
    assert len(notes.documents) == 1


@pytest.mark.parametrize("named", ["Chair needed", "", None])
def test_saving_the_words_already_stored_writes_nothing(named):
    VendorNotes.write_note("m1", "ana@example.com", "Chair needed", "a@example.com")
    VendorNotes.write_note("m1", "ana@example.com", "Chair arranged", "a@example.com",
                           "Chair needed")
    as_it_stood = _stored()

    before_and_after = VendorNotes.write_note(
        "m1", "ana@example.com", "  Chair arranged \n", "b@example.com", named)

    assert before_and_after == ("Chair arranged", "Chair arranged")
    assert _stored() == as_it_stood


def test_a_refused_save_over_a_vendor_with_no_record_makes_none(notes):
    with pytest.raises(VendorNotes.NoteChanged):
        VendorNotes.write_note("m1", "ana@example.com", "Mine", "a@example.com", "Theirs")

    assert notes.documents == []


def test_every_writer_makes_the_one_record_of_a_vendor_under_one_id(notes):
    VendorNotes.write_note("m1", "Ana@Example.com", "Chair", "a@example.com")
    VendorNotes.mark_request_handled("m1", "ben@example.com", True, "a@example.com")
    VendorNotes.replace_sheet_notes("m1", {"cyd@example.com": "Paid"})

    assert sorted(doc["_id"] for doc in notes.documents) == [
        "m1:ana@example.com", "m1:ben@example.com", "m1:cyd@example.com"]


def _meanwhile_another_request_makes_the_record(monkeypatch, notes, theirs):
    real = notes.find_one_and_update

    def raced(query, update, **kwargs):
        if kwargs.get("upsert") and not notes.documents:
            notes.insert_one({"_id": "m1:ana@example.com", "market_id": "m1",
                              "vendor_email": "ana@example.com", **theirs})
            raise DuplicateKeyError("E11000 duplicate key error: _id")
        return real(query, update, **kwargs)

    monkeypatch.setattr(notes, "find_one_and_update", raced)


def test_a_first_note_that_loses_the_making_of_the_record_is_still_written(monkeypatch, notes):
    _meanwhile_another_request_makes_the_record(
        monkeypatch, notes, {"request_handled_at": "2099-01-01", "request_handled_by": "b@x.test"})

    VendorNotes.write_note("m1", "ana@example.com", "Chair", "a@example.com", "")

    assert (_stored()["note"], _stored()["requestHandledBy"]) == ("Chair", "b@x.test")
    assert len(notes.documents) == 1


def test_a_first_note_that_loses_to_another_first_note_is_refused(monkeypatch, notes):
    _meanwhile_another_request_makes_the_record(monkeypatch, notes, {"note": "Theirs"})

    with pytest.raises(VendorNotes.NoteChanged):
        VendorNotes.write_note("m1", "ana@example.com", "Mine", "a@example.com", "")

    assert _stored()["note"] == "Theirs"


def test_a_handled_mark_that_loses_the_making_of_the_record_is_still_set(monkeypatch, notes):
    _meanwhile_another_request_makes_the_record(monkeypatch, notes, {"note": "Theirs"})

    VendorNotes.mark_request_handled("m1", "ana@example.com", True, "a@example.com")

    assert (_stored()["note"], _stored()["requestHandledBy"]) == ("Theirs", "a@example.com")


def test_a_record_under_an_object_id_is_still_read_written_and_marked(notes):
    notes.insert_one({"market_id": "m1", "vendor_email": "ana@example.com", "note": "Old"})
    object_id = notes.documents[0]["_id"]
    assert _stored()["note"] == "Old"

    VendorNotes.write_note("m1", "ana@example.com", "New", "a@example.com", "Old")
    VendorNotes.mark_request_handled("m1", "ana@example.com", True, "a@example.com")
    VendorNotes.replace_sheet_notes("m1", {"ana@example.com": "Paid"})

    assert (_stored()["note"], _stored()["requestHandledBy"], _stored()["fromSheet"]) == (
        "New", "a@example.com", "Paid")
    assert [doc["_id"] for doc in notes.documents] == [object_id]


def test_a_request_is_marked_handled_and_unmarked():
    VendorNotes.mark_request_handled("m1", "ana@example.com", True, "org@example.com")
    assert VendorNotes.notes_for_market("m1")["ana@example.com"]["requestHandledBy"] == \
        "org@example.com"

    VendorNotes.mark_request_handled("m1", "ana@example.com", False, "org@example.com")
    assert VendorNotes.notes_for_market("m1")["ana@example.com"]["requestHandledAt"] is None


def test_a_handled_mark_leaves_the_note_as_it_is():
    VendorNotes.write_note("m1", "ana@example.com", "Our own words", "org@example.com")
    written = _stored()

    VendorNotes.mark_request_handled("m1", "ana@example.com", True, "b@example.com")

    assert {key: _stored()[key] for key in ("note", "noteEditedBy", "noteEditedAt")} == {
        key: written[key] for key in ("note", "noteEditedBy", "noteEditedAt")}


def test_an_import_replaces_the_sheet_line_and_never_the_note():
    VendorNotes.write_note("m1", "ana@example.com", "Our own words", "org@example.com")
    VendorNotes.replace_sheet_notes("m1", {"ana@example.com": "Paid", "ben@example.com": "Late"})
    VendorNotes.replace_sheet_notes("m1", {"ana@example.com": "Paid in full"})

    notes = VendorNotes.notes_for_market("m1")
    assert notes["ana@example.com"]["fromSheet"] == "Paid in full"
    assert notes["ana@example.com"]["note"] == "Our own words"
    assert notes["ben@example.com"]["fromSheet"] is None


def test_notes_are_kept_per_market_and_go_with_it():
    VendorNotes.write_note("m1", "ana@example.com", "One", "org@example.com")
    VendorNotes.write_note("m2", "ana@example.com", "Two", "org@example.com")

    VendorNotes.delete_for_market("m1")

    assert VendorNotes.notes_for_market("m1") == {}
    assert VendorNotes.notes_for_market("m2")["ana@example.com"]["note"] == "Two"


def test_a_blank_note_is_no_note():
    VendorNotes.write_note("m1", "ana@example.com", "   ", "org@example.com")
    assert VendorNotes.notes_for_market("m1")["ana@example.com"]["note"] == ""


class TestWhoMayReadAndWrite:
    @pytest.fixture
    def market(self, monkeypatch):
        from conftest import FakeMarketsCollection, stored_market
        import api.markets as MarketsApi
        import api.permissions as PermissionsApi
        from datatypes import MarketPhase

        def install(phase=MarketPhase.MARKET_DAYS, role=None):
            from datatypes import MarketRole

            role = role or MarketRole.EDITOR
            monkeypatch.setattr(MarketsApi, "markets_collection",
                                FakeMarketsCollection(stored_market(phase=phase)))
            monkeypatch.setattr(
                PermissionsApi, "user_has_permission",
                lambda _u, _m, wanted, *_a, **_k: role.value in _at_least(wanted))
            return MarketsApi

        return install

    def test_a_viewer_reads_and_cannot_write(self, market):
        from client_errors import ForbiddenError
        from datatypes import MarketRole

        api = market(role=MarketRole.VIEWER)
        VendorNotes.write_note("market-123", "ana@example.com", "Chair", "org@example.com")

        assert api.get_vendor_notes("market-123", "viewer@example.com")["ana@example.com"]["note"] \
            == "Chair"
        with pytest.raises(ForbiddenError):
            api.save_vendor_note("market-123", "ana@example.com", "Mine", "viewer@example.com")
        with pytest.raises(ForbiddenError):
            api.mark_vendor_request_handled("market-123", "ana@example.com", True, "v@example.com")

    def test_an_editor_writes(self, market):
        api = market()
        api.save_vendor_note("market-123", "ana@example.com", "Chair given", "door@example.com")
        api.mark_vendor_request_handled("market-123", "ana@example.com", True, "door@example.com")

        note = VendorNotes.notes_for_market("market-123")["ana@example.com"]
        assert (note["note"], note["requestHandledBy"]) == ("Chair given", "door@example.com")

    def test_an_archived_market_refuses_a_write(self, market):
        from client_errors import ForbiddenError
        from datatypes import MarketPhase

        api = market(phase=MarketPhase.ARCHIVED)
        with pytest.raises(ForbiddenError):
            api.save_vendor_note("market-123", "ana@example.com", "Late", "org@example.com")


def _at_least(wanted):
    order = ["viewer", "editor", "admin", "owner"]
    return order[order.index(wanted.value):]


def test_deleting_a_market_deletes_its_notes():
    from types import SimpleNamespace

    import market_deletion

    VendorNotes.write_note("m1", "ana@example.com", "Chair", "org@example.com")
    market_deletion.delete_market_and_records(
        SimpleNamespace(delete_one=lambda _q: SimpleNamespace(deleted_count=1)), "m1")

    assert VendorNotes.notes_for_market("m1") == {}


def test_no_applicant_endpoint_reads_the_notes():
    import pathlib

    root = pathlib.Path(__file__).resolve().parent.parent
    for path in ("api/applicant_auth.py", "api/applicants.py", "api/applications.py"):
        assert "vendor_notes" not in (root / path).read_text(), path


def test_the_read_carries_each_vendors_own_request_beside_the_organizers_note(monkeypatch,
                                                                              applications):
    from conftest import FakeMarketsCollection, stored_market
    import api.markets as MarketsApi
    import api.permissions as PermissionsApi

    monkeypatch.setattr(MarketsApi, "markets_collection", FakeMarketsCollection(stored_market()))
    monkeypatch.setattr(PermissionsApi, "user_has_permission", lambda *_a, **_k: True)
    applications.insert_one({"id": "a1", "market_id": "market-123",
                             "applicant_email": "Ana@Example.com", "submitted_at": "1",
                             "form_data": {"essential_request": " An extra chair "}})
    applications.insert_one({"id": "a2", "market_id": "market-123",
                             "applicant_email": "ben@example.com", "submitted_at": "2",
                             "form_data": {"essential_request": ""}})
    VendorNotes.write_note("market-123", "ben@example.com", "Late setup", "org@example.com")

    notes = MarketsApi.get_vendor_notes("market-123", "org@example.com")

    assert notes["ana@example.com"]["request"] == "An extra chair"
    assert notes["ana@example.com"]["note"] == ""
    assert notes["ben@example.com"] == {**notes["ben@example.com"], "request": "",
                                        "note": "Late setup"}


class TestTheSaveRoute:
    @pytest.fixture
    def writer(self, monkeypatch):
        import app as app_module
        from conftest import FakeMarketsCollection, stored_market
        import api.markets as MarketsApi
        import api.permissions as PermissionsApi
        from datatypes import MarketPhase

        monkeypatch.setattr(MarketsApi, "markets_collection",
                            FakeMarketsCollection(stored_market(phase=MarketPhase.MARKET_DAYS)))
        monkeypatch.setattr(PermissionsApi, "user_has_permission", lambda *_a, **_k: True)
        monkeypatch.setattr(app_module, "authenticated_email", lambda: "org@example.com")
        monkeypatch.setitem(app_module.app.config, "LOGIN_DISABLED", True)
        client = app_module.app.test_client()

        def put(body):
            return client.put("/markets/market-123/vendor-notes/ana@example.com", json=body)

        return put

    @pytest.fixture
    def recorded(self):
        import history as History

        def entries():
            return [entry["detail"] for entry in History.history_collection.find(
                {"market_id": "market-123", "kind": History.NOTE})]

        return entries

    def test_a_save_records_the_note_before_and_after(self, writer, recorded):
        assert writer({"note": "Chair needed", "editedFrom": ""}).status_code == 200
        assert writer({"note": "Chair arranged", "editedFrom": "Chair needed"}).status_code == 200

        assert recorded()[-1] == {"before": {"note": "Chair needed"},
                                  "after": {"note": "Chair arranged"}}

    def test_a_refused_save_answers_409_and_leaves_no_history_entry(self, writer, recorded):
        writer({"note": "Chair needed", "editedFrom": ""})

        response = writer({"note": "Mine", "editedFrom": "Something else"})

        assert response.status_code == 409
        assert response.get_json() == {
            "error": "This note changed while you were writing, so yours was not saved.",
            "code": "note_changed",
        }
        assert _stored("market-123")["note"] == "Chair needed"
        assert len(recorded()) == 1

    def test_the_same_save_sent_twice_answers_200_and_records_once(self, writer, recorded):
        body = {"note": "Chair needed", "editedFrom": ""}

        assert [writer(body).status_code, writer(body).status_code] == [200, 200]
        assert len(recorded()) == 1

    @pytest.mark.parametrize("body", [{"note": "Mine"}, {"note": "Mine", "editedFrom": None}],
                             ids=["missing", "null"])
    def test_a_page_from_before_writes_a_first_note_and_never_over_one(self, writer, body):
        assert writer(body).status_code == 200
        response = writer({**body, "note": "Another"})

        assert response.status_code == 409
        assert response.get_json()["error"].startswith("This page is older than the app")
        assert _stored("market-123")["note"] == "Mine"

    @pytest.mark.parametrize("named", [7, True, ["Chair"], {"$ne": "x"}])
    def test_an_edited_from_that_is_not_text_is_refused(self, writer, named):
        response = writer({"note": "Mine", "editedFrom": named})

        assert response.status_code == 400
        assert response.get_json() == {"error": "editedFrom must be text"}
        assert VendorNotes.notes_for_market("market-123") == {}
