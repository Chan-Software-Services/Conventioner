import re
from typing import Any, Callable, Dict, List, Optional, Tuple

import usage_limits as UsageLimits
from assignment.utils import (
    convert_keys_to_camel_case,
    convert_keys_to_snake_case,
    snake_to_camel,
)
from datatypes import EssentialFormOptions, Market
from market_documents import market_doc_field, market_doc_key
from tombstone import live

ESSENTIAL_KEY_PREFIX = "essential_"

FULL_NAME_KEY = "essential_full_name"

PREFERRED_NAME_KEY = "essential_preferred_name"

BUSINESS_NAME_KEY = "essential_business_name"

NONE_WORDS = {"none", "n/a", "na", "not available", "unavailable", "-"}

AVAILABLE_DATES_KEY = "essential_available_dates"
MAX_DATES_KEY = "essential_max_dates"
TIER_PREFERENCE_KEY = "essential_tier_preference"
TABLE_CHOICE_KEY = "essential_table_choice"
TABLE_SHARE_EMAIL_KEY = "essential_table_share_email"
TABLE_SHARE_ANSWER_KEY = "essential_table_share_answer"
TABLE_SHARE_ALSO_KEY = "essential_table_share_also"
SECTION_RANKING_KEY = "essential_section_ranking"
TABLE_TYPE_RANKING_KEY = "essential_table_type_ranking"
REQUEST_KEY = "essential_request"

FULL_NAME_LABEL = "Full name"
PREFERRED_NAME_LABEL = "Preferred name"
BUSINESS_NAME_LABEL = "Business name"
EMAIL_LABEL = "Email address"
AVAILABLE_DATES_LABEL = "Available dates"
MAX_DATES_LABEL = "Number of dates you want"
TIER_PREFERENCE_LABEL = "Tier preference"
TABLE_CHOICE_LABEL = "Table choice"
TABLE_SHARE_EMAIL_LABEL = "Table-share partner"
SECTION_RANKING_LABEL = "Section preference"
TABLE_TYPE_RANKING_LABEL = "Table type preference"
REQUEST_LABEL = "Anything else you need from us?"

TABLE_CHOICE_FULL = "full"
TABLE_CHOICE_HALF = "half"
TABLE_CHOICE_EITHER = "either"
TABLE_CHOICES = (TABLE_CHOICE_FULL, TABLE_CHOICE_HALF, TABLE_CHOICE_EITHER)

TABLE_CHOICE_LABELS = {
    TABLE_CHOICE_FULL: "A whole table to myself",
    TABLE_CHOICE_HALF: "Half a table, shared",
    TABLE_CHOICE_EITHER: "Either is fine",
}


def table_choice_labels() -> List[str]:
    return [TABLE_CHOICE_LABELS[choice] for choice in TABLE_CHOICES]


def table_choice_for_label(text: Any) -> Optional[str]:
    normalized = str(text or "").strip().casefold()
    for code, label in TABLE_CHOICE_LABELS.items():
        if normalized in (code, label.casefold()):
            return code
    return None


STUB_TABLE_TYPE = "Standard"


SOLVER_RELEVANT_KEYS = (
    AVAILABLE_DATES_KEY,
    MAX_DATES_KEY,
    TIER_PREFERENCE_KEY,
    TABLE_CHOICE_KEY,
    TABLE_SHARE_EMAIL_KEY,
    TABLE_SHARE_ALSO_KEY,
    SECTION_RANKING_KEY,
    TABLE_TYPE_RANKING_KEY,
)


ESSENTIAL_QUESTIONS = (
    (FULL_NAME_KEY, FULL_NAME_LABEL),
    (PREFERRED_NAME_KEY, PREFERRED_NAME_LABEL),
    (BUSINESS_NAME_KEY, BUSINESS_NAME_LABEL),
    (AVAILABLE_DATES_KEY, AVAILABLE_DATES_LABEL),
    (MAX_DATES_KEY, MAX_DATES_LABEL),
    (TABLE_CHOICE_KEY, TABLE_CHOICE_LABEL),
    (TABLE_SHARE_EMAIL_KEY, TABLE_SHARE_EMAIL_LABEL),
    (TIER_PREFERENCE_KEY, TIER_PREFERENCE_LABEL),
    (SECTION_RANKING_KEY, SECTION_RANKING_LABEL),
    (TABLE_TYPE_RANKING_KEY, TABLE_TYPE_RANKING_LABEL),
    (REQUEST_KEY, REQUEST_LABEL),
)


