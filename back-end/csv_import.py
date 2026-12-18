import csv
import io
import logging
import re
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, NamedTuple, Optional, Sequence, Set, Tuple

import api.applications as ApplicationsApi
import api.market_actions as Actions
import application_status as ReviewState
import rejection_rules as RejectionRules
import essential_fields as EssentialFields
from application_write import (
    ANSWER_TRIES, ANSWERS_MOVED, answer_errors, record_application_answers, validated_form_data,
)
from datatypes import (
    SUBMITTED_AT_RULE_TARGET,
    ApplicationOrigin,
    ApplicationStatus,
    ImportMapping,
    MappingAuthor,
    IntakeMode,
    MarketPhase,
    intake_mode_from_market_document,
    phase_from_market_document,
)
from market_documents import market_doc_field, market_doc_key, market_from_document
from market_write import write_market
import usage_limits as UsageLimits
import vendor_notes as VendorNotes

logger = logging.getLogger(__name__)

IMPORT_PHASES = (MarketPhase.DRAFT, MarketPhase.APPLICATIONS)


def import_refusal(market_doc: Dict[str, Any]) -> Optional[str]:
    if intake_mode_from_market_document(market_doc) is IntakeMode.FORM:
        return (
            "This market takes applications on its own page, so nothing is imported into it."
        )
    phase = phase_from_market_document(market_doc)
    if phase not in IMPORT_PHASES:
        return (
            f"This market is in the {phase.value.replace('_', ' ')} phase, past review, so it takes "
            "no more applications and nothing more can be imported."
        )
    blockers = first_import_blockers(market_doc)
    if blockers:
        return " ".join(blocker.message for blocker in blockers)
    return None


def first_import_blockers(market_doc: Dict[str, Any]) -> List[Any]:
    if phase_from_market_document(market_doc) is not MarketPhase.DRAFT:
        return []
    from guards import ResponsesImportedGuard, evaluate_transition

    return evaluate_transition(
        market_from_document(market_doc), MarketPhase.APPLICATIONS.value, None,
        leaving_out=(ResponsesImportedGuard.id,),
    )


FIRST_IMPORT_MOVES_UNASKED = (
    "a Google Form market's first import is its way into Review: the import's row let the request "
    "in, and the move is judged as every move is")


def enter_review(market_id: str, by: Optional[str]) -> str:
    import api.market_actions as Actions
    import api.markets as MarketsApi
    import history as History

    context = MarketsApi.load_market_context(market_id)
    if context is None or context.market is None:
        return MarketPhase.DRAFT.value
    if context.market.phase is MarketPhase.DRAFT:
        blockers = MarketsApi.take_move(
            context, MarketPhase.APPLICATIONS.value,
            History.unasked(market_id, by, Actions.MOVE_PHASE, because=FIRST_IMPORT_MOVES_UNASKED))
        if not blockers:
            return MarketPhase.APPLICATIONS.value
    return context.market.phase.value


_SUBMITTED_AT_FORMATS = (
    "%m/%d/%Y %H:%M:%S",
    "%m/%d/%Y %I:%M:%S %p",
    "%m/%d/%Y %H:%M",
    "%m/%d/%Y %I:%M %p",
    "%m/%d/%Y",
    "%d/%m/%Y %H:%M:%S",
    "%Y/%m/%d %H:%M:%S",
)


def normalized_submitted_at(raw: Any) -> Optional[str]:
    if raw is None:
        return None
    text = str(raw).strip()
    if not text:
        return None

    try:
        datetime.fromisoformat(text.replace("Z", "+00:00"))
        return text
    except ValueError:
        pass

    for fmt in _SUBMITTED_AT_FORMATS:
        try:
            return datetime.strptime(text, fmt).isoformat()
        except ValueError:
            continue

    raise ValueError(
        f"{text!r} is not a date and time this import can read. "
        "Expected something like 9/12/2025 18:22:56 or 2025-09-12T18:22:56."
    )


_UNREADABLE_TIMESTAMP = "\x00unreadable:"

SAMPLE_ROWS = 3

APPLICANT_EMAIL_TARGET = "applicant_email"
APPLICANT_EMAIL_LABEL = "Applicant email"

_EMAIL_ADDRESS = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")

SUBMITTED_AT_TARGET = "submitted_at"
SUBMITTED_AT_LABEL = "Submitted at"

SHEET_NOTE_TARGET = "sheet_note"
RESERVED_TARGETS = {
    APPLICANT_EMAIL_TARGET: "who applied",
    SUBMITTED_AT_TARGET: "when they applied",
    SHEET_NOTE_TARGET: "your sheet's note",
}
SHEET_NOTE_LABEL = "From your sheet (your own notes)"

_AUTO_DETECT = {
    "timestamp": SUBMITTED_AT_TARGET,
    "email address": APPLICANT_EMAIL_TARGET,
    "email": APPLICANT_EMAIL_TARGET,
}

_RANKING_ESSENTIALS = (
    EssentialFields.SECTION_RANKING_KEY,
    EssentialFields.TABLE_TYPE_RANKING_KEY,
)

_MULTI_VALUE_ESSENTIALS = (
    EssentialFields.AVAILABLE_DATES_KEY,
    EssentialFields.TIER_PREFERENCE_KEY,
    EssentialFields.SECTION_RANKING_KEY,
    EssentialFields.TABLE_TYPE_RANKING_KEY,
)


def collapse_header(header: Any) -> str:
    return " ".join(str(header).split())


GRID_HEADER = re.compile(r"^(?P<stem>.+?)\s*\[(?P<option>.+)\]$", re.DOTALL)


class ColumnGroup:
    def __init__(self, stem: str, columns: List[int], options: List[str]):
        self.stem = stem
        self.columns = columns
        self.options = options

    def payload(self) -> Dict[str, Any]:
        return {"stem": self.stem, "columns": self.columns, "options": self.options}


def column_groups(headers: Sequence[str]) -> List[ColumnGroup]:
    order: List[str] = []
    found: Dict[str, ColumnGroup] = {}
    for index, header in enumerate(headers):
        match = GRID_HEADER.match(str(header).strip())
        if not match:
            continue
        stem = collapse_header(match.group("stem"))
        option = collapse_header(match.group("option"))
        if stem not in found:
            found[stem] = ColumnGroup(stem, [], [])
            order.append(stem)
        found[stem].columns.append(index)
        found[stem].options.append(option)
    return [found[stem] for stem in order if len(found[stem].columns) > 1]


def normalize_value(value: str) -> str:
    return " ".join(str(value).strip().lower().split())


class ImportTarget:
    def __init__(self, key: str, label: str, required: bool, kind: str):
        self.key = key
        self.label = label
        self.required = required
        self.kind = kind

    def payload(self) -> Dict[str, Any]:
        return {
            "key": self.key, "label": self.label,
            "required": self.required, "kind": self.kind,
        }


