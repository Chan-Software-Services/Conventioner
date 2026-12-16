import os
from typing import FrozenSet, List, Tuple

from client_errors import ForbiddenError
from utils.email_address import normalized_email

SITE_ADMIN_EMAILS_VAR = "SITE_ADMIN_EMAILS"

NOT_THE_SITE_ADMIN = "Only Conventioner's site admin does this."


class SiteAdminConfigError(RuntimeError):
    pass


def _an_address(address: str) -> bool:
    return "@" in address and "." in address.split("@")[1]


def _entries() -> List[str]:
    return [entry for entry in map(normalized_email, os.getenv(SITE_ADMIN_EMAILS_VAR, "").split(","))
            if entry]


def _parsed() -> Tuple[FrozenSet[str], List[int]]:
    entries = _entries()
    return (
        frozenset(entry for entry in entries if _an_address(entry)),
        [position for position, entry in enumerate(entries, start=1) if not _an_address(entry)],
    )


def site_admin_emails() -> FrozenSet[str]:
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
    address = normalized_email(email)
    return bool(address) and address in _parsed()[0]


def site_admin_refusal(email: object) -> None:
    if not is_site_admin(email):
        raise ForbiddenError(NOT_THE_SITE_ADMIN)
