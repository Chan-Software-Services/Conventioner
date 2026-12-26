import hashlib
import math
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from enum import Enum
from typing import Any, Callable, Dict, Optional, Tuple, Union

from pymongo import ReturnDocument

from utils.tokens import generate_otp, generate_reset_token, generate_verification_token

SECRETS_FIELD = "secrets"

SENDING = "sending"
LIVE = "live"
USED = "used"
DISCARDED = "discarded"

CODE_LIFE = timedelta(minutes=5)
CODE_WAIT = timedelta(hours=1)
CODE_TRIES = 5
RESET_LIFE = timedelta(hours=1)
RESET_WAIT = timedelta(hours=1)
VERIFY_LIFE = timedelta(hours=1)


def now() -> datetime:
    return datetime.now(timezone.utc)


def _salted_digest(salt: str, secret: str) -> str:
    return hashlib.sha256(f"{salt}:{secret}".encode("utf-8")).hexdigest()


def hash_code(code: str) -> str:
    salt = secrets.token_hex(16)
    return f"{salt}:{_salted_digest(salt, code)}"


def code_matches(stored: Any, candidate: str) -> bool:
    if not isinstance(stored, str) or ":" not in stored:
        return False
    salt, expected = stored.split(":", 1)
    return secrets.compare_digest(expected, _salted_digest(salt, candidate))


def hash_link(link: str) -> str:
    return hashlib.sha256(link.encode("utf-8")).hexdigest()


def _utc(moment: Any) -> Optional[datetime]:
    if not isinstance(moment, datetime):
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def _seconds_until(moment: Any, at: datetime) -> Optional[int]:
    until = _utc(moment)
    if until is None:
        return None
    left = (until - at).total_seconds()
    return math.ceil(left) if left > 0 else None


@dataclass(frozen=True)
class Kind:
    name: str
    make: Callable[[], str]
    hashed: Callable[[str], str]
    life: timedelta
    wait: Optional[timedelta]
    issued_to: Dict[str, Any]

    def path(self, field: Optional[str] = None) -> str:
        base = f"{SECRETS_FIELD}.{self.name}"
        return f"{base}.{field}" if field else base

    def record(self, account: Optional[dict]) -> Optional[dict]:
        held = (account or {}).get(SECRETS_FIELD) or {}
        record = held.get(self.name)
        return record if isinstance(record, dict) else None


CODE = Kind(
    name="code",
    make=lambda: generate_otp(),
    hashed=hash_code,
    life=CODE_LIFE,
    wait=CODE_WAIT,
    issued_to={"email_verified": True},
)


RESET = Kind(
    name="reset",
    make=lambda: generate_reset_token(),
    hashed=hash_link,
    life=RESET_LIFE,
    wait=RESET_WAIT,
    issued_to={},
)


VERIFY = Kind(
    name="verify",
    make=lambda: generate_verification_token(),
    hashed=hash_link,
    life=VERIFY_LIFE,
    wait=None,
    issued_to={"email_verified": {"$ne": True}},
)

KINDS = (CODE, RESET, VERIFY)

LINK_KINDS = (RESET, VERIFY)

LOOKUP_FIELDS = tuple(kind.path("hash") for kind in LINK_KINDS)


@dataclass(frozen=True)
class Issued:
    account_id: str
    secret: str
    hash: str
    expires_at: datetime


@dataclass(frozen=True)
class Wait:
    seconds: int


def _new(kind: Kind, account_id: str, at: datetime) -> Issued:
    secret = kind.make()
    return Issued(account_id=account_id, secret=secret, hash=kind.hashed(secret),
                  expires_at=at + kind.life)


def _sending(issued: Issued) -> dict:
    return {"hash": issued.hash, "expires_at": issued.expires_at, "next_allowed_at": None,
            "tries": 0, "state": SENDING}


def issue_with_a_new_account(kind: Kind, account_id: str) -> Tuple[Issued, Dict[str, Any]]:
    issued = _new(kind, account_id, now())
    return issued, {SECRETS_FIELD: {kind.name: _sending(issued)}}


def issue(users, kind: Kind, account: dict) -> Union[Issued, Wait, None]:
    at = now()
    issued = _new(kind, account["id"], at)
    wrote = users.update_one(
        {
            "id": account["id"],
            **kind.issued_to,
            "$or": [{kind.path("next_allowed_at"): None},
                    {kind.path("next_allowed_at"): {"$lte": at}}],
            "$nor": [{kind.path("state"): SENDING, kind.path("expires_at"): {"$gt": at}}],
        },
        {"$set": {kind.path(): _sending(issued)}},
    )
    if wrote.matched_count == 1:
        return issued
    held = users.find_one({"id": account["id"], **kind.issued_to}, {"_id": 0, kind.path(): 1})
    if held is None:
        return None
    record = kind.record(held) or {}
    expires_at = _utc(record.get("expires_at"))
    if record.get("state") == SENDING and expires_at is not None and expires_at > at:
        left = _seconds_until(expires_at + (kind.wait or timedelta(0)), at)
    else:
        left = _seconds_until(record.get("next_allowed_at"), at)
    return Wait(seconds=max(1, left or 0))


