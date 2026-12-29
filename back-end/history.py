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
LEGACY_PLACEMENT_COLLECTION = "placement_history"

connected_app: ContextVar[Optional[Dict[str, str]]] = ContextVar("history_connected_app", default=None)

db = get_database()
history_collection = db[HISTORY_COLLECTION]
legacy_placement_collection = db[LEGACY_PLACEMENT_COLLECTION]

RENAMED = "renamed"
LOOK_CHANGED = "look_changed"
PLAN = "plan"
PRICING = "pricing"
FLOORPLAN = "floorplan"
FLOORPLAN_IMAGE_DELETED = "floorplan_image_deleted"
FLOORPLAN_REMOVED = "floorplan_removed"
TABLE_TYPES = "table_types"
FORM = "form"
REVIEW_HIGHLIGHTS = "review_highlights"
REJECTION_RULES = "rejection_rules"

IMPORTED = "imported"
STARTED = "started"
VERDICT = "verdict"
VERDICTS = "verdicts"
VERDICT_UNDONE = "verdict_undone"
VERDICTS_UNDONE = "verdicts_undone"
FOLLOW_UP_OWNER = "follow_up_owner"
REVIEWERS = "reviewers"
DEALT = "dealt"

NOTE = "note"
REQUEST_HANDLED = "request_handled"
KEPT = "kept"
DISCORD_MATCH_DECLINED = "discord_match_declined"

RULES = "rules"
OWED_TAKEN_BACK = "owed_taken_back"
OWED_DROPPED = "owed_dropped"

OWED_SET = "owed_set"
OWED_CALCULATED = "owed_calculated"
REFUND_RECORDED = "refund_recorded"
PAYMENT_EDITED = "payment_edited"
PAYMENT_REMOVED = "payment_removed"

CHECKED_IN = "checked_in"
CHECK_IN_UNDONE = "check_in_undone"
CHECKED_OUT = "checked_out"
CHECK_OUT_UNDONE = "check_out_undone"
SELF_CHECK_IN_SET = "self_check_in_set"
DOOR_CODE_MADE = "door_code_made"

DISCORD_CONNECTED = "discord_connected"
DISCORD_SETTINGS = "discord"
DISCORD_DISCONNECTED = "discord_disconnected"
DISCORD_CHECKED = "discord_checked"
DISCORD_ROLES_GIVEN = "discord_roles_given"

PUBLIC_MAP = "public_map"

ROLE_GIVEN = "role_given"
ROLE_CHANGED = "role_changed"
ROLE_TAKEN = "role_taken"
PERMISSION_SET = "permission_set"
PERMISSION_RESET = "permission_reset"
PERMISSION_TABLE_RESET = "permission_table_reset"
PERMISSION_TABLE_COPIED = "permission_table_copied"
HANDED_ON = "handed_on"
INVITED = "invited"
INVITATION_WITHDRAWN = "invitation_withdrawn"
INVITATION_DECLINED = "invitation_declined"

APPLY = "apply"
SUBMITTED = "submitted"
EDITED = "edited"

REVIEW_STATE_MIGRATED = "review_state_migrated"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


Part = Union[Dict[str, Any], None, Callable[[], Optional[Dict[str, Any]]]]


def _record(
    market_id: str, actor: Optional[str], action: Union[Action, str], *,
    kind: Optional[str] = None, vendors: Iterable[str] = (), subject: Part = None, detail: Part,
    at: Optional[str] = None,
) -> None:
    _write({MARKET_ID_FIELD: market_id}, actor, action if isinstance(action, str) else action.id,
           kind, vendors, subject, detail, at=at)


@dataclass(frozen=True)
class UnaskedRecorder:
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
    return UnaskedRecorder(market_id, actor, row, because)


Recorder = Union[Asked, UnaskedRecorder]


def records_in(database: Any) -> bool:
    return database[HISTORY_COLLECTION] == history_collection


def record_applicant(
    market_id: str, applicant: str, kind: str, application_id: str, detail: Part,
) -> None:
    _write({MARKET_ID_FIELD: market_id}, applicant, APPLY, kind, [applicant],
           {"application_id": application_id}, detail)


def _built(part: Part) -> Optional[Dict[str, Any]]:
    return part() if callable(part) else part


def _write(
    owner: Dict[str, str], actor: Optional[str], action_id: str, kind: Optional[str],
    vendors: Iterable[str], subject: Part, detail: Part, entry_id: Optional[str] = None,
    at: Optional[str] = None,
) -> None:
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
        [(key, owner_id)] = owner.items()
        logger.warning("Could not record %s on %s %s: %s", kind or action_id,
                       "market" if key == MARKET_ID_FIELD else "organization", owner_id,
                       type(e).__name__)


