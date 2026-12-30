from dataclasses import dataclass
from enum import Enum
from typing import Any, Dict, FrozenSet, Optional, Tuple, Type, Union

import api.users as UsersApi
import invitations as Invitations
from client_errors import (
    BadRequestError, ClientError, ConflictError, ForbiddenError, NotFoundError,
)
from datatypes import OrganizationRole, organization_people_of
from db_config import get_database
from tombstone import live

db = get_database()
organizations_collection = db["organizations"]

OWNER = OrganizationRole.OWNER.value
ADMIN = OrganizationRole.ADMIN.value
MEMBER = OrganizationRole.MEMBER.value

NO_LONGER_IN_THE_ORGANIZATION = "They are no longer in this organization."
ORGANIZATION_CHANGED = (
    "This organization changed while you were working on it, so your change was not saved. "
    "Check its people as they are now, then make your change again."
)
THE_OWNERS_PLACE = (
    "The owner's place changes only when ownership of the organization is transferred.")
NOT_A_PLACE = "A place is admin or member."
ALREADY_OWNS_IT = "They already own this organization"
HAND_IT_ONLY_TO_ITS_PEOPLE = (
    "Transfer ownership only to one of the organization's admins or members.")
ALREADY_IN_IT = "You are already in this organization, so this invitation has ended."

THE_OWNER_STAYS = "They own this organization, so they can't be removed from it."


class OrganizationChanged(ConflictError):
    def __init__(self):
        super().__init__(ORGANIZATION_CHANGED)

    def body(self) -> Dict[str, Any]:
        return {"error": ORGANIZATION_CHANGED, "code": "organization_changed"}


def _checked(user_id: Any) -> str:
    if not isinstance(user_id, str) or not user_id or "." in user_id or user_id.startswith("$"):
        raise RuntimeError(f"Not a user id to read an organization's people by: {user_id!r}")
    return user_id


def people_key(user_id: str) -> str:
    return f"people.{_checked(user_id)}"


def of_person(user_id: str) -> Dict[str, Any]:
    return {people_key(user_id): {"$exists": True}}


class Event(str, Enum):
    ADD_ADMIN = "add admin"
    ADD_MEMBER = "add member"
    REMOVE = "remove"
    CHANGE_TO_ADMIN = "change place to admin"
    CHANGE_TO_MEMBER = "change place to member"
    TRANSFER = "transfer to them"
    FORGET = "forget"


@dataclass(frozen=True)
class Refusal:
    error: Type[ClientError]
    sentence: str

    def refuse(self) -> None:
        raise self.error(self.sentence)


@dataclass(frozen=True)
class Move:
    to: Optional[str]
    only_by: FrozenSet[str] = frozenset()
    otherwise: Optional[Refusal] = None
    requester_to: Optional[str] = None


PLACE_CHANGES = {ADMIN: Event.CHANGE_TO_ADMIN, MEMBER: Event.CHANGE_TO_MEMBER}

INVITED_TO = {ADMIN: Event.ADD_ADMIN, MEMBER: Event.ADD_MEMBER}


def already_placed(address: str, place: str, held: str) -> str:
    if held == OWNER:
        return f"{address} owns this organization."
    if held == ADMIN:
        return f"{address} is already an admin of this organization."
    if place == MEMBER:
        return f"{address} is already a member of this organization."
    return (f"{address} is already a member of this organization. Make them an admin from their "
            "row.")


NEVER_REACHED = "never reached"

_REFUSES_THE_INVITEE = Refusal(BadRequestError, ALREADY_IN_IT)

_THE_OWNERS_ALONE = (frozenset({OWNER}), Refusal(
    ForbiddenError, "Only the organization's owner can change someone's place in it."))

