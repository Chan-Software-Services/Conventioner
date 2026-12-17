"""
Organization API functions for CRUD operations and role management.
"""
import uuid
from collections import Counter
from typing import Optional, Dict, Any, Iterable, List, Tuple
from pymongo.errors import DuplicateKeyError
from pymongo.results import UpdateResult, DeleteResult
import api.market_actions as Actions
from assignment.utils import convert_keys_to_camel_case
from client_errors import BadRequestError, ConflictError, ForbiddenError, NotFoundError
from datatypes import (
    MarketPhase,
    MarketRole,
    OrganizationRole,
    intake_mode_from_market_document,
    market_name_slug,
    organization_people_of,
    phase_from_market_document,
    phase_label,
)
from db_config import get_database
from market_documents import market_doc_field, market_doc_filter, market_doc_key
from tombstone import DELETING, live, new_tombstone, tombstone_of
import deletion_trail as DeletionTrail
import history as History
import invitations as Invitations
import market_deletion as MarketDeletion
import organization_approval as OrganizationApproval
import organization_people as OrganizationPeople
import site_admin as SiteAdmin
import usage_limits as UsageLimits
import phase_record as PhaseRecord
import api.attendance as AttendanceApi
import api.users as UsersApi
import utils.email as Email

db = get_database()
organizations_collection = db["organizations"]
markets_collection = db["markets"]


def _refuse_a_name_you_already_hold(
    user_id: str, name: str, renamed: Optional[str] = None,
) -> None:
    """Refuse ``name`` when another live organization this person belongs to has it, compared with
    its outer spaces stripped and casefolded (T352).

    Only the person's own organizations are read, so the refusal never says whether anyone else's
    organization has the name. ``renamed`` is the organization being renamed, left out, so it may
    change its own capitals. Two creates of one name by one person at the same instant can both
    pass: no index holds a name unique among a person's organizations.
    """
    wanted = name.strip().casefold()
    for org in organization_documents_of(user_id):
        if org["id"] != renamed and (org.get("name") or "").strip().casefold() == wanted:
            raise ConflictError(f'You already belong to an organization named "{org["name"]}".')


def judged_new_name(owner_id: str, name: Any) -> str:
    """The name a new organization of this owner would take, trimmed: ``POST /organizations``'s
    judgement, for a caller that must know it before it writes (an approval link's claim, T832).
    Refused 400 when blank, and 409 when another of the owner's has it."""
    trimmed = name.strip() if isinstance(name, str) else ""
    if not trimmed:
        raise BadRequestError("Organization name required")
    _refuse_a_name_you_already_hold(owner_id, trimmed)
    return trimmed


def _organizations_owned_by(owner_id: str, except_id: Optional[str]) -> int:
    """How many live organizations hold this account as an owner, not counting ``except_id``: the
    one a retried claim is making, which the retry must not be refused for."""
    query = {OrganizationPeople.people_key(owner_id): OrganizationRole.OWNER.value}
    if except_id is not None:
        query["id"] = {"$ne": except_id}
    return organizations_collection.count_documents(live(query))


def create_organization(owner_email: str, name: str, org_id: Optional[str] = None) -> str:
    """Create a new organization, refused when another of the owner's has the name.

    ``org_id`` is the id it is made with, for a caller that fixed it earlier (an approval link's
    claim records it before the organization exists); None makes a new one.
    An organization made with a fixed id is stored with that id as its ``_id`` too, so two
    attempts at it at once (the same account's two tabs finishing one claim) meet at the server's
    own unique ``_id`` index: the second finds it made and answers the id.
    """
    owner = UsersApi.get_user(owner_email)
    if not owner:
        raise BadRequestError("Owner user not found")
    owner_id = owner.id
    _refuse_a_name_you_already_hold(owner_id, name)

    fixed_id = org_id is not None
    org_id = org_id or str(uuid.uuid4())
    org_dict = {
        "id": org_id,
        "name": name,
        # Its people as one map (T283, ADR 0025), and no list beside it (T583).
        "people": {owner_id: OrganizationRole.OWNER.value},
        "markets": [],
        "theme": None
    }
    # A site admin's organization is approved in the same insert (T832, ADR 0052): there is no
    # moment it exists unapproved for them to approve.
    if SiteAdmin.is_site_admin(owner_email):
        org_dict[OrganizationApproval.APPROVAL] = OrganizationApproval.approval_of(
            owner.email, OrganizationApproval.CREATED_BY_SITE_ADMIN)

    if fixed_id:
        org_dict["_id"] = org_id
    # The quota is checked and the organization written inside one reservation, so a burst at the
    # edge is let through only up to the limit (``usage_limits.reservation``).
    with UsageLimits.reservation(UsageLimits.organizations_key(owner_id)) as ahead:
        refusal = UsageLimits.organizations_refusal(
            lambda: _organizations_owned_by(owner_id, org_id if fixed_id else None) + ahead)
        if refusal:
            raise BadRequestError(refusal)
        try:
            organizations_collection.insert_one(org_dict)
        except DuplicateKeyError:
            if not fixed_id:
                raise
    if OrganizationApproval.APPROVAL in org_dict:
        # Once the organization is stored, as every history entry is; written under an id of the
        # organization's, so a retried claim that finds it made adds none a second time.
        OrganizationApproval.record_created_approved(org_id)
    return org_id