_OPTIONAL_AT_IMPORT = frozenset({EssentialFields.MAX_DATES_KEY})


def import_targets(market_doc: Dict[str, Any]) -> List[ImportTarget]:
    options = EssentialFields.effective_essential_options(market_doc)
    asked = EssentialFields.asked_essential_keys(options)

    targets = [
        ImportTarget(APPLICANT_EMAIL_TARGET, APPLICANT_EMAIL_LABEL, True, "identity"),
        ImportTarget(SUBMITTED_AT_TARGET, SUBMITTED_AT_LABEL, False, "meta"),
        ImportTarget(SHEET_NOTE_TARGET, SHEET_NOTE_LABEL, False, "meta"),
    ]
    targets += [
        ImportTarget(
            key, label,
            key in EssentialFields.REQUIRED_ESSENTIAL_KEYS and key not in _OPTIONAL_AT_IMPORT,
            "essential",
        )
        for key, label in EssentialFields.ESSENTIAL_QUESTIONS
        if key in asked
    ]

    form = market_doc_field(market_doc, "application_form") or {}
    for field in form.get("fields") or []:
        key = field.get("key")
        if not key:
            continue
        targets.append(ImportTarget(
            key, field.get("label") or key, bool(field.get("required")), "custom",
        ))
    return targets


def offered_values(
    target: "ImportTarget",
    options: Any,
    field: Optional[Dict[str, Any]],
) -> Optional[List[str]]:
    if target.key == EssentialFields.AVAILABLE_DATES_KEY:
        return list(options.dates)
    if target.key == EssentialFields.TIER_PREFERENCE_KEY:
        return list(options.tiers)
    if target.key == EssentialFields.SECTION_RANKING_KEY:
        return list(options.sections)
    if target.key == EssentialFields.TABLE_TYPE_RANKING_KEY:
        return list(options.table_types)
    if target.key == EssentialFields.TABLE_CHOICE_KEY:
        return EssentialFields.table_choice_labels()
    if target.kind == "custom" and field and field.get("type") in ("select", "multi_select"):
        return list(field.get("options") or [])
    return None


def resolve_value(
    raw: str, offered: List[str], resolutions: Dict[str, Optional[str]],
    recognise: Optional[Callable[[str], Optional[str]]] = None,
) -> Tuple[Optional[str], bool]:
    text = str(raw).strip()
    if not text:
        return None, True

    normalized = normalize_value(text)
    for candidate in offered:
        if normalize_value(candidate) == normalized:
            return candidate, True

    recognised = recognise(text) if recognise else None
    if recognised is not None:
        return recognised, True

    if text in resolutions:
        return resolutions[text], True
    for key, value in resolutions.items():
        if normalize_value(key) == normalized:
            return value, True
    return None, False


NOT_A_CSV_EXPORT = (
    "This file does not look like a CSV export. "
    "Download the responses again from Google Forms as .csv."
)

_UNPRINTABLE_CODES = frozenset(
    list(range(0x00, 0x09))
    + [0x0B, 0x0C]
    + list(range(0x0E, 0x20))
    + list(range(0x7F, 0xA0))
    + [0xFFFD]
)


def _not_csv_text(csv_content: str) -> bool:
    header = csv_content.split("\n", 1)[0]
    return "\x00" in csv_content or any(ord(ch) in _UNPRINTABLE_CODES for ch in header)


def parse_csv(csv_content: str) -> Tuple[Optional[str], List[str], List[List[str]]]:
    if _not_csv_text(csv_content):
        return NOT_A_CSV_EXPORT, [], []
    try:
        parsed = list(csv.reader(io.StringIO(csv_content)))
    except csv.Error as exc:
        logger.warning("A CSV could not be parsed: %s", exc)
        return "That file could not be read as CSV.", [], []
    if not parsed:
        return "That file is empty.", [], []

    headers = [str(cell).strip() for cell in parsed[0]]
    if not any(headers):
        return "The first row of the file is empty, so there are no columns to map.", [], []

    rows = [row for row in parsed[1:] if row]
    ragged = [
        (line, len(row)) for line, row in enumerate(rows, start=2)
        if len(row) < len(headers) or any(cell.strip() for cell in row[len(headers):])
    ]
    if ragged:
        line, cells = ragged[0]
        more = f" (and {len(ragged) - 1} more)" if len(ragged) > 1 else ""
        return (
            f"Row {line}{more} has {cells} cells where the header has {len(headers)}, so its "
            "answers would land under the wrong questions. A heading or an answer with a comma in "
            "it has probably lost its quotes: download the responses from Google Sheets again "
            "rather than editing the file by hand.", [], []
        )
    return None, headers, rows


def suggested_mapping(headers: List[str], targets: List[ImportTarget]) -> Dict[str, int]:
    target_keys = {target.key for target in targets}
    mapping: Dict[str, int] = {}
    for index, header in enumerate(headers):
        key = _AUTO_DETECT.get(header.strip().lower())
        if key and key in target_keys and key not in mapping:
            mapping[key] = index
    return mapping


_MAPPING_FIELDS = {"targets": "targets", "headers": "headers",
                   "resolutions": "resolutions", "saved_at": "savedAt", "made_by": "madeBy"}


def stored_mapping(market_doc: Dict[str, Any]) -> Dict[str, Any]:
    raw = market_doc_field(market_doc, "import_mapping")
    if not isinstance(raw, dict):
        return {}
    return {snake: raw.get(camel) for snake, camel in _MAPPING_FIELDS.items() if camel in raw}


def restore_mapping(
    headers: Sequence[str], saved: Dict[str, Any], targets: Sequence["ImportTarget"],
) -> Tuple[Dict[str, List[int]], List[Dict[str, Any]], List[str]]:
    positions: Dict[str, List[int]] = {}
    for index, header in enumerate(headers):
        positions.setdefault(collapse_header(header), []).append(index)

    known = {target.key for target in targets}
    restored: Dict[str, List[int]] = {}
    unresolved: List[Dict[str, Any]] = []
    used: List[str] = []

    for key, saved_headers in (saved.get("targets") or {}).items():
        if key not in known:
            continue
        wanted = [collapse_header(header) for header in saved_headers or []]
        indexes: List[int] = []
        missing: List[str] = []
        taken: Dict[str, int] = {}
        for header in wanted:
            available = positions.get(header, [])
            offset = taken.get(header, 0)
            if offset < len(available):
                indexes.append(available[offset])
                taken[header] = offset + 1
            else:
                missing.append(header)
        if missing:
            unresolved.append({"target": key, "missingHeaders": missing})
            continue
        restored[key] = indexes
        used.extend(wanted)

    previous = {collapse_header(header) for header in saved.get("headers") or []}
    new_headers = [
        collapse_header(header) for header in headers
        if previous and collapse_header(header) not in previous
    ]
    return restored, unresolved, new_headers


