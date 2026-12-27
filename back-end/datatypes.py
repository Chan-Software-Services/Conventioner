import logging
import math
import re
import unicodedata
import uuid
from enum import Enum
from typing import List, Literal, Optional, Dict, Any, Tuple
from pydantic import (
    BaseModel, ConfigDict, Field, PrivateAttr, computed_field, field_validator, model_validator,
)
from pydantic.json_schema import SkipJsonSchema
from datetime import datetime

logger = logging.getLogger(__name__)


def market_name_slug(name: str) -> str:
    if not name:
        return ""
    s = unicodedata.normalize("NFKD", name.strip())
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = s.lower()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return re.sub(r"-+", "-", s).strip("-")


class MarketRole(str, Enum):
    OWNER = "owner"
    ADMIN = "admin"
    EDITOR = "editor"
    VIEWER = "viewer"


class MarketPhase(str, Enum):
    DRAFT = "draft"
    APPLICATIONS = "applications"
    ASSIGNMENT = "assignment"
    OFFERS = "offers"
    MARKET_DAYS = "market_days"
    ARCHIVED = "archived"


def phase_label(phase: MarketPhase, intake_mode: Optional["IntakeMode"] = None) -> str:
    if phase is MarketPhase.APPLICATIONS and intake_mode is IntakeMode.CSV:
        return "Review"
    return phase.value.replace("_", " ").title()


LEGACY_STAGE_PHASES = ("applications_open", "applications_closed", "review")
LEGACY_CLOSED_PHASES = ("applications_closed", "review")


def vendor_self_check_in_from_market_document(document: Dict[str, Any]) -> bool:
    return document.get("vendorSelfCheckIn") is True


def _legacy_stage_phase(document: Dict[str, Any]) -> MarketPhase:
    if intake_mode_from_market_document(document) is IntakeMode.CSV:
        import api.applications as ApplicationsApi

        if ApplicationsApi.count_applications_for_market(document.get("id", "")) == 0:
            return MarketPhase.DRAFT
    return MarketPhase.APPLICATIONS


def applications_stopped_from_market_document(document: Dict[str, Any]) -> bool:
    if "applicationsStopped" in document:
        return bool(document["applicationsStopped"])
    return (
        document.get("phase") in LEGACY_CLOSED_PHASES
        and intake_mode_from_market_document(document) is IntakeMode.FORM
    )


def phase_from_market_document(document: Dict[str, Any]) -> MarketPhase:
    stored_phase = document.get("phase")
    if stored_phase in LEGACY_STAGE_PHASES:
        return _legacy_stage_phase(document)
    if stored_phase:
        try:
            return MarketPhase(stored_phase)
        except ValueError:
            logger.warning(
                "Market %s stores unrecognized phase %r; falling back to the isDraft mapping",
                document.get("id"),
                stored_phase,
            )

    is_draft = document.get("isDraft", document.get("is_draft", True))
    return MarketPhase.DRAFT if is_draft else MarketPhase.ARCHIVED


class IntakeMode(str, Enum):
    CSV = "csv"
    FORM = "form"


def intake_mode_from_market_document(document: Dict[str, Any]) -> IntakeMode:
    stored = document.get("intakeMode")
    if not stored:
        return IntakeMode.CSV
    try:
        return IntakeMode(stored)
    except ValueError:
        logger.warning(
            "Market %s stores unrecognized intake mode %r; falling back to csv",
            document.get("id"),
            stored,
        )
        return IntakeMode.CSV


class OrganizationRole(str, Enum):
    OWNER = "owner"
    ADMIN = "admin"
    MEMBER = "member"


class ThemeObject(BaseModel):
    primary_color: str
    secondary_color: str
    logo_url: Optional[str] = None


FULL_TABLE = "Full Table"
HALF_TABLE_LEFT = "Half Table (Left)"
HALF_TABLE_RIGHT = "Half Table (Right)"
TABLE_CHOICES = (FULL_TABLE, HALF_TABLE_LEFT, HALF_TABLE_RIGHT)


