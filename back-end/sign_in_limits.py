import hashlib
import ipaddress
import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Optional, Tuple, Union

from flask import jsonify, request
from pymongo import ReturnDocument

from db_config import get_database
from utils import captcha

SIGN_IN_ATTEMPTS_COLLECTION = "sign_in_attempts"
COUNT_FIELD = "count"
EXPIRES_AT_FIELD = "expires_at"

db = get_database()
attempts_collection = db[SIGN_IN_ATTEMPTS_COLLECTION]


@dataclass(frozen=True)
class SignInLimit:
    name: str
    attempts: int
    window: timedelta


REQUEST_CODE_PER_CALLER = SignInLimit("request-code:caller", attempts=300, window=timedelta(minutes=15))
REQUEST_CODE_PER_CALLER_AND_ADDRESS = SignInLimit(
    "request-code:caller-address", attempts=5, window=timedelta(minutes=15))
REQUEST_CODE_PER_CALLER_AND_ADDRESS_HOUR = SignInLimit(
    "request-code:caller-address-hour", attempts=10, window=timedelta(hours=1))
REQUEST_CODE_PER_ADDRESS_HOUR = SignInLimit(
    "request-code:address-hour", attempts=20, window=timedelta(hours=1))
VERIFY_CODE_PER_CALLER = SignInLimit("verify-code:caller", attempts=300, window=timedelta(minutes=15))
VERIFY_CODE_PER_CALLER_AND_ADDRESS = SignInLimit(
    "verify-code:caller-address", attempts=10, window=timedelta(minutes=15))
VERIFY_CODE_PER_ADDRESS_CEILING = SignInLimit(
    "verify-code:address-ceiling", attempts=50, window=timedelta(minutes=15))
RESUME_PER_CALLER = SignInLimit("resume:caller", attempts=300, window=timedelta(minutes=15))
CHECK_IN_PER_ADDRESS = SignInLimit("check-in:address", attempts=10, window=timedelta(minutes=15))
PASSWORD_PER_CALLER = SignInLimit("password:caller", attempts=50, window=timedelta(minutes=15))
PASSWORD_PER_CALLER_AND_ADDRESS = SignInLimit(
    "password:caller-address", attempts=10, window=timedelta(minutes=15))
PASSWORD_PER_ADDRESS_CEILING = SignInLimit(
    "password:address-ceiling", attempts=50, window=timedelta(minutes=15))
ORGANIZER_CODE_PER_CALLER = SignInLimit(
    "organizer-code:caller", attempts=60, window=timedelta(minutes=15))
ORGANIZER_CODE_PER_CALLER_AND_ADDRESS = SignInLimit(
    "organizer-code:caller-address", attempts=10, window=timedelta(minutes=15))
ORGANIZER_CODE_PER_ADDRESS_CEILING = SignInLimit(
    "organizer-code:address-ceiling", attempts=50, window=timedelta(minutes=15))
ORGANIZER_CODE_REQUEST_PER_CALLER = SignInLimit(
    "organizer-code-request:caller", attempts=30, window=timedelta(minutes=15))
ORGANIZER_CODE_REQUEST_PER_CALLER_AND_ADDRESS = SignInLimit(
    "organizer-code-request:caller-address", attempts=5, window=timedelta(minutes=15))
ORGANIZER_CODE_REQUEST_PER_CALLER_AND_ADDRESS_HOUR = SignInLimit(
    "organizer-code-request:caller-address-hour", attempts=10, window=timedelta(hours=1))
ORGANIZER_CODE_REQUEST_PER_ADDRESS_HOUR = SignInLimit(
    "organizer-code-request:address-hour", attempts=20, window=timedelta(hours=1))
RESET_LINK_PER_CALLER = SignInLimit("reset-link:caller", attempts=30, window=timedelta(minutes=15))
RESET_LINK_PER_CALLER_AND_ADDRESS = SignInLimit(
    "reset-link:caller-address", attempts=5, window=timedelta(minutes=15))
RESET_LINK_PER_CALLER_AND_ADDRESS_HOUR = SignInLimit(
    "reset-link:caller-address-hour", attempts=10, window=timedelta(hours=1))
RESET_LINK_PER_ADDRESS_HOUR = SignInLimit(
    "reset-link:address-hour", attempts=20, window=timedelta(hours=1))
VERIFICATION_LINK_PER_CALLER = SignInLimit(
    "verification-link:caller", attempts=30, window=timedelta(minutes=15))
VERIFICATION_LINK_PER_CALLER_AND_ADDRESS = SignInLimit(
    "verification-link:caller-address", attempts=5, window=timedelta(minutes=15))
VERIFICATION_LINK_PER_CALLER_AND_ADDRESS_HOUR = SignInLimit(
    "verification-link:caller-address-hour", attempts=10, window=timedelta(hours=1))