def orders_by_submitted_at(market_doc: Dict[str, Any]) -> bool:
    setup = market_doc_field(market_doc, "setup_object") or {}
    return any(
        (rule or {}).get("target") == SUBMITTED_AT_RULE_TARGET
        for rule in setup.get("priority") or []
    )


def comma_bearing_targets(market_doc: Dict[str, Any]) -> List[str]:
    options = EssentialFields.effective_essential_options(market_doc)
    form = market_doc_field(market_doc, "application_form") or {}
    fields_by_key = {f.get("key"): f for f in form.get("fields") or [] if f.get("key")}

    bearing = []
    for target in import_targets(market_doc):
        if target.key not in _MULTI_VALUE_ESSENTIALS and not (
            target.kind == "custom"
            and (fields_by_key.get(target.key) or {}).get("type") == "multi_select"
        ):
            continue
        offered = offered_values(target, options, fields_by_key.get(target.key)) or []
        names = {normalize_value(label) for label in offered}
        if any(
            ", " in str(label)
            and all(normalize_value(piece) in names for piece in str(label).split(", "))
            for label in offered
        ):
            bearing.append(target.key)
    return bearing


def inspect(market_doc: Dict[str, Any], csv_content: str, sample_rows: int = 3) -> Tuple[Dict[str, Any], int]:
    error, headers, rows = parse_csv(csv_content)
    if error:
        return {"error": error}, 400

    targets = import_targets(market_doc)
    samples = [
        [row[index] if index < len(row) else "" for row in rows[:sample_rows]]
        for index in range(len(headers))
    ]
    saved = stored_mapping(market_doc)
    restored, unresolved, new_headers = restore_mapping(headers, saved, targets)

    return {
        "headers": headers,
        "sampleValues": samples,
        "rowCount": len(rows),
        "targets": [target.payload() for target in targets],
        "groups": [group.payload() for group in column_groups(headers)],
        "suggestedMapping": suggested_mapping(headers, targets),
        "restoredMapping": restored,
        "restoredResolutions": saved.get("resolutions") or {},
        "restoredTargetsMissingColumns": unresolved,
        "newHeaders": new_headers,
        "hasSavedMapping": bool(saved.get("targets")),
        "savedMappingFrom": saved.get("made_by") or MappingAuthor.IMPORT.value,
        "ordersBySubmittedAt": orders_by_submitted_at(market_doc),
        "commaBearingTargets": comma_bearing_targets(market_doc),
    }, 200


WEEKDAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
            "mon", "tue", "wed", "thu", "fri", "sat", "sun")
MONTHS = {month: number for number, month in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}
WEEKDAY_NUMBER = {day: number for number, day in enumerate(
    ["mon", "tue", "wed", "thu", "fri", "sat", "sun"])}
DATE_TEXT = re.compile(
    r"^(?:(?P<weekday>[a-z]+),?\s+)?(?P<month>[a-z]+)\.?\s+(?P<day>\d{1,2})(?:st|nd|rd|th)?"
    r"(?:,?\s+(?P<year>\d{4}))?$",
    re.IGNORECASE)
NONE_WORDS = EssentialFields.NONE_WORDS


def parse_date(text: str) -> Optional[Tuple[int, int, Optional[int]]]:
    parts = _date_parts(text)
    return parts[:3] if parts else None


def _date_parts(text: str) -> Optional[Tuple[int, int, Optional[int], Optional[int]]]:
    match = DATE_TEXT.match(str(text).strip())
    if not match or match.group("month")[:3].lower() not in MONTHS:
        return None
    weekday = (match.group("weekday") or "")[:3].lower()
    year = match.group("year")
    return (MONTHS[match.group("month")[:3].lower()], int(match.group("day")),
            WEEKDAY_NUMBER.get(weekday), int(year) if year else None)


def plan_date_named(text: str, plan_dates: Sequence[str]) -> Optional[str]:
    parts = _date_parts(text)
    if not parts:
        return None
    month, day, weekday, year = parts
    named = []
    for iso in plan_dates:
        try:
            when = datetime.strptime(str(iso), "%Y-%m-%d")
        except ValueError:
            continue
        if (when.month, when.day) != (month, day):
            continue
        if year is not None and when.year != year:
            continue
        if weekday is not None and when.weekday() != weekday:
            continue
        named.append(str(iso))
    return named[0] if len(named) == 1 else None


_DAY_OF_MONTH = re.compile(r"^\s*(\d|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)",
                           re.IGNORECASE)


_COMMA = re.compile(r",\s*")


def _comma_spaced(text: str) -> str:
    return normalize_value(_COMMA.sub(", ", str(text)))


def split_options(value: str, known: Sequence[str] = ()) -> List[str]:
    pieces = [piece.strip() for piece in _COMMA.split(str(value))]
    whole = {_comma_spaced(option) for option in known if "," in str(option)}
    longest = max((len(_COMMA.split(str(option))) for option in known if "," in str(option)),
                  default=1)

    parts: List[str] = []
    current: List[str] = []
    depth = 0
    i = 0
    while i < len(pieces):
        if not current and whole:
            for j in range(min(len(pieces), i + longest), i + 1, -1):
                if _comma_spaced(", ".join(pieces[i:j])) in whole:
                    parts.append(", ".join(pieces[i:j]).strip())
                    i = j
                    break
            else:
                j = 0
            if j:
                continue
        piece = pieces[i]
        i += 1
        current.append(piece)
        depth += piece.count("(") - piece.count(")")
        followed_by_day = i < len(pieces) and _DAY_OF_MONTH.match(pieces[i])
        if depth > 0 or (piece.strip().lower() in WEEKDAYS and followed_by_day):
            continue
        parts.append(", ".join(current).strip())
        current = []
        depth = 0
    if current:
        parts.append(", ".join(current).strip())
    return [part for part in parts if part]


def _split_multi(raw: str, known: Sequence[str] = ()) -> List[str]:
    return split_options(raw, known)


def _grid_option(header: str) -> str:
    match = GRID_HEADER.match(str(header).strip())
    return match.group("option").strip() if match else str(header).strip()


def _rank_key(value: str) -> Any:
    text = str(value).strip()
    digits = re.match(r"^(\d+)", text)
    return (0, int(digits.group(1)), "") if digits else (1, 0, text.lower())