def get_organization(org_id: str) -> Optional[Dict[str, Any]]:
    """Get an organization by id, or None when there is none or it is being deleted."""
    org = organizations_collection.find_one(live({"id": org_id}))
    if org:
        org['_id'] = str(org['_id'])
    return org


def _what_removing_takes(org: Dict[str, Any]) -> Dict[str, Any]:
    """What Manage organization's Remove says a person loses (E38/F15/S01).

    ``marketCount``: the markets it holds, counted from the markets themselves, since its own
    ``markets`` list is kept in step only at best effort. ``marketsWithOwnRole``: for each admin and
    member who holds a role of their own on some of them, how many, since removing them from the
    organization leaves those roles, and so those markets.
    """
    documents = list(markets_collection.find(
        live(market_doc_filter("organization_id", org["id"])), {market_doc_key("roles"): 1}
    ))
    held = Counter(
        user_id for document in documents for user_id in (market_doc_field(document, "roles") or {})
    )
    people = [user_id for user_id, place in organization_people_of(org).items()
              if place != OrganizationRole.OWNER]
    return {
        "marketCount": len(documents),
        "marketsWithOwnRole": {user_id: held[user_id] for user_id in people if held[user_id]},
    }


def _people(user_ids: List[str], accounts: Dict[str, Any]) -> List[Dict[str, str]]:
    """Each of these people as ``{userId, email}``, in the stored order, an account that is gone
    left out (T204): served with its id, a row never borrows the next person's id when one is gone."""
    return [
        {"userId": user_id, "email": accounts[user_id].email}
        for user_id in user_ids if user_id in accounts
    ]


def organization_documents_of(user_id: str) -> List[Dict[str, Any]]:
    """The organizations this account owns, administers or belongs to, as stored, ``_id`` a string.

    The Markets list reads these alone: it needs an organization's id, name, people and rows, never
    the people's addresses or what removing them takes, which ``get_organizations_for_user`` adds.
    """
    orgs = list(organizations_collection.find(live(OrganizationPeople.of_person(user_id))))
    for org in orgs:
        org['_id'] = str(org['_id'])
    return orgs


def _placed(people: Dict[str, Any], place: OrganizationRole) -> List[str]:
    """The ids holding ``place`` in the map, in the map's order."""
    return [user_id for user_id, held in people.items() if held == place]


def get_organizations_for_user(user_email: str) -> List[Dict[str, Any]]:
    """Get all organizations where user is owner, admin, or member.

    Every owner, admin and member of all of them is read in one ``get_users_by_ids`` (T204), never
    one account at a time: the Organizations page and Manage organization make this read on open.

    Each is served with its people read from its people map alone, in the map's order: its owner's
    address, ``adminPeople`` and ``memberPeople``, whatever lists it still stores until the lists
    migration runs (T283, T583), which no screen reads.
    """
    user = UsersApi.get_user(user_email)
    if not user:
        return []
    user_id = user.id
    orgs = organization_documents_of(user_id)
    people_of = {org["id"]: organization_people_of(org) for org in orgs}
    accounts = UsersApi.get_users_by_ids(
        person_id for people in people_of.values() for person_id in people)

    result = []
    for org in orgs:
        people = people_of[org["id"]]
        owners = _placed(people, OrganizationRole.OWNER)
        owner = accounts.get(owners[0]) if owners else None
        if owner:
            org["ownerEmail"] = owner.email
            org["owner_email"] = owner.email
        org["adminPeople"] = _people(_placed(people, OrganizationRole.ADMIN), accounts)
        org["memberPeople"] = _people(_placed(people, OrganizationRole.MEMBER), accounts)
        # The rows it sets for the markets it will hold, each read as the markets copy it.
        org["defaultPermissionTable"] = Actions.default_table(org.get(DEFAULT_PERMISSIONS))
        org.update(_what_removing_takes(org))
        # Add user's role so frontend can show Manage button for owner/admin
        org["userRole"] = org["user_role"] = _role_in(org, user_id) or "member"
        # Whether it may create markets: the whole of its approval a screen is told (T832).
        org["approved"] = OrganizationApproval.is_approved(org)
        org.pop(OrganizationApproval.APPROVAL, None)
        result.append(org)

    return result


