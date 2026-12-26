from dataclasses import dataclass
from enum import Enum
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple

from datatypes import SetupObject, table_code_for
from essential_fields import TABLE_CHOICE_FULL, TABLE_CHOICE_HALF
from assignment.vendor_input import SolverVendor


class PlacementReason(str, Enum):
    NOT_AVAILABLE = "not_available"
    AT_THEIR_LIMIT = "at_their_limit"
    AT_MARKET_CEILING = "at_market_ceiling"
    NO_TABLE_AT_THEIR_TIER = "no_table_at_their_tier"
    TAKEN = "taken"
    FREE = "free"


@dataclass(frozen=True)
class UnplacedDate:
    email: str
    date: str
    reason: PlacementReason


def _placement_key(placement: Any, field: str) -> str:
    if isinstance(placement, dict):
        return str(placement.get(field) or "")
    return str(getattr(placement, field, "") or "")


def _placement_flag(placement: Any, field: str) -> bool:
    if isinstance(placement, dict):
        return bool(placement.get(field))
    return bool(getattr(placement, field, False))


def _occupies_whole_table(table_choice: str) -> bool:
    return "half" not in table_choice.strip().lower()


def _wants_a_whole_table(vendor: SolverVendor) -> bool:
    return vendor.table_choice == TABLE_CHOICE_FULL


def unplaced_dates(
    setup_object: Optional[SetupObject],
    vendors: Iterable[SolverVendor],
    placements: Sequence[Any],
) -> List[UnplacedDate]:
    if setup_object is None:
        return []

    dates = [market_date.date for market_date in setup_object.market_dates]
    sections = list(setup_object.sections)
    ceiling = setup_object.assignment_options.max_assignments_per_vendor

    placed: Set[Tuple[str, str]] = set()
    occupancy: Dict[Tuple[str, str], List[str]] = {}
    for placement in placements:
        email = _placement_key(placement, "email").strip().lower()
        date = _placement_key(placement, "date")
        if email and date:
            placed.add((email, date))
        table_code = _placement_key(placement, "table_code")
        if date and table_code:
            occupancy.setdefault((date, table_code), []).append(
                _placement_key(placement, "table_choice")
            )

    unplaced: List[UnplacedDate] = []
    for vendor in vendors:
        email = (vendor.email or "").strip().lower()
        dates_held = sum(1 for date in dates if (email, date) in placed)
        for date in dates:
            if (email, date) in placed:
                continue
            unplaced.append(
                UnplacedDate(
                    email=email,
                    date=date,
                    reason=_reason_for(vendor, date, sections, occupancy, dates_held, ceiling),
                )
            )
    return unplaced


def _reason_for(
    vendor: SolverVendor,
    date: str,
    sections: Sequence[Any],
    occupancy: Dict[Tuple[str, str], List[str]],
    dates_held: int,
    ceiling: Optional[int],
) -> PlacementReason:
    if date not in vendor.available_dates:
        return PlacementReason.NOT_AVAILABLE

    if vendor.max_dates is not None and dates_held >= vendor.max_dates and (
        ceiling is None or vendor.max_dates <= ceiling
    ):
        return PlacementReason.AT_THEIR_LIMIT
    if ceiling is not None and dates_held >= ceiling:
        return PlacementReason.AT_MARKET_CEILING

    acceptable = [
        section for section in sections
        if section.count > 0
        and vendor.accepts_tier_on(date, section.tier.name if section.tier else None)
    ]
    if not acceptable:
        return PlacementReason.NO_TABLE_AT_THEIR_TIER

    wants_whole = _wants_a_whole_table(vendor)
    for section in acceptable:
        for index in range(1, section.count + 1):
            occupants = occupancy.get((date, table_code_for(section.name, index)), [])
            if not occupants:
                return PlacementReason.FREE
            if wants_whole:
                continue
            if len(occupants) == 1 and not _occupies_whole_table(occupants[0]):
                return PlacementReason.FREE
    return PlacementReason.TAKEN


class PlacementOverride(str, Enum):
    NOT_APPROVED = "not_approved"
    TIER = "tier"
    DATE = "date"
    TABLE_CHOICE = "table_choice"
    MAX_DATES = "max_dates"


