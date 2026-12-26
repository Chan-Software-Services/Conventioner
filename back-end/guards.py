from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional
from urllib.parse import quote

import api.applications as ApplicationsApi
import application_status as ReviewState
import assignment.lifecycle as Lifecycle
from assignment.utils import convert_keys_to_camel_case
from datatypes import ApplicationStatus, IntakeMode, Market, MarketPhase
import layout as Layout
from essential_fields import (
    TIER_PREFERENCE_KEY,
    effective_essential_options_for_market,
    plan_derived_asked_keys,
)
from placement_reasons import orphaned_pins
import pricing as Pricing
from rejection_rules import Rulebook
from review_highlights import highlights_decided


@dataclass
class PreconditionResult:
    id: str
    passed: bool
    message: str
    resolution_link: Optional[str] = None
    resolution_label: Optional[str] = None
    resolution_action: Optional[str] = None

    def __post_init__(self) -> None:
        if self.resolution_link and not self.resolution_label:
            raise ValueError(f"{self.id}: a resolution_link needs a resolution_label to name it")
        if self.resolution_label and not self.resolution_link:
            raise ValueError(f"{self.id}: a resolution_label needs a resolution_link to lead to")
        if self.resolution_link and not self.resolution_action:
            raise ValueError(f"{self.id}: a resolution_link needs the resolution_action it takes")
        if self.resolution_action and not self.resolution_link:
            raise ValueError(f"{self.id}: a resolution_action needs a resolution_link to lead to")

    def payload(self) -> Dict[str, Any]:
        return convert_keys_to_camel_case(asdict(self))


class FormHasFieldsGuard:
    id: str = "form_has_fields"
    description: str = "Application form asks at least one question"

    def evaluate(self, market: Market, db) -> PreconditionResult:
        form = market.application_form
        custom_fields = 0 if form is None else len(form.fields)
        essential_questions = len(
            plan_derived_asked_keys(effective_essential_options_for_market(market))
        )
        if custom_fields == 0 and essential_questions == 0:
            return PreconditionResult(
                id=self.id,
                passed=False,
                message=(
                    "The application form asks nothing. "
                    "Add market dates, tiers or sections so the form can ask the essential "
                    "questions, or add a custom field, before the market can leave draft."
                ),
                resolution_link=None,
            )
        return PreconditionResult(id=self.id, passed=True, message="")


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


_LAST_DAY_TO_END = timedelta(hours=12)


def _earliest_calendar_day() -> str:
    return (_utc_now() - _LAST_DAY_TO_END).date().isoformat()


class SetupHasDatesGuard:
    id: str = "setup_has_dates"
    description: str = "The market has dates, none of them passed"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        setup = market.setup_object
        dates = sorted({d.date for d in setup.market_dates}) if setup else []
        if not dates:
            return PreconditionResult(
                id=self.id, passed=False,
                resolution_link="setup", resolution_label="Pick market dates",
                resolution_action="change-setup",
                message="This market has no market dates. Pick them on Market Setup's calendar.",
            )
        earliest = _earliest_calendar_day()
        passed = [date for date in dates if date < earliest]
        if passed:
            return PreconditionResult(
                id=self.id, passed=False,
                resolution_link="setup", resolution_label="Change the dates",
                resolution_action="change-setup",
                message=(
                    f"{len(passed)} of this market's dates "
                    f"{'has' if len(passed) == 1 else 'have'} already passed: "
                    f"{', '.join(passed)}. Change them on Market Setup."
                ),
            )
        return PreconditionResult(id=self.id, passed=True, message="")


class SetupHasALocationGuard:
    id: str = "setup_has_a_location"
    description: str = "The market has a location"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        setup = market.setup_object
        if setup and any(location.name.strip() for location in setup.locations):
            return PreconditionResult(id=self.id, passed=True, message="")
        return PreconditionResult(
            id=self.id, passed=False,
            resolution_link="setup", resolution_label="Add a location",
            resolution_action="change-setup",
            message="This market has no location. Add one on Market Setup.",
        )


