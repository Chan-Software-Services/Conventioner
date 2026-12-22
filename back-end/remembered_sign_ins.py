import hashlib
import secrets
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Iterable, Optional, Tuple

from flask import current_app, request

from db_config import get_database

REMEMBERED_SIGN_INS_COLLECTION = "vendor_remembered_sign_ins"
MARKET_ID_FIELD = "market_id"
EMAIL_FIELD = "email"
EXPIRES_AT_FIELD = "expires_at"
CREATED_AT_FIELD = "created_at"

SECRET_BYTES = 32

db = get_database()
remembered_collection = db[REMEMBERED_SIGN_INS_COLLECTION]

REMEMBER_AT_MOST = timedelta(days=120)

_LAST_DATE_ENDS_AT = time(12, 0, tzinfo=timezone.utc)


def now() -> datetime:
    return datetime.now(timezone.utc)


def _last_date_end(market_dates: Iterable[str]) -> Optional[datetime]:
    days = []
    for value in market_dates:
        try:
            days.append(date.fromisoformat(str(value)[:10]))
        except ValueError:
            continue
    if not days:
        return None
    return datetime.combine(max(days) + timedelta(days=1), _LAST_DATE_ENDS_AT)


def remembered_until(market_dates: Iterable[str], at: datetime) -> Optional[datetime]:
    last_date_end = _last_date_end(market_dates)
    if last_date_end is None or last_date_end <= at:
        return None
    return min(last_date_end, at + REMEMBER_AT_MOST)


def remembered_until_date(market_dates: Iterable[str], at: datetime) -> Optional[str]:
    dates = list(market_dates)
    until = remembered_until(dates, at)
    if until is None:
        return None
    if until == _last_date_end(dates):
        return (until - timedelta(days=1)).date().isoformat()
    return until.date().isoformat()


def cookie_name(market_id: str) -> str:
    return f"__Host-vendor_remember_{market_id}"


def _cookie_settings() -> dict:
    config = current_app.config
    return {
        "secure": config["VENDOR_REMEMBER_COOKIE_SECURE"],
        "httponly": config["VENDOR_REMEMBER_COOKIE_HTTPONLY"],
        "samesite": config["VENDOR_REMEMBER_COOKIE_SAMESITE"],
    }


def held_secret(market_id: str) -> Optional[str]:
    return request.cookies.get(cookie_name(market_id)) or None


def set_cookie(response: Any, market_id: str, secret: str, expires_at: datetime) -> None:
    response.set_cookie(
        cookie_name(market_id), secret, expires=expires_at, path="/", **_cookie_settings(),
    )


def clear_cookie(response: Any, market_id: str) -> None:
    response.set_cookie(cookie_name(market_id), "", expires=0, path="/", **_cookie_settings())


def _hash(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def remember(
    market_id: str, email: str, market_dates: Iterable[str],
) -> Optional[Tuple[str, datetime]]:
    at = now()
    expires_at = remembered_until(market_dates, at)
    if expires_at is None:
        return None
    secret = secrets.token_urlsafe(SECRET_BYTES)
    remembered_collection.insert_one({
        "_id": _hash(secret),
        MARKET_ID_FIELD: market_id,
        EMAIL_FIELD: email,
        EXPIRES_AT_FIELD: expires_at,
        CREATED_AT_FIELD: at,
    })
    return secret, expires_at


def recall(market_id: str, secret: str) -> Optional[str]:
    doc = remembered_collection.find_one({
        "_id": _hash(secret),
        MARKET_ID_FIELD: market_id,
        EXPIRES_AT_FIELD: {"$gt": now()},
    })
    return None if doc is None else doc.get(EMAIL_FIELD)


def forget(market_id: str, secret: str) -> None:
    remembered_collection.delete_one({"_id": _hash(secret), MARKET_ID_FIELD: market_id})


def delete_for_market(market_id: str) -> int:
    return remembered_collection.delete_many({MARKET_ID_FIELD: market_id}).deleted_count


def ensure_expiry_index() -> None:
    remembered_collection.create_index(
        [(EXPIRES_AT_FIELD, 1)],
        expireAfterSeconds=0,
        name="remembered_sign_in_ttl",
    )
