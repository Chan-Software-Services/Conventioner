"""Importing vendors from the CSV a Google Form produced.

The organizer's form is not ours: its headers are whatever they typed, so nothing can be matched
by name. They map each column to the question it answers, and this module turns the result into
``Application`` records - the same records the public application form produces.

That sameness is the point, and it is why every row goes through
``application_write.record_application_answers`` rather than writing its own document. An imported
application and a form-submitted one are then the same kind of thing by construction, so the
solver reads one shape and the review view shows one behaviour.

One question does not always mean one column. A Google Forms CHECKBOX GRID exports one column per
option, its header carrying the question stem and the option in brackets; the same question asked
once exports as a single comma-separated column. Both mean the same thing, so both must import to
the same stored answer - which is why a mapping maps a target to one column OR to several.

Cell values are the organizer's own free text, so they rarely name the market's configuration
exactly: a form that said "Gold Tier" has to reach a tier called "Gold". Trivial differences -
surrounding space, capitalisation - are matched silently, because making someone audit those is
worse than useless. Everything left over is shown to them ONCE per distinct value, with the number
of rows it affects, and mapped by hand. The distinct values in a column are a small set, which is
what makes that cheap: three values to look at rather than two hundred rows.
"""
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

# Not a form answer: it identifies the applicant, so it lands on the document rather than in
# ``form_data``. Every import must map it - without it a row names nobody.
# Importing is how a Google Form market's vendors arrive (E38/F04/S01): its first import, in draft,
# is its way into Review, and it takes that move itself once the rows are written; in Review "Redo
# import" reads the whole responses file again, new rows and changed ones, while the review goes on.
# From assignment on the applicants are settled, so nothing more is imported.
IMPORT_PHASES = (MarketPhase.DRAFT, MarketPhase.APPLICATIONS)


def import_refusal(market_doc: Dict[str, Any]) -> Optional[str]:
    """Why this market cannot be imported into right now, or None.

    Intake is exactly one mode, so importing is the CSV path's in every phase (E31/F03/S04): a form
    market takes its applications on its own page. A draft's first import also waits on what would
    keep it from entering Review (``first_import_blockers``), said all at once in the guards' order
    (T205/F09), so the organizer fixes them in one trip; ``importRefusal`` in
    ``front-end/src/utils/importPhase.ts`` mirrors it.
    """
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
    """What would keep a draft's first import from taking it into Review: every guard on the move
    but the one the import itself satisfies by writing the rows. Empty once the market is in Review,
    where an import moves nothing. Judged before a row is read, so a refused first import has
    written nothing and leaves the market the draft it was."""
    if phase_from_market_document(market_doc) is not MarketPhase.DRAFT:
        return []
    from guards import ResponsesImportedGuard, evaluate_transition

    return evaluate_transition(
        market_from_document(market_doc), MarketPhase.APPLICATIONS.value, None,
        leaving_out=(ResponsesImportedGuard.id,),
    )


#: Why a first import's move into Review is recorded with no request asking the Move a phase row.
FIRST_IMPORT_MOVES_UNASKED = (
    "a Google Form market's first import is its way into Review: the import's row let the request "
    "in, and the move is judged as every move is")


def enter_review(market_id: str, by: Optional[str]) -> str:
    """Take a draft that now holds imported responses into Review, through the one judged move, and
    return the phase it is in. A market already past draft, or one the move refuses (no row was
    written, or its setup changed under the import), is left where it stands.

    The move is recorded under the Move a phase row, as ``by``, through the unasked door: the
    request asked the import's row, not that one (``FIRST_IMPORT_MOVES_UNASKED``)."""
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


# The shapes a form export actually writes a timestamp in. Google Forms emits the spreadsheet's
# locale, and a sheet exports unpadded, so a single-digit month or hour is the norm rather than the
# exception - which is exactly what made text ordering wrong.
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
    """A submission timestamp as ISO-8601, or None when the row carries none.

    Every reader of ``submitted_at`` compares the STORED value: the solver's priority rule through
    ``_as_magnitude``, and the organizer's review queue through a Mongo sort. Both were wrong on a
    form export, in the same way and for the same reason - ``9/27/2025 9:04:01`` is neither
    parseable by ``datetime.fromisoformat`` nor orderable as text against ``9/27/2025 23:49:25``.

    The public applicant form already writes ISO, so normalising here is not a new format: it is
    the CSV path agreeing with the path that was already right. Converting at read instead would
    leave two stored shapes alive for the life of the product and fix only the reader someone
    remembered to teach.

    Raises ``ValueError`` on a value that is not a time at all. Refusing is deliberate: scoring an
    unreadable timestamp as ``math.inf`` alongside everybody else is how this stayed invisible.
    """
    if raw is None:
        return None
    text = str(raw).strip()
    if not text:
        return None

    try:
        # Already ISO - the public form's shape. Returned untouched so a round-trip is a no-op.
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


# A row whose mapped timestamp will not parse. Prefixed rather than dropped, so the refusal can
# quote what the organizer actually typed.
_UNREADABLE_TIMESTAMP = "\x00unreadable:"

# How many rows the preview shows as they will be imported.
SAMPLE_ROWS = 3

APPLICANT_EMAIL_TARGET = "applicant_email"
APPLICANT_EMAIL_LABEL = "Applicant email"

# Something either side of a single @, and a dot in the domain. Deliberately loose: the point is to
# refuse what is plainly not an address - a name, or a timestamp from a row whose cells shifted -
# because every vendor-facing flow keys on it, not to second-guess one a mail server would accept.
_EMAIL_ADDRESS = re.compile(r"[^@\s]+@[^@\s]+\.[^@\s]+")

# Also not a form answer. Google Forms emits it as the first column of every export, and a
# priority rule ordering by submission time reads it. Optional: a market with no time-based
# priority does not need it, and warning beats blocking.
SUBMITTED_AT_TARGET = "submitted_at"
SUBMITTED_AT_LABEL = "Submitted at"

