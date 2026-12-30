from datetime import datetime, timezone
import unicodedata
from typing import Any, Callable, Dict, Iterable, List, Mapping, NamedTuple, Optional, Tuple
from pymongo.errors import DuplicateKeyError
from pymongo.results import DeleteResult
from pydantic import ValidationError
from flask import Request, Response
from client_errors import (
    BadRequestError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
    field_named_copy,
    parse_failure_detail,
    traceback_without_messages,
)
from datatypes import (
    FORM_FIELD_KEY_PATTERN,
    Application,
    ApplicationForm,
    ApplicationStatus,
    AssignmentState,
    AssignmentStatistics,
    EssentialFormOptions,
    FloorplanObject,
    FormField,
    IntakeMode,
    Market,
    MarketPermission,
    MarketPerson,
    MarketPhase,
    MarketRole,
    MarketTableRow,
    Organization,
    RejectionRule,
    SetupObject,
    TableTypeObject,
    UnassignedTableEntry,
    User,
    VendorAssignmentResult,
    intake_mode_from_market_document,
    market_name_slug,
    organization_people_of,
    phase_from_market_document,
    table_code_for,
    table_code_sort_key,
)
from assignment.assignment import (
    NOTHING_TO_ASSIGN,
    IncompleteApplicationsError,
    assign_market,
    describe_stored_assignment,
    solver_vendors_for,
    vendors_to_show,
)
from assignment.vendor_input import SolverVendor, outside_solver_vendors
from assignment.utils import convert_keys_to_snake_case, convert_keys_to_camel_case, snake_to_camel
import application_status as ReviewState
import api.applications as ApplicationsApi
import api.applicants as ApplicantsApi
import result_outcome as ResultOutcome
import csv_import as CsvImport
import csv_proposal as CsvProposal
import discord_client as DiscordClient
import essential_fields as EssentialFields
from market_documents import (
    market_doc_field,
    market_doc_projection,
    market_doc_filter,
    market_doc_key,
    market_from_document,
    leave_out_what_no_read_serves,
    SAVE_ID_KEY,
)
from market_write import (
    MARKET_CHANGED, MarketChanged, MarketNotFoundError, document_as_read, write_market,
)
import api.market_actions as Actions
import api.permissions as PermissionsApi
import market_deletion as MarketDeletion
import organization_look as OrganizationLook
import organization_approval as OrganizationApproval
import history as History
import invitations as Invitations
import utils.email as Email
import floorplan_limits as FloorplanLimits
import layout as Layout
import pricing as Pricing
import phase_record as PhaseRecord
import api.attendance as AttendanceApi
import api.organizations as OrgsApi
import api.users as UsersApi
import rejection_rules as RejectionRules
import review_team as ReviewTeam
import logging
from assignment.csv_output import market_csv_to_string
from guards import (
    VALID_TRANSITIONS,
    PreconditionResult,
    evaluate_transition,
    route_between,
    transition_verdicts,
)
import vendor_notes as VendorNotes
import assignment.lifecycle as Lifecycle
from assignment.made_from import assignment_rules, changed_since_run
from placement_reasons import orphaned_pins, overridden_placements, unplaced_dates
from db_config import get_database
import services.gridfs_service as GridfsService
import usage_limits as UsageLimits
from tombstone import live, new_tombstone, tombstone_of
from utils.email_address import normalized_email

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

db = get_database()
markets_collection = db["markets"]

VALID_FORM_FIELD_TYPES = {"text", "number", "select", "multi_select", "checkbox", "date", "email"}


class ApplicationFormLockedError(ConflictError):
    pass


def _load_organization_context(
    organization_id: Optional[str],
) -> Tuple[Optional[Organization], Optional[Dict[str, Any]]]:
    if not organization_id:
        return None, None
    org_dict = OrgsApi.get_organization(organization_id)
    if not org_dict:
        return None, None
    org_dict.pop('_id', None)
    return _organization_from_document(org_dict), org_dict


def _organization_from_document(org_dict: Dict[str, Any]) -> Optional[Organization]:
    try:
        return Organization(**{k: v for k, v in org_dict.items() if k != '_id'})
    except Exception as e:
        logger.warning(
            "Stored organization %s failed validation: %s", org_dict.get('id'),
            parse_failure_detail(e),
        )
        return None


def _load_organization(organization_id: Optional[str]) -> Optional[Organization]:
    organization, _ = _load_organization_context(organization_id)
    return organization


class LoadedMarket(NamedTuple):
    market: Market
    organization: Optional[Organization]


def _load_market_for(market_id: str, requesting_user: str, action: Actions.Action) -> Market:
    return _load_market_and_organization_for(market_id, requesting_user, action).market


def _load_market_and_organization_for(
    market_id: str, requesting_user: str, action: Actions.Action,
) -> LoadedMarket:
    loaded = _read_market(market_id)
    refused = Actions.refusal(action, requesting_user, loaded.market, loaded.organization)
    if refused:
        raise ForbiddenError(refused)
    return loaded


def _read_market(market_id: str) -> LoadedMarket:
    market_dict = markets_collection.find_one(live({"id": market_id}))
    if not market_dict:
        raise MarketNotFoundError("Market not found")

    try:
        market = market_from_document(market_dict)
    except Exception as e:
        _log_unreadable_market(market_id, e)
        raise BadRequestError("Invalid market data") from e

    return LoadedMarket(market, _load_organization(market.organization_id))


MARKET_NOT_READABLE = "Market not found or access denied"

ARCHIVED_REFUSAL = (
    "This market is archived. An archived market is the record of what happened, "
    "so nothing in it can be changed."
)


class MarketArchivedError(ForbiddenError):
    pass


def archived_refusal(market: Market) -> Optional[str]:
    return ARCHIVED_REFUSAL if market.phase is MarketPhase.ARCHIVED else None


VIEWER_REFUSAL = (
    "You can view this market but not change it. Its owner or an admin can give you editing "
    "access."
)

ARCHIVED_STILL_TAKES = frozenset({
    Actions.READ, Actions.READ_HISTORY, Actions.EXPORT_CSV, Actions.MANAGE_EDITORS_AND_VIEWERS,
    Actions.MANAGE_ADMINS, Actions.HAND_ON_MARKET, Actions.DELETE_MARKET,
})

READING_ROWS = frozenset({Actions.READ, Actions.READ_HISTORY, Actions.EXPORT_CSV})
CHANGING_NOTHING = READING_ROWS | {Actions.REVIEW_WHEN_CHOSEN}


def _answers(
    phase: MarketPhase, refused: Callable[[Actions.Action], Optional[str]],
) -> Dict[str, Optional[str]]:
    archived = ARCHIVED_REFUSAL if phase is MarketPhase.ARCHIVED else None
    return {
        row.id: (None if row in ARCHIVED_STILL_TAKES else archived) or refused(row)
        for row in Actions.ACTIONS.values()
    }


def role_action_refusals(
    role: Optional[MarketRole], phase: MarketPhase, rows: Mapping[str, Any], chosen: bool = False,
) -> Dict[str, Optional[str]]:
    return _answers(phase, lambda row: Actions.role_refusal(row, role, rows, chosen))


def read_only_reason(market: Market, refusals: Dict[str, Optional[str]]) -> Optional[str]:
    archived = archived_refusal(market)
    if archived:
        return archived
    if any(
        refusals[row.id] is None
        for row in Actions.ACTIONS.values() if row not in CHANGING_NOTHING
    ):
        return None
    return VIEWER_REFUSAL


def review_is_open(phase: MarketPhase) -> bool:
    return (
        phase is not MarketPhase.ASSIGNMENT
        and route_between(phase.value, MarketPhase.ASSIGNMENT.value) is not None
    )


_A_SEAT_INSTEAD = "To change who has a table, place or free a seat on Assignments."

_REVIEW_CLOSED = {
    "allocating": (
        "The review is closed while tables are allocated. To change a verdict, choose Back to "
        "review under More… on the phase rail; tables are then allocated again."),
    "published": f"The review closed when results were published. {_A_SEAT_INSTEAD}",
    "live": f"The review closed when the market went live. {_A_SEAT_INSTEAD}",
}
_RULES_CLOSED = {
    "allocating": (
        "The automatic rejections are closed while tables are allocated. To change a rule, choose "
        "Back to review under More… on the phase rail; tables are then allocated again."),
    "published": f"The automatic rejections closed when results were published. {_A_SEAT_INSTEAD}",
    "live": f"The automatic rejections closed when the market went live. {_A_SEAT_INSTEAD}",
}


def _why_the_review_is_closed(market: Market) -> Optional[str]:
    if review_is_open(market.phase):
        return None
    if Lifecycle.results_published(market):
        return "published"
    if market.phase is MarketPhase.ASSIGNMENT:
        return "allocating"
    return "live"


def review_closed_reason(market: Market) -> Optional[str]:
    archived = archived_refusal(market)
    if archived:
        return archived
    why = _why_the_review_is_closed(market)
    return _REVIEW_CLOSED[why] if why else None


def verdict_refusal(giving: Actions.Asked, market: Market) -> Optional[str]:
    return archived_refusal(market) or giving.refused or review_closed_reason(market)


def may_overturn(user_email: str, market: Market) -> bool:
    return Actions.may(
        Actions.CHANGE_VERDICTS, user_email, market, _load_organization(market.organization_id))


ADDING_PHASES = (MarketPhase.ASSIGNMENT, MarketPhase.MARKET_DAYS)

NOT_YET_ADDING = (
    "A vendor is added by hand from Assignment on. Until then, vendors reach this market "
    "through its applications."
)


def adding_refusal(phase: MarketPhase) -> Optional[str]:
    return None if phase in ADDING_PHASES else NOT_YET_ADDING


class MarketChange(NamedTuple):
    market: Market
    organization: Optional[Organization]
    asked: Actions.Asked


def _market_change(
    market_id: str, requesting_user: str, row: Actions.Action,
) -> MarketChange:
    market, organization = _read_market(market_id)
    asked = Actions.ask(row, requesting_user, market, organization)
    if asked.refused:
        raise ForbiddenError(asked.refused)
    refusal = archived_refusal(market)
    if refusal:
        raise MarketArchivedError(refusal)
    return MarketChange(market, organization, asked)


def application_form_lock_reason(market: Market) -> Optional[str]:
    archived = archived_refusal(market)
    if archived:
        return archived
    if market.phase != MarketPhase.DRAFT:
        if market.intake_mode is IntakeMode.FORM:
            return (
                f"The application form is fixed: it cannot change {_since_leaving_draft(market)}, "
                "because applicants answer it."
            )
        return (
            f"The questions are fixed: they cannot change {_since_leaving_draft(market)}, "
            "because your imports are mapped onto them."
        )

    existing_app_count = ApplicationsApi.count_applications_for_market(market.id)
    if existing_app_count > 0:
        app_word = (
            "application has" if existing_app_count == 1 else "applications have"
        )
        return (
            "Application form is locked. "
            f"{existing_app_count} {app_word} already been submitted for this market. "
            "The form cannot be modified once applicants have submitted."
        )

    return None


ASSIGNMENT_RULES_SETTLED = (
    "The table allocation for this market is settled. A rule only takes effect when tables are "
    "allocated, and this market can no longer allocate them. Change a single assignment on the "
    "Assignments page instead."
)


ASSIGNMENT_RULES_PUBLISHED = (
    "Results are published, so the table allocation is settled: a rule only takes effect when "
    "tables are allocated, and they are not allocated again once applicants have been told. Change "
    "a single assignment on the Assignments page instead."
)


def assignment_rules_lock_reason(market: Market) -> Optional[str]:
    phase = market.phase
    if phase is MarketPhase.ARCHIVED:
        return ARCHIVED_REFUSAL
    if route_between(phase.value, MarketPhase.ASSIGNMENT.value) is None:
        return ASSIGNMENT_RULES_SETTLED
    if Lifecycle.results_published(market):
        return ASSIGNMENT_RULES_PUBLISHED
    return None


def rejection_rules_lock_reason(market: Market) -> Optional[str]:
    archived = archived_refusal(market)
    if archived:
        return archived
    why = _why_the_review_is_closed(market)
    return _RULES_CLOSED[why] if why else None


def rejection_facts(market: Market) -> Dict[str, Any]:
    book = RejectionRules.Rulebook(market)
    return {
        "rejectionQuestions": book.questions,
        "rejectionRules": book.served_rules(),
        "rejectionRulesLockReason": rejection_rules_lock_reason(market),
    }


def price_facts(market: Market) -> Dict[str, Any]:
    return {"priceReads": Pricing.Groups(market).keys()}


_WAY_BACK = "Reopen for editing"


def _since_leaving_draft(market: Market) -> str:
    if market.intake_mode is IntakeMode.FORM:
        return "once applications have opened"
    return "once its responses have been imported"