REQUIRED_ESSENTIAL_KEYS = (
    FULL_NAME_KEY,
    AVAILABLE_DATES_KEY,
    MAX_DATES_KEY,
    TIER_PREFERENCE_KEY,
    TABLE_CHOICE_KEY,
    SECTION_RANKING_KEY,
    TABLE_TYPE_RANKING_KEY,
)


UNASKABLE_ESSENTIAL_KEYS = (SECTION_RANKING_KEY, TABLE_TYPE_RANKING_KEY, REQUEST_KEY)


def display_name(form_data: Dict[str, Any]) -> str:
    preferred = str(form_data.get(PREFERRED_NAME_KEY) or "").strip()
    return preferred or str(form_data.get(FULL_NAME_KEY) or "").strip()


def business_name(form_data: Dict[str, Any]) -> str:
    given = form_data.get(BUSINESS_NAME_KEY)
    return given.strip() if isinstance(given, str) else ""


def reconciled_dates_and_tiers(tier_answer: Any, available_dates: Any) -> Tuple[Any, Any]:
    if isinstance(tier_answer, list):
        dates = list(available_dates or [])
        return {date: list(tier_answer) for date in dates}, dates

    if isinstance(tier_answer, dict) and not available_dates:
        return tier_answer, [date for date, names in tier_answer.items() if names]

    return tier_answer, available_dates


def unaskable_essential_error(keys: Optional[List[str]]) -> Optional[str]:
    for key in keys or []:
        if key not in UNASKABLE_ESSENTIAL_KEYS:
            return (
                f"'{key}' cannot be left unasked. Only a preference ordering may be "
                f"({', '.join(UNASKABLE_ESSENTIAL_KEYS)}); every other essential question decides "
                "where or whether a vendor is assigned, so a default would answer for them."
            )
    return None


def asks_ranking(offered: Any) -> bool:
    return len(offered or []) >= 2


def asked_essential_keys(options: EssentialFormOptions) -> frozenset:
    asked = {FULL_NAME_KEY, PREFERRED_NAME_KEY, BUSINESS_NAME_KEY, REQUEST_KEY}
    if options.dates:
        asked.update({
            AVAILABLE_DATES_KEY,
            MAX_DATES_KEY,
            TABLE_CHOICE_KEY,
            TABLE_SHARE_EMAIL_KEY,
        })
    if options.tiers:
        asked.add(TIER_PREFERENCE_KEY)
    if asks_ranking(options.sections):
        asked.add(SECTION_RANKING_KEY)
    if asks_ranking(options.table_types):
        asked.add(TABLE_TYPE_RANKING_KEY)
    return frozenset(asked - set(options.unasked or []))


def plan_derived_asked_keys(options: EssentialFormOptions) -> frozenset:
    return asked_essential_keys(options) - {
        FULL_NAME_KEY, PREFERRED_NAME_KEY, BUSINESS_NAME_KEY, REQUEST_KEY}


def offering_for_key(key: str, options: EssentialFormOptions) -> List[str]:
    if key == AVAILABLE_DATES_KEY:
        return list(options.dates)
    if key == TIER_PREFERENCE_KEY:
        return list(options.tiers)
    if key == SECTION_RANKING_KEY:
        return list(options.sections)
    if key == TABLE_TYPE_RANKING_KEY:
        return list(options.table_types)
    return []


def normalized_names(values: Any) -> List[str]:
    return _unique_names(values)


def _unique_names(values: Any) -> List[str]:
    seen: List[str] = []
    if not isinstance(values, list):
        return seen
    for value in values:
        text = str(value or "").strip()
        if text and text not in seen:
            seen.append(text)
    return seen


