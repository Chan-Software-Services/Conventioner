from datetime import datetime, timezone
from typing import Any, Dict, List, Tuple

import api.applicants as ApplicantsApi
import api.applications as ApplicationsApi
import api.market_actions as Actions
import api.markets as MarketsApi
import application_status as ReviewState
import essential_fields as EssentialFields
import history as History
import pricing as Pricing
import rejection_rules as RejectionRules
import review_team as ReviewTeam
from application_write import validated_answer
from client_errors import BadRequestError, ForbiddenError, NotFoundError
from datatypes import AnswerUpdate, MarketPerson

NOTHING_TO_UPDATE = "Change an answer to update it."


def update_vendor_info(
    market_id: str, application_id: str, answers: Any, updater: MarketPerson,
) -> Tuple[Dict[str, Any], int]:
    change = MarketsApi._market_change(market_id, updater.email, Actions.UPDATE_VENDOR_INFO)
    market = change.market
    if not isinstance(answers, dict) or not answers:
        raise BadRequestError(NOTHING_TO_UPDATE)
    doc = ApplicationsApi.find_application_by_id(application_id)
    if doc is None or doc.get("market_id") != market_id:
        raise NotFoundError("Application not found for this market.")

    fields = {field.key: field for field in (market.application_form.fields
                                             if market.application_form else [])}
    theirs = doc.get("form_data") or {}
    before = ApplicationsApi.effective_answers(doc)
    assert_may_update_what_the_assignment_or_prices_read(change, [str(key) for key in answers])
    essential: Dict[str, Any] = {}
    values: Dict[str, Any] = {}
    for key, raw in answers.items():
        key = str(key)
        if key in EssentialFields.UPDATABLE_ESSENTIAL_QUESTIONS:
            essential[key] = raw
            continue
        field = fields.get(key)
        if field is None:
            raise BadRequestError("That question is not on this market's form.")
        error, value = validated_answer(field.model_dump(), raw)
        if error:
            raise BadRequestError(error)
        values[key] = value
    if essential:
        error, stored = EssentialFields.validated_essential_update(
            before, essential, EssentialFields.effective_essential_options_for_market(market),
            limit_required=(
                before.get(EssentialFields.MAX_DATES_KEY) is not None
                and theirs.get(EssentialFields.MAX_DATES_KEY) is not None))
        if error:
            raise BadRequestError(error)
        values.update(stored)

    now = datetime.now(timezone.utc).isoformat()
    standing = doc.get(ApplicationsApi.ANSWER_UPDATES_FIELD) or {}
    updates: Dict[str, AnswerUpdate] = {}
    cleared = []
    kept: Dict[str, Any] = {}
    kept_over: Dict[str, Any] = {}
    matched: Dict[str, Any] = {}
    for key, value in values.items():
        if value == _as_an_update_stores(key, before.get(key)):
            if key in standing and _over(standing[key]) != theirs.get(key):
                if value == _as_an_update_stores(key, theirs.get(key)):
                    matched[key] = value
                    cleared.append(key)
                else:
                    kept[key] = value
                    kept_over[key] = theirs.get(key)
                    updates[key] = AnswerUpdate(
                        value=value, by=updater, at=now, over=theirs.get(key))
            continue
        if value == _as_an_update_stores(key, theirs.get(key)):
            cleared.append(key)
        else:
            updates[key] = AnswerUpdate(value=value, by=updater, at=now, over=theirs.get(key))

    _write_updates(doc, updates, cleared)
    stored = ApplicationsApi.find_application_by_id(application_id) or doc
    after = ApplicationsApi.effective_answers(stored)
    judging = (updates or cleared) and MarketsApi.review_is_open(market.phase)
    verdicts = (RejectionRules.judge(
        RejectionRules.Rulebook(market), market_id, application_id,
        overturns=MarketsApi.may_overturn(updater.email, market),
        arrival=ReviewState.Arrival.of(change.asked))
        if judging else RejectionRules.Judged())
    moved = [key for key in values if key not in kept and key not in matched]
    change.asked.record(
        kind=(History.KEPT if kept and not (updates.keys() - kept.keys() or cleared) else None),
        vendors=[doc.get("applicant_email")], subject={"application_id": application_id},
        detail=lambda: _with_rules(
            History.changes({key: before.get(key) for key in moved},
                            {key: after.get(key) for key in moved}),
            kept, kept_over, matched, verdicts),
    )
    dealt = ReviewTeam.deal_arrivals(market) if verdicts.returned else 0
    if verdicts.rejected or verdicts.returned or dealt:
        stored = ApplicationsApi.find_application_by_id(application_id) or stored
    return {"application": ApplicantsApi.organizer_view(
        stored, ReviewTeam.review_view(market, change.organization))}, 200


def _write_updates(
    doc: Dict[str, Any], updates: Dict[str, AnswerUpdate], cleared: List[str],
) -> None:
    field = ApplicationsApi.ANSWER_UPDATES_FIELD
    stored = {f"{field}.{key}": value.model_dump() for key, value in updates.items()}
    gone = [f"{field}.{key}" for key in cleared]
    if not stored and not gone:
        return
    ReviewState.answers_changed(
        doc, ReviewState.Source.ORGANIZER,
        {**stored, "updated_at": datetime.now(timezone.utc).isoformat()}, cleared=gone)


def assert_may_update_what_the_assignment_or_prices_read(
    change: MarketsApi.MarketChange, asked: List[str],
) -> None:
    market = change.market
    written = {key for question in asked
               for key in EssentialFields.UPDATABLE_ESSENTIAL_QUESTIONS.get(question, ())}
    if not (written & set(EssentialFields.SOLVER_RELEVANT_KEYS)
            or set(asked) & set(Pricing.Groups(market).keys())):
        return
    refused = Actions.refusal(
        Actions.UPDATE_ASSIGNMENT_OR_PRICE_INFO, change.asked.actor, market, change.organization)
    if refused:
        raise ForbiddenError(refused)


def _as_an_update_stores(key: str, answer: Any) -> Any:
    if key == EssentialFields.BUSINESS_NAME_KEY and answer is None:
        return ""
    return answer


def _over(update: Any) -> Any:
    return update.over if isinstance(update, AnswerUpdate) else (update or {}).get("over")


def _with_rules(
    changed, kept: Dict[str, Any], kept_over: Dict[str, Any], matched: Dict[str, Any],
    verdicts: RejectionRules.Judged,
):
    if not changed and not kept and not matched:
        return None
    return {**(changed or {}),
            **({"kept": kept, "kept_over": kept_over} if kept else {}),
            **({"matched": matched} if matched else {}),
            "rejected_by_rules": bool(verdicts.rejected),
            "returned_by_rules": bool(verdicts.returned)}