class EveryTierHasTablesGuard:
    id: str = "every_tier_has_tables"
    description: str = "Every tier has a section with tables"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        setup = market.setup_object
        planned = setup.sections if setup else []
        floorplans = [
            floorplan for floorplan in (Layout.laid_out(setup) if setup else [])
            if not floorplan.follows_plan
        ]
        laid_out = {floorplan.location_id for floorplan in floorplans}
        on_a_layout = [s for s in planned if s.location is not None and s.location.id in laid_out]
        sections = [s for s in planned if s.count > 0]
        if not sections:
            holding = {floorplan.location_id for floorplan in floorplans if floorplan.tables}
            if holding:
                beside = [s for s in on_a_layout if s.location.id in holding]
                if beside:
                    return self._to_the_layout(
                        beside[0],
                        "No table is in a section yet. Put the "
                        f"{self._location_of(setup, beside[0])} layout's tables in its sections.",
                    )
                return PreconditionResult(
                    id=self.id, passed=False,
                    resolution_link="setup", resolution_label="Add sections",
                    resolution_action="change-setup",
                    message=(
                        "This market's tables are in no section yet. Add sections on Market "
                        "Setup's Section setup card, then put the tables in them on the layout."
                    ),
                )
            if on_a_layout:
                first = on_a_layout[0]
                return self._to_the_layout(
                    first,
                    "This market has no tables yet. Put tables in its sections on the "
                    f"{self._location_of(setup, first)} layout.",
                )
            return PreconditionResult(
                id=self.id, passed=False,
                resolution_link="setup", resolution_label="Add tables",
                resolution_action="change-setup",
                message="This market has no tables yet. Add a section with tables on Market Setup.",
            )
        with_tables = {s.tier.name for s in sections if s.tier and s.tier.name}
        bare = [
            t.name for t in (setup.tiers if setup else []) if t.name and t.name not in with_tables
        ]
        if not bare:
            return PreconditionResult(id=self.id, passed=True, message="")
        laid_out_of = {}
        for section in on_a_layout:
            if section.tier and section.tier.name:
                laid_out_of.setdefault(section.tier.name, section)
        if bare[0] in laid_out_of:
            section = laid_out_of[bare[0]]
            return self._to_the_layout(
                section,
                f"Tier {bare[0]} has no tables. Put tables in its section {section.name} on the "
                f"{self._location_of(setup, section)} layout, or remove the tier on Market Setup.",
            )
        typed = [name for name in bare if name not in laid_out_of]
        return PreconditionResult(
            id=self.id, passed=False,
            resolution_link="setup", resolution_label="Give every tier tables",
            resolution_action="change-setup",
            message=(
                f"{'Tier' if len(typed) == 1 else 'Tiers'} {', '.join(typed)} "
                f"{'has' if len(typed) == 1 else 'have'} no tables. Give each a section with "
                "tables on Market Setup, or remove it."
            ),
        )

    @staticmethod
    def _location_of(setup, section) -> str:
        return next(place.name for place in setup.locations if place.id == section.location.id)

    def _to_the_layout(self, section, message: str) -> PreconditionResult:
        return PreconditionResult(
            id=self.id, passed=False,
            resolution_link=f"layout/{quote(section.location.id, safe='')}",
            resolution_label="Open the layout",
            resolution_action="change-setup",
            message=message,
        )


class LayoutTablesHaveSectionsGuard:
    id: str = "layout_tables_have_sections"
    description: str = "Every table of a layout is in a section"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        setup = market.setup_object
        for floorplan in Layout.laid_out(setup) if setup else []:
            loose = len(Layout.tables_in_no_section(floorplan, setup))
            if not loose:
                continue
            location = next(
                place.name for place in setup.locations if place.id == floorplan.location_id)
            one = loose == 1
            return PreconditionResult(
                id=self.id, passed=False,
                resolution_link=f"layout/{quote(floorplan.location_id, safe='')}",
                resolution_label="Open the layout",
                resolution_action="change-setup",
                message=(
                    f"{location}'s layout has {loose} {'table' if one else 'tables'} in no "
                    f"section. Put {'it' if one else 'them'} in a section or remove "
                    f"{'it' if one else 'them'}."
                ),
            )
        return PreconditionResult(id=self.id, passed=True, message="")


