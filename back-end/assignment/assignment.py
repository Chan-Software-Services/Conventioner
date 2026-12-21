from typing import List, Dict, Any, Optional
from collections import defaultdict
from datatypes import (
    Market, SetupObject, MarketDateObject, TierObject, SectionObject,
    ALL_OTHERS, APPLICATION_TYPE_RULE_TARGET, BUILT_IN_TARGET_PREFIX, SUBMITTED_AT_RULE_TARGET,
    AssignmentObject, AssignmentStatistics, VendorAssignmentResult, PriorityDirection,
    PriorityObject, LocationObject, table_code_for,
    FULL_TABLE, HALF_TABLE_LEFT, HALF_TABLE_RIGHT,
)
from essential_fields import (
    TABLE_CHOICE_EITHER,
    TABLE_CHOICE_FULL,
    effective_essential_options_for_market,
)
from assignment.vendor_input import (
    IncompleteApplication,
    SolverVendor,
    approved_solver_vendors,
    held_solver_vendors,
)
import table_share as TableShare
from assignment.invariants import require_sound_allocation


TRUE_ANSWERS = {"true", "yes", "y"}
FALSE_ANSWERS = {"false", "no", "n"}


def _as_magnitude(answer: str) -> Optional[float]:
    answer = (answer or "").strip()
    if not answer:
        return None
    try:
        return float(answer)
    except ValueError:
        pass
    lowered = answer.lower()
    if lowered in TRUE_ANSWERS:
        return 0.0
    if lowered in FALSE_ANSWERS:
        return 1.0
    return _as_moment(answer)


def _as_moment(answer: str) -> Optional[float]:
    text = answer.strip().replace("Z", "+00:00")
    try:
        moment = datetime.fromisoformat(text)
    except ValueError:
        return None
    if moment.tzinfo is None:
        return moment.timestamp()
    return moment.timestamp()


import math
from datetime import datetime
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

MAX_HALF_TABLES_PER_SECTION = 0.3


class Vendor:
    def __init__(self, want: SolverVendor, market_dates: List[MarketDateObject]):
        self.want = want
        self.num_assignments = 0
        self.assignment = dict.fromkeys(
            [market_date.date for market_date in market_dates], None
        )
        self.date_flexibility = len(want.available_dates)
        self.tier_flexibility = sum(
            len(want.accepted_tiers_by_date.get(date, ())) for date in want.available_dates
        )

    def __repr__(self):
        return f"{vars(self)}"

    def assign(self, market_date: MarketDateObject, vendor_assignment: VendorAssignmentResult):
        self.assignment[market_date.date] = vendor_assignment
        self.num_assignments += 1

    def is_date_assigned(self, market_date: MarketDateObject):
        return self.assignment[market_date.date] is not None

    def is_available_on(self, market_date: MarketDateObject) -> bool:
        return market_date.date in self.want.available_dates

    def accepts_tier(self, market_date: MarketDateObject, tier: Optional[TierObject]) -> bool:
        return self.want.accepts_tier_on(market_date.date, tier.name if tier else None)