AUTHORITY: Dict[Event, Tuple[FrozenSet[str], Refusal]] = {
    Event.ADD_ADMIN: (frozenset({OWNER}),
                      Refusal(ForbiddenError, "Only organization owner can add admins")),
    Event.ADD_MEMBER: (frozenset({OWNER, ADMIN}),
                       Refusal(ForbiddenError, "Only organization owner or admin can add members")),
    Event.REMOVE: (frozenset({OWNER, ADMIN}),
                   Refusal(ForbiddenError, "Only organization owner or admin can remove users")),
    Event.CHANGE_TO_ADMIN: _THE_OWNERS_ALONE,
    Event.CHANGE_TO_MEMBER: _THE_OWNERS_ALONE,
    Event.TRANSFER: (frozenset({OWNER}),
                     Refusal(ForbiddenError, "Only current owner can transfer ownership")),
}

TABLE: Dict[Tuple[Event, Optional[str]], Union[Move, Refusal, str]] = {
    (Event.ADD_ADMIN, None): Move(ADMIN),
    (Event.ADD_ADMIN, MEMBER): Move(ADMIN),
    (Event.ADD_ADMIN, ADMIN): _REFUSES_THE_INVITEE,
    (Event.ADD_ADMIN, OWNER): _REFUSES_THE_INVITEE,

    (Event.ADD_MEMBER, None): Move(MEMBER),
    (Event.ADD_MEMBER, MEMBER): _REFUSES_THE_INVITEE,
    (Event.ADD_MEMBER, ADMIN): _REFUSES_THE_INVITEE,
    (Event.ADD_MEMBER, OWNER): _REFUSES_THE_INVITEE,

    (Event.REMOVE, None): Refusal(NotFoundError, NO_LONGER_IN_THE_ORGANIZATION),
    (Event.REMOVE, MEMBER): Move(None),
    (Event.REMOVE, ADMIN): Move(None, only_by=frozenset({OWNER}),
                                otherwise=Refusal(ForbiddenError, "Only owner can remove admins")),
    (Event.REMOVE, OWNER): Refusal(BadRequestError, THE_OWNER_STAYS),

    (Event.CHANGE_TO_ADMIN, None): Refusal(NotFoundError, NO_LONGER_IN_THE_ORGANIZATION),
    (Event.CHANGE_TO_ADMIN, MEMBER): Move(ADMIN),
    (Event.CHANGE_TO_ADMIN, ADMIN): Move(ADMIN),
    (Event.CHANGE_TO_ADMIN, OWNER): Refusal(BadRequestError, THE_OWNERS_PLACE),

    (Event.CHANGE_TO_MEMBER, None): Refusal(NotFoundError, NO_LONGER_IN_THE_ORGANIZATION),
    (Event.CHANGE_TO_MEMBER, MEMBER): Move(MEMBER),
    (Event.CHANGE_TO_MEMBER, ADMIN): Move(MEMBER),
    (Event.CHANGE_TO_MEMBER, OWNER): Refusal(BadRequestError, THE_OWNERS_PLACE),

    (Event.TRANSFER, None): Refusal(BadRequestError, HAND_IT_ONLY_TO_ITS_PEOPLE),
    (Event.TRANSFER, MEMBER): Move(OWNER, requester_to=ADMIN),
    (Event.TRANSFER, ADMIN): Move(OWNER, requester_to=ADMIN),
    (Event.TRANSFER, OWNER): Refusal(BadRequestError, ALREADY_OWNS_IT),

    (Event.FORGET, None): Move(None),
    (Event.FORGET, MEMBER): Move(None),
    (Event.FORGET, ADMIN): Move(None),
    (Event.FORGET, OWNER): NEVER_REACHED,
}


def may(people: Dict[str, str], event: Event, requester_id: Optional[str]) -> None:
    if event is Event.FORGET:
        return
    allowed, refusal = AUTHORITY[event]
    if people.get(requester_id) not in allowed:
        refusal.refuse()


