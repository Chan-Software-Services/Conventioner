from typing import Any, Dict, Optional, Tuple

from flask import jsonify, request

import api.applicants as ApplicantsApi
import api.attendance as AttendanceApi
import api.door as DoorApi
import api.market_actions as Actions
import db_config
import history as History
import sign_in_limits
from datatypes import (
    MarketPhase, phase_from_market_document, vendor_self_check_in_from_market_document,
)
from market_documents import vendor_page_market_by_slug
from utils.request_body import json_object, string_field

SIGN_IN_REQUIRED = "Authentication required. Your session may have expired. Please sign in again."
ANOTHER_MARKET = "Your sign-in is for a different market. Please sign in again."
NO_SEAT = "You have no table on this date."
NOT_TODAY = "Check-in is open on the day itself."
WRONG_DOOR_CODE = "That isn't this market's door code. Check it, or ask at the door."
NOT_YET = "Check-in opens when the market's days begin."
NOT_CHECKED_IN = "You are not checked in on this date."
SELF_CHECK_IN_OFF = (
    "Vendors are checked in and out by an organizer at this market. Ask at the door.")

VENDORS_OWN_CHECK_IN_UNASKED = (
    "a vendor holds no role on the market, so no row of the table asks their own check-in or "
    "check-out: their sign-in for this market, the market's days, its self check-in switch and, "
    "to check in or out, the door code are its check")


def _too_many(retry_after: Optional[int]):
    return sign_in_limits.too_many(
        retry_after, "Too many check-in attempts. Please try again in {wait}.", key="error")


def _refused(message: str, status: int):
    return jsonify({"error": message}), status


def _signed_in_vendor():
    token = ApplicantsApi.authenticate_request(request.headers.get("Authorization"))
    if not token:
        return None, _refused(SIGN_IN_REQUIRED, 401)
    return token, None


def _market_on_its_days(market_slug: str, token: Dict[str, Any]):
    market_doc = vendor_page_market_by_slug(
        db_config.get_database()["markets"], market_slug,
        fields=("id", "assignmentObject", DoorApi.SELF_CHECK_IN_KEY))
    if not market_doc:
        return None, _refused(ApplicantsApi.MARKET_NOT_FOUND, 404)
    if token.get("market_id") != market_doc.get("id"):
        return None, _refused(ANOTHER_MARKET, 403)
    phase = phase_from_market_document(market_doc)
    if phase is MarketPhase.ARCHIVED:
        return None, _refused(AttendanceApi.ENDED_REFUSAL, 409)
    if phase is not MarketPhase.MARKET_DAYS:
        return None, _refused(NOT_YET, 409)
    if not vendor_self_check_in_from_market_document(market_doc):
        return None, _refused(SELF_CHECK_IN_OFF, 403)
    return market_doc, None


def check_in(market_slug: str) -> Tuple[Any, int]:
    token, refused = _signed_in_vendor()
    if refused:
        return refused
    email = token["email"]
    refused = _too_many(sign_in_limits.count_attempt(sign_in_limits.CHECK_IN_PER_ADDRESS, email))
    if refused:
        return refused

    data = json_object(required=False)
    day = (string_field(data, "date") or "").strip()
    market_doc, refused = _market_on_its_days(market_slug, token)
    if refused:
        return refused
    if not day or not AttendanceApi.seated_on(market_doc, email, day):
        return _refused(NO_SEAT, 404)
    if not AttendanceApi.within_the_window(day):
        return _refused(NOT_TODAY, 409)
    if not DoorApi.door_code_matches(market_doc["id"], string_field(data, "doorCode")):
        return _refused(WRONG_DOOR_CODE, 403)

    result, status = AttendanceApi.record_attendance(
        History.unasked(market_doc["id"], None, Actions.CHECK_IN,
                        because=VENDORS_OWN_CHECK_IN_UNASKED),
        email, day, via=AttendanceApi.VIA_DOOR_CODE)
    return jsonify(result), status


def undo_check_in(market_slug: str) -> Tuple[Any, int]:
    token, refused = _signed_in_vendor()
    if refused:
        return refused
    day = (string_field(json_object(required=False), "date") or "").strip()
    market_doc, refused = _market_on_its_days(market_slug, token)
    if refused:
        return refused
    if day and not AttendanceApi.within_the_window(day):
        return _refused(NOT_TODAY, 409)
    result, status = AttendanceApi.undo_attendance(
        History.unasked(market_doc["id"], None, Actions.CHECK_IN,
                        because=VENDORS_OWN_CHECK_IN_UNASKED),
        token["email"], day, via=AttendanceApi.VIA_VENDOR_PAGE)
    return jsonify(result), status


def check_out(market_slug: str) -> Tuple[Any, int]:
    token, refused = _signed_in_vendor()
    if refused:
        return refused
    email = token["email"]
    refused = _too_many(sign_in_limits.count_attempt(sign_in_limits.CHECK_IN_PER_ADDRESS, email))
    if refused:
        return refused

    data = json_object(required=False)
    day = (string_field(data, "date") or "").strip()
    market_doc, refused = _market_on_its_days(market_slug, token)
    if refused:
        return refused
    if not AttendanceApi.within_the_window(day):
        return _refused(NOT_TODAY, 409)
    if not DoorApi.door_code_matches(market_doc["id"], string_field(data, "doorCode")):
        return _refused(WRONG_DOOR_CODE, 403)

    result, status = AttendanceApi.record_check_out(
        History.unasked(market_doc["id"], None, Actions.CHECK_IN,
                        because=VENDORS_OWN_CHECK_IN_UNASKED),
        email, day, via=AttendanceApi.VIA_DOOR_CODE)
    if status == 404 and result.get("error") == AttendanceApi.NO_CHECK_IN:
        return _refused(NOT_CHECKED_IN, 404)
    if status == 200:
        result = {"message": result["message"], "checkedOutAt": result["checkedOutAt"]}
    return jsonify(result), status


def undo_check_out(market_slug: str) -> Tuple[Any, int]:
    token, refused = _signed_in_vendor()
    if refused:
        return refused
    day = (string_field(json_object(required=False), "date") or "").strip()
    market_doc, refused = _market_on_its_days(market_slug, token)
    if refused:
        return refused
    if day and not AttendanceApi.within_the_window(day):
        return _refused(NOT_TODAY, 409)
    result, status = AttendanceApi.undo_check_out(
        History.unasked(market_doc["id"], None, Actions.CHECK_IN,
                        because=VENDORS_OWN_CHECK_IN_UNASKED),
        token["email"], day, via=AttendanceApi.VIA_VENDOR_PAGE)
    return jsonify(result), status
