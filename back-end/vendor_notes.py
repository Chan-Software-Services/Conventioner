from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

from pymongo.errors import DuplicateKeyError

import usage_limits as UsageLimits
from client_errors import BadRequestError, ConflictError
from db_config import get_database
from utils.email_address import normalized_email

VENDOR_NOTES_COLLECTION = "vendor_notes"
MARKET_ID_FIELD = "market_id"
VENDOR_EMAIL_FIELD = "vendor_email"

NOTE_CHANGED = "This note changed while you were writing, so yours was not saved."
PAGE_OLDER_THAN_THE_APP = (
    "This page is older than the app, so your note was not saved. "
    "Copy your words, then reload the page."
)


class NoteChanged(ConflictError):
    def body(self) -> Dict[str, Any]:
        return {"error": self.message, "code": "note_changed"}


db = get_database()
vendor_notes_collection = db[VENDOR_NOTES_COLLECTION]


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _key(market_id: str, vendor_email: str) -> Dict[str, str]:
    return {MARKET_ID_FIELD: market_id, VENDOR_EMAIL_FIELD: normalized_email(vendor_email)}


def _upsert(market_id: str, vendor_email: str, update: Dict[str, Any]) -> Dict[str, Any]:
    key = _key(market_id, vendor_email)
    under_one_id = {**update, "$setOnInsert": {"_id": f"{market_id}:{key[VENDOR_EMAIL_FIELD]}"}}
    try:
        return vendor_notes_collection.find_one_and_update(key, under_one_id, upsert=True) or {}
    except DuplicateKeyError:
        return vendor_notes_collection.find_one_and_update(key, under_one_id) or {}


def _set(market_id: str, vendor_email: str, fields: Dict[str, Any]) -> Dict[str, Any]:
    return _upsert(market_id, vendor_email, {"$set": fields})


def write_note(
    market_id: str, vendor_email: str, text: str, by: str, edited_from: Optional[str] = None,
) -> Tuple[str, str]:
    note = str(text or "").strip()
    too_long = UsageLimits.note_refusal(note)
    if too_long:
        raise BadRequestError(too_long)
    key = _key(market_id, vendor_email)
    if not edited_from:
        _upsert(market_id, vendor_email, {})
    was = vendor_notes_collection.find_one_and_update(
        {**key, "note": edited_from or {"$in": [None, ""]}},
        {"$set": {"note": note, "note_edited_by": by, "note_edited_at": _now()}},
    )
    if was is not None:
        return was.get("note") or "", note
    stored = vendor_notes_collection.find_one(key) or {}
    if (stored.get("note") or "") == note:
        return note, note
    raise NoteChanged(PAGE_OLDER_THAN_THE_APP if edited_from is None else NOTE_CHANGED)


def mark_request_handled(market_id: str, vendor_email: str, handled: bool, by: str) -> bool:
    was = _set(market_id, vendor_email, {
        "request_handled_at": _now() if handled else None,
        "request_handled_by": by if handled else None,
    })
    return bool(was.get("request_handled_at"))


def replace_sheet_notes(market_id: str, by_vendor: Dict[str, str]) -> None:
    wanted = {
        normalized_email(email): str(text or "").strip() for email, text in by_vendor.items()
    }
    for doc in vendor_notes_collection.find({MARKET_ID_FIELD: market_id}):
        email = doc.get(VENDOR_EMAIL_FIELD)
        if email not in wanted and doc.get("from_sheet"):
            vendor_notes_collection.update_one(
                _key(market_id, email), {"$set": {"from_sheet": None}}
            )
    for email, text in wanted.items():
        _set(market_id, email, {"from_sheet": text or None})


def _entry(doc: Dict[str, Any]) -> Dict[str, Optional[str]]:
    return {
        "note": doc.get("note") or "",
        "noteEditedBy": doc.get("note_edited_by"),
        "noteEditedAt": doc.get("note_edited_at"),
        "fromSheet": doc.get("from_sheet"),
        "requestHandledAt": doc.get("request_handled_at"),
        "requestHandledBy": doc.get("request_handled_by"),
    }


def notes_for_market(market_id: str) -> Dict[str, Dict[str, Optional[str]]]:
    return {
        doc[VENDOR_EMAIL_FIELD]: _entry(doc)
        for doc in vendor_notes_collection.find({MARKET_ID_FIELD: market_id})
    }


def no_notes() -> Dict[str, Optional[str]]:
    return _entry({})


def delete_for_market(market_id: str) -> int:
    return vendor_notes_collection.delete_many({MARKET_ID_FIELD: market_id}).deleted_count