class PriceGroupsStandGuard:
    id: str = "price_groups_stand"
    description: str = "Every price group's conditions are on the form"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        broken = Pricing.Groups(market).broken()
        if not broken:
            return PreconditionResult(id=self.id, passed=True, message="")
        names = ", ".join(f"“{name}”" for name in broken)
        many = len(broken) > 1
        return PreconditionResult(
            id=self.id, passed=False,
            resolution_link="setup", resolution_label="Fix the price groups",
            resolution_action="change-setup",
            message=(
                f"The price {'groups' if many else 'group'} {names} "
                f"{'have' if many else 'has'} a condition on a question or an answer the form no "
                "longer asks. Change or remove it on Market Setup's Pricing card."
            ),
        )


class NoApplicationsYetGuard:
    id: str = "no_applications_yet"
    description: str = "No applications have been submitted yet"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        count = ApplicationsApi.count_applications_for_market(market.id)
        if count > 0:
            app_word = "application is" if count == 1 else "applications are"
            return PreconditionResult(
                id=self.id,
                passed=False,
                message=(
                    f"{count} {app_word} already in, so this market cannot return to draft. The "
                    "questions are fixed once anyone has applied or been imported."
                ),
                resolution_link=None,
            )
        return PreconditionResult(id=self.id, passed=True, message="")


class AssignmentComputedGuard:
    id: str = "assignment_computed"
    description: str = "Tables have been allocated"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        refusal = Lifecycle.unallocated_refusal(market)
        if refusal is None:
            return PreconditionResult(id=self.id, passed=True, message="")
        if refusal.remedy is Lifecycle.Remedy.BY_HAND:
            return PreconditionResult(
                id=self.id,
                passed=False,
                message=refusal.message,
                resolution_link="assignments",
                resolution_label="Assign tables",
                resolution_action="assign",
            )
        return PreconditionResult(
            id=self.id,
            passed=False,
            message=refusal.message,
            resolution_link="settings",
            resolution_label="Allocate tables",
            resolution_action="assign",
        )


class AssignmentNotBeforeReviewGuard:
    id: str = "assignment_after_review"
    description: str = "Tables were allocated after the review last closed"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        if not Lifecycle.review_reopened_since_run(market):
            return PreconditionResult(id=self.id, passed=True, message="")
        return PreconditionResult(
            id=self.id,
            passed=False,
            message=(
                "The review was reopened after tables were allocated. Allocate tables again "
                "before the market goes live."
            ),
            resolution_link="settings",
            resolution_label="Allocate tables",
            resolution_action="assign",
        )


class ResultsPublishedGuard:
    id: str = "results_published"
    description: str = "Results are published to vendors"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        if Lifecycle.results_published(market):
            return PreconditionResult(id=self.id, passed=True, message="")
        return PreconditionResult(
            id=self.id,
            passed=False,
            message=(
                "Vendors have not been told whether they have a table. Publish the results "
                "before the market goes live."
            ),
            resolution_link="applications",
            resolution_label="Publish results",
            resolution_action="publish-results",
        )


class ResultsNotPublishedGuard:
    id: str = "results_not_published"
    description: str = "Results are not yet published to applicants"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        if not Lifecycle.results_published(market):
            return PreconditionResult(id=self.id, passed=True, message="")
        return PreconditionResult(
            id=self.id,
            passed=False,
            message=(
                "Results are published: applicants have read whether they have a table, so the "
                "review cannot reopen. To change who has a table, place or free a seat on "
                "Assignments."
            ),
        )


class AllApplicationsReviewedGuard:
    id: str = "all_applications_reviewed"
    description: str = "Every application is approved or rejected"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        total = ApplicationsApi.count_applications_for_market(market.id)
        unreviewed_count, following_up = ReviewState.undecided_counts(market.id)
        if unreviewed_count > 0 or following_up > 0:
            waiting = []
            if unreviewed_count:
                waiting.append(f"{unreviewed_count} application"
                               f"{' is' if unreviewed_count == 1 else 's are'} still open")
            if following_up:
                waiting.append(f"{following_up} application"
                               f"{' needs' if following_up == 1 else 's need'} a follow-up")
            return PreconditionResult(
                id=self.id,
                passed=False,
                message=(
                    f"{' and '.join(waiting)}. Every application must be approved or rejected "
                    "before the market can enter Assignment."
                ),
                resolution_link="applications",
                resolution_label="Finish deciding",
                resolution_action="give-verdicts",
            )
        if total == 0:
            return PreconditionResult(
                id=self.id,
                passed=False,
                message=(
                    "There are no applications for this market. "
                    "At least one application must exist before the market can enter Assignment."
                ),
                resolution_link=None,
            )
        return PreconditionResult(id=self.id, passed=True, message="")