def setup_part(plan: Optional[SetupObject]) -> Dict[str, Any]:
    if plan is None:
        return {}
    shape = plan.model_dump(include={"market_dates", "tiers", "locations", "sections", "pricing"})
    shape.update(Layout.settled_part(plan))
    return shape


def setup_lock_reason(market: Market) -> Optional[str]:
    if market.phase is MarketPhase.DRAFT:
        return None
    settled = (
        f"The setup is settled: it cannot change {_since_leaving_draft(market)}, because "
        "applicants and the table allocation rely on it."
    )
    can_return = (market.phase.value, MarketPhase.DRAFT.value) in VALID_TRANSITIONS
    if can_return and ApplicationsApi.count_applications_for_market(market.id) == 0:
        return (
            f"{settled} While no one has applied, go back to draft to change it: {_WAY_BACK}, "
            "under More… on the phase rail."
        )
    return settled


def _assert_application_form_editable(market: Market) -> None:
    reason = application_form_lock_reason(market)
    if reason:
        raise ApplicationFormLockedError(reason)


def _normalized_select_options(field: FormField, key: str) -> List[str]:
    if not field.options:
        raise BadRequestError(
            f"Field '{key}' is type '{field.type}' but has no options defined"
        )

    options: List[str] = []
    for option in field.options:
        option_value = (option or "").strip()
        if not option_value:
            raise BadRequestError(f"Field '{key}' has a blank option. Options must be non-empty.")
        if option_value in options:
            raise BadRequestError(
                f"Duplicate option '{option_value}' in field '{key}'. Options must be unique."
            )
        options.append(option_value)

    return options


def _normalized_application_form(
    application_form: ApplicationForm,
    published_at: Optional[str] = None,
    essential_options: Optional[EssentialFormOptions] = None,
) -> ApplicationForm:

    unasked = [str(key).strip() for key in application_form.unasked_essentials or [] if str(key).strip()]
    unaskable_error = EssentialFields.unaskable_essential_error(unasked)
    if unaskable_error:
        raise BadRequestError(unaskable_error)

    fields: List[FormField] = []
    seen_keys = set()
    for index, field in enumerate(application_form.fields):
        key = (field.key or "").strip()
        if not key:
            raise BadRequestError(
                f"Field '{field.label or '(untitled)'}' must have a non-empty key"
            )
        if not FORM_FIELD_KEY_PATTERN.match(key):
            raise BadRequestError(
                f"Invalid field key '{key}'. Keys may only contain lowercase letters, "
                "numbers, and underscores."
            )
        if key.startswith(EssentialFields.ESSENTIAL_KEY_PREFIX):
            raise BadRequestError(
                f"Field key '{key}' uses the reserved "
                f"'{EssentialFields.ESSENTIAL_KEY_PREFIX}' prefix. Those keys belong to the "
                "essential questions every form already asks."
            )
        if key in CsvImport.RESERVED_TARGETS:
            raise BadRequestError(
                f"Field key '{key}' is reserved: the import reads that column as "
                f"{CsvImport.RESERVED_TARGETS[key]}. Choose another key."
            )
        if key in seen_keys:
            raise BadRequestError(f"Duplicate field key '{key}'. Field keys must be unique.")
        seen_keys.add(key)

        label = (field.label or "").strip()
        if not label:
            raise BadRequestError(f"Field '{key}' must have a non-empty label")

        if field.type not in VALID_FORM_FIELD_TYPES:
            raise BadRequestError(
                f"Unrecognized field type '{field.type}' for field '{key}'. "
                f"Valid types: {', '.join(sorted(VALID_FORM_FIELD_TYPES))}"
            )

        options = (
            _normalized_select_options(field, key)
            if field.type in ("select", "multi_select")
            else []
        )

        fields.append(field.model_copy(update={
            "key": key,
            "label": label,
            "options": options,
            "order": index,
        }))

    return application_form.model_copy(update={
        "fields": fields,
        "published_at": published_at,
        "essential_options": essential_options,
        "unasked_essentials": unasked,
    })


def _application_form_dump(market: Market) -> Optional[Dict[str, Any]]:
    return market.application_form.model_dump() if market.application_form else None


def assignment_to_show(market: Market, vendors=None) -> Market:
    if market.setup_object is None:
        everyone = [vendor.email for vendor in vendors or []]
        market.assignment_object.assignment_statistics = AssignmentStatistics(
            total_vendors=len(everyone), total_tables=0, total_assignments=0,
            total_assigned_vendors=0, total_assigned_tables=0, unassigned_vendors=everyone,
            unassigned_tables={}, assignments_per_date={}, assignments_per_tier={},
            assignments_per_section={},
        )
        return market
    return describe_stored_assignment(market, vendors)


def derive_market_table_rows(assigned_market: Market) -> List[MarketTableRow]:
    setup_object = assigned_market.setup_object
    if setup_object is None:
        return []

    rows_by_key: Dict[tuple[str, str], Dict[str, Any]] = {}

    for market_date in setup_object.market_dates:
        for section in setup_object.sections:
            for idx in range(section.count):
                table_code = table_code_for(section.name, idx + 1)
                rows_by_key[(market_date.date, table_code)] = {
                    "date": market_date.date,
                    "assignment_slots": [None, None],
                    "location": section.location.name if section.location else "",
                    "section": section.name,
                    "table_choice": "Full Table",
                    "table_code": table_code,
                    "tier": section.tier.name if section.tier else "",
                }

    for assignment in assigned_market.assignment_object.vendor_assignments:
        date_value = assignment.date
        key = (date_value, assignment.table_code)

        if key not in rows_by_key:
            rows_by_key[key] = {
                "date": date_value,
                "assignment_slots": [None, None],
                "location": assignment.location,
                "section": assignment.section,
                "table_choice": "Full Table",
                "table_code": assignment.table_code,
                "tier": assignment.tier,
            }

        row = rows_by_key[key]
        choice_normalized = assignment.table_choice.strip().lower()
        if "full table" in choice_normalized:
            row["assignment_slots"] = [assignment.email, assignment.email]
        elif "half table" in choice_normalized and "left" in choice_normalized:
            row["assignment_slots"][0] = assignment.email
        elif "half table" in choice_normalized and "right" in choice_normalized:
            row["assignment_slots"][1] = assignment.email
        else:
            if row["assignment_slots"][0] is None:
                row["assignment_slots"][0] = assignment.email
            elif row["assignment_slots"][1] is None:
                row["assignment_slots"][1] = assignment.email

    rows: List[MarketTableRow] = []
    for row in rows_by_key.values():
        left_slot, right_slot = row["assignment_slots"]
        assignment: List[str]
        table_choice = "Full Table"

        if left_slot is None and right_slot is None:
            assignment = []
        elif left_slot and right_slot:
            if left_slot == right_slot:
                assignment = [left_slot, right_slot]
                table_choice = "Full Table"
            else:
                assignment = [left_slot, right_slot]
                table_choice = "Half Table"
        else:
            only_email = left_slot or right_slot
            assignment = [only_email] if only_email else []
            table_choice = "Half Table"

        rows.append(MarketTableRow(
            date=row["date"],
            assignment=assignment,
            assignment_slots=[left_slot, right_slot],
            location=row["location"],
            section=row["section"],
            table_choice=table_choice,
            table_code=row["table_code"],
            tier=row["tier"],
        ))

    return sorted(
        rows,
        key=lambda row: (row.date, row.location, row.section, table_code_sort_key(row.table_code)),
    )


def derive_unassigned_tables_from_rows(rows: List[MarketTableRow]) -> Dict[str, List[UnassignedTableEntry]]:
    unassigned_tables: Dict[str, List[UnassignedTableEntry]] = {}

    for row in rows:
        if len(row.assignment) > 1:
            continue

        if row.date not in unassigned_tables:
            unassigned_tables[row.date] = []
        unassigned_tables[row.date].append(UnassignedTableEntry(
            table_code=row.table_code,
            table_choice=row.table_choice,
        ))

    return unassigned_tables


def get_market(market_id: str) -> Optional[Dict[str, Any]]:
    return markets_collection.find_one(live({"id": market_id}))


class MarketContext(NamedTuple):
    document: Dict[str, Any]
    market: Optional[Market]
    organization: Optional[Organization]
    organization_dict: Optional[Dict[str, Any]]


def _log_unreadable_market(market_id: str, error: Exception) -> None:
    logger.warning("Stored market %s failed validation: %s", market_id, parse_failure_detail(error))


def _readable_market(document: Dict[str, Any]) -> Optional[Market]:
    try:
        return market_from_document(document)
    except Exception as e:
        _log_unreadable_market(document.get('id'), e)
        return None


def read_refused(market: Market, role: Optional[MarketRole]) -> bool:
    return Actions.role_refusal(Actions.READ, role, market.permissions) is not None


def load_market_context(market_id: str) -> Optional[MarketContext]:
    market_dict = markets_collection.find_one(live({"id": market_id}))
    if not market_dict:
        return None

    market = _readable_market(market_dict)
    if market is None:
        return MarketContext(market_dict, None, None, None)

    organization, org_dict = _load_organization_context(market.organization_id)

    return MarketContext(market_dict, market, organization, org_dict)


def _stamp_effective_market_state(market: Dict[str, Any], phase: MarketPhase) -> None:
    market['phase'] = phase.value
    market[market_doc_key('is_draft')] = phase == MarketPhase.DRAFT
    market[market_doc_key('intake_mode')] = intake_mode_from_market_document(market).value


def leave_out_every_answer(market_document: Dict[str, Any]) -> None:
    key = market_doc_key("example_columns")
    columns = market_document.get(key)
    if isinstance(columns, list):
        market_document[key] = [
            {field: value for field, value in column.items() if field != "answers"}
            for column in columns]


def read_market_logo(market_id: str, requesting_user: str, request: Request) -> Response:
    try:
        market = _load_market_for(market_id, requesting_user, Actions.READ)
    except (ForbiddenError, MarketNotFoundError):
        raise NotFoundError(MARKET_NOT_READABLE)
    organization = _load_organization_context(market.organization_id)[1]
    return OrganizationLook.logo_response(organization, request)