def next_people(
    people: Dict[str, str], event: Event, requester_id: Optional[str], target_id: str,
) -> Dict[str, str]:
    may(people, event, requester_id)
    place = people.get(target_id)
    cell = TABLE.get((event, place))
    if cell is None or cell == NEVER_REACHED:
        raise RuntimeError(f"No change {event.value!r} of a person whose place is {place!r}")
    if isinstance(cell, Refusal):
        cell.refuse()
    if cell.only_by and people.get(requester_id) not in cell.only_by:
        cell.otherwise.refuse()
    after = dict(people)
    if cell.to is None:
        after.pop(target_id, None)
    else:
        after[target_id] = cell.to
    if cell.requester_to is not None:
        after[requester_id] = cell.requester_to
    return after


def _moved(user_id: str, before: Optional[str], after: Optional[str]) -> Dict[str, Dict[str, Any]]:
    key = people_key(user_id)
    if OWNER in (before, after):
        raise RuntimeError(
            "The owner's place moves only when the organization's ownership is transferred")
    if after is None:
        return {"$unset": {key: ""}}
    return {"$set": {key: after}}


def _handed_on(giver: str, taker: str) -> Dict[str, Dict[str, Any]]:
    return {"$set": {people_key(giver): ADMIN, people_key(taker): OWNER}}


def _write(org: Dict[str, Any], people: Dict[str, str], after: Dict[str, str],
           requester_id: Optional[str], target_id: str) -> bool:
    held = {people_key(user_id): people.get(user_id) or {"$exists": False}
            for user_id in (requester_id, target_id) if user_id is not None}
    if after.get(target_id) == OWNER:
        update = _handed_on(requester_id, target_id)
    else:
        update = _moved(target_id, people.get(target_id), after.get(target_id))
    query = {"id": org["id"], **held}
    return organizations_collection.update_one(live(query), update).matched_count > 0


def _met_a_change(org_id: str, event: Event, target_id: str) -> ClientError:
    now = organizations_collection.find_one(live({"id": org_id}))
    if not now:
        return NotFoundError("Organization not found")
    if event is Event.REMOVE and organization_people_of(now).get(target_id) is None:
        return NotFoundError(NO_LONGER_IN_THE_ORGANIZATION)
    return OrganizationChanged()


def _record_role(
    org_id: str, requesting_user_email: str, user_id: str,
    before: Optional[str], after: Optional[str], by_invitation: bool = False,
) -> None:
    import history as History

    kind = (History.ROLE_GIVEN if before is None
            else History.ROLE_TAKEN if after is None else History.ROLE_CHANGED)
    action = (History.MANAGE_ORGANIZATION_ADMINS if ADMIN in (before, after)
              else History.MANAGE_ORGANIZATION_MEMBERS)

    def person() -> Dict[str, Any]:
        user = UsersApi.get_user_by_id(user_id)
        return {"user_id": user_id, "email": user.email if user else None}

    def detail() -> Dict[str, Any]:
        changed = History.changes({"role": before}, {"role": after})
        return {**changed, "by_invitation": True} if by_invitation else changed

    History.record_for_organization(
        org_id, requesting_user_email, action, kind=kind, subject=person, detail=detail)


def _requester(org_id: str, requesting_user_email: str) -> Tuple[Dict[str, Any], Any]:
    org = organizations_collection.find_one(live({"id": org_id}))
    if not org:
        raise NotFoundError("Organization not found")
    requester = UsersApi.get_user(requesting_user_email)
    if not requester:
        raise ForbiddenError("User not found")
    return org, requester


def _judged_and_written(org: Dict[str, Any], event: Event, requester: Any,
                        target_id: str) -> Tuple[Optional[str], Optional[str]]:
    people = organization_people_of(org)
    after = next_people(people, event, requester.id, target_id)
    before_place, after_place = people.get(target_id), after.get(target_id)
    if before_place != after_place and not _write(org, people, after, requester.id, target_id):
        raise _met_a_change(org["id"], event, target_id)
    return before_place, after_place


