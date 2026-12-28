from datetime import date as Date, datetime, timezone
from typing import Any, Dict, List, NamedTuple, Optional, Tuple

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

import api.applications as ApplicationsApi
import history as History
import phase_record as PhaseRecord
from assignment.utils import convert_keys_to_camel_case, convert_keys_to_snake_case
from datatypes import MarketPhase, phase_from_market_document, table_code_sort_key
from db_config import get_database
from market_documents import market_dates_of
from tombstone import live
from unique_indexes import ensure_vendor_day_index
from utils.email_address import normalized_email

ATTENDANCE_COLLECTION = "attendance"

db = get_database()
attendance_collection = db[ATTENDANCE_COLLECTION]
markets_collection = db["markets"]

ENDED_REFUSAL = "This market has ended, so check-in is closed."
NOT_PUBLISHED = "Vendors are checked in once the market is published."
NOT_BEGUN = "That day has not begun yet, so nobody can be checked in for it."
MARKET_NOT_FOUND = "Market not found"
NO_CHECK_IN = "No check-in found for this vendor on this date"
NO_CHECK_OUT = "No check-out found for this vendor on this date"
CHECKED_OUT_FIRST = "Undo the check-out first."

CHECK_OUT_FIELDS = ("checked_out_at", "checked_out_by", "checked_out_via")
_NO_CHECK_OUT = {field: "" for field in CHECK_OUT_FIELDS}

WINDOW_DAYS = 1

EXPECTED = "expected"
HERE = "here"
HERE_ELSEWHERE = "here_elsewhere"
HERE_WITHOUT_SEAT = "here_without_seat"

_PHASE_FIELDS = {"id": 1, "phase": 1, "isDraft": 1, "is_draft": 1, "intakeMode": 1}

VIA_DOOR_CODE = "door_code"
VIA_VENDOR_PAGE = "vendor_page"


def ensure_attendance_indexes() -> None:
    ensure_vendor_day_index(attendance_collection, ATTENDANCE_COLLECTION)


def _stored_assignment_rows(market_doc: Dict[str, Any]) -> List[Dict[str, Any]]:
    market_snake = convert_keys_to_snake_case(market_doc.copy())
    assignment_object = market_snake.get("assignment_object") or {}
    return list(assignment_object.get("vendor_assignments") or [])


def seat_on(market_doc: Dict[str, Any], vendor_email: str, date: str) -> Optional[Dict[str, Any]]:
    target_email = normalized_email(vendor_email)
    return next((
        row for row in _stored_assignment_rows(market_doc)
        if normalized_email(str(row.get("email", ""))) == target_email
        and str(row.get("date", "")) == date
    ), None)


def seated_on(market_doc: Dict[str, Any], vendor_email: str, date: str) -> bool:
    return seat_on(market_doc, vendor_email, date) is not None


def today() -> Date:
    return datetime.now(timezone.utc).date()


def _days_from_today(day: str) -> Optional[int]:
    try:
        return (Date.fromisoformat(day) - today()).days
    except ValueError:
        return None


def day_has_begun(day: str) -> bool:
    days = _days_from_today(day)
    return days is not None and days <= WINDOW_DAYS


def within_the_window(day: str) -> bool:
    days = _days_from_today(day)
    return days is not None and abs(days) <= WINDOW_DAYS


def market_has_ended(market_doc: Dict[str, Any]) -> bool:
    return phase_from_market_document(market_doc) is MarketPhase.ARCHIVED


def _closed_door(market_doc: Optional[Dict[str, Any]]) -> Optional[Tuple[Dict[str, Any], int]]:
    if not market_doc:
        return {"error": MARKET_NOT_FOUND}, 404
    phase = phase_from_market_document(market_doc)
    if phase is MarketPhase.ARCHIVED:
        return {"error": ENDED_REFUSAL}, 409
    if phase is not MarketPhase.MARKET_DAYS:
        return {"error": NOT_PUBLISHED}, 409
    return None


def _closed_since(market_id: str) -> Optional[Tuple[Dict[str, Any], int]]:
    closed = _closed_door(markets_collection.find_one(live({"id": market_id}), _PHASE_FIELDS))
    if closed and closed[0]["error"] == NOT_PUBLISHED:
        return {"error": ENDED_REFUSAL}, 409
    return closed


def market_ran(market_doc: Dict[str, Any]) -> bool:
    return PhaseRecord.phases_reached(market_doc, market_has_attendance).ran