class Table:
    def __init__(self, date: MarketDateObject, table_code: str, section: SectionObject,
                 tier: Optional[TierObject], location: Optional[LocationObject]):
        self.date = date
        self.table_code = table_code
        self.section = section
        self.tier = tier
        self.location = location
        self.assignment = []

    @property
    def tier_name(self) -> str:
        return self.tier.name if self.tier else ""

    @property
    def location_name(self) -> str:
        return self.location.name if self.location else ""

    def __repr__(self):
        return f"{vars(self)}"

    def availability(self):
        return 2 - len(self.assignment)

    def is_full(self):
        return len(self.assignment) == 2

    def available_table_choice(self):
        def _extract_assignment_field(row, key: str) -> str:
            def _snake_to_camel(s: str) -> str:
                parts = s.split("_")
                return parts[0] + "".join(p.capitalize() for p in parts[1:])

            if row is None:
                return ""
            if isinstance(row, dict):
                value = row.get(key) or row.get(_snake_to_camel(key)) or row.get(key.replace("_", ""))
                return str(value or "")
            value = (
                getattr(row, key, None)
                or getattr(row, _snake_to_camel(key), None)
                or getattr(row, key.replace("_", ""), None)
            )
            return str(value or "")

        def _normalize_half_side_label(choice: str) -> str:
            normalized = choice.strip().lower()
            if not normalized:
                return ""

            normalized = normalized.replace("-", " ")
            normalized = normalized.replace("(", " ").replace(")", " ")
            normalized = " ".join(normalized.split())

            if "half table" in normalized and "left" in normalized:
                return HALF_TABLE_LEFT
            if "half table" in normalized and "right" in normalized:
                return HALF_TABLE_RIGHT
            return ""

        if len(self.assignment) == 0:
            return FULL_TABLE
        if len(self.assignment) == 1:
            assigned_vendor = self.assignment[0]
            choice = ""

            vendor_assignments = getattr(assigned_vendor, "assignment", None)
            if isinstance(vendor_assignments, dict):
                assigned_row = vendor_assignments.get(self.date.date)
                assigned_row_table_code = _extract_assignment_field(assigned_row, "table_code")
                if assigned_row is not None and assigned_row_table_code == self.table_code:
                    choice = _extract_assignment_field(assigned_row, "table_choice")

            normalized_choice = _normalize_half_side_label(choice)
            if normalized_choice == HALF_TABLE_LEFT:
                return HALF_TABLE_RIGHT
            if normalized_choice == HALF_TABLE_RIGHT:
                return HALF_TABLE_LEFT
            return "Half Table"
        return "Unavailable"

    def assign(self, vendors):
        self.assignment = vendors


class DateAssignment:
    def __init__(self, market_date: MarketDateObject, sections: List[SectionObject]):
        self.market_date = market_date
        self.tables = []

        for section in sections:
            for i in range(section.count):
                table = Table(market_date, table_code_for(section.name, i + 1), section, section.tier, section.location)
                self.tables.append(table)

    def __repr__(self):
        return "\n".join([repr(table) for table in self.tables])