# Nor this: a column of the organizer's OWN notes, kept beside the responses in their spreadsheet
# (E31/F04/S03). It becomes the vendor's "From your sheet" line (``vendor_notes``), which each
# import replaces and which never touches the note written in the app - and never an answer, since
# the vendor did not write it.
SHEET_NOTE_TARGET = "sheet_note"
# The targets that are not questions, with what the import reads each as: no question's key may be
# one, or the mapping would hold one column under two meanings (E38/F02).
RESERVED_TARGETS = {
    APPLICANT_EMAIL_TARGET: "who applied",
    SUBMITTED_AT_TARGET: "when they applied",
    SHEET_NOTE_TARGET: "your sheet's note",
}
SHEET_NOTE_LABEL = "From your sheet (your own notes)"

# Header text Google Forms uses, so the obvious mapping can be offered rather than asked for.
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
    """A header as one line of single-spaced text.

    A real Google Forms header carries its instructions above the question, so it arrives with
    newlines and runs of spaces in it. Two places compare header text - grouping a grid, and
    restoring a saved mapping onto a fresh export - and they must agree, or a re-export that
    re-wraps a header silently fails to restore.
    """
    return " ".join(str(header).split())


# "Which days can you attend? [Saturday July 4]" - the shape Google Forms gives every grid column.
#
# DOTALL because a real grid question carries its instructions above the bracketed option, so the
# header spans lines. Without it this matched only headers short enough to fit on one - which is
# every header the tests used to write, and no header a real form produces. The five day columns of
# a real export arrived as five unrelated columns, each competing for the same single target, and
# the import could not be completed at all.
GRID_HEADER = re.compile(r"^(?P<stem>.+?)\s*\[(?P<option>.+)\]$", re.DOTALL)


class ColumnGroup:
    """Several columns that are one question: a checkbox or multiple-choice grid."""

    def __init__(self, stem: str, columns: List[int], options: List[str]):
        self.stem = stem
        self.columns = columns
        self.options = options

    def payload(self) -> Dict[str, Any]:
        return {"stem": self.stem, "columns": self.columns, "options": self.options}


def column_groups(headers: Sequence[str]) -> List[ColumnGroup]:
    """Columns sharing a question stem, in the order the file writes them.

    A single bracketed column is NOT a group: one column is not a grid, and grouping it would
    invent structure the file does not have.
    """
    order: List[str] = []
    found: Dict[str, ColumnGroup] = {}
    for index, header in enumerate(headers):
        match = GRID_HEADER.match(str(header).strip())
        if not match:
            continue
        # The stem labels the group in the organizer's ledger, so it is collapsed to one line.
        stem = collapse_header(match.group("stem"))
        option = collapse_header(match.group("option"))
        if stem not in found:
            found[stem] = ColumnGroup(stem, [], [])
            order.append(stem)
        found[stem].columns.append(index)
        found[stem].options.append(option)
    return [found[stem] for stem in order if len(found[stem].columns) > 1]


def normalize_value(value: str) -> str:
    """The form in which two values are "the same" for matching purposes.

    Space and capitalisation are noise here: a form answer of " gold " and a tier named "Gold" are
    the same thing to everyone except a string comparison, and surfacing that as a decision would
    train the organizer to click through the whole list.
    """
    return " ".join(str(value).strip().lower().split())


class ImportTarget:
    """One thing a CSV column can be mapped to."""

    def __init__(self, key: str, label: str, required: bool, kind: str):
        self.key = key
        self.label = label
        self.required = required
        self.kind = kind  # "identity" | "essential" | "custom" | "meta"

    def payload(self) -> Dict[str, Any]:
        return {
            "key": self.key, "label": self.label,
            "required": self.required, "kind": self.kind,
        }


# Asked of every online applicant, but not needed from a file: most real forms never asked how many
# days an applicant wants, and demanding the column blocked three of five real exports with no way
# through (bug 24). A row without it has no personal limit - bounded by the dates the applicant can
# attend and the market's ceiling - which is what the solver already does with no limit.
_OPTIONAL_AT_IMPORT = frozenset({EssentialFields.MAX_DATES_KEY})


def import_targets(market_doc: Dict[str, Any]) -> List[ImportTarget]:
    """Every target this market's columns can be mapped to, in the order the form asks them.

    The essential questions listed are the ones actually ASKED: a question whose offering is
    empty, or a ranking of fewer than two options, is not asked and so is not a target. Offering
    it would invite the organizer to map a column that would then be discarded.
    """
    options = EssentialFields.effective_essential_options(market_doc)
    asked = EssentialFields.asked_essential_keys(options)

    # One entry per essential question, in the order the form asks them
    # (``EssentialFields.ESSENTIAL_QUESTIONS``). Which of these are actually offered is NOT decided
    # here: ``asked_essential_keys`` is the single statement of
    # that rule, and this used to re-implement it (``options.dates``, ``len(options.sections) > 1``)
    # - a second copy that could not see a market's declaration that it does not ask a question,
    # and that would have drifted from the applicant validator and the solver the moment either
    # moved.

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
    """What this target will accept, or None when it accepts free text.

    A target with a closed set of values is one whose answers must name something the market
    configured; anything else - a business name, an email - is the applicant's own words and has
    nothing to match against.
    """
    if target.key == EssentialFields.AVAILABLE_DATES_KEY:
        return list(options.dates)
    if target.key == EssentialFields.TIER_PREFERENCE_KEY:
        return list(options.tiers)
    if target.key == EssentialFields.SECTION_RANKING_KEY:
        return list(options.sections)
    if target.key == EssentialFields.TABLE_TYPE_RANKING_KEY:
        return list(options.table_types)
    if target.key == EssentialFields.TABLE_CHOICE_KEY:
        # The sentences the applicant read, not the codes they are stored as. This target is the
        # one whose offering is not the organizer's own words, so it is the one where matching on
        # storage was invisible: a column of "A whole table to myself" did not match, and the
        # correction offered was ``full``. ``_stored_answer`` puts the code back afterwards.
        return EssentialFields.table_choice_labels()
    if target.kind == "custom" and field and field.get("type") in ("select", "multi_select"):
        return list(field.get("options") or [])
    return None