def _grid_values(
    target: ImportTarget, headers: Sequence[str], row: Sequence[str], columns: Sequence[int],
) -> List[str]:
    selected = [
        (index, _grid_option(headers[index]), str(row[index]).strip() if index < len(row) else "")
        for index in columns
    ]
    chosen = [entry for entry in selected if entry[2]]
    if target.key in _RANKING_ESSENTIALS:
        chosen.sort(key=lambda entry: (_rank_key(entry[2]), columns.index(entry[0])))
    return [option for _index, option, _value in chosen]


def _whole_number_text(text: str) -> str:
    match = re.match(r"^\s*(\d+)\s*[a-zA-Z]*\s*$", text)
    return match.group(1) if match else text


def _tier_grid(
    headers: Sequence[str], row: Sequence[str], columns: Sequence[int], known: Sequence[str] = (),
) -> Dict[str, List[str]]:
    per_date: Dict[str, List[str]] = {}
    for index in columns:
        date = _grid_option(headers[index])
        cell = str(row[index]).strip() if index < len(row) else ""
        tiers = [name for name in _split_multi(cell, known) if name.lower() not in NONE_WORDS]
        if tiers:
            per_date[date] = tiers
    return per_date


_FULL_TABLE_WORDS = re.compile(r"\b(full|whole|entire)\b")
_HALF_TABLE_WORDS = re.compile(r"\bhalf\b")
_EITHER_TABLE_WORDS = re.compile(
    r"\b(either|both|whichever|no preference|don'?t mind|doesn'?t matter)\b",
)


def _table_choice_in_words(text: str) -> Optional[str]:
    lowered = text.casefold().replace("’", "'")
    full = bool(_FULL_TABLE_WORDS.search(lowered))
    half = bool(_HALF_TABLE_WORDS.search(lowered))
    if _EITHER_TABLE_WORDS.search(lowered) or (full and half):
        return EssentialFields.TABLE_CHOICE_EITHER
    if full:
        return EssentialFields.TABLE_CHOICE_FULL
    if half:
        return EssentialFields.TABLE_CHOICE_HALF
    return None


UNTICKED = {"false", "no", "n", "0", "unchecked", "off"}


def _coerce(
    target: ImportTarget, raw: str, field: Optional[Dict[str, Any]], known: Sequence[str] = (),
) -> Any:
    text = str(raw or "").strip()
    if target.key == EssentialFields.TABLE_CHOICE_KEY:
        code = EssentialFields.table_choice_for_label(text) or _table_choice_in_words(text)
        return EssentialFields.TABLE_CHOICE_LABELS[code] if code else text
    if target.key in _MULTI_VALUE_ESSENTIALS:
        return _split_multi(text, known)
    if target.key == EssentialFields.MAX_DATES_KEY:
        return _whole_number_text(text)
    if target.kind == "custom" and field:
        field_type = field.get("type", "text")
        if field_type == "multi_select":
            return _split_multi(text, known)
        if field_type == "checkbox":
            return bool(text) and text.casefold() not in UNTICKED
        if field_type == "number":
            return text
    return text


def _raw_values(
    target: ImportTarget,
    headers: Sequence[str],
    row: Sequence[str],
    indexes: Sequence[int],
    field: Optional[Dict[str, Any]],
    known: Sequence[str] = (),
) -> Any:
    if len(indexes) > 1:
        if target.key == EssentialFields.TIER_PREFERENCE_KEY:
            return _tier_grid(headers, row, indexes, known)
        return _grid_values(target, headers, row, indexes)
    index = indexes[0]
    cell = row[index] if index < len(row) else ""
    return _coerce(target, cell, field, known)


def _known_values(
    target: ImportTarget, options: Any, field: Optional[Dict[str, Any]],
    resolutions: Dict[str, Optional[str]],
) -> List[str]:
    return [*(offered_values(target, options, field) or []), *resolutions]


def tiers_answer_dates(tier_columns: Sequence[Any]) -> bool:
    return len(tier_columns) > 1


def unserved_required(targets: Sequence[ImportTarget], resolved: Dict[str, Any]) -> List[ImportTarget]:
    satisfied = set(resolved)
    if tiers_answer_dates(resolved.get(EssentialFields.TIER_PREFERENCE_KEY) or []):
        satisfied.add(EssentialFields.AVAILABLE_DATES_KEY)
    return [t for t in targets if t.required and t.key not in satisfied]


def _matched_tiers_by_date(
    value: Any, options: Any, resolutions: Dict[str, Optional[str]],
) -> Tuple[Any, List[str], List[str]]:
    if not isinstance(value, dict):
        kept_tiers, unmatched_tiers = _matched(value, list(options.tiers or []), resolutions)
        return kept_tiers, [], unmatched_tiers

    dates = list(options.dates or [])
    kept: Dict[str, List[str]] = {}
    unmatched_dates: List[str] = []
    unmatched_tiers: List[str] = []
    for raw_date, raw_tiers in value.items():
        date, date_unmatched = _matched(raw_date, dates, resolutions, _date_reader(dates))
        tiers, tier_unmatched = _matched(list(raw_tiers or []), list(options.tiers or []), resolutions)
        unmatched_dates.extend(date_unmatched)
        unmatched_tiers.extend(tier_unmatched)
        if date and tiers:
            kept[date] = tiers
    return kept, unmatched_dates, unmatched_tiers


def _saved_decision(
    raw: Any, offered: Sequence[str], resolutions: Dict[str, Optional[str]],
    recognise: Optional[Callable[[str], Optional[str]]] = None,
) -> Optional[str]:
    text = str(raw).strip()
    if not text:
        return None
    normalized = normalize_value(text)
    if any(normalize_value(candidate) == normalized for candidate in offered):
        return None
    if recognise and recognise(text) is not None:
        return None
    if text in resolutions:
        return text
    return next((key for key in resolutions if normalize_value(key) == normalized), None)


def _date_reader(dates: Sequence[str]) -> Callable[[str], Optional[str]]:
    return lambda text: plan_date_named(text, dates)


def _recogniser(key: str, options: Any) -> Optional[Callable[[str], Optional[str]]]:
    if key == EssentialFields.AVAILABLE_DATES_KEY:
        return _date_reader(list(options.dates or []))
    return None


def _matched(
    value: Any, offered: List[str], resolutions: Dict[str, Optional[str]],
    recognise: Optional[Callable[[str], Optional[str]]] = None,
) -> Tuple[Any, List[str]]:
    if isinstance(value, list):
        kept: List[str] = []
        unmatched: List[str] = []
        for item in value:
            resolved, known = resolve_value(item, offered, resolutions, recognise)
            if not known:
                unmatched.append(str(item).strip())
            elif resolved is not None and resolved not in kept:
                kept.append(resolved)
        return kept, unmatched

    resolved, known = resolve_value(value, offered, resolutions, recognise)
    if not known:
        return value, [str(value).strip()]
    return (resolved if resolved is not None else ""), []


