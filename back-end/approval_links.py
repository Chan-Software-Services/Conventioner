"""Single owner of the ``approval_links`` collection: the one-time links by which the site admin
approves a club's organization (T832, ADR 0052).

**A link is a bearer secret.** The site admin makes one (``make``) and is shown its address once,
``<FRONTEND_URL>/organizations/approval#<token>``. Whoever holds it, signed in, approves one
organization of theirs, once. The token is ``secrets.token_urlsafe(32)``, kept only as its SHA-256
(``token_hash``, as ``account_secrets`` keeps a sign-in secret), so no read of the collection, no
backup and no log yields a link that works. It rides in the address's fragment, which a browser
never sends, and in a POST body, never a query. A link carries no address and no organization: it
waits 14 days (``LINK_LIFETIME``) and the site admin withdraws one that leaked.

**Redeeming** (``redeem``) judges the target first, claims the link in one conditional write, and
only then makes the organization (a new one) and approves it, so two redemptions of one link
approve one organization: whichever claims first wins, and the other reads a used link. The claim
records the redeemer and the target's id, so a cut between the claim and the approval is finished
by the same account's retry (``_finish``); anyone else's retry reads a used link. Every link
that is used, ended, withdrawn or unknown is answered with the one sentence ``LINK_ENDED``, so an
answer tells nothing of which.

**It waits and is removed.** Every read asks for ``expires_at`` after now, since the TTL monitor
runs about once a minute, and a TTL index removes the document once it has ended, redeemed or
not: the organization's own history keeps the approval.
"""
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from enum import Enum
from typing import Any, Dict, List, NamedTuple, Optional, Tuple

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

#: How long a link waits, from when it was made.
LINK_LIFETIME = timedelta(days=14)

#: The indexes the boot builds (``ensure_approval_link_indexes``), by name.
TOKEN_HASH_INDEX = "approval_link_token_hash"
EXPIRY_INDEX = "approval_link_ttl"

#: Where the front end redeems a link; the token follows a ``#``.
REDEEM_PATH = "/organizations/approval"

#: Said to anyone who offers a link they cannot use: one that was used, ran out, was withdrawn or
#: never was. One sentence for all, so an answer tells nothing of which.
LINK_ENDED = "This approval link has been used, has run out, or was withdrawn. Ask for a new one."

#: Said of a link withdrawn that nobody can use any more.
ALREADY_ENDED = "That link has already been used or has ended."

#: Said to a member of an organization who offers a link for it.
ONLY_OWNER_OR_ADMIN = "Only an organization's owner or an admin approves it."

ORGANIZATION_NOT_FOUND = "Organization not found"

#: The people who may approve their organization with a link.
APPROVERS = (OrganizationRole.OWNER.value, OrganizationRole.ADMIN.value)

db = get_database()
approval_links_collection = db[APPROVAL_LINKS_COLLECTION]


class ApprovalLinkIndexError(RuntimeError):
    """The approval links cannot be indexed, so the process refuses to boot."""


class ApprovalLinkEnded(NotFoundError):
    """A link the signed-in person cannot use (``LINK_ENDED``): a 404, coded
    ``approval_link_ended``, for every way a link can have ended."""

    def __init__(self):
        super().__init__(LINK_ENDED)

    def body(self) -> Dict[str, Any]:
        return {"error": LINK_ENDED, "code": "approval_link_ended"}


def now() -> datetime:
    """The current time, in UTC; a function so a test can move the clock."""
    return datetime.now(timezone.utc)