def update_organization(org_id: str, requesting_user_email: str, name: str) -> UpdateResult:
    """Rename an organization. Only owner can update, and never onto the name of another
    organization the owner belongs to (``_refuse_a_name_you_already_hold``).

    The name is the one field an owner edits: its people and markets change only through their own
    endpoints.
    """
    org = organizations_collection.find_one(live({"id": org_id}))
    if not org:
        raise NotFoundError("Organization not found")

    requesting_user = UsersApi.get_user(requesting_user_email)
    if not requesting_user:
        raise ForbiddenError("User not found")
    if _role_in(org, requesting_user.id) != OrganizationRole.OWNER:
        raise ForbiddenError("Only organization owner can update organization")
    _refuse_a_name_you_already_hold(requesting_user.id, name, renamed=org_id)

    result = organizations_collection.update_one(
        live({"id": org_id}),
        {"$set": {"name": name}}
    )
    if result.matched_count == 0:
        raise NotFoundError("Organization not found")
    History.record_for_organization(
        org_id, requesting_user_email, History.CHANGE_ORGANIZATION, kind=History.RENAMED,
        detail=lambda: History.changes({"name": org.get("name")}, {"name": name}),
    )
    return result


# ── The organization's own history (E40/F02/S01) ─────────────────────────────────────────────


def _role_in(org: Dict[str, Any], user_id: str) -> Optional[str]:
    """The person's place in the organization: ``owner``, ``admin``, ``member``, or None, read
    from its people map alone (T283, T583)."""
    place = organization_people_of(org).get(user_id)
    return place if place in (OrganizationRole.OWNER, OrganizationRole.ADMIN,
                              OrganizationRole.MEMBER) else None


def _readable(org_id: str, requesting_user_email: str) -> Dict[str, Any]:
    """The organization, when the person asking is its owner, one of its admins or one of its
    members: 404 for one nobody has, 403 for one they are not in, as its other routes answer."""
    org = organizations_collection.find_one(live({"id": org_id}))
    if not org:
        raise NotFoundError("Organization not found")
    requesting_user = UsersApi.get_user(requesting_user_email)
    if not requesting_user or _role_in(org, requesting_user.id) is None:
        raise ForbiddenError("User does not belong to this organization")
    return org


def read_organization(org_id: str, requesting_user_email: str) -> Dict[str, Any]:
    """The organization's document, for its own people only.

    It answered anyone signed in who had its id, its people's ids among it. It tells whether the
    organization is approved and serves nothing more of its approval.
    """
    org = _readable(org_id, requesting_user_email)
    if "_id" in org:
        org["_id"] = str(org["_id"])
    # Whether it may create markets, and no more of its approval, as the list serves it (T832).
    org["approved"] = OrganizationApproval.is_approved(org)
    org.pop(OrganizationApproval.APPROVAL, None)
    return org


def get_history(
    org_id: str, requesting_user_email: str, before: Optional[str] = None,
) -> Dict[str, Any]:
    """One page of the organization's own history, newest first, for Manage organization.

    Read by its owner, its admins and its members; anyone else is refused. ``before`` is the
    cursor the last page answered with. The first page also names the table's rows, for a change
    to the organization's default rows (E39/F02/S01), which no other read hands this dialog.
    """
    _readable(org_id, requesting_user_email)
    if before and History.parse_cursor(before) is None:
        raise BadRequestError("That page of the history could not be read.")

    entries, after = History.organization_entries_page(org_id, before=before or None)
    body: Dict[str, Any] = {
        # Only the entry's own fields are recased: its subject and detail are served as stored,
        # as the market's history serves them.
        "entries": [
            {**convert_keys_to_camel_case({k: v for k, v in entry.items()
                                           if k not in ("subject", "detail")}),
             "subject": entry.get("subject") or {}, "detail": entry.get("detail")}
            for entry in entries
        ],
        "next": after,
    }
    if not before:
        body["rowLabels"] = {row.id: row.label for row in Actions.ACTIONS.values()}
    return body


# ── The organization's default table (E39/F02/S01) ───────────────────────────────────────────
#
# The rows it sets for the markets it will hold, ``default_permissions`` on its document: row id to
# ``{role}``. A market created in it copies them (``api.markets.create_market``); a change reaches
# only the markets created after it. Its owner and its admins change it; its members read it.

DEFAULT_PERMISSIONS = "default_permissions"
NOT_THE_DEFAULTS_TO_CHANGE = (
    "Only the organization's owner or its admins may change its default permissions."
)
NO_SUCH_DEFAULT_ROW = "The default table has no such row."