class MarketAssignment:
    def __init__(
        self,
        setup_object: SetupObject,
        vendors: List[SolverVendor],
        pinned: Optional[List[VendorAssignmentResult]] = None,
        held: Optional[List[SolverVendor]] = None,
    ):
        self.setup_object = setup_object
        self.table_sharing = []
        self.date_assignments = {}
        self.half_tables = {}
        self.orphaned_pins: List[VendorAssignmentResult] = []

        for market_date in setup_object.market_dates:
            self.date_assignments[market_date.date] = DateAssignment(
                market_date, setup_object.sections
            )

        self.vendors = [Vendor(want, setup_object.market_dates) for want in vendors]
        self.held_vendors = [Vendor(want, setup_object.market_dates) for want in held or []]
        self._requests_in_force, self._requested_by = self._table_share_requests()

        for market_date in setup_object.market_dates:
            self.half_tables[market_date.date] = {
                section.name: 0 for section in setup_object.sections
            }

        self._seat_pins(pinned or [])

    def _seat_pins(self, pinned: List[VendorAssignmentResult]) -> None:
        held_by_email = {self.vendor_email(vendor): vendor for vendor in self.held_vendors}
        for pin in pinned:
            date_assignment = self.date_assignments.get(pin.date)
            vendor = self.get_vendor_by_email(pin.email) or held_by_email.get(pin.email)
            table = (
                self.get_table_by_code(date_assignment.market_date, pin.table_code)
                if date_assignment is not None else None
            )
            seats_needed = 2 if pin.table_choice == FULL_TABLE else 1
            if vendor is None or table is None or table.availability() < seats_needed:
                self.orphaned_pins.append(pin)
                if vendor is not None and date_assignment is not None:
                    vendor.assign(date_assignment.market_date, pin)
                continue

            vendor.assign(date_assignment.market_date, pin)
            if pin.table_choice == FULL_TABLE:
                table.assign([vendor, vendor])
            else:
                table.assign(list(table.assignment) + [vendor])
                self.half_tables[pin.date][table.section.name] = (
                    self.half_tables[pin.date].get(table.section.name, 0) + 1
                )

    def __repr__(self):
        return f"{vars(self)}"

    def vendor_email(self, vendor: Vendor) -> str:
        return vendor.want.email

    def vendor_table_choice(self, vendor: Vendor) -> str:
        return vendor.want.table_choice or ""

    def _vendor_table_share_email_str(self, vendor: Vendor) -> str:
        return vendor.want.table_share_email or ""

    def _is_full_table_only(self, vendor: Vendor) -> bool:
        return vendor.want.table_choice == TABLE_CHOICE_FULL

    def _is_either_table_choice(self, vendor: Vendor) -> bool:
        return vendor.want.table_choice == TABLE_CHOICE_EITHER

    def market_max_assignments(self) -> Optional[int]:
        return self.setup_object.assignment_options.max_assignments_per_vendor

    def max_assignments_for(self, vendor: Vendor) -> Optional[int]:
        caps = [
            cap for cap in (self.market_max_assignments(), vendor.want.max_dates)
            if cap is not None
        ]
        return min(caps) if caps else None

    def is_vendor_max_assigned(self, vendor: Vendor) -> bool:
        cap = self.max_assignments_for(vendor)
        if cap is None:
            return False
        return vendor.num_assignments >= cap

    def _calculate_priority_score(self, vendor: Vendor) -> List[int]:
        scores = []
        for rule in sorted(self.setup_object.priority, key=lambda p: p.id):
            scores.append(self._rule_score(rule, vendor))
        return scores

    def _rule_score(self, rule: PriorityObject, vendor: Vendor):
        if not rule.target:
            return 0
        if rule.ordering:
            return self._arranged_score(rule, vendor)
        if rule.direction:
            return self._magnitude_score(rule, vendor)
        return 0

    def _arranged_score(self, rule: PriorityObject, vendor: Vendor) -> int:
        answers = self._priority_answers(rule.target, vendor)
        if not answers:
            return len(rule.ordering) + 1
        return min(self._arranged_position(rule, answer) for answer in answers)

    @staticmethod
    def _arranged_position(rule: PriorityObject, answer: str) -> int:
        if answer in rule.ordering:
            return rule.ordering.index(answer)
        if ALL_OTHERS in rule.ordering:
            return rule.ordering.index(ALL_OTHERS)
        return len(rule.ordering)

    def _magnitude_score(self, rule: PriorityObject, vendor: Vendor) -> float:
        magnitude = _as_magnitude(self._priority_answer(rule.target, vendor))
        if magnitude is None:
            return math.inf
        if rule.direction == PriorityDirection.DESCENDING:
            return -magnitude
        return magnitude

    def _priority_answers(self, target: str, vendor: Vendor) -> List[str]:
        if target and target.startswith(BUILT_IN_TARGET_PREFIX):
            answer = self._built_in_answer(target, vendor)
            return [answer] if answer else []
        value = vendor.want.custom_answers.get(target)
        values = value if isinstance(value, list) else [value]
        return [text for text in (str(v).strip() for v in values if v is not None) if text]

    def _priority_answer(self, target: str, vendor: Vendor) -> str:
        answers = self._priority_answers(target, vendor)
        return answers[0] if answers else ""

    def _built_in_answer(self, target: str, vendor: Vendor) -> str:
        if target == SUBMITTED_AT_RULE_TARGET:
            return vendor.want.submitted_at or ""
        if target == APPLICATION_TYPE_RULE_TARGET:
            return vendor.want.application_type or ""
        return ""

    def sort_vendors(self):
        def sort_key(vendor):
            return (
                vendor.num_assignments,
                self._calculate_priority_score(vendor),
                vendor.date_flexibility,
                vendor.tier_flexibility,
                vendor.want.submitted_at or "",
                vendor.want.email,
            )

        self.vendors.sort(key=sort_key)

    def is_valid_vendor(self, vendor, market_date: MarketDateObject, table):
        return (
            vendor is not None
            and self._can_still_sit(vendor, market_date)
            and vendor.accepts_tier(market_date, table.tier)
        )

    def _can_still_sit(self, vendor, market_date: MarketDateObject) -> bool:
        return (
            vendor.is_available_on(market_date)
            and not self.is_vendor_max_assigned(vendor)
            and not vendor.is_date_assigned(market_date)
        )

    def get_vendor_by_email(self, email):
        for vendor in self.vendors:
            if self.vendor_email(vendor) == email:
                return vendor

    def get_table_by_code(self, market_date: MarketDateObject, table_code):
        date = market_date.date
        for table in self.date_assignments[date].tables:
            if table.table_code == table_code:
                return table

    def pair_mate(self, vendor):
        own = self._requests_in_force.get(self.vendor_email(vendor))
        if own is not None:
            return own
        askers = self._requested_by.get(self.vendor_email(vendor))
        return min(askers, key=lambda asker: (
            asker.want.submitted_at or "", self.vendor_email(asker),
        )) if askers else None

    def _table_share_requests(self):
        by_email = {self.vendor_email(vendor): vendor for vendor in self.vendors}
        in_force = TableShare.requests_in_force(
            TableShare.ShareRequest(
                email=email,
                table_choice=vendor.want.table_choice,
                partners=(self._vendor_table_share_email_str(vendor), *vendor.want.table_share_also),
            )
            for email, vendor in by_email.items()
        )
        requested_by = defaultdict(list)
        for asker, named in in_force.items():
            requested_by[named].append(by_email[asker])
        return (
            {asker: by_email[named] for asker, named in in_force.items()},
            dict(requested_by),
        )

    def best_table_for(self, vendor: Vendor, market_date: MarketDateObject):
        ranking = vendor.want.section_ranking

        def rank(table) -> int:
            try:
                return ranking.index(table.section.name)
            except ValueError:
                return len(ranking)

        def has_room(table) -> bool:
            if not table.assignment:
                return True
            return table.availability() == 1 and not self._is_full_table_only(vendor)

        candidates = [
            table for table in self.date_assignments[market_date.date].tables
            if has_room(table) and self.is_valid_vendor(vendor, market_date, table)
        ]
        if not candidates:
            return None
        mate = self.pair_mate(vendor) if self._spoken_for(vendor, market_date) else None

        def apart(table) -> int:
            if mate is None:
                return 0
            if table.assignment:
                return 1
            return 0 if self.is_valid_vendor(mate, market_date, table) else 1

        return min(candidates, key=lambda table: (
            apart(table), rank(table), 0 if table.assignment else 1,
        ))

    def get_valid_vendor(self, market_date: MarketDateObject, table):
        for vendor in self.vendors:
            if self.is_valid_vendor(vendor, market_date, table):
                return vendor
        return None

    def get_valid_vendors(self, market_date: MarketDateObject, table, next_vendor):
        if table.assignment:
            return [next_vendor]

        if self._is_full_table_only(next_vendor):
            return [next_vendor, next_vendor]

        table_share_vendor = self.pair_mate(next_vendor)
        if self.is_valid_vendor(table_share_vendor, market_date, table):
            self.table_sharing.append(next_vendor)
            self.table_sharing.append(table_share_vendor)
            return [next_vendor, table_share_vendor]

        if self._is_either_table_choice(next_vendor):
            if self.is_max_half_tables(market_date, table.section):
                return [next_vendor, next_vendor]

        valid_vendors = [next_vendor]
        for vendor in self.vendors:
            if len(valid_vendors) == 2:
                break
            if not self.is_valid_vendor(vendor, market_date, table):
                continue
            if self.vendor_email(vendor) == self.vendor_email(next_vendor):
                continue
            if self._spoken_for(vendor, market_date):
                continue
            if not self._is_full_table_only(vendor):
                valid_vendors.append(vendor)

        return valid_vendors

    def _spoken_for(self, vendor, market_date: MarketDateObject) -> bool:
        mate = self.pair_mate(vendor)
        return mate is not None and self._can_still_sit(mate, market_date)

    def is_max_half_tables(self, market_date: MarketDateObject, section_object: SectionObject):
        date_key = market_date.date
        section = section_object.name
        return self.half_tables[date_key][section] / section_object.count >= self._half_table_share()

    def _half_table_share(self) -> float:
        options = self.setup_object.assignment_options
        percent = options.max_half_table_proportion_per_section if options else None
        return MAX_HALF_TABLES_PER_SECTION if percent is None else percent / 100

    def assign_table(self, market_date: MarketDateObject, vendor_list, table):

        if table.assignment:
            vendor = vendor_list[0]
            free_side = table.available_table_choice()
            if free_side not in (HALF_TABLE_LEFT, HALF_TABLE_RIGHT):
                free_side = HALF_TABLE_RIGHT
            vendor.assign(market_date, VendorAssignmentResult(
                email=self.vendor_email(vendor),
                date=market_date.date,
                table_code=table.table_code,
                table_choice=free_side,
                section=table.section.name,
                tier=table.tier_name,
                location=table.location_name
            ))
            self.half_tables[market_date.date][table.section.name] = (
                self.half_tables[market_date.date].get(table.section.name, 0) + 1
            )
            table.assign(list(table.assignment) + [vendor])
            return

        if len(vendor_list) < 2 or self.vendor_email(vendor_list[0]) == self.vendor_email(vendor_list[1]):
            vendor_list = [vendor_list[0], vendor_list[0]]
            assignment = VendorAssignmentResult(
                email=self.vendor_email(vendor_list[0]),
                date=market_date.date,
                table_code=table.table_code,
                table_choice=FULL_TABLE,
                section=table.section.name,
                tier=table.tier_name,
                location=table.location_name
            )
            vendor_list[0].assign(market_date, assignment)
        else:
            for i, vendor in enumerate(vendor_list):
                table_choice = HALF_TABLE_LEFT if i == 0 else HALF_TABLE_RIGHT
                assignment = VendorAssignmentResult(
                    email=self.vendor_email(vendor),
                    date=market_date.date,
                    table_code=table.table_code,
                    table_choice=table_choice,
                    section=table.section.name,
                    tier=table.tier_name,
                    location=table.location_name
                )
                vendor.assign(market_date, assignment)
                self.half_tables[market_date.date][table.section.name] = self.half_tables[market_date.date].get(table.section.name, 0) + 1

        table.assign(vendor_list)

    def get_assignment_statistics(self) -> AssignmentStatistics:
        vendor_assignments = []
        assigned_vendors = set()
        unassigned_vendors = []

        for vendor in self.vendors:
            if vendor.num_assignments == 0:
                unassigned_vendors.append(self.vendor_email(vendor))
            else:
                assigned_vendors.add(self.vendor_email(vendor))
                for assignment in vendor.assignment.values():
                    if assignment is not None:
                        vendor_assignments.append(assignment)

        total_tables = sum(len(da.tables) for da in self.date_assignments.values())
        assigned_tables_count = 0
        unassigned_tables = defaultdict(list)

        for date_assignment in self.date_assignments.values():
            date = date_assignment.market_date.date
            for table in date_assignment.tables:
                if table.assignment:
                    assigned_tables_count += 1
                if not table.is_full():
                    unassigned_tables[date].append({
                        "table_code": table.table_code,
                        "table_choice": table.available_table_choice(),
                    })

        assignments_per_tier = defaultdict(int, {tier.name: 0 for tier in self.setup_object.tiers})
        assignments_per_section = defaultdict(
            int, {section.name: 0 for section in self.setup_object.sections}
        )
        assignments_per_date = defaultdict(
            int, {market_date.date: 0 for market_date in self.setup_object.market_dates}
        )
        assignments_per_table_choice = defaultdict(int)

        for assignment in vendor_assignments:
            if assignment.tier:
                assignments_per_tier[assignment.tier] += 1
            assignments_per_section[assignment.section] += 1
            assignments_per_table_choice[assignment.table_choice] += 1
            assignments_per_date[assignment.date] += 1

        satisfaction_score_sum = 0.0
        scored_vendors = 0
        total_vendors = len(self.vendors)

        for vendor in self.vendors:
            num_requested_assignments = sum(
                1 for market_date in self.setup_object.market_dates
                if vendor.is_available_on(market_date)
            )

            caps: List[float] = [num_requested_assignments]
            cap = self.max_assignments_for(vendor)
            if cap is not None:
                caps.append(cap)
            num_potential_assignments = min(caps)

            if num_potential_assignments > 0:
                satisfaction_score_sum += vendor.num_assignments / num_potential_assignments
                scored_vendors += 1

        satisfaction_score = (
            satisfaction_score_sum / scored_vendors if scored_vendors > 0 else None
        )

        statistics = AssignmentStatistics(
            total_vendors=total_vendors,
            total_tables=total_tables,
            total_assignments=sum(vendor.num_assignments for vendor in self.vendors),
            total_assigned_vendors=len(assigned_vendors),
            total_assigned_tables=assigned_tables_count,
            unassigned_vendors=unassigned_vendors,
            unassigned_tables=dict(unassigned_tables),
            assignments_per_tier=dict(assignments_per_tier),
            assignments_per_section=dict(assignments_per_section),
            assignments_per_table_choice=dict(assignments_per_table_choice),
            assignments_per_date=dict(assignments_per_date),
            satisfaction_score=satisfaction_score
        )

        return statistics

    def assign(self):
        for date_assignment in self.date_assignments.values():
            market_date = date_assignment.market_date
            self.sort_vendors()

            for vendor in list(self.vendors):
                if vendor.is_date_assigned(market_date):
                    continue
                if self.is_vendor_max_assigned(vendor):
                    continue
                if not vendor.is_available_on(market_date):
                    continue

                table = self.best_table_for(vendor, market_date)
                if table is None:
                    continue

                self.assign_table(market_date, self.get_valid_vendors(market_date, table, vendor), table)
        self.sort_vendors()