@dataclass(frozen=True)
class OverriddenPlacement:
    email: str
    date: str
    table_code: str
    overrides: Tuple[PlacementOverride, ...]


def _overrides_of(
    vendor: SolverVendor, placement: Any, was_asked_their_dates: bool = True,
) -> Tuple[PlacementOverride, ...]:
    date = _placement_key(placement, "date")
    found: List[PlacementOverride] = []

    offered_the_date = date in vendor.available_dates
    if was_asked_their_dates and not offered_the_date:
        found.append(PlacementOverride.DATE)

    tier = _placement_key(placement, "tier")
    if offered_the_date and tier and not vendor.accepts_tier_on(date, tier):
        found.append(PlacementOverride.TIER)

    seated_whole = _occupies_whole_table(_placement_key(placement, "table_choice"))
    if vendor.table_choice == TABLE_CHOICE_FULL and not seated_whole:
        found.append(PlacementOverride.TABLE_CHOICE)
    elif vendor.table_choice == TABLE_CHOICE_HALF and seated_whole:
        found.append(PlacementOverride.TABLE_CHOICE)

    return tuple(found)


def _holding_more_dates_than_asked(
    placements: Sequence[Any], by_address: Dict[str, SolverVendor],
) -> Set[str]:
    held: Dict[str, Set[str]] = {}
    for placement in placements:
        address = _placement_key(placement, "email").strip().lower()
        date = _placement_key(placement, "date")
        if address in by_address and date:
            held.setdefault(address, set()).add(date)

    past_their_number: Set[str] = set()
    for address, dates in held.items():
        asked = by_address[address].max_dates
        if asked is not None and len(dates) > asked:
            past_their_number.add(address)
    return past_their_number


def _by_address(vendors: Iterable[SolverVendor]) -> Dict[str, SolverVendor]:
    return {(vendor.email or "").strip().lower(): vendor for vendor in vendors}


def _outside(
    vendors: Iterable[SolverVendor], in_the_run: Dict[str, SolverVendor],
) -> Dict[str, SolverVendor]:
    return {
        address: vendor for address, vendor in _by_address(vendors).items()
        if address not in in_the_run
    }


def overridden_placements(
    vendors: Iterable[SolverVendor], placements: Sequence[Any],
    not_approved: Iterable[SolverVendor] = (),
    added_by_hand: Iterable[SolverVendor] = (),
) -> List[OverriddenPlacement]:
    in_the_run = _by_address(vendors)
    refused = _outside(not_approved, in_the_run)
    added = _outside(added_by_hand, in_the_run)
    compared = {**added, **refused, **in_the_run}
    past_their_number = _holding_more_dates_than_asked(placements, compared)

    overridden: List[OverriddenPlacement] = []
    for placement in placements:
        if not _placement_flag(placement, "hand_placed"):
            continue
        address = _placement_key(placement, "email").strip().lower()
        vendor = compared.get(address)
        if vendor is None:
            continue
        overrides: Tuple[PlacementOverride, ...] = ()
        if address in refused:
            overrides += (PlacementOverride.NOT_APPROVED,)
        offers_no_date_unasked = address in added and not vendor.available_dates
        overrides += _overrides_of(
            vendor, placement, was_asked_their_dates=not offers_no_date_unasked)
        if address in past_their_number:
            overrides += (PlacementOverride.MAX_DATES,)
        if overrides:
            overridden.append(
                OverriddenPlacement(
                    email=address,
                    date=_placement_key(placement, "date"),
                    table_code=_placement_key(placement, "table_code"),
                    overrides=overrides,
                )
            )
    return overridden


def orphaned_pins(
    setup_object: Optional[SetupObject], placements: Sequence[Any],
) -> List[Any]:
    if setup_object is None:
        return [p for p in placements if _placement_flag(p, "hand_placed")]

    dates = {market_date.date for market_date in setup_object.market_dates}
    seats = {
        table_code_for(section.name, index)
        for section in setup_object.sections
        for index in range(1, section.count + 1)
    }

    return [
        placement for placement in placements
        if _placement_flag(placement, "hand_placed")
        and (
            _placement_key(placement, "date") not in dates
            or _placement_key(placement, "table_code") not in seats
        )
    ]
