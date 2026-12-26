from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple

from assignment.assignment import (
    NOTHING_TO_ASSIGN,
    IncompleteApplicationsError,
    assign_market,
    solver_vendors_for,
)
from assignment.utils import convert_keys_to_camel_case
from datatypes import (
    FULL_TABLE,
    TABLE_CHOICES,
    Market,
    MarketPhase,
    SectionObject,
    SetupObject,
    VendorAssignmentResult,
    table_code_for,
)
import api.applications as ApplicationsApi
import api.attendance as AttendanceApi
import api.market_actions as Actions
import api.markets as MarketsApi
import api.payments as PaymentsApi
import assignment.lifecycle as Lifecycle
import assignment.made_from as MadeFrom
from client_errors import BadRequestError, ConflictError, ForbiddenError
import essential_fields as EssentialFields
import history as History
from market_write import MarketChanged
from tombstone import live
from utils.email_address import normalized_email


class PlacementError(BadRequestError):
    pass


class AssignPhaseError(ConflictError):
    pass


class SeatTakenError(PlacementError):
    status = 409


VENDOR_IS_HERE = "vendor_is_here"


class VendorIsHere(ConflictError):
    def body(self) -> Dict[str, Any]:
        return {"error": self.message, "code": VENDOR_IS_HERE}


def _vendor_said(market_id: str, email: str) -> str:
    application = ApplicationsApi.find_application_by_email(market_id, email)
    return EssentialFields.display_name((application or {}).get("form_data") or {}) or email


def _ask_first_if_here(
    market: Market, date: str, seats: List[VendorAssignmentResult], while_here: bool,
) -> bool:
    here = []
    for seat in seats:
        record = AttendanceApi.checked_in_on(market.id, seat.email, date)
        if record is not None:
            here.append((_vendor_said(market.id, seat.email),
                         record.get("table_code") or seat.table_code))
    if here and not while_here:
        day = _said_day(date)
        if len(here) == 1:
            [(name, table)] = here
            raise VendorIsHere(f"{name} checked in at {_table_run(table)} for {day}. "
                               "Their check-in stays recorded there.")
        (first, first_table), (second, second_table) = here
        raise VendorIsHere(f"{first} checked in at {_table_run(first_table)} and {second} at "
                           f"{_table_run(second_table)} for {day}. Their check-ins stay recorded "
                           "there.")
    return bool(here)


def _seat_section(setup_object: SetupObject, table_code: str) -> Optional[SectionObject]:
    for section in setup_object.sections:
        for index in range(section.count):
            if table_code_for(section.name, index + 1) == table_code:
                return section
    return None


def _seat_taken_by(
    market: Market, placement: VendorAssignmentResult
) -> Optional[VendorAssignmentResult]:
    wants_whole_table = placement.table_choice == FULL_TABLE
    for existing in market.assignment_object.vendor_assignments:
        if existing.email == placement.email:
            continue
        if existing.date != placement.date or existing.table_code != placement.table_code:
            continue
        if (
            wants_whole_table
            or existing.table_choice == FULL_TABLE
            or existing.table_choice == placement.table_choice
        ):
            return existing
    return None


def has_applied(market_id: str, address: str) -> bool:
    return ApplicationsApi.find_application_by_email(market_id, address) is not None


def _applicant_address(market: Market, email: str) -> str:
    address = normalized_email(email)
    if not address:
        raise PlacementError("An assignment must name the vendor it assigns.")
    if not has_applied(market.id, address):
        raise PlacementError(
            f"{address} has no application in this market, so they cannot be given a seat. "
            "Add them as a vendor first."
        )
    return address


def _placement_for(
    market: Market, email: str, date: str, table_code: str, table_choice: str
) -> VendorAssignmentResult:
    setup_object = market.setup_object
    if setup_object is None:
        raise PlacementError("Market has no plan, so it has no tables to assign anyone to.")

    email = _applicant_address(market, email)

    if date not in {market_date.date for market_date in setup_object.market_dates}:
        raise PlacementError(f"{date!r} is not one of this market's dates.")

    section = _seat_section(setup_object, table_code)
    if section is None:
        raise PlacementError(f"This market's plan has no table {table_code!r}.")

    if table_choice not in TABLE_CHOICES:
        raise PlacementError(
            f"{table_choice!r} is not a seat. Expected one of: {', '.join(TABLE_CHOICES)}."
        )

    return VendorAssignmentResult(
        email=email,
        date=date,
        table_code=table_code,
        table_choice=table_choice,
        section=section.name,
        tier=section.tier.name if section.tier else "",
        location=section.location.name if section.location else "",
        hand_placed=True,
    )


ASSIGN_PHASE = MarketPhase.ASSIGNMENT


