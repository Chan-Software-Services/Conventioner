import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional, Tuple

from pymongo.errors import PyMongoError

from db_config import get_database

SESSIONS_COLLECTION = "organizer_sessions"
USER_ID_FIELD = "user_id"
LOGIN_ID_FIELD = "login_id"
REMEMBERED_FIELD = "remembered"
CREATED_AT_FIELD = "created_at"
EXPIRES_AT_FIELD = "expires_at"

EXPIRY_INDEX = "organizer_session_ttl"
USER_INDEX = "organizer_session_user"

SECRET_BYTES = 32

SIGN_IN_LIFETIME = timedelta(hours=12)

REMEMBERED_SIGN_IN_LIFETIME = timedelta(days=30)

db = get_database()
sessions_collection = db[SESSIONS_COLLECTION]


class OrganizerSessionIndexError(RuntimeError):
    pass


def now() -> datetime:
    return datetime.now(timezone.utc)


def _hash(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def lifetime(remembered: bool) -> timedelta:
    return REMEMBERED_SIGN_IN_LIFETIME if remembered else SIGN_IN_LIFETIME


def start(user_id: str, login_id: str, remembered: bool) -> str:
    at = now()
    secret = secrets.token_urlsafe(SECRET_BYTES)
    sessions_collection.insert_one({
        "_id": _hash(secret),
        USER_ID_FIELD: user_id,
        LOGIN_ID_FIELD: login_id,
        REMEMBERED_FIELD: bool(remembered),
        CREATED_AT_FIELD: at,
        EXPIRES_AT_FIELD: at + lifetime(remembered),
    })
    return secret


def recall(secret: str) -> Optional[Tuple[str, str]]:
    if not isinstance(secret, str) or not secret:
        return None
    doc = sessions_collection.find_one({"_id": _hash(secret), EXPIRES_AT_FIELD: {"$gt": now()}})
    if doc is None:
        return None
    return doc.get(USER_ID_FIELD), doc.get(LOGIN_ID_FIELD)


def end(secret: Optional[str]) -> None:
    if isinstance(secret, str) and secret:
        sessions_collection.delete_one({"_id": _hash(secret)})


def end_all(user_id: Optional[str]) -> int:
    if not user_id:
        return 0
    return sessions_collection.delete_many({USER_ID_FIELD: user_id}).deleted_count


def ensure_organizer_session_indexes() -> None:
    try:
        sessions_collection.create_index(
            [(EXPIRES_AT_FIELD, 1)], expireAfterSeconds=0, name=EXPIRY_INDEX,
        )
        sessions_collection.create_index([(USER_ID_FIELD, 1)], name=USER_INDEX)
    except PyMongoError as exc:
        raise OrganizerSessionIndexError(
            f"Could not build the indexes on {SESSIONS_COLLECTION} ({type(exc).__name__}, code "
            f"{getattr(exc, 'code', None)}): without them an ended sign-in is never removed and "
            f"Sign out everywhere scans every sign-in."
        ) from None
