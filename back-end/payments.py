import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, Iterable, List, Mapping, Optional, Tuple, Union

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from datatypes import PaymentEntry
from db_config import get_database
from unique_indexes import ensure_unique_index, ensure_vendor_day_index
from utils.email_address import normalized_email

logger = logging.getLogger(__name__)

PAYMENTS_COLLECTION = "payments"
AMOUNTS_OWED_COLLECTION = "amounts_owed"
MARKET_ID_FIELD = "market_id"
VENDOR_EMAIL_FIELD = "vendor_email"
REQUEST_KEY_FIELD = "request_key"
REQUEST_KEY_INDEX = "payments_request_key_unique"

db = get_database()
payments_collection = db[PAYMENTS_COLLECTION]
amounts_owed_collection = db[AMOUNTS_OWED_COLLECTION]


def ensure_payment_indexes() -> None:
    ensure_vendor_day_index(amounts_owed_collection, AMOUNTS_OWED_COLLECTION)
    ensure_unique_index(
        payments_collection, (MARKET_ID_FIELD, REQUEST_KEY_FIELD), REQUEST_KEY_INDEX,
        shown=(MARKET_ID_FIELD,), one="one request key",
        partial={REQUEST_KEY_FIELD: {"$type": "string"}},
    )


@dataclass(frozen=True)
class Seat:
    table_code: str
    tier: str
    table_choice: str
    cents: Optional[int]
    group: Optional[str] = None


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _vendor(market_id: str, vendor_email: str) -> Dict[str, str]:
    return {MARKET_ID_FIELD: market_id, VENDOR_EMAIL_FIELD: normalized_email(vendor_email)}


PAYMENT = "payment"
REFUND = "refund"

ENTRY_FIELDS = ("cents", "method", "paid_on", "note")


def _signed(entry: PaymentEntry, kind: str) -> Dict[str, Any]:
    fields = entry.model_dump()
    if kind == REFUND:
        fields["cents"] = -fields["cents"]
    return fields


def record_payment(
    market_id: str, vendor_email: str, entry: PaymentEntry, by: str, kind: str = PAYMENT,
    request_key: Optional[str] = None,
) -> Dict[str, Any]:
    stored = {
        "id": str(uuid.uuid4()),
        **_vendor(market_id, vendor_email),
        "kind": kind,
        **_signed(entry, kind),
        "recorded_by": by,
        "recorded_at": _now(),
    }
    if request_key is not None:
        stored[REQUEST_KEY_FIELD] = request_key
    payments_collection.insert_one(dict(stored))
    return stored


def entry_with_request_key(market_id: str, request_key: str) -> Optional[Dict[str, Any]]:
    return payments_collection.find_one({MARKET_ID_FIELD: market_id,
                                         REQUEST_KEY_FIELD: request_key})


def same_entry(doc: Mapping[str, Any], vendor_email: str, entry: PaymentEntry, kind: str) -> bool:
    return (doc.get(VENDOR_EMAIL_FIELD) == normalized_email(vendor_email)
            and (doc.get("kind") or PAYMENT) == kind
            and {key: doc.get(key) for key in ENTRY_FIELDS} == _signed(entry, kind))


def payment(market_id: str, payment_id: str) -> Optional[Dict[str, Any]]:
    return payments_collection.find_one({MARKET_ID_FIELD: market_id, "id": payment_id})


def _trail(doc: Mapping[str, Any], by: str, what: str) -> Dict[str, Any]:
    return {"by": by, "at": _now(), "what": what,
            "before": {key: doc.get(key) for key in ENTRY_FIELDS}}


class EntryChanged(Exception):
    def __init__(self, removed: bool):
        super().__init__("removed" if removed else "changed")
        self.removed = removed


def entry_as_read(doc: Mapping[str, Any]) -> Dict[str, Any]:
    count = len(doc.get("changes") or [])
    held: Dict[str, Any] = (
        {"changes": {"$size": count}} if count
        else {"$or": [{"changes": {"$exists": False}}, {"changes": {"$size": 0}}]})
    return {MARKET_ID_FIELD: doc.get(MARKET_ID_FIELD), "id": doc.get("id"), "removed_at": None,
            **held}


def _change_as_read(market_id: str, doc: Mapping[str, Any], update: Dict[str, Any],
                    ) -> Dict[str, Any]:
    after = payments_collection.find_one_and_update(
        entry_as_read(doc), update, return_document=ReturnDocument.AFTER)
    if after is None:
        now = payment(market_id, doc.get("id") or "")
        raise EntryChanged(removed=now is None or bool(now.get("removed_at")))
    return after