class IncompleteApplicationsError(ValueError):
    def __init__(self, incomplete: List[IncompleteApplication]):
        self.incomplete = list(incomplete)
        super().__init__(self.message())

    def message(self) -> str:
        applicants = "; ".join(
            f"{item.applicant_email or item.application_id} ({', '.join(item.reasons)})"
            for item in self.incomplete
        )
        if len(self.incomplete) == 1:
            return (
                f"1 approved application cannot be assigned until its answers are complete: "
                f"{applicants}"
            )
        return (
            f"{len(self.incomplete)} approved applications cannot be assigned until their answers "
            f"are complete: {applicants}"
        )

    def applicants(self) -> List[Dict[str, Any]]:
        return [
            {
                "applicationId": item.application_id,
                "applicantEmail": item.applicant_email,
                "missing": list(item.reasons),
            }
            for item in self.incomplete
        ]


NOTHING_TO_ASSIGN = (
    "No applications have been approved for this market yet, so there is nothing to assign. "
    "Approve applications on the Applications tab, then allocate tables."
)


def solver_vendors_for(market: Market) -> List[SolverVendor]:
    vendors, incomplete = approved_solver_vendors(
        market.id, effective_essential_options_for_market(market)
    )
    if incomplete:
        raise IncompleteApplicationsError(incomplete)
    return vendors


