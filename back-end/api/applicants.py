import hashlib
import json
import logging
from datetime import datetime
from typing import Any, Callable, Dict, Iterable, List, NamedTuple, Optional, Sequence, Tuple

from flask import Response
from client_errors import parse_failure_detail
from application_write import (
    ANSWER_TRIES, ANSWERS_MOVED, record_application_answers, validate_application_answers,
)
import api.organizations as OrgsApi
import organization_look as OrganizationLook
import table_share as TableShare
from market_write import write_market
from market_documents import (
    applicant_intake_market_by_slug,
    market_dates_of,
    market_doc_field,
    market_doc_key,
    market_from_document,
    market_serves_applicants,
    public_map_is_open,
    results_are_out,
    vendor_page_market_by_slug,
)
from datatypes import (
    Application,
    ApplicationOrigin,
    ApplicationStatus,
    IntakeMode,
    Market,
    MarketPerson,
    Organization,
    VendorAssignmentResult,
    VerdictGiver,
    MarketPhase,
    applications_stopped_from_market_document,
    intake_mode_from_market_document,
    phase_from_market_document,
    phase_label,
    vendor_self_check_in_from_market_document,
)
from tombstone import live
from utils.application_token import (
    verify_application_token,
)

import api.applications as ApplicationsApi
import api.attendance as AttendanceApi
import api.market_actions as Actions
import application_status as ReviewState
import history as History
import market_deletion as MarketDeletion
import review_team as ReviewTeam
import result_outcome as ResultOutcome
from assignment.utils import convert_keys_to_snake_case
import assignment.lifecycle as Lifecycle
import rejection_rules as RejectionRules
import remembered_sign_ins as RememberedSignIns
import essential_fields as EssentialFields

logger = logging.getLogger(__name__)


def applicant_visible_status(
    status: ApplicationStatus, results_out: bool,
) -> ApplicationStatus:
    return ApplicationStatus.OPEN


def _application_response(
    app: Application, results_out: bool,
    placements: Iterable[VendorAssignmentResult] = (),
    checked_in: Optional[Dict[str, Optional[str]]] = None,
    checked_out: Optional[Dict[str, str]] = None,
    with_answers: bool = True,
) -> Dict[str, Any]:
    placed = list(placements)
    outcome = (
        ResultOutcome.outcome_of(app.applicant_email, ResultOutcome.seated_from(placed))
        if results_out else None
    )
    seats = ResultOutcome.seats_of(app.applicant_email, placed) if results_out else []
    came, left = checked_in or {}, checked_out or {}
    response = {
        "outcome": outcome,
        "seats": [
            {**seat, "checkedInAt": came.get(seat["date"]),
             "checkedOutAt": left.get(seat["date"])}
            for seat in seats
        ],
        "vendorName": EssentialFields.display_name(ApplicationsApi.effective_answers(app)),
        "id": app.id,
        "marketId": app.market_id,
        "applicantEmail": app.applicant_email,
        "formData": app.form_data,
        "status": applicant_visible_status(app.status, results_out).value,
        "applicationType": app.application_type.value,
        "mainApplicationId": app.main_application_id,
        "submittedAt": app.submitted_at,
        "updatedAt": app.updated_at,
    }
    if not with_answers:
        del response["formData"]
    return response


def _application_response_organizer(
    app: Application, view: ReviewTeam.ReviewView, now: Optional[datetime] = None,
) -> Dict[str, Any]:
    doc = app.model_dump()
    return {
        "id": app.id,
        "marketId": app.market_id,
        "applicantEmail": app.applicant_email,
        "formData": ApplicationsApi.effective_answers(app),
        "answerUpdates": _answer_updates_payload(app),
        "status": app.status.value,
        "applicationType": app.application_type.value,
        "mainApplicationId": app.main_application_id,
        "submittedAt": app.submitted_at,
        "updatedAt": app.updated_at,
        "verdictBy": giver_payload(app.verdict_by),
        "verdictAt": app.verdict_at,
        "verdictReason": app.verdict_reason,
        "followUpOwner": app.follow_up_owner.as_wire() if app.follow_up_owner else None,
        "heldBy": _holder(app, now),
        "reviewer": app.reviewer.as_wire() if app.reviewer else None,
        "addedBy": app.added_by.as_wire() if app.added_by else None,
        "addedAt": app.added_at,
        "origin": ReviewState.origin_of(doc, view.intake).value,
        "review": ReviewTeam.review_of(doc, view),
    }