def get_market_for_user(user_email: str, market_id: str) -> Optional[Dict[str, Any]]:
    context = load_market_context(market_id)
    if context is None or context.market is None:
        return None

    market_dict = context.document
    market = context.market
    org_dict = context.organization_dict

    reader = UsersApi.get_user(user_email)
    user_role = PermissionsApi.get_user_market_role(
        user_email, market, context.organization, user=reader)
    chosen = Actions.is_chosen(user_email, market)
    if read_refused(market, user_role):
        return None
    accounts = _Accounts(reader, _named_by_the_read(market, context.organization))

    market_dict['_id'] = str(market_dict['_id'])
    leave_out_what_no_read_serves(market_dict)
    _stamp_effective_market_state(market_dict, market.phase)
    form_lock_reason = application_form_lock_reason(market)
    market_dict['applicationFormLockReason'] = form_lock_reason
    market_dict['assignmentRulesLockReason'] = assignment_rules_lock_reason(market)
    from api.placements import assign_refusal
    market_dict['assignRefusalReason'] = assign_refusal(market)
    market_dict.update(rejection_facts(market))
    market_dict['nothingLeadsTheCard'] = market.nothing_leads_the_card
    market_dict['noAutomaticRejections'] = market.no_automatic_rejections
    market_dict.update(price_facts(market))
    market_dict['setupLockReason'] = setup_lock_reason(market)
    market_dict[PLAN_REVISION_KEY] = market.plan_revision
    market_dict['csvStartRefusal'] = CsvProposal.refusal(market_dict)
    market_dict['assignmentOutOfDate'] = (
        changed_since_run(market) if market.phase is MarketPhase.ASSIGNMENT else []
    )
    market_dict['allocation'] = Lifecycle.allocation(
        market, changed=market_dict['assignmentOutOfDate']).value
    market_dict['orphanedPins'] = [
        {"email": pin.email, "date": pin.date, "tableCode": pin.table_code}
        for pin in orphaned_pins(
            market.setup_object, market.assignment_object.vendor_assignments or [],
        )
    ]
    reached = PhaseRecord.phases_reached(market_dict, AttendanceApi.market_has_attendance)
    market_dict['phasesReached'] = sorted(reached.phases)
    market_dict['phaseRecordComplete'] = reached.complete
    refusals = role_action_refusals(user_role, market.phase, market.permissions, chosen)
    market_dict['actionRefusals'] = refusals
    market_dict['readOnlyReason'] = read_only_reason(market, refusals)
    market_dict['permissionTable'] = Actions.table(market)
    market_dict['organizationLook'] = OrganizationLook.served_look(context.organization_dict)
    verdicts_settled = review_closed_reason(market)
    market_dict['verdictsSettledReason'] = verdicts_settled
    adding_vendors = adding_refusal(market.phase)
    market_dict['addingVendorsReason'] = adding_vendors
    publish_waits = ApplicantsApi.publish_results_refusal(
        market, changed=market_dict['assignmentOutOfDate'])
    market_dict['publishWaitsReason'] = publish_waits
    market_dict['publishOutcomes'] = (
        None if refusals[Actions.PUBLISH_RESULTS.id] or publish_waits
        else ResultOutcome.outcome_counts(market)
    )
    market_dict['applicationsStopped'] = market.applications_stopped
    market_dict['applicationsStopReason'] = ApplicantsApi.applications_stop_refusal(market)
    market_dict['vendorSelfCheckIn'] = market.vendor_self_check_in
    market_dict['transitionBlockers'] = {
        to_phase: [blocker.payload() for blocker in blockers]
        for to_phase, blockers in transition_verdicts(market, db).items()
    }
    market_dict['discordSetUp'] = DiscordClient.credentials() is not None
    from api.discord_connection import leave_out_what_is_not_served, shown_vendors
    market_dict['discordVendors'] = [vendor.served() for vendor in shown_vendors(market).values()]
    leave_out_what_is_not_served(market_dict)
    if form_lock_reason is not None or Actions.role_refusal(
            Actions.CHANGE_FORM, user_role, market.permissions) is not None:
        leave_out_every_answer(market_dict)
    if market.organization_id and org_dict:
        market_dict['organization_name'] = org_dict.get('name')
    reader_id = reader.id if reader else None
    in_organization = PermissionsApi.in_market_organization(market, context.organization, reader_id)
    may_give_roles = Actions.role_refusal(
        Actions.MANAGE_EDITORS_AND_VIEWERS, user_role, market.permissions) is None
    market_dict['peopleWithAccess'] = [
        {"userId": person.user_id, "email": person.email, "role": person.role.value,
         "marketRole": person.market_role.value if person.market_role else None,
         "organizationRole": person.organization_role,
         "fromOrganization": person.from_organization}
        for person in PermissionsApi.people_with_access(
            market, context.organization, in_organization or may_give_roles, accounts.email_of)
    ]
    market_dict['inOrganization'] = in_organization
    may_give_verdicts = Actions.role_refusal(
        Actions.GIVE_VERDICTS, user_role, market.permissions, chosen) is None
    follow_up_owners = [
        account for uid in PermissionsApi.follow_up_owners_for(
            market, context.organization, reader_id)
        if (account := accounts.of(uid))
    ] if may_give_verdicts else []
    market_dict['peopleOnMarket'] = [account.email for account in follow_up_owners]
    market_dict['reviewTeam'] = ReviewTeam.served(
        ReviewTeam.team_of(market), market, context.organization)
    may_choose = review_is_open(market.phase) and Actions.role_refusal(
        Actions.CHOOSE_REVIEWERS, user_role, market.permissions) is None
    candidates = [
        account.email
        for uid in reviewer_candidate_ids(market, context.organization, reader)
        if (account := accounts.of(uid))
    ] if may_choose else []
    market_dict['reviewerCandidates'] = sorted(candidates)
    return market_dict


def get_markets_by_owner_email(owner_email: str) -> List[Dict[str, Any]]:
    return list(markets_collection.find(live({f"roles.{owner_email}": MarketRole.OWNER.value})))


def _named_by_the_read(market: Market, organization: Optional[Organization]) -> List[str]:
    named = list(market.roles or {})
    if organization is not None and organization.id == market.organization_id:
        named += PermissionsApi.organization_people_in_order(organization)
    return named


class _Accounts:
    def __init__(self, reader: Any, named: List[str]) -> None:
        others = [user_id for user_id in dict.fromkeys(named) if user_id and not (
            reader and user_id == reader.id)]
        self._by_id: Dict[str, Any] = dict.fromkeys(others)
        self._by_id.update(UsersApi.get_users_by_ids(others))
        if reader:
            self._by_id[reader.id] = reader

    def of(self, user_id: str) -> Any:
        if user_id not in self._by_id:
            self._by_id[user_id] = UsersApi.get_user_by_id(user_id)
        return self._by_id[user_id]

    def email_of(self, user_id: str) -> Optional[str]:
        account = self.of(user_id)
        return account.email if account else None


class _SummaryLookups:
    def __init__(self, organizations: Optional[List[Dict[str, Any]]] = None) -> None:
        self._organizations: Dict[str, Any] = {org['id']: org for org in (organizations or [])}
        self._models: Dict[str, Optional[Organization]] = {}

    def organization(self, org_id: str) -> Optional[Dict[str, Any]]:
        if org_id not in self._organizations:
            self._organizations[org_id] = OrgsApi.get_organization(org_id)
        return self._organizations[org_id]

    def organization_model(self, org_id: Optional[str]) -> Optional[Organization]:
        if not org_id:
            return None
        if org_id not in self._models:
            org = self.organization(org_id)
            self._models[org_id] = _organization_from_document(org) if org else None
        return self._models[org_id]


def _decorate_market_summary(
    market: Dict[str, Any], parsed: Market, user_role: Optional[MarketRole],
    lookups: _SummaryLookups, *, chosen: bool,
) -> Dict[str, Any]:
    market['_id'] = str(market['_id'])
    leave_out_what_no_read_serves(market)
    from api.discord_connection import leave_out_what_is_not_served
    leave_out_what_is_not_served(market)
    phase = phase_from_market_document(market)
    _stamp_effective_market_state(market, phase)
    market['actionRefusals'] = role_action_refusals(user_role, phase, parsed.permissions, chosen)
    organization_id = market_doc_field(market, 'organization_id')
    if organization_id:
        org = lookups.organization(organization_id)
        if org:
            market['organization_name'] = org.get('name')
    return market


def _summary_role(market: Market, user_id: str, lookups: _SummaryLookups) -> Optional[MarketRole]:
    return PermissionsApi.market_role_of(
        user_id, market, lookups.organization_model(market.organization_id))


def _listed(
    document: Dict[str, Any], user_id: str, user_email: str, lookups: _SummaryLookups,
) -> Optional[Dict[str, Any]]:
    market = _readable_market(document)
    if market is None:
        return None
    role = _summary_role(market, user_id, lookups)
    if read_refused(market, role):
        return None
    return _decorate_market_summary(
        document, market, role, lookups, chosen=Actions.is_chosen(user_email, market))


LISTED_FIELDS = {market_doc_key("example_columns"): 0}


def get_markets_for_user(user_email: str) -> List[Dict[str, Any]]:
    user = UsersApi.get_user(user_email)
    if not user:
        return []
    user_id = user.id

    seen_ids = set()
    result = []

    user_orgs = OrgsApi.organization_documents_of(user_id)
    lookups = _SummaryLookups(user_orgs)

    markets_with_role = markets_collection.find(
        live({f"{market_doc_key('roles')}.{user_id}": {"$exists": True}}), LISTED_FIELDS
    )
    org_ids = [org['id'] for org in user_orgs]
    org_markets = markets_collection.find(
        live(market_doc_filter("organization_id", {"$in": org_ids})), LISTED_FIELDS
    ) if org_ids else []

    for documents in (markets_with_role, org_markets):
        for document in documents:
            mid = document["id"]
            if mid in seen_ids:
                continue
            seen_ids.add(mid)
            entry = _listed(document, user_id, user_email, lookups)
            if entry is not None:
                result.append(entry)

    return result


def _convert_roles_keys_to_user_ids(roles: Dict[str, str]) -> Dict[str, str]:
    result = {}
    for key, role in roles.items():
        if "@" in key:
            user = UsersApi.get_user(key)
            if user:
                result[user.id] = role
            else:
                result[key] = role
        else:
            result[key] = role
    return result


MARKET_CREATE_FIELDS = (
    "name", "creation_date", "organization_id", "intake_mode", "setup_object", "application_form",
)


def new_market(body: Dict[str, Any], roles: Dict[str, Any]) -> Market:
    chosen = {field: body[field] for field in MARKET_CREATE_FIELDS if field in body}
    return Market.model_validate(
        {**chosen, "roles": roles, "modification_list": [],
         "assignment_object": {"state": AssignmentState.NONE}})


def create_market(market: Market, owner_email: str) -> tuple:
    market = new_market(market.model_dump(), market.roles)
    if market.setup_object:
        plan, _removed = _with_the_layouts(
            market.model_copy(update={"setup_object": None}), market.setup_object, None, None)
        refusal = _plan_refusal(plan)
        if refusal:
            raise BadRequestError(refusal)
        market = market.model_copy(update={"setup_object": plan})
    market_dict = market.model_dump()
    market_dict["phase_history"] = [
        PhaseRecord.phase_entry(MarketPhase.DRAFT.value, owner_email).model_dump()
    ]
    market_dict["permissions"] = _organization_default_rows(market.organization_id)
    market_dict["application_form"] = (
        _normalized_application_form(market.application_form).model_dump()
        if market.application_form
        else None
    )
    roles = market_dict.get('roles', {})
    roles = _convert_roles_keys_to_user_ids(roles)
    market_dict["roles"] = roles

    owner_count = sum(1 for role in roles.values() if role == MarketRole.OWNER.value)
    if owner_count != 1:
        raise ValueError("Market must have exactly one owner in roles dict")

    market_id = market.id
    market_dict = convert_keys_to_camel_case(market_dict)

    refusal = market_name_refusal(market.name) or public_address_refusal(market.name)
    if refusal:
        raise BadRequestError(refusal)

    try:
        result = markets_collection.insert_one(market_dict)
    except DuplicateKeyError as e:
        raise BadRequestError(_address_taken(market.name)) from e

    if market.organization_id:
        try:
            added = OrgsApi.organizations_collection.update_one(
                live({"id": market.organization_id}),
                {"$addToSet": {"markets": market_id}}
            )
        except Exception as e:
            logger.warning("Failed to add market to organization: %s", type(e).__name__)
        else:
            if added.matched_count == 0:
                markets_collection.delete_one({"id": market_id})
                raise NotFoundError("Organization not found")

    return result, market_id


def _organization_default_rows(organization_id: Optional[str]) -> Dict[str, Dict[str, str]]:
    organization = OrgsApi.get_organization(organization_id) if organization_id else None
    rows = Actions.organization_rows((organization or {}).get(OrgsApi.DEFAULT_PERMISSIONS))
    return {row_id: held.model_dump() for row_id, held in rows.items()}


MARKET_NAME_MAX = 100


def market_name_refusal(name: str) -> Optional[str]:
    trimmed = (name or "").strip()
    if not trimmed:
        return "A market needs a name."
    if any(unicodedata.category(character) in ("Cc", "Zl", "Zp") for character in name):
        return "A market's name must be on one line."
    if len(trimmed) > MARKET_NAME_MAX:
        return f"A market's name can be at most {MARKET_NAME_MAX} characters."
    return None


def public_address_refusal(name: str, market_id: Optional[str] = None) -> Optional[str]:
    slug = market_name_slug(name or "")
    query: Dict[str, Any] = (
        market_doc_filter("slug", slug) if slug else market_doc_filter("name", name)
    )
    if market_id is not None:
        query.update(market_doc_filter("id", {"$ne": market_id}))
    if markets_collection.find_one(query, market_doc_projection(["id"])) is None:
        return None
    return _address_taken(name)


def _address_taken(name: str) -> str:
    slug = market_name_slug(name or "")
    if slug:
        return (
            f"Another market already uses the web address /{slug}. "
            "Choose a name that is different in more than accents or punctuation."
        )
    return "Another market already has this name."


ONLY_APPROVED_CREATE_MARKETS = "Only approved organizations create markets."


def create_owned_market(owner: User, data: Dict[str, Any]) -> str:
    try:
        market = new_market(data, {owner.id: MarketRole.OWNER.value})
    except ValidationError as e:
        logger.warning("Refused a new market: %s", parse_failure_detail(e))
        raise BadRequestError(field_named_copy("Invalid market", e)) from e
    refusal = organization_refusal(owner.email, data.get("organization_id"))
    if refusal:
        raise BadRequestError(refusal)
    organization = OrgsApi.get_organization(data["organization_id"])
    if organization is not None and not OrganizationApproval.is_approved(organization):
        raise ForbiddenError(ONLY_APPROVED_CREATE_MARKETS)
    with UsageLimits.reservation(UsageLimits.markets_key(data["organization_id"])) as ahead:
        if organization is not None:
            quota_refusal = UsageLimits.markets_refusal(
                organization.get("name") or "",
                lambda: organization_market_count(data["organization_id"]) + ahead)
            if quota_refusal:
                raise BadRequestError(quota_refusal)
        _result, market_id = create_market(market, owner.email)
    History.record_for_organization(
        data["organization_id"], owner.email, History.CREATE_MARKET,
        subject={"market_id": market_id},
        detail=lambda: History.changes({"name": None}, {"name": market.name}),
    )
    return market_id


