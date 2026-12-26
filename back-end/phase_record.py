from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable, Dict, FrozenSet, List, Optional

from assignment.utils import convert_keys_to_camel_case
from datatypes import LEGACY_STAGE_PHASES, MarketPhase, PhaseEntry, phase_from_market_document
from market_documents import market_doc_field, market_doc_key


def phase_entry(phase: str, by: Optional[str]) -> PhaseEntry:
    return PhaseEntry(phase=phase, entered_at=datetime.now(timezone.utc).isoformat(), by=by)


def _stored(entry: PhaseEntry) -> Dict[str, Any]:
    return convert_keys_to_camel_case(entry.model_dump())


def _record(document: Dict[str, Any]) -> List[Dict[str, Any]]:
    record = market_doc_field(document, "phase_history")
    if not isinstance(record, list):
        return []
    return [entry for entry in record if isinstance(entry, dict)]


def push_entries(document: Dict[str, Any], to_phase: str, by: Optional[str]) -> Dict[str, Any]:
    entries = [_stored(phase_entry(to_phase, by))]
    if not _record(document):
        current = phase_from_market_document(document).value
        entries.insert(0, _stored(PhaseEntry(phase=current, entered_at=None, by=None)))
    return {market_doc_key("phase_history"): {"$each": entries}}


@dataclass(frozen=True)
class PhasesReached:
    phases: FrozenSet[str]
    complete: bool

    @property
    def ran(self) -> bool:
        return MarketPhase.MARKET_DAYS.value in self.phases


def phases_reached(
    document: Dict[str, Any], checked_in: Callable[[str], bool],
) -> PhasesReached:
    record = _record(document)
    entered = {
        MarketPhase.APPLICATIONS.value if entry["phase"] in LEGACY_STAGE_PHASES else entry["phase"]
        for entry in record if isinstance(entry.get("phase"), str)
    }
    entered.add(phase_from_market_document(document).value)

    first = record[0] if record else {}
    if first.get("phase") == MarketPhase.DRAFT.value and first.get(market_doc_key("entered_at")):
        return PhasesReached(frozenset(entered), complete=True)

    entered.add(MarketPhase.DRAFT.value)
    form = market_doc_field(document, "application_form")
    if isinstance(form, dict) and form.get(market_doc_key("published_at")):
        entered.add(MarketPhase.APPLICATIONS.value)
    assignment = market_doc_field(document, "assignment_object")
    if isinstance(assignment, dict) and assignment.get(market_doc_key("vendor_assignments")):
        entered.add(MarketPhase.ASSIGNMENT.value)
    if checked_in(document.get("id", "")):
        entered.add(MarketPhase.MARKET_DAYS.value)
    return PhasesReached(frozenset(entered), complete=False)