def ensure_approval_link_indexes() -> None:
    """Build the unique index a token is found by and the TTL index that removes a link once it
    has ended.

    Raises ``UniqueIndexError`` when the unique index cannot be built, naming the records that
    share a hash by ``_id`` and never the hash, and ``ApprovalLinkIndexError`` when the TTL index
    cannot; ``app.py``'s boot refuses to start on either.
    """
    ensure_unique_index(
        approval_links_collection, ("token_hash",), TOKEN_HASH_INDEX,
        shown=(), one="one approval link",
    )
    try:
        approval_links_collection.create_index(
            [("expires_at", 1)], expireAfterSeconds=0, name=EXPIRY_INDEX)
    except PyMongoError as exc:
        # The driver's message is not repeated, nor kept as the cause, as the other boot checks do.
        raise ApprovalLinkIndexError(
            f"Could not build the indexes on {APPROVAL_LINKS_COLLECTION} "
            f"({type(exc).__name__}, code {getattr(exc, 'code', None)}): without them an ended "
            f"link is never removed."
        ) from None


def _waiting(query: Dict[str, Any]) -> Dict[str, Any]:
    """``query``, narrowed to links not yet past their end: the TTL monitor runs a minute late."""
    return {**query, "expires_at": {"$gt": now()}}


def _utc(value: datetime) -> datetime:
    """A stored time in UTC: the driver reads one back without its zone."""
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _instant(value: datetime) -> str:
    """A stored time as ISO 8601 in UTC."""
    return _utc(value).isoformat()


# The site admin's side.


def make(requester_email: str) -> Dict[str, Any]:
    """Make a link and answer ``{id, url, endsAt}``: the one time its token is served."""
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
    """The links waiting to be used, newest first, as ``{id, madeAt, endsAt}``. Never a token."""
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
    """Withdraw a waiting, unused link. 404 ``ALREADY_ENDED`` when it is gone, used or never was."""
    SiteAdmin.site_admin_refusal(requester_email)
    result = approval_links_collection.delete_one(_waiting(
        {"id": link_id if isinstance(link_id, str) else None,
         "redeemed": {"$exists": False}}))
    if result.deleted_count != 1:
        raise NotFoundError(ALREADY_ENDED)


# The redeemer's side.


def read(token: Any, caller_email: str) -> Dict[str, Any]:
    """The caller's organizations the link may approve, by name: live, not yet approved, held as
    owner or admin. Writes nothing and does not claim the link; ``ApprovalLinkEnded`` for a link
    that cannot be used.

    A link the caller claimed and a cut left unfinished is theirs to finish, so it is read, not
    ended (the page drops its token on an ended link, and a reload would never reach ``redeem``'s
    retry): it answers ``resuming`` and offers only the claimed organization, or none while it is
    still to be made, so the page asks for its name again.
    """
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
    """What the caller's own unfinished claim offers, as ``read`` answers it, by what
    ``_claim_of`` says it is. A claimed organization this link approved, when the write that marks
    the claim finished was lost, is offered while the caller may still approve it, for ``redeem``
    to finish, as is one still to be approved that the caller may approve; a claimed new
    organization not yet made answers no organizations, to be named again. Every other state is
    ``ApprovalLinkEnded``."""
    held = _claim_of(link, caller)
    if held.state is ClaimState.TO_BE_MADE:
        return {"organizations": [], "resuming": True}
    if held.state not in _OFFERED:
        raise ApprovalLinkEnded()
    return {"organizations": [{"id": held.org["id"], "name": held.org.get("name") or ""}],
            "resuming": True}


def redeem(token: Any, caller_email: str, organization_id: Any = None,
           organization_name: Any = None) -> Dict[str, Any]:
    """Approve one organization of the caller's with the link, once.

    ``organization_id`` names one the caller owns or administers; ``organization_name`` makes a
    new one they own. The order is the spec's: the link, then its use by this account already
    (a retry), then the target judged, then the claim, the new organization, the approval.
    Answers ``{"organization": {id, name}}``.
    """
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
    """The link a token opens while it has not ended, used or not alike, or None. Never a token
    that is not text."""
    if not isinstance(token, str) or not token:
        return None
    return approval_links_collection.find_one(
        _waiting({"token_hash": account_secrets.hash_link(token)}), {"_id": 0})


def _place_in(org: Dict[str, Any], user_id: str) -> Optional[str]:
    place = organization_people_of(org).get(user_id)
    return place.value if isinstance(place, OrganizationRole) else place