def _answer_updates_payload(app: Application) -> Dict[str, Any]:
    theirs = app.form_data or {}
    return {
        key: {
            "value": update.value,
            "by": update.by.as_wire(),
            "at": update.at,
            "over": update.over,
            "theyWrote": theirs.get(key),
            "changedSince": theirs.get(key) != update.over,
        }
        for key, update in app.answer_updates.items()
    }


def organizer_view(doc: Dict[str, Any], view: ReviewTeam.ReviewView) -> Dict[str, Any]:
    return _application_response_organizer(Application(**doc), view)


def _holder(app: Application, now: Optional[datetime]) -> Optional[Dict[str, Any]]:
    held = ApplicationsApi.holds(
        app.held_by.model_dump() if app.held_by else None, app.held_until, now)
    return MarketPerson(**held).as_wire() if held else None


def giver_payload(by: Optional[VerdictGiver]) -> Optional[Dict[str, Any]]:
    if by is None:
        return None
    return {"kind": by.kind, "userId": by.user_id, "email": by.email, "rule": by.rule}


def authenticate_request(authorization_header: Optional[str]) -> Optional[Dict[str, Any]]:
    if not authorization_header:
        return None
    parts = authorization_header.strip().split()
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    return verify_application_token(parts[1])


def takes_applications(market_doc: Dict[str, Any]) -> bool:
    return (
        phase_from_market_document(market_doc) is MarketPhase.APPLICATIONS
        and not applications_stopped_from_market_document(market_doc)
    )


def applicant_phase_label(market_doc: Dict[str, Any]) -> str:
    phase = phase_from_market_document(market_doc)
    if phase is MarketPhase.APPLICATIONS and not takes_applications(market_doc):
        return "Applications Closed"
    return phase_label(phase)


MARKET_NOT_FOUND = "Market not found. Check the URL and try again."


def get_vendor_page(market_slug: str) -> Tuple[Dict[str, Any], int]:
    from db_config import get_database
    db = get_database()
    market_doc = vendor_page_market_by_slug(db["markets"], market_slug)
    if not market_doc:
        return {"error": MARKET_NOT_FOUND}, 404

    dates = market_dates_of(market_doc)
    return {
        "marketName": market_doc_field(market_doc, "name") or "",
        "intakeMode": intake_mode_from_market_document(market_doc).value,
        "phase": phase_from_market_document(market_doc).value,
        "takesApplications": takes_applications(market_doc),
        "resultsPublished": results_are_out(market_doc),
        "marketDates": dates,
        "ended": AttendanceApi.ended_after_it_ran(market_doc),
        "rememberUntil": RememberedSignIns.remembered_until_date(dates, RememberedSignIns.now()),
        "mapOpen": public_map_is_open(market_doc),
        "selfCheckIn": vendor_self_check_in_from_market_document(market_doc),
        "look": OrganizationLook.served_look(OrgsApi.get_market_organization(market_doc)),
    }, 200


def public_logo(market_slug: str) -> Optional[Response]:
    from db_config import get_database
    market_doc = vendor_page_market_by_slug(get_database()["markets"], market_slug)
    if not market_doc:
        return None
    return OrganizationLook.public_logo_response(
        OrgsApi.get_market_organization(market_doc))


