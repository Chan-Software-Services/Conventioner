"""An account's sign-in secrets (ADR 0028): the only code that reads or writes them.

An organizer's account holds up to three secrets a mail carries: a sign-in code, a reset link and a
verification link. Each is one record under the account's ``secrets`` field, by kind
(``secrets.code``, ...), shaped ``{hash, expires_at, next_allowed_at, tries, state}``:

- ``hash`` is what the server keeps of the secret, never the secret itself, so a copy of the
  database holds nothing that signs an account in. A code is kept salted (``hash_code``), as the
  vendor's code is, and checked against a try in constant time (``code_matches``). A link is kept
  as its SHA-256, unsalted (``hash_link``), so the account a link names is found by its hash; a
  link is 192 random bits, so its hash reveals nothing of it.
- ``expires_at`` and ``next_allowed_at`` are UTC datetimes; ``next_allowed_at`` is null when
  there is no wait before the next secret of the kind may be mailed.
- ``tries`` counts the tries that reached a code.
- ``state`` is one of ``sending`` (issued, its mail not yet answered), ``live`` (mailed),
  ``used`` and ``discarded``; an absent record is the state "none".

Every change is one write conditional on the state it moves from, so two requests at once meet in
the filter and one of them wins; nothing else writes the field (a source scan in the tests holds
that). The functions take the users collection as their first argument, which ``api/users.py``
passes, and read the time from ``now()``, which tests move.

The kinds, and how each lives (``KINDS``):

- ``code``: mailed as 6 digits (``generate_otp``), lives 5 minutes, ``next_allowed_at`` once
  mailed is ``expires_at`` + 1 hour, and 5 tries.
- ``reset``: mailed as ``token_urlsafe(24)`` (``generate_reset_token``), lives 1 hour,
  ``next_allowed_at`` once mailed is ``expires_at`` + 1 hour, and tries are not counted.
- ``verify``: mailed as ``token_urlsafe(24)`` (``generate_verification_token``), lives 1 hour,
  ``next_allowed_at`` once mailed is the moment it was mailed (no wait), and tries are not counted.

A password reset by the mailed link (``use_reset_link``) is one write that sets the password, uses
the link, ends the code and the verification link, marks the address verified and replaces the
login id, so a code from before the reset no longer signs in and every sign-in issued before ends.

A verification link is mailed with the account it verifies: sign-up inserts the account holding it
already ``sending`` (``issue_with_a_new_account``). An operator verifies an account by hand through
``verify_by_hand``, which ends its link as following it would.

The fields an account held its secrets in before this module (``otp``, ``otp_expires``,
``otp_attempts``; ``password_reset_token``, ``password_reset_token_expires``;
``verification_token``, ``verification_token_expires``) are read by nothing: the script
``migrations/migrate_retire_old_sign_in_fields.py`` unsets them from every account.
"""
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

#: How long a code lasts once issued.
CODE_LIFE = timedelta(minutes=5)
#: How long after a mailed code expires the account may ask for the next.
CODE_WAIT = timedelta(hours=1)
#: How many tries reach one code before it is discarded.
CODE_TRIES = 5
#: How long a reset link lasts once issued.
RESET_LIFE = timedelta(hours=1)
#: How long after a mailed reset link expires the account may ask for the next.
RESET_WAIT = timedelta(hours=1)
#: How long a verification link lasts once issued; the next may be asked for at once.
VERIFY_LIFE = timedelta(hours=1)


def now() -> datetime:
    """The current time, in UTC; a function so a test can move the clock."""
    return datetime.now(timezone.utc)


def _salted_digest(salt: str, secret: str) -> str:
    return hashlib.sha256(f"{salt}:{secret}".encode("utf-8")).hexdigest()


def hash_code(code: str) -> str:
    """What is stored of a code: ``"<salt>:<sha256(salt:code)>"``, a new salt each time."""
    salt = secrets.token_hex(16)
    return f"{salt}:{_salted_digest(salt, code)}"


def code_matches(stored: Any, candidate: str) -> bool:
    """Whether ``candidate`` is the code ``stored`` was made from, compared in constant time."""
    if not isinstance(stored, str) or ":" not in stored:
        return False
    salt, expected = stored.split(":", 1)
    return secrets.compare_digest(expected, _salted_digest(salt, candidate))


