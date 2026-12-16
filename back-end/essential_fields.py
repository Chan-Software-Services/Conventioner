"""The essential application-form questions: the answers the assignment solver reads directly.

Every application form asks these, whatever else the organizer builds. If the assignment
algorithm reads it, it is essential - that test is mechanical, and five fields pass it:

  - email                    -- the applicant's identity; captured at sign-in, not asked here
  - essential_available_dates -- which market dates the applicant CAN attend (capability)
  - essential_max_dates       -- at most how many dates they WANT (appetite; not capability)
  - essential_tier_preference -- which tiers they ACCEPT (a hard filter, not a ranking)
  - essential_table_choice    -- a whole table, half a table, or either
  - essential_table_share_email -- who they would like to share a table with (OPTIONAL)
  - essential_section_ranking -- section preference, best first
  - essential_table_type_ranking -- table type preference, best first

Tier and section are answered differently on purpose. A tier determines what the applicant pays
for a table on a given day, so it is a hard filter: a vendor is never placed at a tier they did
not accept, even if that leaves them unassigned - hence a SET of accepted tiers. A section is a
preference: a vendor gets their highest-ranked section still available and is never left
unassigned merely because it filled up - hence a total ranking.

This module is the single owner of that contract: the reserved answer keys, the derivation of
what the questions offer, the validation of an applicant's answers, and the freeze that stops
the offering from moving under recorded answers.

The offering is never an independent list: it is the market plan itself. Dates come from
``SetupObject.market_dates``, sections from ``SetupObject.sections``, tiers from
``SetupObject.tiers``, and table types from the stub (``STUB_TABLE_TYPE``) until the form reads
the market's own (``SetupObject.table_types``, T257).

Freeze semantics (the D9 principle extended to the offering): while no applicant has recorded
an answer, the offering follows the market plan live - an organizer edits their plan and the
form follows. The first accepted answer freezes the offering it was validated against onto
``applicationForm.essentialOptions`` (camelCase, like the whole market document) - written
atomically before the answer itself is stored, so no answer ever lands against an unfrozen
offering - and every later read serves that snapshot, so an applicant can never have answered
a question that moved. There is deliberately no way to refresh it afterwards.
"""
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

# Custom builder fields may never use this prefix: the essential answers live beside the custom
# answers in ``Application.form_data``, and a custom field that shadowed one would corrupt what
# the solver reads.
ESSENTIAL_KEY_PREFIX = "essential_"

# Identity, and the one essential question that is not a solver input. Every market needs to know
# who it is placing, and every organizer's form already asks: the committed Fall 2025 export
# carries "Full Legal Name" and "Preferred Name" as columns 4 and 5, and this product used to drop
# both because it had nowhere to put them.
#
# ONE field, never first + last. Both of those columns hold WHOLE names, so a required first-name
# field would receive "Ana Rivera" for all 232 rows, and splitting on whitespace is a guess the
# product would make 232 times and get wrong on every "van der Berg", "Maria del Carmen" and
# mononym. This is identity; being confidently wrong is worse than being incomplete.
FULL_NAME_KEY = "essential_full_name"

# The name a vendor is CALLED, as against the one on their identification (E19/F02/S01).
#
# The committed export carries it as the column beside the legal name, and `readable-journey`
# ticket 02 said the product "drops both because it has nowhere to put them" - then built a home
# for the legal name only. What that ticket deferred was a TRADING name (`Paper & Pine` rather than
# `Ana Rivera`), which is a different thing and does not cover this.
#
# Essential but NOT required: asked of everyone, answerable by nobody without consequence, which is
# the shape TABLE_SHARE_EMAIL_KEY already has. Asked unconditionally, following the legal name,
# because identity does not depend on the plan.
PREFERRED_NAME_KEY = "essential_preferred_name"

# The name a vendor TRADES under (`Paper & Pine` rather than `Ana Rivera`), which is what some name
# tags at the door carry (T502, ADR 0042). Asked of everyone with no switch, right after the
# preferred name, and never required: most vendors trade under their own name.
#
# It is never the name a vendor is called by: ``display_name`` does not read it, and the door
# shows it as a second line under that name.
#
# STORED ONLY WHEN GIVEN, and it is the one essential answer that is: see ``_store_business_name``.
# Read its value through ``business_name`` wherever absent and blank must be one case.
BUSINESS_NAME_KEY = "essential_business_name"

