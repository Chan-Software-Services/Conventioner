"""What an organization or an account may hold, and what an organization may ask in a day (T832).

The limits keep one account from filling the database with markets, organizations, images, applications
or runs of the costly assignment and TypeSafe calls. Every number and every sentence of the quotas,
the lengths and the daily caps is here, so a route only asks and says what it is told; the sign-up
day count is in ``sign_in_limits``. The rule is
``docs/business/rules/what-an-organization-may-hold.md``, the module ``docs/implementation/modules/usage-limits.md``.

**A refusal is a sentence, and the route picks the status.** Each quota's and length's ``*_refusal`` function
answers the sentence to say, or None when the limit is met; the route turns it into the answer its screen
reads (a 400 ``BadRequestError``, the floorplan route's ``{"error"}``, a 409 for a full market). The one
exception is ``assignment_runs_refusal``, which answers a finished 429 response with ``Retry-After``, through
``sign_in_limits.too_many``; past the TypeSafe cap the proposal is made by the rules alone.

**A count is a callable.** The count behind a quota is a database read, so a refusal function is given it
as a function and calls it only when ``limits_on()``: with ``DISABLE_USAGE_LIMITS`` on, nothing is counted.
The answer and note lengths are not quotas but bounds on what one request may carry, so they hold with
the switch on.

**A quota holds exactly under a burst, by a reservation** (``reservation``). Checking a count and then
writing leaves a gap that a burst of N requests at a quota's edge all pass, so a quota is never checked
bare: the request first takes a place in a queue kept for the thing the quota bounds (an organization's
markets, an account's organizations, an organization's floorplan bytes, a market's applications), with
one atomic ``$push`` that answers the places ahead of it. It counts what is stored, adds the weight of
the places ahead, and is let through only when its own weight fits in the rest of the limit; it leaves
its place after its write. A place ahead is either written already (counted in the stored count as well,
so counted twice) or not yet written (counted once), never missed: a request is refused for a place
ahead only when it is still holding it, and a request that was let through is in the count or in the
queue for any request that comes after it. So a burst never leaves a quota past its limit, and a burst
at the very edge may refuse one more request than it had to, which asks again and is let through. A
place left by a process that died is dropped by the next request after ``RESERVATION_SECONDS``, the
longest the host runs one.

The daily caps need none of it: each counts with one atomic increment (``sign_in_limits.count_attempt``).
"""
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

#: Live markets an organization holds, in any phase.
MARKETS_PER_ORGANIZATION = 50
#: Live organizations an account owns.
ORGANIZATIONS_OWNED_PER_ACCOUNT = 10
#: Bytes of floorplan images an organization stores over its live markets; a megabyte is a million.
FLOORPLAN_BYTES_PER_ORGANIZATION = 200_000_000
BYTES_PER_MEGABYTE = 1_000_000
#: Applications a market holds.
APPLICATIONS_PER_MARKET = 2_000
#: Characters of one answer to a question of an application, and of one note.
ANSWER_CHARACTERS = 10_000
NOTE_CHARACTERS = 10_000
#: Runs of the assignment an organization asks in a UTC day, and its TypeSafe checks of a CSV.
ASSIGNMENT_RUNS_PER_ORGANIZATION_DAY = 50
TYPESAFE_PROPOSALS_PER_ORGANIZATION_DAY = 20

#: The daily caps: one count per organization per UTC day; past it the assignment run is refused 429 with
#: the seconds to the day's end, and a proposal goes without TypeSafe.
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

#: How long a place in a quota's queue stands before the next request drops it as left by a process that
#: died: the host's longest run, so a place older than this is never one still being held.
RESERVATION_SECONDS = 300


def markets_key(organization_id: str) -> str:
    """The queue of the markets an organization holds."""
    return f"markets:{organization_id}"


def organizations_key(account_id: str) -> str:
    """The queue of the organizations an account owns."""
    return f"organizations:{account_id}"