class NoApprovedApplicationsGuard:
    id: str = "no_approved_applications"
    description: str = "No application remains reviewer_approved"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        approved_count = ApplicationsApi.count_applications_with_status(
            market.id, ApplicationStatus.REVIEWER_APPROVED.value,
        )
        if approved_count > 0:
            app_word = (
                "application is" if approved_count == 1 else "applications are"
            )
            return PreconditionResult(
                id=self.id,
                passed=False,
                message=(
                    f"{approved_count} {app_word} still approved but not yet "
                    "assigned or unassigned. Allocate tables before "
                    "sending offers."
                ),
                resolution_link="settings",
                resolution_label="Allocate tables",
                resolution_action="assign",
            )
        return PreconditionResult(id=self.id, passed=True, message="")


class ReviewHighlightsDecidedGuard:
    id: str = "review_highlights_decided"
    description: str = "What a reviewer reads first is decided"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        if highlights_decided(market):
            return PreconditionResult(id=self.id, passed=True, message="")
        return PreconditionResult(
            id=self.id, passed=False,
            resolution_link="form?step=review",
            resolution_label="Decide what reviewers read first",
            resolution_action="change-form",
            message=(
                "Nothing says what a reviewer reads first. On Review setup, tick the answers that "
                "lead the card, or choose Nothing leads the card."
            ),
        )


class RejectionRulesDecidedGuard:
    id: str = "rejection_rules_decided"
    description: str = "The automatic rejections are decided"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        if Rulebook(market).decided():
            return PreconditionResult(id=self.id, passed=True, message="")
        return PreconditionResult(
            id=self.id, passed=False,
            resolution_link="form?step=review",
            resolution_label="Decide the automatic rejections",
            resolution_action="change-form",
            message=(
                "The automatic rejections are not decided. On Review setup, add a rule that rejects "
                "an answer, or choose No automatic rejections."
            ),
        )


class ResponsesImportedGuard:
    id: str = "responses_imported"
    description: str = "A Google Form market has imported its responses"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        if market.intake_mode is not IntakeMode.CSV:
            return PreconditionResult(id=self.id, passed=True, message="")
        if ApplicationsApi.count_applications_for_market(market.id) > 0:
            return PreconditionResult(id=self.id, passed=True, message="")
        return PreconditionResult(
            id=self.id, passed=False,
            resolution_link="import", resolution_label="Import responses",
            resolution_action="import-applications",
            message="Nothing has been imported yet. Import your Google Form's responses first.",
        )


VALID_TRANSITIONS: set[tuple[str, str]] = {
    ("draft", "applications"),
    ("applications", "draft"),
    ("applications", "assignment"),
    ("assignment", "applications"),
    ("assignment", "offers"),
    ("assignment", "market_days"),
    ("offers", "market_days"),
    ("draft", "archived"),
    ("applications", "archived"),
    ("assignment", "archived"),
    ("offers", "archived"),
    ("market_days", "archived"),
}


def route_between(from_phase: str, to_phase: str) -> Optional[List[str]]:
    queue: List[tuple[str, List[str]]] = [(from_phase, [])]
    seen = {from_phase}
    while queue:
        at, path = queue.pop(0)
        if at == to_phase:
            return path
        for source, target in sorted(VALID_TRANSITIONS):
            if source != at or target in seen or target == MarketPhase.ARCHIVED.value:
                continue
            seen.add(target)
            queue.append((target, path + [target]))
    return None


def moves_from(phase: str) -> List[str]:
    return sorted(target for source, target in VALID_TRANSITIONS if source == phase)


