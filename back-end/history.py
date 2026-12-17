"""Single owner of the ``history`` collection: every change on a market, who made it, and when.

**One history for every change** (E40, ADR 0017). It began as the placement history, which kept
placements only; Daniel widened it ("every change is logged", Q23), so every write that changes a
market, its applications or its vendors records here, after its change has landed (E40/F01/S02;
``tests/test_every_write_records.py`` sends each), and Assignment history is this history narrowed
to the ``assign`` action. What is state stays where it is - an application's verdict, the market's
``phaseHistory`` - and its changes are recorded here as well. The deletion trail (``deletion_trail.py``) stays apart, because it
must outlive what it describes and this history is deleted with its market.

**An organization's own changes are recorded here too** (E40/F02/S01): its people, its name,
ownership transferred, a market created in it or deleted, and its floorplan templates, each an entry keyed by ``organization_id`` in
place of ``market_id``, read in Manage organization and deleted with the organization; and every
change to its default rows (E39/F02/S01).

**An entry says what happened, never a sentence**: the ``E39`` action it was
(``api.market_actions``, so the verb that asked "may this person" is the one recorded), a finer
kind where one action covers several changes, the vendors it is about, whatever else it is about,
and a structured detail. The wording belongs to whichever surface shows it
(``front-end/src/utils/marketHistory.ts`` and its ``historyReaders/``, for every list of it) and must be changeable without a migration - the same rule
``placement_reasons`` follows.

**A change records under the row it asked** (T105-9, ADR 0038): a market's entry is written
through the asking its write's check returned (``Actions.Asked.record``), or, for the few records
no request asks, through ``unasked``, each caller with its reason. ``_record`` is private, so no
entry can name a row passed by hand beside a check made elsewhere; an applicant's own change, which
no row asks, is ``record_applicant``'s.

**A run is one entry**, not none and not one per placement. Omitting runs would leave the history
lying by omission, because a placement that changed between two hand edits would have no
explanation. One entry per placement would drown the hand edits under machine rows, and the hand
edits are the entries anyone actually reads.

**Deliberate, not incidental:** recording *who* attaches an organizer's identity to a market that
may be exported, shared, or handed to a successor organizer. That was weighed and accepted for the
placements (readable-journey ticket 08) and widened to every change on Daniel's word (Q23).

Storage contract: documents are persisted snake_case with the market foreign key ``market_id``,
matching ``applications`` rather than ``markets`` - or, for an organization's own change,
``organization_id`` - and, like applications, every reader and writer goes through this module.
A market's history is deleted with the market, and an organization's with the organization.
"""
import logging
import uuid
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple, Union

from api.market_actions import ASSIGN, CHANGE_THE_TABLE, Action, Asked
from db_config import get_database
from utils.email_address import normalized_email

logger = logging.getLogger(__name__)

HISTORY_COLLECTION = "history"
MARKET_ID_FIELD = "market_id"
ORGANIZATION_ID_FIELD = "organization_id"
# The placement history's old collection, read beside ``history`` until every database has run
# ``migrations/migrate_placement_history.py``; a later release removes it (ADR 0017).
LEGACY_PLACEMENT_COLLECTION = "placement_history"

#: The connected app a request runs for, as ``{"app", "connection"}``: set by ``app.a_request_loader``
#: while a tool's in-process request signs its account in, cleared by ``connected_apps.in_process``
#: when that request ends. Every entry written while it is set says so in ``via`` (T847).
connected_app: ContextVar[Optional[Dict[str, str]]] = ContextVar("history_connected_app", default=None)

db = get_database()
history_collection = db[HISTORY_COLLECTION]
legacy_placement_collection = db[LEGACY_PLACEMENT_COLLECTION]

# What a change was, where one action covers several: kinds rather than a message, as for the
# placements below, so a surface words them. ``docs/implementation/data/history.md`` lists each
# with its subject and detail.
# One block per group of the actions table, in its order; a new kind ends its action's group.

# Market Setup
RENAMED = "renamed"
PLAN = "plan"
PRICING = "pricing"
FLOORPLAN = "floorplan"
FLOORPLAN_IMAGE_DELETED = "floorplan_image_deleted"
#: A layout taken with its location by the plan write (T257).
FLOORPLAN_REMOVED = "floorplan_removed"
#: The market's table types replaced (T257).
TABLE_TYPES = "table_types"
FORM = "form"
REVIEW_HIGHLIGHTS = "review_highlights"
REJECTION_RULES = "rejection_rules"