def hash_link(link: str) -> str:
    """What is stored of a link: its hex SHA-256, by which the account it names is found."""
    return hashlib.sha256(link.encode("utf-8")).hexdigest()


def _utc(moment: Any) -> Optional[datetime]:
    """A stored datetime as UTC (the server hands one back naive), or None for anything else."""
    if not isinstance(moment, datetime):
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def _seconds_until(moment: Any, at: datetime) -> Optional[int]:
    """The whole seconds from ``at`` until ``moment``, or None when it has come or is not stored."""
    until = _utc(moment)
    if until is None:
        return None
    left = (until - at).total_seconds()
    return math.ceil(left) if left > 0 else None


@dataclass(frozen=True)
class Kind:
    """One kind of secret, a row of the module's table."""

    name: str
    #: Makes a new secret to mail.
    make: Callable[[], str]
    #: What is stored of a secret.
    hashed: Callable[[str], str]
    #: How long a secret lasts from being issued.
    life: timedelta
    #: How long after a mailed secret expires the next may be issued; None for no wait, when
    #: ``next_allowed_at`` is the moment the secret was mailed.
    wait: Optional[timedelta]
    #: What else the account must hold for a secret to be issued.
    issued_to: Dict[str, Any]

    def path(self, field: Optional[str] = None) -> str:
        """Where this kind is stored, or one field of it."""
        base = f"{SECRETS_FIELD}.{self.name}"
        return f"{base}.{field}" if field else base

    def record(self, account: Optional[dict]) -> Optional[dict]:
        """This kind's record on an account as read, or None."""
        held = (account or {}).get(SECRETS_FIELD) or {}
        record = held.get(self.name)
        return record if isinstance(record, dict) else None


CODE = Kind(
    name="code",
    # Looked up at each call, so a test can stand in for the generator.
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
    # The owner of an address never verified may reset too: the link proves the mailbox.
    issued_to={},
)


VERIFY = Kind(
    name="verify",
    make=lambda: generate_verification_token(),
    hashed=hash_link,
    life=VERIFY_LIFE,
    wait=None,
    # A verified address is never mailed a link to verify it.
    issued_to={"email_verified": {"$ne": True}},
)

KINDS = (CODE, RESET, VERIFY)

#: The kinds an account is found by from a link opened.
LINK_KINDS = (RESET, VERIFY)

#: The fields an account is found by from a link opened, each indexed (``lookup_indexes``): the
#: link's hash.
LOOKUP_FIELDS = tuple(kind.path("hash") for kind in LINK_KINDS)


@dataclass(frozen=True)
class Issued:
    """A secret issued and not yet mailed: mail ``secret``, then say how the provider answered."""

    account_id: str
    secret: str
    hash: str
    expires_at: datetime


@dataclass(frozen=True)
class Wait:
    """A secret refused: the whole seconds until one may be issued, at least one."""

    seconds: int


def _new(kind: Kind, account_id: str, at: datetime) -> Issued:
    """A new secret of ``kind`` for the account, issued at ``at``."""
    secret = kind.make()
    return Issued(account_id=account_id, secret=secret, hash=kind.hashed(secret),
                  expires_at=at + kind.life)


def _sending(issued: Issued) -> dict:
    """The record of a secret issued and not yet mailed."""
    return {"hash": issued.hash, "expires_at": issued.expires_at, "next_allowed_at": None,
            "tries": 0, "state": SENDING}


def issue_with_a_new_account(kind: Kind, account_id: str) -> Tuple[Issued, Dict[str, Any]]:
    """A secret of ``kind`` for an account not yet stored, and the fields to store the account
    with, holding it ``sending``: mail it once the account is inserted, then say how the provider
    answered (``accepted``), or delete the account when it refused."""
    issued = _new(kind, account_id, now())
    return issued, {SECRETS_FIELD: {kind.name: _sending(issued)}}


