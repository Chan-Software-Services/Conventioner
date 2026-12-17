import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from pymongo import ReturnDocument
from pymongo.errors import PyMongoError

import account_secrets
import api.organizations as OrgsApi
import api.users as UsersApi
import organization_approval as OrganizationApproval
import site_admin as SiteAdmin
import usage_limits as UsageLimits
import utils.email as Email
from client_errors import BadRequestError, ConflictError, ForbiddenError, NotFoundError
from datatypes import OrganizationRole, organization_people_of
from db_config import get_database
from unique_indexes import ensure_unique_index

APPROVAL_LINKS_COLLECTION = "approval_links"

LINK_LIFETIME = timedelta(days=14)

TOKEN_HASH_INDEX = "approval_link_token_hash"
EXPIRY_INDEX = "approval_link_ttl"

REDEEM_PATH = "/organizations/approval"

LINK_ENDED = "This approval link has been used, has run out, or was withdrawn. Ask for a new one."

ALREADY_ENDED = "That link has already been used or has ended."

ONLY_OWNER_OR_ADMIN = "Only an organization's owner or an admin approves it."

ORGANIZATION_NOT_FOUND = "Organization not found"

APPROVERS = (OrganizationRole.OWNER.value, OrganizationRole.ADMIN.value)

db = get_database()
approval_links_collection = db[APPROVAL_LINKS_COLLECTION]


class ApprovalLinkIndexError(RuntimeError):
    pass


class ApprovalLinkEnded(NotFoundError):

    def __init__(self):
        super().__init__(LINK_ENDED)

    def body(self) -> Dict[str, Any]:
        return {"error": LINK_ENDED, "code": "approval_link_ended"}


def now() -> datetime:
    return datetime.now(timezone.utc)


def ensure_approval_link_indexes() -> None:
    ensure_unique_index(
        approval_links_collection, ("token_hash",), TOKEN_HASH_INDEX,
        shown=(), one="one approval link",
    )
    try:
        approval_links_collection.create_index(
            [("expires_at", 1)], expireAfterSeconds=0, name=EXPIRY_INDEX)
    except PyMongoError as exc:
        raise ApprovalLinkIndexError(
            f"Could not build the indexes on {APPROVAL_LINKS_COLLECTION} "
            f"({type(exc).__name__}, code {getattr(exc, 'code', None)}): without them an ended "
            f"link is never removed."
        ) from None


def _waiting(query: Dict[str, Any]) -> Dict[str, Any]:
    return {**query, "expires_at": {"$gt": now()}}


def _utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _instant(value: datetime) -> str:
    return _utc(value).isoformat()


def make(requester_email: str) -> Dict[str, Any]:
    SiteAdmin.site_admin_refusal(requester_email)
    token = secrets.token_urlsafe(32)
    made_at = now()
    link = {
        "id": str(uuid.uuid4()),
        "token_hash": account_secrets.hash_link(token),
        "made_by": requester_email,
        "made_at": made_at,
        "expires_at": made_at + LINK_LIFETIME,
    }
    approval_links_collection.insert_one(dict(link))
    return {
        "id": link["id"],
        "url": f"{Email.frontend_url()}{REDEEM_PATH}#{token}",
        "endsAt": _instant(link["expires_at"]),
    }


def list_waiting(requester_email: str) -> List[Dict[str, Any]]:
    SiteAdmin.site_admin_refusal(requester_email)
    links = approval_links_collection.find(
        _waiting({"redeemed": {"$exists": False}}), {"_id": 0}
    ).sort([("made_at", -1), ("id", -1)])
    return [
        {"id": link["id"], "madeAt": _instant(link["made_at"]),
         "endsAt": _instant(link["expires_at"])}
        for link in links
    ]


def withdraw(requester_email: str, link_id: Any) -> None:
    SiteAdmin.site_admin_refusal(requester_email)
    result = approval_links_collection.delete_one(_waiting(
        {"id": link_id if isinstance(link_id, str) else None,
         "redeemed": {"$exists": False}}))
    if result.deleted_count != 1:
        raise NotFoundError(ALREADY_ENDED)


def read(token: Any, caller_email: str) -> Dict[str, Any]:
    caller = _caller(caller_email)
    link = _link_of(token)
    if link is None:
        raise ApprovalLinkEnded()
    if "redeemed" in link:
        return _resumed(link, caller)
    approvable = [
        org for org in OrgsApi.organization_documents_of(caller.id)
        if _place_in(org, caller.id) in APPROVERS and not OrganizationApproval.is_approved(org)
    ]
    approvable.sort(key=lambda org: ((org.get("name") or "").casefold(), org["id"]))
    return {"organizations": [{"id": org["id"], "name": org.get("name") or ""}
                              for org in approvable]}


def _resumed(link: Dict[str, Any], caller) -> Dict[str, Any]:
    claim = link["redeemed"]
    if claim.get("by_user_id") != caller.id or "approved_at" in claim:
        raise ApprovalLinkEnded()
    org = OrgsApi.get_organization(claim["organization_id"])
    if org is None:
        if not claim.get("new_organization"):
            raise ApprovalLinkEnded()
        return {"organizations": [], "resuming": True}
    if _place_in(org, caller.id) not in APPROVERS or (
            OrganizationApproval.is_approved(org) and not _approved_by(org, link)):
        raise ApprovalLinkEnded()
    return {"organizations": [{"id": org["id"], "name": org.get("name") or ""}],
            "resuming": True}