# Applications
IMPORTED = "imported"
STARTED = "started"
VERDICT = "verdict"
VERDICTS = "verdicts"
#: A verdict, or a follow-up, taken back by its giver within the window (E38/F10/S01); and a
#: selection's, one entry.
VERDICT_UNDONE = "verdict_undone"
VERDICTS_UNDONE = "verdicts_undone"
FOLLOW_UP_OWNER = "follow_up_owner"
# Who reviews which application (E38/F07, ADR 0020): the reviewers chosen, and applications dealt
# to them - by a change of reviewers, or as they arrive - each under the action that dealt them.
REVIEWERS = "reviewers"
DEALT = "dealt"

# Lifecycle: its writes record no kind.

# Vendors
NOTE = "note"
REQUEST_HANDLED = "request_handled"
#: An organizer kept their update of a vendor's answer over what the vendor wrote since.
KEPT = "kept"
#: A member offered as a possible match was declined for a vendor (E46/F01/S05). Confirming one is
#: the ordinary update of the vendor's answer, recorded as every update is.
DISCORD_MATCH_DECLINED = "discord_match_declined"

# Assignment; its placement kinds are with the placements, below
RULES = "rules"
OWED_TAKEN_BACK = "owed_taken_back"
#: A run left a vendor without a table on a day whose amount an Admin set, so the amount went with
#: the day (Daniel's choice, T335); also an amount a seating, or the owed day's migration, found
#: already hidden on a day not held.
OWED_DROPPED = "owed_dropped"

# Payments
OWED_SET = "owed_set"
OWED_CALCULATED = "owed_calculated"
REFUND_RECORDED = "refund_recorded"
PAYMENT_EDITED = "payment_edited"
PAYMENT_REMOVED = "payment_removed"

# The door
CHECKED_IN = "checked_in"
CHECK_IN_UNDONE = "check_in_undone"
#: A vendor recorded as having left, and that taken back (T496); the check-in stands through both.
CHECKED_OUT = "checked_out"
CHECK_OUT_UNDONE = "check_out_undone"
#: The market's self check-in switch turned on or off: whether vendors check themselves in and out.
SELF_CHECK_IN_SET = "self_check_in_set"
#: A new door code, which ends the one before it; the code itself is never recorded.
DOOR_CODE_MADE = "door_code_made"

# Discord
DISCORD_CONNECTED = "discord_connected"
DISCORD_SETTINGS = "discord"
DISCORD_DISCONNECTED = "discord_disconnected"
#: "Check Discord" read who is in the server (E46/F01/S03): one entry a check, as a run is.
DISCORD_CHECKED = "discord_checked"
#: "Give roles" gave the market's role to the assigned vendors in the server (E46/F01/S04): one
#: entry a run.
DISCORD_ROLES_GIVEN = "discord_roles_given"

# The public map
#: The Public map card's settings changed (T422): whether it is on, and which questions it shows.
PUBLIC_MAP = "public_map"

# People
ROLE_GIVEN = "role_given"
ROLE_CHANGED = "role_changed"
ROLE_TAKEN = "role_taken"
PERMISSION_SET = "permission_set"
PERMISSION_RESET = "permission_reset"
PERMISSION_TABLE_RESET = "permission_table_reset"
#: A market's table replaced by its organization's default as it is now (E39/F02/S01).
PERMISSION_TABLE_COPIED = "permission_table_copied"
#: The market's ownership transferred by its Owner to someone with access, who becomes its Owner
#: while the old Owner stays on it as an Admin (T283).
HANDED_ON = "handed_on"
#: An address invited to a role (T538, ``invitations``), recorded under the row that gives the role;
#: its subject is the address alone, whether or not it has an account.
INVITED = "invited"
#: An invitation withdrawn while it waited, under the row that gives its role.
INVITATION_WITHDRAWN = "invitation_withdrawn"
#: An invitation declined by the person it was sent to, its actor their address.
INVITATION_DECLINED = "invitation_declined"

# The organization's own: its verbs and its template kinds are with its changes, below.

# The applicant's own
#: The one verb no row of the table asks: an applicant submitting or editing their own
#: application, whose sign-in is the check.
APPLY = "apply"
SUBMITTED = "submitted"
EDITED = "edited"