def _stored_answer(key: str, value: Any) -> Any:
    if key != EssentialFields.TABLE_CHOICE_KEY or not isinstance(value, str):
        return value
    return EssentialFields.table_choice_for_label(value) or value


class _Row(NamedTuple):
    line: int
    email: str
    submitted_at: str
    form_data: Dict[str, Any]
    ignored: Tuple[str, ...] = ()


def _has_answer(value: Any) -> bool:
    if isinstance(value, list):
        return any(str(item).strip() for item in value)
    return bool(str(value or "").strip())


def _assembled_rows(
    market_doc: Dict[str, Any],
    headers: Sequence[str],
    rows: Sequence[Sequence[str]],
    resolved: Dict[str, List[int]],
    resolutions: Dict[str, Dict[str, Optional[str]]],
) -> List[_Row]:
    options = EssentialFields.effective_essential_options(market_doc)
    by_key = {t.key: t for t in import_targets(market_doc)}
    form = market_doc_field(market_doc, "application_form") or {}
    fields_by_key = {f.get("key"): f for f in form.get("fields") or [] if f.get("key")}

    assembled = []
    for offset, row in enumerate(rows):
        def cell(key: str) -> str:
            indexes = resolved.get(key)
            if not indexes:
                return ""
            index = indexes[0]
            return row[index] if index < len(row) else ""

        form_data: Dict[str, Any] = {}
        ignored: List[str] = []
        for key, indexes in resolved.items():
            if key in (APPLICANT_EMAIL_TARGET, SUBMITTED_AT_TARGET, SHEET_NOTE_TARGET):
                continue
            target = by_key.get(key)
            if target is None:
                continue
            field = fields_by_key.get(key)
            known = _known_values(target, options, field, resolutions.get(key, {}))
            value = _raw_values(target, headers, row, indexes, field, known)
            if key == EssentialFields.TIER_PREFERENCE_KEY and isinstance(value, dict):
                value, _days, _tiers = _matched_tiers_by_date(
                    value, options, resolutions.get(key, {}),
                )
            else:
                offered = offered_values(target, options, field)
                if offered is not None:
                    matched, unmatched = _matched(
                        value, offered, resolutions.get(key, {}), _recogniser(key, options),
                    )
                    if _has_answer(value) and not _has_answer(matched) and not unmatched:
                        ignored.append(target.label)
                    value = matched
            form_data[key] = _stored_answer(key, value)

        tiers, dates = EssentialFields.reconciled_dates_and_tiers(
            form_data.get(EssentialFields.TIER_PREFERENCE_KEY),
            form_data.get(EssentialFields.AVAILABLE_DATES_KEY),
        )
        if EssentialFields.TIER_PREFERENCE_KEY in form_data:
            form_data[EssentialFields.TIER_PREFERENCE_KEY] = tiers
        if dates or EssentialFields.AVAILABLE_DATES_KEY in form_data:
            form_data[EssentialFields.AVAILABLE_DATES_KEY] = dates

        raw_submitted = str(cell(SUBMITTED_AT_TARGET) or "").strip()
        try:
            submitted_at = normalized_submitted_at(raw_submitted) or ""
        except ValueError:
            submitted_at = _UNREADABLE_TIMESTAMP + raw_submitted

        assembled.append(_Row(
            offset + 2,
            str(cell(APPLICANT_EMAIL_TARGET) or "").strip().lower(),
            submitted_at,
            form_data,
            tuple(ignored),
        ))
    return assembled


def _submission_moment(submitted_at: str) -> Optional[datetime]:
    if not submitted_at or submitted_at.startswith(_UNREADABLE_TIMESTAMP):
        return None
    moment = datetime.fromisoformat(submitted_at.replace("Z", "+00:00"))
    if moment.tzinfo is not None:
        moment = moment.astimezone(timezone.utc).replace(tzinfo=None)
    return moment


def _latest_rows(assembled: Sequence[_Row]) -> Tuple[List[_Row], List[Dict[str, Any]]]:
    by_email: Dict[str, List[_Row]] = {}
    kept: List[_Row] = []
    for entry in assembled:
        if _EMAIL_ADDRESS.fullmatch(entry.email):
            by_email.setdefault(entry.email, []).append(entry)
        else:
            kept.append(entry)

    repeats: List[Dict[str, Any]] = []
    for email, entries in by_email.items():
        moments = [_submission_moment(entry.submitted_at) for entry in entries]
        if all(moment is not None for moment in moments):
            latest = max(zip(moments, entries), key=lambda pair: (pair[0], pair[1].line))[1]
        else:
            latest = max(entries, key=lambda entry: entry.line)

        submitted_at = latest.submitted_at
        dated = [(moment, entry.submitted_at) for moment, entry in zip(moments, entries)
                 if moment is not None]
        if dated and not submitted_at.startswith(_UNREADABLE_TIMESTAMP):
            submitted_at = min(dated)[1]
        kept.append(latest._replace(submitted_at=submitted_at))
        repeats.extend(
            {"row": entry.line, "email": email, "latestRow": latest.line}
            for entry in entries if entry is not latest
        )

    kept.sort(key=lambda entry: entry.line)
    repeats.sort(key=lambda repeat: repeat["row"])
    return kept, repeats


def left_out_at_start(
    market_doc: Dict[str, Any], resolutions: Dict[str, Dict[str, Optional[str]]],
) -> Set[str]:
    saved = stored_mapping(market_doc)
    if saved.get("made_by") != MappingAuthor.START:
        return set()
    started = saved.get("resolutions") or {}
    labels = {target.key: target.label for target in import_targets(market_doc)}
    return {
        labels[key] for key, choices in resolutions.items()
        if key in labels and all(
            key in started and value in started[key] and started[key][value] is None
            for value, choice in choices.items() if choice is None
        )
    }


def _row_faults(
    market_doc: Dict[str, Any], assembled: Sequence[_Row], left_out: Set[str] = frozenset(),
) -> List[Dict[str, Any]]:
    faults = []
    for line, email, submitted_at, form_data, ignored in assembled:
        if not email and not submitted_at and not any(map(_has_answer, form_data.values())):
            faults.append({"row": line, "email": "", "error": "Every column this import reads is empty."})
            continue
        problems = []
        shown_email = email
        if not email:
            problems.append("No email address.")
        elif not _EMAIL_ADDRESS.fullmatch(email):
            problems.append(f"{email!r} is not an email address.")
            shown_email = ""
        if submitted_at.startswith(_UNREADABLE_TIMESTAMP):
            raw = submitted_at[len(_UNREADABLE_TIMESTAMP):]
            problems.append(f"{raw!r} is not a date and time this import can read.")
        errors = answer_errors(market_doc, form_data, imported=True)
        for label in ignored:
            about = [error for error in errors if error.startswith(f"'{label}'")]
            if about:
                errors = [error for error in errors if error not in about]
                problems.append(
                    f"Every answer to '{label}' was left out when your form was started from "
                    "this file, and it is required." if label in left_out else
                    f"Every answer to '{label}' is one you chose to ignore, and it is required.")
        problems += errors
        if problems:
            faults.append({"row": line, "email": shown_email, "error": " ".join(problems)})
    return faults


