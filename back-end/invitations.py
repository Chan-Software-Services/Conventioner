import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError

import sign_in_limits
from client_errors import ConflictError, NotFoundError
from db_config import get_database
from unique_indexes import ensure_unique_index

INVITATIONS_COLLECTION = "invitations"

MARKET = "market"
ORGANIZATION = "organization"

LIFETIME = timedelta(days=14)

TARGET_FIELDS = ("target_kind", "target_id", "email")

UNIQUE_INDEX = "invitation_target_email_unique"
EMAIL_INDEX = "invitation_email"
EXPIRY_INDEX = "invitation_ttl"

ALREADY_ENDED = "That invitation has already ended."

CHANGED_MEANWHILE = (
    "That invitation was sent again meanwhile. Read the invitations again, and withdraw it if you "
    "still mean to.")

CHANGED_BEFORE_DECLINE = (
    "That invitation was sent again meanwhile. Read the invitations again, and decline it if you "
    "still mean to.")

CHANGED_BEFORE_ACCEPT = (
    "That invitation was sent again meanwhile. Read the invitations again, and accept it if you "
    "still mean to.")

INVITATION_ENDED = (
    "This invitation has ended: it was withdrawn, it ran out, or whoever sent it can no longer "
    "give it. Ask them to invite you again.")

TOO_MANY = "You have sent many invitations. Try again in {wait}."

db = get_database()
invitations_collection = db[INVITATIONS_COLLECTION]


class InvitationIndexError(RuntimeError):
    pass


class TooManyInvitations(Exception):
    def __init__(self, retry_after: int):
        super().__init__(retry_after)
        self.retry_after = retry_after


class InvitationEnded(NotFoundError):
    def __init__(self):
        super().__init__(INVITATION_ENDED)

    def body(self) -> Dict[str, Any]:
        return {"error": INVITATION_ENDED, "code": "invitation_ended"}


def now() -> datetime:
    return datetime.now(timezone.utc)


def ensure_invitation_indexes() -> None:
    ensure_unique_index(
        invitations_collection, TARGET_FIELDS, UNIQUE_INDEX,
        shown=("target_kind", "target_id"), one="one address's invitation to one target",
    )
    try:
        invitations_collection.create_index([("email", 1)], name=EMAIL_INDEX)
        invitations_collection.create_index(
            [("expires_at", 1)], expireAfterSeconds=0, name=EXPIRY_INDEX)
    except PyMongoError as exc:
        raise InvitationIndexError(
            f"Could not build the indexes on {INVITATIONS_COLLECTION} ({type(exc).__name__}, code "
            f"{getattr(exc, 'code', None)}): without them an ended invitation is never removed "
            f"and an invitee's list scans every invitation."
        ) from None


def count(inviter_id: str, email: str, at: datetime) -> None:
    waits = [
        sign_in_limits.count_attempt(sign_in_limits.INVITATION_PER_INVITER, inviter_id, at),
        sign_in_limits.count_attempt(sign_in_limits.INVITATION_PER_ADDRESS, email, at),
    ]
    refused = [wait for wait in waits if wait is not None]
    if refused:
        raise TooManyInvitations(max(refused))


def invite(
    target_kind: str, target_id: str, email: str, role: str, inviter_id: str,
    inviter_email: str, at: datetime,
) -> Dict[str, Any]:
    query = {"target_kind": target_kind, "target_id": target_id, "email": email}
    update = {
        "$set": {
            "role": role,
            "invited_by": inviter_id,
            "invited_by_email": inviter_email,
            "sent_at": at,
            "expires_at": at + LIFETIME,
            "counted_at": at,
        },
        "$setOnInsert": {"id": str(uuid.uuid4())},
    }
    try:
        return _upsert(query, update)
    except DuplicateKeyError:
        return _upsert(query, update)


def _upsert(query: Dict[str, Any], update: Dict[str, Any]) -> Dict[str, Any]:
    return invitations_collection.find_one_and_update(
        query, update, projection={"_id": 0}, upsert=True, return_document=ReturnDocument.AFTER)


def _waiting(query: Dict[str, Any]) -> Dict[str, Any]:
    return {**query, "expires_at": {"$gt": now()}}