def essential_options_from_setup(setup: Optional[Dict[str, Any]]) -> EssentialFormOptions:
    if not isinstance(setup, dict):
        return EssentialFormOptions()

    dates = _unique_names([
        md.get("date")
        for md in setup.get("market_dates") or []
        if isinstance(md, dict)
    ])
    sections = _unique_names([
        section.get("name")
        for section in setup.get("sections") or []
        if isinstance(section, dict)
    ])
    tiers = _unique_names([
        tier.get("name")
        for tier in setup.get("tiers") or []
        if isinstance(tier, dict)
    ])

    table_types = [STUB_TABLE_TYPE]

    return EssentialFormOptions(
        dates=dates, sections=sections, table_types=table_types, tiers=tiers,
    )


def _with_unasked(options: EssentialFormOptions, unasked: List[str]) -> EssentialFormOptions:
    if not unasked:
        return options
    return options.model_copy(update={"unasked": unasked})


def effective_essential_options(market_doc: Dict[str, Any]) -> EssentialFormOptions:
    form_doc = market_doc_field(market_doc, "application_form")
    unasked = []
    if isinstance(form_doc, dict):
        stored = form_doc.get(snake_to_camel("unasked_essentials"))
        if isinstance(stored, list):
            unasked = [str(key) for key in stored]

        snapshot = form_doc.get(snake_to_camel("essential_options"))
        if isinstance(snapshot, dict):
            return _with_unasked(essential_options_from_snapshot(snapshot), unasked)

    setup_doc = market_doc_field(market_doc, "setup_object")
    setup = convert_keys_to_snake_case(setup_doc) if isinstance(setup_doc, dict) else None
    return _with_unasked(essential_options_from_setup(setup), unasked)


def effective_essential_options_for_market(market: Market) -> EssentialFormOptions:
    form = market.application_form
    unasked = list(form.unasked_essentials) if form is not None else []
    if form is not None and form.essential_options is not None:
        return _with_unasked(form.essential_options, unasked)
    setup = market.setup_object.model_dump() if market.setup_object else None
    return _with_unasked(essential_options_from_setup(setup), unasked)


def essential_options_from_snapshot(snapshot: Dict[str, Any]) -> EssentialFormOptions:
    data = convert_keys_to_snake_case(snapshot)
    return EssentialFormOptions(
        dates=_unique_names(data.get("dates")),
        sections=_unique_names(data.get("sections")),
        table_types=_unique_names(data.get("table_types")),
        tiers=_unique_names(data.get("tiers")),
    )


def essential_options_payload(options: EssentialFormOptions) -> Dict[str, Any]:
    return convert_keys_to_camel_case(options.model_dump())


def freeze_essential_options(
    markets_collection: Any, market_id: str, options: EssentialFormOptions,
) -> None:
    form_key = market_doc_key("application_form")
    snapshot_key = f"{form_key}.{snake_to_camel('essential_options')}"
    markets_collection.update_one(
        live({
            "id": market_id,
            form_key: {"$type": "object"},
            snapshot_key: None,
        }),
        {"$set": {snapshot_key: essential_options_payload(options)}},
    )


def freeze_and_effective_essential_options(
    markets_collection: Any, market_id: str, options: EssentialFormOptions,
) -> EssentialFormOptions:
    freeze_essential_options(markets_collection, market_id, options)
    form_key = market_doc_key("application_form")
    setup_key = market_doc_key("setup_object")
    market_doc = markets_collection.find_one(
        live({"id": market_id}), {form_key: 1, setup_key: 1},
    )
    return effective_essential_options(market_doc or {})


def validated_essential_answers(
    incoming: Dict[str, Any], options: EssentialFormOptions, *, limit_required: bool = True,
) -> Tuple[Optional[str], Dict[str, Any]]:
    stored: Dict[str, Any] = {}
    for _key, step in _essential_steps(incoming, options, stored, limit_required):
        error = step()
        if error:
            return error, {}
    return None, stored