class VendorAssignmentResult(BaseModel):
    email: str
    date: str
    table_code: str
    table_choice: str
    section: str
    tier: str
    location: str
    hand_placed: bool = False


class MarketTableRow(BaseModel):
    date: str
    assignment: List[str]
    assignment_slots: List[Optional[str]] = [None, None]
    location: str
    section: str
    table_choice: str
    table_code: str
    tier: str


ALL_OTHERS = "<All others>"

BUILT_IN_TARGET_PREFIX = "application."
SUBMITTED_AT_RULE_TARGET = "application.submitted_at"
APPLICATION_TYPE_RULE_TARGET = "application.application_type"


class PriorityDirection(str, Enum):
    ASCENDING = "ascending"
    DESCENDING = "descending"


class PriorityObject(BaseModel):
    id: int
    target: Optional[str] = None
    ordering: List[str] = []
    direction: Optional[PriorityDirection] = None


class MarketDateObject(BaseModel):
    date: str


class TierObject(BaseModel):
    id: int
    name: str


def new_id() -> str:
    return str(uuid.uuid4())


class LocationObject(BaseModel):
    id: str = Field(default_factory=new_id)
    name: str


class SectionObject(BaseModel):
    id: str = Field(default_factory=new_id)
    name: str
    location: Optional[LocationObject] = None
    tier: Optional[TierObject] = None
    count: int


PLAN_ID_NAMESPACE = uuid.UUID("6f1c2e0a-5b7d-4c39-9a8e-2d4b1f3c7e65")


def _derived_id(*parts: str) -> str:
    return str(uuid.uuid5(PLAN_ID_NAMESPACE, "\x1f".join(parts)))


def _has_id(row: Dict[str, Any]) -> bool:
    return isinstance(row.get("id"), str) and bool(row["id"].strip())