def preview_values(
    market_doc: Dict[str, Any],
    csv_content: str,
    mapping: Dict[str, Any],
    resolutions: Optional[Dict[str, Dict[str, Optional[str]]]] = None,
    *,
    by: Optional[str] = None,
) -> Tuple[Dict[str, Any], int]:
    error, headers, rows = parse_csv(csv_content)
    if error:
        return {"error": error}, 400

    resolutions = resolutions or {}
    options = EssentialFields.effective_essential_options(market_doc)
    targets = {t.key: t for t in import_targets(market_doc)}
    form = market_doc_field(market_doc, "application_form") or {}
    fields_by_key = {f.get("key"): f for f in form.get("fields") or [] if f.get("key")}

    tally: Dict[Tuple[str, str], int] = {}
    order: List[Tuple[str, str]] = []
    offered_for: Dict[Tuple[str, str], List[str]] = {}
    decided_tally: Dict[Tuple[str, str], int] = {}
    decided_order: List[Tuple[str, str]] = []
    decided_offered: Dict[Tuple[str, str], List[str]] = {}
    for row in rows:
        for key, value in mapping.items():
            target = targets.get(key)
            if target is None:
                continue
            indexes = value if isinstance(value, list) else [value]
            if not all(isinstance(i, int) and 0 <= i < len(headers) for i in indexes):
                continue
            offered = offered_values(target, options, fields_by_key.get(key))
            if offered is None:
                continue
            known = _known_values(
                target, options, fields_by_key.get(key), resolutions.get(key, {}),
            )
            raw = _raw_values(target, headers, row, indexes, fields_by_key.get(key), known)
            saved = resolutions.get(key, {})
            if key == EssentialFields.TIER_PREFERENCE_KEY and isinstance(raw, dict):
                _kept, days, tiers = _matched_tiers_by_date(raw, options, saved)
                dates = list(options.dates or [])
                misses = [(item, dates) for item in days]
                misses += [(item, offered) for item in tiers]
                read = [(item, dates, _date_reader(dates)) for item in raw]
                read += [(item, offered, None) for tiers_of in raw.values() for item in tiers_of]
            else:
                _kept, unmatched = _matched(raw, offered, saved, _recogniser(key, options))
                misses = [(item, offered) for item in unmatched]
                read = [(item, offered, _recogniser(key, options))
                        for item in (raw if isinstance(raw, list) else [raw])]
            for item, choices in misses:
                slot = (key, item)
                if slot not in tally:
                    tally[slot] = 0
                    order.append(slot)
                    offered_for[slot] = choices
                tally[slot] += 1
            for item, choices, recognise in read:
                spoken = _saved_decision(item, choices, saved, recognise)
                if spoken is None:
                    continue
                slot = (key, spoken)
                if slot not in decided_tally:
                    decided_tally[slot] = 0
                    decided_order.append(slot)
                    decided_offered[slot] = choices
                decided_tally[slot] += 1

    unmatched_payload = [
        {
            "target": key,
            "targetLabel": targets[key].label,
            "value": item,
            "rows": tally[(key, item)],
            "offered": offered_for[(key, item)],
        }
        for key, item in order
    ]

    decided_payload = [
        {
            "target": key,
            "targetLabel": targets[key].label,
            "value": item,
            "rows": decided_tally[(key, item)],
            "offered": decided_offered[(key, item)],
            "choice": resolutions.get(key, {}).get(item),
        }
        for key, item in decided_order
    ]

    result: Dict[str, Any] = {
        "rowCount": len(rows),
        "unmatched": unmatched_payload,
        "decided": decided_payload,
        "validRows": 0,
        "failures": [],
        "repeats": [],
    }

    resolved = {
        key: (value if isinstance(value, list) else [value])
        for key, value in mapping.items()
        if isinstance(value, (int, list)) and not isinstance(value, bool)
    }
    unserved = unserved_required(list(targets.values()), resolved)
    if unmatched_payload or unserved:
        return result, 200

    applicants, repeats = _latest_rows(
        _assembled_rows(market_doc, headers, rows, resolved, resolutions),
    )
    failures = _row_faults(market_doc, applicants, left_out_at_start(market_doc, resolutions))
    result["failures"] = failures
    result["repeats"] = repeats
    result["validRows"] = len(applicants) - len(failures)
    refused = {failure["row"] for failure in failures}
    existing = _existing_by_email(market_doc.get("id", ""))
    left = _as_the_import_leaves_them(market_doc, applicants, refused, existing, by)
    result["rejected"], met_rows = _rule_rejections(left)
    result["keptVerdicts"] = _kept_verdicts(market_doc, left)
    judged = refused | met_rows
    result["samples"] = [
        {"row": line, "email": email, "formData": _answers_as_stored(market_doc, data)}
        for line, email, _submitted, data, _ignored in applicants
        if line not in judged
        and not (existing.get(email) and _unchanged(market_doc, existing[email], data))
    ][:SAMPLE_ROWS]
    result.update(
        _merge_shape(market_doc.get("id", ""), applicants, failures, existing, market_doc))
    return result, 200


class _Left(NamedTuple):
    line: int
    email: str
    data: Dict[str, Any]
    stored: Dict[str, Any]
    before: Optional[Dict[str, Any]]
    after: Dict[str, Any]
    met: Optional[Tuple[str, str]]
    newly_rejected: bool


def _overturns(by: Optional[str], market: Any) -> bool:
    import api.markets as MarketsApi

    return by is not None and MarketsApi.may_overturn(by, market)