def _default_to_change(org_id: str, requesting_user_email: str) -> Dict[str, Any]:
    """The organization whose default its owner or one of its admins is changing, or the refusal:
    404 for one nobody has, 403 for anyone else, its members included."""
    org = organizations_collection.find_one(live({"id": org_id}))
    if not org:
        raise NotFoundError("Organization not found")
    requesting_user = UsersApi.get_user(requesting_user_email)
    if not requesting_user or _role_in(org, requesting_user.id) not in ("owner", "admin"):
        raise ForbiddenError(NOT_THE_DEFAULTS_TO_CHANGE)
    return org


def _default_row(action_id: Any) -> Actions.Action:
    """The row of the default being changed: one the table has, and not fixed, as a market's."""
    row = Actions.ACTIONS.get(action_id) if isinstance(action_id, str) else None
    if row is None:
        raise BadRequestError(NO_SUCH_DEFAULT_ROW)
    if row.fixed:
        raise BadRequestError(Actions.fixed_row_refusal(row))
    return row


def _record_default(
    org_id: str, requesting_user_email: str, kind: str, subject: Dict[str, Any],
    detail: Dict[str, Any],
) -> None:
    History.record_for_organization(
        org_id, requesting_user_email, History.CHANGE_THE_DEFAULT, kind=kind, subject=subject,
        detail=detail,
    )


def set_default_permission(
    org_id: str, action_id: Any, role: Any, requesting_user_email: str,
) -> List[Dict[str, Any]]:
    """Set the role a row of the organization's default asks, as its owner or an admin.

    Setting the role the row already asks stores and records nothing. Returns the default table.
    """
    org = _default_to_change(org_id, requesting_user_email)
    row = _default_row(action_id)
    if not isinstance(role, str) or role not in {r.value for r in MarketRole}:
        raise BadRequestError(Actions.NOT_A_ROLE)

    stored = org.get(DEFAULT_PERMISSIONS)
    rows = Actions.organization_rows(stored)
    before = Actions.row_state(row, rows.get(row.id))
    if before["role"] == role:
        return Actions.default_table(stored)
    # Mongo cannot set a key inside a stored null or string, so a field that is not a map, which
    # is read as no rows set, is replaced by one holding this row.
    write = ({f"{DEFAULT_PERMISSIONS}.{row.id}": {"role": role}}
             if isinstance(stored, dict) or DEFAULT_PERMISSIONS not in org
             else {DEFAULT_PERMISSIONS: {row.id: {"role": role}}})
    if organizations_collection.update_one(live({"id": org_id}), {"$set": write}).matched_count == 0:
        raise NotFoundError("Organization not found")
    after = {"role": role, "source": Actions.FROM_ORGANIZATION}
    _record_default(org_id, requesting_user_email, History.PERMISSION_SET, {"action": row.id},
                    {"before": before, "after": after})
    kept = dict(stored) if isinstance(stored, dict) else {}
    return Actions.default_table({**kept, row.id: {"role": role}})


def reset_default_permission(
    org_id: str, action_id: Any, requesting_user_email: str,
) -> List[Dict[str, Any]]:
    """Return a row of the organization's default to its built-in default, as its owner or an
    admin. A row it does not set records nothing. Returns the default table."""
    org = _default_to_change(org_id, requesting_user_email)
    row = _default_row(action_id)
    stored = org.get(DEFAULT_PERMISSIONS)
    rows = Actions.organization_rows(stored)
    if row.id not in rows:
        return Actions.default_table(stored)
    if organizations_collection.update_one(
            live({"id": org_id}),
            {"$unset": {f"{DEFAULT_PERMISSIONS}.{row.id}": ""}}).matched_count == 0:
        raise NotFoundError("Organization not found")
    _record_default(org_id, requesting_user_email, History.PERMISSION_RESET, {"action": row.id}, {
        "before": Actions.row_state(row, rows.get(row.id)), "after": Actions.row_state(row, None),
    })
    return Actions.default_table({k: v for k, v in stored.items() if k != row.id})


def reset_default_permissions(org_id: str, requesting_user_email: str) -> List[Dict[str, Any]]:
    """Return every row of the organization's default to its built-in default, as its owner or an
    admin: one write and one entry, as a market's whole table is reset. Returns the default table.

    Exactly the rows it reads are unset, so a row this build cannot read stays, as a market's does.
    """
    org = _default_to_change(org_id, requesting_user_email)
    stored = org.get(DEFAULT_PERMISSIONS)
    rows = Actions.organization_rows(stored)
    if not rows:
        return Actions.default_table(stored)
    held = [row for row in Actions.ACTIONS.values() if row.id in rows]
    if organizations_collection.update_one(live({"id": org_id}), {"$unset": {
        f"{DEFAULT_PERMISSIONS}.{row.id}": "" for row in held
    }}).matched_count == 0:
        raise NotFoundError("Organization not found")
    _record_default(org_id, requesting_user_email, History.PERMISSION_TABLE_RESET, {}, {
        "before": {row.id: Actions.row_state(row, rows.get(row.id)) for row in held},
        "after": {row.id: Actions.row_state(row, None) for row in held},
    })
    return Actions.default_table({k: v for k, v in stored.items() if k not in rows})