def resolve_value(
    raw: str, offered: List[str], resolutions: Dict[str, Optional[str]],
    recognise: Optional[Callable[[str], Optional[str]]] = None,
) -> Tuple[Optional[str], bool]:
    """One cell value against what the market offers.

    Returns ``(value, resolved)``. ``value`` is None when the organizer has explicitly chosen to
    ignore this value; ``resolved`` is False when nobody has said what it means yet, which is what
    blocks the import.

    ``recognise`` reads a value the market offers under another spelling (a date in words). It
    runs before the saved decisions, as an exact match does: a value the import can read needs no
    decision, and a stale "ignore" saved for it must not outrank it.
    """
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

# The code points no form's heading holds: a control character other than tab, line feed and
# carriage return, or the replacement character a lossy decode leaves. Their set matches the
# browser's ``UNPRINTABLE`` in ``front-end/src/utils/csvFile.ts``.
_UNPRINTABLE_CODES = frozenset(
    list(range(0x00, 0x09))
    + [0x0B, 0x0C]
    + list(range(0x0E, 0x20))
    + list(range(0x7F, 0xA0))
    + [0xFFFD]
)


def _not_csv_text(csv_content: str) -> bool:
    """Whether the text is a binary file decoded anyway, rather than a CSV export (E38/F15/S02).

    The browser refuses such a file where it is first read (``front-end/src/utils/csvFile.ts``);
    this is the same check on what reaches the server, which sees text, not bytes: a NUL anywhere,
    or an unprintable character in the header row.
    """
    header = csv_content.split("\n", 1)[0]
    return "\x00" in csv_content or any(ord(ch) in _UNPRINTABLE_CODES for ch in header)


def parse_csv(csv_content: str) -> Tuple[Optional[str], List[str], List[List[str]]]:
    """Split a CSV into its header row and its data rows.

    Returns ``(error, headers, rows)``. Python's reader is used rather than a split on commas
    because a Google Forms answer routinely contains one, and quoted fields spanning newlines are
    normal in a long-answer question. A binary file is refused before it is read
    (``NOT_A_CSV_EXPORT``): read anyway, it became one garbled column.
    """
    if _not_csv_text(csv_content):
        return NOT_A_CSV_EXPORT, [], []
    try:
        parsed = list(csv.reader(io.StringIO(csv_content)))
    except csv.Error as exc:
        # The reader's own words ("field larger than field limit") name a limit, never a cell.
        logger.warning("A CSV could not be parsed: %s", exc)
        return "That file could not be read as CSV.", [], []
    if not parsed:
        return "That file is empty.", [], []

    headers = [str(cell).strip() for cell in parsed[0]]
    if not any(headers):
        return "The first row of the file is empty, so there are no columns to map.", [], []

    # A row whose cells do not line up with the header puts every later answer under the wrong
    # question, and was accepted silently (bug 40). A blank line is no row at all, and empty cells
    # past the header's last column are only trailing commas.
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
    """The mappings obvious enough to offer without asking.

    Only exact, well-known header text: Google Forms always emits ``Timestamp`` first and names
    the address column ``Email Address``. Guessing beyond that would put the organizer in the
    position of auditing our guesses, which is worse than mapping a column themselves.
    """
    target_keys = {target.key for target in targets}
    mapping: Dict[str, int] = {}
    for index, header in enumerate(headers):
        key = _AUTO_DETECT.get(header.strip().lower())
        if key and key in target_keys and key not in mapping:
            mapping[key] = index
    return mapping


# The stored mapping's own field names are camelCase like the rest of the market document, but its
# CONTENTS are data: target keys inside ``targets``, and raw cell values inside ``resolutions``.
# A blanket key conversion would rewrite those - "Gold Tier" is a value the organizer's form
# produced, not a schema key, and mangling it would silently lose the resolution it stands for.
_MAPPING_FIELDS = {"targets": "targets", "headers": "headers",
                   "resolutions": "resolutions", "saved_at": "savedAt", "made_by": "madeBy"}


def stored_mapping(market_doc: Dict[str, Any]) -> Dict[str, Any]:
    """The mapping a previous import saved on this market, with its data keys left alone."""
    raw = market_doc_field(market_doc, "import_mapping")
    if not isinstance(raw, dict):
        return {}
    return {snake: raw.get(camel) for snake, camel in _MAPPING_FIELDS.items() if camel in raw}


def restore_mapping(
    headers: Sequence[str], saved: Dict[str, Any], targets: Sequence["ImportTarget"],
) -> Tuple[Dict[str, List[int]], List[Dict[str, Any]], List[str]]:
    """Re-apply a saved mapping to this file, by header TEXT and never by position.

    Returns ``(mapping, unresolved_targets, new_headers)``. A target whose columns are not all
    present is deliberately NOT half-restored: a partly-mapped grid is worse than an unmapped one,
    because it looks answered. It is reported instead, so the screen can say which header went
    missing rather than silently mapping to the wrong one.
    """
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
    """Does this market have a priority rule that reads when the application arrived?"""
    setup = market_doc_field(market_doc, "setup_object") or {}
    return any(
        (rule or {}).get("target") == SUBMITTED_AT_RULE_TARGET
        for rule in setup.get("priority") or []
    )


def comma_bearing_targets(market_doc: Dict[str, Any]) -> List[str]:
    """Targets a single comma-split column cannot answer reliably.

    A checkbox question exports one column holding the selected option labels **comma-joined**.
    An option with a comma of its own is read whole (``split_options`` takes known options first),
    so that alone is no longer a problem. What stays ambiguous to any reader is an option made of
    other options: offered "Prints, Cards" beside "Prints" and "Cards", the cell "Prints, Cards"
    says one answer or two and nothing in the file can tell which.

    Only multi-value targets are listed: a single-value answer is the whole cell and is never
    split, so a comma in one of its labels costs nothing.

    This says the offering *contains* such a label. Whether a single column is mapped to it is a
    question about the organizer's mapping, which changes without a round trip, so the mapping
    screen decides that half and this decides the half only the market knows.
    """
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
    """What the mapping screen needs to render: the columns, some values, and the targets."""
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
        # A previous import's answers, re-applied to this file.
        "restoredMapping": restored,
        "restoredResolutions": saved.get("resolutions") or {},
        "restoredTargetsMissingColumns": unresolved,
        "newHeaders": new_headers,
        "hasSavedMapping": bool(saved.get("targets")),
        # Whose decisions those are: the start of the form, or an earlier import.
        "savedMappingFrom": saved.get("made_by") or MappingAuthor.IMPORT.value,
        # True when this market orders vendors by when they applied. The ledger warns if that rule
        # exists and no column feeds it: mapping nothing is legal, but then the rule decides
        # nothing, which is the silent no-op this story exists to end wearing a different hat.
        "ordersBySubmittedAt": orders_by_submitted_at(market_doc),
        # Targets whose own option labels contain commas, so one comma-split column cannot be
        # read reliably. The mapping screen warns when one is mapped that way; a grid mapping is
        # silent, because the option comes from the header and nothing is split.
        "commaBearingTargets": comma_bearing_targets(market_doc),
    }, 200


WEEKDAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
            "mon", "tue", "wed", "thu", "fri", "sat", "sun")
MONTHS = {month: number for number, month in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}
WEEKDAY_NUMBER = {day: number for number, day in enumerate(
    ["mon", "tue", "wed", "thu", "fri", "sat", "sun"])}
# "Monday, November 20th", "Nov 20", "Saturday, October 3, 2026".
DATE_TEXT = re.compile(
    r"^(?:(?P<weekday>[a-z]+),?\s+)?(?P<month>[a-z]+)\.?\s+(?P<day>\d{1,2})(?:st|nd|rd|th)?"
    r"(?:,?\s+(?P<year>\d{4}))?$",
    re.IGNORECASE)
# Answers that mean "not on this day" in a per-day grid. The applicant form itself offers "Not
# available", so reading only "None" left every such cell as a tier nobody offered (bug 26). The
# set is the contract's, which a business name is read against too.
NONE_WORDS = EssentialFields.NONE_WORDS


def parse_date(text: str) -> Optional[Tuple[int, int, Optional[int]]]:
    """``(month, day, weekday)`` from "Monday, November 20th" or "Nov 20", or None."""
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
    """The one plan date a date written in words names, or None.

    A Google Form names a day as the organizer typed it - "Saturday, October 3" - and only an ISO
    heading used to match, so every real day heading had to be matched by hand, and a tier grid's
    could not be matched at all (bug 26). The month and day must name exactly one of the plan's
    dates, and a weekday or a year, when given, must agree with it.
    """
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


# What follows a weekday when the two are one day: "Monday, November 20th" or "Monday, 20 November".
_DAY_OF_MONTH = re.compile(r"^\s*(\d|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)",
                           re.IGNORECASE)


_COMMA = re.compile(r",\s*")


def _comma_spaced(text: str) -> str:
    """``normalize_value``, with every comma followed by exactly one space."""
    return normalize_value(_COMMA.sub(", ", str(text)))


def split_options(value: str, known: Sequence[str] = ()) -> List[str]:
    """A checkbox answer's options. Google joins them with ", ", and an option can hold ", " too.

    Splitting at every comma turned "Woven (crochet, knitting, etc)" into three answers and
    "Monday, November 20th" into two, so the organizer matched halves, ignored fragments, and
    applicants who chose only such an option lost their answer (bug 27). So:

    - A ``known`` option - what the question offers, and every value the organizer has already
      matched - is taken whole wherever its pieces appear in a row, the longest first. Only whole
      pieces are compared, so "Gold" never matches inside "Gold Plus".
    - Otherwise a comma inside parentheses, or after a weekday that a day of the month follows,
      belongs to the option; every other comma separates two.
    """
    # At a comma with or without a space after it: an "Other" answer typed by hand writes
    # "Apparel,Keychains" or ends "Keychains," as often as Google writes ", ".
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
    """The option a grid column stands for: the text in brackets, or the whole header."""
    match = GRID_HEADER.match(str(header).strip())
    return match.group("option").strip() if match else str(header).strip()


def _rank_key(value: str) -> Any:
    """Order a ranking grid by what its cells say.

    A multiple-choice grid records the rank in the cell - "1st choice", "2", "Top" - so that is
    the ordering information the file actually carries. Leading digits are read as a number so
    "10th" sorts after "9th"; anything else sorts as text. Ties keep the file's column order.
    """
    text = str(value).strip()
    digits = re.match(r"^(\d+)", text)
    return (0, int(digits.group(1)), "") if digits else (1, 0, text.lower())


def _grid_values(
    target: ImportTarget, headers: Sequence[str], row: Sequence[str], columns: Sequence[int],
) -> List[str]:
    """The answer a grid spells across several columns.

    A column with an empty cell was not selected. For a SET (dates, tiers) that is the whole
    story. For a RANKING the cells carry the order, so they decide it - see ``_rank_key``.
    """
    selected = [
        (index, _grid_option(headers[index]), str(row[index]).strip() if index < len(row) else "")
        for index in columns
    ]
    chosen = [entry for entry in selected if entry[2]]
    if target.key in _RANKING_ESSENTIALS:
        chosen.sort(key=lambda entry: (_rank_key(entry[2]), columns.index(entry[0])))
    return [option for _index, option, _value in chosen]


def _whole_number_text(text: str) -> str:
    """A count as the form wrote it, reduced to the number in it.

    A real form asks for the most days an applicant wants a table, with a dropdown reading "2 days",
    so the cell is never a bare integer. Normalised at the boundary for the same reason the
    timestamp is: the alternative is every reader knowing about the word.

    Deliberately narrow - the number must START the value, so "2 days" is 2 and "about two" stays
    exactly as written and is refused by validation. Guessing at prose would be worse than
    refusing it.
    """
    match = re.match(r"^\s*(\d+)\s*[a-zA-Z]*\s*$", text)
    return match.group(1) if match else text