def issue(users, kind: Kind, account: dict) -> Union[Issued, Wait, None]:
    """Issue a new secret of ``kind`` to ``account`` (as the caller read it), in one write.

    It is issued while no wait is ahead and no other secret of the kind is being mailed; the record
    becomes ``sending`` with no wait.
    Refused, the answer is the wait, read once more from the account: what is left of
    ``next_allowed_at``, or for a secret being mailed, of its expiry and the kind's wait (of its
    expiry alone, for a kind with no wait). None when
    the account is gone, or no longer holds what the kind is issued to.
    """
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
    """The account while it holds this issued secret, unexpired and not yet mailed: a reset or a
    newer issue meanwhile is left alone."""
    return {
        "id": issued.account_id,
        kind.path("hash"): issued.hash,
        kind.path("state"): SENDING,
        kind.path("expires_at"): {"$gt": at},
    }


def accepted(users, kind: Kind, issued: Issued) -> None:
    """The provider took the mail: the secret is live, and the kind's wait is set, running from
    the secret's expiry, or for a kind with no wait, from now, the moment it was mailed."""
    at = now()
    users.update_one(
        _still_sending(kind, issued, at),
        {"$set": {kind.path("state"): LIVE,
                  kind.path("next_allowed_at"): (at if kind.wait is None
                                                 else issued.expires_at + kind.wait)}},
    )


def refused(users, kind: Kind, issued: Issued) -> None:
    """The provider refused the mail: the kind is unset, so no wait and no live secret is left,
    and the account may ask again at once."""
    users.update_one(_still_sending(kind, issued, now()), {"$unset": {kind.path(): ""}})


class Tried(Enum):
    """What one try of a code came to."""

    #: No live code with a try left, or not the code: answered alike.
    WRONG = "wrong"
    #: The code, past its life.
    EXPIRED = "expired"
    #: The code, live: ``use_code`` it to sign in.
    RIGHT = "right"


@dataclass(frozen=True)
class CodeTry:
    outcome: Tried
    #: For a right code, the account as the try left it.
    account: Optional[dict] = None
    #: For an expired code, the whole seconds until a new one may be asked for; None when now.
    wait: Optional[int] = None


def try_code(users, email: str, candidate: str) -> CodeTry:
    """Count one try of ``candidate`` on the account's live code, and say what it came to.

    The try is counted in the one write that finds the code, so no more than ``CODE_TRIES`` tries
    ever reach it, even when they arrive at once. The fifth wrong try discards it, keeping its
    wait; a right try past the code's life is answered expired and changes nothing more.
    """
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
    """Use the code a right try found, clearing its wait: True for the one try that used it, so of
    two right tries at once one signs in."""
    record = CODE.record(account) or {}
    used = users.update_one(
        {"email": account["email"], CODE.path("hash"): record.get("hash"),
         CODE.path("state"): LIVE},
        {"$set": {CODE.path("state"): USED, CODE.path("next_allowed_at"): None}},
    )
    return used.modified_count == 1


class Link(Enum):
    """What a link opened came to."""

    #: No live link of the kind has this hash: never mailed, used, or replaced.
    INVALID = "invalid"
    #: The link, past its life.
    EXPIRED = "expired"
    #: The link, live: use it.
    LIVE = "live"


def find_link(users, kind: Kind, link: str) -> Link:
    """Say what ``link`` is, read without a write, only to tell an expired link from one that is
    not there; using it is a write of its own, which a link used meanwhile does not match.
    """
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
    """Reset the password by the mailed ``link``, in one write found by the filter that names the
    live link: the account's id for the one use that reset, else None, so of two uses at once one
    resets.

    The write sets ``password`` (already hashed) and the new ``login_id``, which ends every sign-in
    issued before; marks the address verified, since following the link proves the mailbox; uses
    the link, clearing its wait; and ends the account's code and verification link.
    """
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
    """Verify the address by the mailed ``link``, in one write found by the filter that names the
    live link, which uses it: None when it matched nothing (used meanwhile, or expired), else
    whether the address was verified already.
    """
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
    """Mark the account verified as following its link would, for an operator: the address is
    verified and its verification link ended. False when there is no account for ``email``."""
    verified = users.update_one(
        {"email": email},
        {"$set": {"email_verified": True},
         "$unset": {VERIFY.path(): ""}},
    )
    return verified.matched_count == 1