def _as_the_import_leaves_them(
    market_doc: Dict[str, Any],
    applicants: Sequence[_Row],
    refused: Set[int],
    existing_by_email: Dict[str, Dict[str, Any]],
    by: Optional[str],
) -> List[_Left]:
    market = market_from_document(market_doc)
    book = RejectionRules.Rulebook(market)
    overturns: Optional[bool] = None
    left = []
    for line, email, _submitted, data, _ignored in applicants:
        stored = None if line in refused else _answers_as_stored(market_doc, data)
        if stored is None:
            continue
        existing = existing_by_email.get(email)
        if existing is None:
            after = {"status": ApplicationStatus.OPEN.value, "form_data": stored}
        else:
            after = {**_row_move(existing, stored).applied(existing), "form_data": stored}
        met = None
        newly_rejected = False
        if ReviewState.is_judgeable(after):
            met = book.rejecting(ApplicationsApi.effective_answers(after))
            by_rule = after.get("status") == ApplicationStatus.REVIEWER_REJECTED.value
            if met is None:
                if by_rule and not book.results_published:
                    if overturns is None:
                        overturns = _overturns(by, market)
                    if overturns:
                        after["status"] = ApplicationStatus.OPEN.value
            elif not (by_rule and (after.get("verdict_by") or {}).get("rule") == met[0]
                      and after.get("verdict_reason") == met[1]):
                after.update(status=ApplicationStatus.REVIEWER_REJECTED.value,
                             verdict_by={"kind": "rule", "rule": met[0]}, verdict_reason=met[1])
                newly_rejected = True
        left.append(_Left(line, email, data, stored, existing, after, met, newly_rejected))
    return left


def _rule_rejections(left: Sequence[_Left]) -> Tuple[List[Dict[str, Any]], Set[int]]:
    rejected = [
        {"row": row.line, "email": row.email, "formData": row.stored,
         "rule": row.met[0], "reason": row.met[1]}
        for row in left if row.met is not None and row.newly_rejected
    ]
    return rejected, {row.line for row in left if row.met is not None}


def _kept_verdicts(market_doc: Dict[str, Any], left: Sequence[_Left]) -> int:
    return sum(
        1 for row in left
        if row.before is not None and ReviewState.is_decided(row.before)
        and not _unchanged(market_doc, row.before, row.data)
        and not row.newly_rejected
        and row.after.get("status") == row.before.get("status")
    )


def _answers_as_stored(
    market_doc: Dict[str, Any], form_data: Dict[str, Any],
) -> Optional[Dict[str, Any]]:
    options = EssentialFields.effective_essential_options(market_doc)
    error, essential = EssentialFields.validated_essential_answers(
        form_data, options, limit_required=False,
    )
    form = market_doc_field(market_doc, "application_form") or {}
    custom_error, custom = validated_form_data(form_data, form.get("fields") or [])
    if error or custom_error:
        return None
    return {**custom, **essential}


_PREVIEWED = ReviewState.Arrival(None, Actions.IMPORT_APPLICATIONS.id)


def _row_move(existing: Dict[str, Any], stored: Dict[str, Any]) -> ReviewState.Move:
    moved = ReviewState.move(existing, ReviewState.AnswersChanged(
        ReviewState.Source.IMPORT, stored, _PREVIEWED))
    if not isinstance(moved, ReviewState.Move):
        raise ValueError("The review state refused a row's changed answers.")
    return moved


def _sends_back(
    market_doc: Dict[str, Any], existing: Optional[Dict[str, Any]], form_data: Dict[str, Any],
) -> bool:
    if not existing or _unchanged(market_doc, existing, form_data):
        return False
    stored = _answers_as_stored(market_doc, form_data)
    if stored is None:
        return False
    return ReviewState.returned_to_review(existing, _row_move(existing, stored))


def _unchanged(
    market_doc: Dict[str, Any], existing: Dict[str, Any], form_data: Dict[str, Any],
) -> bool:
    incoming = _answers_as_stored(market_doc, form_data)
    return incoming is not None and incoming == (existing.get("form_data") or {})


def _existing_by_email(market_id: str) -> Dict[str, Dict[str, Any]]:
    existing_by_email = {}
    for doc in ApplicationsApi.list_applications_for_market(market_id):
        address = str(doc.get("applicant_email") or "").strip().lower()
        if address:
            existing_by_email[address] = doc
    return existing_by_email


