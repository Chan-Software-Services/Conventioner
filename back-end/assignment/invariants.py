from collections import defaultdict
from dataclasses import dataclass
from typing import TYPE_CHECKING, Dict, Iterable, List, Optional, Sequence, Set, Tuple

from datatypes import (
    FULL_TABLE, HALF_TABLE_LEFT, HALF_TABLE_RIGHT,
    SectionObject, SetupObject, VendorAssignmentResult, table_code_for, table_code_sort_key,
)
from essential_fields import TABLE_CHOICE_FULL

if TYPE_CHECKING:
    from assignment.vendor_input import SolverVendor


PIN_NOT_KEPT = "a pin was not kept"
HAND_PLACED_BY_NOBODY = "a hand-placed row nobody placed"
OUTSIDE_THE_RUN = "an assignment for someone outside the run"
DATE_NOT_RUN = "a date the market does not run"
TABLE_NOT_IN_PLAN = "a table the plan does not have"
TABLE_MISDESCRIBED = "an assignment that misdescribes its table"
SEAT_NOT_ON_TABLE = "a seat the table does not have"
DAY_THEY_CANNOT_COME = "a day they cannot come"
TIER_NOT_CHOSEN = "a tier they did not choose that day"
HALF_FOR_WHOLE_TABLE = "a half for a vendor who asked for a whole table"
TWO_ON_ONE_DAY = "two assignments for one vendor on one day"
OVER_THEIR_LIMIT = "more days than their limit"
SEAT_TAKEN_TWICE = "a seat taken twice"

RULES = (
    PIN_NOT_KEPT,
    HAND_PLACED_BY_NOBODY,
    OUTSIDE_THE_RUN,
    DATE_NOT_RUN,
    TABLE_NOT_IN_PLAN,
    TABLE_MISDESCRIBED,
    SEAT_NOT_ON_TABLE,
    DAY_THEY_CANNOT_COME,
    TIER_NOT_CHOSEN,
    HALF_FOR_WHOLE_TABLE,
    TWO_ON_ONE_DAY,
    OVER_THEIR_LIMIT,
    SEAT_TAKEN_TWICE,
)

SEATS_HELD: Dict[str, Tuple[str, ...]] = {
    FULL_TABLE: ("left", "right"),
    HALF_TABLE_LEFT: ("left",),
    HALF_TABLE_RIGHT: ("right",),
}

NOBODY_IN_THE_RUN = "outside the run"

MESSAGE_LIMIT = 10


@dataclass(frozen=True)
class Breach:
    rule: str
    date: Optional[str]
    table_code: Optional[str]
    application_ids: Tuple[str, ...]

    def describe(self) -> str:
        where = "".join((
            f" at {self.table_code}" if self.table_code is not None else "",
            f" on {self.date}" if self.date is not None else "",
        ))
        return f"{self.rule}{where} ({', '.join(self.application_ids)})"


class BrokenAllocationError(RuntimeError):
    def __init__(self, breaches: Sequence[Breach]):
        self.breaches = tuple(breaches)
        super().__init__(self.message())

    def message(self) -> str:
        shown = "; ".join(breach.describe() for breach in self.breaches[:MESSAGE_LIMIT])
        rest = len(self.breaches) - MESSAGE_LIMIT
        more = f"; and {rest} more" if rest > 0 else ""
        return f"The table allocation breaks the solver's rules, so it was not kept: {shown}{more}"


def require_sound_allocation(
    setup: SetupObject,
    vendors: Sequence["SolverVendor"],
    pins: Sequence[VendorAssignmentResult],
    orphaned_pins: Sequence[VendorAssignmentResult],
    assignments: Sequence[VendorAssignmentResult],
) -> None:
    breaches = allocation_breaches(setup, vendors, pins, orphaned_pins, assignments)
    if breaches:
        raise BrokenAllocationError(breaches)