def essential_answer_errors(
    incoming: Dict[str, Any], options: EssentialFormOptions, *, limit_required: bool = True,
) -> List[str]:
    stored: Dict[str, Any] = {}
    errors: List[str] = []
    refused = set()
    for key, step in _essential_steps(incoming, options, stored, limit_required):
        if key == TIER_PREFERENCE_KEY and AVAILABLE_DATES_KEY in refused:
            continue
        error = step()
        if error:
            errors.append(error)
            refused.add(key)
    return errors


UPDATABLE_ESSENTIAL_QUESTIONS = {
    **{key: (key,) for key, _label in ESSENTIAL_QUESTIONS},
    TABLE_SHARE_EMAIL_KEY: (TABLE_SHARE_EMAIL_KEY, TABLE_SHARE_ALSO_KEY, TABLE_SHARE_ANSWER_KEY),
}

_JUDGED_TOGETHER = {
    AVAILABLE_DATES_KEY: {AVAILABLE_DATES_KEY, TIER_PREFERENCE_KEY},
    TIER_PREFERENCE_KEY: {AVAILABLE_DATES_KEY, TIER_PREFERENCE_KEY},
}


def validated_essential_update(
    current: Dict[str, Any], incoming: Dict[str, Any], options: EssentialFormOptions,
    *, limit_required: bool,
) -> Tuple[Optional[str], Dict[str, Any]]:
    merged = {**current, **incoming}
    touched = set(incoming)
    stored: Dict[str, Any] = {}
    for key, step in _essential_steps(merged, options, stored, limit_required):
        error = step()
        if error and touched & _JUDGED_TOGETHER.get(key, {key}):
            return error, {}
    stored.setdefault(BUSINESS_NAME_KEY, "")
    written = {key for question in incoming for key in UPDATABLE_ESSENTIAL_QUESTIONS[question]}
    return None, {key: value for key, value in stored.items() if key in written}


def _essential_steps(
    incoming: Dict[str, Any], options: EssentialFormOptions, stored: Dict[str, Any],
    limit_required: bool,
) -> List[Tuple[str, Callable[[], Optional[str]]]]:
    asked = asked_essential_keys(options)

    def share_email() -> Optional[str]:
        return _store_table_share_email(incoming, options, stored)

    def request() -> Optional[str]:
        given = incoming.get(REQUEST_KEY) if REQUEST_KEY in asked else None
        stored[REQUEST_KEY] = str(given).strip() if given is not None else ""
        return UsageLimits.answer_refusal(REQUEST_LABEL, stored[REQUEST_KEY])

    return [
        (FULL_NAME_KEY, lambda: _validate_full_name(incoming, stored)),
        (PREFERRED_NAME_KEY, lambda: _store_preferred_name(incoming, stored)),
        (BUSINESS_NAME_KEY, lambda: _store_business_name(incoming, stored)),
        (AVAILABLE_DATES_KEY, lambda: _validate_accepted_subset(
            incoming, AVAILABLE_DATES_KEY, AVAILABLE_DATES_LABEL, "date", options.dates, stored,
        )),
        (MAX_DATES_KEY, lambda: _validate_max_dates(incoming, options, stored, limit_required)),
        (TIER_PREFERENCE_KEY, lambda: _validate_tiers_per_date(incoming, options, stored)),
        (TABLE_CHOICE_KEY, lambda: _validate_table_choice(incoming, options, stored)),
        (TABLE_SHARE_EMAIL_KEY, share_email),
        (SECTION_RANKING_KEY, lambda: _validate_ranking(
            incoming, SECTION_RANKING_KEY, SECTION_RANKING_LABEL,
            options.sections if SECTION_RANKING_KEY in asked else [], stored,
        )),
        (TABLE_TYPE_RANKING_KEY, lambda: _validate_ranking(
            incoming, TABLE_TYPE_RANKING_KEY, TABLE_TYPE_RANKING_LABEL,
            options.table_types if TABLE_TYPE_RANKING_KEY in asked else [], stored,
        )),
        (REQUEST_KEY, request),
    ]