def vendors_to_show(market: Market) -> List[SolverVendor]:
    vendors, _incomplete = approved_solver_vendors(
        market.id, effective_essential_options_for_market(market), lenient=True,
    )
    return vendors


def describe_stored_assignment(
    market: Market, vendors: Optional[List[SolverVendor]] = None
) -> Market:
    if not market.setup_object:
        raise ValueError("Market must have setup data to describe an assignment")

    if vendors is None:
        vendors = vendors_to_show(market)

    stored = list(market.assignment_object.vendor_assignments or [])
    seated = MarketAssignment(
        market.setup_object, vendors, stored, held_vendors_for(market, vendors, stored))

    market.assignment_object = AssignmentObject(
        vendor_assignments=stored,
        assignment_date=market.assignment_object.assignment_date,
        assignment_statistics=seated.get_assignment_statistics(),
    )
    return market


def held_vendors_for(
    market: Market, vendors: List[SolverVendor], placements: List[VendorAssignmentResult],
) -> List[SolverVendor]:
    in_the_run = {vendor.email for vendor in vendors}
    addresses = {
        placement.email for placement in placements
        if placement.hand_placed and placement.email not in in_the_run
    }
    if not addresses:
        return []
    return held_solver_vendors(
        market.id, effective_essential_options_for_market(market), addresses)