def get_public_application_form(
    market_slug: str,
) -> Tuple[Dict[str, Any], int]:
    if not market_slug or not market_slug.strip():
        return {"error": "Market identifier is required."}, 400

    from db_config import get_database
    db = get_database()
    market_doc = applicant_intake_market_by_slug(
        db["markets"],
        market_slug,
        fields=(
            "id", "name", "phase", "applicationForm", "resultsPublished", "setupObject",
            "applicationsStopped",
        ),
    )
    if not market_doc:
        return {"error": MARKET_NOT_FOUND}, 404

    phase = phase_from_market_document(market_doc)
    drawn = _drawn_form(market_doc)

    return {
        "application_form": drawn.application_form,
        "essential_options": drawn.essential_options,
        "formVersion": _version_of(drawn),
        "market_name": market_doc.get("name", ""),
        "phase": phase.value,
        "is_open": takes_applications(market_doc),
        "phase_label": applicant_phase_label(market_doc),
    }, 200


class _DrawnForm(NamedTuple):
    application_form: Optional[Dict[str, Any]]
    essential_options: Dict[str, Any]


def _drawn_form(market_doc: Dict[str, Any]) -> _DrawnForm:
    application_form = market_doc_field(market_doc, "application_form")

    form_payload = None
    if application_form:
        fields = []
        for i, f in enumerate(application_form.get("fields", [])):
            fields.append({
                "key": f.get("key", ""),
                "label": f.get("label", ""),
                "type": f.get("type", "text"),
                "required": f.get("required", False),
                "options": f.get("options", []),
                "helpText": f.get("helpText"),
                "order": f.get("order", i),
            })
        form_payload = {"fields": fields}

    essential_options = EssentialFields.effective_essential_options(market_doc)
    return _DrawnForm(form_payload, EssentialFields.essential_options_payload(essential_options))