def _tier_grid(
    headers: Sequence[str], row: Sequence[str], columns: Sequence[int], known: Sequence[str] = (),
) -> Dict[str, List[str]]:
    """A per-date tier answer, which is the shape a real form's day grid already has.

    One column per market date, and the CELL holds the tiers accepted on that date - "Gold,
    Silver", or "None" when the vendor is not available. So the bracketed option is the date and
    the value is the answer, which is the reverse of every other grid: elsewhere a non-empty cell
    means "this option was selected" and the option itself is the answer.

    That reversal is why tier gets its own reader. It is also why tier can be per-date at all
    (E01/F05): the form was always asking it that way.
    """
    per_date: Dict[str, List[str]] = {}
    for index in columns:
        date = _grid_option(headers[index])
        cell = str(row[index]).strip() if index < len(row) else ""
        tiers = [name for name in _split_multi(cell, known) if name.lower() not in NONE_WORDS]
        if tiers:
            per_date[date] = tiers
    return per_date


# How another form words the three table choices. A Google Form writes whatever the organizer typed
# - "Full table", "Half table", "Either" - and none of those is a trivial variant of "A whole table
# to myself", so exact matching left them unmatched: the import asked about them by hand, and a
# market started from its form saved them as ignored and refused every one of those applicants
# (bug 3). An answer naming both sizes, or saying the applicant does not mind, is "either".
_FULL_TABLE_WORDS = re.compile(r"\b(full|whole|entire)\b")
_HALF_TABLE_WORDS = re.compile(r"\bhalf\b")
_EITHER_TABLE_WORDS = re.compile(
    r"\b(either|both|whichever|no preference|don'?t mind|doesn'?t matter)\b",
)


def _table_choice_in_words(text: str) -> Optional[str]:
    """The table choice another form's wording names, or None when it names none of them."""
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


# The only answers that mean a box was left unticked. A Google Form exports a ticked box as the
# box's own text ("I certify that...") and an unticked one as nothing at all, so reading only
# "true"/"yes" as ticked refused every applicant on a required certification (bug 2).
UNTICKED = {"false", "no", "n", "0", "unchecked", "off"}


def _coerce(
    target: ImportTarget, raw: str, field: Optional[Dict[str, Any]], known: Sequence[str] = (),
) -> Any:
    """One cell, as the answer shape its target expects.

    Multi-value answers arrive comma-separated in a single column, which is what a Google Form
    checkbox question exports. The grid shape - one column per option - is the next story.
    """
    text = str(raw or "").strip()
    if target.key == EssentialFields.TABLE_CHOICE_KEY:
        # Spoken in the applicant's words, which is what this target's offering is now made of.
        # A file that already holds the stored code says the same thing, so it is translated here
        # rather than sent round the reconciliation screen to be told that ``full`` means ``full``.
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
    """A target's answer for one row, before its values are matched against the market.

    ``known`` is every value the answer could name whole - see ``split_options``.
    """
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
    """What one answer may name whole: what the market offers, and what the organizer matched."""
    return [*(offered_values(target, options, field) or []), *resolutions]


def tiers_answer_dates(tier_columns: Sequence[Any]) -> bool:
    """Whether the columns answering tier preference answer availability as well.

    A per-date tier grid does - each day's row is a day the applicant can come, and
    ``_assembled_rows`` reads the dates from it - and a single tiers column does not. One statement
    for the import and the proposal: the proposal listed the dates as unanswered beside a grid the
    import was about to read them from (bug 42).
    """
    return len(tier_columns) > 1


def unserved_required(targets: Sequence[ImportTarget], resolved: Dict[str, Any]) -> List[ImportTarget]:
    """Required targets this mapping does not answer.

    One statement, because there were two: ``preview_values`` and ``import_applications`` each
    decided it, and only one of them knew that a per-date tier grid answers availability as well
    (``_assembled_rows`` reads the dates from it). The other refused the very shape a real form has.
    """
    satisfied = set(resolved)
    if tiers_answer_dates(resolved.get(EssentialFields.TIER_PREFERENCE_KEY) or []):
        satisfied.add(EssentialFields.AVAILABLE_DATES_KEY)
    return [t for t in targets if t.required and t.key not in satisfied]


def _matched_tiers_by_date(
    value: Any, options: Any, resolutions: Dict[str, Optional[str]],
) -> Tuple[Any, List[str], List[str]]:
    """Match a per-date tier answer, whose keys and values are drawn from different offerings.

    A tier grid is the one answer with two vocabularies in it: the KEYS are market dates, spelled
    however the form's column headings spelled them ("Monday, November 17"), and the VALUES are
    tier names. Each half is matched against its own offering, so the organizer resolves a date
    heading once and a tier name once - not once per row, and never the two confused for each
    other.

    Returns ``(answer, unmatched days, unmatched tiers)``: kept apart because each is matched
    against its own offering, and a day heading offered only tiers to choose from could never be
    matched at all (bug 26).
    """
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
    """The saved decision a value is settled by - its key - or None when it needs none.

    A value the market offers, or one the import reads for itself, is settled without one; so is
    a blank. Only what is left consults the decisions, exactly as ``resolve_value`` does.
    """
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
    """Reads a date in words as the one plan date it names."""
    return lambda text: plan_date_named(text, dates)


def _recogniser(key: str, options: Any) -> Optional[Callable[[str], Optional[str]]]:
    """What reads a target's answers under another spelling: the days, for availability."""
    if key == EssentialFields.AVAILABLE_DATES_KEY:
        return _date_reader(list(options.dates or []))
    return None


def _matched(
    value: Any, offered: List[str], resolutions: Dict[str, Optional[str]],
    recognise: Optional[Callable[[str], Optional[str]]] = None,
) -> Tuple[Any, List[str]]:
    """Apply the market's own names to a target's answer.

    Returns ``(value, unmatched)``. Values the organizer chose to ignore are dropped; values
    nobody has spoken for are returned in ``unmatched``, which is what blocks the import.
    """
    if isinstance(value, list):
        kept: List[str] = []
        unmatched: List[str] = []
        for item in value:
            resolved, known = resolve_value(item, offered, resolutions, recognise)
            if not known:
                unmatched.append(str(item).strip())
            elif resolved is not None and resolved not in kept:
                # Once: one day spelled two ways is still one day (bug 27), and keeping both
                # refused the whole row for repeating it.
                kept.append(resolved)
        return kept, unmatched

    resolved, known = resolve_value(value, offered, resolutions, recognise)
    if not known:
        return value, [str(value).strip()]
    return (resolved if resolved is not None else ""), []


