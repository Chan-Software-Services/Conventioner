from typing import Any, Dict, Iterable, List, Optional, Set, Tuple

import api.applications as ApplicationsApi
import api.attendance as AttendanceApi
import api.markets as MarketsApi
import api.payments as PaymentsApi
import application_status as ReviewState
import essential_fields as EF
import result_outcome as ResultOutcome
from assignment.vendor_input import SolverVendor, solver_vendors_from_applications
from datatypes import (
    LEGACY_STAGE_PHASES, Application, ApplicationStatus, ApplicationType, FormField, Market,
    MarketPhase, MarketTableRow, PhaseEntry, SetupObject,
)
from assignment.utils import convert_keys_to_camel_case
from utils.email_address import normalized_email

CHOICE_TYPES = ("select", "multi_select", "checkbox")
GROUPS = ("all", "approved", "assigned")

_TICKED = "Yes"
_UNTICKED = "No"


def stats_for_market(market: Market) -> Dict[str, Any]:
    form = market.application_form
    applications = ApplicationsApi.list_applications_for_market(market.id)
    figures = {
        "applicants": {**count_applicants(applications), **intake_window(market.phase_history)},
        "answers": count_answers(
            form.fields if form else [], applications, ResultOutcome.seated_addresses(market),
        ),
        "room": count_room(market, applications),
        "checkIn": count_check_in(market),
    }
    counted = _counted(market)
    figures["fill"] = count_fill(counted)
    figures["headlines"] = {"placements": count_placements(counted), "money": count_money(market)}
    return figures


def _counted(market: Market) -> Optional[MarketsApi.CountedAssignment]:
    if not market.assignment_object.vendor_assignments:
        return None
    return MarketsApi.counted_assignment(market)


def count_placements(counted: Optional[MarketsApi.CountedAssignment]) -> Optional[Dict[str, int]]:
    if counted is None:
        return None
    statistics = counted.statistics
    return {
        "tableDaysUsed": statistics.total_assigned_tables,
        "tableDays": statistics.total_tables,
        "tableDaysFree": MarketsApi.table_days_free(counted.rows),
        "unassigned": len(statistics.unassigned_vendors),
    }


def count_fill(counted: Optional[MarketsApi.CountedAssignment]) -> Optional[Dict[str, Any]]:
    if counted is None:
        return None
    return fill_of(counted.market.setup_object, counted.rows)


def fill_of(setup: Optional[SetupObject], rows: Iterable[MarketTableRow]) -> Dict[str, Any]:
    tables: Dict[Tuple[str, str], int] = {}
    used: Dict[Tuple[str, str], int] = {}
    tiers: Dict[str, Optional[str]] = {}
    for row in rows:
        key = (row.section, row.date)
        tables[key] = tables.get(key, 0) + 1
        used[key] = used.get(key, 0) + (1 if any(row.assignment_slots) else 0)
        tiers.setdefault(row.section, row.tier or None)
    planned = setup.market_dates if setup else []
    dates = _in_order([entry.date for entry in planned], [date for _, date in tables])
    sections = _in_order(
        [section.name for section in setup.sections] if setup else [], list(tiers))
    return {
        "dates": dates,
        "sections": [
            {"section": section, "tier": tiers[section], "cells": [
                {"date": date, "used": used.get((section, date), 0),
                 "tables": tables.get((section, date), 0)}
                for date in dates
            ]}
            for section in sections if section in tiers
        ],
    }


def _in_order(planned: List[str], found: List[str]) -> List[str]:
    present = set(found)
    return list(dict.fromkeys([name for name in planned if name in present] + found))


def count_check_in(market: Market) -> Optional[Dict[str, Any]]:
    document = convert_keys_to_camel_case(market.model_dump())
    if not AttendanceApi.market_ran(document):
        return None
    return AttendanceApi.check_in_counts(document)


def count_money(market: Market) -> Optional[Dict[str, Any]]:
    money = PaymentsApi.market_money(market)
    if money["currency"] is None or not money["vendors"]:
        return None
    totals = money["totals"]
    return {
        "currency": money["currency"],
        **{key: totals[key] for key in ("owedCents", "paidCents", "stillOwedCents")},
    }


def count_applicants(applications: List[Dict[str, Any]]) -> Dict[str, Any]:
    statuses: Dict[str, int] = {}
    states: Dict[str, int] = {state.value: 0 for state in ReviewState.Served}
    submitted: List[str] = []
    added = 0
    for application in applications:
        status = str(application.get("status") or "")
        statuses[status] = statuses.get(status, 0) + 1
        try:
            served = ReviewState.state_of(application).served
        except ValueError:
            served = None
        if served is not None:
            states[served.value] += 1
        if ReviewState.is_added(application):
            added += 1
        elif application.get("submitted_at"):
            submitted.append(str(application["submitted_at"]))
    return {
        "total": len(applications),
        "addedByHand": added,
        "statuses": statuses,
        "states": states,
        "submittedAt": submitted,
    }


