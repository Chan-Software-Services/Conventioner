"""An organization's approval to create markets, and its writer for every change after creation (T832, ADR 0052).

Only an approved organization creates markets (``api.markets.create_owned_market``). An
organization is approved when it carries ``approval``, ``{at, by, via, link_id?}``: ``at`` the
instant, ``by`` the approving person's address or None, ``via`` the way it was approved (``VIAS``),
``link_id`` the approval link redeemed, for ``via`` ``link``. No other module writes the field,
except ``create_organization``'s insert for a site admin, which gives the new organization its
approval and then records it here (``record_created_approved``).

``approve`` and ``revoke`` are each one conditional write, so a repeat, or two requests landing
together, change nothing the second time: ``approve`` matches an organization that is live and has
no approval, ``revoke`` one that has. A write that changed something records the organization's
history (``approve-organization``) and answers True; one that changed nothing writes and records
nothing, and answers False, as done. A write is never a refusal: whether an organization exists
is the caller's to say, by its own read.

Revoking stops the organization creating more markets and nothing else: a market it already holds
keeps its upload and its run, since the gate is on creation alone. It also ends the claim of the
approval link that approved the organization, so that link cannot approve it again.
"""
from datetime import datetime, timezone
from typing import Any, Dict, Mapping, Optional

import history as History
from db_config import get_database
from tombstone import live

db = get_database()
organizations_collection = db["organizations"]

#: The stored key, and the ways an approval is given.
APPROVAL = "approval"
SITE_ADMIN = "site_admin"
LINK = "link"
CREATED_BY_SITE_ADMIN = "created_by_site_admin"
EXISTING = "existing"
OPERATOR = "operator"
VIAS = frozenset({SITE_ADMIN, LINK, CREATED_BY_SITE_ADMIN, EXISTING, OPERATOR})


def approval_of(by: Optional[str], via: str, link_id: Optional[str] = None) -> Dict[str, Any]:
    """The approval document, as an organization is created holding it or ``approve`` writes it."""
    if via not in VIAS:
        raise ValueError(f"An approval is given one of {sorted(VIAS)}, not {via!r}")
    approval: Dict[str, Any] = {
        "at": datetime.now(timezone.utc).isoformat(), "by": by, "via": via}
    if link_id is not None:
        approval["link_id"] = link_id
    return approval


def is_approved(organization: Optional[Mapping[str, Any]]) -> bool:
    """Whether this stored organization may create markets. None, an absent field or an empty one
    is not."""
    return bool(organization and organization.get(APPROVAL))


def approve(org_id: str, via: str, by: Optional[str] = None,
            link_id: Optional[str] = None) -> bool:
    """Approve a live, unapproved organization. True when this call approved it, False when it was
    approved already or is not live (nothing written, nothing recorded).

    ``by`` is the approving person's address, kept in the organization's document only; the
    history names an actor for ``via`` ``link`` alone, the redeemer.
    """
    result = organizations_collection.update_one(
        live({"id": org_id, APPROVAL: {"$exists": False}}),
        {"$set": {APPROVAL: approval_of(by, via, link_id)}},
    )
    changed = result.modified_count == 1
    if changed:
        _record(org_id, by, via, History.APPROVED)
    return changed


def revoke(org_id: str) -> bool:
    """Take an organization's approval. True when this call took it, False when it had none or is
    not live. Only the site admin revokes, so its history entry says ``site_admin``.

    An approval a link made ends that link's claim first (``approval_links.finish_claim``), so a
    cut between the two writes leaves the organization approved with a finished claim, never
    unapproved with a claim that reads unfinished and could approve it again. An approval with no
    ``link_id`` has no claim to end.
    """
    from approval_links import finish_claim  # approval_links imports this module

    approving = organizations_collection.find_one(
        live({"id": org_id, APPROVAL: {"$exists": True}}), {"_id": 0, "approval.link_id": 1})
    link_id = ((approving or {}).get(APPROVAL) or {}).get("link_id")
    if link_id is not None:
        finish_claim(link_id)
    result = organizations_collection.update_one(
        live({"id": org_id, APPROVAL: {"$exists": True}}), {"$unset": {APPROVAL: ""}})
    changed = result.modified_count == 1
    if changed:
        _record(org_id, None, SITE_ADMIN, History.REVOKED)
    return changed


def record_created_approved(org_id: str) -> None:
    """Record, in the organization's history, that a site admin's new organization was approved as
    it was made. The entry is written once under an id of the organization's, so a claim retried
    after a cut finds it there and adds none, or adds the one the cut lost."""
    _record(org_id, None, CREATED_BY_SITE_ADMIN, History.APPROVED,
            entry_id=f"{CREATED_BY_SITE_ADMIN}:{org_id}")


def _record(org_id: str, by: Optional[str], via: str, kind: str,
            entry_id: Optional[str] = None) -> None:
    History.record_for_organization(
        org_id, by if via == LINK else None, History.APPROVE_ORGANIZATION, kind=kind,
        detail={"via": via}, entry_id=entry_id,
    )