def edit_payment(
    market_id: str, doc: Mapping[str, Any], entry: PaymentEntry, by: str,
) -> Dict[str, Any]:
    return _change_as_read(market_id, doc, {
        "$set": _signed(entry, doc.get("kind") or PAYMENT),
        "$push": {"changes": _trail(doc, by, "edited")}})


def remove_payment(market_id: str, doc: Mapping[str, Any], by: str) -> Dict[str, Any]:
    return _change_as_read(market_id, doc, {
        "$set": {"removed_by": by, "removed_at": _now()},
        "$push": {"changes": _trail(doc, by, "removed")}})


def _last_first(found: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    return sorted(found, key=lambda doc: doc.get("recorded_at") or "", reverse=True)


def payments_for(market_id: str, vendor_email: str) -> List[Dict[str, Any]]:
    return _last_first(payments_collection.find(_vendor(market_id, vendor_email)))


def payments_by_vendor(market_id: str) -> Dict[str, List[Dict[str, Any]]]:
    found: Dict[str, List[Dict[str, Any]]] = {}
    for doc in _last_first(payments_collection.find({MARKET_ID_FIELD: market_id})):
        found.setdefault(doc.get(VENDOR_EMAIL_FIELD) or "", []).append(doc)
    return found


def _owed_key(market_id: str, vendor_email: str, date: str) -> Dict[str, str]:
    return {**_vendor(market_id, vendor_email), "date": date}


_SEAT_FIELDS = ("table_code", "tier", "table_choice", "cents", "group")


@dataclass(frozen=True)
class HandAmount:
    cents: int
    by: Optional[str]
    at: Optional[str]

    def to_stored(self) -> Dict[str, Any]:
        return {"cents": self.cents, "by": self.by, "at": self.at}

    @classmethod
    def from_stored(cls, doc: Any) -> Optional["HandAmount"]:
        if not isinstance(doc, Mapping):
            return None
        return cls(doc["cents"], doc.get("by"), doc.get("at"))


@dataclass(frozen=True)
class FreedSeat:
    seat: Seat
    by: Optional[str]
    at: Optional[str]

    def to_stored(self) -> Dict[str, Any]:
        return {"seat": _seat_stored(self.seat), "freed": {"by": self.by, "at": self.at}}

    def to_legacy(self) -> Dict[str, Any]:
        return {**_seat_stored(self.seat), "by": self.by, "at": self.at}


def _seat_from(doc: Mapping[str, Any]) -> Seat:
    return Seat(**{key: doc.get(key) for key in _SEAT_FIELDS})


def _seat_stored(seat: Seat) -> Dict[str, Any]:
    return {key: getattr(seat, key) for key in _SEAT_FIELDS}


@dataclass(frozen=True)
class FollowsSeat:
    kind = "follows_seat"

    def to_stored(self) -> None:
        return None


@dataclass(frozen=True)
class SetByHand:
    amount: HandAmount
    kind = "set"

    def to_stored(self) -> Dict[str, Any]:
        return {"kind": self.kind, "amount": self.amount.to_stored()}


@dataclass(frozen=True)
class Freed:
    freed: FreedSeat
    amount: Optional[HandAmount]
    kind = "freed"

    def to_stored(self) -> Dict[str, Any]:
        stored: Dict[str, Any] = {"kind": self.kind, **self.freed.to_stored()}
        if self.amount is not None:
            stored["amount"] = self.amount.to_stored()
        return stored


@dataclass(frozen=True)
class FreedWaived:
    freed: FreedSeat
    waiver_by: Optional[str]
    waiver_at: Optional[str]
    before: Optional[HandAmount]
    kind = "freed_waived"

    def to_stored(self) -> Dict[str, Any]:
        stored: Dict[str, Any] = {"kind": self.kind, **self.freed.to_stored(),
                                  "waiver": {"by": self.waiver_by, "at": self.waiver_at}}
        if self.before is not None:
            stored["before"] = self.before.to_stored()
        return stored


OwedState = Union[FollowsSeat, SetByHand, Freed, FreedWaived]


def owed_state_from_stored(doc: Optional[Mapping[str, Any]]) -> OwedState:
    if doc is None:
        return FollowsSeat()
    kind = doc.get("kind")
    if kind == SetByHand.kind:
        return SetByHand(HandAmount.from_stored(doc["amount"]) or _unreadable(doc))
    if kind in (Freed.kind, FreedWaived.kind):
        freed = FreedSeat(_seat_from(doc["seat"]), doc["freed"].get("by"), doc["freed"].get("at"))
        if kind == Freed.kind:
            return Freed(freed, HandAmount.from_stored(doc.get("amount")))
        return FreedWaived(freed, doc["waiver"].get("by"), doc["waiver"].get("at"),
                           HandAmount.from_stored(doc.get("before")))
    return _unreadable(doc)


def _unreadable(doc: Any) -> Any:
    raise ValueError(f"not an owed state this build reads: {doc!r}")


class OwedEvent(str, Enum):
    SEATED = "seated"
    FREED = "freed"
    FREED_WITH_DEDUCTION = "freed_with_deduction"
    DROPPED_BY_RUN = "dropped_by_run"
    ADMIN_SETS = "admin_sets"
    ADMIN_CALCULATED = "admin_calculated"


class OwedEventRefused(Exception):
    pass


class OwedDayChanged(Exception):
    pass


def on_day(state: OwedState, held: bool) -> OwedState:
    if held:
        if isinstance(state, Freed):
            return SetByHand(state.amount) if state.amount else FollowsSeat()
        if isinstance(state, FreedWaived):
            return SetByHand(state.before) if state.before else FollowsSeat()
        return state
    if isinstance(state, SetByHand):
        return FollowsSeat()
    return state


def next_owed_state(
    state: OwedState, event: OwedEvent, *, held: bool, cents: Optional[int] = None,
    seat: Optional[Seat] = None, by: Optional[str], at: Optional[str],
) -> OwedState:
    freed_line = isinstance(state, (Freed, FreedWaived)) and (
        not held or event in (OwedEvent.ADMIN_SETS, OwedEvent.ADMIN_CALCULATED))
    state = state if freed_line else on_day(state, held)
    standing = state.amount if isinstance(state, SetByHand) else None

    if event == OwedEvent.SEATED:
        return on_day(state, True)
    if event == OwedEvent.FREED:
        if not held:
            raise OwedEventRefused()
        return Freed(FreedSeat(_needed(seat, "seat"), by, at), standing)
    if event == OwedEvent.FREED_WITH_DEDUCTION:
        if held:
            return FreedWaived(FreedSeat(_needed(seat, "seat"), by, at), by, at, standing)
        if isinstance(state, Freed) and state.amount is None:
            return FreedWaived(state.freed, by, at, None)
        raise OwedEventRefused()
    if event == OwedEvent.DROPPED_BY_RUN:
        return FollowsSeat() if held else state
    if event == OwedEvent.ADMIN_SETS:
        amount = HandAmount(_needed(cents, "cents"), by, at)
        if freed_line:
            return Freed(state.freed, amount)
        if not held:
            raise OwedEventRefused()
        return SetByHand(amount)
    if event == OwedEvent.ADMIN_CALCULATED:
        if freed_line:
            return Freed(state.freed, None)
        if not held:
            raise OwedEventRefused()
        return FollowsSeat()
    raise ValueError(f"not an owed event: {event!r}")


def _needed(value: Any, name: str) -> Any:
    if value is None:
        raise ValueError(f"this event needs its {name}")
    return value


def legacy_fields(state: OwedState) -> Dict[str, Any]:
    freed: Optional[Dict[str, Any]] = None
    set_by_hand: Optional[Dict[str, Any]] = None
    if isinstance(state, (Freed, FreedWaived)):
        freed = state.freed.to_legacy()
    if isinstance(state, SetByHand):
        set_by_hand = state.amount.to_stored()
    elif isinstance(state, Freed) and state.amount is not None:
        set_by_hand = state.amount.to_stored()
    elif isinstance(state, FreedWaived):
        set_by_hand = {"cents": 0, "by": state.waiver_by, "at": state.waiver_at, "by_free": True}
        if state.before is not None:
            set_by_hand["replaced"] = state.before.to_stored()
    return {"freed": freed, "set_by_hand": set_by_hand}


def _legacy_of(doc: Mapping[str, Any]) -> Dict[str, Any]:
    return {"freed": doc.get("freed") or None, "set_by_hand": doc.get("set_by_hand") or None}


def derive_from_legacy(doc: Mapping[str, Any]) -> OwedState:
    freed = doc.get("freed")
    by_hand = doc.get("set_by_hand")
    if not isinstance(by_hand, Mapping) or not by_hand:
        by_hand = None
    if isinstance(freed, Mapping) and freed:
        seat = FreedSeat(_seat_from(freed), freed.get("by"), freed.get("at"))
        if by_hand is None:
            return Freed(seat, None)
        if by_hand.get("by_free"):
            return FreedWaived(seat, by_hand.get("by"), by_hand.get("at"),
                               HandAmount.from_stored(by_hand.get("replaced")))
        return Freed(seat, HandAmount.from_stored(by_hand))
    if by_hand is None:
        return FollowsSeat()
    if by_hand.get("by_free"):
        replaced = HandAmount.from_stored(by_hand.get("replaced"))
        return SetByHand(replaced) if replaced else FollowsSeat()
    return SetByHand(HandAmount.from_stored(by_hand))


def _named(doc: Mapping[str, Any]) -> str:
    return (f"market_id {doc.get(MARKET_ID_FIELD)}, date {doc.get('date')}, "
            f"record {doc.get('_id')}")


UNREADABLE = (KeyError, TypeError, ValueError, AttributeError)


def read_record(doc: Optional[Mapping[str, Any]]) -> Tuple[OwedState, bool]:
    if doc is None:
        return FollowsSeat(), True
    stored = doc.get("state")
    if stored is not None:
        try:
            state: Optional[OwedState] = owed_state_from_stored(stored)
        except UNREADABLE:
            state = None
        if state is not None and _legacy_of(doc) == legacy_fields(state):
            return state, True
        logger.warning("Owed record %s holds a state its legacy fields disagree with; read from "
                       "the legacy fields.", _named(doc))
    try:
        return derive_from_legacy(doc), False
    except UNREADABLE:
        logger.warning("Owed record %s could not be read; read as following the seat.",
                       _named(doc))
        return FollowsSeat(), False


def state_of(doc: Optional[Mapping[str, Any]]) -> OwedState:
    return read_record(doc)[0]


def _reading(doc: Optional[Mapping[str, Any]], state: OwedState, held: bool) -> OwedState:
    if doc is not None and not held and isinstance(state, SetByHand):
        logger.warning("Owed record %s holds an amount set by hand on a day not held; read as "
                       "following the seat.", _named(doc))
    return on_day(state, held)


OWED_TRIES = 3

OWNED_FIELDS = ("state", "freed", "set_by_hand", "revision")


@dataclass(frozen=True)
class OwedTransition:
    key: Dict[str, str]
    stored: OwedState
    before: OwedState
    after: OwedState
    record: Optional[Dict[str, Any]]
    revision: Optional[int]
    wrote: bool
    changed: bool
    record_id: Optional[Any]

    def undo(self) -> bool:
        if not self.wrote:
            return True
        if self.revision is None:
            raise ValueError("only a write that left a record is undone")
        still_written = {**self.key, "_id": self.record_id, "revision": self.revision}
        if self.record is None:
            return amounts_owed_collection.delete_one(still_written).deleted_count == 1
        restore: Dict[str, Any] = {}
        as_read = {field: self.record[field] for field in OWNED_FIELDS if field in self.record}
        if as_read:
            restore["$set"] = as_read
        lacked = {field: "" for field in OWNED_FIELDS if field not in self.record}
        if lacked:
            restore["$unset"] = lacked
        return amounts_owed_collection.update_one(still_written, restore).matched_count == 1


def _held_after(event: OwedEvent, held: bool) -> bool:
    if event == OwedEvent.SEATED:
        return True
    if event in (OwedEvent.FREED, OwedEvent.FREED_WITH_DEDUCTION, OwedEvent.DROPPED_BY_RUN):
        return False
    return held


def owed_day_transition(
    market_id: str, vendor_email: str, date: str, event: OwedEvent, *,
    held: Optional[Seat], by: Optional[str], cents: Optional[int] = None,
    seat: Optional[Seat] = None,
) -> OwedTransition:
    key = _owed_key(market_id, vendor_email, date)
    for _ in range(OWED_TRIES):
        doc = amounts_owed_collection.find_one(key)
        stored, trusted = read_record(doc)
        before = _reading(doc, stored, held is not None)
        after = next_owed_state(stored, event, held=held is not None, cents=cents, seat=seat,
                                by=by, at=_now())
        changed = before != on_day(after, _held_after(event, held is not None))
        if after == stored and trusted:
            return OwedTransition(key, stored, before, after, doc, None, False, changed, None)
        if doc is None:
            revision = 1
            try:
                inserted = amounts_owed_collection.insert_one(
                    {**key, "state": after.to_stored(), **legacy_fields(after),
                     "revision": revision})
            except DuplicateKeyError:
                continue
            return OwedTransition(key, stored, before, after, doc, revision, True, changed,
                                  inserted.inserted_id)
        read = doc.get("revision")
        holding = {**key, "_id": doc["_id"],
                   "revision": read if read is not None else {"$exists": False}}
        if isinstance(after, FollowsSeat):
            if amounts_owed_collection.delete_one(holding).deleted_count:
                return OwedTransition(key, stored, before, after, doc, None, True, changed,
                                      None)
            continue
        revision = (read or 0) + 1
        if amounts_owed_collection.update_one(holding, {"$set": {
                "state": after.to_stored(), **legacy_fields(after), "revision": revision,
        }}).matched_count:
            return OwedTransition(key, stored, before, after, doc, revision, True, changed,
                                  doc["_id"])
    raise OwedDayChanged()


def amounts_owed_for(market_id: str, vendor_email: str) -> Dict[str, Dict[str, Any]]:
    return {
        doc["date"]: doc
        for doc in amounts_owed_collection.find(_vendor(market_id, vendor_email))
    }


def amounts_owed_by_vendor(market_id: str) -> Dict[str, Dict[str, Dict[str, Any]]]:
    found: Dict[str, Dict[str, Dict[str, Any]]] = {}
    for doc in amounts_owed_collection.find({MARKET_ID_FIELD: market_id}):
        found.setdefault(doc.get(VENDOR_EMAIL_FIELD) or "", {})[doc["date"]] = doc
    return found


def records_that_may_move(market_id: str, dates: Iterable[str]) -> List[Dict[str, Any]]:
    dates = sorted(set(dates))
    either: List[Dict[str, Any]] = [{"freed": {"$type": "object"}}]
    if dates:
        either.append({"date": {"$in": dates}})
    return list(amounts_owed_collection.find({MARKET_ID_FIELD: market_id, "$or": either}))


def _line(date: str, seat: Seat, amount: Optional[HandAmount], *, by_free: bool = False,
          freed: Optional[FreedSeat] = None) -> Dict[str, Any]:
    return {
        "date": date,
        "tableCode": seat.table_code,
        "tier": seat.tier,
        "tableChoice": seat.table_choice,
        "group": seat.group,
        "priceCents": seat.cents,
        "owedCents": amount.cents if amount else seat.cents,
        "owedSetBy": amount.by if amount else None,
        "owedSetAt": amount.at if amount else None,
        "owedByFree": by_free,
        "freed": freed is not None,
        "freedAt": freed.at if freed else None,
        "freedBy": freed.by if freed else None,
    }


def lines(
    seats: Mapping[str, Seat], kept: Mapping[str, Mapping[str, Any]],
) -> List[Dict[str, Any]]:
    found = []
    for date in sorted({*seats, *kept}):
        held = seats.get(date)
        doc = kept.get(date)
        state = _reading(doc, state_of(doc), held is not None)
        if held is not None:
            found.append(_line(date, held, state.amount if isinstance(state, SetByHand) else None))
        elif isinstance(state, Freed):
            found.append(_line(date, state.freed.seat, state.amount, freed=state.freed))
        elif isinstance(state, FreedWaived):
            found.append(_line(date, state.freed.seat,
                               HandAmount(0, state.waiver_by, state.waiver_at),
                               by_free=True, freed=state.freed))
    return found


def _payment(doc: Mapping[str, Any]) -> Dict[str, Any]:
    edits = [change for change in doc.get("changes") or [] if change.get("what") == "edited"]
    return {
        "id": doc.get("id"),
        "kind": doc.get("kind") or PAYMENT,
        "cents": doc.get("cents"),
        "method": doc.get("method"),
        "paidOn": doc.get("paid_on"),
        "note": doc.get("note") or "",
        "recordedBy": doc.get("recorded_by"),
        "recordedAt": doc.get("recorded_at"),
        "editedBy": edits[-1]["by"] if edits else None,
        "editedAt": edits[-1]["at"] if edits else None,
        "removedBy": doc.get("removed_by"),
        "removedAt": doc.get("removed_at"),
    }


def account(
    currency: Optional[str], day_lines: List[Dict[str, Any]], paid: List[Dict[str, Any]],
) -> Dict[str, Any]:
    held: Dict[str, Any] = {
        "currency": currency,
        "lines": day_lines,
        "payments": [_payment(doc) for doc in paid],
        "owedCents": sum(line["owedCents"] or 0 for line in day_lines),
        "paidCents": sum(doc.get("cents") or 0 for doc in paid if not doc.get("removed_at")),
    }
    return {**held, "balanceState": balance_state(held), "compares": compares(held)}


OWES = "owes"
PAID_IN_FULL = "paid"
PAID_MORE = "over"
BALANCE_STATES = {OWES: "Owes", PAID_IN_FULL: "Paid in full", PAID_MORE: "Paid more than owed"}


def compares(vendor_account: Mapping[str, Any]) -> bool:
    return (vendor_account["currency"] is not None or bool(vendor_account["owedCents"])
            or vendor_account["paidCents"] < 0)


def balance_state(vendor_account: Mapping[str, Any]) -> Optional[str]:
    if not compares(vendor_account):
        return None
    balance = vendor_account["owedCents"] - vendor_account["paidCents"]
    if balance > 0:
        return OWES
    if balance < 0:
        return PAID_MORE
    return PAID_IN_FULL if vendor_account["owedCents"] > 0 else None


def offers_payment_states(
    currency: Optional[str], accounts: Mapping[str, Mapping[str, Any]],
) -> bool:
    return currency is not None or any(compares(held) for held in accounts.values())


def _figures(owed: int, paid: int, compared: bool = True) -> Dict[str, int]:
    return {"owedCents": owed, "paidCents": paid, "stillOwedCents": max(owed - paid, 0),
            "paidMoreCents": max(paid - owed, 0) if compared else 0}


def shares(cents: int, weights: List[int]) -> List[int]:
    total = sum(weights)
    whole = abs(cents)
    exact = [whole * weight for weight in weights]
    split = [part // total for part in exact]
    left = whole - sum(split)
    for i in sorted(range(len(weights)), key=lambda i: (-(exact[i] % total), i))[:left]:
        split[i] += 1
    return [-part for part in split] if cents < 0 else split


def market_summary(
    accounts: Mapping[str, Mapping[str, Any]], tier_order: List[str],
) -> Dict[str, Any]:
    vendors: List[Dict[str, Any]] = []
    totals = _figures(0, 0)
    by_tier: Dict[Optional[str], Dict[str, int]] = {}
    by_date: Dict[Optional[str], Dict[str, int]] = {}

    def add(into: Dict[str, int], owed: int, paid: int, compared: bool) -> None:
        for key, value in _figures(owed, paid, compared).items():
            into[key] += value

    for email in sorted(accounts):
        held = accounts[email]
        if not held["lines"] and not held["payments"]:
            continue
        compared = held["compares"]
        vendors.append({"email": email, "owedCents": held["owedCents"],
                        "paidCents": held["paidCents"], "balanceState": held["balanceState"],
                        "compares": compared})
        add(totals, held["owedCents"], held["paidCents"], compared)
        owed = [line["owedCents"] or 0 for line in held["lines"]]
        if not owed:
            parts = [(None, None, 0, held["paidCents"])] if held["paidCents"] else []
        else:
            paid = shares(held["paidCents"], owed if sum(owed) else [1] * len(owed))
            parts = [((line["tier"] or "").strip() or None, line["date"], cents, share)
                     for line, cents, share in zip(held["lines"], owed, paid)]
        for tier, date, cents, share in parts:
            add(by_tier.setdefault(tier, _figures(0, 0)), cents, share, compared)
            add(by_date.setdefault(date, _figures(0, 0)), cents, share, compared)

    def tier_place(tier: Optional[str]) -> Tuple[int, int, str]:
        if tier is None:
            return (2, 0, "")
        if tier in tier_order:
            return (0, tier_order.index(tier), tier)
        return (1, 0, tier)

    return {
        "vendors": vendors,
        "totals": totals,
        "byTier": [{"tier": tier, **by_tier[tier]} for tier in sorted(by_tier, key=tier_place)],
        "byDate": [{"date": date, **by_date[date]}
                   for date in sorted(by_date, key=lambda date: (date is None, date or ""))],
    }


def delete_for_market(market_id: str) -> int:
    query = {MARKET_ID_FIELD: market_id}
    return (
        payments_collection.delete_many(query).deleted_count
        + amounts_owed_collection.delete_many(query).deleted_count
    )