def _merge_shape(
    market_id: str,
    assembled: Sequence[_Row],
    failures: Sequence[Dict[str, Any]],
    existing_by_email: Dict[str, Dict[str, Any]],
    market_doc: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    skipped_lines = {failure["row"] for failure in failures}
    in_file = {
        row.email for row in assembled
        if row.email and row.line not in skipped_lines
    }

    existing_emails = set(existing_by_email)
    absent = sorted(existing_emails - in_file)

    returning = []
    unchanged = set()
    if market_doc is not None:
        for line, email, _submitted, data, _ignored in assembled:
            if not email or line in skipped_lines:
                continue
            existing = existing_by_email.get(email)
            if _sends_back(market_doc, existing, data):
                returning.append(email)
            if existing and _unchanged(market_doc, existing, data):
                unchanged.add(email)

    return {
        "newRows": len(in_file - existing_emails),
        "updatedRows": len((in_file & existing_emails) - unchanged),
        "unchangedRows": len(unchanged),
        "absentApplications": len(absent),
        "absentEmails": absent[:20],
        "returningToReview": len(returning),
        "returningEmails": sorted(returning)[:20],
    }


def import_counts(result: Dict[str, Any]) -> Dict[str, int]:
    return {
        "row_count": result["rowCount"],
        "created": result["created"],
        "updated": result["updated"],
        "unchanged": result["unchanged"],
        "skipped": result["skipped"],
        "returned_to_review": result["returnedToReview"],
        "rejected_by_rules": result["rejectedByRules"],
        "returned_by_rules": result["returnedByRules"],
    }


ROW_TRIES = ANSWER_TRIES
CHANGED_WHILE_IMPORTED = (
    "This application changed while the file was imported, so its row was left out. "
    "Import the file again to bring it in."
)


class _RowOutcome(NamedTuple):
    unchanged: bool = False
    created: bool = False
    returned: bool = False
    error: Optional[str] = None


def _write_row(
    markets_collection: Any, market_doc: Dict[str, Any], market_id: str, email: str,
    submitted_at: str, form_data: Dict[str, Any], arrival: ReviewState.Arrival,
) -> _RowOutcome:
    existing = ApplicationsApi.find_application_by_email(market_id, email)
    created_here = False
    for _attempt in range(ROW_TRIES):
        if existing and _unchanged(market_doc, existing, form_data):
            return _RowOutcome(unchanged=True)
        try:
            app_doc = existing or ReviewState.arrive(
                market_id, email, ApplicationOrigin.IMPORTED, submitted_at or None, arrival,
            ).model_dump()
        except ReviewState.MarketFull as full:
            return _RowOutcome(error=str(full))
        created_now = existing is None
        created_here = created_here or created_now

        row_error, _, returned = record_application_answers(
            markets_collection, market_doc, app_doc, form_data,
            source=ReviewState.Source.IMPORT, arrival=arrival, submitted_at=submitted_at or None,
        )
        if row_error == ANSWERS_MOVED:
            existing = ApplicationsApi.find_application_by_email(market_id, email)
            continue
        if row_error:
            if created_now:
                ApplicationsApi.delete_application(app_doc.get("id", ""))
            return _RowOutcome(error=row_error)
        return _RowOutcome(created=created_here, returned=returned)
    return _RowOutcome(error=CHANGED_WHILE_IMPORTED)


def import_applications(
    markets_collection: Any,
    market_doc: Dict[str, Any],
    csv_content: str,
    mapping: Dict[str, Any],
    resolutions: Optional[Dict[str, Dict[str, Optional[str]]]] = None,
    by: Optional[str] = None,
) -> Tuple[Dict[str, Any], int]:
    error, headers, rows = parse_csv(csv_content)
    if error:
        return {"error": error}, 400

    targets = import_targets(market_doc)
    by_key = {target.key: target for target in targets}

    unknown = [key for key in mapping if key not in by_key]
    if unknown:
        return {"error": f"Unknown mapping target(s): {', '.join(sorted(unknown))}."}, 400

    def _indexes(value: Any) -> Optional[List[int]]:
        if isinstance(value, bool):
            return None
        if isinstance(value, int):
            return [value]
        if isinstance(value, list) and value and all(
            isinstance(item, int) and not isinstance(item, bool) for item in value
        ):
            return list(value)
        return None

    resolved: Dict[str, List[int]] = {}
    malformed = []
    for key, value in mapping.items():
        indexes = _indexes(value)
        if indexes is None:
            malformed.append(key)
        else:
            resolved[key] = indexes
    if malformed:
        return {
            "error": f"Mapped column must be a column number: {', '.join(sorted(malformed))}.",
        }, 400

    out_of_range = [
        key for key, indexes in resolved.items()
        if any(index < 0 or index >= len(headers) for index in indexes)
    ]
    if out_of_range:
        return {
            "error": f"Mapped column is not in this file: {', '.join(sorted(out_of_range))}.",
        }, 400

    missing = [t.label for t in unserved_required(targets, resolved)]
    if missing:
        return {
            "error": "Every required question needs a column before anything can be imported. "
                     f"Still unmapped: {', '.join(missing)}.",
            "unmappedRequired": [t.key for t in unserved_required(targets, resolved)],
        }, 422

    resolutions = resolutions or {}
    market_id = market_doc.get("id", "")

    outstanding, _status = preview_values(market_doc, csv_content, mapping, resolutions)
    if outstanding.get("unmatched"):
        first = outstanding["unmatched"][0]
        return {
            "error": f"Some answers do not match this market yet, starting with "
                     f"'{first['value']}' under {first['targetLabel']}.",
            "unmatched": outstanding["unmatched"],
        }, 422

    created = 0
    updated = 0
    unchanged = 0
    returned_to_review = 0

    applicants, repeats = _latest_rows(
        _assembled_rows(market_doc, headers, rows, resolved, resolutions),
    )
    failures = _row_faults(market_doc, applicants, left_out_at_start(market_doc, resolutions))
    refused = {failure["row"] for failure in failures}
    arrival = ReviewState.Arrival(by, Actions.IMPORT_APPLICATIONS.id)

    existing_by_email = _existing_by_email(market_id)
    arriving = len({
        email for row_number, email, *_rest in applicants
        if row_number not in refused and email not in existing_by_email
    })
    over_the_limit = UsageLimits.import_refusal(
        lambda: ApplicationsApi.count_applications_for_market(market_id), arriving)
    if over_the_limit:
        return {"error": over_the_limit}, 400

    absent_before = _merge_shape(
        market_id, applicants, failures, existing_by_email, market_doc,
    )["absentApplications"]

    save_mapping(market_doc, headers, resolved, resolutions)

    for row_number, email, submitted_at, form_data, _ignored in applicants:
        if row_number in refused:
            continue

        outcome = _write_row(markets_collection, market_doc, market_id, email, submitted_at,
                             form_data, arrival)
        if outcome.error:
            failures.append({"row": row_number, "email": email, "error": outcome.error})
        elif outcome.unchanged:
            unchanged += 1
        else:
            returned_to_review += outcome.returned
            if outcome.created:
                created += 1
            else:
                updated += 1

    if SHEET_NOTE_TARGET in resolved:
        _replace_sheet_notes(market_id, rows, resolved, {
            email for line, email, *_rest in applicants if line not in refused
        })

    judged_market = market_from_document(market_doc)
    verdicts = RejectionRules.judge(
        RejectionRules.Rulebook(judged_market), market_id,
        overturns=_overturns(by, judged_market), arrival=arrival)

    phase = phase_from_market_document(market_doc).value
    if phase == MarketPhase.DRAFT.value:
        phase = enter_review(market_id, by)

    return {
        "created": created,
        "updated": updated,
        "unchanged": unchanged,
        "skipped": len(failures),
        "rowCount": len(rows),
        "failures": sorted(failures, key=lambda failure: failure["row"]),
        "repeats": repeats,
        "absentApplications": absent_before,
        "returnedToReview": returned_to_review,
        "rejectedByRules": verdicts.rejected,
        "returnedByRules": verdicts.returned,
        "phase": phase,
    }, 200


def _replace_sheet_notes(
    market_id: str, rows: Sequence[Sequence[str]], resolved: Dict[str, List[int]], imported: Set[str],
) -> None:
    email_at = resolved[APPLICANT_EMAIL_TARGET][0]
    note_at = resolved[SHEET_NOTE_TARGET][0]
    lines: Dict[str, str] = {}
    for row in rows:
        email = str(row[email_at] if email_at < len(row) else "").strip().lower()
        if email in imported:
            lines[email] = str(row[note_at] if note_at < len(row) else "").strip()
    VendorNotes.replace_sheet_notes(market_id, lines)


def save_mapping(
    market_doc: Dict[str, Any],
    headers: Sequence[str],
    resolved: Dict[str, List[int]],
    resolutions: Dict[str, Dict[str, Optional[str]]],
) -> None:
    key = market_doc_key("import_mapping")
    write_market(market_doc, {"$set": {key: mapping_payload(headers, resolved, resolutions)}},
                 holds=(key,))


def mapping_payload(
    headers: Sequence[str],
    resolved: Dict[str, List[int]],
    resolutions: Dict[str, Dict[str, Optional[str]]],
    made_by: MappingAuthor = MappingAuthor.IMPORT,
) -> Dict[str, Any]:
    mapping = ImportMapping(
        targets={
            key: [str(headers[index]).strip() for index in indexes if index < len(headers)]
            for key, indexes in resolved.items()
        },
        headers=[str(header).strip() for header in headers],
        resolutions=resolutions,
        saved_at=datetime.now(timezone.utc).isoformat(),
        made_by=made_by,
    )
    dumped = mapping.model_dump(mode="json")
    return {camel: dumped[snake] for snake, camel in _MAPPING_FIELDS.items()}
