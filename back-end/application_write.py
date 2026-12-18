import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, NamedTuple, Optional, Tuple

import api.applications as ApplicationsApi
import application_status as ReviewState
import essential_fields as EssentialFields
import usage_limits as UsageLimits
from datatypes import Application
from market_documents import market_doc_field

logger = logging.getLogger(__name__)


def _asks_nothing(market_doc: Dict[str, Any], fields: List[Dict[str, Any]]) -> bool:
    if fields:
        return False
    options = EssentialFields.effective_essential_options(market_doc)
    return not EssentialFields.plan_derived_asked_keys(options)


NO_FORM_ERROR = "This market does not have an application form configured."
ANSWERS_MOVED = "This application's status changed since it was read."
ANSWER_TRIES = 3


class Recorded(NamedTuple):
    error: Optional[str]
    application: Optional[Application]
    returned: bool = False


def validate_application_answers(
    market_doc: Dict[str, Any], form_data: Dict[str, Any], *, imported: bool = False,
) -> Optional[str]:
    application_form = market_doc_field(market_doc, "application_form")
    fields = (application_form or {}).get("fields") or []
    if _asks_nothing(market_doc, fields):
        return NO_FORM_ERROR
    error, _stored = validated_form_data(form_data, fields)
    if error:
        return error

    options = EssentialFields.effective_essential_options(market_doc)
    essential_error, _answers = EssentialFields.validated_essential_answers(
        form_data, options, limit_required=not imported,
    )
    return essential_error


def record_application_answers(
    markets_collection: Any,
    market_doc: Dict[str, Any],
    read: Dict[str, Any],
    form_data: Dict[str, Any],
    *,
    source: ReviewState.Source,
    arrival: ReviewState.Arrival,
    submitted_at: Optional[str] = None,
) -> Recorded:
    imported = source is ReviewState.Source.IMPORT
    application_form = market_doc_field(market_doc, "application_form")
    fields = (application_form or {}).get("fields") or []
    if _asks_nothing(market_doc, fields):
        return Recorded(NO_FORM_ERROR, None)
    error, stored_form_data = validated_form_data(form_data, fields)
    if error:
        return Recorded(error, None)

    essential_options = EssentialFields.effective_essential_options(market_doc)
    essential_error, essential_answers = EssentialFields.validated_essential_answers(
        form_data, essential_options, limit_required=not imported,
    )
    if essential_error:
        return Recorded(essential_error, None)

    market_id = market_doc.get("id", "")
    frozen_options = EssentialFields.freeze_and_effective_essential_options(
        markets_collection, market_id, essential_options,
    )
    if frozen_options != essential_options:
        essential_error, essential_answers = EssentialFields.validated_essential_answers(
            form_data, frozen_options, limit_required=not imported,
        )
        if essential_error:
            return Recorded(essential_error, None)
    stored_form_data.update(essential_answers)

    now = datetime.now(timezone.utc).isoformat()
    answers = {
        "form_data": stored_form_data,
        "submitted_at": read.get("submitted_at") or submitted_at or now,
        "updated_at": now,
    }
    moved = ReviewState.answers_changed(read, source, answers, arrival)
    if moved is None:
        return Recorded(ANSWERS_MOVED, None)

    stored = ApplicationsApi.find_application_by_id(read.get("id", ""))
    return Recorded(None, Application(**(stored or {**moved.applied(read), **answers})),
                    ReviewState.returned_to_review(read, moved))


def validated_form_data(
    incoming: Dict[str, Any], fields: List[Dict[str, Any]],
) -> Tuple[Optional[str], Dict[str, Any]]:
    stored: Dict[str, Any] = {}
    for field_def in fields:
        error = _field_answer(field_def, incoming, stored)
        if error:
            return error, {}
    return None, stored


def validated_answer(field_def: Dict[str, Any], value: Any) -> Tuple[Optional[str], Any]:
    stored: Dict[str, Any] = {}
    error = _field_answer(field_def, {field_def.get("key"): value}, stored)
    return error, stored.get(field_def.get("key"))


def form_data_errors(incoming: Dict[str, Any], fields: List[Dict[str, Any]]) -> List[str]:
    stored: Dict[str, Any] = {}
    return [error for error in (_field_answer(f, incoming, stored) for f in fields) if error]


def answer_errors(
    market_doc: Dict[str, Any], form_data: Dict[str, Any], *, imported: bool = False,
) -> List[str]:
    application_form = market_doc_field(market_doc, "application_form")
    fields = (application_form or {}).get("fields") or []
    if _asks_nothing(market_doc, fields):
        return [NO_FORM_ERROR]
    options = EssentialFields.effective_essential_options(market_doc)
    return (EssentialFields.essential_answer_errors(form_data, options, limit_required=not imported)
            + form_data_errors(form_data, fields))


def _field_answer(
    field_def: Dict[str, Any], incoming: Dict[str, Any], stored: Dict[str, Any],
) -> Optional[str]:
    key = field_def.get("key")
    if not key:
        return None
    field_type = field_def.get("type", "text")
    required = field_def.get("required", False)
    label = field_def.get("label", key)

    raw = incoming.get(key)
    answered = _is_answered(raw, field_type)

    if not answered:
        if required:
            return f"'{label}' is required."
        stored[key] = _unanswered_value(field_type)
        return None

    if field_type == "number":
        try:
            stored[key] = _as_number(raw)
        except (TypeError, ValueError):
            return f"'{label}' must be a number."
        return None

    if field_type in ("select", "multi_select"):
        options = field_def.get("options") or []
        if field_type == "select":
            raw_str = str(raw).strip()
            if raw_str not in options:
                return f"'{label}' must be one of: {', '.join(options)}"
            stored[key] = raw_str
        else:
            if not isinstance(raw, list):
                return f"'{label}' requires one or more selections."
            for val in raw:
                if str(val).strip() not in options:
                    return f"'{label}' contains an invalid option: {val}"
            stored[key] = [str(v).strip() for v in raw]
        return None

    if field_type == "checkbox":
        if not isinstance(raw, bool):
            return f"'{label}' must be true or false."
        stored[key] = raw
        return None

    if not isinstance(raw, str):
        return f"'{label}' must be text."
    stored[key] = raw.strip()
    return UsageLimits.answer_refusal(label, stored[key])


def _is_answered(value: Any, field_type: str) -> bool:
    if value is None:
        return False
    if isinstance(value, str):
        return value.strip() != ""
    if isinstance(value, list):
        return len(value) > 0
    if field_type == "checkbox":
        return value is True
    return True


def _unanswered_value(field_type: str) -> Any:
    if field_type == "number":
        return None
    if field_type == "checkbox":
        return False
    if field_type == "multi_select":
        return []
    return ""


def _as_number(value: Any) -> Any:
    if isinstance(value, bool):
        raise TypeError("a boolean is not a number")
    if isinstance(value, int):
        number: Any = value
    elif isinstance(value, str):
        text = value.strip()
        try:
            number = int(text)
        except ValueError:
            number = float(text)
    else:
        number = float(value)
    if isinstance(number, float):
        if number != number or number in (float("inf"), float("-inf")):
            raise ValueError("not a finite number")
    if isinstance(number, float) and number.is_integer():
        return int(number)
    return number
