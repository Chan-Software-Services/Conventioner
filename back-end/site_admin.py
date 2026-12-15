"""Conventioner's site admin: the people who approve organizations (T832, ADR 0052).

The site admin is not a role. It is a short list of addresses the deployment names in
``SITE_ADMIN_EMAILS`` (commas between addresses), outside the organization and market permission
tables (ADR 0019): it holds no place in any organization and a market's table never mentions it.
What it may do is the ``/site-admin/`` routes' alone: see every organization, approve one, revoke
its approval (``organization_approval``).

Unset or empty is nobody, never everybody: a deployment that names no site admin approves
nothing, and an organization created there stays unapproved. An address is compared as
``normalized_email`` spells it, so capitals and spaces around an entry change nothing. The one
entry that is not an address is refused at boot (``check_public_endpoint_defenses``), naming its
position and never its text, since an address is not a thing a log should hold. Read again at each
call, so a test sets the variable and the answer follows; the deployment's value does not change
while it runs.
"""
import os
from typing import FrozenSet, List, Tuple

from client_errors import ForbiddenError
from utils.email_address import normalized_email

SITE_ADMIN_EMAILS_VAR = "SITE_ADMIN_EMAILS"

#: Said to anyone else who asks a ``/site-admin/`` route for anything.
NOT_THE_SITE_ADMIN = "Only Conventioner's site admin does this."


class SiteAdminConfigError(RuntimeError):
    """``SITE_ADMIN_EMAILS`` holds an entry that is not an address."""


def _an_address(address: str) -> bool:
    """Whether a normalized address reads as one, by the sign-up's check (``api/users.py``)."""
    return "@" in address and "." in address.split("@")[1]


def _entries() -> List[str]:
    """The variable's entries, normalized, in order; empty entries (a trailing comma, two commas)
    are not entries."""
    return [entry for entry in map(normalized_email, os.getenv(SITE_ADMIN_EMAILS_VAR, "").split(","))
            if entry]


def _parsed() -> Tuple[FrozenSet[str], List[int]]:
    """The addresses among the entries, and the 1-based positions of the entries that are none."""
    entries = _entries()
    return (
        frozenset(entry for entry in entries if _an_address(entry)),
        [position for position, entry in enumerate(entries, start=1) if not _an_address(entry)],
    )


def site_admin_emails() -> FrozenSet[str]:
    """The site admin's addresses, normalized. Empty when the variable is unset or empty.

    Raises:
        SiteAdminConfigError: when an entry is not an address, naming its position and never its
            text.
    """
    addresses, bad = _parsed()
    if bad:
        positions = ", ".join(str(position) for position in bad)
        raise SiteAdminConfigError(
            f"{SITE_ADMIN_EMAILS_VAR} must hold email addresses, separated by commas, but its "
            f"entry at position {positions} is not one. Fix it, or unset the variable to name "
            f"no site admin."
        )
    return addresses


def is_site_admin(email: object) -> bool:
    """Whether this address is a site admin's. An entry that is not an address names nobody here,
    so a misconfigured value fails closed; the boot is what refuses it."""
    address = normalized_email(email)
    return bool(address) and address in _parsed()[0]


def site_admin_refusal(email: object) -> None:
    """Raise the 403 for anyone who is not a site admin; the first line of every site-admin route,
    before anything is read."""
    if not is_site_admin(email):
        raise ForbiddenError(NOT_THE_SITE_ADMIN)