def ended_after_it_ran(market_doc: Dict[str, Any]) -> bool:
    return market_has_ended(market_doc) and market_ran(market_doc)


def checked_in_on(market_id: str, vendor_email: str, date: str) -> Optional[Dict[str, Any]]:
    return attendance_collection.find_one({
        "market_id": market_id,
        "vendor_email": normalized_email(vendor_email),
        "date": date,
    })


def check_ins_of(market_id: str, vendor_email: str) -> Dict[str, Optional[str]]:
    return {
        doc["date"]: doc.get("checked_in_at")
        for doc in attendance_collection.find({
            "market_id": market_id,
            "vendor_email": normalized_email(vendor_email),
        })
        if doc.get("date")
    }


def check_outs_of(market_id: str, vendor_email: str) -> Dict[str, str]:
    return {
        doc["date"]: doc["checked_out_at"]
        for doc in attendance_collection.find({
            "market_id": market_id,
            "vendor_email": normalized_email(vendor_email),
        })
        if doc.get("date") and doc.get("checked_out_at")
    }


def _not_a_vendors_day(
    market_id: Any, vendor_email: Any, date: Any,
) -> Optional[Tuple[Dict[str, Any], int]]:
    if not isinstance(market_id, str) or not market_id.strip():
        return {"error": "market_id is required"}, 400
    if not isinstance(vendor_email, str) or not vendor_email.strip():
        return {"error": "vendorEmail is required"}, 400
    if not isinstance(date, str) or not date.strip():
        return {"error": "date is required"}, 400
    return None


def _vendor_day(market_id: str, vendor_email: str, date: str) -> Dict[str, Any]:
    return {
        "market_id": market_id,
        "vendor_email": normalized_email(vendor_email),
        "date": date.strip(),
    }


def undo_attendance(
    recorder: History.Recorder, vendor_email: str, date: str, via: Optional[str] = None,
) -> Tuple[Dict[str, Any], int]:
    market_id = recorder.market_id
    refused = _not_a_vendors_day(market_id, vendor_email, date)
    if refused:
        return refused

    closed = _closed_door(markets_collection.find_one(live({"id": market_id}), _PHASE_FIELDS))
    if closed:
        return closed

    vendor_day = _vendor_day(market_id, vendor_email, date)
    removed = attendance_collection.find_one_and_delete({**vendor_day, "checked_out_at": None})
    if removed is None:
        if attendance_collection.find_one(vendor_day) is not None:
            return {"error": CHECKED_OUT_FIRST}, 409
        return {"error": NO_CHECK_IN}, 404
    closed = _closed_since(market_id)
    if closed:
        _take_back_a_delete(market_id, removed)
        return closed
    _record_door(recorder, vendor_email, date, via, History.CHECK_IN_UNDONE, "checked_in", False)
    return {"message": "Check-in undone"}, 200


def record_attendance(
    recorder: History.Recorder, vendor_email: str, date: str, via: Optional[str] = None,
) -> Tuple[Dict[str, Any], int]:
    market_id, checked_in_by = recorder.market_id, recorder.actor
    refused = _not_a_vendors_day(market_id, vendor_email, date)
    if refused:
        return refused

    market_doc = markets_collection.find_one(live({"id": market_id}))
    closed = _closed_door(market_doc)
    if closed:
        return closed

    target_email = normalized_email(vendor_email)
    target_date = date.strip()
    seat = seat_on(market_doc, target_email, target_date)
    if seat is None:
        return {"error": "No assignment found for this vendor on this date"}, 404
    if not day_has_begun(target_date):
        return {"error": NOT_BEGUN}, 409

    checked_in_at = datetime.now(timezone.utc).isoformat()
    vendor_day = {"market_id": market_id, "vendor_email": target_email, "date": target_date}
    check_in = {"$set": {
        **vendor_day,
        "table_code": seat.get("table_code"),
        "checked_in_at": checked_in_at,
        "checked_in_by": checked_in_by,
        "checked_in_via": via,
    }}
    try:
        replaced = _upsert(vendor_day, check_in)
    except DuplicateKeyError:
        replaced = _upsert(vendor_day, check_in)

    closed = _closed_since(market_id)
    if closed:
        _take_back_a_check_in(vendor_day, checked_in_at, replaced)
        return closed
    if replaced is None:
        _record_door(recorder, vendor_email, target_date, via, History.CHECKED_IN, "checked_in", True)
    return {"message": "Checked in", "checkedInAt": checked_in_at}, 200