def get_default_permission_history(org_id: str, requesting_user_email: str) -> List[Dict[str, Any]]:
    """Every change to the organization's default, newest first: who, when, the row, and its role
    before and after. Read by its owner, its admins and its members, as its history is."""
    _readable(org_id, requesting_user_email)
    return [convert_keys_to_camel_case(entry)
            for entry in History.default_permission_entries(org_id)]


# ── Deleting an organization is safe (E20/F04/S01) ───────────────────────────────────────────
#
# Owner-only was the AUTHORITY rule and stays. This is the SAFETY rule it never had: deleting an
# organization used to set every one of its markets to belong to nothing, which is a state the
# create endpoint refuses to produce - `POST /markets` rejects a payload with no organization -
# and which made those markets invisible to everyone who reached them through it.
#
# The partition is by phase, and it lives HERE rather than in the transition guard registry: that
# registry is validated against the transition table and is for transitions, and this is not one.

# A market in any of these is mid-lifecycle: somebody is applying, being reviewed, being placed,
# or trading today. Deleting the organization under it destroys work in progress, so it refuses.
BLOCKING_PHASES: frozenset[str] = frozenset({
    MarketPhase.APPLICATIONS.value,
    MarketPhase.ASSIGNMENT.value,
    MarketPhase.OFFERS.value,
    MarketPhase.MARKET_DAYS.value,
})


def _market_summary(document: Dict[str, Any]) -> Dict[str, Any]:
    """What this market is, in the terms the confirmation has to say out loud.

    A COUNT of markets does not let an organizer decide. The name, the phase, whether it ran and
    how many placements it holds are what tell a forgotten draft apart from the record of a market
    that actually happened - and the slug is the public URL that stops resolving.
    """
    phase = phase_from_market_document(document)
    assignment = document.get(market_doc_key("assignment_object")) or {}
    placements = assignment.get(market_doc_key("vendor_assignments")) or []
    name = document.get("name") or ""
    # Whether it ran is the phase record's to say (E26/F06/S03). Placements were read as proof,
    # and they are not: a market can be assigned and archived without ever being published.
    ran = (
        phase == MarketPhase.ARCHIVED
        and PhaseRecord.phases_reached(document, AttendanceApi.market_has_attendance).ran
    )
    return {
        "id": document.get("id"),
        "name": name,
        "phase": phase.value,
        "phase_label": phase_label(phase, intake_mode_from_market_document(document)),
        "ran": ran,
        "placements": len(placements),
        # Its vendor page is the one URL deleting it takes off the air that anyone was given: an
        # archived market keeps it as the record only if it ran (E26/F06/S02, ADR 0022), as the
        # rail shares it.
        "public_slug": (document.get("slug") or market_name_slug(name)) if ran else None,
    }


def organization_deletion_preview(org_id: str, requesting_user_email: str) -> Dict[str, Any]:
    """What deleting this organization would destroy, and what would refuse it.

    Read-only, and the confirmation dialog's whole content. It is a separate call rather than a
    field on the organization because it counts placements across every market the organization
    holds, which no list of organizations should pay for.
    """
    org = organizations_collection.find_one(live({"id": org_id}))
    if not org:
        raise NotFoundError("Organization not found")

    _owner_asks(org, requesting_user_email, "Only organization owner can delete organization")

    summaries = [
        _market_summary(document)
        for document in markets_collection.find(live(market_doc_filter("organization_id", org_id)))
    ]
    blocking = [m for m in summaries if m["phase"] in BLOCKING_PHASES]
    doomed = [m for m in summaries if m["phase"] not in BLOCKING_PHASES]

    return {
        "organization_id": org_id,
        "organization_name": org.get("name"),
        "can_delete": not blocking,
        "blocking_markets": blocking,
        "markets_to_delete": doomed,
    }


class OrganizationHasLiveMarkets(ConflictError):
    """Deletion refused: the organization holds markets that are mid-lifecycle. A 409.

    Carries them, because "you cannot delete this" without saying which markets is a refusal an
    organizer can only answer by guessing.
    """

    def __init__(self, blocking: List[Dict[str, Any]]):
        self.blocking = blocking
        names = ", ".join(f"{m['name']} ({m['phase_label']})" for m in blocking)
        super().__init__(
            f"This organization still holds {len(blocking)} market"
            f"{'' if len(blocking) == 1 else 's'} that {'is' if len(blocking) == 1 else 'are'} "
            f"under way: {names}. Archive or delete them first."
        )

    def body(self) -> Dict[str, Any]:
        return convert_keys_to_camel_case({
            "error": "organization_has_live_markets",
            "message": self.message,
            "blocking_markets": self.blocking,
        })