def allocation_breaches(
    setup: SetupObject,
    vendors: Sequence["SolverVendor"],
    pins: Sequence[VendorAssignmentResult],
    orphaned_pins: Sequence[VendorAssignmentResult],
    assignments: Sequence[VendorAssignmentResult],
) -> List[Breach]:
    by_email = {vendor.email: vendor for vendor in vendors}
    market_dates = {market_date.date for market_date in setup.market_dates}
    sections_by_table: Dict[str, SectionObject] = {
        table_code_for(section.name, n): section
        for section in setup.sections
        for n in range(1, section.count + 1)
    }
    pin_keys = {_key(pin) for pin in pins}
    orphan_keys = {_key(orphan) for orphan in orphaned_pins}
    row_keys = {_key(row) for row in assignments}

    def who(email: str) -> str:
        vendor = by_email.get(email)
        return vendor.application_id if vendor is not None else NOBODY_IN_THE_RUN

    breaches: List[Breach] = []

    def breach(rule: str, date: Optional[str], table_code: Optional[str], emails: Iterable[str]):
        ids = tuple(sorted({who(email) for email in emails}))
        breaches.append(Breach(rule, date, table_code, ids))

    for pin in pins:
        if _key(pin) not in row_keys:
            breach(PIN_NOT_KEPT, pin.date, pin.table_code, [pin.email])

    for row in assignments:
        if row.hand_placed and _key(row) not in pin_keys:
            breach(HAND_PLACED_BY_NOBODY, row.date, row.table_code, [row.email])

    solver_rows = [row for row in assignments if not row.hand_placed]
    for row in solver_rows:
        _judge_solver_row(row, by_email.get(row.email), market_dates, sections_by_table, breach)

    rows_by_vendor_and_date: Dict[Tuple[str, str], List[VendorAssignmentResult]] = defaultdict(list)
    for row in assignments:
        rows_by_vendor_and_date[(row.email, row.date)].append(row)
    for (email, date), rows in rows_by_vendor_and_date.items():
        if len(rows) > 1 and any(not row.hand_placed for row in rows):
            breach(TWO_ON_ONE_DAY, date, None, [email])

    ceiling = setup.assignment_options.max_assignments_per_vendor
    dates_held: Dict[str, Set[str]] = defaultdict(set)
    for row in assignments:
        if row.date in market_dates:
            dates_held[row.email].add(row.date)
    for email in {row.email for row in solver_rows}:
        vendor = by_email.get(email)
        if vendor is None:
            continue
        limits = [limit for limit in (ceiling, vendor.max_dates) if limit is not None]
        if limits and len(dates_held[email]) > min(limits):
            breach(OVER_THEIR_LIMIT, None, None, [email])

    holders: Dict[Tuple[str, str, str], List[VendorAssignmentResult]] = defaultdict(list)
    for row in assignments:
        if row.hand_placed and _key(row) in orphan_keys:
            continue
        for seat in SEATS_HELD.get(row.table_choice, ()):
            holders[(row.date, row.table_code, seat)].append(row)
    taken_twice: Dict[Tuple[str, str], Set[str]] = defaultdict(set)
    for (date, table_code, _seat), rows in holders.items():
        if len(rows) > 1 and any(not row.hand_placed for row in rows):
            taken_twice[(date, table_code)].update(row.email for row in rows)
    for (date, table_code), emails in taken_twice.items():
        breach(SEAT_TAKEN_TWICE, date, table_code, emails)

    return sorted(breaches, key=_order)


def _judge_solver_row(row, vendor, market_dates, sections_by_table, breach) -> None:
    if vendor is None:
        breach(OUTSIDE_THE_RUN, row.date, row.table_code, [row.email])
        return
    if row.date not in market_dates:
        breach(DATE_NOT_RUN, row.date, row.table_code, [row.email])
    section = sections_by_table.get(row.table_code)
    if section is None:
        breach(TABLE_NOT_IN_PLAN, row.date, row.table_code, [row.email])
    else:
        described = (
            section.name,
            section.tier.name if section.tier else "",
            section.location.name if section.location else "",
        )
        if (row.section, row.tier, row.location) != described:
            breach(TABLE_MISDESCRIBED, row.date, row.table_code, [row.email])
    if row.table_choice not in SEATS_HELD:
        breach(SEAT_NOT_ON_TABLE, row.date, row.table_code, [row.email])
    if row.date not in vendor.available_dates:
        breach(DAY_THEY_CANNOT_COME, row.date, row.table_code, [row.email])
    if section is not None and not vendor.accepts_tier_on(
        row.date, section.tier.name if section.tier else None
    ):
        breach(TIER_NOT_CHOSEN, row.date, row.table_code, [row.email])
    if vendor.table_choice == TABLE_CHOICE_FULL and row.table_choice != FULL_TABLE:
        breach(HALF_FOR_WHOLE_TABLE, row.date, row.table_code, [row.email])


def _key(row: VendorAssignmentResult) -> Tuple:
    return tuple(row.model_dump().values())


def _order(breach: Breach) -> Tuple:
    return (
        RULES.index(breach.rule),
        breach.date or "",
        table_code_sort_key(breach.table_code or ""),
        breach.application_ids,
    )