def record_check_out(
    recorder: History.Recorder, vendor_email: str, date: str, via: Optional[str] = None,
) -> Tuple[Dict[str, Any], int]:
    market_id = recorder.market_id
    refused = _not_a_vendors_day(market_id, vendor_email, date)
    if refused:
        return refused

    closed = _closed_door(markets_collection.find_one(live({"id": market_id}), _PHASE_FIELDS))
    if closed:
        return closed

    vendor_day = _vendor_day(market_id, vendor_email, date)
    check_out = {
        "checked_out_at": datetime.now(timezone.utc).isoformat(),
        "checked_out_by": recorder.actor,
        "checked_out_via": via,
    }
    while True:
        written = attendance_collection.find_one_and_update(
            {**vendor_day, "checked_out_at": None}, {"$set": check_out})
        if written is not None:
            break
        stored = attendance_collection.find_one(vendor_day)
        if stored is None:
            return {"error": NO_CHECK_IN}, 404
        if stored.get("checked_out_at") is not None:
            return _checked_out(stored), 200

    closed = _closed_since(market_id)
    if closed:
        attendance_collection.update_one(
            {**vendor_day, "checked_out_at": check_out["checked_out_at"]},
            {"$unset": _NO_CHECK_OUT})
        return closed
    _record_door(recorder, vendor_email, date, via, History.CHECKED_OUT, "checked_out", True)
    return _checked_out(check_out), 200


def _checked_out(record: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "message": "Checked out",
        "checkedOutAt": record["checked_out_at"],
        "checkedOutBy": record.get("checked_out_by"),
        "checkedOutVia": record.get("checked_out_via"),
    }


def undo_check_out(
    recorder: History.Recorder, vendor_email: str, date: str, via: Optional[str] = None,
) -> Tuple[Dict[str, Any], int]:
    market_id = recorder.market_id
    refused = _not_a_vendors_day(market_id, vendor_email, date)
    if refused:
        return refused

    closed = _closed_door(markets_collection.find_one(live({"id": market_id}), _PHASE_FIELDS))
    if closed:
        return closed

    vendor_day = _vendor_day(market_id, vendor_email, date)
    before = attendance_collection.find_one_and_update(
        {**vendor_day, "checked_out_at": {"$ne": None}}, {"$unset": _NO_CHECK_OUT},
        return_document=ReturnDocument.BEFORE)
    if before is None:
        return {"error": NO_CHECK_OUT}, 404

    closed = _closed_since(market_id)
    if closed:
        attendance_collection.update_one(
            {**vendor_day, "checked_out_at": None},
            {"$set": {field: before.get(field) for field in CHECK_OUT_FIELDS}})
        return closed
    _record_door(recorder, vendor_email, date, via, History.CHECK_OUT_UNDONE, "checked_out", False)
    return {"message": "Check-out undone"}, 200


