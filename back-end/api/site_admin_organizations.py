"""The site admin's view of every organization, and its approval (T832, ADR 0051).

The ``/site-admin/`` routes' logic: the list the Approvals page reads, and approving and revoking
one organization. Every function asks ``site_admin_refusal`` first, before anything is read, so
anyone else is refused without learning whether an organization exists. The write itself is
``organization_approval``'s alone.
"""
from typing import Any, Dict, List, Mapping

import api.users as UsersApi
import organization_approval as OrganizationApproval
import site_admin as SiteAdmin
from client_errors import NotFoundError
from datatypes import OrganizationRole, organization_people_of
from db_config import get_database
from market_documents import market_doc_key
from tombstone import DELETING, live

db = get_database()
organizations_collection = db["organizations"]
markets_collection = db["markets"]

ORGANIZATION_NOT_FOUND = "Organization not found"


def list_organizations(requester_email: str) -> List[Dict[str, Any]]:
    """Every live organization as a row, by name casefolded: one read of organizations, one of
    their owners' accounts, one count of live markets by organization."""
    SiteAdmin.site_admin_refusal(requester_email)
    organizations = list(organizations_collection.find(live({})))
    owner_of = {org["id"]: _owner_id(org) for org in organizations}
    accounts = UsersApi.get_users_by_ids([owner for owner in owner_of.values() if owner])
    counts = _market_counts()
    rows = [_row(org, accounts.get(owner_of[org["id"]]), counts.get(org["id"], 0))
            for org in organizations]
    return sorted(rows, key=lambda row: row["name"].casefold())


def approve(requester_email: str, org_id: str) -> Dict[str, Any]:
    """Approve the organization, a repeat changing nothing, and answer its row. 404 when it is not
    live."""
    SiteAdmin.site_admin_refusal(requester_email)
    _live_or_not_found(org_id)
    OrganizationApproval.approve(
        org_id, OrganizationApproval.SITE_ADMIN, by=requester_email)
    return _row_of(org_id)


def revoke(requester_email: str, org_id: str) -> Dict[str, Any]:
    """Take the organization's approval, a repeat changing nothing, and answer its row. 404 when it
    is not live."""
    SiteAdmin.site_admin_refusal(requester_email)
    _live_or_not_found(org_id)
    OrganizationApproval.revoke(org_id)
    return _row_of(org_id)


def _live_or_not_found(org_id: str) -> None:
    if organizations_collection.find_one(live({"id": org_id}), {"id": 1}) is None:
        raise NotFoundError(ORGANIZATION_NOT_FOUND)


def _row_of(org_id: str) -> Dict[str, Any]:
    """The organization's row as the list serves it, read again after a write."""
    org = organizations_collection.find_one(live({"id": org_id}))
    if org is None:
        raise NotFoundError(ORGANIZATION_NOT_FOUND)
    owner = _owner_id(org)
    accounts = UsersApi.get_users_by_ids([owner] if owner else [])
    return _row(org, accounts.get(owner), _market_counts(org_id).get(org_id, 0))


def _owner_id(org: Mapping[str, Any]) -> str:
    return next((user_id for user_id, place in organization_people_of(org).items()
                 if place == OrganizationRole.OWNER), "")


def _market_counts(only: str = "") -> Dict[str, int]:
    """Live markets by the organization they belong to, one aggregate."""
    key = market_doc_key("organization_id")
    match: Dict[str, Any] = {key: {"$ne": None}, DELETING: {"$exists": False}}
    if only:
        match[key] = only
    return {group["_id"]: group["count"] for group in markets_collection.aggregate([
        {"$match": match}, {"$group": {"_id": f"${key}", "count": {"$sum": 1}}}])}


def _row(org: Mapping[str, Any], owner: Any, market_count: int) -> Dict[str, Any]:
    approval = org.get(OrganizationApproval.APPROVAL) or {}
    return {
        "id": org["id"], "name": org["name"], "ownerEmail": owner.email if owner else None,
        "marketCount": market_count, "approved": OrganizationApproval.is_approved(org),
        "approvedAt": approval.get("at"), "approvedVia": approval.get("via"),
        "approvedBy": approval.get("by"),
    }