# An operator's own
#: The action an application ``migrations/migrate_application_status.py`` found waiting for the
#: deal is marked for it under (T277 ticket 02), with no actor: no row of the table asked it, so
#: the deal that takes the mark records it under this, and the Applications group reads it.
REVIEW_STATE_MIGRATED = "review_state_migrated"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


#: Part of an entry, given as it is or as a builder: a callable with no arguments, run inside
#: ``_record``'s guard.
Part = Union[Dict[str, Any], None, Callable[[], Optional[Dict[str, Any]]]]


def _record(
    market_id: str, actor: Optional[str], action: Union[Action, str], *,
    kind: Optional[str] = None, vendors: Iterable[str] = (), subject: Part = None, detail: Part,
    at: Optional[str] = None,
) -> None:
    """Write one entry. Never raises: a history that can break a change is worse than no history.

    Private (T105-9, ADR 0038): a change records through the asking its check returned
    (``Actions.Asked.record``) or through ``unasked``, never by naming a row here, and
    ``tests/test_only_an_asking_writes_a_markets_history.py`` fails any other module that calls it.

    The entry is at ``at``, the time the change landed, or now when it is not given. Only an
    Admin's amount owed recorded after a write that dropped it gives one (T335): the amount was
    set when its owner wrote it, before the drop's own entry, and the history reads newest first.

    ``action`` is the table's row the change asked, or ``APPLY`` for what an applicant's own save
    did beyond their answers (the deal of their application, E38/F07/S03).

    The write that matters has already happened by the time this is called - the seat is taken,
    and check-in will read it. Failing the request because the *record* of it could not be saved
    would tell the organizer their change did not land when it did. So the subject and the detail
    are given as builders wherever building them reads or computes anything, and are built here,
    under the same guard as the insert: a detail that raised before it got here would answer the
    change with a 500 after it landed as surely as a failed insert would.

    A detail that builds to None is a write that changed nothing, and records nothing.
    """
    _write({MARKET_ID_FIELD: market_id}, actor, action if isinstance(action, str) else action.id,
           kind, vendors, subject, detail, at=at)


@dataclass(frozen=True)
class UnaskedRecorder:
    """A recorder for a change no request asked its row of (``unasked``): it writes as ``_record``
    does, under ``row`` as ``actor``, and keeps why nothing asked it."""

    market_id: str
    actor: Optional[str]
    row: Union[Action, str]
    because: str

    def record(
        self, *, kind: Optional[str] = None, vendors: Iterable[str] = (), subject: Part = None,
        detail: Part, at: Optional[str] = None,
    ) -> None:
        _record(self.market_id, self.actor, self.row, kind=kind, vendors=vendors, subject=subject,
                detail=detail, at=at)


def unasked(
    market_id: str, actor: Optional[str], row: Union[Action, str], *, because: str,
) -> UnaskedRecorder:
    """The one door for a change on a market recorded under a row no request asked (T105-9): a
    record its request's asking cannot write (``Actions.Asked.record``), such as a vendor's own
    check-in, under the door's row with no actor. ``row`` is a row of the table, or as ``_record``
    takes it, a row's id or ``APPLY``: the deal of an arriving application is recorded under what
    the write it arrived by stored. ``because`` says why nothing asked it, a constant beside its
    caller. Only the functions ``tests/test_only_an_asking_writes_a_markets_history.py`` lists
    (``DOORS``) call it, each with its constant, and the records they make are listed with their
    reasons in ``tests/test_every_write_records.py`` (``UNASKED``)."""
    return UnaskedRecorder(market_id, actor, row, because)


#: What a helper that records for its caller's check takes (T105-9): the caller's asking, or the
#: unasked door's recorder. Both record under their row as their actor, and hold the two.
Recorder = Union[Asked, UnaskedRecorder]


def records_in(database: Any) -> bool:
    """Whether the history writes its entries into ``database``: for a script handed a database,
    which records through the history, to refuse one the history does not write."""
    return database[HISTORY_COLLECTION] == history_collection


def record_applicant(
    market_id: str, applicant: str, kind: str, application_id: str, detail: Part,
) -> None:
    """An applicant's own change to their application, with the applicant as its actor.

    No row of the table asks it - the applicant holds no role, and their sign-in is the check - so
    its action is the history's own ``apply``.
    """
    _write({MARKET_ID_FIELD: market_id}, applicant, APPLY, kind, [applicant],
           {"application_id": application_id}, detail)