def organization_market_count(organization_id: str) -> int:
    return markets_collection.count_documents(
        live(market_doc_filter("organization_id", organization_id)))


def organization_market_ids(organization_id: str) -> List[str]:
    return [
        market_doc_field(doc, "id")
        for doc in markets_collection.find(
            live(market_doc_filter("organization_id", organization_id)),
            market_doc_projection(("id",)))]


def organization_refusal(user_email: str, organization_id: Optional[str]) -> Optional[str]:
    if not organization_id:
        return "organization_id is required"
    organization = OrgsApi.get_organization(organization_id)
    if not organization:
        return "Organization not found"
    user = UsersApi.get_user(user_email)
    if user is None or user.id not in organization_people_of(organization):
        return "User is not a member of this organization"
    return None


def assignment_run_refusal(market: Market, organization: Optional[Organization]):
    return UsageLimits.assignment_runs_refusal(
        market.organization_id or "", organization.name if organization else "Your organization")


def get_assigned_market(market_id: str, requesting_user: Optional[str] = None) -> tuple[Dict[str, Any], int]:
    context = load_market_context(market_id)
    if context is None:
        return {"error": "Market not found"}, 404

    if requesting_user:
        if context.market is None:
            return {"error": "Invalid market data"}, 400

        refused = Actions.refusal(Actions.READ, requesting_user, context.market, context.organization)
        if refused:
            return {"error": refused}, 403

    market_dict = convert_keys_to_snake_case(context.document)

    if "setup_object" in market_dict and market_dict["setup_object"]:
        if "assignment_options" not in market_dict["setup_object"]:
            market_dict["setup_object"]["assignment_options"] = {
                "max_assignments_per_vendor": None,
                "max_half_table_proportion_per_section": None,
            }

    market_dict["assignment_object"] = {
        "vendor_assignments": [],
        "assignment_date": "",
        "assignment_statistics": None
    }

    market = market_from_document(context.document, market_dict)
    if not requesting_user or not Actions.refusal(
            Actions.ASSIGN, requesting_user, context.market, context.organization):
        too_many_runs = assignment_run_refusal(market, context.organization)
        if too_many_runs:
            return too_many_runs
    try:
        vendors = solver_vendors_for(market)
    except IncompleteApplicationsError as incomplete:
        return {"error": incomplete.message()}, 400

    if not vendors:
        return {"error": NOTHING_TO_ASSIGN}, 400

    assigned_market = assign_market(market, vendors)
    assigned_market_dict = assigned_market.model_dump()

    assigned_market_dict = convert_keys_to_camel_case(assigned_market_dict)
    leave_out_every_answer(assigned_market_dict)
    if context.organization_dict:
        assigned_market_dict['organizationName'] = context.organization_dict.get('name')
    return assigned_market_dict, 200


class CountedAssignment(NamedTuple):
    market: Market
    statistics: AssignmentStatistics
    vendors: List[SolverVendor]
    outside: List[Tuple[SolverVendor, Application]]
    rows: List[MarketTableRow]


def counted_assignment(market: Market) -> Optional[CountedAssignment]:
    market.assignment_object.assignment_statistics = None
    vendors = vendors_to_show(market)
    assigned_market = assignment_to_show(market, vendors)
    stats = assigned_market.assignment_object.assignment_statistics
    if stats is None:
        return None

    rows = derive_market_table_rows(assigned_market)
    stats.unassigned_tables = derive_unassigned_tables_from_rows(rows)
    outside = outside_the_run(market, {vendor.email for vendor in vendors})
    count_outside_vendors_who_need_tables(
        stats, [vendor.email for vendor, application in outside if needs_a_table(application)],
        assigned_market.assignment_object.vendor_assignments or [],
    )
    return CountedAssignment(assigned_market, stats, vendors, outside, rows)


def table_days_free(rows: Iterable[MarketTableRow]) -> int:
    return sum(1 for row in rows if not any(row.assignment_slots))


def get_assignment_statistics(market_id: str, requesting_user: Optional[str] = None) -> tuple[Dict[str, Any], int]:
    context = load_market_context(market_id)
    if context is None:
        return {"error": "Market not found"}, 404
    if context.market is None:
        return {"error": "Invalid market data"}, 400

    market = context.market

    if requesting_user:
        refused = Actions.refusal(Actions.READ, requesting_user, market, context.organization)
        if refused:
            return {"error": refused}, 403

    counted = counted_assignment(market)
    if counted is None:
        return {"error": "The result's statistics could not be counted."}, 500
    assigned_market, stats, vendors, outside = (
        counted.market, counted.statistics, counted.vendors, counted.outside)
    placed_rows = assigned_market.assignment_object.vendor_assignments or []

    payload = convert_keys_to_camel_case(stats.model_dump())
    payload["unplacedDates"] = [
        {"email": entry.email, "date": entry.date, "reason": entry.reason.value}
        for entry in unplaced_dates(
            assigned_market.setup_object, vendors, placed_rows,
        )
    ]
    payload["overriddenPlacements"] = [
        {
            "email": entry.email,
            "date": entry.date,
            "tableCode": entry.table_code,
            "overrides": [override.value for override in entry.overrides],
        }
        for entry in overridden_placements(
            vendors, placed_rows,
            not_approved=[
                vendor for vendor, application in outside if is_not_approved(application)],
            added_by_hand=[
                vendor for vendor, application in outside if was_added_by_hand(application)],
        )
    ]
    payload["vendorNames"] = ApplicationsApi.vendor_names_for_market(market_id)
    return payload, 200


_HISTORY_GROUPS_LEFT_OUT = frozenset({"Reading"})
_HISTORY_ROWS_LEFT_OUT = frozenset({Actions.REVIEW_WHEN_CHOSEN})
_HISTORY_GROUP_ALSO_READS = {"Payments": ((Actions.ASSIGN.id, History.OWED_TAKEN_BACK),
                                          (Actions.ASSIGN.id, History.OWED_DROPPED)),
                             "Applications": ((History.REVIEW_STATE_MIGRATED, History.DEALT),)}


def history_groups() -> List[Dict[str, Any]]:
    groups: Dict[str, List[Dict[str, str]]] = {}
    for row in Actions.ACTIONS.values():
        if row.group not in _HISTORY_GROUPS_LEFT_OUT and row not in _HISTORY_ROWS_LEFT_OUT:
            groups.setdefault(row.group, []).append({"id": row.id, "label": row.label})
    groups.setdefault("Applications", []).append(
        {"id": History.APPLY, "label": "Apply, or change one's own application"})
    return [{"group": group, "actions": actions} for group, actions in groups.items()]


def _history_instant(value: Optional[str]) -> Tuple[Optional[str], bool]:
    if not value:
        return None, True
    try:
        instant = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None, False
    if instant.tzinfo is None:
        return None, False
    return instant.astimezone(timezone.utc).isoformat(), True


def _history_day(value: Optional[str]) -> bool:
    if not value:
        return True
    try:
        return datetime.strptime(value, "%Y-%m-%d").date().isoformat() == value
    except ValueError:
        return False


def get_history(
    market_id: str, requesting_user: str, args: Dict[str, str],
) -> tuple[Dict[str, Any], int]:
    context = load_market_context(market_id)
    if context is None:
        return {"error": "Market not found"}, 404
    if context.market is None:
        return {"error": "Invalid market data"}, 400

    refused = Actions.refusal(
        Actions.READ_HISTORY, requesting_user, context.market, context.organization)
    if refused:
        return {"error": refused}, 403

    groups = history_groups()
    actions = None
    group = args.get("group")
    if group:
        actions = next(
            ([row["id"] for row in g["actions"]] for g in groups if g["group"] == group), None)
        if actions is None:
            return {"error": "The history has no such kind of change."}, 400
    since, since_read = _history_instant(args.get("since"))
    until, until_read = _history_instant(args.get("until"))
    day = args.get("day")
    if not (since_read and until_read and _history_day(day)):
        return {"error": "The history's dates could not be read."}, 400
    before = args.get("before")
    if before and History.parse_cursor(before) is None:
        return {"error": "That page of the history could not be read."}, 400
    own = args.get("own")
    if own and args.get("vendor"):
        return {"error": "The history is one vendor's own, or narrowed by a vendor, not both."}, 400

    entries, after = History.entries_page(
        market_id, before=before or None, actor=args.get("actor") or None, actions=actions,
        kinds=_HISTORY_GROUP_ALSO_READS.get(group, ()),
        vendor=own or args.get("vendor") or None, since=since, until=until, day=day or None,
    )
    names = ApplicationsApi.vendor_names_for_market(market_id)
    if own:
        entries = [History.vendors_own_part(entry, own) for entry in entries]
        held = {email for entry in entries for email in entry.get("vendors") or []}
        names = {email: name for email, name in names.items() if email in held}
    body: Dict[str, Any] = {
        "entries": [
            {**convert_keys_to_camel_case({k: v for k, v in entry.items()
                                           if k not in ("subject", "detail")}),
             "subject": entry.get("subject") or {}, "detail": entry.get("detail")}
            for entry in entries
        ],
        "next": after,
        "vendorNames": names,
    }
    if not before:
        body["actors"] = History.actors(market_id)
        body["groups"] = groups
    return body, 200


def _market_csv_filename(
    market_name: Optional[str], market_id: str, kind: str = "assigned",
) -> str:
    name = (market_name or market_id or "market").strip() or "market"
    safe = "".join(c if c.isalnum() or c in (" ", "-", "_") else " " for c in name)
    safe = "_".join(safe.split())
    return f"{safe}_{kind}.csv"


def get_assignment_csv(market_id: str, requesting_user: Optional[str] = None) -> tuple[Dict[str, Any], int]:
    context = load_market_context(market_id)
    if context is None:
        return {"error": "Market not found"}, 404
    if context.market is None:
        return {"error": "Invalid market data"}, 400

    market = context.market

    if requesting_user:
        refused = Actions.refusal(Actions.EXPORT_CSV, requesting_user, market, context.organization)
        if refused:
            return {"error": refused}, 403

    if market.setup_object is None:
        return {"error": "Market has no setup configured"}, 400

    market.assignment_object.assignment_statistics = None
    vendors = vendors_to_show(market)
    assigned_market = assignment_to_show(market, vendors)
    assigned_market_dict = assigned_market.model_dump()

    csv_content = market_csv_to_string(
        assigned_market_dict, ApplicationsApi.vendor_names_for_market(market_id),
        ApplicationsApi.vendor_full_names_for_market(market_id),
        {vendor.email for vendor in not_approved_vendors(
            market, {vendor.email for vendor in vendors})},
    )

    filename = _market_csv_filename(context.document.get("name"), market_id)
    return {"csv_content": csv_content, "filename": filename, "market_id": market_id}, 200


def is_approved(application: Application) -> bool:
    return application.status is ApplicationStatus.REVIEWER_APPROVED


def is_not_approved(application: Application) -> bool:
    return not is_approved(application)


def was_added_by_hand(application: Application) -> bool:
    return ReviewState.is_added(application.model_dump())


def needs_a_table(outside: Optional[Application]) -> bool:
    return outside is None or is_approved(outside)


def count_outside_vendors_who_need_tables(
    stats: AssignmentStatistics,
    need_tables: Iterable[str],
    placements: Iterable[VendorAssignmentResult],
) -> None:
    seated = {placement.email for placement in placements}
    for email in sorted(set(need_tables)):
        stats.total_vendors += 1
        if email in seated:
            stats.total_assigned_vendors += 1
        else:
            stats.unassigned_vendors.append(email)


def not_approved_vendors(market: Market, in_the_run: Iterable[str]) -> List[SolverVendor]:
    return [
        vendor for vendor, application in outside_the_run(market, in_the_run)
        if is_not_approved(application)
    ]


def outside_the_run(
    market: Market, in_the_run: Iterable[str],
) -> List[Tuple[SolverVendor, Application]]:
    return outside_solver_vendors(
        market.id, EssentialFields.effective_essential_options_for_market(market), in_the_run)


def _placeable(vendor: SolverVendor, outside: Optional[Application]) -> Dict[str, Any]:
    not_approved = None
    if outside is not None and is_not_approved(outside):
        not_approved = {
            "status": outside.status.value,
            "verdictBy": ApplicantsApi.giver_payload(outside.verdict_by),
            "verdictAt": outside.verdict_at,
            "verdictReason": outside.verdict_reason,
            "undecided": ReviewState.is_undecided(outside.model_dump()),
        }
    return {
        "inTheRun": outside is None,
        "needsATable": needs_a_table(outside),
        "addedByHand": outside is not None and was_added_by_hand(outside),
        "email": vendor.email,
        "tableChoice": vendor.table_choice,
        "availableDates": sorted(vendor.available_dates),
        "acceptedTiersByDate": {
            date: sorted(tiers) for date, tiers in vendor.accepted_tiers_by_date.items()
        },
        "maxDates": vendor.max_dates,
        "notApproved": not_approved,
    }


