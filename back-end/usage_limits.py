import logging
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta
from typing import Any, Callable, Iterator, Optional, Tuple

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError

import sign_in_limits
from db_config import get_database
from sign_in_limits import SignInLimit
from utils import deployment

logger = logging.getLogger(__name__)

QUOTA_RESERVATIONS_COLLECTION = "quota_reservations"
db = get_database()
reservations_collection = db[QUOTA_RESERVATIONS_COLLECTION]

DISABLE_USAGE_LIMITS = "DISABLE_USAGE_LIMITS"

MARKETS_PER_ORGANIZATION = 50
ORGANIZATIONS_OWNED_PER_ACCOUNT = 10
FLOORPLAN_BYTES_PER_ORGANIZATION = 200_000_000
BYTES_PER_MEGABYTE = 1_000_000
APPLICATIONS_PER_MARKET = 2_000
ANSWER_CHARACTERS = 10_000
NOTE_CHARACTERS = 10_000
ASSIGNMENT_RUNS_PER_ORGANIZATION_DAY = 50
TYPESAFE_PROPOSALS_PER_ORGANIZATION_DAY = 20

ASSIGNMENT_RUNS = SignInLimit(
    "assignment-runs:organization-day",
    attempts=ASSIGNMENT_RUNS_PER_ORGANIZATION_DAY, window=timedelta(days=1))
TYPESAFE_PROPOSALS = SignInLimit(
    "typesafe-proposals:organization-day",
    attempts=TYPESAFE_PROPOSALS_PER_ORGANIZATION_DAY, window=timedelta(days=1))

MARKETS_SENTENCE = (
    "{organization} holds {limit} markets, the most an organization may hold. "
    "Delete a market it no longer needs to make room.")
ORGANIZATIONS_SENTENCE = (
    "You own {limit} organizations, the most one account may own. "
    "Delete one you no longer need to make room.")
FLOORPLAN_BYTES_SENTENCE = (
    "{organization}'s floorplans take {used} MB of the {limit} MB an organization may store. "
    "Remove a floorplan it no longer needs, or send a smaller file.")
APPLICATIONS_SENTENCE = "This market holds {limit} applications, the most a market may hold."
IMPORT_SENTENCE = (
    "This file would bring the market to {total} applications, past the {limit} a market may hold. "
    "Send a smaller file, or take the rest in another market.")
ANSWER_SENTENCE = "'{label}' can be at most {limit} characters."
NOTE_SENTENCE = "A note can be at most {limit} characters."
ASSIGNMENT_RUNS_SENTENCE = (
    "{organization} has run the assignment {limit} times today, the most a day allows. "
    "It can run again in {{wait}}.")
TYPESAFE_USED_CHECK = "TypeSafe's checks for today are used"

Count = Callable[[], int]

RESERVATION_SECONDS = 300


def markets_key(organization_id: str) -> str:
    return f"markets:{organization_id}"


def organizations_key(account_id: str) -> str:
    return f"organizations:{account_id}"


def floorplan_bytes_key(organization_id: str) -> str:
    return f"floorplan-bytes:{organization_id}"


def applications_key(market_id: str) -> str:
    return f"applications:{market_id}"


def limits_on() -> bool:
    return not deployment.switch_on(DISABLE_USAGE_LIMITS)


def warn_when_off() -> None:
    if limits_on():
        return
    logger.warning(
        "The usage limits are off because %s is set: no organization is stopped at its markets, "
        "its floorplan bytes, its applications or its daily runs, and no account at its "
        "organizations. "
        "That is a local-development switch. Never set %s on a deployed environment.",
        DISABLE_USAGE_LIMITS, DISABLE_USAGE_LIMITS)


def _hold_a_place(key: str, weight: int) -> Tuple[str, int]:
    now = time.time()
    token = uuid.uuid4().hex
    place = {"id": token, "weight": weight, "expires": now + RESERVATION_SECONDS}
    reservations_collection.update_one(
        {"_id": key}, {"$pull": {"places": {"expires": {"$lte": now}}}})
    for attempt in (1, 2):
        try:
            queue = reservations_collection.find_one_and_update(
                {"_id": key}, {"$push": {"places": place}}, upsert=True,
                return_document=ReturnDocument.AFTER)
            break
        except DuplicateKeyError:
            if attempt == 2:
                raise
    ahead = 0
    for held in queue["places"]:
        if held["id"] == token:
            break
        if held["expires"] > now:
            ahead += held["weight"]
    return token, ahead


