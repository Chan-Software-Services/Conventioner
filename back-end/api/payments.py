import functools
import logging
import uuid
from typing import Any, Callable, Dict, Iterable, NamedTuple, Optional, Tuple

from pydantic import ValidationError
from pymongo.errors import DuplicateKeyError

import api.applications as ApplicationsApi
import api.market_actions as Actions
import api.markets as MarketsApi
from assignment.utils import convert_keys_to_snake_case
from client_errors import (
    BadRequestError, ConflictError, NotFoundError, field_named_copy, traceback_without_messages,
)
from datatypes import Market, PaymentEntry, VendorAssignmentResult
import history as History
import payments as Payments
import pricing as Pricing
from tombstone import live
from utils.email_address import normalized_email
from utils.request_body import string_field

logger = logging.getLogger(__name__)

MOST_OWED_CENTS = 10_000_000

NO_LINE = "That vendor holds no table that day, so nothing is owed for it."
NO_ENTRY = "This market has no such payment standing."
NOT_A_REQUEST_KEY = "A payment's request key must be a UUID."
OWED_KEPT_CHANGING = ("What this vendor owes for that day kept changing as it was saved, so "
                      "nothing was changed. Try again.")
OWED_CHANGED_UNDER_FREE = ("What this vendor owes for that day changed as the seat was freed, so "
                           "nothing was freed. Try again.")
ALREADY_RECORDED = {
    kind: f"This {kind} was already recorded, as it was first sent. Close this and edit it if it "
          f"should read differently."
    for kind in (Payments.PAYMENT, Payments.REFUND)
}
REQUEST_KEY = "requestKey"


ENTRY_CHANGED = {
    ("edit", False): "This {kind} changed while your change was being saved, so it was not saved. "
                     "It now reads as shown behind this: close this and edit it again if it "
                     "should still change.",
    ("edit", True): "This {kind} was removed while your change was being saved, so it was not "
                    "saved.",
    ("remove", False): "This {kind} changed while it was being removed, so it was not removed. It "
                       "now reads as shown behind this: close this and remove it again if it "
                       "should still go.",
    ("remove", True): "This {kind} was already removed.",
}


class AsItStands(ConflictError):
    def __init__(self, message: str, account: Dict[str, Any]):
        super().__init__(message)
        self.account = account

    def body(self) -> Dict[str, Any]:
        return {"error": self.message, "account": self.account}


class AlreadyRecorded(AsItStands):
    def __init__(self, kind: str, account: Dict[str, Any]):
        super().__init__(ALREADY_RECORDED[kind], account)


class EntryChangedMeanwhile(AsItStands):
    def __init__(self, asked: str, removed: bool, kind: str, account: Dict[str, Any]):
        super().__init__(ENTRY_CHANGED[(asked, removed)].format(kind=kind), account)


def seats_by_vendor(market: Market) -> Dict[str, Dict[str, Payments.Seat]]:
    groups = Pricing.Groups(market)
    answers = Pricing.vendor_answers(groups, market.id)
    seats: Dict[str, Dict[str, Payments.Seat]] = {}
    for row in MarketsApi.derive_market_table_rows(market):
        priced = {normalized_email(price["email"]): price
                  for price in Pricing.row_prices(groups, row, answers)}
        for email in dict.fromkeys(normalized_email(email) for email in row.assignment if email):
            price = priced.get(email) or {}
            seats.setdefault(email, {})[row.date] = Payments.Seat(
                row.table_code, row.tier, row.table_choice, price.get("cents"), price.get("group"))
    return seats


def _account(market: Market, vendor_email: str) -> Dict[str, Any]:
    pricing = market.setup_object.pricing if market.setup_object else None
    address = normalized_email(vendor_email)
    return Payments.account(
        pricing.currency if pricing else None,
        Payments.lines(seats_by_vendor(market).get(address, {}),
                       Payments.amounts_owed_for(market.id, address)),
        Payments.payments_for(market.id, address),
    )


def accounts(market: Market) -> Dict[str, Dict[str, Any]]:
    pricing = market.setup_object.pricing if market.setup_object else None
    seats = seats_by_vendor(market)
    kept = Payments.amounts_owed_by_vendor(market.id)
    paid = Payments.payments_by_vendor(market.id)
    return {
        address: Payments.account(
            pricing.currency if pricing else None,
            Payments.lines(seats.get(address, {}), kept.get(address, {})),
            paid.get(address, []),
        )
        for address in dict.fromkeys([*seats, *kept, *paid]) if address
    }


def vendor_account(market_id: str, vendor_email: str, requesting_user: str) -> Dict[str, Any]:
    market = MarketsApi._load_market_for(market_id, requesting_user, Actions.READ)
    return _account(market, vendor_email)