def intake_window(record: Iterable[PhaseEntry]) -> Dict[str, Optional[str]]:
    opened: Optional[PhaseEntry] = None
    closed: Optional[PhaseEntry] = None
    for entry in record:
        phase = entry.phase
        if phase in LEGACY_STAGE_PHASES:
            phase = MarketPhase.APPLICATIONS.value
        if opened is None:
            if phase == MarketPhase.APPLICATIONS.value:
                opened = entry
        elif phase == MarketPhase.ASSIGNMENT.value:
            closed = entry
            break
    return {
        "openedAt": opened.entered_at if opened else None,
        "closedAt": closed.entered_at if closed else None,
    }


def count_room(market: Market, applications: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    setup = market.setup_object
    dates = list(dict.fromkeys(entry.date for entry in setup.market_dates)) if setup else []
    if not dates:
        return None
    tiers = list(dict.fromkeys(tier.name for tier in setup.tiers))
    vendors = _asking(market, applications)

    def halves(date: str, tier: Optional[str] = None) -> int:
        return sum(
            _halves_wanted(vendor) for vendor in vendors
            if date in vendor.available_dates
            and (tier is None or vendor.accepts_tier_on(date, tier))
        )

    def tier_tables(tier: str) -> int:
        return sum(
            section.count for section in setup.sections
            if section.tier is not None and section.tier.name == tier
        )

    return {
        "dates": [
            {"date": date, "asked": _tables(halves(date)),
             "tables": sum(section.count for section in setup.sections)}
            for date in dates
        ],
        "tiers": [
            {"tier": tier, "asked": _tables(sum(halves(date, tier) for date in dates)),
             "tables": tier_tables(tier) * len(dates)}
            for tier in tiers
        ] if len(tiers) >= 2 else [],
    }


def _asking(market: Market, applications: List[Dict[str, Any]]) -> List[SolverVendor]:
    asking = [
        Application(**document) for document in applications
        if document.get("status") != ApplicationStatus.REVIEWER_REJECTED.value
        and document.get("application_type") in (None, ApplicationType.MAIN.value)
    ]
    vendors, _incomplete = solver_vendors_from_applications(
        asking, EF.effective_essential_options_for_market(market), lenient=True,
    )
    return vendors


def _halves_wanted(vendor: SolverVendor) -> int:
    return 1 if vendor.table_choice == EF.TABLE_CHOICE_HALF else 2


def _tables(halves: int) -> Any:
    return halves // 2 if halves % 2 == 0 else halves / 2


def count_answers(
    fields: Iterable[FormField], applications: List[Dict[str, Any]], seated: Set[str],
) -> Dict[str, Any]:
    groups: Dict[str, List[Dict[str, Any]]] = {
        "all": applications,
        "approved": [
            a for a in applications if a.get("status") == ApplicationStatus.REVIEWER_APPROVED.value
        ],
        "assigned": [
            a for a in applications
            if normalized_email(a.get("applicant_email") or "") in seated
        ],
    }
    charted = sorted(
        (field for field in fields if field.type in CHOICE_TYPES), key=lambda field: field.order)
    return {
        "groups": {group: len(members) for group, members in groups.items()},
        "questions": [
            {
                "key": field.key,
                "label": field.label,
                "type": field.type,
                "answers": {group: _rows(field, members) for group, members in groups.items()},
            }
            for field in charted
        ],
    }


def _rows(field: FormField, applications: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    offered = _offered(field)
    counts = {option: 0 for option in offered}
    other = none = 0
    for application in applications:
        given = _given(field, ApplicationsApi.effective_answers(application).get(field.key))
        if not given:
            none += 1
            continue
        for option in offered:
            if option in given:
                counts[option] += 1
        if given - set(offered):
            other += 1
    rows = [{"kind": "option", "answer": option, "count": counts[option]} for option in offered]
    if other:
        rows.append({"kind": "other", "count": other})
    if none:
        rows.append({"kind": "none", "count": none})
    return rows


def _offered(field: FormField) -> List[str]:
    if field.type == "checkbox":
        return [_TICKED, _UNTICKED]
    return list(dict.fromkeys(str(option).strip() for option in field.options))


def _given(field: FormField, value: Any) -> Set[str]:
    if field.type == "checkbox" and isinstance(value, bool):
        return {_TICKED if value else _UNTICKED}
    values = value if isinstance(value, list) else [value]
    return {str(item).strip() for item in values if item is not None and str(item).strip()}