def changes(before: Dict[str, Any], after: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    changed = [key for key in {**before, **after} if before.get(key) != after.get(key)]
    if not changed:
        return None
    return {
        "before": {key: before.get(key) for key in changed},
        "after": {key: after.get(key) for key in changed},
    }


def delete_for_market(market_id: str) -> int:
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


PLACED = "placed"
FREED = "freed"
SWAPPED = "swapped"
ASSIGNED = "assigned"


def placement_subject(kind: str, detail: Dict[str, Any]) -> Dict[str, Any]:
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
    recorder.record(
        kind=kind, vendors=vendors, subject=lambda: placement_subject(kind, detail), detail=detail,
    )


def _after_results(detail: Dict[str, Any], after_results: bool) -> Dict[str, Any]:
    return {**detail, "after_results": True} if after_results else detail


def _while_here(detail: Dict[str, Any], while_here: bool) -> Dict[str, Any]:
    return {**detail, "while_here": True} if while_here else detail


def record_placed(
    recorder: Recorder, placement, left=None, *, after_results: bool = False,
    while_here: bool = False,
) -> None:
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
    _record_placement(recorder, FREED, [email], _while_here(_after_results(
        {"date": date, "table_code": table_code}, after_results), while_here))


def record_swapped(
    recorder: Recorder, date: str, first, second, *, after_results: bool = False,
    while_here: bool = False,
) -> None:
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
    _record_placement(recorder, ASSIGNED, [], {
        "placements_written": placements_written,
        "pins_preserved": pins_preserved,
    })


PAGE_SIZE = 25

_ENTRY_PROJECTION = {"_id": 0, MARKET_ID_FIELD: 0}

_NEWEST_FIRST = [("at", -1), ("id", -1)]

_CURSOR_SEPARATOR = "|"


def _cursor(entry: Dict[str, Any]) -> str:
    return f"{entry.get('at') or ''}{_CURSOR_SEPARATOR}{entry.get('id') or ''}"


def parse_cursor(cursor: str) -> Optional[Tuple[str, str]]:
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
    at, entry_id = before
    return {"$or": [{"at": {"$lt": at}}, {"at": at, "id": {"$lt": entry_id}}]}


def entries_page(
    market_id: str, *, before: Optional[Union[str, Tuple[str, str]]] = None,
    limit: int = PAGE_SIZE, actor: Optional[str] = None, actions: Optional[List[str]] = None,
    kinds: Iterable[Tuple[str, str]] = (),
    vendor: Optional[str] = None, since: Optional[str] = None, until: Optional[str] = None,
    day: Optional[str] = None,
) -> Tuple[List[Dict[str, Any]], Optional[str]]:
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
    seen = set()
    once = []
    for entry in entries:
        if entry.get("id") in seen:
            continue
        seen.add(entry.get("id"))
        once.append(entry)
    return once


def _vendors_applications(entry: Dict[str, Any], ids: List[Any], vendor: str) -> Optional[set]:
    detail = entry.get("detail")
    addresses = detail.get("addresses") if isinstance(detail, dict) else None
    if isinstance(addresses, dict):
        return {app_id for app_id in ids if normalized_email(addresses.get(app_id) or "") == vendor}
    vendors = entry.get("vendors") or []
    if len(vendors) != len(ids):
        return None
    return {app_id for app_id, email in zip(ids, vendors) if email == vendor}


def _held_by(value: Any, ids: set, own: set) -> Any:
    if isinstance(value, dict) and value and set(value) <= ids:
        return {key: part for key, part in value.items() if key in own}
    if isinstance(value, list) and value and all(
            isinstance(part, str) and part in ids for part in value):
        return [part for part in value if part in own]
    return value


def vendors_own_part(entry: Dict[str, Any], vendor: str) -> Dict[str, Any]:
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
    found = {
        *history_collection.distinct(
            "actor", {MARKET_ID_FIELD: market_id, "action": {"$ne": APPLY}}),
        *legacy_placement_collection.distinct("actor", {MARKET_ID_FIELD: market_id}),
    }
    return sorted(actor for actor in found if actor)


_PERMISSION_FIELDS = ("id", MARKET_ID_FIELD, "actor", "at", "action", "kind", "subject", "detail")


def permission_entries(market_id: str) -> List[Dict[str, Any]]:
    query = {MARKET_ID_FIELD: market_id, "action": CHANGE_THE_TABLE.id}
    projection = {"_id": 0, **{field: 1 for field in _PERMISSION_FIELDS}}
    return _newest_first(history_collection.find(query, projection))


CHANGE_ORGANIZATION = "change-organization"
MANAGE_ORGANIZATION_ADMINS = "manage-organization-admins"
MANAGE_ORGANIZATION_MEMBERS = "manage-organization-members"
TRANSFER_ORGANIZATION = "transfer-organization"
CREATE_MARKET = "create-market"
DELETE_MARKET = "delete-market"
MANAGE_FLOORPLAN_TEMPLATES = "manage-floorplan-templates"
TEMPLATE_ADDED = "template_added"
TEMPLATE_CHANGED = "template_changed"
TEMPLATE_REMOVED = "template_removed"
TEMPLATE_MOVED_OUT = "template_moved_out"
TEMPLATE_MOVED_IN = "template_moved_in"
CHANGE_THE_DEFAULT = "change-the-default"
APPROVE_ORGANIZATION = "approve-organization"
APPROVED = "approved"
REVOKED = "revoked"


def record_for_organization(
    organization_id: str, actor: Optional[str], action_id: str, *, kind: Optional[str] = None,
    subject: Part = None, detail: Part, entry_id: Optional[str] = None,
) -> None:
    _write({ORGANIZATION_ID_FIELD: organization_id}, actor, action_id, kind, (), subject, detail,
           entry_id)


def default_permission_entries(organization_id: str) -> List[Dict[str, Any]]:
    query = {ORGANIZATION_ID_FIELD: organization_id, "action": CHANGE_THE_DEFAULT}
    return _newest_first(history_collection.find(query, _ORGANIZATION_ENTRY_PROJECTION))


def delete_for_organization(organization_id: str) -> int:
    return history_collection.delete_many({ORGANIZATION_ID_FIELD: organization_id}).deleted_count


_ORGANIZATION_ENTRY_PROJECTION = {"_id": 0, ORGANIZATION_ID_FIELD: 0}


def organization_entries_page(
    organization_id: str, *, before: Optional[Union[str, Tuple[str, str]]] = None,
    limit: int = PAGE_SIZE,
) -> Tuple[List[Dict[str, Any]], Optional[str]]:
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