def fill_plan_ids(setup: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(setup, dict):
        return setup
    filled = dict(setup)
    seen: Dict[Tuple[str, ...], int] = {}

    def _with_id(row: Any, *names: str) -> Any:
        if not isinstance(row, dict) or not all(isinstance(name, str) for name in names):
            return row
        place = seen.get(names, 0)
        seen[names] = place + 1
        if _has_id(row):
            return row
        return {**row, "id": _derived_id(*names, str(place))}

    location_ids: Dict[str, str] = {}
    known_ids: set = set()
    if isinstance(setup.get("locations"), list):
        filled["locations"] = [
            _with_id(location, "location", location.get("name") if isinstance(location, dict) else None)
            for location in setup["locations"]
        ]
        for location in filled["locations"]:
            if isinstance(location, dict) and isinstance(location.get("name"), str):
                location_ids.setdefault(location["name"], location.get("id"))
            if isinstance(location, dict) and _has_id(location):
                known_ids.add(location["id"])
    if isinstance(setup.get("sections"), list):
        sections = []
        for section in setup["sections"]:
            if not isinstance(section, dict):
                sections.append(section)
                continue
            location = section.get("location")
            location_name = location.get("name") if isinstance(location, dict) else None
            section = _with_id(
                section, "section", location_name if isinstance(location_name, str) else "",
                section.get("name"))
            if isinstance(location_name, str):
                if _has_id(location) and location["id"] in known_ids:
                    location_id = location["id"]
                else:
                    location_id = location_ids.get(location_name) or (
                        location.get("id") if _has_id(location) else _derived_id(
                            "location", location_name, "0"))
                section = {**section, "location": {**location, "id": location_id}}
            sections.append(section)
        filled["sections"] = sections
    return filled


def table_code_for(section_name: str, index: int) -> str:
    return f"{section_name} {index}"


def table_code_sort_key(table_code: str) -> Tuple[str, int, str]:
    text = str(table_code or "")
    digits = len(text)
    while digits > 0 and text[digits - 1].isdigit():
        digits -= 1
    if digits == len(text):
        return (text, 0, text)
    return (text[:digits], int(text[digits:]), text)


class AssignmentOptionObject(BaseModel):
    max_assignments_per_vendor: Optional[int] = None
    max_half_table_proportion_per_section: Optional[int] = None


PRICING_CURRENCIES = ("CAD", "USD", "EUR", "GBP", "AUD", "NZD")


class TierPrice(BaseModel):
    tier: str
    cents: int = Field(ge=0, le=10_000_000, strict=True)


FORM_FIELD_KEY_PATTERN = re.compile(r"^[a-z0-9_]+$")


class AnswerCondition(BaseModel):
    key: str
    answers: List[str] = []


class PriceGroup(BaseModel):
    name: str
    conditions: List[AnswerCondition] = Field(default_factory=list)
    prices: List[TierPrice] = Field(default_factory=list)


class PricingObject(BaseModel):
    currency: str = "CAD"
    half_table_percent: int = Field(default=50, ge=0, le=100, strict=True)
    groups: List[PriceGroup] = Field(default_factory=list)
    everyone_else: List[TierPrice] = Field(default_factory=list)

    @field_validator("currency")
    @classmethod
    def _offered_currency(cls, value: str) -> str:
        if value not in PRICING_CURRENCIES:
            raise ValueError(f"must be one of {', '.join(PRICING_CURRENCIES)}")
        return value


class PaymentEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cents: int = Field(ge=1, le=10_000_000, strict=True)
    method: Literal["e-transfer", "cash"]
    paid_on: str
    note: str = Field(default="", max_length=500, strict=True)

    @field_validator("paid_on")
    @classmethod
    def _a_day(cls, value: str) -> str:
        try:
            return datetime.strptime(value, "%Y-%m-%d").date().isoformat()
        except (TypeError, ValueError):
            raise ValueError("must be a date, YYYY-MM-DD") from None

    @field_validator("note")
    @classmethod
    def _trimmed(cls, value: str) -> str:
        return value.strip()


class SetupObject(BaseModel):
    priority: List[PriorityObject]
    market_dates: List[MarketDateObject]
    tiers: List[TierObject]
    locations: List[LocationObject]
    sections: List[SectionObject]
    assignment_options: AssignmentOptionObject
    floorplans: Optional[List["FloorplanObject"]] = None
    pricing: Optional[PricingObject] = None
    table_types: List["TableTypeObject"] = []

    @model_validator(mode="before")
    @classmethod
    def _every_row_has_an_id(cls, data: Any) -> Any:
        return fill_plan_ids(data)


class ModificationObject(BaseModel):
    pass


class UnassignedTableEntry(BaseModel):
    table_code: str
    table_choice: str


class AssignmentStatistics(BaseModel):
    total_vendors: int
    total_tables: int
    total_assignments: int
    total_assigned_vendors: int
    total_assigned_tables: int
    unassigned_vendors: List[str]
    unassigned_tables: Dict[str, List[UnassignedTableEntry]]
    assignments_per_date: Dict[str, int]
    assignments_per_tier: Dict[str, int]
    assignments_per_section: Dict[str, int]
    assignments_per_table_choice: Optional[Dict[str, int]] = None
    satisfaction_score: Optional[float] = None

    @field_validator("unassigned_tables", mode="before")
    @classmethod
    def normalize_unassigned_tables(cls, value):
        if not isinstance(value, dict):
            return value

        normalized: Dict[str, List[Dict[str, str]]] = {}
        for date, entries in value.items():
            if not isinstance(entries, list):
                normalized[date] = []
                continue

            normalized_entries: List[Dict[str, str]] = []
            for entry in entries:
                if isinstance(entry, str):
                    normalized_entries.append({
                        "table_code": entry,
                        "table_choice": "Unknown",
                    })
                    continue
                if isinstance(entry, dict):
                    table_code = str(
                        entry.get("table_code")
                        or entry.get("tableCode")
                        or entry.get("code")
                        or ""
                    ).strip() or "(unknown table)"
                    table_choice = str(
                        entry.get("table_choice")
                        or entry.get("tableChoice")
                        or "Unknown"
                    ).strip() or "Unknown"
                    normalized_entries.append({
                        "table_code": table_code,
                        "table_choice": table_choice,
                    })
            normalized[date] = normalized_entries

        return normalized


class AssignmentState(str, Enum):
    NONE = "none"
    PINNED = "pinned"
    RUN = "run"


class AssignmentObject(BaseModel):
    vendor_assignments: List[VendorAssignmentResult] = []
    assignment_date: str = ""
    assignment_statistics: Optional[AssignmentStatistics] = None
    made_from: Optional[Dict[str, str]] = None
    revision: int = 0
    state: Optional[AssignmentState] = None
    published_revision: Optional[int] = None

    @field_validator("state", mode="before")
    @classmethod
    def _unknown_state_is_absent(cls, value):
        known = {state.value for state in AssignmentState}
        if isinstance(value, AssignmentState) or value is None or value in known:
            return value
        logger.warning("Stored assignment state %r is unknown; read by the rows", value)
        return None


class MappingAuthor(str, Enum):
    START = "start"
    IMPORT = "import"


class ImportMapping(BaseModel):
    targets: Dict[str, List[str]] = {}
    headers: List[str] = []
    resolutions: Dict[str, Dict[str, Optional[str]]] = {}
    saved_at: Optional[str] = None
    made_by: MappingAuthor = MappingAuthor.IMPORT


class ExampleOptions(BaseModel):
    select: List[str] = []
    multi_select: List[str] = []


class ExampleColumn(BaseModel):
    headers: List[str] = []
    key: str
    label: str
    help_text: Optional[str] = None
    type: str
    question: bool = False
    options: ExampleOptions = Field(default_factory=ExampleOptions)
    answers: Optional[ExampleOptions] = None


class RejectionRule(AnswerCondition):
    pass


class Market(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    creation_date: str
    roles: Dict[str, MarketRole]
    organization_id: Optional[str] = None
    theme: Optional[ThemeObject] = None
    setup_object: Optional[SetupObject] = None
    modification_list: List[ModificationObject]
    assignment_object: AssignmentObject
    phase: MarketPhase = MarketPhase.DRAFT
    application_form: Optional["ApplicationForm"] = None
    form_revision: int = 0
    plan_revision: int = 0
    review_team: Optional["ReviewTeam"] = None
    review_highlights: Optional[List[str]] = None
    nothing_leads_the_card: bool = False
    rejection_rules: Optional[List[RejectionRule]] = None
    no_automatic_rejections: bool = False
    results_published: bool = False
    applications_stopped: bool = False
    vendor_self_check_in: bool = False
    import_mapping: Optional["ImportMapping"] = None
    example_columns: Optional[List[ExampleColumn]] = None
    intake_mode: IntakeMode = IntakeMode.CSV
    phase_history: List["PhaseEntry"] = Field(default_factory=list)
    permissions: Dict[str, "MarketPermission"] = Field(default_factory=dict)
    discord: Optional["DiscordConnection"] = None
    public_map: Optional["PublicMapSettings"] = None
    _stored_document: Optional[Dict[str, Any]] = PrivateAttr(default=None)

    @field_validator("permissions", mode="before")
    @classmethod
    def drop_unreadable_permissions(cls, value: Any) -> Dict[str, Any]:
        if not isinstance(value, dict):
            return {}
        return {
            action_id: row for action_id, row in value.items()
            if isinstance(row, MarketPermission) or (
                isinstance(row, dict)
                and isinstance(row.get("role"), str) and isinstance(row.get("source"), str))
        }

    @computed_field
    def is_draft(self) -> bool:
        return self.phase == MarketPhase.DRAFT

    @computed_field
    def slug(self) -> str:
        return market_name_slug(self.name)

    @model_validator(mode='after')
    def validate_single_owner(self):
        owner_count = sum(1 for role in self.roles.values() if role == MarketRole.OWNER)
        if owner_count == 0:
            raise ValueError("Market must have exactly one owner")
        elif owner_count > 1:
            raise ValueError("Market must have exactly one owner")
        return self


def organization_people_of(document: Dict[str, Any]) -> Dict[str, Any]:
    people = document.get("people")
    return people if isinstance(people, dict) else {}


class OrganizationApproval(BaseModel):
    at: str
    by: Optional[str] = None
    via: str
    link_id: Optional[str] = None


class Organization(BaseModel):
    id: str
    name: str
    people: Dict[str, OrganizationRole]
    markets: List[str]
    theme: Optional[ThemeObject] = None
    approval: Optional[OrganizationApproval] = None

    @model_validator(mode='after')
    def validate_single_owner(self):
        owners = sum(1 for place in self.people.values() if place == OrganizationRole.OWNER)
        if owners != 1:
            raise ValueError("An organization has exactly one owner")
        return self


class User(BaseModel):
    id: str
    email: str
    password: str
    email_verified: bool = False
    secrets: Dict[str, Any] = {}
    login_id: Optional[str] = None


class ApplicationStatus(str, Enum):
    OPEN = "open"
    UNDER_REVIEW = "under_review"
    REVIEWER_APPROVED = "reviewer_approved"
    REVIEWER_REJECTED = "reviewer_rejected"
    NEEDS_FOLLOW_UP = "needs_follow_up"
    UNASSIGNED = "unassigned"
    ASSIGNED = "assigned"
    ASSIGNMENT_SENT = "assignment_sent"
    VENDOR_ACCEPTED = "vendor_accepted"
    VENDOR_REFUSED = "vendor_refused"
    CANCELLED = "cancelled"


class ApplicationType(str, Enum):
    MAIN = "main"
    WAITLIST = "waitlist"


class ApplicationOrigin(str, Enum):
    APPLIED = "applied"
    IMPORTED = "imported"
    ADDED = "added"


class FormField(BaseModel):
    key: str
    label: str
    type: str
    required: bool = False
    options: List[str] = []
    help_text: Optional[str] = None
    order: int = 0


class EssentialFormOptions(BaseModel):
    dates: List[str] = []
    sections: List[str] = []
    table_types: List[str] = []
    tiers: List[str] = []

    unasked: List[str] = []


class DiscordConnection(BaseModel):
    guild_id: Optional[str] = None
    guild_name: Optional[str] = None
    role_id: Optional[str] = None
    role_name: Optional[str] = None
    username_question: Optional[str] = None
    invite_link: Optional[str] = None
    checked_at: Optional[str] = None
    vendor_states: Optional[List["DiscordVendorState"]] = None
    role_run: Optional["DiscordRoleRun"] = None
    declined_matches: Optional[Dict[str, List[str]]] = None


class PublicMapSettings(BaseModel):
    enabled: bool = False
    name_question: Optional[str] = None
    website_question: Optional[str] = None
    instagram_question: Optional[str] = None


class DiscordVendorState(BaseModel):
    application_id: str
    state: str
    answer: Optional[str] = None
    possible_matches: Optional[List["DiscordPossibleMatch"]] = None
    more_matches: Optional[int] = None


class DiscordPossibleMatch(BaseModel):
    username: str
    display_name: Optional[str] = None
    nick: Optional[str] = None


class DiscordRoleOutcome(BaseModel):
    application_id: str
    outcome: str
    reason: Optional[str] = None


class DiscordRoleRun(BaseModel):
    ran_at: str
    role_name: Optional[str] = None
    outcomes: List[DiscordRoleOutcome] = []


class MarketPermission(BaseModel):
    role: str
    source: str


class PhaseEntry(BaseModel):
    phase: str
    entered_at: Optional[str] = None
    by: Optional[str] = None


class ApplicationForm(BaseModel):
    fields: List[FormField]
    published_at: Optional[str] = None
    essential_options: Optional[EssentialFormOptions] = None
    unasked_essentials: List[str] = []


class VerdictGiver(BaseModel):
    kind: Literal["person", "rule"]
    user_id: Optional[str] = None
    email: Optional[str] = None
    rule: Optional[str] = None


class MarketPerson(BaseModel):
    user_id: Optional[str] = None
    email: str

    def as_giver(self) -> "VerdictGiver":
        return VerdictGiver(kind="person", user_id=self.user_id, email=self.email)

    def as_wire(self) -> Dict[str, Any]:
        return {"userId": self.user_id, "email": self.email}


class ReviewTeam(BaseModel):
    reviewers: List[MarketPerson] = Field(default_factory=list)
    turn: int = 0


class AnswerUpdate(BaseModel):
    value: Any = None
    by: MarketPerson
    at: str
    over: Any = None


class Application(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    market_id: str
    applicant_email: str
    form_data: Dict[str, Any]
    status: ApplicationStatus
    application_type: ApplicationType = ApplicationType.MAIN
    main_application_id: Optional[str] = None
    submitted_at: Optional[str] = None
    updated_at: str = Field(default_factory=lambda: datetime.now().isoformat())
    reviewer: Optional[MarketPerson] = None
    verdict_by: Optional[VerdictGiver] = None
    verdict_at: Optional[str] = None
    verdict_reason: Optional[str] = None
    follow_up_owner: Optional[MarketPerson] = None
    undo_to: Optional[Dict[str, Any]] = None
    held_by: Optional[MarketPerson] = None
    held_until: Optional[str] = None
    added_by: Optional[MarketPerson] = None
    added_at: Optional[str] = None
    origin: Optional[ApplicationOrigin] = None
    answer_updates: Dict[str, AnswerUpdate] = Field(default_factory=dict)


def to_camel(string: str) -> str:
    parts = string.split("_")
    return parts[0] + "".join(word.capitalize() for word in parts[1:])


class ContractModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class AssignmentOptionContract(AssignmentOptionObject, ContractModel):
    pass


class VendorAssignmentResultContract(ContractModel):
    date: str
    email: str
    hand_placed: bool
    location: str
    section: str
    table_choice: str
    table_code: str
    tier: str


class MarketTableRowContract(ContractModel):
    assignment: List[str]
    assignment_slots: List[Optional[str]]
    date: str
    location: str
    section: str
    table_choice: str
    table_code: str
    tier: str


class PriorityContract(ContractModel):
    direction: Optional[PriorityDirection] = None
    id: int
    ordering: List[str] = []
    target: Optional[str] = None


class MarketDateContract(ContractModel):
    date: str


class TierContract(ContractModel):
    id: int
    name: str


class LocationContract(ContractModel):
    id: str
    name: str


class SectionContract(ContractModel):
    count: int
    id: str
    location: LocationContract
    name: str
    tier: TierContract


class UnassignedTableEntryContract(ContractModel):
    table_choice: str
    table_code: str


class TierPriceContract(TierPrice, ContractModel):
    pass


class AnswerConditionContract(ContractModel):
    key: str
    answers: List[str]


class PriceGroupContract(ContractModel):
    name: str
    conditions: List[AnswerConditionContract]
    prices: List[TierPriceContract]


class PricingContract(ContractModel):
    currency: str
    half_table_percent: int
    groups: List[PriceGroupContract]
    everyone_else: List[TierPriceContract]


class SetupObjectContract(ContractModel):
    assignment_options: AssignmentOptionContract
    locations: List[LocationContract]
    market_dates: List[MarketDateContract]
    priority: List[PriorityContract]
    sections: List[SectionContract]
    tiers: List[TierContract]
    floorplans: Optional[List["FloorplanObjectContract"]] = None
    pricing: Optional[PricingContract] = None
    table_types: List["TableTypeContract"] = []


class AssignmentStatisticsContract(ContractModel):
    assignments_per_date: Dict[str, int]
    assignments_per_section: Dict[str, int]
    assignments_per_tier: Dict[str, int]
    satisfaction_score: Optional[float]
    total_assigned_tables: int
    total_assigned_vendors: int
    total_assignments: int
    total_tables: int
    total_vendors: int
    unassigned_tables: Dict[str, List[UnassignedTableEntryContract]]
    unassigned_vendors: List[str]


class AssignmentObjectContract(ContractModel):
    assignment_date: str
    vendor_assignments: List[VendorAssignmentResultContract]


class VendorAttendance(BaseModel):
    market_id: str
    vendor_email: str
    date: str
    checked_in_at: str


class VendorAttendanceContract(ContractModel):
    market_id: str
    vendor_email: str
    date: str
    checked_in_at: str


class TableTypeObject(BaseModel):
    id: str = Field(default_factory=new_id)
    name: str
    width_mm: float
    depth_mm: float


class BetaTableType(BaseModel):
    id: str = Field(default_factory=new_id)
    name: str
    width_mm: float
    height_mm: float
    max_capacity: int
    color: Optional[str] = None


class WallSegment(BaseModel):
    id: str = Field(default_factory=new_id)
    start: Tuple[float, float]
    end: Tuple[float, float]
    thickness_mm: float
    is_exterior: bool = True


class ObstacleZone(BaseModel):
    id: str = Field(default_factory=new_id)
    polygon: List[Tuple[float, float]]
    type: str


class AisleConfigObject(BaseModel):
    wall_buffer_mm: float = 1500.0
    table_spacing_mm: float = 1200.0
    walkway_width_mm: float = 2000.0


class FloorplanTable(BaseModel):
    id: str = Field(default_factory=new_id)
    section_id: Optional[str] = None
    number: Optional[int] = None
    table_type_id: str
    x_mm: float
    y_mm: float
    rotation: float = 0.0


class FloorplanZone(BaseModel):
    id: str = Field(default_factory=new_id)
    label: str = ""
    x_mm: float
    y_mm: float
    width_mm: float
    depth_mm: float
    rotation: float = 0.0

    @field_validator("rotation")
    @classmethod
    def _turned_within_a_circle(cls, value: float) -> float:
        if not math.isfinite(value):
            return value
        turned = value % 360
        return 0.0 if turned == 360 else turned


class LabelPoint(BaseModel):
    x_mm: float
    y_mm: float


class SectionStyle(BaseModel):
    section_id: str
    color: int
    label_at: Optional[LabelPoint] = None


class StartingCount(BaseModel):
    section_id: str
    count: int


class FloorplanObject(BaseModel):
    id: str = Field(default_factory=new_id)
    location_id: Optional[str] = None
    revision: int = 0
    save_id: SkipJsonSchema[Optional[str]] = Field(default=None, exclude=True)
    image_gridfs_id: Optional[str] = None
    image_width: Optional[int] = None
    image_height: Optional[int] = None
    pdf_page: Optional[int] = None
    scale_px_per_unit: Optional[float] = None
    reference_line_start: Optional[Tuple[float, float]] = None
    reference_line_end: Optional[Tuple[float, float]] = None
    reference_line_length_mm: Optional[float] = None
    tables: List[FloorplanTable] = []
    zones: List[FloorplanZone] = []
    section_styles: List[SectionStyle] = []
    starting_counts: List[StartingCount] = []
    follows_plan: bool = False


class FloorplanTemplate(BaseModel):
    id: str = Field(default_factory=new_id)
    name: str
    owner_user_id: Optional[str] = None
    organization_id: Optional[str] = None
    table_types: List[BetaTableType] = []
    aisles: AisleConfigObject = Field(default_factory=AisleConfigObject)
    created_at: str = Field(default_factory=lambda: datetime.now().isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now().isoformat())


class TableTypeContract(TableTypeObject, ContractModel):
    pass


class FloorplanTableContract(FloorplanTable, ContractModel):
    pass


class FloorplanZoneContract(FloorplanZone, ContractModel):
    pass


class LabelPointContract(LabelPoint, ContractModel):
    pass


class SectionStyleContract(SectionStyle, ContractModel):
    label_at: Optional[LabelPointContract] = None


class StartingCountContract(StartingCount, ContractModel):
    pass


class AisleConfigContract(AisleConfigObject, ContractModel):
    pass


class FloorplanObjectContract(FloorplanObject, ContractModel):
    tables: List[FloorplanTableContract] = []
    zones: List[FloorplanZoneContract] = []
    section_styles: List[SectionStyleContract] = []
    starting_counts: List[StartingCountContract] = []


class FloorplanTemplateContract(FloorplanTemplate, ContractModel):
    pass


class FormFieldContract(FormField, ContractModel):
    pass


class EssentialFormOptionsContract(EssentialFormOptions, ContractModel):
    pass


class ApplicationFormContract(ContractModel):
    fields: List[FormFieldContract]
    published_at: Optional[str] = None
    essential_options: Optional[EssentialFormOptionsContract] = None
    unasked_essentials: List[str] = []


class ImportMappingContract(ImportMapping, ContractModel):
    pass


class ExampleOptionsContract(ExampleOptions, ContractModel):
    pass


class ExampleColumnContract(ExampleColumn, ContractModel):
    options: ExampleOptionsContract = Field(default_factory=ExampleOptionsContract)
    answers: Optional[ExampleOptionsContract] = None


class ServedReviewerContract(ContractModel):
    email: str
    able: bool


class ServedReviewTeamContract(ContractModel):
    reviewers: List[ServedReviewerContract]


class DiscordPossibleMatchContract(DiscordPossibleMatch, ContractModel):
    pass


class DiscordRoleOutcomeContract(DiscordRoleOutcome, ContractModel):
    pass


class DiscordRoleRunContract(DiscordRoleRun, ContractModel):
    outcomes: List[DiscordRoleOutcomeContract] = []


class ServedDiscordVendorContract(ContractModel):
    application_id: str
    state: str
    shown: str
    possible_matches: List[DiscordPossibleMatchContract]
    more_matches: int


class DiscordConnectionContract(ContractModel):
    guild_id: Optional[str] = None
    guild_name: Optional[str] = None
    role_id: Optional[str] = None
    role_name: Optional[str] = None
    username_question: Optional[str] = None
    invite_link: Optional[str] = None
    checked_at: Optional[str] = None
    role_run: Optional[DiscordRoleRunContract] = None


class PublicMapSettingsContract(PublicMapSettings, ContractModel):
    pass


class MarketSchemaContract(ContractModel):
    application_form: Optional[ApplicationFormContract] = None
    form_revision: Optional[int] = None
    plan_revision: Optional[int] = None
    discord: Optional[DiscordConnectionContract] = None
    discord_vendors: Optional[List[ServedDiscordVendorContract]] = None
    public_map: Optional[PublicMapSettingsContract] = None
    example_columns: Optional[List[ExampleColumnContract]] = None
    import_mapping: Optional[ImportMappingContract] = None
    assignment_object: AssignmentObjectContract
    creation_date: str
    id: str
    intake_mode: Optional[str] = None
    is_draft: Optional[bool] = None
    modification_list: List[ModificationObject]
    name: str
    organization_id: Optional[str] = None
    phase: Optional[str] = None
    review_highlights: Optional[List[str]] = None
    nothing_leads_the_card: Optional[bool] = None
    review_team: Optional[ServedReviewTeamContract] = None
    rejection_rules: Optional[List[RejectionRule]] = None
    no_automatic_rejections: Optional[bool] = None
    vendor_self_check_in: Optional[bool] = None
    roles: Dict[str, str]
    permissions: Optional[Dict[str, MarketPermission]] = None
    setup_object: Optional[SetupObjectContract]