def _leave(key: str, token: str) -> None:
    try:
        reservations_collection.update_one({"_id": key}, {"$pull": {"places": {"id": token}}})
        reservations_collection.delete_one({"_id": key, "places": {"$size": 0}})
    except PyMongoError as error:
        logger.warning(
            "Could not leave a place in the %s queue: %s", key.split(":")[0], type(error).__name__)


@contextmanager
def reservation(key: str, weight: int = 1) -> Iterator[int]:
    if not limits_on():
        yield 0
        return
    token, ahead = _hold_a_place(key, weight)
    try:
        yield ahead
    finally:
        _leave(key, token)


def _megabytes(size: int) -> int:
    return size // BYTES_PER_MEGABYTE


def markets_refusal(organization: str, held: Count) -> Optional[str]:
    if not limits_on() or held() < MARKETS_PER_ORGANIZATION:
        return None
    return MARKETS_SENTENCE.format(
        organization=organization, limit=f"{MARKETS_PER_ORGANIZATION:,}")


def organizations_refusal(owned: Count) -> Optional[str]:
    if not limits_on() or owned() < ORGANIZATIONS_OWNED_PER_ACCOUNT:
        return None
    return ORGANIZATIONS_SENTENCE.format(limit=f"{ORGANIZATIONS_OWNED_PER_ACCOUNT:,}")


def floorplan_bytes_refusal(organization: str, used: Count, adding: int) -> Optional[str]:
    if not limits_on():
        return None
    stored = used()
    if stored + adding <= FLOORPLAN_BYTES_PER_ORGANIZATION:
        return None
    return FLOORPLAN_BYTES_SENTENCE.format(
        organization=organization, used=f"{_megabytes(stored):,}",
        limit=f"{_megabytes(FLOORPLAN_BYTES_PER_ORGANIZATION):,}")


def applications_refusal(held: Count) -> Optional[str]:
    if not limits_on() or held() < APPLICATIONS_PER_MARKET:
        return None
    return APPLICATIONS_SENTENCE.format(limit=f"{APPLICATIONS_PER_MARKET:,}")


def import_refusal(held: Count, adding: int) -> Optional[str]:
    if not limits_on():
        return None
    total = held() + adding
    if total <= APPLICATIONS_PER_MARKET:
        return None
    return IMPORT_SENTENCE.format(
        total=f"{total:,}", limit=f"{APPLICATIONS_PER_MARKET:,}")


def answer_refusal(label: str, text: str) -> Optional[str]:
    if len(text) <= ANSWER_CHARACTERS:
        return None
    return ANSWER_SENTENCE.format(label=label, limit=f"{ANSWER_CHARACTERS:,}")


def note_refusal(text: str) -> Optional[str]:
    if len(text) <= NOTE_CHARACTERS:
        return None
    return NOTE_SENTENCE.format(limit=f"{NOTE_CHARACTERS:,}")


def daily_cap_refusal(
    limit: SignInLimit, organization_id: str, now: Optional[datetime] = None,
) -> Optional[int]:
    if not limits_on():
        return None
    return sign_in_limits.count_attempt(limit, organization_id, now)


def _escaped(text: str) -> str:
    return text.replace("{", "{{").replace("}", "}}")


def assignment_runs_refusal(
    organization_id: str, organization: str, now: Optional[datetime] = None,
) -> Optional[Tuple[Any, int]]:
    retry_after = daily_cap_refusal(ASSIGNMENT_RUNS, organization_id, now)
    sentence = ASSIGNMENT_RUNS_SENTENCE.format(
        organization=_escaped(organization), limit=ASSIGNMENT_RUNS_PER_ORGANIZATION_DAY)
    return sign_in_limits.too_many(retry_after, sentence, key="error")