def market_payments(market_id: str, requesting_user: str) -> Dict[str, Any]:
    return market_money(MarketsApi._load_market_for(market_id, requesting_user, Actions.READ))


def market_money(market: Market) -> Dict[str, Any]:
    setup = market.setup_object
    currency = setup.pricing.currency if setup and setup.pricing else None
    tiers = [tier.name.strip() for tier in (setup.tiers if setup else [])]
    held = accounts(market)
    return {"currency": currency,
            "offersPaymentStates": Payments.offers_payment_states(currency, held),
            **Payments.market_summary(held, tiers)}


def _entry(body: Any, what: str) -> PaymentEntry:
    try:
        return PaymentEntry.model_validate(
            convert_keys_to_snake_case(body) if isinstance(body, dict) else body)
    except ValidationError as e:
        raise BadRequestError(field_named_copy(f"The {what} cannot be recorded", e)) from e


def _applicant(market_id: str, vendor_email: str) -> str:
    address = normalized_email(vendor_email)
    if not address or ApplicationsApi.find_application_by_email(market_id, address) is None:
        raise NotFoundError("This market has no application from that vendor.")
    return address


def _fields(doc: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    return {key: (doc or {}).get(key) or None for key in Payments.ENTRY_FIELDS}


def _request_key(body: Any) -> Tuple[Optional[str], Any]:
    if not isinstance(body, dict):
        return None, body
    rest = {key: value for key, value in body.items() if key != REQUEST_KEY}
    if body.get(REQUEST_KEY) is None:
        return None, rest
    sent = string_field(body, REQUEST_KEY) or ""
    try:
        spelled = str(uuid.UUID(sent))
    except ValueError:
        raise BadRequestError(NOT_A_REQUEST_KEY) from None
    if spelled != sent.lower():
        raise BadRequestError(NOT_A_REQUEST_KEY)
    return spelled, rest


def _first_recorded(market_id: str, request_key: Optional[str]) -> Optional[Dict[str, Any]]:
    return Payments.entry_with_request_key(market_id, request_key) if request_key else None


def _record_entry(
    market_id: str, vendor_email: str, body: Any, requesting_user: str, kind: str,
) -> Dict[str, Any]:
    row = Actions.RECORD_PAYMENT if kind == Payments.PAYMENT else Actions.ADJUST_PAID
    change = MarketsApi._market_change(market_id, requesting_user, row)
    market = change.market
    address = _applicant(market_id, vendor_email)
    request_key, fields = _request_key(body)
    entry = _entry(fields, kind)
    first = _first_recorded(market_id, request_key)
    if first is None:
        try:
            stored = Payments.record_payment(
                market_id, address, entry, requesting_user, kind, request_key)
        except DuplicateKeyError:
            first = _first_recorded(market_id, request_key)
            if first is None:
                raise
    if first is not None:
        if not Payments.same_entry(first, address, entry, kind):
            raise AlreadyRecorded(kind, _account(market, address))
        return _account(market, address)
    change.asked.record(
        kind=None if kind == Payments.PAYMENT else History.REFUND_RECORDED, vendors=[address],
        subject={"payment_id": stored["id"], "payment_kind": kind, **_currency(market)},
        detail=lambda: History.changes(_fields(None), _fields(stored)),
    )
    return _account(market, address)


def record_payment(
    market_id: str, vendor_email: str, body: Any, requesting_user: str,
) -> Dict[str, Any]:
    return _record_entry(market_id, vendor_email, body, requesting_user, Payments.PAYMENT)


def record_refund(
    market_id: str, vendor_email: str, body: Any, requesting_user: str,
) -> Dict[str, Any]:
    return _record_entry(market_id, vendor_email, body, requesting_user, Payments.REFUND)


def _change_entry(
    market_id: str, payment_id: str, requesting_user: str, body: Any = None,
) -> Dict[str, Any]:
    change = MarketsApi._market_change(market_id, requesting_user, Actions.ADJUST_PAID)
    market = change.market
    before = Payments.payment(market_id, str(payment_id or ""))
    if before is None:
        raise NotFoundError(NO_ENTRY)
    entry_kind = before.get("kind") or Payments.PAYMENT
    address = before.get("vendor_email") or ""
    asked = "remove" if body is None else "edit"
    if before.get("removed_at"):
        raise EntryChangedMeanwhile(asked, True, entry_kind, _account(market, address))
    try:
        if body is None:
            Payments.remove_payment(market_id, before, requesting_user)
            kind, recorded_after = History.PAYMENT_REMOVED, None
        else:
            entry = _entry(body, entry_kind)
            recorded_after = Payments.edit_payment(market_id, before, entry, requesting_user)
            kind = History.PAYMENT_EDITED
    except Payments.EntryChanged as changed:
        raise EntryChangedMeanwhile(asked, changed.removed, entry_kind,
                                    _account(market, address)) from None
    change.asked.record(
        kind=kind, vendors=[before.get("vendor_email")],
        subject={"payment_id": before["id"], "payment_kind": entry_kind, **_currency(market)},
        detail=lambda: History.changes(_fields(before), _fields(recorded_after)),
    )
    return _account(market, address)


def edit_payment(
    market_id: str, payment_id: str, body: Any, requesting_user: str,
) -> Dict[str, Any]:
    return _change_entry(market_id, payment_id, requesting_user, body)


def remove_payment(market_id: str, payment_id: str, requesting_user: str) -> Dict[str, Any]:
    return _change_entry(market_id, payment_id, requesting_user)


def _line(market: Market, address: str, date: str) -> Optional[Dict[str, Any]]:
    return next((line for line in _account(market, address)["lines"] if line["date"] == date),
                None)


def _owed_cents(body: Any) -> int:
    cents = body.get("cents") if isinstance(body, dict) else None
    if isinstance(cents, bool) or not isinstance(cents, int) or not 0 <= cents <= MOST_OWED_CENTS:
        raise BadRequestError(
            "An amount owed is a whole number of cents from 0 to 10000000 ($100,000.00).")
    return cents


def _currency(market: Market) -> Dict[str, Any]:
    return Pricing.pricing_subject(market.setup_object)


def _record_owed(
    market: Market, asked: History.Recorder, address: str, date: str, kind: str,
    before: Dict[str, Any], after: Optional[Dict[str, Any]], at: Optional[str] = None,
) -> None:
    asked.record(
        kind=kind, vendors=[address], subject={"date": date, **_currency(market)},
        detail=lambda: History.changes({"owed_cents": before["owedCents"]},
                                       {"owed_cents": (after or {}).get("owedCents")}),
        at=at,
    )


def _held(market: Market, address: str, date: str) -> Optional[Payments.Seat]:
    return seats_by_vendor(market).get(address, {}).get(date)


def _market_now(market_id: str) -> Optional[Market]:
    doc = MarketsApi.markets_collection.find_one(live({"id": market_id}))
    return None if doc is None else MarketsApi.market_from_document(doc)


def _holds_now(market_id: str, address: str, date: str) -> bool:
    market = _market_now(market_id)
    if market is None:
        return True
    return any(row.date == date and address in {normalized_email(email)
                                                 for email in row.assignment if email}
               for row in MarketsApi.derive_market_table_rows(market))


def _change_owed(
    change: MarketsApi.MarketChange, address: str, date: str, event: Payments.OwedEvent,
    kind: str, cents: Optional[int] = None,
) -> Dict[str, Any]:
    market, asked = change.market, change.asked
    before = _line(market, address, date)
    if before is None:
        raise NotFoundError(NO_LINE)
    try:
        moved = Payments.owed_day_transition(
            market.id, address, date, event, held=_held(market, address, date),
            by=asked.actor, cents=cents)
    except Payments.OwedEventRefused:
        raise NotFoundError(NO_LINE) from None
    except Payments.OwedDayChanged:
        raise ConflictError(OWED_KEPT_CHANGING) from None
    if (moved.wrote and isinstance(moved.after, Payments.SetByHand)
            and not _holds_now(market.id, address, date)):
        if moved.undo():
            raise NotFoundError(NO_LINE)
        account = _account(_market_now(market.id) or market, address)
        _record_owed(market, asked, address, date, kind, before,
                     {"owedCents": moved.after.amount.cents}, at=moved.after.amount.at)
        return account
    account = _account(market, address)
    if moved.changed:
        _record_owed(market, asked, address, date, kind, before,
                     _line(market, address, date))
    return account


def set_amount_owed(
    market_id: str, vendor_email: str, date: str, body: Any, requesting_user: str,
) -> Dict[str, Any]:
    change = MarketsApi._market_change(market_id, requesting_user, Actions.CHANGE_OWED)
    cents = _owed_cents(body)
    return _change_owed(change, normalized_email(vendor_email), date,
                        Payments.OwedEvent.ADMIN_SETS, History.OWED_SET, cents)


def use_calculated_price(
    market_id: str, vendor_email: str, date: str, requesting_user: str,
) -> Dict[str, Any]:
    change = MarketsApi._market_change(market_id, requesting_user, Actions.CHANGE_OWED)
    return _change_owed(change, normalized_email(vendor_email), date,
                        Payments.OwedEvent.ADMIN_CALCULATED, History.OWED_CALCULATED)


class KeptLine(NamedTuple):
    undo: Callable[[], bool]
    record_deduction: Callable[[], None]


def keep_freed_line(
    market: Market, vendor_email: str, date: str, by: str,
    deduct: Optional[History.Recorder] = None,
) -> KeptLine:
    address = normalized_email(vendor_email)
    seat = _held(market, address, date)
    if seat is None:
        return KeptLine(lambda: None, lambda: None)
    owed = _line(market, address, date) if deduct is not None else None
    event = (Payments.OwedEvent.FREED_WITH_DEDUCTION if deduct is not None
             else Payments.OwedEvent.FREED)
    try:
        moved = Payments.owed_day_transition(market.id, address, date, event, held=seat,
                                             seat=seat, by=by)
    except Payments.OwedDayChanged:
        raise ConflictError(OWED_CHANGED_UNDER_FREE) from None

    def record_deduction() -> None:
        if deduct is not None and owed is not None:
            _record_owed(market, deduct, address, date, History.OWED_SET, owed, {"owedCents": 0})

    return KeptLine(moved.undo, record_deduction)


def deduct_freed_day(
    market: Market, vendor_email: str, date: str, asked: History.Recorder,
) -> None:
    address = normalized_email(vendor_email)
    owed = _line(market, address, date)
    if owed is None:
        return
    try:
        moved = Payments.owed_day_transition(
            market.id, address, date, Payments.OwedEvent.FREED_WITH_DEDUCTION, held=None,
            by=asked.actor)
    except Payments.OwedEventRefused:
        return
    except Payments.OwedDayChanged:
        raise ConflictError(OWED_CHANGED_UNDER_FREE) from None
    if moved.changed:
        _record_owed(market, asked, address, date, History.OWED_SET, owed, {"owedCents": 0})


def _day(row: VendorAssignmentResult) -> Tuple[str, str]:
    return normalized_email(row.email), row.date


def assignment_written(
    asked: History.Recorder, *, seated: Iterable[VendorAssignmentResult],
    held_before: Iterable[VendorAssignmentResult], dropped: Iterable[VendorAssignmentResult],
) -> None:
    market_id, by = asked.market_id, asked.actor
    held = {_day(row): Payments.Seat(row.table_code, row.tier, row.table_choice, None)
            for row in held_before}
    events = {_day(row): Payments.OwedEvent.DROPPED_BY_RUN for row in dropped}
    events.update({_day(row): Payments.OwedEvent.SEATED for row in seated})
    if not events:
        return
    moving = {(doc.get(Payments.VENDOR_EMAIL_FIELD), doc.get("date"))
              for doc in Payments.records_that_may_move(market_id, {
                  date for (address, date), event in events.items()
                  if (address, date) not in held or event == Payments.OwedEvent.DROPPED_BY_RUN})}

    @functools.cache
    def market_now() -> Market:
        return MarketsApi.market_from_document(
            MarketsApi.markets_collection.find_one(live({"id": market_id})))

    for (address, date), event in events.items():
        if (address, date) not in moving:
            continue
        try:
            moved = Payments.owed_day_transition(market_id, address, date, event,
                                                 held=held.get((address, date)), by=by)
        except (Payments.OwedDayChanged, Payments.OwedEventRefused) as missed:
            logger.error("The owed day of market %s, date %s was not tidied after a write of the "
                         "assignment\n%s", market_id, date, traceback_without_messages(missed))
            continue
        if (event == Payments.OwedEvent.SEATED and (address, date) not in held and moved.wrote
                and isinstance(moved.stored, Payments.SetByHand)):
            _record_dropped(asked, market_now, address, date, moved.stored.amount,
                            held_no_table=True)
            continue
        if not moved.changed:
            continue
        if (event == Payments.OwedEvent.DROPPED_BY_RUN
                and isinstance(moved.before, Payments.SetByHand)):
            _record_dropped(asked, market_now, address, date, moved.before.amount)
        elif (address, date) not in held and isinstance(moved.before, Payments.FreedWaived):
            _record_taken_back(asked, market_now, address, date)


def _record_dropped(
    asked: History.Recorder, market_now: Callable[[], Market], address: str, date: str,
    amount: Payments.HandAmount, held_no_table: bool = False,
) -> None:
    flag = {"held_no_table": True} if held_no_table else {}
    asked.record(
        kind=History.OWED_DROPPED, vendors=[address],
        subject=lambda: {"date": date, **_currency(market_now()), "set_by": amount.by, **flag},
        detail=History.changes({"owed_cents": amount.cents}, {"owed_cents": None}))


def _record_taken_back(
    asked: History.Recorder, market_now: Callable[[], Market], address: str, date: str,
) -> None:
    def detail():
        line = _line(market_now(), address, date) or {}
        return History.changes({"owed_cents": 0}, {"owed_cents": line.get("owedCents")})

    def subject():
        return {"date": date, **_currency(market_now())}

    asked.record(kind=History.OWED_TAKEN_BACK, vendors=[address], subject=subject, detail=detail)