VERIFICATION_LINK_PER_ADDRESS_HOUR = SignInLimit(
    "verification-link:address-hour", attempts=20, window=timedelta(hours=1))
SIGN_UP_PER_CALLER = SignInLimit("sign-up:caller", attempts=30, window=timedelta(minutes=15))
SIGN_UP_PER_CALLER_AND_ADDRESS = SignInLimit(
    "sign-up:caller-address", attempts=5, window=timedelta(minutes=15))
SIGN_UP_PER_CALLER_AND_ADDRESS_HOUR = SignInLimit(
    "sign-up:caller-address-hour", attempts=10, window=timedelta(hours=1))
SIGN_UP_PER_ADDRESS_HOUR = SignInLimit("sign-up:address-hour", attempts=20, window=timedelta(hours=1))
SIGN_UP_PER_CALLER_DAY = SignInLimit("sign-up:caller-day", attempts=100, window=timedelta(days=1))
INVITATION_PER_INVITER = SignInLimit(
    "invitation:inviter", attempts=100, window=timedelta(minutes=15))
INVITATION_PER_ADDRESS = SignInLimit(
    "invitation:address", attempts=5, window=timedelta(minutes=15))

CONNECT_AUTHORIZE_PER_CALLER = SignInLimit(
    "connect:authorize:caller", attempts=60, window=timedelta(minutes=15))

CONNECT_TOKEN_PER_CALLER = SignInLimit(
    "connect:token:caller", attempts=120, window=timedelta(minutes=15))

CONNECT_CALLS_PER_CONNECTION = SignInLimit(
    "connect:calls:connection", attempts=600, window=timedelta(minutes=10))

LIMITS = (
    REQUEST_CODE_PER_CALLER,
    REQUEST_CODE_PER_CALLER_AND_ADDRESS,
    REQUEST_CODE_PER_CALLER_AND_ADDRESS_HOUR,
    REQUEST_CODE_PER_ADDRESS_HOUR,
    VERIFY_CODE_PER_CALLER,
    VERIFY_CODE_PER_CALLER_AND_ADDRESS,
    VERIFY_CODE_PER_ADDRESS_CEILING,
    RESUME_PER_CALLER,
    CHECK_IN_PER_ADDRESS,
    PASSWORD_PER_CALLER,
    PASSWORD_PER_CALLER_AND_ADDRESS,
    PASSWORD_PER_ADDRESS_CEILING,
    ORGANIZER_CODE_PER_CALLER,
    ORGANIZER_CODE_PER_CALLER_AND_ADDRESS,
    ORGANIZER_CODE_PER_ADDRESS_CEILING,
    ORGANIZER_CODE_REQUEST_PER_CALLER,
    ORGANIZER_CODE_REQUEST_PER_CALLER_AND_ADDRESS,
    ORGANIZER_CODE_REQUEST_PER_CALLER_AND_ADDRESS_HOUR,
    ORGANIZER_CODE_REQUEST_PER_ADDRESS_HOUR,
    RESET_LINK_PER_CALLER,
    RESET_LINK_PER_CALLER_AND_ADDRESS,
    RESET_LINK_PER_CALLER_AND_ADDRESS_HOUR,
    RESET_LINK_PER_ADDRESS_HOUR,
    VERIFICATION_LINK_PER_CALLER,
    VERIFICATION_LINK_PER_CALLER_AND_ADDRESS,
    VERIFICATION_LINK_PER_CALLER_AND_ADDRESS_HOUR,
    VERIFICATION_LINK_PER_ADDRESS_HOUR,
    SIGN_UP_PER_CALLER,
    SIGN_UP_PER_CALLER_AND_ADDRESS,
    SIGN_UP_PER_CALLER_AND_ADDRESS_HOUR,
    SIGN_UP_PER_ADDRESS_HOUR,
    SIGN_UP_PER_CALLER_DAY,
    INVITATION_PER_INVITER,
    INVITATION_PER_ADDRESS,
    CONNECT_AUTHORIZE_PER_CALLER,
    CONNECT_TOKEN_PER_CALLER,
    CONNECT_CALLS_PER_CONNECTION,
)


IPV6_CALLER_PREFIX = 64


def caller() -> str:
    remote = request.remote_addr or "unknown"
    try:
        address = ipaddress.ip_address(remote)
    except ValueError:
        return remote
    if address.version == 4:
        return str(address)
    if address.ipv4_mapped is not None:
        return str(address.ipv4_mapped)
    network = ipaddress.IPv6Network((int(address), IPV6_CALLER_PREFIX), strict=False)
    return str(network)


def caller_and_address(address: str) -> str:
    return f"{caller()}\0{address}"


