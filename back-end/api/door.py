import hmac
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple
from urllib.parse import quote

import api.attendance as AttendanceApi
import api.market_actions as Actions
import api.markets as MarketsApi
import history as History
from datatypes import MarketPhase
from market_documents import market_doc_key
from tombstone import live
from market_write import write_market
from utils.email import frontend_url

NOT_PUBLISHED = AttendanceApi.NOT_PUBLISHED
NO_DOOR_CODE_YET = "A door code is made once the market is published."

DOOR_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
DOOR_CODE_LENGTH = 6
DOOR_CODE_KEY = market_doc_key("door_code")

SELF_CHECK_IN_NOT_YET = "Vendors' own check-in is set once the market is published."
SELF_CHECK_IN_MALFORMED = "enabled must be true or false."
SELF_CHECK_IN_KEY = market_doc_key("vendor_self_check_in")


def _market_on_its_days(
    market_id: str, requesting_user: str,
) -> Optional[MarketsApi.MarketChange]:
    change = MarketsApi._market_change(market_id, requesting_user, Actions.CHECK_IN)
    return change if change.market.phase is MarketPhase.MARKET_DAYS else None


def check_in(
    market_id: str, vendor_email: str, date: str, requesting_user: str,
) -> Tuple[Dict[str, Any], int]:
    change = _market_on_its_days(market_id, requesting_user)
    if change is None:
        return {"error": NOT_PUBLISHED}, 409
    return AttendanceApi.record_attendance(change.asked, vendor_email, date)


def undo_check_in(
    market_id: str, vendor_email: str, date: str, requesting_user: str,
) -> Tuple[Dict[str, Any], int]:
    change = _market_on_its_days(market_id, requesting_user)
    if change is None:
        return {"error": NOT_PUBLISHED}, 409
    return AttendanceApi.undo_attendance(change.asked, vendor_email, date)


def check_out(
    market_id: str, vendor_email: str, date: str, requesting_user: str,
) -> Tuple[Dict[str, Any], int]:
    change = _market_on_its_days(market_id, requesting_user)
    if change is None:
        return {"error": NOT_PUBLISHED}, 409
    return AttendanceApi.record_check_out(change.asked, vendor_email, date)


def undo_check_out(
    market_id: str, vendor_email: str, date: str, requesting_user: str,
) -> Tuple[Dict[str, Any], int]:
    change = _market_on_its_days(market_id, requesting_user)
    if change is None:
        return {"error": NOT_PUBLISHED}, 409
    return AttendanceApi.undo_check_out(change.asked, vendor_email, date)


def new_door_code() -> str:
    return "".join(secrets.choice(DOOR_CODE_ALPHABET) for _ in range(DOOR_CODE_LENGTH))


def door_url(slug: str, code: str) -> str:
    return f"{frontend_url()}/{quote(slug, safe='')}/vendor?door={quote(code, safe='')}"


def normalized_door_code(typed: str) -> str:
    return "".join(typed.split()).replace("-", "").upper()


def door_code_matches(market_id: str, typed: Optional[str]) -> bool:
    held = _held_code(market_id)
    if held is None or not isinstance(typed, str):
        return False
    return hmac.compare_digest(
        normalized_door_code(typed).encode("utf-8"), str(held["code"]).encode("utf-8"))


def _held_code(market_id: str) -> Optional[Dict[str, Any]]:
    document = MarketsApi.markets_collection.find_one(
        live({market_doc_key("id"): market_id}), {DOOR_CODE_KEY: 1})
    held = (document or {}).get(DOOR_CODE_KEY)
    return held if isinstance(held, dict) and held.get("code") else None


def _served(slug: str, held: Optional[Dict[str, Any]], self_check_in: bool) -> Dict[str, Any]:
    if held is None:
        return {"code": None, "selfCheckIn": self_check_in}
    return {
        "code": held["code"],
        "madeAt": held.get("madeAt"),
        "madeBy": held.get("madeBy"),
        "url": door_url(slug, held["code"]),
        "selfCheckIn": self_check_in,
    }


def door_code(market_id: str, requesting_user: str) -> Dict[str, Any]:
    market = MarketsApi._load_market_for(market_id, requesting_user, Actions.CHECK_IN)
    return _served(market.slug, _held_code(market_id), market.vendor_self_check_in)


def set_self_check_in(
    market_id: str, body: Dict[str, Any], requesting_user: str,
) -> Tuple[Dict[str, Any], int]:
    change = _market_on_its_days(market_id, requesting_user)
    if change is None:
        return {"error": SELF_CHECK_IN_NOT_YET}, 409
    enabled = body.get("enabled")
    if set(body) != {"enabled"} or not isinstance(enabled, bool):
        return {"error": SELF_CHECK_IN_MALFORMED}, 400
    market = change.market
    before = market.vendor_self_check_in
    if before != enabled:
        write_market(market, {"$set": {SELF_CHECK_IN_KEY: enabled}}, holds=(SELF_CHECK_IN_KEY,))
        change.asked.record(
            kind=History.SELF_CHECK_IN_SET,
            detail=lambda: History.changes({"enabled": before}, {"enabled": enabled}))
    return _served(market.slug, _held_code(market_id), enabled), 200


def make_door_code(market_id: str, requesting_user: str) -> Tuple[Dict[str, Any], int]:
    change = _market_on_its_days(market_id, requesting_user)
    if change is None:
        return {"error": NO_DOOR_CODE_YET}, 409
    market = change.market
    before = _held_code(market_id)
    made = {
        "code": new_door_code(),
        "madeAt": datetime.now(timezone.utc).isoformat(),
        "madeBy": requesting_user,
    }
    write_market(market, {"$set": {DOOR_CODE_KEY: made}})
    change.asked.record(kind=History.DOOR_CODE_MADE, detail={"replaced": before is not None})
    return _served(market.slug, made, market.vendor_self_check_in), 200
