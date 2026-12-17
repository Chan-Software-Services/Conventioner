from contextlib import nullcontext
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from enum import Enum
from typing import TYPE_CHECKING, Any, Dict, Iterable, List, Optional, Tuple, Union

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError

import api.applications as ApplicationsApi
import usage_limits as UsageLimits
from client_errors import ConflictError
from datatypes import (
    Application, ApplicationOrigin, ApplicationStatus, ApplicationType, IntakeMode, MarketPerson,
    VerdictGiver,
)

if TYPE_CHECKING:
    import api.market_actions as Actions

OWNED_FIELDS = (
    "status", "verdict_by", "verdict_at", "verdict_reason", "follow_up_owner", "undo_to",
    "added_by", "added_at", "origin", "arriving", "reviewer",
)

UNDECIDED_STATUSES = (ApplicationStatus.OPEN.value, ApplicationStatus.UNDER_REVIEW.value)
MARKED_STATUSES = (ApplicationStatus.REVIEWER_APPROVED, ApplicationStatus.REVIEWER_REJECTED,
                   ApplicationStatus.NEEDS_FOLLOW_UP)


class State(str, Enum):
    OPEN = "open"
    FOLLOW_UP = "follow_up"
    APPROVED_BY_A_PERSON = "approved(person)"
    APPROVED_ADDED = "approved(added)"
    REJECTED_BY_A_PERSON = "rejected(person)"
    REJECTED_BY_A_RULE = "rejected(rule)"

    @property
    def undecided(self) -> bool:
        return self in (State.OPEN, State.FOLLOW_UP)

    @property
    def served(self) -> "Served":
        return _SERVED[self]


class Served(str, Enum):
    OPEN = "open"
    FOLLOW_UP = "follow_up"
    APPROVED = "approved"
    REJECTED = "rejected"


_SERVED = {
    State.OPEN: Served.OPEN,
    State.FOLLOW_UP: Served.FOLLOW_UP,
    State.APPROVED_BY_A_PERSON: Served.APPROVED,
    State.APPROVED_ADDED: Served.APPROVED,
    State.REJECTED_BY_A_PERSON: Served.REJECTED,
    State.REJECTED_BY_A_RULE: Served.REJECTED,
}


_CARRIED_APPROVALS = (
    ApplicationStatus.UNASSIGNED.value, ApplicationStatus.ASSIGNED.value,
    ApplicationStatus.ASSIGNMENT_SENT.value, ApplicationStatus.VENDOR_ACCEPTED.value,
    ApplicationStatus.VENDOR_REFUSED.value,
)


def origin_of(doc: Dict[str, Any], intake: Optional[IntakeMode] = None) -> ApplicationOrigin:
    try:
        return ApplicationOrigin(doc.get("origin"))
    except ValueError:
        pass
    if doc.get("added_by"):
        return ApplicationOrigin.ADDED
    return ApplicationOrigin.IMPORTED if intake is IntakeMode.CSV else ApplicationOrigin.APPLIED


def is_added(doc: Dict[str, Any]) -> bool:
    return origin_of(doc) is ApplicationOrigin.ADDED


def state_of(doc: Dict[str, Any]) -> State:
    status = doc.get("status")
    if status in (None, "") or status in UNDECIDED_STATUSES:
        return State.OPEN
    if status == ApplicationStatus.NEEDS_FOLLOW_UP.value:
        return State.FOLLOW_UP
    if status == ApplicationStatus.REVIEWER_APPROVED.value or status in _CARRIED_APPROVALS:
        return State.APPROVED_ADDED if is_added(doc) else State.APPROVED_BY_A_PERSON
    if status == ApplicationStatus.REVIEWER_REJECTED.value:
        by_rule = (doc.get("verdict_by") or {}).get("kind") == "rule"
        return State.REJECTED_BY_A_RULE if by_rule else State.REJECTED_BY_A_PERSON
    if status == ApplicationStatus.CANCELLED.value:
        return State.REJECTED_BY_A_PERSON
    raise ValueError(f"No application status is spelled {status!r}.")


