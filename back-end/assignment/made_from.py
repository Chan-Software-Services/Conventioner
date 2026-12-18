import hashlib
import json
from dataclasses import asdict, replace
from typing import Any, Dict, List, Optional

from assignment.vendor_input import SolverVendor, approved_solver_vendors
from datatypes import (
    LEGACY_STAGE_PHASES, AssignmentOptionObject, Market, MarketPhase, PhaseEntry, SetupObject,
)
from essential_fields import effective_essential_options_for_market

GROUPS = ("rules", "plan", "applications", "review")


def assignment_rules(plan: Optional[SetupObject]) -> Dict[str, Any]:
    if plan is None:
        return {"priority": [], "assignment_options": AssignmentOptionObject().model_dump()}
    return {
        "priority": [rule.model_dump() for rule in plan.priority],
        "assignment_options": plan.assignment_options.model_dump(),
    }


def _plan(plan: Optional[SetupObject]) -> Dict[str, Any]:
    if plan is None:
        return {}
    return {
        "market_dates": sorted(date.date for date in plan.market_dates),
        "tiers": [tier.model_dump() for tier in plan.tiers],
        "locations": [location.model_dump() for location in plan.locations],
        "sections": [section.model_dump() for section in plan.sections],
    }


def _plain(value: Any) -> Any:
    if isinstance(value, (set, frozenset)):
        return sorted(_plain(item) for item in value)
    if isinstance(value, dict):
        return {key: _plain(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_plain(item) for item in value]
    return value


def _applications(vendors: List[SolverVendor]) -> List[Dict[str, Any]]:
    return sorted(
        (_plain(_as_fingerprinted(vendor)) for vendor in vendors),
        key=lambda vendor: vendor["application_id"],
    )


_ADDED_SINCE_FINGERPRINTS = {"table_share_also": ()}


def _as_fingerprinted(vendor: SolverVendor) -> Dict[str, Any]:
    fields = asdict(vendor)
    for name, nothing in _ADDED_SINCE_FINGERPRINTS.items():
        if fields.get(name) == nothing:
            del fields[name]
    return fields


def _review(phase_history: List[PhaseEntry]) -> str:
    stage = MarketPhase.APPLICATIONS.value
    entered, before = 0, None
    for entry in phase_history:
        phase = stage if entry.phase in LEGACY_STAGE_PHASES else entry.phase
        if phase == stage and before != stage:
            entered += 1
        before = phase
    return str(entered)


def _digest(value: Any) -> str:
    return hashlib.sha256(
        json.dumps(value, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")
    ).hexdigest()


def fingerprint(
    plan: Optional[SetupObject], vendors: List[SolverVendor], phase_history: List[PhaseEntry],
) -> Dict[str, str]:
    return {
        "rules": _digest(assignment_rules(plan)),
        "plan": _digest(_plan(plan)),
        "applications": _digest(_applications(vendors)),
        "review": _review(phase_history),
    }


def _recorded(market: Market) -> Optional[Dict[str, str]]:
    recorded = market.assignment_object.made_from
    if not recorded or not market.assignment_object.vendor_assignments:
        return None
    return recorded


def review_reopened_since_run(market: Market) -> bool:
    recorded = _recorded(market)
    if recorded is None or "review" not in recorded:
        return False
    return recorded["review"] != _review(market.phase_history)


def changed_since_run(market: Market) -> List[str]:
    recorded = _recorded(market)
    if recorded is None:
        return []
    vendors, incomplete = approved_solver_vendors(
        market.id, effective_essential_options_for_market(market)
    )
    now = fingerprint(market.setup_object, vendors, market.phase_history)
    now["applications"] = _applications_digest(vendors, incomplete)
    return [group for group in GROUPS if group in recorded and recorded[group] != now[group]]


def _applications_digest(vendors: List[SolverVendor], incomplete: List[Any]) -> str:
    digest = _digest(_applications(vendors))
    return _digest([digest, sorted(map(str, incomplete))]) if incomplete else digest


def applications_now(market: Market, without: Optional[str] = None) -> str:
    vendors, incomplete = approved_solver_vendors(
        market.id, effective_essential_options_for_market(market)
    )
    if without is not None:
        vendors = [replace(vendor, custom_answers={
            key: answer for key, answer in vendor.custom_answers.items() if key != without})
            for vendor in vendors]
    return _applications_digest(vendors, incomplete)