def assign_phase_refusal(phase: MarketPhase) -> Optional[str]:
    if phase is ASSIGN_PHASE:
        return None
    if phase is MarketPhase.DRAFT:
        return (
            "This market is still a draft. Plan it, take its applications in and review them - "
            "tables are allocated once the market reaches the assignment phase."
        )
    if phase is MarketPhase.APPLICATIONS:
        return (
            "This market's applications are still being reviewed. Decide every one, then move the "
            "market to the assignment phase to allocate tables."
        )
    if phase is MarketPhase.ARCHIVED:
        return MarketsApi.ARCHIVED_REFUSAL
    return (
        "The table allocation for this market is settled. Change a single assignment on the "
        "Assignments page instead of allocating tables again."
    )


RESULTS_PUBLISHED_REFUSAL = (
    "Results are published, so the table allocation is settled: applicants have been told whether "
    "they have a table, and allocating again could move them. Change a single assignment on the "
    "Assignments page instead."
)


def assign_refusal(market: Market) -> Optional[str]:
    return assign_phase_refusal(market.phase) or (
        RESULTS_PUBLISHED_REFUSAL if Lifecycle.results_published(market) else None
    )


def run_assignment(market_id: str, requesting_user: str) -> Tuple[Dict[str, Any], int]:
    change = MarketsApi._market_change(market_id, requesting_user, Actions.ASSIGN)
    market = change.market

    refusal = assign_refusal(market)
    if refusal is not None:
        raise AssignPhaseError(refusal)

    too_many_runs = MarketsApi.assignment_run_refusal(market, change.organization)
    if too_many_runs:
        return too_many_runs

    if market.setup_object is None:
        return {"error": "Market has no setup configured"}, 400

    try:
        vendors = solver_vendors_for(market)
    except IncompleteApplicationsError as incomplete:
        return {"error": incomplete.message(), "incomplete": incomplete.applicants()}, 400

    if not vendors:
        return {"error": NOTHING_TO_ASSIGN}, 400

    held_before = list(market.assignment_object.vendor_assignments)
    market.assignment_object.assignment_statistics = None
    assigned_market = assign_market(market, vendors)
    assignment = assigned_market.assignment_object

    Lifecycle.store(
        market, Lifecycle.Event.RUN, assignment.vendor_assignments,
        assignment_date=assignment.assignment_date,
        made_from=MadeFrom.fingerprint(market.setup_object, vendors, market.phase_history),
    )
    History.record_assignment_run(
        change.asked,
        placements_written=len(assignment.vendor_assignments),
        pins_preserved=sum(1 for row in assignment.vendor_assignments if row.hand_placed),
    )
    seated_after = {(normalized_email(row.email), row.date)
                    for row in assignment.vendor_assignments}
    PaymentsApi.assignment_written(
        change.asked, seated=assignment.vendor_assignments, held_before=held_before,
        dropped=[row for row in held_before
                 if (normalized_email(row.email), row.date) not in seated_after])

    payload = convert_keys_to_camel_case(assigned_market.model_dump())
    MarketsApi.leave_out_every_answer(payload)
    _organization, organization_dict = MarketsApi._load_organization_context(
        market.organization_id
    )
    if organization_dict:
        payload["organizationName"] = organization_dict.get("name")
    return payload, 200


def _table_run(table_code: str) -> str:
    return f"table {table_code}".replace(" ", "\u00a0")


def _said_day(date: str) -> str:
    try:
        day = datetime.strptime(date, "%Y-%m-%d")
    except ValueError:
        return date
    return f"{day:%b} {day.day}, {day.year}"


def write_placement(
    market_id: str, placement_data: Dict[str, Any], requesting_user: str
) -> Tuple[Dict[str, Any], int]:
    change = MarketsApi._market_change(market_id, requesting_user, Actions.ASSIGN)
    market = change.market

    placement = _placement_for(
        market,
        email=str(placement_data.get("email") or "").strip(),
        date=str(placement_data.get("date") or "").strip(),
        table_code=str(placement_data.get("table_code") or "").strip(),
        table_choice=str(placement_data.get("table_choice") or "").strip(),
    )

    occupant = _seat_taken_by(market, placement)
    if occupant is not None:
        raise SeatTakenError(
            f"{occupant.email} already holds {placement.table_code} "
            f"({occupant.table_choice}) on {_said_day(placement.date)}. "
            "Choose another seat, or swap the two vendors."
        )

    stored = market.assignment_object.vendor_assignments
    left = next((existing for existing in stored
                 if existing.email == placement.email and existing.date == placement.date), None)
    moved = left is not None and left.table_code != placement.table_code
    while_here = moved and _ask_first_if_here(
        market, placement.date, [left], placement_data.get("while_here") is True)
    kept = [
        existing
        for existing in stored
        if not (existing.email == placement.email and existing.date == placement.date)
    ]
    kept.append(placement)

    Lifecycle.store(market, Lifecycle.Event.PLACE, kept,
                    assignment_date=market.assignment_object.assignment_date)
    History.record_placed(change.asked, placement, left,
                          after_results=Lifecycle.results_published(market),
                          while_here=while_here)
    PaymentsApi.assignment_written(change.asked, seated=[placement],
                                   held_before=[left] if left else [], dropped=[])

    return {"placement": convert_keys_to_camel_case(placement.model_dump())}, 200