# Answers that mean "none": a per-day grid's cell for "not on this day" (the import's, bug 26, whose
# applicant form offers "Not available"), and a business name that is no business name (T502).
# Compared lowercased and stripped. The one set: ``csv_import`` reads it from here.
NONE_WORDS = {"none", "n/a", "na", "not available", "unavailable", "-"}

AVAILABLE_DATES_KEY = "essential_available_dates"
MAX_DATES_KEY = "essential_max_dates"
TIER_PREFERENCE_KEY = "essential_tier_preference"
TABLE_CHOICE_KEY = "essential_table_choice"
TABLE_SHARE_EMAIL_KEY = "essential_table_share_email"
# The applicant's own words in answer to the table-share question (E27/F01/S01). The question asks
# for an exact address and real answers wrap one in a sentence, so the address the solver pairs on
# is read out of the answer into TABLE_SHARE_EMAIL_KEY and the words are kept here, for the
# organizer. Not a question of its own: no import column or form field targets it.
TABLE_SHARE_ANSWER_KEY = "essential_table_share_answer"
# Any further addresses the answer names, in the order written; TABLE_SHARE_EMAIL_KEY holds the
# first. Which of them is the partner depends on who applied, so the pairing chooses: the first
# that belongs to an applicant (the user's ruling on the November 2026 export, where five answers
# named two addresses).
TABLE_SHARE_ALSO_KEY = "essential_table_share_also"
SECTION_RANKING_KEY = "essential_section_ranking"
TABLE_TYPE_RANKING_KEY = "essential_table_type_ranking"
# What the vendor needs beyond their table - an extra chair, an outlet - in their own words (E31/F04,
# map ticket 03). Asked of everyone unless the organizer switches it off, never required, and never
# read by the solver: it is for whoever stands at the door. The organizer's own notes on a vendor are
# a different thing and live elsewhere (``vendor_notes``), because the vendor never sees those.
REQUEST_KEY = "essential_request"

# The labels the applicant sees, shared with error messages so a validation failure names the
# question exactly as the form asked it.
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

# Every table holds one full-table vendor or two halves, so these three are the whole space.
# Unlike the other offerings this one is not plan-derived: the organizer does not choose it.
TABLE_CHOICE_FULL = "full"
TABLE_CHOICE_HALF = "half"
TABLE_CHOICE_EITHER = "either"
TABLE_CHOICES = (TABLE_CHOICE_FULL, TABLE_CHOICE_HALF, TABLE_CHOICE_EITHER)

# The sentence the applicant read beside each choice, mirrored by ``TABLE_CHOICES`` in
# ``front-end/src/utils/essentialFields.ts``. Storage keeps the code; this is the one name the
# answer has wherever a human reads it back.
#
# The CSV importer needs it most. It used to match an imported cell against the code, so a column
# exported from the very form this product publishes - full of "A whole table to myself" - was
# reported as not matching the market, and the only correction on offer was ``full``: a word the
# applicant never saw and the organizer had no reason to connect to the sentence in front of them.
TABLE_CHOICE_LABELS = {
    TABLE_CHOICE_FULL: "A whole table to myself",
    TABLE_CHOICE_HALF: "Half a table, shared",
    TABLE_CHOICE_EITHER: "Either is fine",
}


def table_choice_labels() -> List[str]:
    """Every table choice as the applicant saw it, in the order the form offers them."""
    return [TABLE_CHOICE_LABELS[choice] for choice in TABLE_CHOICES]


def table_choice_for_label(text: Any) -> Optional[str]:
    """The stored code for a choice named as the applicant saw it, or None for anything else.

    The code is accepted too, so a file that already holds ``full`` is not sent round the
    reconciliation screen to be told it means ``full``.
    """
    normalized = str(text or "").strip().casefold()
    for code, label in TABLE_CHOICE_LABELS.items():
        if normalized in (code, label.casefold()):
            return code
    return None


# STUB until table types are made real. Table type is a property of an individual TABLE, not of
# its section - any table in any section may be any type - so only a layout can truly describe it.
# The market's types now live in ``setupObject.tableTypes`` and each layout's table names one
# (T257), but the form and the solver do not read them yet: a follow-up makes them. Until then
# every market offers exactly one type, so the ranking is suppressed by the fewer-than-two rule and
# the question is never asked. The field and its validation stay in place; only a real offering is
# missing.
STUB_TABLE_TYPE = "Standard"


