"""What an organization or an account may hold, and what an organization may ask in a day (T832).

The limits keep one account from filling the database with markets, organizations, images, applications
or runs of the paid assignment and TypeSafe calls. Every number and every sentence is here, so a route
only asks and says what it is told, and the docs name one file. The rule is
``docs/business/rules/what-an-organization-may-hold.md``, the module ``docs/implementation/modules/usage-limits.md``.

**A refusal is a sentence, never a status.** Each quota's and length's ``*_refusal`` function answers the sentence to say, or
None when the limit is met; the route turns it into the answer its screen reads (a 400 ``BadRequestError``,
the floorplan route's ``{"error"}``, a 409 for a full market). The assignment-run cap answers a 429 with
``Retry-After``, through ``sign_in_limits.too_many``; past the TypeSafe cap the proposal is made by the rules alone.

**A count is a callable.** The count behind a quota is a database read, so a refusal function is given it
as a function and calls it only when ``limits_on()``: with ``DISABLE_USAGE_LIMITS`` on, nothing is counted.
The answer and note lengths are not quotas but bounds on what one request may carry, so they hold with
the switch on.

**The races are accepted.** A quota is read, then the write follows, with nothing between them: two
requests at the limit's edge may both pass, once, by one. The limits stop a script, not a person at the
edge, and a second guard would cost a lock every create.
"""
import logging
from datetime import datetime, timedelta
from typing import Any, Callable, Optional, Tuple

import sign_in_limits
from sign_in_limits import SignInLimit
from utils import deployment

logger = logging.getLogger(__name__)

DISABLE_USAGE_LIMITS = "DISABLE_USAGE_LIMITS"

#: Live markets an organization holds, in any phase.
MARKETS_PER_ORGANIZATION = 50
#: Live organizations an account owns.
ORGANIZATIONS_OWNED_PER_ACCOUNT = 10
#: Bytes of floorplan images an organization stores over its live markets; a megabyte is a million.
FLOORPLAN_BYTES_PER_ORGANIZATION = 200_000_000
BYTES_PER_MEGABYTE = 1_000_000
#: Applications a market holds (ticket 08).
APPLICATIONS_PER_MARKET = 2_000
#: Characters of one answer to a question of an application, and of one note (ticket 08).
ANSWER_CHARACTERS = 10_000
NOTE_CHARACTERS = 10_000
#: Runs of the assignment an organization asks in a UTC day, and its TypeSafe checks of a CSV (ticket 09).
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
    "This file would bring the market to {total} applications, past the {limit} a market may hold.")
ANSWER_SENTENCE = "'{label}' can be at most {limit} characters."
NOTE_SENTENCE = "A note can be at most {limit} characters."
ASSIGNMENT_RUNS_SENTENCE = (
    "{organization} has run the assignment {limit} times today, the most a day allows. "
    "It can run again in {{wait}}.")
TYPESAFE_USED_SENTENCE = (
    "Your organization has used today's TypeSafe checks, so these columns were read by the rules "
    "alone. They come back in {wait}.")
TYPESAFE_USED_CHECK = "TypeSafe's checks for today are used"

Count = Callable[[], int]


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


def typesafe_used_sentence(retry_after: int) -> str:
    """The review step's sentence for an organization whose TypeSafe checks of the day are used, saying
    in how long they come back."""
    return TYPESAFE_USED_SENTENCE.format(wait=sign_in_limits.wait_in_words(retry_after))