def waiting_for(target_kind: str, target_id: str) -> List[Dict[str, Any]]:
    return list(invitations_collection.find(
        _waiting({"target_kind": target_kind, "target_id": target_id}), {"_id": 0},
    ).sort([("sent_at", -1), ("id", -1)]))


def waiting(target_kind: str, target_id: str, invitation_id: str) -> Optional[Dict[str, Any]]:
    return invitations_collection.find_one(_waiting(
        {"id": invitation_id, "target_kind": target_kind, "target_id": target_id}), {"_id": 0})


def waiting_for_address(email: str) -> List[Dict[str, Any]]:
    return list(invitations_collection.find(_waiting({"email": email}), {"_id": 0}).sort(
        [("sent_at", -1), ("id", -1)]))


def addressed(invitation_id: str, email: str) -> Dict[str, Any]:
    invitation = invitations_collection.find_one(
        _waiting({"id": invitation_id, "email": email}), {"_id": 0})
    if invitation is None:
        raise InvitationEnded()
    return invitation


def end(invitation: Dict[str, Any]) -> bool:
    return invitations_collection.delete_one({
        "id": invitation["id"], "email": invitation["email"], "sent_at": invitation["sent_at"],
    }).deleted_count == 1


def end_declined(invitation: Dict[str, Any]) -> None:
    if not end(invitation):
        addressed(invitation["id"], invitation["email"])
        raise ConflictError(CHANGED_BEFORE_DECLINE)


def end_on_accept(invitation: Dict[str, Any]) -> None:
    if not end(invitation) and invitations_collection.find_one(
            _waiting({"id": invitation["id"], "email": invitation["email"]}), {"_id": 1}):
        raise ConflictError(CHANGED_BEFORE_ACCEPT)


ACCEPT_TRIES = 3


def claim(invitation: Dict[str, Any]) -> bool:
    return invitations_collection.find_one_and_delete(_waiting({
        "id": invitation["id"], "email": invitation["email"],
        "target_kind": invitation["target_kind"], "target_id": invitation["target_id"],
        "role": invitation["role"],
    }), projection={"_id": 1}) is not None


def take_back(invitation: Dict[str, Any]) -> None:
    at = _utc(invitation["counted_at"])
    sign_in_limits.take_back_attempt(
        sign_in_limits.INVITATION_PER_INVITER, invitation["invited_by"], at)
    sign_in_limits.take_back_attempt(sign_in_limits.INVITATION_PER_ADDRESS, invitation["email"], at)


def stands_at(invitation: Dict[str, Any], sent_at: Optional[str]) -> bool:
    return sent_at == _instant(invitation["sent_at"])


def withdraw(invitation: Dict[str, Any]) -> bool:
    return invitations_collection.delete_one({
        "id": invitation["id"], "target_kind": invitation["target_kind"],
        "target_id": invitation["target_id"], "role": invitation["role"],
        "sent_at": invitation["sent_at"],
    }).deleted_count == 1


def delete_for_market(market_id: str) -> int:
    return invitations_collection.delete_many(
        {"target_kind": MARKET, "target_id": market_id}).deleted_count


def delete_for_organization(organization_id: str) -> int:
    return invitations_collection.delete_many(
        {"target_kind": ORGANIZATION, "target_id": organization_id}).deleted_count


def _utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _instant(value: datetime) -> str:
    return _utc(value).isoformat()


def ends_at(invitation: Dict[str, Any]) -> datetime:
    return _utc(invitation["expires_at"])


def served(invitation: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "id": invitation["id"],
        "email": invitation["email"],
        "role": invitation["role"],
        "invitedBy": invitation.get("invited_by_email"),
        "sentAt": _instant(invitation["sent_at"]),
        "endsAt": _instant(invitation["expires_at"]),
    }


def invitee_served(invitation: Dict[str, Any], target_name: str) -> Dict[str, Any]:
    return {
        "id": invitation["id"],
        "kind": invitation["target_kind"],
        "targetId": invitation["target_id"],
        "targetName": target_name,
        "role": invitation["role"],
        "invitedBy": invitation.get("invited_by_email"),
        "sentAt": _instant(invitation["sent_at"]),
        "endsAt": _instant(invitation["expires_at"]),
    }