def floorplan_bytes_key(organization_id: str) -> str:
    """The queue of the floorplan bytes an organization stores."""
    return f"floorplan-bytes:{organization_id}"


def applications_key(market_id: str) -> str:
    """The queue of the applications a market holds."""
    return f"applications:{market_id}"


def limits_on() -> bool:
    """Whether the quotas and the daily caps hold: they do unless ``DISABLE_USAGE_LIMITS`` is on.

    A local switch (``deployment.LOCAL_SWITCHES``): a deployed host refuses it, and the local stack
    sets it so the E2E suite's many markets, uploads and runs are not counted.
    """
    return not deployment.switch_on(DISABLE_USAGE_LIMITS)


def warn_when_off() -> None:
    """Say at boot that the usage limits are off, naming the variable that turned them off."""
    if limits_on():
        return
    logger.warning(
        "The usage limits are off because %s is set: no organization is stopped at its markets, its "
        "floorplan bytes, its applications or its daily runs, and no account at its organizations. "
        "That is a local-development switch. Never set %s on a deployed environment.",
        DISABLE_USAGE_LIMITS, DISABLE_USAGE_LIMITS)


def _hold_a_place(key: str, weight: int) -> Tuple[str, int]:
    """Take the next place in ``key``'s queue: ``(its token, the weight of the places ahead of it)``.

    One atomic ``$push`` on the queue's document, which answers the document as it is after, so the
    places ahead are exactly those before this one in the array. The places that have outlived
    ``RESERVATION_SECONDS`` are dropped first.
    """
    now = time.time()
    token = uuid.uuid4().hex
    place = {"id": token, "weight": weight, "expires": now + RESERVATION_SECONDS}
    reservations_collection.update_one({"_id": key}, {"$pull": {"places": {"expires": {"$lte": now}}}})
    for attempt in (1, 2):
        try:
            queue = reservations_collection.find_one_and_update(
                {"_id": key}, {"$push": {"places": place}}, upsert=True,
                return_document=ReturnDocument.AFTER)
            break
        except DuplicateKeyError:
            # Two first requests upserted the queue at once; the server refused the second, which
            # finds the queue there now.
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
    """Leave the place ``token`` holds in ``key``'s queue, and delete the queue's document once it is
    empty, so the collection holds nothing at rest. A failure is logged, not raised: the place is
    dropped after ``RESERVATION_SECONDS``, and the write it guarded has been made or refused."""
    try:
        reservations_collection.update_one({"_id": key}, {"$pull": {"places": {"id": token}}})
        reservations_collection.delete_one({"_id": key, "places": {"$size": 0}})
    except PyMongoError as error:
        logger.warning("Could not leave a place in the %s queue: %s", key.split(":")[0], type(error).__name__)


@contextmanager
def reservation(key: str, weight: int = 1) -> Iterator[int]:
    """Hold a place of ``weight`` in the queue ``key`` names for the body of the ``with``, which
    checks its quota and then writes; the place is left when the body ends, however it ends.

    Yields the weight of the places ahead, which the body adds to the count it gives the quota's
    ``*_refusal`` function: ``lambda: count() + ahead``. Yields 0 and touches no database with the
    usage limits off.
    """
    if not limits_on():
        yield 0
        return
    token, ahead = _hold_a_place(key, weight)
    try:
        yield ahead
    finally:
        _leave(key, token)


def _megabytes(size: int) -> int:
    """``size`` in whole megabytes, rounded down."""
    return size // BYTES_PER_MEGABYTE


def markets_refusal(organization: str, held: Count) -> Optional[str]:
    """The sentence refusing a market to ``organization`` when it holds its limit of them, else None.

    ``held`` is the live markets it holds, in any phase.
    """
    if not limits_on() or held() < MARKETS_PER_ORGANIZATION:
        return None
    return MARKETS_SENTENCE.format(
        organization=organization, limit=f"{MARKETS_PER_ORGANIZATION:,}")