def remove_placement(
    market_id: str, email: str, date: str, requesting_user: str, deduct_owed: bool = False,
    while_here: bool = False,
) -> Tuple[Dict[str, Any], int]:
    change = MarketsApi._market_change(market_id, requesting_user, Actions.ASSIGN)
    market = change.market
    owed = (Actions.ask(Actions.CHANGE_OWED, requesting_user, market, change.organization)
            if deduct_owed else None)
    if owed is not None and owed.refused:
        raise ForbiddenError(owed.refused)

    email = (email or "").strip()
    date = (date or "").strip()
    if not email or not date:
        raise PlacementError("Removing an assignment must name the vendor and the date.")

    kept = [
        existing
        for existing in market.assignment_object.vendor_assignments
        if not (existing.email == email and existing.date == date)
    ]
    freed = [
        existing
        for existing in market.assignment_object.vendor_assignments
        if existing.email == email and existing.date == date
    ]
    if freed:
        here = _ask_first_if_here(market, date, freed[:1], while_here)
        kept_line = PaymentsApi.keep_freed_line(market, email, date, requesting_user,
                                                deduct=owed)
        try:
            Lifecycle.store(market, Lifecycle.Event.FREE, kept,
                            assignment_date=market.assignment_object.assignment_date)
        except MarketChanged:
            kept_line.undo()
            raise
        except BaseException:
            if _still_holds(market_id, email, date):
                kept_line.undo()
            raise
        for placement in freed:
            History.record_freed(
                change.asked, email, date, placement.table_code,
                after_results=Lifecycle.results_published(market), while_here=here,
            )
        kept_line.record_deduction()
    elif owed is not None:
        PaymentsApi.deduct_freed_day(market, email, date, owed)

    return {"removed": len(freed)}, 200


def _still_holds(market_id: str, email: str, date: str) -> bool:
    try:
        stored = MarketsApi.markets_collection.find_one(
            live({"id": market_id}), {"assignmentObject.vendorAssignments": 1})
    except Exception:  # noqa: BLE001 - the free's own error is the one that goes on
        return False
    rows = ((stored or {}).get("assignmentObject") or {}).get("vendorAssignments") or []
    return any(row.get("email") == email and row.get("date") == date for row in rows)


def swap_placements(
    market_id: str, date: str, first_email: str, second_email: str, requesting_user: str,
    while_here: bool = False,
) -> Tuple[Dict[str, Any], int]:
    change = MarketsApi._market_change(market_id, requesting_user, Actions.ASSIGN)
    market = change.market

    date = (date or "").strip()
    first_email = (first_email or "").strip()
    second_email = (second_email or "").strip()
    if not date or not first_email or not second_email:
        raise PlacementError("A swap must name a date and two vendors.")
    if first_email == second_email:
        raise PlacementError("A vendor cannot swap seats with themselves.")

    placements = list(market.assignment_object.vendor_assignments)
    held = {
        placement.email: index
        for index, placement in enumerate(placements)
        if placement.date == date
    }
    for email in (first_email, second_email):
        if email not in held:
            raise PlacementError(f"{email} holds no table on {date}, so there is nothing to swap.")
        _applicant_address(market, email)

    first, second = placements[held[first_email]], placements[held[second_email]]
    here = _ask_first_if_here(market, date, [first, second], while_here)
    seat_fields = ("table_code", "table_choice", "section", "tier", "location")
    placements[held[first_email]] = first.model_copy(update={
        **{field: getattr(second, field) for field in seat_fields}, "hand_placed": True,
    })
    placements[held[second_email]] = second.model_copy(update={
        **{field: getattr(first, field) for field in seat_fields}, "hand_placed": True,
    })

    Lifecycle.store(market, Lifecycle.Event.PLACE, placements,
                    assignment_date=market.assignment_object.assignment_date)
    History.record_swapped(
        change.asked,
        date,
        placements[held[first_email]],
        placements[held[second_email]],
        after_results=Lifecycle.results_published(market),
        while_here=here,
    )

    PaymentsApi.assignment_written(
        change.asked, seated=[placements[held[first_email]], placements[held[second_email]]],
        held_before=[first, second], dropped=[])

    return {
        "placements": [
            convert_keys_to_camel_case(placements[held[first_email]].model_dump()),
            convert_keys_to_camel_case(placements[held[second_email]].model_dump()),
        ]
    }, 200