def delete_organization(org_id: str, requesting_user_email: str) -> DeleteResult:
    """Delete an organization, and the drafts and archived markets it holds. Only owner can delete.

    **No market is ever left belonging to nothing.** The update that set `organizationId` to null
    is gone outright rather than kept as a fallback: a fallback would preserve the exact state this
    exists to prevent.

    The organization's tombstone goes first, then each of its markets', and only then is anything
    destroyed (``tombstone``). A deletion cut at any step is resumed by the same request sent again:
    the organization is read whatever its state, so the retry finds the tombstone and goes on with
    its trail id, and the trail holds one entry, describing the markets as they stood.
    """
    org = organizations_collection.find_one({"id": org_id})
    if not org:
        raise NotFoundError("Organization not found")
    tombstone = tombstone_of(org)
    if tombstone is None:
        preview = organization_deletion_preview(org_id, requesting_user_email)
        if not preview["can_delete"]:
            raise OrganizationHasLiveMarkets(preview["blocking_markets"])
        tombstone = _mark_deleting(org_id, new_tombstone(requesting_user_email))
    else:
        _owner_asks(org, requesting_user_email, "Only organization owner can delete organization")
    trail_id = tombstone["trail_id"]

    # The trail is written BEFORE anything is destroyed, and is allowed to fail the whole
    # operation: an organization deleted with no record of what went with it is the thing this
    # story added a trail for. Written once: a retry that finds it has nothing left to decide.
    if not DeletionTrail.is_recorded(trail_id):
        taken = _take_its_markets(org_id, trail_id, tombstone)
        DeletionTrail.record_organization_deletion(
            org, taken, tombstone.get("by") or requesting_user_email, trail_id)

    for market in markets_collection.find(market_doc_filter("organization_id", org_id), {"id": 1}):
        MarketDeletion.delete_market_and_records(markets_collection, market["id"])

    # Its own history and its invitations go with it, as each market's go with the market; the
    # trail above is what outlives it.
    History.delete_for_organization(org_id)
    Invitations.delete_for_organization(org_id)

    return organizations_collection.delete_one({"id": org_id})


def _owner_asks(org: Dict[str, Any], requesting_user_email: str, refusal: str) -> None:
    """Refuse anyone but the organization's owner."""
    requesting_user = UsersApi.get_user(requesting_user_email)
    if not requesting_user:
        raise ForbiddenError("User not found")
    if _role_in(org, requesting_user.id) != OrganizationRole.OWNER:
        raise ForbiddenError(refusal)


def _mark_deleting(org_id: str, tombstone: Dict[str, Any]) -> Dict[str, Any]:
    """Set the organization's tombstone by one write held on its being live; answers the tombstone
    it carries now, this one or the one a deletion racing this set first."""
    if organizations_collection.update_one(
            live({"id": org_id}), {"$set": {DELETING: tombstone}}).matched_count:
        return tombstone
    found = tombstone_of(organizations_collection.find_one({"id": org_id}))
    if found is None:
        raise NotFoundError("Organization not found")
    return found


def _take_its_markets(
    org_id: str, trail_id: str, tombstone: Dict[str, Any],
) -> List[Dict[str, Any]]:
    """Give each of the organization's live markets its tombstone, each by one write held on the
    phase the preview judged deletable, then judge every market again as it now stands, and answer
    them described for the trail.

    A market that entered a blocking phase between the preview and its tombstone (a draft's first
    import takes it into Review) is not taken: every tombstone of this deletion, the
    organization's included, is taken away again and the deletion refused, naming it. A market
    another deletion is taking (its own Delete) is not judged: it is going already. A live market
    the judgment finds in a phase that keeps no deletion back was created into the organization
    since its markets were read (a creation stores its market before it asks the organization to
    list it), and is taken as the others were.
    """
    for document in markets_collection.find(live(market_doc_filter("organization_id", org_id))):
        _taken(document, tombstone)

    summaries, blocking = [], []
    for found in markets_collection.find(market_doc_filter("organization_id", org_id)):
        document = _taken(found, tombstone)
        if document is None:
            continue
        summary = _market_summary(document)
        summaries.append(summary)
        held = tombstone_of(document)
        if held is None or (held["trail_id"] == trail_id and summary["phase"] in BLOCKING_PHASES):
            blocking.append(summary)
    if blocking:
        markets_collection.update_many(
            {**market_doc_filter("organization_id", org_id), f"{DELETING}.trail_id": trail_id},
            {"$unset": {DELETING: ""}})
        organizations_collection.update_one(
            {"id": org_id, f"{DELETING}.trail_id": trail_id}, {"$unset": {DELETING: ""}})
        raise OrganizationHasLiveMarkets(blocking)
    return summaries