def is_undecided(doc: Dict[str, Any]) -> bool:
    return state_of(doc).undecided


def is_decided(doc: Dict[str, Any]) -> bool:
    return not is_undecided(doc)


_STATED_STATUSES = (None, "", *(status.value for status in ApplicationStatus))


def _stored_as(state: State) -> List[Optional[str]]:
    return [status for status in _STATED_STATUSES if state_of({"status": status}) is state]


def undecided_counts(market_id: str) -> Tuple[int, int]:
    return (
        ApplicationsApi.count_applications_with_any_status(market_id, _stored_as(State.OPEN)),
        ApplicationsApi.count_applications_with_any_status(market_id, _stored_as(State.FOLLOW_UP)),
    )


def saw_decided(seen: Dict[str, Any]) -> bool:
    return seen.get("status") in _STATED_STATUSES and is_decided(seen)


def is_judgeable(application: Dict[str, Any]) -> bool:
    return state_of(application) in (State.OPEN, State.REJECTED_BY_A_RULE)


UNDO_WINDOW = timedelta(minutes=2)
UNDO_KEEPS = ("status", "verdict_by", "verdict_at", "follow_up_owner")


def undo_to_of(doc: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if not is_undecided(doc):
        return None
    return {key: doc.get(key) for key in UNDO_KEEPS}


def undoable_by(doc: Dict[str, Any], user_id: Optional[str],
                now: Optional[datetime] = None) -> bool:
    if state_of(doc) not in (State.FOLLOW_UP, State.APPROVED_BY_A_PERSON,
                             State.REJECTED_BY_A_PERSON) or not user_id:
        return False
    undo_to = doc.get("undo_to")
    if not isinstance(undo_to, dict) or not is_undecided(undo_to):
        return False
    by = doc.get("verdict_by") or {}
    if by.get("kind") != "person" or by.get("user_id") != user_id:
        return False
    try:
        at = datetime.fromisoformat(str(doc.get("verdict_at")))
    except ValueError:
        return False
    if at.tzinfo is None:
        at = at.replace(tzinfo=timezone.utc)
    return (now or datetime.now(timezone.utc)) - at <= UNDO_WINDOW


@dataclass(frozen=True)
class Arrival:
    actor: Optional[str]
    action: str

    @classmethod
    def of(cls, asked: "Actions.Asked") -> "Arrival":
        import api.market_actions as Actions
        if asked.refused is not None:
            raise Actions.RecordedARefusal(
                f"An application on market {asked.market_id} was marked for the deal under "
                f"{asked.row.id!r}, which its person was refused.")
        return cls(asked.actor, asked.row.id)

    def stored(self) -> Dict[str, Any]:
        return {"actor": self.actor, "action": self.action}


class MarketFull(ConflictError):
    pass


def _refuse_past_the_limit(market_id: str, ahead: int) -> None:
    refusal = UsageLimits.applications_refusal(
        lambda: ApplicationsApi.count_applications_for_market(market_id) + ahead)
    if refusal:
        raise MarketFull(refusal)


def _holding_a_place_for(market_id: str, identity: Dict[str, Any]):
    if not UsageLimits.limits_on() or (
            ApplicationsApi.applications_collection.find_one(identity, {"_id": 1}) is not None):
        return nullcontext(None)
    return UsageLimits.reservation(UsageLimits.applications_key(market_id))


def _upsert(app: Application, body: Dict[str, Any]) -> Tuple[Application, bool]:
    ApplicationsApi.ensure_application_indexes()
    identity = ApplicationsApi.applicant_filter(
        app.market_id, app.applicant_email, app.application_type.value,
    )
    body = {key: value for key, value in body.items() if key not in identity}
    with _holding_a_place_for(app.market_id, identity) as ahead:
        if ahead is not None:
            _refuse_past_the_limit(app.market_id, ahead)

        for _attempt in range(2):
            try:
                was = ApplicationsApi.applications_collection.find_one_and_update(
                    identity,
                    {"$setOnInsert": body},
                    upsert=True,
                    return_document=ReturnDocument.BEFORE,
                )
                if was:
                    return Application(**was), False
                made = ApplicationsApi.applications_collection.find_one(identity)
                if made:
                    return Application(**made), True
            except DuplicateKeyError:
                pass
            existing = ApplicationsApi.applications_collection.find_one(identity)
            if existing:
                return Application(**existing), False

    raise PyMongoError(
        f"Could not store an application for market {app.market_id}: a concurrent write for the "
        f"same applicant keeps winning, and no document for them can be read back."
    )


def arrive(market_id: str, email: str, origin: ApplicationOrigin, submitted_at: Optional[str],
           arrival: Arrival, *, application_type: ApplicationType = ApplicationType.MAIN,
           ) -> Application:
    app = Application(
        market_id=market_id, applicant_email=email, form_data={}, status=ApplicationStatus.OPEN,
        origin=origin, submitted_at=submitted_at, application_type=application_type,
    )
    body = {**app.model_dump(), ApplicationsApi.ARRIVING_FIELD: arrival.stored()}
    return _upsert(app, body)[0]


def add(market_id: str, email: str, form_data: Dict[str, Any],
        adder: MarketPerson) -> Optional[Application]:
    now = datetime.now(timezone.utc).isoformat()
    app = Application(
        market_id=market_id, applicant_email=email, form_data=form_data,
        status=ApplicationStatus.REVIEWER_APPROVED, verdict_by=adder.as_giver(), verdict_at=now,
        added_by=adder, added_at=now, origin=ApplicationOrigin.ADDED,
    )
    stored, made = _upsert(app, app.model_dump())
    return stored if made else None


@dataclass(frozen=True)
class GiveVerdict:
    status: ApplicationStatus
    by: VerdictGiver
    owner: Optional[MarketPerson] = None


@dataclass(frozen=True)
class ChangeVerdict:
    status: ApplicationStatus
    by: VerdictGiver
    owner: Optional[MarketPerson] = None


@dataclass(frozen=True)
class Undo:
    user_id: Optional[str]
    arrival: Arrival


@dataclass(frozen=True)
class RuleRejects:
    rule: str
    reason: str


@dataclass(frozen=True)
class RuleReturns:
    arrival: Arrival


@dataclass(frozen=True)
class HandOnFollowUp:
    owner: MarketPerson
    arrival: Arrival


class Source(str, Enum):
    APPLICANT = "applicant"
    IMPORT = "import"
    ORGANIZER = "organizer"


_ORIGIN_BY_SOURCE = {Source.APPLICANT: ApplicationOrigin.APPLIED,
                     Source.IMPORT: ApplicationOrigin.IMPORTED}


@dataclass(frozen=True)
class AnswersChanged:
    source: Source
    form_data: Optional[Dict[str, Any]] = None
    arrival: Optional[Arrival] = None


Event = Union[GiveVerdict, ChangeVerdict, Undo, RuleRejects, RuleReturns, HandOnFollowUp,
              AnswersChanged]

TABLE: Dict[type, Tuple[State, ...]] = {
    GiveVerdict: (State.OPEN, State.FOLLOW_UP),
    ChangeVerdict: (State.APPROVED_BY_A_PERSON, State.APPROVED_ADDED, State.REJECTED_BY_A_PERSON,
                    State.REJECTED_BY_A_RULE),
    Undo: (State.FOLLOW_UP, State.APPROVED_BY_A_PERSON, State.REJECTED_BY_A_PERSON),
    RuleRejects: (State.OPEN, State.REJECTED_BY_A_RULE),
    RuleReturns: (State.REJECTED_BY_A_RULE,),
    HandOnFollowUp: (State.FOLLOW_UP,),
    AnswersChanged: tuple(State),
}

ADDED_ONLY_REJECTED = "A vendor added by hand can only be rejected."


@dataclass(frozen=True)
class Refused:
    reason: Optional[str] = None

    def __bool__(self) -> bool:
        return False


@dataclass(frozen=True)
class Move:
    to: State
    set: Dict[str, Any]
    unset: Tuple[str, ...]
    pins: Dict[str, Any]

    def update(self) -> Dict[str, Any]:
        update: Dict[str, Any] = {}
        if self.set:
            update["$set"] = dict(self.set)
        if self.unset:
            update["$unset"] = {key: "" for key in self.unset}
        return update

    def query(self, app_id: str) -> Dict[str, Any]:
        return {"id": app_id, **self.pins}

    def applied(self, doc: Dict[str, Any]) -> Dict[str, Any]:
        left = {key: value for key, value in doc.items() if key not in self.unset}
        return {**left, **self.set}


def returned_to_review(read: Dict[str, Any], moved: "Move") -> bool:
    return is_decided(read) and moved.to is State.OPEN


Written = Union[bool, Refused]

_CLAIM = ("held_by", "held_until")
_VERDICT = ("verdict_by", "verdict_at", "verdict_reason")


def _as_read(value: Any) -> Any:
    return value if value is not None else {"$in": [None]}


def held_as_read(doc: Dict[str, Any], *fields: str) -> Dict[str, Any]:
    return {field: _as_read(doc.get(field)) for field in fields}


def _a_persons_verdict(doc: Dict[str, Any], status: ApplicationStatus, by: VerdictGiver,
                       owner: Optional[MarketPerson], now: datetime,
                       ) -> Tuple[Dict[str, Any], List[str]]:
    sets: Dict[str, Any] = {"status": status.value, "verdict_by": by.model_dump(),
                            "verdict_at": now.isoformat()}
    unset = ["verdict_reason", *_CLAIM]
    if status is ApplicationStatus.NEEDS_FOLLOW_UP:
        named = owner or MarketPerson(user_id=by.user_id, email=by.email or "")
        sets["follow_up_owner"] = named.model_dump()
    else:
        unset += ["follow_up_owner", ApplicationsApi.ARRIVING_FIELD]
    return sets, unset


def move(doc: Dict[str, Any], event: Event, now: Optional[datetime] = None) -> Union[Move, Refused]:
    state = state_of(doc)
    if state not in TABLE[type(event)]:
        return Refused()
    now = now or datetime.now(timezone.utc)
    held = held_as_read(doc, "status", "verdict_at")

    if isinstance(event, (GiveVerdict, ChangeVerdict)):
        if event.status not in MARKED_STATUSES:
            return Refused()
        rejected = event.status is ApplicationStatus.REVIEWER_REJECTED
        if state is State.APPROVED_ADDED and not rejected:
            return Refused(ADDED_ONLY_REJECTED)
        sets, unset = _a_persons_verdict(doc, event.status, event.by, event.owner, now)
        pins = {**held, **held_as_read(doc, "updated_at")}
        if isinstance(event, GiveVerdict):
            sets["undo_to"] = undo_to_of(doc)
            pins.update(held_as_read(doc, "follow_up_owner"))
        else:
            unset.append("undo_to")
        return Move(to=state_of({**doc, **sets}), set=sets, unset=tuple(unset), pins=pins)

    if isinstance(event, AnswersChanged):
        return _answers_move(doc, state, event, held)

    if isinstance(event, Undo):
        undo_to = doc.get("undo_to")
        if not undoable_by(doc, event.user_id, now) or not isinstance(undo_to, dict):
            return Refused()
        kept = {key: undo_to.get(key) for key in UNDO_KEEPS}
        return Move(
            to=state_of(kept),
            set={**{key: value for key, value in kept.items() if value is not None},
                 ApplicationsApi.ARRIVING_FIELD: event.arrival.stored()},
            unset=(*(key for key, value in kept.items() if value is None),
                   "undo_to", "verdict_reason", *_CLAIM),
            pins=held,
        )

    if isinstance(event, RuleRejects):
        if (state is State.REJECTED_BY_A_RULE
                and (doc.get("verdict_by") or {}).get("rule") == event.rule
                and doc.get("verdict_reason") == event.reason):
            return Refused()
        return Move(
            to=State.REJECTED_BY_A_RULE,
            set={"status": ApplicationStatus.REVIEWER_REJECTED.value,
                 "verdict_by": VerdictGiver(kind="rule", rule=event.rule).model_dump(),
                 "verdict_at": now.isoformat(), "verdict_reason": event.reason},
            unset=("follow_up_owner", "undo_to", ApplicationsApi.ARRIVING_FIELD, *_CLAIM),
            pins={**held, **held_as_read(doc, "updated_at")},
        )

    if isinstance(event, RuleReturns):
        return Move(
            to=State.OPEN,
            set={"status": ApplicationStatus.OPEN.value,
                 ApplicationsApi.ARRIVING_FIELD: event.arrival.stored()},
            unset=(*_VERDICT, "follow_up_owner", "undo_to", *_CLAIM),
            pins={**held, **held_as_read(doc, "updated_at")},
        )

    return Move(
        to=State.FOLLOW_UP,
        set={"follow_up_owner": event.owner.model_dump(),
             ApplicationsApi.ARRIVING_FIELD: event.arrival.stored()},
        unset=(),
        pins={"status": ApplicationStatus.NEEDS_FOLLOW_UP.value},
    )


def _answers_move(doc: Dict[str, Any], state: State, event: AnswersChanged,
                  held: Dict[str, Any]) -> Move:
    if event.source is Source.ORGANIZER:
        return Move(to=state, set={}, unset=(), pins={})
    sets: Dict[str, Any] = {}
    if doc.get("status") in (None, ""):
        sets["status"] = ApplicationStatus.OPEN.value
    changed = event.form_data != (doc.get("form_data") or {})
    if changed and is_added(doc):
        sets["origin"] = _ORIGIN_BY_SOURCE[event.source].value
    if changed and state in (State.APPROVED_BY_A_PERSON, State.REJECTED_BY_A_PERSON):
        if event.arrival is None:
            raise ValueError("A return to open is marked for the deal by the write it came by.")
        return Move(
            to=State.OPEN,
            set={**sets, "status": ApplicationStatus.OPEN.value,
                 ApplicationsApi.ARRIVING_FIELD: event.arrival.stored()},
            unset=(*_VERDICT, "follow_up_owner", "undo_to", *_CLAIM),
            pins=held,
        )
    return Move(to=state_of({**doc, **sets}), set=sets, unset=(), pins=held)


def _write(read: Dict[str, Any], event: Event, pins: Optional[Dict[str, Any]] = None) -> Written:
    moved = move(read, event)
    if isinstance(moved, Refused):
        return moved
    ApplicationsApi.ensure_application_indexes()
    query = {**moved.query(read["id"]), **(pins or {})}
    return ApplicationsApi.applications_collection.update_one(
        query, moved.update()).matched_count > 0


def _a_seen_time(value: Any) -> bool:
    return value is None or isinstance(value, str)


def _as_seen(read: Dict[str, Any], seen: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if not (_a_seen_time(seen.get("verdict_at")) and _a_seen_time(seen.get("updated_at"))):
        return None
    if (seen.get("status") != read.get("status")
            or (seen.get("verdict_at") or None) != (read.get("verdict_at") or None)):
        return None
    return {"updated_at": _as_read(seen.get("updated_at") or read.get("updated_at"))}


def give_verdict(read: Dict[str, Any], seen: Dict[str, Any], status: ApplicationStatus,
                 by: VerdictGiver, owner: Optional[MarketPerson] = None) -> Written:
    held = _as_seen(read, seen)
    if held is None:
        return False
    return _write(read, GiveVerdict(status, by, owner), held)


def change_verdict(read: Dict[str, Any], seen: Dict[str, Any], status: ApplicationStatus,
                   by: VerdictGiver, owner: Optional[MarketPerson] = None) -> Written:
    held = _as_seen(read, seen)
    if held is None:
        return False
    return _write(read, ChangeVerdict(status, by, owner), held)


def undo(read: Dict[str, Any], seen: Dict[str, Any], by: VerdictGiver,
         arrival: Arrival) -> Written:
    if _as_seen(read, seen) is None:
        return False
    return _write(read, Undo(by.user_id, arrival))


def rule_rejects(read: Dict[str, Any], rule: str, reason: str) -> Written:
    return _write(read, RuleRejects(rule, reason))


def rule_returns(read: Dict[str, Any], arrival: Arrival) -> Written:
    return _write(read, RuleReturns(arrival))


def hand_on_follow_up(read: Dict[str, Any], owner: MarketPerson, arrival: Arrival) -> Written:
    return _write(read, HandOnFollowUp(owner, arrival))


def answers_changed(read: Dict[str, Any], source: Source, answers: Dict[str, Any],
                    arrival: Optional[Arrival] = None,
                    cleared: Iterable[str] = ()) -> Optional[Move]:
    cleared = list(cleared)
    owned = [key for key in [*answers, *cleared] if key.split(".")[0] in OWNED_FIELDS]
    if owned:
        raise ValueError(f"The answers' write names fields the review state owns: {owned}.")
    moved = move(read, AnswersChanged(source, answers.get("form_data"), arrival))
    if not isinstance(moved, Move):
        raise ValueError(f"No state refuses changed answers, yet {state_of(read)} did.")
    update = moved.update()
    update["$set"] = {**answers, **update.get("$set", {})}
    gone = {key: "" for key in cleared}
    if gone:
        update["$unset"] = {**gone, **update.get("$unset", {})}
    ApplicationsApi.ensure_application_indexes()
    written = ApplicationsApi.applications_collection.update_one(moved.query(read["id"]), update)
    return moved if written.matched_count > 0 else None


def deal(app_id: str, reviewer: Optional[MarketPerson], was: Optional[Dict[str, Any]]) -> bool:
    ApplicationsApi.ensure_application_indexes()
    arriving = ApplicationsApi.ARRIVING_FIELD
    update: Dict[str, Any] = (
        {"$set": {"reviewer": reviewer.model_dump()}, "$unset": {arriving: ""}} if reviewer
        else {"$unset": {"reviewer": ""}}
    )
    result = ApplicationsApi.applications_collection.update_one(
        {"id": app_id, "status": {"$in": list(UNDECIDED_STATUSES)},
         "reviewer": was if was else {"$in": [None]}},
        update,
    )
    return result.matched_count > 0


def deal_follow_up(app_id: str, reviewer: MarketPerson,
                   owner_was: Optional[Dict[str, Any]]) -> bool:
    ApplicationsApi.ensure_application_indexes()
    result = ApplicationsApi.applications_collection.update_one(
        {"id": app_id, "status": ApplicationStatus.NEEDS_FOLLOW_UP.value,
         "follow_up_owner": owner_was if owner_was else {"$in": [None]}},
        {"$set": {"follow_up_owner": reviewer.model_dump(), "reviewer": reviewer.model_dump()},
         "$unset": {ApplicationsApi.ARRIVING_FIELD: ""}},
    )
    return result.matched_count > 0


def settle_waiting(read: Dict[str, Any]) -> bool:
    ApplicationsApi.ensure_application_indexes()
    arriving = ApplicationsApi.ARRIVING_FIELD
    return ApplicationsApi.applications_collection.update_one(
        {"id": read["id"], "status": _as_read(read.get("status")),
         arriving: _as_read(read.get(arriving))},
        {"$unset": {arriving: ""}},
    ).matched_count > 0


def sweep_offers(market_id: str) -> int:
    ApplicationsApi.ensure_application_indexes()
    result = ApplicationsApi.applications_collection.update_many(
        {**ApplicationsApi.market_filter(market_id),
         "status": ApplicationStatus.ASSIGNMENT_SENT.value},
        {"$set": {"status": ApplicationStatus.VENDOR_REFUSED.value}},
    )
    return result.modified_count
