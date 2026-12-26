import hashlib
import html
import logging
import secrets
from datetime import datetime, timedelta, timezone
from enum import Enum
from typing import Optional

from flask import current_app, jsonify, request
from pymongo import ReturnDocument
from pymongo.errors import PyMongoError

import remembered_sign_ins as RememberedSignIns
import sign_in_limits
from client_errors import traceback_without_messages
from db_config import get_database
from market_documents import market_dates_of, market_id_at_slug, vendor_page_market_by_slug
from utils import captcha
from utils.email import frontend_url, one_line, send_mail
from utils.application_token import generate_application_token
from utils.email_address import normalized_email
from utils.request_body import string_field

logger = logging.getLogger(__name__)

APPLICANT_LOGIN_CHALLENGES_COLLECTION = "applicant_login_challenges"
MARKET_ID_FIELD = "market_id"
EMAIL_FIELD = "email"
CONSUMED_FIELD = "consumed"
EXPIRES_AT_FIELD = "expires_at"
ATTEMPTS_FIELD = "attempts"
SEQUENCE_FIELD = "sequence"

db = get_database()
challenges_collection = db[APPLICANT_LOGIN_CHALLENGES_COLLECTION]

_indexes_ready = False


class ApplicantLoginIndexError(RuntimeError):
    pass


def ensure_applicant_login_indexes() -> None:
    global _indexes_ready
    if _indexes_ready:
        return
    try:
        challenges_collection.create_index(
            [(MARKET_ID_FIELD, 1), (EMAIL_FIELD, 1)],
            unique=True,
            name="market_email_unique",
        )
        challenges_collection.create_index(
            [(EXPIRES_AT_FIELD, 1)],
            expireAfterSeconds=0,
            name="challenge_ttl",
        )
        sign_in_limits.ensure_expiry_index()
        RememberedSignIns.ensure_expiry_index()
    except PyMongoError as exc:
        message = (
            f"The indexes on {APPLICANT_LOGIN_CHALLENGES_COLLECTION}, "
            f"{sign_in_limits.SIGN_IN_ATTEMPTS_COLLECTION} and "
            f"{RememberedSignIns.REMEMBERED_SIGN_INS_COLLECTION} could not be built "
            f"({type(exc).__name__}, code {getattr(exc, 'code', None)}), so nothing is keeping "
            f"one code per address or cleaning up expired challenges, rate limit counters and "
            f"remembered sign-ins. Duplicate challenges, which a duplicate key error means, can be "
            f"deleted: each expires within {CODE_EXPIRY_MINUTES} minutes anyway."
        )
        logger.critical("%s", message)
        raise ApplicantLoginIndexError(message) from None
    _indexes_ready = True


CODE_LENGTH = 6
CODE_EXPIRY_MINUTES = 10
MAX_CODE_ATTEMPTS = 5


def _generate_code() -> str:
    return "".join(secrets.choice("0123456789") for _ in range(CODE_LENGTH))


def _code_expiry() -> datetime:
    return datetime.now(timezone.utc) + timedelta(minutes=CODE_EXPIRY_MINUTES)