def _stored_answer(key: str, value: Any) -> Any:
    """A matched answer in the spelling storage keeps, where the two differ.

    Only table choice differs: it is matched against the sentence the applicant read and stored
    as a code, because a stored sentence would be a copy of the form's wording frozen into every
    application. Everything else is matched against the market's own names and stored as them.
    """
    if key != EssentialFields.TABLE_CHOICE_KEY or not isinstance(value, str):
        return value
    return EssentialFields.table_choice_for_label(value) or value


class _Row(NamedTuple):
    """One row of the file, read through the mapping."""

    # Row 1 is the header, so the first data row is line 2 in the organizer's own file - which is
    # what they need in order to find it.
    line: int
    email: str
    submitted_at: str
    form_data: Dict[str, Any]
    # The questions this row answered only with values the organizer chose to ignore. Its answer is
    # then empty, and "'Selling' is required" told an organizer looking at a filled-in cell that the
    # applicant had not answered (E26 re-walk).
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
    """Every row of the file, as the import reads it."""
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

        # How the two answers become the stored shape is the contract's own rule, not the
        # importer's: the applicant form produces the same shapes (E19/F01/S02), and a second copy
        # here would be the drift that surfaces as the solver rejecting answers the form accepted.
        # Applied on the ASSEMBLED row because only it knows both answers.
        tiers, dates = EssentialFields.reconciled_dates_and_tiers(
            form_data.get(EssentialFields.TIER_PREFERENCE_KEY),
            form_data.get(EssentialFields.AVAILABLE_DATES_KEY),
        )
        # Only where there was something to reconcile: writing a key the mapping never produced
        # turns "this column was not mapped" into "this applicant answered nothing", which the
        # validator reads differently.
        if EssentialFields.TIER_PREFERENCE_KEY in form_data:
            form_data[EssentialFields.TIER_PREFERENCE_KEY] = tiers
        if dates or EssentialFields.AVAILABLE_DATES_KEY in form_data:
            form_data[EssentialFields.AVAILABLE_DATES_KEY] = dates

        # Normalised here, at the boundary, so every reader downstream compares one shape. A value
        # that is not a time is carried as the sentinel below and refused by ``_row_faults`` with
        # its line number, rather than silently becoming "no timestamp".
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
    """A normalised ``submitted_at`` as a comparable moment, or None when the row has none.

    Aware times are compared in UTC, so a file mixing offsets still orders by when things happened.
    """
    if not submitted_at or submitted_at.startswith(_UNREADABLE_TIMESTAMP):
        return None
    moment = datetime.fromisoformat(submitted_at.replace("Z", "+00:00"))
    if moment.tzinfo is not None:
        moment = moment.astimezone(timezone.utc).replace(tzinfo=None)
    return moment


def _latest_rows(assembled: Sequence[_Row]) -> Tuple[List[_Row], List[Dict[str, Any]]]:
    """One row per applicant - their latest - and the earlier rows it replaces.

    A Google Form keeps every submission, so a vendor who applied twice is two rows, and real
    exports have them. They are one application: judged on the latest answers, which is what the
    vendor last said, and dated by the FIRST submission, which is when they joined a
    first-come-first-served queue. Taking each row in turn instead compared an earlier row against
    the stored application, which holds the later row's answers, so an unchanged repeat applicant
    read as changed and lost their approval on every re-import (bug 34).

    "Latest" is by submission time when every one of the applicant's rows has one, and by position
    in the file otherwise. Rows with no usable address are left as they are, each to be refused on
    its own line by ``_row_faults``; grouping them would hide all but one.
    """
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
        # An unreadable time on the latest row stays, so that row is refused naming it rather
        # than quietly taking an earlier row's time.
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
    """The labels of the questions whose ignored answers are all the start's decisions, not the
    organizer's.

    The start of the form leaves out an answer fewer than three applicants gave (E24 ticket 06) and
    saves that as ignored. An import that then said "one you chose to ignore" described a choice the
    organizer never made (E30/F02/S01). Once the organizer ignores anything more for a question,
    the decision is theirs, and the import says so.
    """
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
    """Rows that would be refused, each with every reason and its line in the organizer's file.

    Every reason, not the first: an organizer who fixed one problem in the spreadsheet used to meet
    the next on the next attempt (bug 40). ``left_out`` names the questions whose ignored answers
    the start of the form set aside (``left_out_at_start``).
    """
    faults = []
    for line, email, submitted_at, form_data, ignored in assembled:
        if not email and not submitted_at and not any(map(_has_answer, form_data.values())):
            # Said once. A blank line in an export listed eight reasons, one per required question,
            # none of which was the reason (E26 re-walk).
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
            # Said as what happened, in place of the validator's "is required", which reads as an
            # applicant who left it blank - the fix is on the import's previous step, not in the file.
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
    """Which cell values do not name anything this market offers, and how often each appears.

    Writes nothing. One entry per DISTINCT value, because that is the unit the organizer decides
    on - the same "Gold Tier" in two hundred rows is one decision, not two hundred.

    ``by`` is the person previewing, as the import's own ``by``: whether a rule's rejection no rule
    meets any longer returns to review is theirs to overturn (E38/F06/S01). None may not overturn.
    """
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
                # A day heading is matched to one of the market's days, a cell to one of its tiers.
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
            # Each value a saved decision settles, so the organizer can see it and change it.
            # Applied silently, a decision restored from the last import - or saved by the
            # proposal - could be neither found nor undone (bug 28).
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
            # The decision's own spelling, which is how the organizer changes it.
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

    # Row-by-row validity is only meaningful once the mapping is complete and every value has been
    # spoken for: before that, every row would fail for the same reason and the list would say
    # nothing the mapping rail is not already saying.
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
    # The first rows that WILL import, as they will be stored: the file's own first rows included a
    # skipped one, and read availability from a column a tier grid had answered instead (bug 40).
    # A row a rule rejects is listed with its reason instead, so the two lists check different
    # things: the mapping, and the rules (E38/F03/S02). A row that would store exactly what its
    # application holds is not written, so it is no sample either: on a re-import the first rows
    # are often applicants who changed nothing.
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
    """One written row's application as the import would leave it, its rules judged (E38/F03/S02).

    ``before`` is the application as it stands, None for a new row; ``after`` is it once the row is
    written and the rules have judged it; ``met`` the rule and reason that meet it, None where no
    rule may judge it or none meets it; ``newly_rejected`` whether the rules' judging rejects it, as
    ``RejectionRules.judge`` counts a rejection - not one already rejected by that rule for that
    reason, which it skips.
    """
    line: int
    email: str
    data: Dict[str, Any]
    stored: Dict[str, Any]
    before: Optional[Dict[str, Any]]
    after: Dict[str, Any]
    met: Optional[Tuple[str, str]]
    newly_rejected: bool