def _still_sending(kind: Kind, issued: Issued, at: datetime) -> dict:
    return {
        "id": issued.account_id,
        kind.path("hash"): issued.hash,
        kind.path("state"): SENDING,
        kind.path("expires_at"): {"$gt": at},
    }


def accepted(users, kind: Kind, issued: Issued) -> None:
    at = now()
    users.update_one(
        _still_sending(kind, issued, at),
        {"$set": {kind.path("state"): LIVE,
                  kind.path("next_allowed_at"): (at if kind.wait is None
                                                 else issued.expires_at + kind.wait)}},
    )


def refused(users, kind: Kind, issued: Issued) -> None:
    users.update_one(_still_sending(kind, issued, now()), {"$unset": {kind.path(): ""}})


class Tried(Enum):
    WRONG = "wrong"
    EXPIRED = "expired"
    RIGHT = "right"


@dataclass(frozen=True)
class CodeTry:
    outcome: Tried
    account: Optional[dict] = None
    wait: Optional[int] = None


def try_code(users, email: str, candidate: str) -> CodeTry:
    at = now()
    account = users.find_one_and_update(
        {"email": email, CODE.path("state"): LIVE, CODE.path("tries"): {"$lt": CODE_TRIES}},
        {"$inc": {CODE.path("tries"): 1}},
        return_document=ReturnDocument.AFTER,
    )
    record = CODE.record(account)
    if record is None:
        return CodeTry(Tried.WRONG)
    if not code_matches(record.get("hash"), candidate):
        if record.get("tries", 0) >= CODE_TRIES:
            users.update_one(
                {"email": email, CODE.path("hash"): record["hash"], CODE.path("state"): LIVE},
                {"$set": {CODE.path("state"): DISCARDED}},
            )
        return CodeTry(Tried.WRONG)
    expires_at = _utc(record.get("expires_at"))
    if expires_at is None or expires_at <= at:
        return CodeTry(Tried.EXPIRED, wait=_seconds_until(record.get("next_allowed_at"), at))
    return CodeTry(Tried.RIGHT, account=account)


def use_code(users, account: dict) -> bool:
    record = CODE.record(account) or {}
    used = users.update_one(
        {"email": account["email"], CODE.path("hash"): record.get("hash"),
         CODE.path("state"): LIVE},
        {"$set": {CODE.path("state"): USED, CODE.path("next_allowed_at"): None}},
    )
    return used.modified_count == 1


class Link(Enum):
    INVALID = "invalid"
    EXPIRED = "expired"
    LIVE = "live"


def find_link(users, kind: Kind, link: str) -> Link:
    held = users.find_one({kind.path("hash"): kind.hashed(link), kind.path("state"): LIVE},
                          {"_id": 0, kind.path(): 1})
    record = kind.record(held)
    if record is None:
        return Link.INVALID
    expires_at = _utc(record.get("expires_at"))
    if expires_at is None or expires_at <= now():
        return Link.EXPIRED
    return Link.LIVE


def use_reset_link(users, link: str, password: str, login_id: str) -> Optional[str]:
    used = users.find_one_and_update(
        {RESET.path("hash"): hash_link(link), RESET.path("state"): LIVE,
         RESET.path("expires_at"): {"$gt": now()}},
        {
            "$set": {"password": password, "login_id": login_id, "email_verified": True,
                     RESET.path("state"): USED, RESET.path("next_allowed_at"): None},
            "$unset": {kind.path(): "" for kind in KINDS if kind is not RESET},
        },
        projection={"_id": 0, "id": 1},
    )
    return None if used is None else used.get("id")


def use_verification_link(users, link: str) -> Optional[bool]:
    used = users.find_one_and_update(
        {VERIFY.path("hash"): hash_link(link), VERIFY.path("state"): LIVE,
         VERIFY.path("expires_at"): {"$gt": now()}},
        {"$set": {"email_verified": True, VERIFY.path("state"): USED,
                  VERIFY.path("next_allowed_at"): None}},
        projection={"_id": 0, "email_verified": 1},
        return_document=ReturnDocument.BEFORE,
    )
    if used is None:
        return None
    return used.get("email_verified") is True


def verify_by_hand(users, email: str) -> bool:
    verified = users.update_one(
        {"email": email},
        {"$set": {"email_verified": True},
         "$unset": {VERIFY.path(): ""}},
    )
    return verified.matched_count == 1