def organizations_refusal(owned: Count) -> Optional[str]:
    """The sentence refusing a new organization to an account that owns its limit of them, else None."""
    if not limits_on() or owned() < ORGANIZATIONS_OWNED_PER_ACCOUNT:
        return None
    return ORGANIZATIONS_SENTENCE.format(limit=f"{ORGANIZATIONS_OWNED_PER_ACCOUNT:,}")


def floorplan_bytes_refusal(organization: str, used: Count, adding: int) -> Optional[str]:
    """The sentence refusing ``adding`` bytes of floorplan to ``organization`` when they would take it
    past its limit (to exactly the limit is let through), else None."""
    if not limits_on():
        return None
    stored = used()
    if stored + adding <= FLOORPLAN_BYTES_PER_ORGANIZATION:
        return None
    return FLOORPLAN_BYTES_SENTENCE.format(
        organization=organization, used=f"{_megabytes(stored):,}",
        limit=f"{_megabytes(FLOORPLAN_BYTES_PER_ORGANIZATION):,}")


def applications_refusal(held: Count) -> Optional[str]:
    """The sentence refusing one more application to a market that holds its limit of them, else None."""
    if not limits_on() or held() < APPLICATIONS_PER_MARKET:
        return None
    return APPLICATIONS_SENTENCE.format(limit=f"{APPLICATIONS_PER_MARKET:,}")


def import_refusal(held: Count, adding: int) -> Optional[str]:
    """The sentence refusing an import of ``adding`` applications that would take the market past its
    limit (to exactly the limit is let through), else None."""
    if not limits_on():
        return None
    total = held() + adding
    if total <= APPLICATIONS_PER_MARKET:
        return None
    return IMPORT_SENTENCE.format(
        total=f"{total:,}", limit=f"{APPLICATIONS_PER_MARKET:,}")


def answer_refusal(label: str, text: str) -> Optional[str]:
    """The sentence refusing an answer to the question ``label`` longer than its limit, else None.

    Not a quota: it holds with ``DISABLE_USAGE_LIMITS`` on, like every bound on what one request carries.
    """
    if len(text) <= ANSWER_CHARACTERS:
        return None
    return ANSWER_SENTENCE.format(label=label, limit=f"{ANSWER_CHARACTERS:,}")


def note_refusal(text: str) -> Optional[str]:
    """The sentence refusing a note longer than its limit, else None; held with the switch on too."""
    if len(text) <= NOTE_CHARACTERS:
        return None
    return NOTE_SENTENCE.format(limit=f"{NOTE_CHARACTERS:,}")


def daily_cap_refusal(
    limit: SignInLimit, organization_id: str, now: Optional[datetime] = None,
) -> Optional[int]:
    """The seconds to the end of the UTC day when ``organization_id`` is past ``limit`` today, else None.

    Counts the request either way, so a run that is refused is still a run asked: nothing is taken
    back. Counts nothing, and refuses nothing, with the usage limits off.
    """
    if not limits_on():
        return None
    return sign_in_limits.count_attempt(limit, organization_id, now)


def _escaped(text: str) -> str:
    """``text`` safe to stand in a sentence that is later ``.format``-ed for its ``{wait}``."""
    return text.replace("{", "{{").replace("}", "}}")


def assignment_runs_refusal(
    organization_id: str, organization: str, now: Optional[datetime] = None,
) -> Optional[Tuple[Any, int]]:
    """The 429 ``{"error": ...}`` for an organization that has run the assignment its day's limit, else
    None; counts this run either way."""
    retry_after = daily_cap_refusal(ASSIGNMENT_RUNS, organization_id, now)
    sentence = ASSIGNMENT_RUNS_SENTENCE.format(
        organization=_escaped(organization), limit=ASSIGNMENT_RUNS_PER_ORGANIZATION_DAY)
    return sign_in_limits.too_many(retry_after, sentence, key="error")