def _validate_full_name(incoming: Dict[str, Any], stored: Dict[str, Any]) -> Optional[str]:
    raw = incoming.get(FULL_NAME_KEY)
    value = str(raw).strip() if raw is not None else ""
    if not value:
        return f"'{FULL_NAME_LABEL}' is required."
    stored[FULL_NAME_KEY] = value
    return UsageLimits.answer_refusal(FULL_NAME_LABEL, value)


def _store_preferred_name(incoming: Dict[str, Any], stored: Dict[str, Any]) -> Optional[str]:
    preferred = incoming.get(PREFERRED_NAME_KEY)
    stored[PREFERRED_NAME_KEY] = str(preferred).strip() if preferred is not None else ""
    return UsageLimits.answer_refusal(PREFERRED_NAME_LABEL, stored[PREFERRED_NAME_KEY])


def _store_business_name(incoming: Dict[str, Any], stored: Dict[str, Any]) -> Optional[str]:
    given = given_business_name(incoming.get(BUSINESS_NAME_KEY))
    if given:
        stored[BUSINESS_NAME_KEY] = given
    return UsageLimits.answer_refusal(BUSINESS_NAME_LABEL, given)


def given_business_name(answer: Any) -> str:
    given = business_name({BUSINESS_NAME_KEY: answer})
    return "" if given.lower() in NONE_WORDS else given


def _validate_tiers_per_date(
    incoming: Dict[str, Any], options: EssentialFormOptions, stored: Dict[str, Any],
) -> Optional[str]:
    if not options.tiers:
        stored[TIER_PREFERENCE_KEY] = {}
        return None

    available = list(stored.get(AVAILABLE_DATES_KEY) or [])
    raw = incoming.get(TIER_PREFERENCE_KEY)

    if not isinstance(raw, dict):
        return (
            f"'{TIER_PREFERENCE_LABEL}' is required. For each day, choose the tiers you would be "
            "considered for, or mark that day as one you cannot attend."
        )

    per_date: Dict[str, List[str]] = {}
    for date in available:
        given = raw.get(date)
        if not isinstance(given, list) or not given:
            return (
                f"'{TIER_PREFERENCE_LABEL}' is missing for {date}. Choose at least one tier for "
                "that day, or mark it as one you cannot attend."
            )
        names = [str(name).strip() for name in given if str(name).strip()]
        if not names:
            return (
                f"'{TIER_PREFERENCE_LABEL}' is missing for {date}. Choose at least one tier for "
                "that day, or mark it as one you cannot attend."
            )
        invalid = [name for name in names if name not in options.tiers]
        if invalid:
            return (
                f"'{TIER_PREFERENCE_LABEL}' for {date} contains a tier this market does not "
                f"offer: {invalid[0]}"
            )
        if len(set(names)) != len(names):
            return f"'{TIER_PREFERENCE_LABEL}' repeats a tier for {date}."
        per_date[date] = [tier for tier in options.tiers if tier in set(names)]

    extra = [date for date in raw if date not in available and _unique_names(raw.get(date))]
    if extra:
        return (
            f"'{TIER_PREFERENCE_LABEL}' names tiers for {', '.join(sorted(extra))}, which is not "
            "among the dates you said you are available."
        )

    stored[TIER_PREFERENCE_KEY] = per_date
    return None


def _validate_accepted_subset(
    incoming: Dict[str, Any],
    key: str,
    label: str,
    noun: str,
    offered: List[str],
    stored: Dict[str, Any],
) -> Optional[str]:
    if not offered:
        stored[key] = []
        return None

    raw = incoming.get(key)
    if raw is None or raw == []:
        return f"'{label}' is required. Select at least one {noun}."
    if not isinstance(raw, list):
        return f"'{label}' requires one or more of the offered {noun}s."

    chosen = [str(value).strip() for value in raw]
    for value in chosen:
        if value not in offered:
            return f"'{label}' contains a {noun} this market does not offer: {value}"
    if len(set(chosen)) != len(chosen):
        return f"'{label}' repeats a {noun}."

    stored[key] = [value for value in offered if value in chosen]
    return None


