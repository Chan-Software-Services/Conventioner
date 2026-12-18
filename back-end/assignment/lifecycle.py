import logging
from enum import Enum
from typing import Any, Dict, List, Mapping, NamedTuple, Optional, Sequence

from assignment.made_from import changed_since_run, review_reopened_since_run
from assignment.utils import convert_keys_to_camel_case
from datatypes import (
    AssignmentObject, AssignmentState, Market, MarketPhase, VendorAssignmentResult,
)
from market_documents import market_doc_key
from market_write import document_as_read, write_market

logger = logging.getLogger(__name__)

LEGACY_MADE_FROM: Dict[str, str] = {"legacy": "before-fingerprints"}


class Allocation(str, Enum):
    NONE = "none"
    PINNED = "pinned"
    CURRENT = "current"
    STALE = "stale"
    PUBLISHED = "published"
    CHANGED_SINCE_PUBLISHED = "changed_since_published"


class Event(str, Enum):
    PLACE = "place"
    FREE = "free"
    RUN = "run"


class Derived(NamedTuple):
    state: AssignmentState
    made_from: Optional[Dict[str, str]]


def derived_state(assignment_object: AssignmentObject) -> Derived:
    rows = assignment_object.vendor_assignments
    made_from = assignment_object.made_from
    if made_from:
        return Derived(AssignmentState.RUN, made_from)
    if not rows:
        return Derived(AssignmentState.NONE, None)
    if all(row.hand_placed for row in rows):
        return Derived(AssignmentState.PINNED, None)
    return Derived(AssignmentState.RUN, LEGACY_MADE_FROM)


def _agrees(state: AssignmentState, assignment_object: AssignmentObject) -> bool:
    has_rows = bool(assignment_object.vendor_assignments)
    has_made_from = bool(assignment_object.made_from)
    if state is AssignmentState.RUN:
        return has_made_from
    if state is AssignmentState.PINNED:
        return has_rows and not has_made_from
    return not has_rows and not has_made_from


def stored_state_agrees(assignment_object: AssignmentObject) -> bool:
    stored = assignment_object.state
    return stored is not None and _agrees(stored, assignment_object)


def state_of(assignment_object: AssignmentObject, market_id: str) -> AssignmentState:
    stored = assignment_object.state
    if stored_state_agrees(assignment_object):
        return stored
    derived = derived_state(assignment_object).state
    if stored is not None:
        logger.warning(
            "Market %s stores assignment state %s, but its rows read as %s; read as %s",
            market_id, stored.value, derived.value, derived.value)
    return derived


def next_state(
    state: AssignmentState, event: Event, rows_after: Sequence[VendorAssignmentResult],
) -> AssignmentState:
    if event is Event.RUN or state is AssignmentState.RUN:
        return AssignmentState.RUN
    if event is Event.PLACE:
        return AssignmentState.PINNED
    if state is AssignmentState.PINNED and rows_after:
        return AssignmentState.PINNED
    return AssignmentState.NONE


def store(
    market: Market,
    event: Event,
    rows: List[VendorAssignmentResult],
    *,
    assignment_date: str,
    made_from: Optional[Dict[str, str]] = None,
) -> None:
    if (event is Event.RUN) != (made_from is not None):
        raise RuntimeError(
            "lifecycle.store: a run records what it was made from, and nothing else does"
            f" (event {event.value}, made_from {'given' if made_from is not None else 'None'})")
    state = next_state(state_of(market.assignment_object, market.id), event, rows)
    written: Dict[str, Any] = {
        "assignmentObject.vendorAssignments": [
            convert_keys_to_camel_case(placement.model_dump()) for placement in rows
        ],
        "assignmentObject.assignmentDate": assignment_date,
        "assignmentObject.assignmentStatistics": None,
        "assignmentObject.state": state.value,
    }
    holds = []
    if made_from is not None:
        written["assignmentObject.madeFrom"] = made_from
        holds.append(market_doc_key("results_published"))
    elif state is AssignmentState.RUN and not market.assignment_object.made_from:
        written["assignmentObject.madeFrom"] = LEGACY_MADE_FROM
    assignment_key = market_doc_key("assignment_object")
    read_revision = (document_as_read(market).get(assignment_key) or {}).get("revision")
    write_market(market, {"$set": written}, holds=holds,
                 revisions={f"{assignment_key}.revision": read_revision})


def _stale(market: Market, changed: Optional[Sequence[str]]) -> bool:
    if market.phase is MarketPhase.ASSIGNMENT:
        return bool(changed if changed is not None else changed_since_run(market))
    if market.phase is MarketPhase.APPLICATIONS:
        return review_reopened_since_run(market)
    return False