def _hash_code(code: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.sha256(f"{salt}:{code}".encode()).hexdigest()
    return f"{salt}:{digest}"


def _verify_code(stored: str, candidate: str) -> bool:
    if ":" not in stored:
        return False
    salt, expected = stored.split(":", 1)
    actual = hashlib.sha256(f"{salt}:{candidate}".encode()).hexdigest()
    return secrets.compare_digest(expected, actual)


_REQUEST_CODE_BODY = {"message": "We've sent a code to this address."}
_REQUEST_CODE_STATUS = 200

_VERIFY_FAILURE_STATUS = 401
_RETRY_BODY = {
    "message": "That code isn't right. Check you typed the newest code and try again.",
    "codeState": "retry",
}
_SPENT_BODY = {
    "message": "That code no longer works. Send yourself a new code.",
    "codeState": "spent",
}

_RESUME_FAILURE_BODY = {"message": "Sign in with a code."}


def _caller_refusal(limit: sign_in_limits.SignInLimit):
    return _too_many(sign_in_limits.count_attempt(limit, sign_in_limits.caller()))


_TOO_MANY = "Too many sign-in attempts. Please try again in {wait}."


def _too_many(retry_after: Optional[int]):
    return sign_in_limits.too_many(retry_after, _TOO_MANY)


_CODE_REQUEST = sign_in_limits.MailBounds(
    per_caller=sign_in_limits.REQUEST_CODE_PER_CALLER,
    per_caller_and_address=sign_in_limits.REQUEST_CODE_PER_CALLER_AND_ADDRESS,
    per_caller_and_address_hour=sign_in_limits.REQUEST_CODE_PER_CALLER_AND_ADDRESS_HOUR,
    per_address=sign_in_limits.REQUEST_CODE_PER_ADDRESS_HOUR,
)


_CODE_SIGN_IN = sign_in_limits.SecretBounds(
    sign_in_limits.VERIFY_CODE_PER_CALLER,
    sign_in_limits.VERIFY_CODE_PER_CALLER_AND_ADDRESS,
    sign_in_limits.VERIFY_CODE_PER_ADDRESS_CEILING,
    captcha.VENDOR_SIGN_IN,
)


def _too_many_requests(refusal: Optional[sign_in_limits.Refusal]):
    return sign_in_limits.answer(refusal, _TOO_MANY)


def _limit_clock() -> datetime:
    return datetime.now(timezone.utc)


def _email_from(data) -> Optional[str]:
    email = normalized_email(string_field(data, "email"))
    return email if email and "@" in email else None


def _send_code_email(
    email: str, code: str, market_name: str, market_slug: str, sequence: int
) -> bool:
    page_url = f"{frontend_url()}/{market_slug}/vendor"
    name_in_html = html.escape(market_name, quote=True)
    name_in_words = one_line(market_name)

    html_content = f"""
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Your sign-in code</title>
    </head>
    <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h1 style="color: #36826f;">Your sign-in code</h1>
        <p>You asked to sign in to your page for <strong>{name_in_html}</strong>.</p>
        <div style="background-color: #f5f5f5; border: 2px dashed #36826f; padding: 20px; text-align: center; margin: 30px 0;">
            <p style="font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #36826f; margin: 0;">{code}</p>
        </div>
        <p>Enter it on <a href="{page_url}">your page for {name_in_html}</a>.</p>
        <p style="color: #777474; font-size: 12px; margin-top: 30px;">This code expires in {CODE_EXPIRY_MINUTES} minutes. Only the newest code works.</p>
        <p style="color: #777474; font-size: 12px;">If you didn't request this code, please ignore this email.</p>
    </body>
    </html>
    """

    text_content = f"""
    Your sign-in code

    You asked to sign in to your page for "{name_in_words}".

    Your code: {code}

    Enter it on your page for {name_in_words}: {page_url}

    This code expires in {CODE_EXPIRY_MINUTES} minutes. Only the newest code works.

    If you didn't request this code, please ignore this email.
    """

    return send_mail(
        "applicant sign-in code",
        email,
        f"Your sign-in code for {name_in_words} (#{sequence})",
        html_content,
        text_content,
    )


def _store_challenge(market_id: str, email: str, code: str, expires_at: datetime) -> int:
    challenge = challenges_collection.find_one_and_update(
        {MARKET_ID_FIELD: market_id, EMAIL_FIELD: email},
        {
            "$set": {
                "code_hash": _hash_code(code),
                EXPIRES_AT_FIELD: expires_at,
                CONSUMED_FIELD: False,
                ATTEMPTS_FIELD: 0,
                "created_at": datetime.now(timezone.utc).isoformat(),
            },
            "$inc": {SEQUENCE_FIELD: 1},
        },
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    return challenge[SEQUENCE_FIELD]


class _Verified(Enum):
    SIGNED_IN = "signed_in"
    RETRY = "retry"
    SPENT = "spent"


def _try_code(market_id: str, email: str, candidate_code: str) -> _Verified:
    challenge = challenges_collection.find_one_and_update(
        {
            MARKET_ID_FIELD: market_id,
            EMAIL_FIELD: email,
            CONSUMED_FIELD: False,
            EXPIRES_AT_FIELD: {"$gt": datetime.now(timezone.utc)},
            ATTEMPTS_FIELD: {"$lt": MAX_CODE_ATTEMPTS},
        },
        {"$inc": {ATTEMPTS_FIELD: 1}},
        return_document=ReturnDocument.AFTER,
    )
    if challenge is None:
        return _Verified.SPENT

    stored_hash = challenge.get("code_hash", "")
    this_code_unconsumed = {
        MARKET_ID_FIELD: market_id,
        EMAIL_FIELD: email,
        "code_hash": stored_hash,
        CONSUMED_FIELD: False,
    }
    if _verify_code(stored_hash, candidate_code):
        won = challenges_collection.update_one(
            this_code_unconsumed, {"$set": {CONSUMED_FIELD: True}}
        )
        return _Verified.SIGNED_IN if won.modified_count == 1 else _Verified.SPENT

    if challenge.get(ATTEMPTS_FIELD, MAX_CODE_ATTEMPTS) >= MAX_CODE_ATTEMPTS:
        challenges_collection.update_one(this_code_unconsumed, {"$set": {CONSUMED_FIELD: True}})
        return _Verified.SPENT
    return _Verified.RETRY


def request_login_code(market_slug: str) -> tuple:
    now = _limit_clock()
    refused = _too_many_requests(_CODE_REQUEST.caller_refusal(now))
    if refused:
        return refused
    data = request.get_json(silent=True)
    if not captcha.captcha_passes(string_field(data, "captcha_token"), captcha.VENDOR_SIGN_IN):
        return captcha.human_check_needed("message")
    email = _email_from(data)
    if not email:
        return jsonify(_REQUEST_CODE_BODY), _REQUEST_CODE_STATUS
    refused = _too_many_requests(_CODE_REQUEST.before_the_mail(email, now))
    if refused:
        return refused

    market_doc = vendor_page_market_by_slug(
        db["markets"],
        market_slug,
        fields=("id", "name"),
    )
    if market_doc is None:
        return jsonify(_REQUEST_CODE_BODY), _REQUEST_CODE_STATUS

    market_id = market_doc.get("id", "")
    market_name = market_doc.get("name", "this market")

    code = _generate_code()
    expires_at = _code_expiry()
    sequence = _store_challenge(market_id, email, code, expires_at)

    try:
        delivered = _send_code_email(email, code, market_name, market_slug, sequence)
    except Exception as error:
        logger.error(
            "Applicant sign-in code for market %s could not be sent\n%s",
            market_slug, traceback_without_messages(error),
        )
    else:
        if not delivered:
            logger.error("Applicant sign-in code for market %s was not sent", market_slug)

    return jsonify(_REQUEST_CODE_BODY), _REQUEST_CODE_STATUS


def verify_login_code(market_slug: str) -> tuple:
    now = _limit_clock()
    refused = _too_many_requests(_CODE_SIGN_IN.caller_refusal(now))
    if refused:
        return refused
    data = request.get_json(silent=True)
    email = _email_from(data)
    if email:
        refused = _too_many_requests(_CODE_SIGN_IN.before_the_secret(
            email, string_field(data, "captcha_token"), now))
        if refused:
            return refused

    code = (string_field(data, "code") or "").strip()

    if not email or not code:
        return jsonify(_SPENT_BODY), _VERIFY_FAILURE_STATUS

    market_doc = vendor_page_market_by_slug(
        db["markets"],
        market_slug,
        fields=("id", "setupObject"),
    )
    if market_doc is None:
        return jsonify(_SPENT_BODY), _VERIFY_FAILURE_STATUS

    market_id = market_doc.get("id", "")
    if not market_id:
        return jsonify(_SPENT_BODY), _VERIFY_FAILURE_STATUS

    verified = _try_code(market_id, email, code)
    if verified is _Verified.SIGNED_IN:
        _CODE_SIGN_IN.signed_in(email, now)
        response = _signed_in(market_id, email)
        _remember_on_this_device(
            response, market_id, email, market_dates_of(market_doc),
            remember=isinstance(data, dict) and data.get("remember") is True,
        )
        return response, 200
    if verified is _Verified.RETRY:
        return jsonify(_RETRY_BODY), _VERIFY_FAILURE_STATUS
    return jsonify(_SPENT_BODY), _VERIFY_FAILURE_STATUS


def _signed_in(market_id: str, email: str):
    return jsonify({
        "success": True,
        "marketId": market_id,
        "applicantEmail": email,
        "token": generate_application_token(market_id, email),
    })


def _remember_on_this_device(response, market_id: str, email: str, market_dates, remember: bool):
    held = RememberedSignIns.held_secret(market_id)
    if held:
        RememberedSignIns.forget(market_id, held)
    made = RememberedSignIns.remember(market_id, email, market_dates) if remember else None
    if made:
        secret, expires_at = made
        RememberedSignIns.set_cookie(response, market_id, secret, expires_at)
    elif held:
        RememberedSignIns.clear_cookie(response, market_id)


def resume_sign_in(market_slug: str) -> tuple:
    refused = _caller_refusal(sign_in_limits.RESUME_PER_CALLER)
    if refused:
        return refused

    market_doc = vendor_page_market_by_slug(db["markets"], market_slug, fields=("id",))
    market_id = (market_doc or {}).get("id") or market_id_at_slug(db["markets"], market_slug)
    secret = RememberedSignIns.held_secret(market_id) if market_id else None
    email = RememberedSignIns.recall(market_id, secret) if market_doc and secret else None
    if email:
        return _signed_in(market_id, email), 200

    response = jsonify(_RESUME_FAILURE_BODY)
    if secret:
        RememberedSignIns.forget(market_id, secret)
        RememberedSignIns.clear_cookie(response, market_id)
    return response, _VERIFY_FAILURE_STATUS


def sign_out(market_slug: str) -> tuple:
    market_id = market_id_at_slug(db["markets"], market_slug)
    secret = RememberedSignIns.held_secret(market_id) if market_id else None
    response = current_app.response_class(status=204)
    if secret:
        RememberedSignIns.forget(market_id, secret)
        RememberedSignIns.clear_cookie(response, market_id)
    return response, 204


def delete_challenges_for_market(market_id: str) -> int:
    return challenges_collection.delete_many({MARKET_ID_FIELD: market_id}).deleted_count