def get_market_tables(market_id: str, requesting_user: Optional[str] = None) -> tuple[List[Dict[str, Any]] | Dict[str, Any], int]:
    context = load_market_context(market_id)
    if context is None:
        return {"error": "Market not found"}, 404
    if context.market is None:
        return {"error": "Invalid market data"}, 400

    market = context.market

    if requesting_user:
        refused = Actions.refusal(Actions.READ, requesting_user, market, context.organization)
        if refused:
            return {"error": refused}, 403

    market.assignment_object.assignment_statistics = None
    vendors = vendors_to_show(market)

    assigned_market = assignment_to_show(market, vendors)

    rows = derive_market_table_rows(assigned_market)
    groups = Pricing.Groups(market)
    answers = Pricing.vendor_answers(groups, market_id)
    placeable = [_placeable(vendor, None) for vendor in vendors] + [
        _placeable(vendor, application)
        for vendor, application in outside_the_run(market, {vendor.email for vendor in vendors})
    ]
    return {
        "rows": [
            {**convert_keys_to_camel_case(row.model_dump()),
             "prices": Pricing.row_prices(groups, row, answers)}
            for row in rows
        ],
        "vendorNames": ApplicationsApi.vendor_names_for_market(market_id),
        "vendorSearch": ApplicationsApi.vendor_search_terms_for_market(
            market_id,
            market.application_form.fields if market.application_form else [],
            {email for row in rows for email in row.assignment_slots if email}
            | {vendor["email"] for vendor in placeable},
        ),
        "vendors": placeable,
    }, 200


def finalization_update(
    from_phase: str, to_phase: str, document: Dict[str, Any]
) -> Dict[str, Any]:
    form_key = market_doc_key("application_form")
    stored_form = document.get(form_key)

    if from_phase == MarketPhase.DRAFT.value and to_phase == MarketPhase.APPLICATIONS.value:
        stamp = datetime.now(timezone.utc).isoformat()
        published_key = market_doc_key("published_at")
        if isinstance(stored_form, dict):
            return {f"{form_key}.{published_key}": stamp}
        return {form_key: {"fields": [], published_key: stamp}}

    if to_phase == MarketPhase.DRAFT.value:
        if isinstance(stored_form, dict):
            return {f"{form_key}.{market_doc_key('published_at')}": None}
        return {}

    return {}


def taking_applications_update(
    from_phase: str, to_phase: str, document: Dict[str, Any],
) -> Dict[str, Any]:
    stopped_key = market_doc_key("applications_stopped")
    if to_phase == MarketPhase.APPLICATIONS.value and from_phase == MarketPhase.ASSIGNMENT.value:
        if intake_mode_from_market_document(document) is IntakeMode.FORM:
            return {stopped_key: True}
        return {}
    if to_phase in (MarketPhase.DRAFT.value, MarketPhase.APPLICATIONS.value):
        return {stopped_key: False}
    return {}


class PhaseChangedUnderRequest(ConflictError):
    def __init__(self, actual_phase: str, from_phase: str, target_phase: str):
        self.actual_phase = actual_phase
        self.from_phase = from_phase
        self.target_phase = target_phase
        super().__init__(
            f"This market moved to the '{actual_phase}' phase while the request was in flight, so "
            f"it can no longer move to '{target_phase}' from '{from_phase}'. "
            "Reload the market and try again."
        )

    def body(self) -> Dict[str, Any]:
        conflict = PreconditionResult(id="phase_changed", passed=False, message=self.message)
        return convert_keys_to_camel_case({
            "error": "phase_changed",
            "current_phase": self.actual_phase,
            "target_phase": self.target_phase,
            "blockers": [conflict.payload()],
        })


class MoveBlockedUnderRequest(ConflictError):
    def __init__(self, current_phase: str, target_phase: str, blockers: List[PreconditionResult]):
        self.current_phase = current_phase
        self.target_phase = target_phase
        self.blockers = blockers
        super().__init__(blockers[0].message)

    def body(self) -> Dict[str, Any]:
        return convert_keys_to_camel_case({
            "error": "preconditions_not_met",
            "current_phase": self.current_phase,
            "target_phase": self.target_phase,
            "blockers": [b.payload() for b in self.blockers],
        })


def _what_the_move_stood_on(from_phase: str, to_phase: str) -> Tuple[str, ...]:
    if (from_phase, to_phase) == (MarketPhase.ASSIGNMENT.value, MarketPhase.APPLICATIONS.value):
        return (market_doc_key("results_published"),)
    if (from_phase, to_phase) == (MarketPhase.DRAFT.value, MarketPhase.APPLICATIONS.value):
        return (FORM_REVISION_KEY, PLAN_REVISION_KEY)
    return ()


def _what_changed_under_the_move(latest: Dict[str, Any], to_phase: str) -> List[PreconditionResult]:
    blockers = evaluate_transition(market_from_document(latest), to_phase, db)
    return blockers or [PreconditionResult(id="market_changed", passed=False, message=MARKET_CHANGED)]


def apply_phase_transition(
    document: Dict[str, Any], to_phase: str, by: Optional[str] = None,
) -> None:
    phase_key = market_doc_key("phase")
    is_draft_key = market_doc_key("is_draft")
    from_phase = phase_from_market_document(document).value

    try:
        write_market(document, {
            "$set": {
                phase_key: to_phase,
                is_draft_key: to_phase == MarketPhase.DRAFT.value,
                **finalization_update(from_phase, to_phase, document),
                **taking_applications_update(from_phase, to_phase, document),
            },
            "$push": PhaseRecord.push_entries(document, to_phase, by),
        }, holds=_what_the_move_stood_on(from_phase, to_phase))
    except MarketChanged as changed:
        latest = changed.latest
        actual_phase = phase_from_market_document(latest).value
        if actual_phase == from_phase and latest.get(phase_key) == document.get(phase_key):
            raise MoveBlockedUnderRequest(
                from_phase, to_phase, _what_changed_under_the_move(latest, to_phase)) from None
        raise PhaseChangedUnderRequest(actual_phase, from_phase, to_phase) from None


class MoveUnavailable(BadRequestError):
    pass


def take_move(
    context: MarketContext, to_phase: str, recorder: History.Recorder,
) -> List[PreconditionResult]:
    market = context.market
    market_id = context.document["id"]
    from_phase = market.phase.value
    if (from_phase, to_phase) not in VALID_TRANSITIONS:
        raise MoveUnavailable(
            f"Transition from '{from_phase}' to '{to_phase}' is not available in the current phase."
        )
    blockers = evaluate_transition(market, to_phase, db)
    if blockers:
        return blockers
    apply_phase_transition(context.document, to_phase, by=recorder.actor)

    swept: Dict[str, int] = {}
    if from_phase == MarketPhase.OFFERS.value and to_phase == MarketPhase.MARKET_DAYS.value:
        try:
            swept["swept"] = ReviewState.sweep_offers(market_id)
            logger.info(
                "Swept %d assignment_sent applications to vendor_refused for market %s",
                swept["swept"],
                market_id,
            )
        except Exception as error:
            logger.error(
                "Phase advanced to market_days for market %s but the "
                "assignment_sent -> vendor_refused sweep failed\n%s",
                market_id,
                traceback_without_messages(error),
            )
    recorder.record(detail=lambda: {
        **History.changes({"phase": from_phase}, {"phase": to_phase}), **swept})
    return []


ALREADY_HAS_AN_OWNER = (
    "This market already has an Owner. To make someone else its Owner, transfer ownership to them.")


def _already_has_a_role(address: str) -> str:
    return (f"{address} already has a role on this market. Change it in their row under Users "
            "with access.")


def _people_context(market_id: str) -> MarketContext:
    context = load_market_context(market_id)
    if context is None:
        raise MarketNotFoundError("Market not found")
    if context.market is None:
        raise BadRequestError("Invalid market data")
    return context


def _refused_every_role(requesting_user: str, context: MarketContext) -> Optional[str]:
    refusals = [Actions.refusal(row, requesting_user, context.market, context.organization)
                for row in (Actions.MANAGE_EDITORS_AND_VIEWERS, Actions.MANAGE_ADMINS)]
    return refusals[0] if all(refusals) else None


def invite_to_market(
    market_id: str, address: str, role: MarketRole, requesting_user: str,
) -> Tuple[Dict[str, Any], bool]:
    context = _people_context(market_id)
    market = context.market

    asked = Actions.ask(Actions.roles_row(role), requesting_user, market, context.organization)
    if asked.refused:
        raise ForbiddenError(asked.refused)

    inviter = UsersApi.get_user(requesting_user)
    at = Invitations.now()
    Invitations.count(inviter.id, address, at)

    person = UsersApi.get_user(address)
    if person is not None and person.id in (context.document.get('roles') or {}):
        raise BadRequestError(_already_has_a_role(address))

    invitation = Invitations.invite(
        Invitations.MARKET, market.id, address, role.value, inviter.id, inviter.email, at)
    MarketDeletion.kept_only_while_live(markets_collection, market.id)
    asked.record(kind=History.INVITED, subject={"email": address}, detail={"role": role.value})
    emailed = Email.send_invitation_email(
        address, inviter.email, market.name, Invitations.MARKET, role.value,
        Invitations.ends_at(invitation))
    return Invitations.served(invitation), emailed


def market_invitations(market_id: str, requesting_user: str) -> List[Dict[str, Any]]:
    context = _people_context(market_id)
    refused = _refused_every_role(requesting_user, context)
    if refused:
        raise ForbiddenError(refused)
    return [Invitations.served(invitation)
            for invitation in Invitations.waiting_for(Invitations.MARKET, context.market.id)]


def withdraw_market_invitation(
    market_id: str, invitation_id: str, sent_at: Optional[str], requesting_user: str,
) -> None:
    context = _people_context(market_id)
    market = context.market
    refused = _refused_every_role(requesting_user, context)
    if refused:
        raise ForbiddenError(refused)

    invitation = Invitations.waiting(Invitations.MARKET, market.id, invitation_id)
    if invitation is None:
        raise NotFoundError(Invitations.ALREADY_ENDED)
    if not Invitations.stands_at(invitation, sent_at):
        raise ConflictError(Invitations.CHANGED_MEANWHILE)

    role = MarketRole(invitation["role"])
    asked = Actions.ask(Actions.roles_row(role), requesting_user, market, context.organization)
    if asked.refused:
        raise ForbiddenError(asked.refused)

    if not Invitations.withdraw(invitation):
        if Invitations.waiting(Invitations.MARKET, market.id, invitation_id) is None:
            raise NotFoundError(Invitations.ALREADY_ENDED)
        raise ConflictError(Invitations.CHANGED_MEANWHILE)
    asked.record(kind=History.INVITATION_WITHDRAWN, subject={"email": invitation["email"]},
                 detail={"role": role.value})


ALREADY_ON_THE_MARKET = (
    "You already have a role on this market, so this invitation has ended. Ask its owner or an "
    "Admin to change your role.")

AN_INVITEE_ANSWERS = (
    "the person invited declines their own invitation: they hold no role on the market, and "
    "their sign-in with the address it was sent to is the check")


def live_market_names(market_ids: Iterable[str]) -> Dict[str, str]:
    wanted = sorted(set(market_ids))
    if not wanted:
        return {}
    return {doc["id"]: doc.get("name") or "" for doc in markets_collection.find(
        live({"id": {"$in": wanted}}), {"_id": 0, "id": 1, "name": 1})}


def _ended(invitation: Dict[str, Any]) -> Invitations.InvitationEnded:
    Invitations.end(invitation)
    return Invitations.InvitationEnded()


def _ended_on_accept(invitation: Dict[str, Any]) -> Invitations.InvitationEnded:
    Invitations.end_on_accept(invitation)
    return Invitations.InvitationEnded()


def _judged_for_accepting(invitation: Dict[str, Any], invitee: Any) -> Tuple[Market, Any]:
    context = load_market_context(invitation["target_id"])
    if context is None or context.market is None:
        raise _ended(invitation)
    market = context.market

    inviter = UsersApi.get_user(invitation["invited_by_email"])
    if inviter is None or inviter.id != invitation["invited_by"]:
        raise _ended_on_accept(invitation)

    asked = Actions.ask(Actions.roles_row(MarketRole(invitation["role"])), inviter.email, market,
                        context.organization)
    if asked.refused:
        raise _ended_on_accept(invitation)

    if invitee.id in (context.document.get('roles') or {}):
        Invitations.end_on_accept(invitation)
        raise BadRequestError(ALREADY_ON_THE_MARKET)
    return market, asked