class ClaimState(Enum):
    """What a link's existing claim is, to the account that asks (``_claim_of``)."""
    #: There is no claim, or it is another account's.
    ANOTHER_ACCOUNTS = "another_accounts"
    #: Finished, and the organization stands approved by this link.
    FINISHED_APPROVED = "finished_approved"
    #: Finished, and the organization is gone or no longer approved by this link (revoked).
    FINISHED_ENDED = "finished_ended"
    #: A new organization, not made yet.
    TO_BE_MADE = "to_be_made"
    #: An existing organization that is gone.
    GONE = "gone"
    #: The organization is not approved, and the caller may approve it.
    TO_APPROVE = "to_approve"
    #: The organization is not approved, and the caller has no place to approve it.
    NOT_APPROVABLE = "not_approvable"
    #: The organization is approved by this link, the claim not finished, the caller may approve.
    TO_BE_MARKED_FINISHED = "to_be_marked_finished"
    #: The same, though the caller no longer holds a place to approve it.
    TO_BE_MARKED_FINISHED_UNHELD = "to_be_marked_finished_unheld"
    #: The organization was approved some other way.
    APPROVED_OTHERWISE = "approved_otherwise"


class HeldClaim(NamedTuple):
    """A claim's state, with the claimed organization as read (None when it does not stand, or
    when the claim is not the caller's and it is not read)."""
    state: ClaimState
    org: Optional[Dict[str, Any]]


#: The states in which ``read`` offers the claimed organization.
_OFFERED = (ClaimState.TO_APPROVE, ClaimState.TO_BE_MARKED_FINISHED)

#: The states in which the claim's organization is approved by this link, its claim unfinished.
_APPROVED_BY_THE_LINK = (
    ClaimState.TO_BE_MARKED_FINISHED, ClaimState.TO_BE_MARKED_FINISHED_UNHELD)


def _claim_of(link: Optional[Dict[str, Any]], caller) -> HeldClaim:
    """What the link's existing claim is to the caller: the one place that judges it, which
    ``read`` (``_resumed``) and ``redeem`` (``_finish``) each act on, so the page's offer and the
    retry's answer cannot drift apart. Reads the claimed organization, writes nothing."""
    claim = (link or {}).get("redeemed")
    if not claim or claim.get("by_user_id") != caller.id:
        return HeldClaim(ClaimState.ANOTHER_ACCOUNTS, None)
    org = OrgsApi.get_organization(claim["organization_id"])
    if "approved_at" in claim:
        stands = _approved_by(org, link)
        return HeldClaim(
            ClaimState.FINISHED_APPROVED if stands else ClaimState.FINISHED_ENDED, org)
    if org is None:
        return HeldClaim(
            ClaimState.TO_BE_MADE if claim.get("new_organization") else ClaimState.GONE, None)
    held = _place_in(org, caller.id) in APPROVERS
    if not OrganizationApproval.is_approved(org):
        return HeldClaim(ClaimState.TO_APPROVE if held else ClaimState.NOT_APPROVABLE, org)
    if not _approved_by(org, link):
        return HeldClaim(ClaimState.APPROVED_OTHERWISE, org)
    return HeldClaim(
        ClaimState.TO_BE_MARKED_FINISHED if held else ClaimState.TO_BE_MARKED_FINISHED_UNHELD, org)


def _judged_target(caller, organization_id: Any, organization_name: Any) -> Tuple[str, bool]:
    """The id of the organization the link would approve, judged before it is claimed, and whether
    it is a new one: an existing one that is live, held by the caller as owner or admin and not
    yet approved, or the id a new one will be made with, its name judged as ``POST
    /organizations`` judges it and refused when the caller owns their limit of organizations, so a
    refusal leaves the link unclaimed."""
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
    """The live organization with this id when the caller owns or administers it. 404 when it is
    not live or the caller has no place in it (so a stranger learns nothing of it), 403 for a
    member."""
    org = OrgsApi.get_organization(organization_id)
    place = _place_in(org, caller.id) if org else None
    if place is None:
        raise NotFoundError(ORGANIZATION_NOT_FOUND)
    if place not in APPROVERS:
        raise ForbiddenError(ONLY_OWNER_OR_ADMIN)
    return org


