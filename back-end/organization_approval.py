from datetime import datetime, timezone
from typing import Any, Dict, Mapping, Optional

import history as History
from db_config import get_database
from tombstone import live

db = get_database()
organizations_collection = db["organizations"]

APPROVAL = "approval"
SITE_ADMIN = "site_admin"
LINK = "link"
CREATED_BY_SITE_ADMIN = "created_by_site_admin"
EXISTING = "existing"
OPERATOR = "operator"
VIAS = frozenset({SITE_ADMIN, LINK, CREATED_BY_SITE_ADMIN, EXISTING, OPERATOR})


def approval_of(by: Optional[str], via: str, link_id: Optional[str] = None) -> Dict[str, Any]:
    if via not in VIAS:
        raise ValueError(f"An approval is given one of {sorted(VIAS)}, not {via!r}")
    approval: Dict[str, Any] = {
        "at": datetime.now(timezone.utc).isoformat(), "by": by, "via": via}
    if link_id is not None:
        approval["link_id"] = link_id
    return approval


def is_approved(organization: Optional[Mapping[str, Any]]) -> bool:
    return bool(organization and organization.get(APPROVAL))


def approve(org_id: str, via: str, by: Optional[str] = None,
            link_id: Optional[str] = None) -> bool:
    result = organizations_collection.update_one(
        live({"id": org_id, APPROVAL: {"$exists": False}}),
        {"$set": {APPROVAL: approval_of(by, via, link_id)}},
    )
    changed = result.modified_count == 1
    if changed:
        _record(org_id, by, via, History.APPROVED)
    return changed


def revoke(org_id: str) -> bool:
    from approval_links import finish_claim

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
    _record(org_id, None, CREATED_BY_SITE_ADMIN, History.APPROVED,
            entry_id=f"{CREATED_BY_SITE_ADMIN}:{org_id}")


def _record(org_id: str, by: Optional[str], via: str, kind: str,
            entry_id: Optional[str] = None) -> None:
    History.record_for_organization(
        org_id, by if via == LINK else None, History.APPROVE_ORGANIZATION, kind=kind,
        detail={"via": via}, entry_id=entry_id,
    )