def give_role_by_invitation(invitation: Dict[str, Any], invitee: Any) -> Dict[str, Any]:
    market, asked = _judged_for_accepting(invitation, invitee)
    role = MarketRole(invitation["role"])
    if not Invitations.claim(invitation):
        raise Invitations.InvitationEnded()
    for _ in range(Invitations.ACCEPT_TRIES):
        try:
            _write_role(market, {"$set": {_role_key(invitee.id): role.value}}, invitee.id,
                        asked.actor, owner_count_read=False)
        except MarketChanged:
            market, asked = _judged_for_accepting(invitation, invitee)
            continue
        except MarketNotFoundError:
            raise Invitations.InvitationEnded() from None
        asked.record(
            kind=History.ROLE_GIVEN, subject={"user_id": invitee.id, "email": invitee.email},
            detail=lambda: {**History.changes({"role": None}, {"role": role.value}),
                            "by_invitation": True},
        )
        Invitations.take_back(invitation)
        return {"kind": Invitations.MARKET, "targetId": market.id, "targetName": market.name,
                "role": role.value}
    raise Invitations.InvitationEnded()


def decline_market_invitation(invitation: Dict[str, Any], invitee_address: str) -> None:
    if markets_collection.find_one(live({"id": invitation["target_id"]}), {"_id": 1}) is None:
        raise _ended(invitation)
    Invitations.end_declined(invitation)
    role = MarketRole(invitation["role"])
    History.unasked(
        invitation["target_id"], invitee_address, Actions.roles_row(role),
        because=AN_INVITEE_ANSWERS,
    ).record(kind=History.INVITATION_DECLINED, subject={"email": invitee_address},
             detail={"role": role.value})


NO_LONGER_ON_THE_MARKET = "They no longer have a role on this market."

THE_ONLY_OWNER_STAYS = "The market's only Owner can't be removed. Transfer ownership first."


def remove_market_role(market_id: str, user_id: str, requesting_user: str) -> None:
    context = load_market_context(market_id)
    if context is None:
        raise MarketNotFoundError("Market not found")
    if context.market is None:
        raise BadRequestError("Invalid market data")

    market = context.market
    organization = context.organization

    refusals = [Actions.refusal(row, requesting_user, market, organization)
                for row in (Actions.MANAGE_EDITORS_AND_VIEWERS, Actions.MANAGE_ADMINS)]
    if all(refusals):
        raise ForbiddenError(refusals[0])

    roles = context.document.get('roles') or {}
    if user_id not in roles:
        raise NotFoundError(NO_LONGER_ON_THE_MARKET)

    taking_an_owner = roles.get(user_id) == MarketRole.OWNER.value
    if taking_an_owner:
        owner_count = sum(1 for r in roles.values() if r == MarketRole.OWNER.value)
        if owner_count <= 1:
            raise BadRequestError(THE_ONLY_OWNER_STAYS)

    asked = Actions.ask(
        Actions.roles_row(market.roles[user_id]), requesting_user, market, organization)
    if asked.refused:
        raise ForbiddenError(asked.refused)

    try:
        _write_role(market, {"$unset": {_role_key(user_id): ""}}, user_id, requesting_user,
                    owner_count_read=taking_an_owner)
    except MarketChanged as changed:
        if user_id not in (changed.latest.get('roles') or {}):
            raise NotFoundError(NO_LONGER_ON_THE_MARKET) from changed
        raise
    _record_role([asked], History.ROLE_TAKEN, user_id, market.roles[user_id], None)


def update_market_role(market_id: str, user_id: str, new_role: MarketRole, requesting_user: str) -> bool:
    context = load_market_context(market_id)
    if context is None:
        raise MarketNotFoundError("Market not found")
    if context.market is None:
        raise BadRequestError("Invalid market data")

    market = context.market
    organization = context.organization

    roles = context.document.get('roles') or {}
    current_role_value = roles.get(user_id)
    if not current_role_value:
        raise BadRequestError("User does not have a role in this market")

    current_role = market.roles[user_id]

    if current_role == MarketRole.OWNER:
        raise ForbiddenError("Cannot change owner's role")

    askings = []
    for role in (current_role, new_role):
        asked = Actions.ask(Actions.roles_row(role), requesting_user, market, organization)
        if asked.refused:
            raise ForbiddenError(asked.refused)
        askings.append(asked)

    if new_role == MarketRole.OWNER:
        for uid, existing_role in roles.items():
            if uid != user_id and existing_role == MarketRole.OWNER.value:
                raise BadRequestError(ALREADY_HAS_AN_OWNER)

    if current_role_value == new_role.value:
        return False

    _write_role(market, {"$set": {_role_key(user_id): new_role.value}}, user_id, requesting_user,
                owner_count_read=new_role == MarketRole.OWNER)
    _record_role(askings, History.ROLE_CHANGED, user_id, current_role, new_role)
    return True


HAND_ON_ONLY_TO_SOMEONE_WITH_ACCESS = (
    "You can transfer ownership only to someone who has access to this market.")


def hand_on_market(market_id: str, user_id: str, requesting_user: str) -> None:
    context = load_market_context(market_id)
    if context is None:
        raise MarketNotFoundError("Market not found")
    if context.market is None:
        raise BadRequestError("Invalid market data")

    market = context.market
    organization = context.organization
    asked = Actions.ask(Actions.HAND_ON_MARKET, requesting_user, market, organization)
    if asked.refused:
        raise ForbiddenError(asked.refused)

    owner = UsersApi.get_user(requesting_user)
    if owner is None or market.roles.get(owner.id) != MarketRole.OWNER:
        raise ForbiddenError(Actions.refusal_sentence(Actions.HAND_ON_MARKET))
    with_access = PermissionsApi.people_with_market_role(market, organization)
    if user_id == owner.id or user_id not in with_access:
        raise BadRequestError(HAND_ON_ONLY_TO_SOMEONE_WITH_ACCESS)
    new_owner = UsersApi.get_users_by_ids([user_id]).get(user_id)
    if new_owner is None:
        raise BadRequestError(HAND_ON_ONLY_TO_SOMEONE_WITH_ACCESS)

    write_market(market, {"$set": {
        _role_key(owner.id): MarketRole.ADMIN.value, _role_key(user_id): MarketRole.OWNER.value,
    }}, holds=[_role_key(owner.id), _role_key(user_id)])
    asked.record(
        kind=History.HANDED_ON,
        subject={"user_id": user_id, "email": new_owner.email},
        detail=lambda: History.changes({"owner": owner.email}, {"owner": new_owner.email}),
    )


def _role_key(user_id: str) -> str:
    return f"{market_doc_key('roles')}.{user_id}"


def _write_role(
    market: Market, update: Dict[str, Any], user_id: str, requesting_user: str, *,
    owner_count_read: bool,
) -> None:
    holds = [_role_key(user_id)]
    requester = UsersApi.get_user(requesting_user)
    if requester is not None and requester.id != user_id:
        holds.append(_role_key(requester.id))
    if owner_count_read:
        holds.append(market_doc_key('roles'))
    write_market(market, update, holds=holds)


NO_SUCH_ROW = "This market's table has no such row."


def _row_to_change(
    market_id: str, action_id: Any, requesting_user: str,
) -> Tuple[MarketChange, Actions.Action]:
    change = _market_change(market_id, requesting_user, Actions.CHANGE_THE_TABLE)
    row = Actions.ACTIONS.get(action_id) if isinstance(action_id, str) else None
    if row is None:
        raise BadRequestError(NO_SUCH_ROW)
    if row.fixed:
        raise BadRequestError(Actions.fixed_row_refusal(row))
    return change, row


def _record_permission(
    asked: Actions.Asked, kind: str, row: Actions.Action,
    before: Optional[MarketPermission], after: Optional[MarketPermission],
) -> None:
    asked.record(
        kind=kind,
        subject={"action": row.id},
        detail={"before": Actions.row_state(row, before), "after": Actions.row_state(row, after)},
    )


def set_permission(
    market_id: str, action_id: Any, role: Any, requesting_user: str,
) -> List[Dict[str, Any]]:
    change, row = _row_to_change(market_id, action_id, requesting_user)
    market = change.market
    if not isinstance(role, str) or role not in {r.value for r in MarketRole}:
        raise BadRequestError(Actions.NOT_A_ROLE)

    before = Actions.held_row(row, market.permissions)
    if Actions.minimum_role(row, market).value == role:
        return Actions.table(market)
    after = MarketPermission(role=role, source=Actions.ON_THIS_MARKET)
    key = market_doc_key('permissions')
    write = ({f"{key}.{row.id}": after.model_dump()} if _stored_rows_are_a_map(market)
             else {key: {row.id: after.model_dump()}})
    write_market(market, {"$set": write}, holds=_rows_held(market, [row]))
    _record_permission(change.asked, History.PERMISSION_SET, row, before, after)
    market.permissions[row.id] = after
    return Actions.table(market)


def reset_permission(market_id: str, action_id: Any, requesting_user: str) -> List[Dict[str, Any]]:
    change, row = _row_to_change(market_id, action_id, requesting_user)
    market = change.market
    before = Actions.held_row(row, market.permissions)
    if before is None:
        return Actions.table(market)
    write_market(market, {"$unset": {f"{market_doc_key('permissions')}.{row.id}": ""}},
                 holds=_rows_held(market, [row]))
    _record_permission(change.asked, History.PERMISSION_RESET, row, before, None)
    market.permissions.pop(row.id, None)
    return Actions.table(market)


def reset_permissions(market_id: str, requesting_user: str) -> List[Dict[str, Any]]:
    change = _market_change(market_id, requesting_user, Actions.CHANGE_THE_TABLE)
    market = change.market
    held_rows = [
        (row, held) for row in Actions.ACTIONS.values()
        if (held := Actions.held_row(row, market.permissions)) is not None
    ]
    if not held_rows:
        return Actions.table(market)
    key = market_doc_key('permissions')
    write_market(market, {"$unset": {f"{key}.{row.id}": "" for row, _ in held_rows}},
                 holds=_rows_held(market, [row for row, _ in held_rows]))
    change.asked.record(
        kind=History.PERMISSION_TABLE_RESET,
        detail=lambda: {
            "before": {row.id: Actions.row_state(row, held) for row, held in held_rows},
            "after": {row.id: Actions.row_state(row, None) for row, _ in held_rows},
        },
    )
    for row, _ in held_rows:
        market.permissions.pop(row.id, None)
    return Actions.table(market)


NO_ORGANIZATION_TO_COPY = "This market belongs to no organization, so it has no default to copy."


def copy_organization_default(market_id: str, requesting_user: str) -> List[Dict[str, Any]]:
    change = _market_change(market_id, requesting_user, Actions.CHANGE_THE_TABLE)
    market = change.market
    organization = (
        OrgsApi.get_organization(market.organization_id) if market.organization_id else None)
    if organization is None:
        raise BadRequestError(NO_ORGANIZATION_TO_COPY)
    copied = Actions.organization_rows(organization.get(OrgsApi.DEFAULT_PERMISSIONS))

    changed = []
    for row in Actions.ACTIONS.values():
        before = Actions.held_row(row, market.permissions)
        after = copied.get(row.id)
        if Actions.row_state(row, before) != Actions.row_state(row, after):
            changed.append((row, before, after))
    if not changed:
        return Actions.table(market)

    key = market_doc_key('permissions')
    if _stored_rows_are_a_map(market):
        update: Dict[str, Any] = {}
        sets = {f"{key}.{row.id}": after.model_dump() for row, _, after in changed if after}
        unsets = {f"{key}.{row.id}": "" for row, _, after in changed if after is None}
        if sets:
            update["$set"] = sets
        if unsets:
            update["$unset"] = unsets
    else:
        update = {"$set": {key: {row_id: held.model_dump() for row_id, held in copied.items()}}}
    write_market(market, update, holds=_rows_held(market, [row for row, _, _ in changed]))
    change.asked.record(
        kind=History.PERMISSION_TABLE_COPIED,
        detail=lambda: {
            "before": {row.id: Actions.row_state(row, before) for row, before, _ in changed},
            "after": {row.id: Actions.row_state(row, after) for row, _, after in changed},
        },
    )
    for row, _, after in changed:
        if after is None:
            market.permissions.pop(row.id, None)
        else:
            market.permissions[row.id] = after
    return Actions.table(market)


def _stored_rows_are_a_map(market: Market) -> bool:
    return isinstance(document_as_read(market).get(market_doc_key('permissions'), {}), dict)