def _upsert(vendor_day: Dict[str, Any], check_in: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    return attendance_collection.find_one_and_update(
        vendor_day, check_in, upsert=True, return_document=ReturnDocument.BEFORE)


def _take_back_a_check_in(
    vendor_day: Dict[str, Any], checked_in_at: str, replaced: Optional[Dict[str, Any]],
) -> None:
    mine = {**vendor_day, "checked_in_at": checked_in_at}
    if replaced is None:
        attendance_collection.delete_one(mine)
        return
    restored = {key: value for key, value in replaced.items() if key != "_id"}
    gone = {key: "" for key in ("table_code", "checked_in_by", "checked_in_via")
            if key not in replaced}
    attendance_collection.update_one(
        mine, {"$set": restored, **({"$unset": gone} if gone else {})})


def _take_back_a_delete(market_id: str, removed: Dict[str, Any]) -> None:
    import market_deletion as MarketDeletion

    try:
        attendance_collection.insert_one(removed)
    except DuplicateKeyError:
        return
    if MarketDeletion.deletion_decided(markets_collection, market_id):
        attendance_collection.delete_one({"_id": removed["_id"]})


def _record_door(
    recorder: History.Recorder, vendor_email: str, date: str, via: Optional[str], kind: str,
    fact: str, became: bool,
) -> None:
    vendor = normalized_email(vendor_email)
    recorder.record(
        kind=kind, vendors=[vendor], subject={"date": date.strip()},
        detail=lambda: {**History.changes({fact: not became}, {fact: became}),
                        **({"via": via} if via else {})},
    )


def attendance_roster(market_doc: Dict[str, Any]) -> Dict[str, Any]:
    market_id = market_doc.get("id")
    named = _Named(
        ApplicationsApi.vendor_names_for_market(market_id),
        ApplicationsApi.vendor_full_names_for_market(market_id),
        ApplicationsApi.vendor_business_names_for_market(market_id),
    )
    check_ins = {
        (doc.get("vendor_email"), doc.get("date")): doc
        for doc in attendance_collection.find({"market_id": market_id})
    }
    roster = []
    seated = set()
    for row in _stored_assignment_rows(market_doc):
        email = normalized_email(str(row.get("email", "")))
        date = str(row.get("date", ""))
        seated.add((email, date))
        roster.append(_roster_row(email, date, named, row, check_ins.get((email, date))))
    for (email, date), check_in in check_ins.items():
        if (email, date) not in seated:
            roster.append(_roster_row(email, date, named, None, check_in))
    roster.sort(key=lambda r: (
        r["date"], r["state"] == HERE_WITHOUT_SEAT,
        table_code_sort_key(r["table_code"] or ""), str(r["table_choice"] or ""),
        r["vendor_email"],
    ))

    return convert_keys_to_camel_case({"dates": market_dates_of(market_doc), "roster": roster})


class _Named(NamedTuple):
    names: Dict[str, str]
    full_names: Dict[str, str]
    business_names: Dict[str, str]


def _roster_row(
    email: str, date: str, named: _Named,
    seat: Optional[Dict[str, Any]], check_in: Optional[Dict[str, Any]],
) -> Dict[str, Any]:
    seat = seat or {}
    check_in = check_in or {}
    held = seat.get("table_code")
    if not check_in:
        state, made_at = EXPECTED, None
    elif not seat:
        state, made_at = HERE_WITHOUT_SEAT, check_in.get("table_code")
    else:
        made_at = check_in.get("table_code") or held
        state = HERE if made_at == held else HERE_ELSEWHERE
    return {
        "date": date,
        "vendor_email": email,
        "vendor_name": named.names.get(email, ""),
        "vendor_full_name": named.full_names.get(email, ""),
        "vendor_business_name": named.business_names.get(email, ""),
        "table_code": held,
        "table_choice": seat.get("table_choice"),
        "section": seat.get("section"),
        "location": seat.get("location"),
        "state": state,
        "checked_in_table_code": made_at,
        "checked_in_at": check_in.get("checked_in_at"),
        "checked_in_by": check_in.get("checked_in_by"),
        "checked_in_via": check_in.get("checked_in_via"),
        **{field: check_in.get(field) for field in CHECK_OUT_FIELDS},
    }


def check_in_counts(market_doc: Dict[str, Any]) -> Dict[str, Any]:
    here = {
        (doc.get("vendor_email"), doc.get("date"))
        for doc in attendance_collection.find(
            {"market_id": market_doc.get("id")}, {"vendor_email": 1, "date": 1})
    }
    expected: Dict[str, int] = {}
    checked_in: Dict[str, int] = {}
    came = set()
    for row in _stored_assignment_rows(market_doc):
        email = normalized_email(str(row.get("email", "")))
        date = str(row.get("date", ""))
        expected[date] = expected.get(date, 0) + 1
        if (email, date) in here:
            checked_in[date] = checked_in.get(date, 0) + 1
            came.add(email)
    return {
        "dates": [
            {"date": date, "expected": expected.get(date, 0),
             "checkedIn": checked_in.get(date, 0)}
            for date in market_dates_of(market_doc)
        ],
        "came": len(came),
    }


def get_attendance_for_market(market_id: str) -> Tuple[List[Dict[str, Any]], int]:
    records: List[Dict[str, Any]] = []
    for doc in attendance_collection.find({"market_id": market_id}):
        records.append(convert_keys_to_camel_case({
            "market_id": doc.get("market_id"),
            "vendor_email": doc.get("vendor_email"),
            "date": doc.get("date"),
            "checked_in_at": doc.get("checked_in_at"),
        }))
    return records, 200


def market_has_attendance(market_id: str) -> bool:
    return attendance_collection.find_one({"market_id": market_id}) is not None


def delete_attendance_for_market(market_id: str) -> int:
    return attendance_collection.delete_many({"market_id": market_id}).deleted_count