def assign_market(
    market: Market,
    vendors: Optional[List[SolverVendor]] = None,
    held: Optional[List[SolverVendor]] = None,
) -> Market:
    if not market.setup_object:
        raise ValueError("Market must have setup data to perform assignment")

    if vendors is None:
        vendors = solver_vendors_for(market)

    pinned = [
        placement
        for placement in (market.assignment_object.vendor_assignments or [])
        if placement.hand_placed
    ]

    if held is None:
        held = held_vendors_for(market, vendors, pinned)

    market_assignment = MarketAssignment(market.setup_object, vendors, pinned, held)
    market_assignment.assign()

    vendor_assignments = []

    for vendor in market_assignment.vendors + market_assignment.held_vendors:
        for date, assignment in vendor.assignment.items():
            if assignment is not None:
                vendor_assignments.append(assignment)

    vendor_assignments.extend(
        orphan for orphan in market_assignment.orphaned_pins
        if orphan not in vendor_assignments
    )

    require_sound_allocation(
        market.setup_object, vendors, pinned, market_assignment.orphaned_pins, vendor_assignments
    )

    assignment_result = AssignmentObject(
        vendor_assignments=vendor_assignments,
        assignment_date=datetime.now().isoformat(),
        assignment_statistics=market_assignment.get_assignment_statistics()
    )

    market.assignment_object = assignment_result

    return market