def _rows_held(market: Market, rows: List[Actions.Action]) -> Tuple[str, ...]:
    key = market_doc_key('permissions')
    if not _stored_rows_are_a_map(market):
        return (key,)
    return tuple(f"{key}.{row.id}" for row in rows)


def get_permission_history(market_id: str, requesting_user: str) -> List[Dict[str, Any]]:
    _load_market_for(market_id, requesting_user, Actions.READ_HISTORY)
    return [convert_keys_to_camel_case(entry) for entry in History.permission_entries(market_id)]


def _record_role(
    askings: Iterable[Actions.Asked], kind: str, user_id: str,
    before: Optional[MarketRole], after: Optional[MarketRole],
) -> None:
    rows = [Actions.roles_row(role) for role in (before, after) if role is not None]
    row = Actions.MANAGE_ADMINS if Actions.MANAGE_ADMINS in rows else Actions.MANAGE_EDITORS_AND_VIEWERS
    asked = {asked.row: asked for asked in askings}[row]

    def person() -> Dict[str, Any]:
        user = UsersApi.get_user_by_id(user_id)
        return {"user_id": user_id, "email": user.email if user else None}

    asked.record(
        kind=kind, subject=person,
        detail=lambda: History.changes(
            {"role": before.value if before else None}, {"role": after.value if after else None}),
    )


def delete_market(market_id: str, requesting_user: str) -> DeleteResult:
    document = markets_collection.find_one({"id": market_id})
    if document is None:
        raise MarketNotFoundError("Market not found")
    market = _readable_market(document)
    if market is None:
        raise BadRequestError("Invalid market data")
    organization = _load_organization(market.organization_id)
    if market.organization_id and _organization_is_deleting(market.organization_id):
        raise MarketNotFoundError("Market not found")

    refused = Actions.refusal(Actions.DELETE_MARKET, requesting_user, market, organization)
    if refused:
        raise ForbiddenError(refused)

    tombstone = tombstone_of(document) or MarketDeletion.mark_deleting(
        markets_collection, document, new_tombstone(requesting_user))
    if tombstone is None:
        raise MarketNotFoundError("Market not found")

    if market.organization_id:
        try:
            OrgsApi.organizations_collection.update_one(
                {"id": market.organization_id},
                {"$pull": {"markets": market_id}}
            )
        except Exception as e:
            logger.warning("Failed to remove market from organization: %s", type(e).__name__)

    MarketDeletion.delete_records(market_id)
    if market.organization_id:
        History.record_for_organization(
            market.organization_id, tombstone.get("by") or requesting_user, History.DELETE_MARKET,
            subject={"market_id": market_id},
            detail=lambda: History.changes({"name": market.name}, {"name": None}),
            entry_id=tombstone["trail_id"],
        )
        if MarketDeletion.organization_taken(market.organization_id):
            History.delete_for_organization(market.organization_id)
    return markets_collection.delete_one({"id": market_id})


def _organization_is_deleting(organization_id: str) -> bool:
    return tombstone_of(OrgsApi.organizations_collection.find_one({"id": organization_id})) is not None


RENAME_REFUSED_AFTER_DRAFT = (
    "This market's public web address comes from its name, and it has already been shared - "
    "on its vendor page - so its name can no longer change."
)


def rename_market(market_id: str, name: str, requesting_user: str) -> None:
    refusal = market_name_refusal(name)
    if refusal:
        raise BadRequestError(refusal)
    name = name.strip()

    change = _market_change(market_id, requesting_user, Actions.CHANGE_SETUP)
    market = change.market
    if market.phase is not MarketPhase.DRAFT:
        raise BadRequestError(RENAME_REFUSED_AFTER_DRAFT)
    if name == market.name:
        return

    refusal = public_address_refusal(name, market_id)
    if refusal:
        raise BadRequestError(refusal)

    try:
        write_market(market, {"$set": {
            market_doc_key("name"): name, market_doc_key("slug"): market_name_slug(name)}})
    except DuplicateKeyError as e:
        raise BadRequestError(_address_taken(name)) from e
    change.asked.record(kind=History.RENAMED,
                        detail=lambda: History.changes({"name": market.name}, {"name": name}))


PLAN_REVISION_KEY = market_doc_key("plan_revision")
PLAN_REVISION_NOT_A_COUNT = "planRevision must be a whole number."
PLAN_WRITE_FIELDS = ("setupObject", "intakeMode", PLAN_REVISION_KEY)


def save_plan(market_id: str, body: Dict[str, Any], requesting_user: str) -> int:
    extra = sorted(set(body) - set(PLAN_WRITE_FIELDS))
    if extra:
        raise BadRequestError(f"The plan write carries only the plan; it does not accept {', '.join(extra)}.")
    if "setupObject" not in body:
        raise BadRequestError("setupObject is required.")

    change = _market_change(market_id, requesting_user, Actions.CHANGE_SETUP)
    market = change.market
    plan_revision = _revision_in(body, PLAN_REVISION_KEY, PLAN_REVISION_NOT_A_COUNT)
    prepared = prepared_plan(market, body)
    plan, update = prepared.plan, prepared.update
    rules_asked = Actions.ask_assign_if_the_rules_change(
        market, plan, requesting_user, change.organization)
    if plan_revision is _NO_REVISION:
        raise MarketChanged(dict(document_as_read(market)))
    written = write_market(market, {"$set": update},
                           holds=(market_doc_key("results_published"),),
                           revisions={PLAN_REVISION_KEY: plan_revision})
    _record_plan(market, plan, update, change.asked, rules_asked)
    release_removed_floorplans(market, prepared.removed_floorplans, change.asked)
    return written.revisions[PLAN_REVISION_KEY]


_SETUP_FIELDS = ("market_dates", "tiers", "locations", "sections")


def _record_plan(
    market: Market, plan: SetupObject, update: Dict[str, Any], setup_asked: Actions.Asked,
    rules_asked: Optional[Actions.Asked],
) -> None:
    def setup() -> Optional[Dict[str, Any]]:
        stored = market.setup_object.model_dump() if market.setup_object else {}
        proposed = plan.model_dump()
        intake = update.get(market_doc_key("intake_mode"), market.intake_mode.value)
        return History.changes(
            {**{field: stored.get(field) for field in _SETUP_FIELDS},
             "intake_mode": market.intake_mode.value},
            {**{field: proposed.get(field) for field in _SETUP_FIELDS}, "intake_mode": intake},
        )

    setup_asked.record(kind=History.PLAN, detail=setup)
    setup_asked.record(kind=History.PRICING,
                       subject=lambda: Pricing.pricing_subject(plan),
                       detail=lambda: History.changes(
                           Pricing.pricing_fields(market.setup_object), Pricing.pricing_fields(plan)))
    if rules_asked is not None:
        rules_asked.record(kind=History.RULES,
                           detail=lambda: History.changes(
                               assignment_rules(market.setup_object), assignment_rules(plan)))


UNTIED_FLOORPLAN_IMAGE = "The floorplan's image was not uploaded for this market."


def _floorplans_refusal(market: Market, proposed: List[FloorplanObject]) -> Optional[str]:
    stored = (market.setup_object.floorplans if market.setup_object else None) or []
    refused = FloorplanLimits.floorplans_refusal(proposed, stored)
    if refused:
        return refused
    for floorplan in FloorplanLimits.changed_floorplans(proposed, stored):
        image = floorplan.image_gridfs_id
        if image is not None and GridfsService.get_image_market_id(image) != market.id:
            return UNTIED_FLOORPLAN_IMAGE
    return None


PAGE_FROM_BEFORE_IDS = (
    "This page was opened before an update, so this change was not saved. "
    "Reload the page, then make the change again."
)


def _an_id_missing(row: Any) -> bool:
    return isinstance(row, dict) and not (isinstance(row.get("id"), str) and row["id"].strip())


def _from_a_page_before_ids(body_plan: Any, plan: SetupObject, stored: Optional[SetupObject]) -> bool:
    if not isinstance(body_plan, dict) or stored is None or not Layout.laid_out(stored):
        return False
    for key, rows, stored_rows in (("locations", plan.locations, stored.locations),
                                   ("sections", plan.sections, stored.sections)):
        sent = body_plan.get(key) if isinstance(body_plan.get(key), list) else []
        known = {row.id for row in stored_rows}
        if any(_an_id_missing(row) and index < len(rows) and rows[index].id not in known
               for index, row in enumerate(sent)):
            return True
    return False


def _plan_refusal(plan: SetupObject) -> Optional[str]:
    share = plan.assignment_options.max_half_table_proportion_per_section
    if share is not None and not 0 <= share <= 100:
        return (
            "max_half_table_proportion_per_section must be between 0 and 100, or null for the "
            "default."
        )
    return Pricing.pricing_refusal(plan)


class PreparedPlan(NamedTuple):
    plan: SetupObject
    update: Dict[str, Any]
    removed_floorplans: List[FloorplanObject] = []


def _with_the_layouts(
    market: Market, plan: SetupObject,
    floorplans: Optional[List[FloorplanObject]], table_types: Optional[List[TableTypeObject]],
) -> Tuple[SetupObject, List[FloorplanObject]]:
    stored = market.setup_object
    if floorplans is None:
        floorplans = stored.floorplans if stored else None
    if table_types is None:
        table_types = stored.table_types if stored else []
    locations = {location.id for location in plan.locations}

    def stays(floorplan: FloorplanObject) -> bool:
        return floorplan.location_id is None or floorplan.location_id in locations

    kept = [floorplan for floorplan in floorplans or [] if stays(floorplan)]
    removed = [floorplan for floorplan in floorplans or [] if not stays(floorplan)]
    plan = plan.model_copy(update={
        "floorplans": kept if floorplans is not None else None,
        "table_types": list(table_types),
    })
    return Layout.derive_counts(plan), removed


def release_removed_floorplans(
    market: Market, removed: List[FloorplanObject], recorder: History.Recorder,
) -> None:
    stored_locations = {
        location.id: location.name
        for location in (market.setup_object.locations if market.setup_object else [])
    }
    for floorplan in removed:
        if floorplan.image_gridfs_id:
            GridfsService.delete_image(floorplan.image_gridfs_id)
        recorder.record(
            kind=History.FLOORPLAN_REMOVED,
            subject={"floorplan_id": floorplan.id,
                     "location": stored_locations.get(floorplan.location_id)},
            detail=History.changes({"tables": len(floorplan.tables)}, {"tables": None}),
        )


def _setup_as_held(
    stored: Optional[SetupObject], plan: SetupObject,
    floorplans: Optional[List[FloorplanObject]],
) -> Dict[str, Any]:
    held = setup_part(stored)
    if floorplans is not None and stored is not None and not stored.table_types:
        held["table_types"] = Layout.settled_part(plan)["table_types"]
    return held


def stored_plan(plan: SetupObject) -> Dict[str, Any]:
    document = convert_keys_to_camel_case(plan.model_dump())
    for row, floorplan in zip(document["floorplans"] or [], plan.floorplans or []):
        if floorplan.save_id is not None:
            row[SAVE_ID_KEY] = floorplan.save_id
    return document


def prepared_plan(
    market: Market, body: Dict[str, Any], *,
    floorplans: Optional[List[FloorplanObject]] = None,
    table_types: Optional[List[TableTypeObject]] = None,
) -> PreparedPlan:
    try:
        plan = SetupObject.model_validate(convert_keys_to_snake_case(body["setupObject"]))
    except ValidationError as e:
        logger.warning("Refused a plan for market %s: %s", market.id, parse_failure_detail(e))
        raise BadRequestError(field_named_copy("Invalid plan", e)) from e
    if _from_a_page_before_ids(body["setupObject"], plan, market.setup_object):
        raise ConflictError(PAGE_FROM_BEFORE_IDS)
    if table_types is not None:
        types_refused = FloorplanLimits.table_types_refusal(table_types)
        if types_refused:
            raise BadRequestError(types_refused)
    floorplan_refused = _floorplans_refusal(market, floorplans or [])
    if floorplan_refused:
        raise BadRequestError(floorplan_refused)
    plan, removed_floorplans = _with_the_layouts(market, plan, floorplans, table_types)
    refused = _plan_refusal(plan)
    if refused:
        raise BadRequestError(refused)
    update: Dict[str, Any] = {market_doc_key("setup_object"): stored_plan(plan)}

    if body.get("intakeMode") is not None:
        try:
            intake = IntakeMode(body["intakeMode"])
        except ValueError as e:
            raise BadRequestError(f"Unknown intake mode: {body['intakeMode']!r}.") from e
        if intake is not market.intake_mode:
            if market.phase is not MarketPhase.DRAFT:
                raise BadRequestError(
                    "How vendors reach a market can only be changed while it is a draft."
                )
            update[market_doc_key("intake_mode")] = intake.value

    setup_settled = setup_lock_reason(market)
    if setup_settled and setup_part(plan) != _setup_as_held(market.setup_object, plan, floorplans):
        raise BadRequestError(setup_settled)
    if floorplans is None:
        held_number = Layout.count_refusal(plan)
        if held_number:
            raise BadRequestError(held_number)

    settled = assignment_rules_lock_reason(market)
    if settled and assignment_rules(plan) != assignment_rules(market.setup_object):
        raise BadRequestError(settled)
    return PreparedPlan(plan, update, removed_floorplans)