def _version_of(drawn: _DrawnForm) -> str:
    canonical = json.dumps(drawn._asdict(), sort_keys=True, separators=(",", ":"),
                           ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def applicant_form_version(market_doc: Dict[str, Any]) -> str:
    return _version_of(_drawn_form(market_doc))


def get_applicant_application(
    market_slug: str, token_payload: Dict[str, Any],
) -> Tuple[Dict[str, Any], int]:
    from db_config import get_database
    db = get_database()
    market_doc = vendor_page_market_by_slug(
        db["markets"], market_slug, fields=("id", "resultsPublished", "assignmentObject"))
    if not market_doc:
        return {"error": MARKET_NOT_FOUND}, 404

    market_id = market_doc.get("id", "")
    token_market_id = token_payload.get("market_id", "")
    if token_market_id != market_id:
        return {"error": "Your sign-in is for a different market. Please sign in again."}, 403

    app_doc = ApplicationsApi.find_application_by_email(market_id, token_payload.get("email", ""))
    if not app_doc:
        return {"application": None}, 200

    app = Application(**app_doc)
    results_out = results_are_out(market_doc)
    return {"application": _application_response(
        app, results_out, _stored_placements(market_doc),
        AttendanceApi.check_ins_of(market_id, app.applicant_email),
        AttendanceApi.check_outs_of(market_id, app.applicant_email),
        with_answers=market_serves_applicants(market_doc))}, 200


def _stored_placements(market_doc: Dict[str, Any]) -> List[VendorAssignmentResult]:
    rows = (market_doc_field(market_doc, "assignment_object") or {}).get("vendorAssignments") or []
    return [VendorAssignmentResult(**convert_keys_to_snake_case(row)) for row in rows]


def _gone_under_the_save(
    markets_collection: Any, market_id: str,
) -> Optional[Tuple[Dict[str, Any], int]]:
    try:
        MarketDeletion.kept_only_while_live(markets_collection, market_id)
    except MarketDeletion.MarketGoneUnderWrite:
        return {"error": "Market not found."}, 404
    return None


CHANGED_WHILE_SAVED = "Your application changed while it was saved. Save again."

FORM_CHANGED = "This form changed since you opened it. Reload to continue."
FORM_CHANGED_CODE = "form_changed"


def save_applicant_application(
    market_slug: str, token_payload: Dict[str, Any], form_data: Dict[str, Any],
    form_version: Any,
) -> Tuple[Dict[str, Any], int]:
    if not isinstance(form_data, dict):
        return {"error": "Form answers must be an object keyed by field key."}, 400

    from db_config import get_database
    db = get_database()

    market_doc = applicant_intake_market_by_slug(
        db["markets"],
        market_slug,
        fields=(
            "id", "phase", "applicationForm", "resultsPublished", "setupObject",
            "applicationsStopped",
        ),
    )
    if not market_doc:
        return {"error": "Market not found."}, 404

    market_id = market_doc.get("id", "")
    token_market_id = token_payload.get("market_id", "")
    if token_market_id != market_id:
        return {"error": "Your sign-in is for a different market."}, 403

    if not takes_applications(market_doc):
        return {
            "error": f"Applications are no longer open for this market. "
                     f"The market is in the {applicant_phase_label(market_doc)} phase.",
        }, 403

    if form_version != applicant_form_version(market_doc):
        return {"error": FORM_CHANGED, "code": FORM_CHANGED_CODE}, 409

    email = token_payload.get("email", "")
    existing = ApplicationsApi.find_application_by_email(market_id, email)

    if existing is None:
        refusal = validate_application_answers(market_doc, form_data)
        if refusal:
            return {"error": refusal}, 422
    arrival = ReviewState.Arrival(email, History.APPLY)
    app_doc = existing or ReviewState.arrive(
        market_id, email, ApplicationOrigin.APPLIED, None, arrival).model_dump()

    for _try in range(ANSWER_TRIES):
        error, app, returned = record_application_answers(
            db["markets"], market_doc, app_doc, form_data,
            source=ReviewState.Source.APPLICANT, arrival=arrival)
        if error != ANSWERS_MOVED:
            break
        app_doc = ApplicationsApi.find_application_by_id(app_doc.get("id", ""))
        if app_doc is None:
            return _gone_under_the_save(db["markets"], market_id) or (
                {"error": CHANGED_WHILE_SAVED}, 409)
    else:
        return {"error": CHANGED_WHILE_SAVED}, 409
    if error:
        if existing is None:
            ApplicationsApi.delete_application(app_doc.get("id", ""))
        return _gone_under_the_save(db["markets"], market_id) or ({"error": error}, 422)

    answered = app_doc.get("form_data") or {}

    whole = db["markets"].find_one(live({"id": market_id}))
    if whole is None:
        return _gone_under_the_save(db["markets"], market_id) or ({"error": "Market not found."}, 404)
    market = market_from_document(whole)
    verdicts = RejectionRules.judge(RejectionRules.Rulebook(market), market_id, app.id,
                                    arrival=arrival)
    saved = app
    History.record_applicant(
        market_id, email, History.EDITED if existing else History.SUBMITTED, app.id,
        lambda: _with_rules(History.changes(answered, saved.form_data or {}), verdicts,
                            returned))
    ReviewTeam.deal_arrivals(market)
    gone = _gone_under_the_save(db["markets"], market_id)
    if gone:
        return gone
    if verdicts.rejected:
        app = Application(**ApplicationsApi.find_application_by_id(app.id))

    results_published = bool(market_doc.get("resultsPublished"))
    return {"application": _application_response(
        app, results_published, market.assignment_object.vendor_assignments or [])}, 200


def list_market_applications(
    market_id: str, view: ReviewTeam.ReviewView,
) -> Tuple[Dict[str, Any], int]:
    parsed: List[Application] = []
    for doc in ApplicationsApi.list_applications_for_market(market_id):
        try:
            parsed.append(Application(**doc))
        except Exception as e:
            logger.warning(
                "Failed to parse application %s: %s", doc.get("id", "?"), parse_failure_detail(e),
            )

    unpaired = TableShare.why_unpaired(
        [_share_request(app) for app in parsed],
        answered={
            app.applicant_email for app in parsed
            if EssentialFields.answered_table_share(ApplicationsApi.effective_answers(app))
        },
    )
    result = []
    for app in parsed:
        notice = unpaired.get(app.applicant_email)
        result.append({
            **_application_response_organizer(app, view),
            "tableShareNotice": notice.as_payload() if notice else None,
        })
    return {"applications": result}, 200


def _share_request(app: Application) -> TableShare.ShareRequest:
    answers = ApplicationsApi.effective_answers(app)
    state = ReviewState.state_of(app.model_dump())
    return TableShare.ShareRequest(
        email=app.applicant_email,
        table_choice=answers.get(EssentialFields.TABLE_CHOICE_KEY),
        partners=(
            str(answers.get(EssentialFields.TABLE_SHARE_EMAIL_KEY) or ""),
            *(str(a) for a in answers.get(EssentialFields.TABLE_SHARE_ALSO_KEY) or []),
        ),
        taking_part=state.served is not ReviewState.Served.REJECTED,
    )


_DONE_SINCE = {
    ApplicationStatus.REVIEWER_APPROVED.value: "approved this application",
    ApplicationStatus.REVIEWER_REJECTED.value: "rejected this application",
    ApplicationStatus.NEEDS_FOLLOW_UP.value: "marked this application as needing a follow-up",
}
_STATUS_WORD = {
    ApplicationStatus.REVIEWER_APPROVED.value: "approved",
    ApplicationStatus.REVIEWER_REJECTED.value: "rejected",
    ApplicationStatus.NEEDS_FOLLOW_UP.value: "needing a follow-up",
}


SEEN_REQUIRED = "Say what the application was when you opened it."


def seen_from(raw: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(raw, dict):
        return None
    return {"status": raw.get("status"), "verdict_at": raw.get("verdictAt"),
            "updated_at": raw.get("updatedAt")}


def _changed_since_seen(doc: Dict[str, Any], seen: Optional[Dict[str, Any]] = None) -> str:
    if (seen and seen.get("status") == doc.get("status")
            and (seen.get("verdict_at") or None) == (doc.get("verdict_at") or None)):
        return "Its answers changed since you opened it."
    done = _DONE_SINCE.get(str(doc.get("status")))
    by = doc.get("verdict_by") or {}
    if done and by.get("kind") == "rule":
        return (f"An automatic rejection {_STATUS_WORD[str(doc.get('status'))]} this application "
                "since you opened it.")
    if done and by.get("email"):
        return f"{by['email']} {done} since you opened it."
    return "This application changed since you opened it."


class Reviewing(NamedTuple):
    giving: Actions.Asked
    changing: Actions.Asked


def review_application(
    market_id: str, application_id: str, new_status: ApplicationStatus, by: VerdictGiver,
    reviewing: Reviewing, view: ReviewTeam.ReviewView, owner: Optional[MarketPerson] = None,
    seen: Optional[Dict[str, Any]] = None,
) -> Tuple[Dict[str, Any], int]:
    change_refused = reviewing.changing.refused
    if new_status not in ReviewState.MARKED_STATUSES:
        return {"error": f"Invalid review status: {new_status.value}"}, 400
    if seen is None:
        return {"error": SEEN_REQUIRED}, 400

    app_doc = ApplicationsApi.find_application_by_id(application_id)
    if not app_doc or app_doc.get("market_id") != market_id:
        return {"error": "Application not found for this market."}, 404
    giving = not ReviewState.saw_decided(seen)
    if not giving and change_refused:
        return {"error": change_refused}, 403

    event = ReviewState.give_verdict if giving else ReviewState.change_verdict
    written = event(app_doc, seen, new_status, by, owner)
    if isinstance(written, ReviewState.Refused) and written.reason:
        return {"error": written.reason}, 400
    if not written:
        now = ApplicationsApi.find_application_by_id(application_id)
        if now is None:
            return {"error": "Application not found."}, 404
        return {
            "error": _changed_since_seen(now, seen),
            "application": _application_response_organizer(Application(**now), view),
        }, 409

    stored = ApplicationsApi.find_application_by_id(application_id)
    _verdict_asking(reviewing, [app_doc]).record(
        kind=History.VERDICT,
        vendors=[app_doc.get("applicant_email")], subject={"application_id": application_id},
        detail=lambda: {"before": _verdict_state(app_doc), "after": _verdict_state(stored),
                        **_dealt_to(app_doc)},
    )
    app = Application(**stored)
    return {"application": _application_response_organizer(app, view),
            **(undo_window() if giving else {})}, 200


def _verdict_asking(reviewing: Reviewing, before: List[Dict[str, Any]]) -> Actions.Asked:
    if any(ReviewState.is_decided(doc) for doc in before):
        return reviewing.changing
    return reviewing.giving


def _with_rules(
    answers: Optional[Dict[str, Any]], verdicts: RejectionRules.Judged, returned: bool,
) -> Optional[Dict[str, Any]]:
    if not answers:
        return None
    return {**answers, "rejected_by_rules": bool(verdicts.rejected),
            "returned_by_rules": bool(verdicts.returned),
            **({"returned_to_review": True} if returned else {})}


def _dealt_to(doc: Dict[str, Any]) -> Dict[str, Any]:
    reviewer = (doc.get("reviewer") or {}).get("email")
    return {"dealt_to": reviewer} if reviewer else {}


def _each_dealt_to(docs: Iterable[Dict[str, Any]]) -> Dict[str, Any]:
    dealt = {doc["id"]: _dealt_to(doc)["dealt_to"] for doc in docs if _dealt_to(doc)}
    return {"dealt_to": dealt} if dealt else {}


def _verdict_state(doc: Dict[str, Any]) -> Dict[str, Any]:
    owner = (doc.get("follow_up_owner") or {}).get("email")
    return {"status": doc.get("status"), **({"follow_up_owner": owner} if owner else {})}


def review_selection(
    market_id: str, selection: List[Tuple[str, Optional[Dict[str, Any]]]],
    new_status: ApplicationStatus, by: VerdictGiver, reviewing: Reviewing,
) -> Tuple[Dict[str, Any], int]:
    change_refused = reviewing.changing.refused
    if new_status not in ReviewState.MARKED_STATUSES:
        return {"error": f"Invalid review status: {new_status.value}"}, 400
    me = {"user_id": by.user_id, "email": by.email}
    written: List[str] = []
    was: Dict[str, Dict[str, Any]] = {}
    skipped: List[Dict[str, Any]] = []
    for app_id, seen in selection:
        doc = ApplicationsApi.find_application_by_id(app_id)
        if doc is None or doc.get("market_id") != market_id:
            skipped.append({"id": app_id, "email": None, "reason": "Not an application here."})
            continue
        if seen is None:
            skipped.append({"id": app_id, "email": doc.get("applicant_email"),
                            "reason": SEEN_REQUIRED})
            continue
        holder = ApplicationsApi.holder_of(doc)
        if holder is not None and holder != me:
            skipped.append({"id": app_id, "email": doc.get("applicant_email"),
                            "reason": f"{holder['email']} has it open."})
            continue
        if doc.get("status") == new_status.value:
            skipped.append({"id": app_id, "email": doc.get("applicant_email"),
                            "reason": f"Already {_STATUS_WORD[new_status.value]}."})
            continue
        if change_refused and (ReviewState.saw_decided(seen) or ReviewState.is_decided(doc)):
            skipped.append({"id": app_id, "email": doc.get("applicant_email"),
                            "reason": change_refused})
            continue
        event = (ReviewState.change_verdict if ReviewState.saw_decided(seen)
                 else ReviewState.give_verdict)
        done = event(doc, seen, new_status, by)
        if done:
            written.append(app_id)
            was[app_id] = doc
        elif isinstance(done, ReviewState.Refused) and done.reason:
            skipped.append({"id": app_id, "email": doc.get("applicant_email"),
                            "reason": done.reason})
        else:
            now = ApplicationsApi.find_application_by_id(app_id) or doc
            skipped.append({"id": app_id, "email": doc.get("applicant_email"),
                            "reason": _changed_since_seen(now, seen)})
    if written:
        _verdict_asking(reviewing, [was[app_id] for app_id in written]).record(
            kind=History.VERDICTS,
            vendors=[was[app_id].get("applicant_email") for app_id in written],
            subject={"application_ids": written},
            detail=lambda: {
                "before": {app_id: _verdict_state(was[app_id]) for app_id in written},
                "after": {
                    app_id: _verdict_state(ApplicationsApi.find_application_by_id(app_id))
                    for app_id in written
                },
                **_each_dealt_to(was[app_id] for app_id in written),
            },
        )
    undoable = written and all(ReviewState.is_undecided(was[app_id]) for app_id in written)
    return {"written": written, "skipped": skipped, **(undo_window() if undoable else {})}, 200


UNDO_REFUSED = "This verdict can no longer be undone here. An Admin or the owner can change it."

UNDO_OWNER_REFUSED = (
    "This verdict can no longer be undone here: the follow-up it closed would come back to an "
    "owner you cannot see on this market. An Admin or the market's owner can change it."
)


def undo_window() -> Dict[str, int]:
    return {"undoSeconds": int(ReviewState.UNDO_WINDOW.total_seconds())}


UndoAsked = Tuple[str, Optional[Dict[str, Any]]]
OwnerOffered = Callable[[str], bool]


def _undo_one(
    market_id: str, asked: UndoAsked, by: VerdictGiver, owner_offered: OwnerOffered,
    giving: Actions.Asked,
) -> Tuple[Optional[Dict[str, Any]], Optional[Dict[str, Any]], Optional[Tuple[str, int]]]:
    app_id, seen = asked
    doc = ApplicationsApi.find_application_by_id(app_id)
    if doc is None or doc.get("market_id") != market_id:
        return None, None, ("Not an application here.", 404)
    pinned = {"status": (seen or {}).get("status"), "verdict_at": (seen or {}).get("verdict_at")}
    if (pinned["status"] != doc.get("status")
            or (pinned["verdict_at"] or None) != (doc.get("verdict_at") or None)):
        return doc, None, (_changed_since_seen(doc, seen), 409)
    if not ReviewState.undoable_by(doc, by.user_id):
        return doc, None, (UNDO_REFUSED, 403)
    owner = (doc["undo_to"].get("follow_up_owner") or {}).get("email")
    if owner and not owner_offered(owner):
        return doc, None, (UNDO_OWNER_REFUSED, 400)
    done = ReviewState.undo(doc, pinned, by, ReviewState.Arrival.of(giving))
    if isinstance(done, ReviewState.Refused):
        return doc, None, (UNDO_REFUSED, 403)
    if not done:
        now = ApplicationsApi.find_application_by_id(app_id) or doc
        return now, None, (_changed_since_seen(now, seen), 409)
    return doc, ApplicationsApi.find_application_by_id(app_id), None


def undo_verdict(
    market: Market, organization: Optional[Organization], asked: UndoAsked, by: VerdictGiver,
    owner_offered: OwnerOffered, giving: Actions.Asked, view: ReviewTeam.ReviewView,
) -> Tuple[Dict[str, Any], int]:
    was, now, refused = _undo_one(market.id, asked, by, owner_offered, giving)
    if refused:
        reason, status = refused
        if status == 409 and was is not None:
            return {"error": reason,
                    "application": _application_response_organizer(Application(**was), view)}, 409
        return {"error": reason}, status
    giving.record(
        kind=History.VERDICT_UNDONE,
        vendors=[was.get("applicant_email")], subject={"application_id": asked[0]},
        detail=lambda: {"before": _verdict_state(was), "after": _verdict_state(now),
                        **_dealt_to(was)},
    )
    if ReviewTeam.deal_waiting(market, organization):
        now = ApplicationsApi.find_application_by_id(asked[0]) or now
    return {"application": _application_response_organizer(Application(**now), view)}, 200


def undo_selection(
    market: Market, organization: Optional[Organization], selection: List[UndoAsked],
    by: VerdictGiver, owner_offered: OwnerOffered, giving: Actions.Asked,
) -> Tuple[Dict[str, Any], int]:
    written: List[str] = []
    was: Dict[str, Dict[str, Any]] = {}
    now: Dict[str, Dict[str, Any]] = {}
    skipped: List[Dict[str, Any]] = []
    for asked in selection:
        before, after, refused = _undo_one(market.id, asked, by, owner_offered, giving)
        if refused:
            skipped.append({"id": asked[0], "email": (before or {}).get("applicant_email"),
                            "reason": refused[0]})
            continue
        written.append(asked[0])
        was[asked[0]], now[asked[0]] = before, after
    if written:
        giving.record(
            kind=History.VERDICTS_UNDONE,
            vendors=[was[app_id].get("applicant_email") for app_id in written],
            subject={"application_ids": written},
            detail=lambda: {
                "before": {app_id: _verdict_state(was[app_id]) for app_id in written},
                "after": {app_id: _verdict_state(now[app_id]) for app_id in written},
                **_each_dealt_to(was[app_id] for app_id in written),
            },
        )
        ReviewTeam.deal_waiting(market, organization)
    return {"written": written, "skipped": skipped}, 200


def reassign_follow_up(
    market: Market, organization: Optional[Organization], application_id: str,
    owner: MarketPerson, giving: Actions.Asked, view: ReviewTeam.ReviewView,
) -> Tuple[Dict[str, Any], int]:
    app_doc = ApplicationsApi.find_application_by_id(application_id)
    if not app_doc or app_doc.get("market_id") != market.id:
        return {"error": "Application not found for this market."}, 404
    if not ReviewState.hand_on_follow_up(
            app_doc, owner, ReviewState.Arrival.of(giving)):
        return {"error": "Only an application that needs a follow-up has an owner."}, 409
    giving.record(
        kind=History.FOLLOW_UP_OWNER,
        vendors=[app_doc.get("applicant_email")], subject={"application_id": application_id},
        detail=lambda: History.changes(
            {"follow_up_owner": (app_doc.get("follow_up_owner") or {}).get("email")},
            {"follow_up_owner": owner.email},
        ),
    )
    ReviewTeam.deal_waiting(market, organization)
    app = Application(**ApplicationsApi.find_application_by_id(application_id))
    return {"application": _application_response_organizer(app, view)}, 200


def publish_results_refusal(
    market: Market, *, changed: Optional[Sequence[str]] = None,
) -> Optional[str]:
    return Lifecycle.publish_refusal(market, changed=changed)


def applications_stop_refusal(market: Market) -> Optional[str]:
    if market.intake_mode is not IntakeMode.FORM:
        return "This market's vendors apply on its Google Form, so it has no application page to stop."
    if market.phase is not MarketPhase.APPLICATIONS:
        return "Applications are taken only in the Applications phase."
    return None


def set_applications_stopped(
    market_id: str, stopped: bool, asked: Actions.Asked,
) -> Tuple[Dict[str, Any], int]:
    from db_config import get_database
    db = get_database()

    doc = db["markets"].find_one(live({"id": market_id}))
    if not doc:
        return {"error": "Market not found."}, 404
    refusal = applications_stop_refusal(market_from_document(doc))
    if refusal:
        return {"error": refusal}, 409

    write_market(doc, {"$set": {market_doc_key("applications_stopped"): stopped}},
                 holds=(market_doc_key("intake_mode"),))
    asked.record(detail=lambda: History.changes(
        {"applications_stopped": applications_stopped_from_market_document(doc)},
        {"applications_stopped": stopped}))
    return {"applications_stopped": stopped}, 200


def publish_results(market_id: str, asked: Actions.Asked) -> Tuple[Dict[str, Any], int]:
    from db_config import get_database
    db = get_database()

    doc = db["markets"].find_one(live({"id": market_id}))
    if not doc:
        return {"error": "Market not found."}, 404

    refusal = publish_results_refusal(market_from_document(doc))
    if refusal:
        return {"error": refusal}, 409

    Lifecycle.publish(doc)
    asked.record(detail=lambda: History.changes(
        {"results_published": False}, {"results_published": True}))
    return {"results_published": True}, 200