def redeem(token: Any, caller_email: str, organization_id: Any = None,
           organization_name: Any = None) -> Dict[str, Any]:
    caller = _caller(caller_email)
    link = _link_of(token)
    if link is None:
        raise ApprovalLinkEnded()
    if "redeemed" not in link:
        target, is_new = _judged_target(caller, organization_id, organization_name)
        link = _claim(link, caller, caller_email, target, is_new) or _link_of(token)
    return _finish(link, caller, caller_email, organization_name)


def _caller(email: str):
    caller = UsersApi.get_user(email)
    if caller is None:
        raise NotFoundError("User not found")
    return caller


def _link_of(token: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(token, str) or not token:
        return None
    return approval_links_collection.find_one(
        _waiting({"token_hash": account_secrets.hash_link(token)}), {"_id": 0})


def _place_in(org: Dict[str, Any], user_id: str) -> Optional[str]:
    place = organization_people_of(org).get(user_id)
    return place.value if isinstance(place, OrganizationRole) else place


def _judged_target(caller, organization_id: Any, organization_name: Any) -> Tuple[str, bool]:
    if isinstance(organization_id, str) and organization_id:
        org = _held(caller, organization_id)
        if OrganizationApproval.is_approved(org):
            raise ConflictError(f"{org.get('name')} can already create markets.")
        return org["id"], False
    OrgsApi.judged_new_name(caller.id, organization_name)
    refusal = UsageLimits.organizations_refusal(
        lambda: OrgsApi._organizations_owned_by(caller.id, None))
    if refusal:
        raise BadRequestError(refusal)
    return str(uuid.uuid4()), True


def _held(caller, organization_id: str) -> Dict[str, Any]:
    org = OrgsApi.get_organization(organization_id)
    place = _place_in(org, caller.id) if org else None
    if place is None:
        raise NotFoundError(ORGANIZATION_NOT_FOUND)
    if place not in APPROVERS:
        raise ForbiddenError(ONLY_OWNER_OR_ADMIN)
    return org


def _claim(link: Dict[str, Any], caller, caller_email: str,
           organization_id: str, new_organization: bool) -> Optional[Dict[str, Any]]:
    claim = {"at": now(), "by_user_id": caller.id, "by_email": caller_email,
             "organization_id": organization_id}
    if new_organization:
        claim["new_organization"] = True
    return approval_links_collection.find_one_and_update(
        _waiting({"id": link["id"], "redeemed": {"$exists": False}}),
        {"$set": {"redeemed": claim}},
        projection={"_id": 0}, return_document=ReturnDocument.AFTER,
    )


def _finish(link: Optional[Dict[str, Any]], caller, caller_email: str,
            organization_name: Any) -> Dict[str, Any]:
    claim = (link or {}).get("redeemed")
    if not claim or claim.get("by_user_id") != caller.id:
        raise ApprovalLinkEnded()
    org_id = claim["organization_id"]
    org = OrgsApi.get_organization(org_id)
    if "approved_at" in claim:
        if not _approved_by(org, link):
            raise ApprovalLinkEnded()
        return {"organization": {"id": org_id, "name": org.get("name") or ""}}
    if org is None:
        if not claim.get("new_organization"):
            raise NotFoundError(ORGANIZATION_NOT_FOUND)
        if not isinstance(organization_name, str) or not organization_name.strip():
            raise NotFoundError(ORGANIZATION_NOT_FOUND)
        name = OrgsApi.judged_new_name(caller.id, organization_name)
        OrgsApi.create_organization(caller_email, name, org_id=org_id)
    elif not OrganizationApproval.is_approved(org):
        _held(caller, org_id)
    OrganizationApproval.approve(
        org_id, OrganizationApproval.LINK, by=caller_email, link_id=link["id"])
    approved = OrgsApi.get_organization(org_id)
    if approved is None:
        raise NotFoundError(ORGANIZATION_NOT_FOUND)
    if not _approved_by(approved, link):
        raise ApprovalLinkEnded()
    finish_claim(link["id"], by_user_id=caller.id)
    return {"organization": {"id": org_id, "name": approved.get("name") or ""}}


def finish_claim(link_id: Any, by_user_id: Optional[str] = None) -> None:
    query: Dict[str, Any] = {
        "id": link_id, "redeemed": {"$exists": True},
        "redeemed.approved_at": {"$exists": False}}
    if by_user_id is not None:
        query["redeemed.by_user_id"] = by_user_id
    approval_links_collection.update_one(query, {"$set": {"redeemed.approved_at": now()}})


def _approved_by(org: Optional[Dict[str, Any]], link: Dict[str, Any]) -> bool:
    approval = (org or {}).get(OrganizationApproval.APPROVAL) or {}
    return approval.get("link_id") == link["id"]