def _change(org: Dict[str, Any], event: Event, requester: Any, target_id: str,
            requesting_user_email: str, by_invitation: bool = False) -> None:
    before_place, after_place = _judged_and_written(org, event, requester, target_id)
    if before_place == after_place:
        return
    _record_role(org["id"], requesting_user_email, target_id, before_place, after_place,
                 by_invitation)


def _ended(invitation: Dict[str, Any]) -> Invitations.InvitationEnded:
    Invitations.end(invitation)
    return Invitations.InvitationEnded()


def _ended_on_accept(invitation: Dict[str, Any]) -> Invitations.InvitationEnded:
    Invitations.end_on_accept(invitation)
    return Invitations.InvitationEnded()


def _judged_for_placing(invitation: Dict[str, Any], invitee: Any) -> Tuple[Dict[str, Any], Any]:
    org = organizations_collection.find_one(live({"id": invitation["target_id"]}))
    if not org:
        raise _ended(invitation)

    inviter = UsersApi.get_user(invitation["invited_by_email"])
    if inviter is None or inviter.id != invitation["invited_by"]:
        raise _ended_on_accept(invitation)

    event = INVITED_TO[invitation["role"]]
    people = organization_people_of(org)
    try:
        may(people, event, inviter.id)
    except ForbiddenError:
        raise _ended_on_accept(invitation) from None
    try:
        next_people(people, event, inviter.id, invitee.id)
    except BadRequestError:
        Invitations.end_on_accept(invitation)
        raise
    return org, inviter


def place_by_invitation(invitation: Dict[str, Any], invitee: Any) -> Dict[str, Any]:
    org, inviter = _judged_for_placing(invitation, invitee)
    place = invitation["role"]
    if not Invitations.claim(invitation):
        raise Invitations.InvitationEnded()
    for _ in range(Invitations.ACCEPT_TRIES):
        try:
            _change(org, INVITED_TO[place], inviter, invitee.id, inviter.email,
                    by_invitation=True)
        except OrganizationChanged:
            org, inviter = _judged_for_placing(invitation, invitee)
            continue
        except NotFoundError:
            raise Invitations.InvitationEnded() from None
        Invitations.take_back(invitation)
        return {"kind": Invitations.ORGANIZATION, "targetId": org["id"],
                "targetName": org.get("name") or "", "role": place}
    raise Invitations.InvitationEnded()


def remove(org_id: str, user_id: str, requesting_user_email: str) -> None:
    org, requester = _requester(org_id, requesting_user_email)
    _change(org, Event.REMOVE, requester, user_id, requesting_user_email)


def change_place(org_id: str, user_id: str, place: Any, requesting_user_email: str) -> None:
    event = PLACE_CHANGES.get(place) if isinstance(place, str) else None
    if event is None:
        raise BadRequestError(NOT_A_PLACE)
    org, requester = _requester(org_id, requesting_user_email)
    _change(org, event, requester, user_id, requesting_user_email)


def transfer(org_id: str, requesting_user_email: str, new_owner_email: str) -> None:
    org, requester = _requester(org_id, requesting_user_email)
    may(organization_people_of(org), Event.TRANSFER, requester.id)
    new_owner = UsersApi.get_user(new_owner_email)
    if not new_owner:
        raise BadRequestError(HAND_IT_ONLY_TO_ITS_PEOPLE)
    _judged_and_written(org, Event.TRANSFER, requester, new_owner.id)
    _record_transfer(org_id, requesting_user_email, requester, new_owner)


def _record_transfer(org_id: str, requesting_user_email: str, giver: Any, taker: Any) -> None:
    import history as History

    History.record_for_organization(
        org_id, requesting_user_email, History.TRANSFER_ORGANIZATION,
        subject={"user_id": taker.id, "email": taker.email},
        detail=lambda: History.changes({"owner": giver.email}, {"owner": taker.email}),
    )


def forget(user_id: str) -> None:
    key = people_key(user_id)
    organizations_collection.update_many(
        {key: {"$in": [ADMIN, MEMBER]}}, {"$unset": {key: ""}})