def _built(part: Part) -> Optional[Dict[str, Any]]:
    return part() if callable(part) else part


def _write(
    owner: Dict[str, str], actor: Optional[str], action_id: str, kind: Optional[str],
    vendors: Iterable[str], subject: Part, detail: Part, entry_id: Optional[str] = None,
    at: Optional[str] = None,
) -> None:
    """Write one entry of the market or the organization ``owner`` names, by its key. Given an
    ``entry_id``, the entry is written once: it is stored under that id as its ``_id``, which the
    database holds unique, so a second write under it, even one at the same instant, adds none."""
    try:
        built = _built(detail)
        if built is None:
            return
        entry = {
            "id": entry_id or str(uuid.uuid4()),
            **owner,
            "actor": actor,
            "at": at or _now(),
            "action": action_id,
            "kind": kind,
            # Lowercased, because an address is a person and case is not part of who they are:
            # a vendor's entries are looked up by this list.
            "vendors": [normalized_email(email) for email in vendors if email],
            "subject": _built(subject) or {},
            "detail": built,
        }
        via = connected_app.get()
        if via:
            entry["via"] = dict(via)
        if entry_id is None:
            history_collection.insert_one(entry)
        else:
            history_collection.update_one({"_id": entry_id}, {"$setOnInsert": entry}, upsert=True)
    except Exception as e:
        # The error's type and the entry's ids, never its text: a driver's message can quote the
        # document it refused, and an entry holds answers and addresses.
        [(key, owner_id)] = owner.items()
        logger.warning("Could not record %s on %s %s: %s", kind or action_id,
                       "market" if key == MARKET_ID_FIELD else "organization", owner_id,
                       type(e).__name__)