def _overturns(by: Optional[str], market: Any) -> bool:
    """Whether a write by ``by`` returns a rule's rejection no rule meets any longer to review: only
    for a person the market's change row allows (E38/F06/S01), never for nobody."""
    import api.markets as MarketsApi

    return by is not None and MarketsApi.may_overturn(by, market)


def _as_the_import_leaves_them(
    market_doc: Dict[str, Any],
    applicants: Sequence[_Row],
    refused: Set[int],
    existing_by_email: Dict[str, Dict[str, Any]],
    by: Optional[str],
) -> List[_Left]:
    """Every row the import would write, its application as the import would leave it. Writes
    nothing. The one reading of it, so the rows the preview lists as rejected and the verdicts it
    says are kept never disagree.

    Judged as ``RejectionRules.judge`` judges at the import's end: each application as the write
    would leave it - new and undecided, or as the review state's move for the row leaves it
    (``_row_move``: a person's verdict on changed answers back to open, the rest as they stand) -
    and only where a rule may judge it, so an application a person
    decided keeps its verdict; its answers as stored, an organizer's update read in its place. A
    rule's rejection no rule meets any longer returns to review unless the results are published or
    ``by`` may not overturn it.
    """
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
            # What the write's own event does to the verdict, read by the same pure move.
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
    """The rows of the file the automatic rejections will newly reject once they are imported, with
    the rule and the reason, and every row a rule meets (E38/F03/S02). Writes nothing.

    A row a rule meets is returned in the second set even when it is not newly rejected: one
    already rejected by that same rule with that same reason is what ``judge`` skips, so the import
    rejects nothing new for it - but it is still not a sample of a row that imports to review.
    """
    rejected = [
        {"row": row.line, "email": row.email, "formData": row.stored,
         "rule": row.met[0], "reason": row.met[1]}
        for row in left if row.met is not None and row.newly_rejected
    ]
    return rejected, {row.line for row in left if row.met is not None}


def _kept_verdicts(market_doc: Dict[str, Any], left: Sequence[_Left]) -> int:
    """How many written rows update an application already decided that the import leaves at that
    verdict (T116 rereview 10): not one it sends back to review, not one the rules newly reject -
    the preview lists that one instead - and not one whose rule's rejection it returns to review.
    A row that would store what the application holds already is not written, so not counted."""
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
    """A row's answers in the shape they would be stored in, or None when they would be refused.

    The same validators the write runs, so the preview's sample reads as the applications will
    (bug 40) and a re-import can tell an applicant whose answers changed from one whose did not.
    """
    options = EssentialFields.effective_essential_options(market_doc)
    error, essential = EssentialFields.validated_essential_answers(
        form_data, options, limit_required=False,
    )
    form = market_doc_field(market_doc, "application_form") or {}
    custom_error, custom = validated_form_data(form_data, form.get("fields") or [])
    if error or custom_error:
        return None
    return {**custom, **essential}


#: The import, for a preview's reading of a row's move: a preview writes nothing, so the mark the
#: move would set is never stored.
_PREVIEWED = ReviewState.Arrival(None, Actions.IMPORT_APPLICATIONS.id)


def _row_move(existing: Dict[str, Any], stored: Dict[str, Any]) -> ReviewState.Move:
    """What writing a row's answers, as they would be stored, does to an application already here:
    the review state's own move for an import (decision 9.1 of T277), the one the write then
    writes. A preview reads it; so does the count of the applications it sends back to open."""
    moved = ReviewState.move(existing, ReviewState.AnswersChanged(
        ReviewState.Source.IMPORT, stored, _PREVIEWED))
    if not isinstance(moved, ReviewState.Move):  # no state refuses changed answers
        raise ValueError("The review state refused a row's changed answers.")
    return moved


def _sends_back(
    market_doc: Dict[str, Any], existing: Optional[Dict[str, Any]], form_data: Dict[str, Any],
) -> bool:
    """Would importing this row send a verdict already given back to open?

    Whether the answers changed is the import's question, asked of the NORMALISED answers on both
    sides, so a re-export that merely reformats a value is not a change; what a change does is the
    review state's (``_row_move``): a person's approval or rejection goes back to open, an added
    vendor stays approved, and a rule's rejection is left for the rules.
    """
    if not existing or _unchanged(market_doc, existing, form_data):
        return False
    stored = _answers_as_stored(market_doc, form_data)
    if stored is None:
        return False
    return ReviewState.returned_to_review(existing, _row_move(existing, stored))


def _unchanged(
    market_doc: Dict[str, Any], existing: Dict[str, Any], form_data: Dict[str, Any],
) -> bool:
    """Would importing this row store exactly what the application holds already?"""
    incoming = _answers_as_stored(market_doc, form_data)
    return incoming is not None and incoming == (existing.get("form_data") or {})


def _existing_by_email(market_id: str) -> Dict[str, Dict[str, Any]]:
    """The market's applications by their address, as a row of the file names its applicant."""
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
    """How this file lands against the applications already here: new, updated, or absent.

    "Absent" is the interesting one. An application that exists but is not in the file is LEFT
    ALONE and merely counted: absence almost always means the organizer exported a filtered or
    partial range, not that the applicant withdrew, and inferring a withdrawal from a missing row
    would destroy review state on a guess. ``cancelled`` exists for a real withdrawal, but that is
    a deliberate act.
    """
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

    # "Updated" is an application whose answers change. It counted every matching row, so a
    # re-export in which four answers moved said 272 updated (bug 40).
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
    """What an import did, as the market's history records it: its counts, never its rows."""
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