# The answers a change to which invalidates a review. An organizer approved a vendor on the
# strength of what they saw; if their availability or tier moves afterwards, the approval is stale
# and the solver would place someone against constraints nobody accepted. Kept here, beside the
# contract itself, so there is one list rather than one per caller.
#
# The names, the business name and the request are deliberately absent, and so is every custom
# answer: a corrected spelling or Instagram handle changes nothing the solver reads, so updating
# one asks no assignment row and sends nobody back to review. That stops being true of a custom
# answer when priority rules can name a custom field (E02), at which point a market's priority
# targets join this set.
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


# Every essential question with its label, in the order the form asks them. The import lists its
# targets in this order and the CSV proposal lists the questions no column answers in it; one list,
# so neither can drift from the other.
ESSENTIAL_QUESTIONS = (
    # First, and asked by every market: a column of names maps straight across, which is what the
    # Fall 2025 export's "Full Legal Name" had nowhere to go before.
    (FULL_NAME_KEY, FULL_NAME_LABEL),
    # The column beside it in that same export, which had nowhere to go until E19/F02/S01.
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


# Every essential question except the table-share partner, which is optional by design: most
# applicants have nobody in mind, and one who names nobody is paired with whoever else wants a
# half table.
#
# Stated in full rather than derived from ``SOLVER_RELEVANT_KEYS``. It used to be
# ``tuple(key for key in SOLVER_RELEVANT_KEYS if key != TABLE_SHARE_EMAIL_KEY)`` - required-ness
# DEFINED AS solver-relevance-minus-one - and the name broke that: it is required because identity
# is, and it is not solver-read, so correcting a spelling must not invalidate a review.
REQUIRED_ESSENTIAL_KEYS = (
    FULL_NAME_KEY,
    AVAILABLE_DATES_KEY,
    MAX_DATES_KEY,
    TIER_PREFERENCE_KEY,
    TABLE_CHOICE_KEY,
    SECTION_RANKING_KEY,
    TABLE_TYPE_RANKING_KEY,
)


# The only essential questions a market may declare it does not ask (E01/F06).
#
# Both are RANKINGS, and that is the whole of the rule. The solver gives a vendor their best-ranked
# option still open and never excludes anyone for a ranking, so declaring one unasked and storing a
# uniform default changes nothing but the tie-break. Available dates, tier preference and table
# choice are constraints: a default there invents a commitment the applicant never made, and the
# solver acts on it - placing someone on a day they cannot attend, or at a price they refused.
#
# Adding a key here means asserting that same property of it. Do not add one without it. The request
# has it trivially: the solver never reads it, so leaving it unasked changes nothing it decides.
UNASKABLE_ESSENTIAL_KEYS = (SECTION_RANKING_KEY, TABLE_TYPE_RANKING_KEY, REQUEST_KEY)


def display_name(form_data: Dict[str, Any]) -> str:
    """The name to call this vendor: the one they chose, or the one on their identification.

    ONE statement of that rule (E19/F02/S01). Every surface that shows a vendor renders through
    `VendorIdentity`, which is handed the name this produces - so the choice is made once, here,
    beside the contract that defines both keys, rather than in each screen that shows a person.

    The review card is the exception and shows BOTH, labelled: an organizer deciding about a
    person is doing something different from an organizer scanning a list.
    """
    preferred = str(form_data.get(PREFERRED_NAME_KEY) or "").strip()
    return preferred or str(form_data.get(FULL_NAME_KEY) or "").strip()


def business_name(form_data: Dict[str, Any]) -> str:
    """The business name these answers give, or ``""`` when they give none (T502).

    ONE statement of "none", as ``display_name`` is of the name: the key is absent where the vendor
    gave no business name, holds ``""`` where an organizer's update removed one, and may hold
    anything in a document written by hand. The door, the export and the public map read the key
    through here, and the drawer and the review search through the front end's ``businessName``, so
    none of them draws an empty line for one of those and a real line for another.
    """
    given = form_data.get(BUSINESS_NAME_KEY)
    return given.strip() if isinstance(given, str) else ""


def reconciled_dates_and_tiers(tier_answer: Any, available_dates: Any) -> Tuple[Any, Any]:
    """The stored shape of a dates-and-tiers answer, whichever way the form asked for it.

    There are two ways to ask, and they converge here so that everything downstream - the solver,
    the review card, the applicant's own dashboard, the importer - reads exactly one shape.

    **A per-date grid** is what an organizer's own form produces: one question per day whose cell
    carries the tiers, or "None" when the vendor cannot attend. That single grid answers BOTH
    questions, so availability is read from it rather than demanding a second answer the form never
    had: the dates you named tiers for are the dates you are available. The two are still stored
    separately and still have to agree; this is what makes them agree by construction.

    **A flat list** is what a form that asked once produces - "which tiers will you accept?" - and
    it means those tiers on every date the vendor is available.

    Anything else is carried through untouched. A missing or unrecognised answer is the validator's
    to refuse, in the applicant's own words, rather than this function's to guess at.

    This is the ONE statement of the rule. It lived inline in the CSV import path until the
    applicant form began producing the same shapes (E19/F01/S02), and two copies of it - here and
    in the importer, or here and in `essentialFields.ts` - is the drift that would surface as the
    solver rejecting answers the form had just accepted.
    """
    if isinstance(tier_answer, list):
        dates = list(available_dates or [])
        # A fresh list per date: one shared list is one edit away from changing every day at once.
        return {date: list(tier_answer) for date in dates}, dates

    if isinstance(tier_answer, dict) and not available_dates:
        return tier_answer, [date for date, names in tier_answer.items() if names]

    return tier_answer, available_dates


def unaskable_essential_error(keys: Optional[List[str]]) -> Optional[str]:
    """Why this market may not declare these questions unasked, or None.

    The refusal names the key, because the caller is an organizer mapping a spreadsheet and the
    key is what they chose.
    """
    for key in keys or []:
        if key not in UNASKABLE_ESSENTIAL_KEYS:
            return (
                f"'{key}' cannot be left unasked. Only a preference ordering may be "
                f"({', '.join(UNASKABLE_ESSENTIAL_KEYS)}); every other essential question decides "
                "where or whether a vendor is assigned, so a default would answer for them."
            )
    return None


def asks_ranking(offered: Any) -> bool:
    """Is a ranking over this offering actually a question?

    Fewer than two options is not: there is exactly one order, so asking for it gains nothing
    and asking someone to rank a list of one reads as a bug. This is the offering-empty rule
    generalised, and it applies to rankings only - a single offered date or tier is still a real
    question, because the applicant may be unable or unwilling to take it.
    """
    return len(offered or []) >= 2


def asked_essential_keys(options: EssentialFormOptions) -> frozenset:
    """Which essential questions an offering actually asks.

    A question with nothing to offer is not asked, so it is not required and stores its empty
    value. This is the one statement of that rule: ``validated_essential_answers`` applies it
    when accepting an applicant's answers, and the solver's input translation applies it when
    deciding whether an approved application is complete enough to place. Two copies of it would
    drift, and the drift would show up as the solver rejecting answers the form had accepted.

    Note what ``dates`` gates. A market with no dates has nothing to be assigned to, so the
    questions about how many dates the applicant wants and how they want to occupy a table are
    not questions either.
    """
    # The name is the one question with NO condition, and that is deliberate rather than an
    # oversight: every other essential question is gated on the plan offering something to answer
    # about, and identity does not depend on the plan. A market with no dates, no tiers and no
    # sections still needs to know who is applying.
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
    # A question the market has declared it does not ask is not asked - the last word, and the
    # reason this lives here rather than in each caller. Only rankings can reach this list
    # (``unaskable_essential_error`` is what enforces that on the way in), so removing one can
    # never drop a constraint the solver relies on.
    return frozenset(asked - set(options.unasked or []))


def plan_derived_asked_keys(options: EssentialFormOptions) -> frozenset:
    """The asked questions that depend on the market plan offering something.

    Identity does not, which is why the names and the business name are excluded here and only here.

    Two readers, and they must stay the same two: ``FormHasFieldsGuard``, which blocks a market
    from opening applications when its form asks nothing, and ``application_write._asks_nothing``,
    which refuses an application to such a market. What both are really asking is whether the
    market plan offers anything to apply *for*. A name asked unconditionally means the essential
    count is never zero, so reading ``asked_essential_keys`` here would make both of them unable
    to say no - silently, with their docstrings still claiming otherwise.
    """
    return asked_essential_keys(options) - {
        FULL_NAME_KEY, PREFERRED_NAME_KEY, BUSINESS_NAME_KEY, REQUEST_KEY}


def offering_for_key(key: str, options: EssentialFormOptions) -> List[str]:
    """What a given essential question offered, so an answer can be checked against it.

    Returns an empty list for the questions whose answer is not drawn from the market plan
    (how many dates, how to occupy a table, who to share with); those are validated by shape,
    not by membership.
    """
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
    """Trimmed, non-blank, order-preserving unique strings from a stored list answer."""
    return _unique_names(values)


def _unique_names(values: Any) -> List[str]:
    """Trimmed, non-blank, order-preserving unique strings."""
    seen: List[str] = []
    if not isinstance(values, list):
        return seen
    for value in values:
        text = str(value or "").strip()
        if text and text not in seen:
            seen.append(text)
    return seen


def essential_options_from_setup(setup: Optional[Dict[str, Any]]) -> EssentialFormOptions:
    """The essential questions' offering, read from the market plan.

    ``setup`` is a snake_case dict of ``SetupObject`` (a ``model_dump()``, or a stored
    ``setupObject`` converted through ``convert_keys_to_snake_case``). A market with no plan
    yet offers nothing - the applicant form omits questions whose offering is empty.
    """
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

    # STUB: one type for every market, whatever its setupObject.tableTypes. See STUB_TABLE_TYPE.
    table_types = [STUB_TABLE_TYPE]

    return EssentialFormOptions(
        dates=dates, sections=sections, table_types=table_types, tiers=tiers,
    )


def _with_unasked(options: EssentialFormOptions, unasked: List[str]) -> EssentialFormOptions:
    """Carry the form's declaration onto the offering, whether frozen or live.

    The declaration lives on the form because it is the organizer's, and durable. It is carried on
    the OPTIONS because ``asked_essential_keys`` takes only an offering - so every caller of that
    one rule sees it without knowing it exists.
    """
    if not unasked:
        return options
    return options.model_copy(update={"unasked": unasked})


def effective_essential_options(market_doc: Dict[str, Any]) -> EssentialFormOptions:
    """What the essential questions offer for this market, frozen or live.

    A stored snapshot (``applicationForm.essentialOptions``) wins: it is what an applicant's
    recorded answers were validated against, and it never moves. Absent one, the offering is
    the market plan as it stands.

    Callers hand in the raw stored (camelCase) market document; the projection must include
    ``applicationForm`` and ``setupObject``.
    """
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
    """``effective_essential_options`` over a parsed ``Market``: same rule, other representation.

    A frozen snapshot on the form wins; absent one, the offering is the market plan as it
    stands.
    """
    form = market.application_form
    unasked = list(form.unasked_essentials) if form is not None else []
    if form is not None and form.essential_options is not None:
        return _with_unasked(form.essential_options, unasked)
    setup = market.setup_object.model_dump() if market.setup_object else None
    return _with_unasked(essential_options_from_setup(setup), unasked)


def essential_options_from_snapshot(snapshot: Dict[str, Any]) -> EssentialFormOptions:
    """Parse a stored (camelCase) ``essentialOptions`` snapshot."""
    data = convert_keys_to_snake_case(snapshot)
    return EssentialFormOptions(
        dates=_unique_names(data.get("dates")),
        sections=_unique_names(data.get("sections")),
        table_types=_unique_names(data.get("table_types")),
        tiers=_unique_names(data.get("tiers")),
    )


def essential_options_payload(options: EssentialFormOptions) -> Dict[str, Any]:
    """The camelCase wire/persisted shape of an offering."""
    return convert_keys_to_camel_case(options.model_dump())


def freeze_essential_options(
    markets_collection: Any, market_id: str, options: EssentialFormOptions,
) -> None:
    """Persist the offering the first recorded answer was validated against.

    Written once: the filter matches only while no snapshot is stored - ``None`` in a Mongo
    filter matches both a missing key and the explicit ``null`` the form save writes - so the
    first applicant save is the freeze point and concurrent saves cannot fight over it. The
    form must already be an object on the document - a dot-path ``$set`` onto a market with no
    form would conjure a fieldless one.
    """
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
    """Freeze the offering and return the one that actually governs the save.

    Called before an applicant's answers are persisted, so no answer can ever be recorded
    against an unfrozen offering. The freeze attempt is atomic and first-writer-wins; the
    re-read serves whichever snapshot won (ours, or a concurrent save's). A caller must
    re-validate its answers when the returned offering differs from the one it validated
    against, because that means another save froze a different offering first.
    """
    freeze_essential_options(markets_collection, market_id, options)
    form_key = market_doc_key("application_form")
    setup_key = market_doc_key("setup_object")
    market_doc = markets_collection.find_one(
        live({"id": market_id}), {form_key: 1, setup_key: 1},
    )
    return effective_essential_options(market_doc or {})


# -- Applicant answer validation ---------------------------------------------------------------


def validated_essential_answers(
    incoming: Dict[str, Any], options: EssentialFormOptions, *, limit_required: bool = True,
) -> Tuple[Optional[str], Dict[str, Any]]:
    """Validate an applicant's essential answers against what the form offered.

    Returns ``(error_message, stored_answers)``; when ``error_message`` is not None the save
    must be refused. Questions whose offering is empty are not asked, so they are not required
    and store their empty value.

    ``limit_required=False`` accepts no answer to "Number of dates you want" and stores None,
    meaning no personal limit: the applicant is bounded only by the dates they can attend and the
    market's ceiling. That is for a row imported from a form that never asked, which most real
    forms did not (E26/F02/S03, bug 24). The online form always asks, so it always requires it.

    STUBBED PRODUCT DECISIONS (deliberately minimal until the product owner rules):
      - Rankings are TOTAL: an applicant ranks every offered section / table type, and the
        stored list must be a permutation of the offering. A partial ranking ("only the ones I
        want") is not accepted yet.
      - ``max_dates`` is bounded by the number of OFFERED dates only. Its relation to the
        applicant's own available dates is not validated here; a consumer should treat the
        effective cap as ``min(max_dates, len(available_dates))``.
    """
    stored: Dict[str, Any] = {}
    for _key, step in _essential_steps(incoming, options, stored, limit_required):
        error = step()
        if error:
            return error, {}
    return None, stored


def essential_answer_errors(
    incoming: Dict[str, Any], options: EssentialFormOptions, *, limit_required: bool = True,
) -> List[str]:
    """Every reason these answers would be refused, not only the first.

    For the import's report of a skipped row: naming one problem at a time meant an organizer who
    fixed it in the spreadsheet met the next on the next attempt (bug 40). The same steps as
    ``validated_essential_answers``, so the two cannot disagree; the tiers, which are judged
    against the dates, are not judged when the dates themselves were refused.
    """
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


#: Each essential question an organizer may update (E41/F01/S02), by the key the form answers it
#: under, and the stored answers that answer writes. The table-share question is answered in words,
#: and stores the words and the addresses read out of them; every other question stores itself.
UPDATABLE_ESSENTIAL_QUESTIONS = {
    **{key: (key,) for key, _label in ESSENTIAL_QUESTIONS},
    TABLE_SHARE_EMAIL_KEY: (TABLE_SHARE_EMAIL_KEY, TABLE_SHARE_ALSO_KEY, TABLE_SHARE_ANSWER_KEY),
}

#: The answers each validation step judges together: the dates and the tiers on each must agree,
#: so changing either judges both. The two names are judged apart, each on its own step.
_JUDGED_TOGETHER = {
    AVAILABLE_DATES_KEY: {AVAILABLE_DATES_KEY, TIER_PREFERENCE_KEY},
    TIER_PREFERENCE_KEY: {AVAILABLE_DATES_KEY, TIER_PREFERENCE_KEY},
}


def validated_essential_update(
    current: Dict[str, Any], incoming: Dict[str, Any], options: EssentialFormOptions,
    *, limit_required: bool,
) -> Tuple[Optional[str], Dict[str, Any]]:
    """An organizer's update of some essential answers (E41/F01/S02), held to the form's rules.

    ``current`` is the application's answers as they read now and ``incoming`` the questions
    updated, keyed as ``UPDATABLE_ESSENTIAL_QUESTIONS``; the update is judged together with the
    answers it leaves, so a day ticked with no tiers is refused in the form's own words. Only the
    steps whose answers the update touches are judged: an answer it leaves as it stood is the
    vendor's, and not the organizer's to be refused for.

    ``limit_required`` says whether "Number of dates you want" is required, and is the caller's to
    decide: the empty answer is allowed where it already reads as empty or the vendor's own answer
    is empty (an imported row from a form that never asked holds no limit, bug 24), so it may be
    set back to none where a number was put over it.

    Returns ``(error_message, stored)``, ``stored`` holding the stored answers the updated
    questions write, as the form stores them. The business name is the one exception: the form
    stores no key for a blank one, and an update of it left blank is ``""``, standing over the
    vendor's answer, since no key cannot say "the organizer removed it" (``business_name`` reads
    both as none).
    """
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
    """Each essential question's check, in the order the form asks them, writing ``stored``."""
    # A question the market declared it does not ask offers nothing, which is the path
    # ``_validate_ranking`` already takes for a question with nothing to offer: it stores the empty
    # value and requires no answer. Routing "unasked" through the SAME path rather than adding a
    # second one is what keeps ``asked_essential_keys`` the one statement of requiredness.
    asked = asked_essential_keys(options)

    def share_email() -> Optional[str]:
        return _store_table_share_email(incoming, options, stored)

    def request() -> Optional[str]:
        # Optional free text, stored stripped, and empty when unasked or unanswered: one shape for
        # every reader, as the preferred name has (the business name alone is absent when empty).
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
    """The applicant's full name, required on every save because identity does not depend on the plan.

    Stored stripped and otherwise exactly as written: a name is not a value drawn from an offering
    and there is nothing to match it against, so there is nothing here to normalize beyond the
    whitespace a form adds.

    Only NEW saves are held to this. Stored applications are not re-validated, and the solver names
    the keys it reads explicitly rather than looping over everything the form asks - so an
    application written before the name existed still assigns, which is what makes this need no
    migration.

    The preferred name is stored by its own step, judged apart from this one: an organizer's
    preferred-name-only update of a stored application with no full name is not refused for it.
    """
    raw = incoming.get(FULL_NAME_KEY)
    value = str(raw).strip() if raw is not None else ""
    if not value:
        return f"'{FULL_NAME_LABEL}' is required."
    stored[FULL_NAME_KEY] = value
    return UsageLimits.answer_refusal(FULL_NAME_LABEL, value)


def _store_preferred_name(incoming: Dict[str, Any], stored: Dict[str, Any]) -> Optional[str]:
    """The name a vendor is called, optional and refused only for its length.

    Stored as the empty string rather than left absent, so every reader compares one shape - the
    same way an unasked ranking stores its empty value.
    """
    preferred = incoming.get(PREFERRED_NAME_KEY)
    stored[PREFERRED_NAME_KEY] = str(preferred).strip() if preferred is not None else ""
    return UsageLimits.answer_refusal(PREFERRED_NAME_LABEL, stored[PREFERRED_NAME_KEY])


def _store_business_name(incoming: Dict[str, Any], stored: Dict[str, Any]) -> Optional[str]:
    """The name a vendor trades under, optional and refused only for its length: stored stripped when one was
    given, and NO KEY AT ALL when it is blank, missing or exactly a none word
    (``given_business_name``).

    Every other optional answer stores its empty value, and this one must not. An applicant's save
    and an import compare the whole stored ``form_data`` (``application_status._answers_move``,
    ``csv_import._unchanged``), so a key written as ``""`` on every save would make every
    application stored before the question existed read as changed, and send each person's approval
    or rejection back to open on an unchanged file. Absent when empty, an application that never
    gave one is stored exactly as it was before (ADR 0042).
    """
    given = given_business_name(incoming.get(BUSINESS_NAME_KEY))
    if given:
        stored[BUSINESS_NAME_KEY] = given
    return UsageLimits.answer_refusal(BUSINESS_NAME_LABEL, given)


def given_business_name(answer: Any) -> str:
    """The business name an answer gives, as it is stored: stripped, or ``""`` for none.

    None is a blank, a value that is not text, and an answer that is exactly one of the
    ``NONE_WORDS`` in any capitals (T502): an applicant who wrote "N/A" trades under
    no business name and has no line under their name. One that only holds such a word, "N/A
    Studios", is a name. The form, the import, an organizer's update and the business name
    migration (``migrations/migrate_business_name.py``) all store through here.
    """
    given = business_name({BUSINESS_NAME_KEY: answer})
    return "" if given.lower() in NONE_WORDS else given


def _validate_tiers_per_date(
    incoming: Dict[str, Any], options: EssentialFormOptions, stored: Dict[str, Any],
) -> Optional[str]:
    """Which tiers the applicant accepts, ON EACH DATE they can attend.

    Tier is a hard filter and it sets the price, so this is answered per date rather than once for
    the whole application. A single set for the market would let the solver place someone at a tier
    they offered on one day and charge them for it on another - and a real form promises the
    opposite, in writing, to the applicant.

    Availability is still its own answer, so the two have to agree: every available date needs
    tiers, and no other date may carry any. Disagreement is refused rather than reconciled, because
    either reconciliation invents an answer - dropping a date the applicant ticked, or adding one
    they did not.
    """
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
        # Stored in the market plan's order, so every consumer reads one canonical ordering - the
        # same rule the flat answer followed before it became per-date.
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
    """An answer that ACCEPTS some of what is offered: at least one, nothing invented, no repeats.

    Unlike a ranking this is deliberately not total - accepting a subset is a complete answer.
    That is what separates the hard filters (dates, tiers) from the preferences (sections, table
    types): what an applicant leaves out here, they are refusing.

    Because the accepted values are an explicit list of offered names, membership is exact. The
    tier check the solver used to make was ``table.tier.name in <the applicant's answer string>``,
    a substring test in which a tier named 'A' matched an answer of 'AB'; that confusion is not
    expressible in this shape.
    """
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

    # Stored in the market plan's order, so every consumer reads one canonical ordering.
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
    """Whole table, half a table, or either.

    Gated on the dates offering for the same reason ``max_dates`` is: a market with no dates has
    nothing to be assigned to, so there is no question to ask. The choices themselves are fixed -
    they describe how a table can be occupied, which is not the organizer's to configure.

    Required when asked, because the half-table machinery has no default that is safe to guess:
    seating someone at half a table they did not ask for, or holding a whole one for someone who
    would have shared, are both worse than making them answer.
    """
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
    """Who the applicant would like to share a table with. Optional, and usually empty.

    Refused only for the length of the words (``usage_limits.answer_refusal``), never for what they
    say: most applicants have nobody in mind, and one who names nobody is
    paired with whoever else wants a half table - possibly a stranger. An answer the product cannot
    read an address out of falls back to that same behaviour, so a typo costs the pairing, not the
    application; the organizer is told (E27/F01/S03).
    """
    stored.update(table_share_answers(incoming.get(TABLE_SHARE_EMAIL_KEY) if options.dates else None))
    return UsageLimits.answer_refusal(TABLE_SHARE_EMAIL_LABEL, stored[TABLE_SHARE_ANSWER_KEY])


def table_share_answers(raw: Any) -> Dict[str, Any]:
    """A table-share answer as it is stored: the addresses the solver pairs on, read out of the
    applicant's words in the order written, and the words, which the organizer reads. The write
    and its migration (``migrations/migrate_table_share_answer.py``) both store exactly this.
    """
    answer = str(raw).strip() if raw is not None else ""
    addresses = partner_addresses(answer)
    return {
        TABLE_SHARE_EMAIL_KEY: addresses[0] if addresses else "",
        TABLE_SHARE_ALSO_KEY: addresses[1:],
        TABLE_SHARE_ANSWER_KEY: answer,
    }


def answered_table_share(form_data: Dict[str, Any]) -> bool:
    """Did this application answer the table-share question at all?

    The words where they were kept; an application written before they were holds its answer, as
    typed, in the address field until the migration has run.
    """
    words = form_data.get(TABLE_SHARE_ANSWER_KEY, form_data.get(TABLE_SHARE_EMAIL_KEY))
    return bool(str(words or "").strip())


# An address as people type one into a sentence. The domain must end in a label, so the full stop
# that ends "share with ana@example.com." is not part of it.
_ADDRESS_IN_TEXT = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")


def partner_addresses(answer: Any) -> List[str]:
    """Every address in a table-share answer, lowercased, once each, in the order written.

    Lowercased because applicant addresses are stored lowercased at import, and the pairing
    compares the two.
    """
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
    # See ``asks_ranking``: fewer than two options is not a question.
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
        # Stub: total ranking required (see the module docstring).
        missing = [value for value in offered if value not in ranked]
        return f"'{label}' must rank every option. Missing: {', '.join(missing)}"

    stored[key] = ranked
    return None
