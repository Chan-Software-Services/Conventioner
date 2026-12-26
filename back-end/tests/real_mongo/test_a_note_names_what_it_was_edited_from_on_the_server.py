import pytest

import api.markets as MarketsApi
import history as History
import vendor_notes as VendorNotes
from datatypes import MarketPhase
from real_mongo import harness

OWNER = "note-owner@example.com"
ROUNDS = 20


def _market(signed_in, market_in, writers=2):
    signed_in(OWNER)
    market = market_in(MarketPhase.MARKET_DAYS)
    harness.warm(VendorNotes.vendor_notes_collection, writers)
    return market["id"]


def _the_one_id(market_id, vendor):
    return [f"{market_id}:{vendor}"]


def _save(market_id, vendor, words, edited_from):
    MarketsApi.save_vendor_note(market_id, vendor, words, OWNER, edited_from)
    return words


def _records(market_id, vendor):
    return list(VendorNotes.vendor_notes_collection.find(
        {"market_id": market_id, "vendor_email": vendor}))


def _recorded_notes(market_id, vendor):
    return [entry["detail"]["after"]["note"] for entry in History.history_collection.find(
        {"market_id": market_id, "kind": History.NOTE, "vendors": vendor})]


def _one_landed_and_one_was_refused(round_, answered):
    landed = [answer for answer in answered if isinstance(answer, str)]
    refused = [answer for answer in answered if isinstance(answer, VendorNotes.NoteChanged)]
    assert (len(landed), len(refused)) == (1, len(answered) - 1), (round_, answered)
    return landed[0]


def test_two_saves_from_one_note_land_one_and_refuse_the_other(
        real_db, signed_in, market_in, race):
    market_id = _market(signed_in, market_in)

    for round_ in range(ROUNDS):
        vendor = f"same-note-{round_}@example.com"
        _save(market_id, vendor, "Chair needed", "")

        answered = race(2, lambda i: _save(market_id, vendor, f"Words {i}", "Chair needed"))

        landed = _one_landed_and_one_was_refused(round_, answered)
        assert [record["note"] for record in _records(market_id, vendor)] == [landed]
        assert sorted(_recorded_notes(market_id, vendor)) == sorted(["Chair needed", landed])


@pytest.mark.parametrize("writers", [2, 8])
def test_first_notes_at_once_leave_one_record(writers, real_db, signed_in, market_in, race):
    market_id = _market(signed_in, market_in, writers)

    for round_ in range(ROUNDS):
        vendor = f"first-notes-{round_}@example.com"

        answered = race(writers, lambda i: _save(market_id, vendor, f"Words {i}", ""))

        landed = _one_landed_and_one_was_refused(round_, answered)
        records = _records(market_id, vendor)
        assert [record["_id"] for record in records] == _the_one_id(market_id, vendor), round_
        assert [record["note"] for record in records] == [landed]
        assert _recorded_notes(market_id, vendor) == [landed]


def test_a_first_note_and_a_handled_mark_at_once_leave_one_record_holding_both(
        real_db, signed_in, market_in, race):
    market_id = _market(signed_in, market_in)

    for round_ in range(ROUNDS):
        vendor = f"note-and-mark-{round_}@example.com"

        def write(i):
            if i == 0:
                return _save(market_id, vendor, "Chair needed", "")
            return MarketsApi.mark_vendor_request_handled(market_id, vendor, True, OWNER)

        answered = race(2, write)

        assert answered == ["Chair needed", None], (round_, answered)
        records = _records(market_id, vendor)
        assert [record["_id"] for record in records] == _the_one_id(market_id, vendor), round_
        assert [(record["note"], record["request_handled_by"]) for record in records] == [
            ("Chair needed", OWNER)], round_


def test_a_record_under_an_object_id_is_still_read_written_and_marked(
        real_db, signed_in, market_in):
    market_id = _market(signed_in, market_in)
    vendor = "older-record@example.com"
    stored = VendorNotes.vendor_notes_collection.insert_one(
        {"market_id": market_id, "vendor_email": vendor, "note": "Old"}).inserted_id

    assert MarketsApi.get_vendor_notes(market_id, OWNER)[vendor]["note"] == "Old"
    _save(market_id, vendor, "New", "Old")
    MarketsApi.mark_vendor_request_handled(market_id, vendor, True, OWNER)

    assert [(record["_id"], record["note"], record["request_handled_by"])
            for record in _records(market_id, vendor)] == [(stored, "New", OWNER)]