class NoAskedForTierWithoutTablesGuard:
    id: str = "no_asked_for_tier_without_tables"
    description: str = "Every tier an approved applicant named has tables"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        setup = market.setup_object
        if setup is None:
            return PreconditionResult(id=self.id, passed=True, message="")

        with_tables = {
            section.tier.name
            for section in setup.sections
            if section.count > 0 and section.tier and section.tier.name
        }
        empty_tiers = {
            tier.name for tier in setup.tiers if tier.name and tier.name not in with_tables
        }
        if not empty_tiers:
            return PreconditionResult(id=self.id, passed=True, message="")

        waiting: Dict[str, List[str]] = {}
        approved = ApplicationsApi.list_applications_with_status(
            market.id, ApplicationStatus.REVIEWER_APPROVED.value,
        )
        for document in approved:
            answers = ApplicationsApi.effective_answers(document)
            named = _tiers_named_by(answers)
            email = str(document.get("applicant_email") or "").strip()
            for tier in sorted(named & empty_tiers):
                waiting.setdefault(tier, []).append(email or "(no email)")

        if not waiting:
            return PreconditionResult(id=self.id, passed=True, message="")

        parts = [
            f"{tier} ({', '.join(sorted(set(applicants)))})"
            for tier, applicants in sorted(waiting.items())
        ]
        tier_word = "tier has" if len(parts) == 1 else "tiers have"
        return PreconditionResult(
            id=self.id,
            passed=False,
            message=(
                f"{len(parts)} {tier_word} no tables, and approved applicants are waiting on "
                f"them: {'; '.join(parts)}. Add a section at that tier, or reject those "
                f"applications, before allocating tables."
            ),
            resolution_link=None,
        )


class NoOrphanedPinGuard:
    id: str = "no_orphaned_pin"
    description: str = "Every hand-assigned vendor's seat still exists in the plan"

    def evaluate(self, market: Market, _db) -> PreconditionResult:
        orphans = orphaned_pins(
            market.setup_object, market.assignment_object.vendor_assignments or [],
        )
        if not orphans:
            return PreconditionResult(id=self.id, passed=True, message="")

        named = "; ".join(
            f"{pin.email} at {pin.table_code} on {pin.date}"
            for pin in sorted(orphans, key=lambda pin: (pin.date, pin.table_code, pin.email))
        )
        pin_word = "assignment names a seat" if len(orphans) == 1 else "assignments name seats"
        return PreconditionResult(
            id=self.id,
            passed=False,
            message=(
                f"{len(orphans)} hand {pin_word} the plan no longer has: {named}. "
                "Restore the seat in the plan, or move or free those vendors."
            ),
            resolution_link=None,
        )


def _tiers_named_by(answers: Dict[str, Any]) -> set:
    stored = answers.get(TIER_PREFERENCE_KEY)
    if isinstance(stored, dict):
        named = set()
        for tiers in stored.values():
            named.update(str(tier) for tier in (tiers or []))
        return named
    if isinstance(stored, list):
        return {str(tier) for tier in stored}
    return set()


_FORM_HAS_FIELDS = FormHasFieldsGuard()
_SETUP_HAS_DATES = SetupHasDatesGuard()
_SETUP_HAS_A_LOCATION = SetupHasALocationGuard()
_EVERY_TIER_HAS_TABLES = EveryTierHasTablesGuard()
_LAYOUT_TABLES_HAVE_SECTIONS = LayoutTablesHaveSectionsGuard()
_PRICE_GROUPS_STAND = PriceGroupsStandGuard()
_ALL_REVIEWED = AllApplicationsReviewedGuard()
_NO_APPLICATIONS_YET = NoApplicationsYetGuard()
_ASSIGNMENT_COMPUTED = AssignmentComputedGuard()
_ASSIGNMENT_AFTER_REVIEW = AssignmentNotBeforeReviewGuard()
_RESULTS_PUBLISHED = ResultsPublishedGuard()
_RESULTS_NOT_PUBLISHED = ResultsNotPublishedGuard()
_NO_APPROVED = NoApprovedApplicationsGuard()
_NO_EMPTY_TIER_ASKED_FOR = NoAskedForTierWithoutTablesGuard()
_NO_ORPHANED_PIN = NoOrphanedPinGuard()
_RESPONSES_IMPORTED = ResponsesImportedGuard()
_REVIEW_HIGHLIGHTS_DECIDED = ReviewHighlightsDecidedGuard()
_REJECTION_RULES_DECIDED = RejectionRulesDecidedGuard()

PHASE_ENTRY_INVARIANTS: dict[str, list] = {
    "applications": [_FORM_HAS_FIELDS, _RESPONSES_IMPORTED],
    "assignment": [_ALL_REVIEWED, _NO_ORPHANED_PIN],
    "offers": [_NO_APPROVED],
    "market_days": [
        _ASSIGNMENT_COMPUTED, _NO_ORPHANED_PIN, _ASSIGNMENT_AFTER_REVIEW, _RESULTS_PUBLISHED,
    ],
}