def _validate_max_dates(
    incoming: Dict[str, Any], options: EssentialFormOptions, stored: Dict[str, Any],
    required: bool = True,
) -> Optional[str]:
    if not options.dates:
        stored[MAX_DATES_KEY] = None
        return None

    raw = incoming.get(MAX_DATES_KEY)
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        if not required:
            stored[MAX_DATES_KEY] = None
            return None
        return f"'{MAX_DATES_LABEL}' is required."

    if isinstance(raw, bool):
        return f"'{MAX_DATES_LABEL}' must be a whole number."
    if isinstance(raw, int):
        value = raw
    elif isinstance(raw, str):
        try:
            value = int(raw.strip())
        except ValueError:
            return f"'{MAX_DATES_LABEL}' must be a whole number."
    elif isinstance(raw, float) and raw.is_integer():
        value = int(raw)
    else:
        return f"'{MAX_DATES_LABEL}' must be a whole number."

    if value < 1:
        return f"'{MAX_DATES_LABEL}' must be at least 1."
    if value > len(options.dates):
        return (
            f"'{MAX_DATES_LABEL}' cannot exceed the {len(options.dates)} date(s) "
            f"this market offers."
        )

    stored[MAX_DATES_KEY] = value
    return None


def _validate_table_choice(
    incoming: Dict[str, Any], options: EssentialFormOptions, stored: Dict[str, Any],
) -> Optional[str]:
    if not options.dates:
        stored[TABLE_CHOICE_KEY] = None
        return None

    raw = incoming.get(TABLE_CHOICE_KEY)
    value = str(raw).strip().lower() if raw is not None else ""
    if not value:
        return f"'{TABLE_CHOICE_LABEL}' is required."
    if value not in TABLE_CHOICES:
        return (
            f"'{TABLE_CHOICE_LABEL}' must be one of: {', '.join(TABLE_CHOICES)}."
        )

    stored[TABLE_CHOICE_KEY] = value
    return None


def _store_table_share_email(
    incoming: Dict[str, Any], options: EssentialFormOptions, stored: Dict[str, Any],
) -> Optional[str]:
    stored.update(table_share_answers(incoming.get(TABLE_SHARE_EMAIL_KEY) if options.dates else None))
    return UsageLimits.answer_refusal(TABLE_SHARE_EMAIL_LABEL, stored[TABLE_SHARE_ANSWER_KEY])


def table_share_answers(raw: Any) -> Dict[str, Any]:
    answer = str(raw).strip() if raw is not None else ""
    addresses = partner_addresses(answer)
    return {
        TABLE_SHARE_EMAIL_KEY: addresses[0] if addresses else "",
        TABLE_SHARE_ALSO_KEY: addresses[1:],
        TABLE_SHARE_ANSWER_KEY: answer,
    }


def answered_table_share(form_data: Dict[str, Any]) -> bool:
    words = form_data.get(TABLE_SHARE_ANSWER_KEY, form_data.get(TABLE_SHARE_EMAIL_KEY))
    return bool(str(words or "").strip())


_ADDRESS_IN_TEXT = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")


def partner_addresses(answer: Any) -> List[str]:
    found: List[str] = []
    for match in _ADDRESS_IN_TEXT.findall(str(answer or "")):
        if match.lower() not in found:
            found.append(match.lower())
    return found


def _validate_ranking(
    incoming: Dict[str, Any],
    key: str,
    label: str,
    offered: List[str],
    stored: Dict[str, Any],
) -> Optional[str]:
    if not asks_ranking(offered):
        stored[key] = []
        return None

    raw = incoming.get(key)
    if raw is None or raw == []:
        return f"'{label}' is required. Rank every option, best first."
    if not isinstance(raw, list):
        return f"'{label}' must be an ordered list of the offered options."

    ranked = [str(value).strip() for value in raw]
    for value in ranked:
        if value not in offered:
            return f"'{label}' contains an option this market does not offer: {value}"
    if len(set(ranked)) != len(ranked):
        return f"'{label}' repeats an option."
    if len(ranked) != len(offered):
        missing = [value for value in offered if value not in ranked]
        return f"'{label}' must rank every option. Missing: {', '.join(missing)}"

    stored[key] = ranked
    return None