def _taken(
    document: Optional[Dict[str, Any]], tombstone: Dict[str, Any],
) -> Optional[Dict[str, Any]]:
    """The market ``document`` was read from, given ``tombstone`` while it is live in a phase that
    keeps no deletion back, by one write held on that phase: answered as it stands after, with the
    tombstone it carries, or None once it is gone. One whose phase moved under the write is read
    again and judged as it then stands."""
    while (document is not None and tombstone_of(document) is None
           and _market_summary(document)["phase"] not in BLOCKING_PHASES):
        held = MarketDeletion.mark_deleting(
            markets_collection, document, tombstone, holding_phase=True)
        if held is not None:
            return {**document, DELETING: held}
        document = markets_collection.find_one({"id": document["id"]})
    return document


def remove_org_user(org_id: str, user_id: str, requesting_user_email: str) -> None:
    """Take someone's place in the organization: the owner removes anyone but themselves, an
    admin a member (``organization_people``). Someone already gone is a 404 saying so, which
    Manage organization reads as done."""
    OrganizationPeople.remove(org_id, user_id, requesting_user_email)


def change_org_place(org_id: str, user_id: str, place: Any, requesting_user_email: str) -> None:
    """Make an admin a member or a member an admin, as the organization's owner
    (``organization_people``). Setting the place held writes nothing."""
    OrganizationPeople.change_place(org_id, user_id, place, requesting_user_email)


def transfer_org_ownership(org_id: str, current_owner_email: str, new_owner_email: str) -> None:
    """Transfer the organization's ownership to one of its admins or members, as its owner, who
    stays on it as an admin: one write (``organization_people``)."""
    OrganizationPeople.transfer(org_id, current_owner_email, new_owner_email)


# ── Its invitations (T538, ADR 0047) ─────────────────────────────────────────────────────────

#: Said to anyone but the organization's owner and its admins who reads or withdraws its
#: invitations: nobody else may invite to it.
ITS_INVITATIONS_ARE_THE_OWNERS_AND_ADMINS = (
    "Only the organization's owner and its admins see its invitations.")

#: The action an invitation to each place is recorded under, as adding to it is.
_PLACE_ACTION = {
    OrganizationPeople.ADMIN: History.MANAGE_ORGANIZATION_ADMINS,
    OrganizationPeople.MEMBER: History.MANAGE_ORGANIZATION_MEMBERS,
}


def _people_and_requester(
    org_id: str, requesting_user_email: str,
) -> Tuple[Dict[str, Any], Dict[str, str], Any]:
    """The live organization, its people as one map, and the account asking: 404 for an
    organization nobody has, 403 for an address with no account."""
    org = organizations_collection.find_one(live({"id": org_id}))
    if not org:
        raise NotFoundError("Organization not found")
    requester = UsersApi.get_user(requesting_user_email)
    if not requester:
        raise ForbiddenError("User not found")
    return org, organization_people_of(org), requester


def _refused_unless_it_invites(people: Dict[str, str], requester: Any) -> None:
    """Refuse, in one sentence, anyone who may invite to no place: all but its owner and admins."""
    if people.get(requester.id) not in (OrganizationPeople.OWNER, OrganizationPeople.ADMIN):
        raise ForbiddenError(ITS_INVITATIONS_ARE_THE_OWNERS_AND_ADMINS)


def _kept_only_while_live(org_id: str) -> None:
    """Called after an invitation is written: raises 404 when the organization is gone, or a
    deletion that nothing takes back now is taking it, having deleted its invitations again.

    A deletion sets its tombstone, then writes its trail, and only then deletes the invitations, so
    an invitation written after an invite read the organization live may land after that sweep.
    Seen live, or carrying a tombstone whose trail is not written yet, the sweep comes after this
    write, or the deletion is refused and the organization lives on with it."""
    now = organizations_collection.find_one({"id": org_id})
    held = tombstone_of(now) if now is not None else None
    if now is not None and (held is None or not DeletionTrail.is_recorded(held["trail_id"])):
        return
    Invitations.delete_for_organization(org_id)
    raise NotFoundError("Organization not found")