TRANSITION_GUARDS: dict[tuple[str, str], list] = {
    ("draft", "applications"): [
        _SETUP_HAS_DATES, _SETUP_HAS_A_LOCATION, _EVERY_TIER_HAS_TABLES,
        _LAYOUT_TABLES_HAVE_SECTIONS, _PRICE_GROUPS_STAND,
        _FORM_HAS_FIELDS, _REVIEW_HIGHLIGHTS_DECIDED, _REJECTION_RULES_DECIDED, _RESPONSES_IMPORTED,
    ],
    ("applications", "draft"): [_NO_APPLICATIONS_YET],
    ("applications", "assignment"): [_ALL_REVIEWED, _NO_EMPTY_TIER_ASKED_FOR, _NO_ORPHANED_PIN],
    ("assignment", "applications"): [_FORM_HAS_FIELDS, _RESPONSES_IMPORTED, _RESULTS_NOT_PUBLISHED],
    ("assignment", "offers"): [_NO_APPROVED],
    ("assignment", "market_days"): [
        _ASSIGNMENT_COMPUTED, _NO_ORPHANED_PIN, _ASSIGNMENT_AFTER_REVIEW, _RESULTS_PUBLISHED,
    ],
    ("offers", "market_days"): [
        _ASSIGNMENT_COMPUTED, _NO_ORPHANED_PIN, _ASSIGNMENT_AFTER_REVIEW, _RESULTS_PUBLISHED,
    ],
}


def _validate_registry() -> None:
    known_phases = {phase.value for phase in MarketPhase}

    misspelled_edges = {
        (from_phase, to_phase)
        for from_phase, to_phase in VALID_TRANSITIONS
        if from_phase not in known_phases or to_phase not in known_phases
    }
    if misspelled_edges:
        raise RuntimeError(
            "VALID_TRANSITIONS names phases that are not MarketPhase members: "
            f"{sorted(misspelled_edges)}. An edge nothing can reach is a transition that "
            "always 400s."
        )

    unreachable = set(TRANSITION_GUARDS) - VALID_TRANSITIONS
    if unreachable:
        raise RuntimeError(
            "TRANSITION_GUARDS lists edges that are not in VALID_TRANSITIONS: "
            f"{sorted(unreachable)}. Guards on an edge that cannot be taken never run."
        )

    entered_phases = {to_phase for _, to_phase in VALID_TRANSITIONS}
    undeclarable = set(PHASE_ENTRY_INVARIANTS) - entered_phases
    if undeclarable:
        raise RuntimeError(
            "PHASE_ENTRY_INVARIANTS declares invariants for phases no transition enters: "
            f"{sorted(undeclarable)}. Entry invariants are enforced on the edges into a "
            "phase, so a phase with no inbound edge in VALID_TRANSITIONS - a misspelled one, "
            "most likely - has its invariants silently dropped."
        )

    for from_phase, to_phase in sorted(VALID_TRANSITIONS):
        required = {guard.id for guard in PHASE_ENTRY_INVARIANTS.get(to_phase, [])}
        enforced = {guard.id for guard in TRANSITION_GUARDS.get((from_phase, to_phase), [])}
        missing = required - enforced
        if missing:
            raise RuntimeError(
                f"Edge {from_phase} -> {to_phase} does not enforce the entry invariants of "
                f"'{to_phase}': {sorted(missing)}. An entry invariant holds of every market in "
                "the phase, so every edge into it must carry the guard - otherwise the "
                "invariant only holds on the route the author happened to think about. "
                "(An edge may enforce further guards of its own; only the floor is checked.)"
            )


_validate_registry()


def evaluate_transition(
    market: Market, to_phase: str, db, leaving_out: Iterable[str] = ()
) -> list[PreconditionResult]:
    skipped = set(leaving_out)
    blockers: list[PreconditionResult] = []
    for guard in TRANSITION_GUARDS.get((market.phase.value, to_phase), []):
        if guard.id in skipped:
            continue
        result = guard.evaluate(market, db)
        if not result.passed:
            blockers.append(result)
    return blockers


def transition_verdicts(market: Market, db) -> Dict[str, List[PreconditionResult]]:
    return {
        to_phase: evaluate_transition(market, to_phase, db)
        for to_phase in moves_from(market.phase.value)
    }