def ensure_expiry_index() -> None:
    attempts_collection.create_index(
        [(EXPIRES_AT_FIELD, 1)],
        expireAfterSeconds=0,
        name="sign_in_attempt_ttl",
    )


def _window(limit: SignInLimit, subject: str, now: datetime) -> Tuple[str, datetime]:
    window_seconds = limit.window.total_seconds()
    window = math.floor(now.timestamp() / window_seconds)
    window_ends = datetime.fromtimestamp((window + 1) * window_seconds, tz=timezone.utc)
    key = hashlib.sha256(f"{limit.name}\0{subject}\0{window}".encode()).hexdigest()
    return key, window_ends


def count_attempt(limit: SignInLimit, subject: str, now: Optional[datetime] = None) -> Optional[int]:
    now = now or datetime.now(timezone.utc)
    key, window_ends = _window(limit, subject, now)
    counter = attempts_collection.find_one_and_update(
        {"_id": key},
        {"$inc": {COUNT_FIELD: 1}, "$setOnInsert": {EXPIRES_AT_FIELD: window_ends}},
        upsert=True,
        return_document=ReturnDocument.AFTER,
    )
    if counter[COUNT_FIELD] <= limit.attempts:
        return None
    return max(1, math.ceil((window_ends - now).total_seconds()))


def take_back_attempt(limit: SignInLimit, subject: str, now: datetime) -> None:
    key, _ = _window(limit, subject, now)
    attempts_collection.update_one({"_id": key, COUNT_FIELD: {"$gt": 0}}, {"$inc": {COUNT_FIELD: -1}})


def wait_in_words(seconds: int) -> str:
    if seconds > 2 * 3600:
        return f"{math.ceil(seconds / 3600)} hours"
    minutes = math.ceil(seconds / 60)
    return "1 minute" if minutes == 1 else f"{minutes} minutes"


def too_many(
    retry_after: Optional[int], sentence: str, key: str = "message",
) -> Optional[Tuple[Any, int]]:
    if retry_after is None:
        return None
    response = jsonify({key: sentence.format(wait=wait_in_words(retry_after))})
    response.headers["Retry-After"] = str(retry_after)
    return response, 429


@dataclass(frozen=True)
class TooMany:
    seconds: int


@dataclass(frozen=True)
class HumanCheckNeeded:
    pass


Refusal = Union[TooMany, HumanCheckNeeded]


def answer(
    refusal: Optional[Refusal], sentence: str, key: str = "message",
) -> Optional[Tuple[Any, int]]:
    if refusal is None:
        return None
    if isinstance(refusal, HumanCheckNeeded):
        return captcha.human_check_needed(key)
    return too_many(refusal.seconds, sentence, key=key)


def _refused(limit: SignInLimit, subject: str, now: datetime) -> Optional[TooMany]:
    retry_after = count_attempt(limit, subject, now)
    return None if retry_after is None else TooMany(retry_after)


@dataclass(frozen=True)
class MailBounds:
    per_caller: SignInLimit
    per_caller_and_address: SignInLimit
    per_caller_and_address_hour: SignInLimit
    per_address: SignInLimit
    per_caller_day: Optional[SignInLimit] = None

    def caller_refusal(self, now: datetime) -> Optional[TooMany]:
        refused = _refused(self.per_caller, caller(), now)
        if refused is not None or self.per_caller_day is None:
            return refused
        return _refused(self.per_caller_day, caller(), now)

    def before_the_mail(self, address: str, now: datetime) -> Optional[TooMany]:
        pair = caller_and_address(address)
        refused = _refused(self.per_caller_and_address, pair, now)
        if refused is not None:
            return refused
        refused = _refused(self.per_caller_and_address_hour, pair, now)
        if refused is not None:
            return refused
        return _refused(self.per_address, address, now)


@dataclass(frozen=True)
class SecretBounds:
    per_caller: SignInLimit
    per_caller_and_address: SignInLimit
    per_address: SignInLimit
    action: str

    def caller_refusal(self, now: datetime) -> Optional[TooMany]:
        return _refused(self.per_caller, caller(), now)

    def before_the_secret(
        self, address: str, captcha_token: Optional[str], now: datetime,
    ) -> Optional[Refusal]:
        pair = caller_and_address(address)
        refused = _refused(self.per_caller_and_address, pair, now)
        if refused is not None:
            return refused
        if count_attempt(self.per_address, address, now) is None:
            return None
        if captcha.captcha_passes(captcha_token, self.action):
            return None
        take_back_attempt(self.per_caller_and_address, pair, now)
        take_back_attempt(self.per_address, address, now)
        return HumanCheckNeeded()

    def signed_in(self, address: str, now: datetime) -> None:
        take_back_attempt(self.per_caller, caller(), now)
        take_back_attempt(self.per_caller_and_address, caller_and_address(address), now)
        take_back_attempt(self.per_address, address, now)