def changes(before: Dict[str, Any], after: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """An entry's detail: the fields that differ, as they were and as they are, or None when
    nothing does - so a write that restates what is stored records nothing.

    Never a whole document: a field the write left as it was is in neither half.
    """
    changed = [key for key in {**before, **after} if before.get(key) != after.get(key)]
    if not changed:
        return None
    return {
        "before": {key: before.get(key) for key in changed},
        "after": {key: after.get(key) for key in changed},
    }


def delete_for_market(market_id: str) -> int:
    """Take a market's history with the market. Returns how many entries went.

    Its entries not yet moved out of ``placement_history`` go too, or the migration would carry
    them into the history of a market that no longer exists.
    """
    query = {MARKET_ID_FIELD: market_id}
    return (
        history_collection.delete_many(query).deleted_count
        + legacy_placement_collection.delete_many(query).deleted_count
    )


def _vendor_query(query: Dict[str, Any], vendor: Optional[str]) -> Dict[str, Any]:
    if vendor:
        query["vendors"] = normalized_email(vendor)
    return query


def _newest_first(entries: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return sorted(entries, key=lambda entry: entry.get("at") or "", reverse=True)


# --- Placements: the ``assign`` action's seat changes ----------------------------------------

# What happened to a seat. Kinds rather than a message, so a surface can word it, group it or
# filter by it without parsing prose.
PLACED = "placed"
FREED = "freed"
SWAPPED = "swapped"
ASSIGNED = "assigned"


def placement_subject(kind: str, detail: Dict[str, Any]) -> Dict[str, Any]:
    """The table-day a placement entry is about, read from its detail; a run is about the market.

    Shared with ``migrations/migrate_placement_history.py``, so an entry moved from the old trail
    names its subject exactly as one written since.
    """
    if kind == SWAPPED:
        tables = [seat.get("table_code") for seat in detail.get("seats") or []]
    elif kind in (PLACED, FREED):
        tables = [detail.get("table_code")]
    else:
        return {}
    return {"date": detail.get("date"), "table_codes": tables}


def _record_placement(
    recorder: Recorder, kind: str, vendors: List[str], detail: Dict[str, Any]
) -> None:
    """A seat change, through the asking of the Assignment row its write was let through on
    (``Actions.ASSIGN``): every writer of the assignment asks it, so the entry names no row of its
    own."""
    recorder.record(
        kind=kind, vendors=vendors, subject=lambda: placement_subject(kind, detail), detail=detail,
    )


def _after_results(detail: Dict[str, Any], after_results: bool) -> Dict[str, Any]:
    """``detail`` with ``after_results: true`` when the placement was written while results were
    published (T316), since that vendor's page had already told them where they sit. The key is
    absent otherwise, so every entry written before it reads as it always did."""
    return {**detail, "after_results": True} if after_results else detail


def _while_here(detail: Dict[str, Any], while_here: bool) -> Dict[str, Any]:
    """``detail`` with ``while_here: true`` when the free, move or swap was of a vendor who had
    checked in that day, made once the organizer was asked and said so (T318). The key is absent
    otherwise, so every entry written before it reads as it always did."""
    return {**detail, "while_here": True} if while_here else detail


def record_placed(
    recorder: Recorder, placement, left=None, *, after_results: bool = False,
    while_here: bool = False,
) -> None:
    """One vendor put in one seat by hand, and the seat they ``left`` on that date: ``before``,
    null when they had none. Entries older than ``before`` carry no such key."""
    _record_placement(recorder, PLACED, [placement.email], _while_here(_after_results({
        "date": placement.date,
        "table_code": placement.table_code,
        "table_choice": placement.table_choice,
        "before": {"table_code": left.table_code, "table_choice": left.table_choice}
        if left is not None else None,
    }, after_results), while_here))


def record_freed(
    recorder: Recorder, email: str, date: str, table_code: str, *,
    after_results: bool = False, while_here: bool = False,
) -> None:
    """One seat emptied. Recorded even though nobody was placed: it is what a vendor dropping out
    looks like, and the question "where did they go" is asked about exactly this."""
    _record_placement(recorder, FREED, [email], _while_here(_after_results(
        {"date": date, "table_code": table_code}, after_results), while_here))


def record_swapped(
    recorder: Recorder, date: str, first, second, *, after_results: bool = False,
    while_here: bool = False,
) -> None:
    """Two vendors traded seats - ONE entry, because it was one action."""
    _record_placement(recorder, SWAPPED, [first.email, second.email], _while_here(
        _after_results({
        "date": date,
        "seats": [
            {"email": first.email, "table_code": first.table_code},
            {"email": second.email, "table_code": second.table_code},
        ],
    }, after_results), while_here))


def record_assignment_run(
    recorder: Recorder, placements_written: int, pins_preserved: int
) -> None:
    """One entry for the whole run, naming who pressed it and what it touched."""
    _record_placement(recorder, ASSIGNED, [], {
        "placements_written": placements_written,
        "pins_preserved": pins_preserved,
    })


# --- Reading the whole history, a page at a time (E40/F01/S03) -------------------------------

#: How many entries one page holds: the newest, then as many again each time more are asked for.
#: Twenty-five, enough to fill the box a list stands in and more, so the next page is rarely waited
#: for. It was ten to keep the History section short in Manage market; the box does that now, since
#: its height is bounded whatever a page holds (T224).
PAGE_SIZE = 25

# Everything an entry holds but its storage keys: the market is the one asked for.
_ENTRY_PROJECTION = {"_id": 0, MARKET_ID_FIELD: 0}

# Newest first, and by id within one instant, so a page boundary between two entries written in
# the same instant neither loses nor repeats either. The lookup index on (market_id, at, id) is
# this order read backwards, so Mongo walks one page of index keys and stops.
_NEWEST_FIRST = [("at", -1), ("id", -1)]

_CURSOR_SEPARATOR = "|"


def _cursor(entry: Dict[str, Any]) -> str:
    return f"{entry.get('at') or ''}{_CURSOR_SEPARATOR}{entry.get('id') or ''}"


def parse_cursor(cursor: str) -> Optional[Tuple[str, str]]:
    """The entry a page starts after, as ``entries_page`` handed it out, or None when the text is
    not a cursor."""
    at, separator, entry_id = (cursor or "").rpartition(_CURSOR_SEPARATOR)
    if not separator or not at or not entry_id:
        return None
    return at, entry_id


def _sort_key(entry: Dict[str, Any]) -> Tuple[str, str]:
    return entry.get("at") or "", entry.get("id") or ""


def _page_query(
    market_id: str, before: Optional[Tuple[str, str]], actor: Optional[str],
    vendor: Optional[str], since: Optional[str], until: Optional[str],
) -> Dict[str, Any]:
    clauses: List[Dict[str, Any]] = [_vendor_query({MARKET_ID_FIELD: market_id}, vendor)]
    if actor:
        clauses.append({"actor": actor})
    if since:
        clauses.append({"at": {"$gte": since}})
    if until:
        clauses.append({"at": {"$lt": until}})
    if before:
        clauses.append(_before_clause(before))
    return clauses[0] if len(clauses) == 1 else {"$and": clauses}


def _before_clause(before: Tuple[str, str]) -> Dict[str, Any]:
    """The entries after the one ``before`` names, in the newest-first order."""
    at, entry_id = before
    return {"$or": [{"at": {"$lt": at}}, {"at": at, "id": {"$lt": entry_id}}]}


def entries_page(
    market_id: str, *, before: Optional[Union[str, Tuple[str, str]]] = None,
    limit: int = PAGE_SIZE, actor: Optional[str] = None, actions: Optional[List[str]] = None,
    kinds: Iterable[Tuple[str, str]] = (),
    vendor: Optional[str] = None, since: Optional[str] = None, until: Optional[str] = None,
    day: Optional[str] = None,
) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    """One page of the market's history, newest first, and the cursor to the page after it, or
    None when it is the last.

    Narrowed to one ``actor``, to entries whose action is one of ``actions`` (a group of the
    table) or whose action and kind are one of the ``kinds`` pairs beside them, to the entries
    naming one ``vendor``, to ``since <= at < until`` (instants in this module's ``at``
    format), which is when the change was made, and to one market ``day`` (``YYYY-MM-DD``), which
    is what the change is about: that day's entries and those about no one day, a run and the
    rules. Never more than ``PAGE_SIZE`` entries: a market's history has no limit, and its reader
    asks again for more.

    Until a database has run the move from ``placement_history``, its older placements are read
    beside the history, so the history does not seem to start where the migration has not run yet.
    An entry can be in both for a moment - the migration writes each one to ``history`` before it
    deletes it from the old collection, and a run can stop between the two - and is read once.
    """
    if isinstance(before, str):
        before = parse_cursor(before)
    limit = max(1, min(limit, PAGE_SIZE))
    query = _page_query(market_id, before, actor, vendor, since, until)
    wanted = limit + 1

    def page_of(collection, narrowed):
        return list(collection.find(narrowed, _ENTRY_PROJECTION).sort(_NEWEST_FIRST).limit(wanted))

    def on_the_day(narrowed, date_key):
        return {"$and": [narrowed, {date_key: {"$in": [day, None]}}]} if day else narrowed

    query_of_entries = on_the_day(query, "subject.date")
    if actions:
        named = [{"action": {"$in": actions}},
                 *({"action": action, "kind": kind} for action, kind in kinds)]
        narrowed = {"$and": [query_of_entries, named[0] if len(named) == 1 else {"$or": named}]}
    else:
        narrowed = query_of_entries
    entries = page_of(history_collection, narrowed)
    if actions is None or ASSIGN.id in actions:
        moved_ids = {entry.get("id") for entry in entries}
        # An unmoved placement has no subject: the day it is about is in its detail.
        for old in page_of(legacy_placement_collection, on_the_day(query, "detail.date")):
            if old.get("id") in moved_ids:
                continue
            old["action"] = ASSIGN.id
            old["subject"] = placement_subject(old.get("kind"), old.get("detail") or {})
            entries.append(old)
        entries.sort(key=_sort_key, reverse=True)
        entries = _once_each(entries)[:wanted]

    if len(entries) > limit:
        return entries[:limit], _cursor(entries[limit - 1])
    return entries, None


def _once_each(entries: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """An entry in both collections at once, as the migration can leave one, read once."""
    seen = set()
    once = []
    for entry in entries:
        if entry.get("id") in seen:
            continue
        seen.add(entry.get("id"))
        once.append(entry)
    return once


def _vendors_applications(entry: Dict[str, Any], ids: List[Any], vendor: str) -> Optional[set]:
    """The ids of ``vendor``'s applications among an entry's ``ids``: by the address its detail
    holds for each one (``addresses``, as a Discord check's does, since its ``vendors`` leaves out
    an application with no address), else by the place each id and vendor share in their lists.
    None when neither can say: a list of vendors shorter than its ids does not pair."""
    detail = entry.get("detail")
    addresses = detail.get("addresses") if isinstance(detail, dict) else None
    if isinstance(addresses, dict):
        return {app_id for app_id in ids if normalized_email(addresses.get(app_id) or "") == vendor}
    vendors = entry.get("vendors") or []
    if len(vendors) != len(ids):
        return None
    return {app_id for app_id, email in zip(ids, vendors) if email == vendor}


def _held_by(value: Any, ids: set, own: set) -> Any:
    """A part of an entry's detail, kept to the ``own`` applications when it is keyed by or lists
    the entry's applications (``ids``), else as it is: what names no application, such as a deal's
    cause or how many a check found in each state, is the entry's own."""
    if isinstance(value, dict) and value and set(value) <= ids:
        return {key: part for key, part in value.items() if key in own}
    if isinstance(value, list) and value and all(
            isinstance(part, str) and part in ids for part in value):
        return [part for part in value if part in own]
    return value


def vendors_own_part(entry: Dict[str, Any], vendor: str) -> Dict[str, Any]:
    """An entry as ``vendor``'s own history reads it: one about several vendors' applications (a
    selection's verdicts, a deal, a Discord check or a "Give roles" run), named by the
    ``application_ids`` of its subject, kept to the vendor's own application, its ``vendors`` to
    the vendor, and each part of its detail keyed by or listing the applications to theirs, with
    ``application_count``, how many the entry was about, so their line can still say how many
    others it decided with theirs.

    Any other entry is the vendor's whole: one about them alone, or one whose other vendor is part
    of their own change, as a swap names whom they traded seats with. So is one whose applications
    cannot be told apart (``_vendors_applications``), which the vendor's reader narrows itself."""
    subject = entry.get("subject")
    ids = subject.get("application_ids") if isinstance(subject, dict) else None
    if not isinstance(ids, list) or len(ids) < 2:
        return entry
    vendor = normalized_email(vendor)
    own = _vendors_applications(entry, ids, vendor)
    if own is None:
        return entry
    every = set(ids)
    detail = entry.get("detail")
    return {
        **entry,
        "vendors": [email for email in entry.get("vendors") or [] if email == vendor],
        "subject": {**subject, "application_ids": [app_id for app_id in ids if app_id in own]},
        "detail": {key: _held_by(part, every, own) for key, part in detail.items()}
        if isinstance(detail, dict) else detail,
        "application_count": len(ids),
    }


def actors(market_id: str) -> List[str]:
    """Who has changed something on this market, as an organizer: the people the history can be
    narrowed to. An applicant's own change is found by the vendor it names, and a check-in from
    the public page names nobody. The placements not yet moved out of ``placement_history`` are
    read too, as the pages read them, or their organizers could be read but not chosen."""
    found = {
        *history_collection.distinct(
            "actor", {MARKET_ID_FIELD: market_id, "action": {"$ne": APPLY}}),
        *legacy_placement_collection.distinct("actor", {MARKET_ID_FIELD: market_id}),
    }
    return sorted(actor for actor in found if actor)


# --- The table: a market owner's changes to who may do what (E39/F01/S03) -------------------

_PERMISSION_FIELDS = ("id", MARKET_ID_FIELD, "actor", "at", "action", "kind", "subject", "detail")


def permission_entries(market_id: str) -> List[Dict[str, Any]]:
    """This market's history narrowed to the changes to its table, newest first."""
    query = {MARKET_ID_FIELD: market_id, "action": CHANGE_THE_TABLE.id}
    projection = {"_id": 0, **{field: 1 for field in _PERMISSION_FIELDS}}
    return _newest_first(history_collection.find(query, projection))


# --- The organization's own changes (E40/F02/S01) ------------------------------------------
#
# An organization has no table of its own: who may change it is its owner's and its admins' rule
# (``api.organizations``). So its actions are the history's own verbs, one per kind of change, as
# ``apply`` is for an applicant; a market's are the table's rows. The kinds are the market's where
# the change is the same: a person given, changed or taken a role, a name changed, a row set.

#: Renaming the organization; its kind is ``renamed``, as a market's rename is.
CHANGE_ORGANIZATION = "change-organization"
#: An admin added, removed, or a member made one: ``role_given``, ``role_changed``, ``role_taken``;
#: and an invitation to be an admin sent, withdrawn or declined (T538): ``invited``,
#: ``invitation_withdrawn``, ``invitation_declined``. A place given by an invitation accepted is a
#: ``role_given`` or ``role_changed`` by the inviter, ``"by_invitation": True`` in its detail.
MANAGE_ORGANIZATION_ADMINS = "manage-organization-admins"
#: A member added or removed: ``role_given``, ``role_taken``; and an invitation to be a member, as
#: for an admin.
MANAGE_ORGANIZATION_MEMBERS = "manage-organization-members"
#: Ownership handed to someone else, one entry for the one act; no kind.
TRANSFER_ORGANIZATION = "transfer-organization"
#: A market created in the organization, which starts its own history empty; no kind.
CREATE_MARKET = "create-market"
#: A market of the organization deleted, by the table's own row: its history goes with it, so the
#: organization's keeps that it went; no kind.
DELETE_MARKET = "delete-market"
#: A floorplan template filed under the organization added, changed or removed.
MANAGE_FLOORPLAN_TEMPLATES = "manage-floorplan-templates"
TEMPLATE_ADDED = "template_added"
TEMPLATE_CHANGED = "template_changed"
TEMPLATE_REMOVED = "template_removed"
#: A template filed under another organization, or none, read in the one it left; and in the one
#: it was filed under, as arriving. Neither names the other organization.
TEMPLATE_MOVED_OUT = "template_moved_out"
TEMPLATE_MOVED_IN = "template_moved_in"
#: A row of the organization's default table set or reset, ``permission_set`` and
#: ``permission_reset``, or every row reset, ``permission_table_reset``, each with the subject and
#: detail a market's table records (E39/F02/S01).
CHANGE_THE_DEFAULT = "change-the-default"
#: The organization approved to create markets, or its approval revoked (T832, ADR 0052):
#: ``approved``, ``revoked``, ``{"via": ...}`` its detail. The actor is the person who redeemed an
#: approval link, for ``via`` ``link``, and nobody otherwise: the site admin is not named in an
#: organization's history, and neither is the bulk migration.
APPROVE_ORGANIZATION = "approve-organization"
APPROVED = "approved"
REVOKED = "revoked"


def record_for_organization(
    organization_id: str, actor: Optional[str], action_id: str, *, kind: Optional[str] = None,
    subject: Part = None, detail: Part, entry_id: Optional[str] = None,
) -> None:
    """Write one entry of an organization's own history. Never raises, as ``_record`` never does:
    the change it records has already landed. ``entry_id`` writes it once however often it is
    recorded: a market's deletion records under its trail id, so a retry adds no second entry."""
    _write({ORGANIZATION_ID_FIELD: organization_id}, actor, action_id, kind, (), subject, detail,
           entry_id)


def default_permission_entries(organization_id: str) -> List[Dict[str, Any]]:
    """This organization's history narrowed to the changes to its default table, newest first."""
    query = {ORGANIZATION_ID_FIELD: organization_id, "action": CHANGE_THE_DEFAULT}
    return _newest_first(history_collection.find(query, _ORGANIZATION_ENTRY_PROJECTION))


def delete_for_organization(organization_id: str) -> int:
    """Take an organization's own history with the organization. Returns how many entries went.

    Its markets' histories go with each market, as it is deleted; the deletion trail, which
    outlives both, records what went.
    """
    return history_collection.delete_many({ORGANIZATION_ID_FIELD: organization_id}).deleted_count


_ORGANIZATION_ENTRY_PROJECTION = {"_id": 0, ORGANIZATION_ID_FIELD: 0}


def organization_entries_page(
    organization_id: str, *, before: Optional[Union[str, Tuple[str, str]]] = None,
    limit: int = PAGE_SIZE,
) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    """One page of an organization's own history, newest first, and the cursor to the page after
    it, or None when it is the last: the market's paging, on the (organization_id, at, id) index."""
    if isinstance(before, str):
        before = parse_cursor(before)
    limit = max(1, min(limit, PAGE_SIZE))
    clauses: List[Dict[str, Any]] = [{ORGANIZATION_ID_FIELD: organization_id}]
    if before:
        clauses.append(_before_clause(before))
    query = clauses[0] if len(clauses) == 1 else {"$and": clauses}
    entries = list(history_collection.find(query, _ORGANIZATION_ENTRY_PROJECTION)
                   .sort(_NEWEST_FIRST).limit(limit + 1))
    if len(entries) > limit:
        return entries[:limit], _cursor(entries[limit - 1])
    return entries, None