# A row whose application moves under it this many times running is left out (T270), as an
# applicant's own save is refused after as many.
ROW_TRIES = ANSWER_TRIES
CHANGED_WHILE_IMPORTED = (
    "This application changed while the file was imported, so its row was left out. "
    "Import the file again to bring it in."
)


class _RowOutcome(NamedTuple):
    """What writing one row did: left it unchanged, created or updated it (and whether that sent
    a verdict back to open), or failed it with a sentence for the organizer."""
    unchanged: bool = False
    created: bool = False
    returned: bool = False
    error: Optional[str] = None


def _write_row(
    markets_collection: Any, market_doc: Dict[str, Any], market_id: str, email: str,
    submitted_at: str, form_data: Dict[str, Any], arrival: ReviewState.Arrival,
) -> _RowOutcome:
    """Write one row's answers, held to the application as it was read (T270).

    The answers and what they do to the verdict are one update (``answers_changed``), held to the
    status and the verdict's time this read: a verdict given between the read and the write makes
    it match nothing, and the row is decided again on what is stored then, at most ``ROW_TRIES``
    times in all. A row that creates an application, or sends a verdict back to open, marks it for
    the deal by ``arrival``, the import.
    """
    existing = ApplicationsApi.find_application_by_email(market_id, email)
    created_here = False
    for _attempt in range(ROW_TRIES):
        if existing and _unchanged(market_doc, existing, form_data):
            # Nothing to write, and nothing to call an update.
            return _RowOutcome(unchanged=True)
        try:
            app_doc = existing or ReviewState.arrive(
                market_id, email, ApplicationOrigin.IMPORTED, submitted_at or None, arrival,
            ).model_dump()
        except ReviewState.MarketFull as full:
            # A vendor's save took the last place after the whole file was checked: this row is
            # left out with the sentence, and the rows written stay.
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
            # Only reachable if the offering froze differently between the check and the write.
            # The application this try just created must not outlive the answers it was for.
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
    """Turn the mapped rows into applications, and a draft holding them into Review.

    Refuses at the MAPPING level and tolerates at the ROW level: an unmapped required target
    imports nothing, because that is a configuration error and half a form is nonsense, but one
    malformed row does not stop the other two hundred. Every skipped row is named in the result,
    since an import that looks complete with a vendor silently missing is the worst outcome
    available.
    """
    error, headers, rows = parse_csv(csv_content)
    if error:
        return {"error": error}, 400

    targets = import_targets(market_doc)
    by_key = {target.key: target for target in targets}

    unknown = [key for key in mapping if key not in by_key]
    if unknown:
        return {"error": f"Unknown mapping target(s): {', '.join(sorted(unknown))}."}, 400

    def _indexes(value: Any) -> Optional[List[int]]:
        """A mapping value is one column, or several when a grid spells one question across many."""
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

    # An unspoken-for value would otherwise be dropped or refused row by row, so it is settled
    # once, before anything is written.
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

    # Judged exactly as the preview judged them: one row per applicant, and every refusal decided
    # before anything is written. Creating first and validating after left an empty application
    # behind for every row the preview had promised to skip (bug 5).
    applicants, repeats = _latest_rows(
        _assembled_rows(market_doc, headers, rows, resolved, resolutions),
    )
    failures = _row_faults(market_doc, applicants, left_out_at_start(market_doc, resolutions))
    refused = {failure["row"] for failure in failures}
    # The import is how each row it creates or sends back to review arrives, for the deal.
    arrival = ReviewState.Arrival(by, Actions.IMPORT_APPLICATIONS.id)

    existing_by_email = _existing_by_email(market_id)
    # A file whose new addresses would take the market past its limit is refused whole, before the
    # mapping or a row is written: a limit never leaves a market half imported.
    arriving = len({
        email for row_number, email, *_rest in applicants
        if row_number not in refused and email not in existing_by_email
    })
    over_the_limit = UsageLimits.import_refusal(
        lambda: ApplicationsApi.count_applications_for_market(market_id), arriving)
    if over_the_limit:
        return {"error": over_the_limit}, 400

    # Counted before the writes, so it means "already here and not in this file" rather than
    # being confused by the rows this run is about to add.
    absent_before = _merge_shape(
        market_id, applicants, failures, existing_by_email, market_doc,
    )["absentApplications"]

    # Remember how this file was read, so the next import opens ready to confirm rather than
    # asking the organizer to rebuild a dozen decisions they have already made. Written before any
    # row, holding the market as it was read: an import that met a market moved, or another
    # import's mapping saved since, writes no row at all.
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

    # The rules judge what this import wrote - after any verdict it sent back to open - and
    # anything else still undecided (E33/F03/S02), returning a rule's rejection to open only for an
    # importer who may overturn one (E38/F06/S01).
    judged_market = market_from_document(market_doc)
    verdicts = RejectionRules.judge(
        RejectionRules.Rulebook(judged_market), market_id,
        overturns=_overturns(by, judged_market), arrival=arrival)

    # Only now, the rows written: a draft's first import is its way into Review (E38/F04/S01).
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
    """Each imported vendor's "From your sheet" line, from the organizer's own column; the latest
    row of a vendor's wins, as their answers do."""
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
    """Store the mapping by header text, for the next import to restore, on the market as
    ``market_doc`` read it: its phase, and the mapping it held.

    Raises:
        MarketChanged: the market moved, or another mapping was saved, since it was read.
    """
    key = market_doc_key("import_mapping")
    write_market(market_doc, {"$set": {key: mapping_payload(headers, resolved, resolutions)}},
                 holds=(key,))


def mapping_payload(
    headers: Sequence[str],
    resolved: Dict[str, List[int]],
    resolutions: Dict[str, Dict[str, Optional[str]]],
    made_by: MappingAuthor = MappingAuthor.IMPORT,
) -> Dict[str, Any]:
    """A mapping as it is stored: by header text, never position. The one format there is - the
    import saves it, and a market started from a CSV saves the same thing (E24/F03/S03), saying
    that it did."""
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