NOTHING_LEADS_BESIDE_A_MARK = (
    "Choose Nothing leads the card only while no answer is marked to lead it: take the marks off "
    "first, or keep them."
)


def save_review_highlights(
    market_id: str, keys: List[str], requesting_user: str, nothing_leads_the_card: bool = False,
) -> Dict[str, Any]:
    change = _market_change(market_id, requesting_user, Actions.CHANGE_FORM)
    market = change.market

    seen: List[str] = []
    for key in keys:
        cleaned = key.strip()
        if cleaned and cleaned not in seen:
            seen.append(cleaned)
    if nothing_leads_the_card and seen:
        raise BadRequestError(NOTHING_LEADS_BESIDE_A_MARK)

    write_market(market, {"$set": {
        market_doc_key("review_highlights"): seen,
        market_doc_key("nothing_leads_the_card"): nothing_leads_the_card,
    }})
    change.asked.record(kind=History.REVIEW_HIGHLIGHTS,
                        detail=lambda: History.changes(
                            {"review_highlights": market.review_highlights or [],
                             "nothing_leads_the_card": market.nothing_leads_the_card},
                            {"review_highlights": seen,
                             "nothing_leads_the_card": nothing_leads_the_card}))
    return {"reviewHighlights": seen, "nothingLeadsTheCard": nothing_leads_the_card}


def follow_up_owner(
    market: Market, organization: Optional[Organization], requester: MarketPerson,
    email: Optional[str],
) -> MarketPerson:
    offered = PermissionsApi.follow_up_owners_for(market, organization, requester.user_id)
    user = UsersApi.get_user(email) if email else None
    if user is not None and user.id in offered:
        return MarketPerson(user_id=user.id, email=user.email)
    if market.organization_id and not PermissionsApi.in_market_organization(
            market, organization, requester.user_id):
        raise BadRequestError("You can hand a follow-up only to someone named in this market's roles.")
    raise BadRequestError("A follow-up's owner must have a role on this market.")


def reviewer_candidate_ids(
    market: Market, organization: Optional[Organization], chooser: Any,
) -> List[str]:
    return [
        user_id for user_id in PermissionsApi.follow_up_owners_for(
            market, organization, chooser.id if chooser else None)
        if Actions.may_be_chosen(user_id, market, organization)
    ]


REVIEWERS_SETTLED = "The review is closed, so its reviewers no longer change."


def choose_reviewers(market_id: str, addresses: Any, requesting_user: str) -> Dict[str, Any]:
    if not isinstance(addresses, list) or not all(isinstance(a, str) for a in addresses):
        raise BadRequestError("reviewers is a list of addresses")
    market, organization, asked = _market_change(
        market_id, requesting_user, Actions.CHOOSE_REVIEWERS)
    closed = review_closed_reason(market)
    if closed:
        raise BadRequestError(f"{REVIEWERS_SETTLED} {closed}")
    chooser = UsersApi.get_user(requesting_user)
    offered = set(reviewer_candidate_ids(market, organization, chooser))
    current = {
        normalized_email(person.email): person for person in ReviewTeam.team_of(market).reviewers}
    chosen = []
    for address in addresses:
        person = current.get(normalized_email(address))
        if person is None:
            user = UsersApi.get_user(normalized_email(address))
            if user is None or user.id not in offered:
                raise BadRequestError(
                    f"{address.strip()} is not someone you can choose as a reviewer on this "
                    "market.")
            person = MarketPerson(user_id=user.id, email=user.email)
        chosen.append(person)
    team, dealt = ReviewTeam.choose(market, organization, chosen, asked)
    return {"reviewTeam": ReviewTeam.served(team, market, organization), "dealt": dealt}


NO_REJECTIONS_BESIDE_A_RULE = (
    "Choose No automatic rejections only while the market has no rule: remove its rules first, or "
    "keep them."
)


def save_rejection_rules(
    market_id: str, rules: Any, requesting_user: str, no_automatic_rejections: bool = False,
) -> Dict[str, Any]:
    change = _market_change(market_id, requesting_user, Actions.CHANGE_FORM)
    market = change.market
    settled = rejection_rules_lock_reason(market)
    if settled:
        raise BadRequestError(settled)
    prepared = RejectionRules.Rulebook(market).prepared(rules)
    if no_automatic_rejections and prepared:
        raise BadRequestError(NO_REJECTIONS_BESIDE_A_RULE)
    write_market(market, {"$set": {
        market_doc_key("rejection_rules"): prepared,
        market_doc_key("no_automatic_rejections"): no_automatic_rejections,
    }})
    judged = market.model_copy(update={"rejection_rules": [RejectionRule(**r) for r in prepared]})
    verdicts = RejectionRules.judge(
        RejectionRules.Rulebook(judged), market_id, overturns=may_overturn(requesting_user, market),
        arrival=ReviewState.Arrival.of(change.asked))
    change.asked.record(kind=History.REJECTION_RULES,
                        detail=lambda: _with_counts(History.changes(
                       {"rejection_rules": [rule.model_dump() for rule in market.rejection_rules or []],
                        "no_automatic_rejections": market.no_automatic_rejections},
                       {"rejection_rules": [rule.model_dump() for rule in judged.rejection_rules or []],
                        "no_automatic_rejections": no_automatic_rejections},
                   ), verdicts))
    if verdicts.returned:
        ReviewTeam.deal_arrivals(judged)
    return {"rejectionRules": prepared, "noAutomaticRejections": no_automatic_rejections}


FORM_REVISION_KEY = market_doc_key("form_revision")
FORM_REVISION_NOT_A_COUNT = "formRevision must be a whole number."


def save_application_form(market_id: str, application_form_data: dict, requesting_user: str) -> dict:
    change = _market_change(market_id, requesting_user, Actions.CHANGE_FORM)
    market = change.market
    form_data = {key: value for key, value in application_form_data.items() if key != "form_revision"}
    written = write_application_form(
        market, form_data,
        _revision_in(application_form_data, "form_revision", FORM_REVISION_NOT_A_COUNT),
        overturns=may_overturn(requesting_user, market), asked=change.asked)
    change.asked.record(
        kind=History.FORM,
        detail=lambda: _with_counts(form_changes(market, written.form), written.verdicts))
    if written.verdicts.returned:
        ReviewTeam.deal_arrivals(market)
    return {"application_form": written.form, "formRevision": written.revision}


_NO_REVISION = object()


def _revision_in(body: Mapping[str, Any], key: str, not_a_count: str) -> Any:
    if key not in body:
        return _NO_REVISION
    revision = body[key]
    if isinstance(revision, bool) or not isinstance(revision, int) or revision < 0:
        raise BadRequestError(not_a_count)
    return revision


def _with_counts(
    detail: Optional[Dict[str, Any]], verdicts: RejectionRules.Judged,
) -> Optional[Dict[str, Any]]:
    return {**detail, **verdicts.counts()} if detail else None


class FormWritten(NamedTuple):
    form: Dict[str, Any]
    verdicts: RejectionRules.Judged
    revision: int


def write_application_form(
    market: Market, application_form_data: dict, form_revision: Any, overturns: bool = True,
    *, asked: Actions.Asked,
) -> FormWritten:
    form_dict = prepared_application_form(market, application_form_data)
    if form_revision is _NO_REVISION:
        raise MarketChanged(dict(document_as_read(market)))
    form_key = market_doc_key("application_form")
    if market.application_form is not None:
        fields_key, unasked_key = snake_to_camel("fields"), snake_to_camel("unasked_essentials")
        update = {"$set": {f"{form_key}.{fields_key}": form_dict[fields_key],
                           f"{form_key}.{unasked_key}": form_dict[unasked_key]}}
        holds: Tuple[str, ...] = (f"{form_key}.{snake_to_camel('essential_options')}",)
    else:
        update = {"$set": {form_key: {**form_dict, snake_to_camel("published_at"): None,
                                      snake_to_camel("essential_options"): None}}}
        holds = (form_key,)
    written = write_market(market, update, holds=holds, revisions={FORM_REVISION_KEY: form_revision})
    revision = written.revisions[FORM_REVISION_KEY]
    rewritten = load_market_context(market.id)
    if rewritten is not None and rewritten.market is not None:
        return FormWritten(form_dict, RejectionRules.judge(
            RejectionRules.Rulebook(rewritten.market), market.id, overturns=overturns,
            arrival=ReviewState.Arrival.of(asked)), revision)
    return FormWritten(form_dict, RejectionRules.Judged(), revision)


def form_changes(market: Market, saved: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    def shape(form: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        fields = (form or {}).get("fields") or []
        return {
            "questions": {field.get("key"): field for field in fields},
            "order": [field.get("key") for field in fields],
            "unasked_essentials": (form or {}).get("unasked_essentials") or [],
        }

    before = shape(_application_form_dump(market))
    after = shape(convert_keys_to_snake_case(saved))
    questions = History.changes(before.pop("questions"), after.pop("questions"))
    rest = History.changes(before, after)
    if not questions and not rest:
        return None
    return {
        "before": {**({"questions": questions["before"]} if questions else {}),
                   **(rest["before"] if rest else {})},
        "after": {**({"questions": questions["after"]} if questions else {}),
                  **(rest["after"] if rest else {})},
    }


def prepared_application_form(market: Market, application_form_data: dict) -> dict:
    _assert_application_form_editable(market)

    application_form = parsed_application_form(market.id, application_form_data)

    stored_form = market.application_form
    application_form = _normalized_application_form(
        application_form,
        published_at=stored_form.published_at if stored_form else None,
        essential_options=stored_form.essential_options if stored_form else None,
    )
    return convert_keys_to_camel_case(application_form.model_dump())


def parsed_application_form(market_id: str, application_form_data: Any) -> ApplicationForm:
    try:
        return ApplicationForm.model_validate(application_form_data)
    except ValidationError as e:
        logger.warning(
            "Refused an application form for market %s: %s", market_id, parse_failure_detail(e),
        )
        raise BadRequestError(field_named_copy("Invalid application form data", e)) from e


def get_application_form(market_id: str, requesting_user: str) -> dict:
    market = _load_market_for(market_id, requesting_user, Actions.READ)

    lock_reason = application_form_lock_reason(market)
    form_dict = _application_form_dump(market)

    return {
        "application_form": convert_keys_to_camel_case(form_dict) if form_dict else None,
        "essential_options": EssentialFields.essential_options_payload(
            EssentialFields.effective_essential_options_for_market(market)
        ),
        "editable": lock_reason is None,
        "lock_reason": lock_reason,
        "formRevision": market.form_revision,
    }


def get_vendor_notes(market_id: str, requesting_user: str) -> Dict[str, Dict[str, Any]]:
    _load_market_for(market_id, requesting_user, Actions.READ)
    notes = VendorNotes.notes_for_market(market_id)
    for application in ApplicationsApi.list_applications_for_market(market_id):
        request = str(
            ApplicationsApi.effective_answers(application).get(EssentialFields.REQUEST_KEY) or "")
        email = str(application.get("applicant_email") or "").strip().lower()
        if request.strip() and email:
            notes.setdefault(email, VendorNotes.no_notes())["request"] = request.strip()
    for entry in notes.values():
        entry.setdefault("request", "")
    return notes


def save_vendor_note(
    market_id: str, vendor_email: str, text: str, requesting_user: str,
    edited_from: Optional[str] = None,
) -> None:
    asked = _market_change(market_id, requesting_user, Actions.WRITE_VENDOR_NOTES).asked
    before, after = VendorNotes.write_note(
        market_id, vendor_email, text, requesting_user, edited_from)
    _record_note(asked, vendor_email, History.NOTE, "note", before, after)


def mark_vendor_request_handled(
    market_id: str, vendor_email: str, handled: bool, requesting_user: str,
) -> None:
    asked = _market_change(market_id, requesting_user, Actions.WRITE_VENDOR_NOTES).asked
    was = VendorNotes.mark_request_handled(market_id, vendor_email, handled, requesting_user)
    _record_note(asked, vendor_email, History.REQUEST_HANDLED, "handled", was, handled)


def _record_note(
    asked: Actions.Asked, vendor_email: str, kind: str, field: str, before: Any, after: Any,
) -> None:
    asked.record(kind=kind, vendors=[vendor_email],
                 detail=lambda: History.changes({field: before}, {field: after}))