def allocation(
    market: Market, *, changed: Optional[Sequence[str]] = None, judge_stale: bool = True,
) -> Allocation:
    assignment_object = market.assignment_object
    if market.results_published:
        published_revision = assignment_object.published_revision
        if published_revision is None or published_revision == assignment_object.revision:
            return Allocation.PUBLISHED
        return Allocation.CHANGED_SINCE_PUBLISHED
    state = state_of(assignment_object, market.id)
    if state is AssignmentState.NONE:
        return Allocation.NONE
    if state is AssignmentState.PINNED:
        return Allocation.PINNED
    if judge_stale and _stale(market, changed):
        return Allocation.STALE
    return Allocation.CURRENT


def results_out(standing: Allocation) -> bool:
    return standing in (Allocation.PUBLISHED, Allocation.CHANGED_SINCE_PUBLISHED)


def results_published(market: Market) -> bool:
    return results_out(allocation(market, judge_stale=False))


ALREADY_PUBLISHED = "Results are already published."
PUBLISHED_IN_ASSIGNMENT = (
    "Results are published once tables have been allocated, so each applicant is told whether "
    "they have a table."
)
NOTHING_ALLOCATED = "Allocate tables first: results tell each applicant whether they have a table."
PINS_ONLY = (
    "Only tables assigned by hand are stored. Allocate tables first: allocating keeps them and "
    "assigns every other approved vendor, so each applicant is told whether they have a table."
)
OUT_OF_DATE = (
    "The table allocation is out of date. Allocate tables again before publishing, so applicants "
    "are told what the market will hold."
)
NOBODY_HAS_A_TABLE = (
    "Nobody has a table in this allocation, so every applicant would read that they did not get "
    "one. Allocate tables again, or assign tables, before publishing."
)


def publish_refusal(
    market: Market, *, changed: Optional[Sequence[str]] = None,
) -> Optional[str]:
    standing = allocation(market, changed=changed)
    if results_out(standing):
        return ALREADY_PUBLISHED
    if market.phase is not MarketPhase.ASSIGNMENT:
        return PUBLISHED_IN_ASSIGNMENT
    if standing is Allocation.NONE:
        return NOTHING_ALLOCATED
    if standing is Allocation.PINNED:
        return PINS_ONLY
    if standing is Allocation.STALE:
        return OUT_OF_DATE
    if not market.assignment_object.vendor_assignments:
        return NOBODY_HAS_A_TABLE
    return None


def may_publish(market: Market) -> bool:
    return publish_refusal(market) is None


def may_go_live(market: Market) -> bool:
    return results_published(market) and bool(market.assignment_object.vendor_assignments)


NOTHING_ALLOCATED_TO_GO_LIVE = (
    "No tables have been allocated for this market, so its vendor page could not tell anyone "
    "where to stand. Allocate tables first."
)
PINS_ONLY_TO_GO_LIVE = (
    "Only tables assigned by hand are stored, so every other approved vendor would read that they "
    "did not get one. Allocate tables first: allocating keeps the tables you assigned."
)
NOBODY_SEATED_AFTER_RESULTS = (
    "Nobody has a table, so this market's vendor page could not tell anyone where to stand. "
    "Results are published, so tables are not allocated again: assign each one by hand."
)
NOBODY_SEATED_SETTLED = (
    "Nobody has a table, so this market's vendor page could not tell anyone where to stand. "
    "The table allocation for this market is settled, so tables are not allocated again: assign "
    "each one by hand."
)


class Remedy(str, Enum):
    RUN = "run"
    BY_HAND = "by_hand"


class Refusal(NamedTuple):
    message: str
    remedy: Remedy


def unallocated_refusal(market: Market) -> Optional[Refusal]:
    standing = allocation(market, judge_stale=False)
    seated = bool(market.assignment_object.vendor_assignments)
    if standing is Allocation.PINNED:
        return Refusal(PINS_ONLY_TO_GO_LIVE, Remedy.RUN)
    if seated and standing is not Allocation.NONE:
        return None
    if results_out(standing):
        return Refusal(NOBODY_SEATED_AFTER_RESULTS, Remedy.BY_HAND)
    if market.phase is not MarketPhase.ASSIGNMENT:
        return Refusal(NOBODY_SEATED_SETTLED, Remedy.BY_HAND)
    return Refusal(NOTHING_ALLOCATED_TO_GO_LIVE, Remedy.RUN)


def publish(document: Mapping[str, Any]) -> None:
    assignment_key = market_doc_key("assignment_object")
    revision = (document.get(assignment_key) or {}).get("revision") or 0
    results_key = market_doc_key("results_published")
    write_market(document, {"$set": {
        results_key: True,
        f"{assignment_key}.publishedRevision": revision,
    }}, holds=(results_key, f"{assignment_key}.revision"))