def invite_to_organization(
    org_id: str, address: str, place: str, requesting_user_email: str,
) -> Tuple[Dict[str, Any], bool]:
    """Invite ``address``, a normalized address, to ``place``, ``"admin"`` or ``"member"``, in the
    organization: the invitation as its owner and admins read it, and whether its email was sent.

    Asks what adding to that place asks (``OrganizationPeople.AUTHORITY``): its owner invites an
    admin or a member, an admin a member. The answer depends only on the address typed, the place,
    the inviter and the time: both limits are counted before the account is looked up, and an
    address with an account and one without are sent the same email and recorded alike, the
    entry's subject the address alone. Only an address whose account already holds a place in it is
    refused, saying which (``OrganizationPeople.already_placed``).

    Gives nothing: the organization's people are not written, and the invitation waits in
    ``invitations`` until someone signed in with the address accepts it.

    Raises:
        Invitations.TooManyInvitations: either limit refused it.
    """
    org, people, inviter = _people_and_requester(org_id, requesting_user_email)
    OrganizationPeople.may(people, OrganizationPeople.INVITED_TO[place], inviter.id)

    at = Invitations.now()
    Invitations.count(inviter.id, address, at)

    person = UsersApi.get_user(address)
    held = people.get(person.id) if person is not None else None
    if held:
        raise BadRequestError(OrganizationPeople.already_placed(address, place, held))

    invitation = Invitations.invite(
        Invitations.ORGANIZATION, org_id, address, place, inviter.id, inviter.email, at)
    _kept_only_while_live(org_id)
    History.record_for_organization(
        org_id, requesting_user_email, _PLACE_ACTION[place], kind=History.INVITED,
        subject={"email": address}, detail={"role": place})
    emailed = Email.send_invitation_email(
        address, inviter.email, org.get("name") or "", Invitations.ORGANIZATION, place,
        Invitations.ends_at(invitation))
    return Invitations.served(invitation), emailed


def organization_invitations(org_id: str, requesting_user_email: str) -> List[Dict[str, Any]]:
    """The invitations waiting on the organization, to either place, newest first, for its owner
    and its admins; anyone else is refused."""
    _org, people, requester = _people_and_requester(org_id, requesting_user_email)
    _refused_unless_it_invites(people, requester)
    return [Invitations.served(invitation)
            for invitation in Invitations.waiting_for(Invitations.ORGANIZATION, org_id)]


def withdraw_organization_invitation(
    org_id: str, invitation_id: str, requesting_user_email: str,
) -> None:
    """Withdraw a waiting invitation, as whoever may invite to its place: its owner either, an
    admin a member's.

    Anyone but its owner and its admins is refused first, in one sentence, whether or not the
    invitation waits. One that has already ended is a 404 saying so, written and recorded as
    nothing. One sent again to another place between the
    read and the delete is left, and answers 409: the withdrawal asked about the place it read.
    """
    _org, people, requester = _people_and_requester(org_id, requesting_user_email)
    _refused_unless_it_invites(people, requester)

    invitation = Invitations.waiting(Invitations.ORGANIZATION, org_id, invitation_id)
    if invitation is None:
        raise NotFoundError(Invitations.ALREADY_ENDED)
    place = invitation["role"]
    OrganizationPeople.may(people, OrganizationPeople.INVITED_TO[place], requester.id)

    if not Invitations.withdraw(invitation):
        if Invitations.waiting(Invitations.ORGANIZATION, org_id, invitation_id) is None:
            raise NotFoundError(Invitations.ALREADY_ENDED)
        raise ConflictError(Invitations.CHANGED_MEANWHILE)
    History.record_for_organization(
        org_id, requesting_user_email, _PLACE_ACTION[place], kind=History.INVITATION_WITHDRAWN,
        subject={"email": invitation["email"]}, detail={"role": place})


def live_organization_names(org_ids: Iterable[str]) -> Dict[str, str]:
    """The names of the live organizations among ``org_ids``, by id, in one read: the
    organizations an invitee's waiting invitations are to. One gone or being deleted is not among
    them."""
    wanted = sorted(set(org_ids))
    if not wanted:
        return {}
    return {doc["id"]: doc.get("name") or "" for doc in organizations_collection.find(
        live({"id": {"$in": wanted}}), {"_id": 0, "id": 1, "name": 1})}


def decline_organization_invitation(invitation: Dict[str, Any], invitee_address: str) -> None:
    """End an invitation to an organization, as the person it was sent to, and record that they
    declined, under the action its place is added by, its actor their address. Nothing of them is
    written to the organization.

    Raises:
        Invitations.InvitationEnded: the organization is gone, or the invitation ended meanwhile.
    """
    org_id = invitation["target_id"]
    if organizations_collection.find_one(live({"id": org_id}), {"_id": 1}) is None:
        Invitations.end(invitation)
        raise Invitations.InvitationEnded()
    if not Invitations.end(invitation):
        raise Invitations.InvitationEnded()
    place = invitation["role"]
    History.record_for_organization(
        org_id, invitee_address, _PLACE_ACTION[place], kind=History.INVITATION_DECLINED,
        subject={"email": invitee_address}, detail={"role": place})