def _claim(link: Dict[str, Any], caller, caller_email: str,
           organization_id: str, new_organization: bool) -> Optional[Dict[str, Any]]:
    """Claim the link for this caller and target in one conditional write: the link as it now
    stands, or None when it was claimed, withdrawn or ended first. A claim for an organization
    still to be made says so (``new_organization``), so only it may make one on a retry."""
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
    """Make the claimed organization when it does not exist yet, and approve it, as ``_claim_of``
    says the claim stands.

    The claim names the target and its redeemer, and whether the target was still to be made; once
    the approval holds, the claim is marked finished (``approved_at``). The redeemer's retry of a
    claim not yet finished finishes it. Their retry finding the target approved by this link
    answers as the redeem did; a finished claim whose organization is no longer approved by it
    (revoked, or gone) is ``LINK_ENDED`` and is never approved again. Another account's finish, an
    organization approved some other way, and a link gone since are each ``LINK_ENDED``. An
    existing target deleted before the claim was finished is 404, leaves the link claimed and
    makes nothing, whatever name the retry carries.
    """
    held = _claim_of(link, caller)
    if held.state in (ClaimState.ANOTHER_ACCOUNTS, ClaimState.FINISHED_ENDED):
        raise ApprovalLinkEnded()
    if held.state is ClaimState.FINISHED_APPROVED:
        return {"organization": {"id": held.org["id"], "name": held.org.get("name") or ""}}
    org_id = link["redeemed"]["organization_id"]
    if held.state is ClaimState.GONE:
        raise NotFoundError(ORGANIZATION_NOT_FOUND)
    if held.state is ClaimState.TO_BE_MADE:
        if not isinstance(organization_name, str) or not organization_name.strip():
            raise NotFoundError(ORGANIZATION_NOT_FOUND)
        name = OrgsApi.judged_new_name(caller.id, organization_name)
        OrgsApi.create_organization(caller_email, name, org_id=org_id)
    elif held.state in (ClaimState.TO_APPROVE, ClaimState.NOT_APPROVABLE):
        _held(caller, org_id)
    OrganizationApproval.approve(
        org_id, OrganizationApproval.LINK, by=caller_email, link_id=link["id"])
    approved = _claim_of(link, caller)
    if approved.state in (ClaimState.TO_BE_MADE, ClaimState.GONE):
        raise NotFoundError(ORGANIZATION_NOT_FOUND)
    if approved.state not in _APPROVED_BY_THE_LINK:
        raise ApprovalLinkEnded()
    finish_claim(link["id"], by_user_id=caller.id)
    return {"organization": {"id": org_id, "name": approved.org.get("name") or ""}}


def finish_claim(link_id: Any, by_user_id: Optional[str] = None) -> None:
    """Mark a link's claim finished (``approved_at``), once, the one write that does: nothing for
    a link with no claim, a finished one, or one gone, and, with ``by_user_id``, nothing for
    another account's claim. ``redeem`` marks it once the approval holds; the organization's
    ``revoke`` marks it before it takes the approval, so a cut between the two leaves an approved
    organization with a finished claim, never an unapproved one whose claim reads unfinished."""
    query: Dict[str, Any] = {
        "id": link_id, "redeemed": {"$exists": True},
        "redeemed.approved_at": {"$exists": False}}
    if by_user_id is not None:
        query["redeemed.by_user_id"] = by_user_id
    approval_links_collection.update_one(query, {"$set": {"redeemed.approved_at": now()}})


def _approved_by(org: Optional[Dict[str, Any]], link: Dict[str, Any]) -> bool:
    """Whether the organization stands approved by this link."""
    approval = (org or {}).get(OrganizationApproval.APPROVAL) or {}
    return approval.get("link_id") == link["id"]
