import csv
import io
import logging
import re
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple

import api.applications as ApplicationsApi
import api.discord_connection as DiscordApi
import api.market_actions as Actions
import api.markets as MarketsApi
import api.payments as PaymentsApi
import application_status as ReviewState
import essential_fields as EssentialFields
import payments as Payments
import pricing as Pricing
from assignment.csv_output import as_text_cell
from client_errors import BadRequestError
from datatypes import Application, DiscordConnection, FormField, Market
from utils.email_address import normalized_email
from utils.request_body import string_field

logger = logging.getLogger(__name__)

PREVIEW_ROWS = 3

BYTE_ORDER_MARK = "\ufeff"


class ExportInvalid(BadRequestError):
    pass


STATUSES: List[Tuple[str, str]] = [
    ("open", "Open"),
    ("follow_up", "Needs follow-up"),
    ("approved", "Approved"),
    ("rejected", "Rejected"),
    ("added", "Added by hand"),
]
_STATUS_LABELS = dict(STATUSES)

_STATUS_BY_STATE = {
    ReviewState.State.OPEN: "open",
    ReviewState.State.FOLLOW_UP: "follow_up",
    ReviewState.State.APPROVED_BY_A_PERSON: "approved",
    ReviewState.State.APPROVED_ADDED: "added",
    ReviewState.State.REJECTED_BY_A_PERSON: "rejected",
    ReviewState.State.REJECTED_BY_A_RULE: "rejected",
}


def status_of(application: Application) -> str:
    return _STATUS_BY_STATE[ReviewState.state_of(application.model_dump())]


def _status_text(application: Application) -> str:
    return _STATUS_LABELS[status_of(application)]


ANSWER_PREFIX = "answer:"
DATE_PREFIX = "date:"

DEFAULT_COLUMNS = ["name", "email", "status"]

CHOICE_TYPES = ("select", "multi_select", "checkbox")


GROUPS: List[Tuple[str, str]] = [
    ("vendor", "Vendor"),
    ("answers", "Answers"),
    ("assignment", "Assignment"),
    ("payment", "Payment"),
    ("discord", "Discord"),
]


@dataclass(frozen=True)
class Column:
    id: str
    label: str
    cell: Callable[["Vendor"], str]
    group: str = "vendor"
    as_is: bool = False


@dataclass
class Vendor:
    application: Application
    seats: Dict[str, Any] = field(default_factory=dict)
    discord_shown: Optional[str] = None
    account: Optional[Dict[str, Any]] = None

    @property
    def email(self) -> str:
        return self.application.applicant_email.strip().lower()

    @property
    def answers(self) -> Dict[str, Any]:
        return ApplicationsApi.effective_answers(self.application)


def answer_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if isinstance(value, list):
        return ", ".join(str(item) for item in value if item is not None)
    return str(value)


def _answer_values(value: Any) -> List[str]:
    if isinstance(value, list):
        return [answer_text(item) for item in value]
    text = answer_text(value)
    return [text] if text else []


def _organizers_questions(market: Market) -> List[FormField]:
    fields = market.application_form.fields if market.application_form else []
    username_question = DiscordApi.asked_username_question(market)
    return sorted(
        (f for f in fields
         if not f.key.startswith(EssentialFields.ESSENTIAL_KEY_PREFIX)
         and f.key != username_question),
        key=lambda f: f.order,
    )


def _discord(market: Market) -> DiscordConnection:
    return market.discord or DiscordConnection()


def _market_dates(market: Market) -> List[str]:
    setup = market.setup_object
    return [market_date.date for market_date in setup.market_dates] if setup else []


_WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def date_heading(date: str) -> str:
    try:
        day = datetime.strptime(date, "%Y-%m-%d")
    except ValueError:
        return date
    return f"{_WEEKDAYS[day.weekday()]} {day.day} {_MONTHS[day.month - 1]}"


def _size_text(seat: Any) -> str:
    return "Half table" if "half" in seat.table_choice.lower() else "Full table"


SEAT_PARTS: List[Tuple[str, str, Callable[[Any], str]]] = [
    ("table", "table", lambda seat: seat.table_code),
    ("section", "section", lambda seat: seat.section),
    ("tier", "tier", lambda seat: seat.tier),
    ("size", "half or full", _size_text),
]


def _assignment_columns(market: Market) -> List[Column]:
    dates = _market_dates(market)

    def seat(date: str, part: Callable[[Any], str]) -> Callable[[Vendor], str]:
        return lambda vendor: part(vendor.seats[date]) if date in vendor.seats else ""

    return [
        *(
            Column(f"{DATE_PREFIX}{date}:{part_id}", f"{date_heading(date)} - {words}",
                   seat(date, part), "assignment")
            for date in dates
            for part_id, words, part in SEAT_PARTS
        ),
        Column("datesPlaced", "Dates assigned",
               lambda vendor: str(sum(1 for date in dates if date in vendor.seats)), "assignment"),
    ]


MINUS_SIGN = "\u2212"


def money_cell(cents: int, currency: Optional[str]) -> str:
    text = Pricing.money_text(cents, currency)
    return MINUS_SIGN + text[1:] if text.startswith("-") and text[1].isalpha() else text


def _offers_payment_states(market: Market) -> bool:
    pricing = market.setup_object.pricing if market.setup_object else None
    currency = pricing.currency if pricing else None
    return Payments.offers_payment_states(
        currency, PaymentsApi.accounts(market) if currency is None else {})


def _no_account(currency: Optional[str]) -> Dict[str, Any]:
    return Payments.account(currency, [], [])


def _payment_columns(market: Market) -> List[Column]:
    pricing = market.setup_object.pricing if market.setup_object else None
    currency = pricing.currency if pricing else None

    def groups(vendor: Vendor) -> str:
        lines = (vendor.account or {}).get("lines") or []
        return ", ".join(dict.fromkeys(line["group"] for line in lines if line.get("group")))

    def money(amount: Callable[[Dict[str, Any]], int]) -> Callable[[Vendor], str]:
        return lambda vendor: money_cell(amount(vendor.account or _no_account(currency)), currency)

    return [
        Column("priceGroup", "Price group", groups, "payment"),
        Column("owed", "Amount owed", money(lambda account: account["owedCents"]), "payment",
               as_is=True),
        Column("paid", "Amount paid", money(lambda account: account["paidCents"]), "payment",
               as_is=True),
        Column("stillOwed", "Still owed",
               money(lambda account: account["owedCents"] - account["paidCents"]), "payment",
               as_is=True),
    ]


def _discord_columns(market: Market) -> List[Column]:
    connection = _discord(market)
    columns = []
    question = DiscordApi.asked_username_question(market)
    if question:
        columns.append(Column(
            "discordUsername", "Discord username",
            lambda vendor: DiscordApi.tidied_username(answer_text(vendor.answers.get(question))),
            "discord"))
    if connection.checked_at:
        columns.append(Column(
            "discordState", "Discord state",
            lambda vendor: DiscordApi.STATE_LABELS.get(vendor.discord_shown or "", ""),
            "discord"))
    if connection.invite_link:
        link = connection.invite_link
        columns.append(Column("discordInvite", "Discord invite link", lambda _vendor: link,
                              "discord"))
    return columns


def offered_discord_states(market: Market) -> List[Dict[str, str]]:
    if not _discord(market).checked_at:
        return []
    return [{"id": state, "label": DiscordApi.STATE_LABELS[state]}
            for state in DiscordApi.SHOWN]


def offered_columns(market: Market) -> List[Column]:
    def answer(key: str) -> Callable[[Vendor], str]:
        return lambda vendor: answer_text(vendor.answers.get(key))

    return [
        Column("name", "Name", answer(EssentialFields.FULL_NAME_KEY)),
        Column("preferredName", "Preferred name", answer(EssentialFields.PREFERRED_NAME_KEY)),
        Column("businessName", EssentialFields.BUSINESS_NAME_LABEL,
               lambda vendor: EssentialFields.business_name(vendor.answers)),
        Column("email", "Email", lambda vendor: vendor.application.applicant_email.strip()),
        Column("status", "Status", lambda vendor: _status_text(vendor.application)),
        *(
            Column(f"{ANSWER_PREFIX}{question.key}", question.label or question.key,
                   answer(question.key), "answers")
            for question in _organizers_questions(market)
        ),
        *_assignment_columns(market),
        *_payment_columns(market),
        *_discord_columns(market),
    ]


def offered_questions(market: Market) -> List[Dict[str, Any]]:
    return [
        {
            "key": question.key,
            "label": question.label or question.key,
            "options": ["Yes", "No"] if question.type == "checkbox" else list(question.options),
        }
        for question in _organizers_questions(market)
        if question.type in CHOICE_TYPES
    ]


def _chosen_columns(asked: Any, offered: List[Column]) -> List[Column]:
    if asked is None:
        asked = DEFAULT_COLUMNS
    if not isinstance(asked, list) or not asked:
        raise ExportInvalid("Choose at least one column to export.")
    by_id = {column.id: column for column in offered}
    chosen = []
    for column_id in asked:
        if not isinstance(column_id, str) or column_id not in by_id:
            raise ExportInvalid("A column asked for is not one this market offers.")
        chosen.append(by_id[column_id])
    return chosen


PLACED = ("", "placed", "unplaced")
SIZES = ("", "full", "half")
PAYMENT_STATES = ("", *Payments.BALANCE_STATES)


@dataclass(frozen=True)
class Filters:
    statuses: Tuple[str, ...] = ()
    placed: str = ""
    date: str = ""
    section: str = ""
    tier: str = ""
    size: str = ""
    search: str = ""
    search_business_name: bool = False
    answers: Dict[str, Tuple[str, ...]] = field(default_factory=dict)
    follow_ups_of: str = ""
    discord: Tuple[str, ...] = ()
    payment: str = ""


def _text(body: Dict[str, Any], key: str, allowed: Optional[Tuple[str, ...]] = None) -> str:
    if key not in body:
        return ""
    value = string_field(body, key)
    if value is None or (allowed is not None and value not in allowed):
        raise ExportInvalid(f"The filter {key!r} is not one the export reads.")
    return value


def _strings(value: Any, key: str) -> Tuple[str, ...]:
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        raise ExportInvalid(f"The filter {key!r} is not one the export reads.")
    return tuple(value)


def _flag(body: Dict[str, Any], key: str) -> bool:
    value = body.get(key, False)
    if not isinstance(value, bool):
        raise ExportInvalid(f"The filter {key!r} is not one the export reads.")
    return value


def read_filters(body: Any, questions: List[Dict[str, Any]], requesting_user: str) -> Filters:
    if body is None:
        return Filters()
    if not isinstance(body, dict):
        raise ExportInvalid("The filters are not ones the export reads.")

    statuses = _strings(body.get("statuses", []), "statuses")
    if any(status not in _STATUS_LABELS for status in statuses):
        raise ExportInvalid("The filter 'statuses' is not one the export reads.")

    answers_asked = body.get("answers", {})
    if not isinstance(answers_asked, dict):
        raise ExportInvalid("The filter 'answers' is not one the export reads.")
    choice_keys = {question["key"] for question in questions}
    answers = {}
    for key, options in answers_asked.items():
        if key not in choice_keys:
            raise ExportInvalid("An answer filtered by is not a choice this market's form asks.")
        answers[key] = _strings(options, "answers")

    discord = _strings(body.get("discord", []), "discord")
    if any(state not in DiscordApi.SHOWN for state in discord):
        raise ExportInvalid("The filter 'discord' is not one the export reads.")

    return Filters(
        statuses=statuses,
        placed=_text(body, "placed", PLACED),
        date=_text(body, "date"),
        section=_text(body, "section"),
        tier=_text(body, "tier"),
        size=_text(body, "size", SIZES),
        search=_text(body, "search"),
        search_business_name=_flag(body, "searchBusinessName"),
        answers=answers,
        follow_ups_of=normalized_email(requesting_user) if _flag(body, "mine") else "",
        discord=discord,
        payment=_text(body, "payment", PAYMENT_STATES),
    )


def _seat_matches(seat: Any, filters: Filters) -> bool:
    return (
        (not filters.section or seat.section == filters.section)
        and (not filters.tier or seat.tier == filters.tier)
        and (not filters.size or filters.size in seat.table_choice.lower())
    )


def _placed_matches(vendor: Vendor, filters: Filters) -> bool:
    if filters.placed == "unplaced":
        return filters.date not in vendor.seats if filters.date else not vendor.seats
    if filters.placed == "placed":
        seats = (
            [vendor.seats[filters.date]] if filters.date in vendor.seats
            else [] if filters.date
            else list(vendor.seats.values())
        )
        return any(_seat_matches(seat, filters) for seat in seats)
    return True


def _search_matches(vendor: Vendor, needle: str, search_business_name: bool) -> bool:
    if not needle:
        return True
    names = [
        EssentialFields.display_name(vendor.answers),
        str(vendor.answers.get(EssentialFields.FULL_NAME_KEY) or ""),
    ]
    if search_business_name:
        names.append(EssentialFields.business_name(vendor.answers))
    return needle in vendor.email or any(needle in name.lower() for name in names)


def _followed_up_by(vendor: Vendor, address: str) -> bool:
    owner = vendor.application.follow_up_owner
    return (
        status_of(vendor.application) == "follow_up"
        and owner is not None
        and normalized_email(owner.email) == address
    )


def vendor_shown(vendor: Vendor, filters: Filters) -> bool:
    if filters.statuses and status_of(vendor.application) not in filters.statuses:
        return False
    if filters.follow_ups_of and not _followed_up_by(vendor, filters.follow_ups_of):
        return False
    if not _placed_matches(vendor, filters):
        return False
    if filters.payment and (vendor.account or _no_account(None))["balanceState"] != filters.payment:
        return False
    if filters.discord and vendor.discord_shown not in filters.discord:
        return False
    for key, options in filters.answers.items():
        if options and not set(_answer_values(vendor.answers.get(key))) & set(options):
            return False
    return _search_matches(vendor, filters.search.strip().lower(), filters.search_business_name)


def _vendors(market: Market, with_accounts: bool = False) -> List[Vendor]:
    seats: Dict[str, Dict[str, Any]] = {}
    for row in MarketsApi.derive_market_table_rows(market):
        for email in set(row.assignment):
            seats.setdefault(email.strip().lower(), {})[row.date] = row
    accounts = PaymentsApi.accounts(market) if with_accounts else {}

    docs = ApplicationsApi.list_applications_for_market(market.id)
    shown = DiscordApi.shown_vendors(market, docs)

    vendors = []
    for doc in docs:
        try:
            application = Application(**doc)
        except Exception:
            logger.warning("Export skipped an unreadable application %s", doc.get("id", "?"))
            continue
        vendor = Vendor(application)
        vendor.seats = seats.get(vendor.email, {})
        found = shown.get(application.id)
        vendor.discord_shown = found.shown if found else None
        vendor.account = accounts.get(normalized_email(vendor.email))
        vendors.append(vendor)
    return vendors


@dataclass
class Export:
    market: Market
    header: List[str]
    rows: List[List[str]]


def _build(market_id: str, body: Any, requesting_user: str) -> Export:
    market = MarketsApi._load_market_for(market_id, requesting_user, Actions.EXPORT_CSV)
    if not isinstance(body, dict):
        raise ExportInvalid("The export's request is not one it reads.")
    filters = read_filters(body.get("filters"), offered_questions(market), requesting_user)
    if filters.payment and not _offers_payment_states(market):
        filters = replace(filters, payment="")
    columns = _chosen_columns(body.get("columns"), offered_columns(market))
    with_accounts = bool(filters.payment) or any(column.group == "payment" for column in columns)
    rows = [
        [column.cell(vendor) if column.as_is else as_text_cell(column.cell(vendor))
         for column in columns]
        for vendor in _vendors(market, with_accounts)
        if vendor_shown(vendor, filters)
    ]
    return Export(market, [as_text_cell(column.label) for column in columns], rows)


def preview(market_id: str, body: Any, requesting_user: str) -> Tuple[Dict[str, Any], int]:
    export = _build(market_id, body, requesting_user)
    setup = export.market.setup_object
    return {
        "count": len(export.rows),
        "header": export.header,
        "rows": export.rows[:PREVIEW_ROWS],
        "offered": {
            "columns": [
                {"id": column.id, "label": column.label, "group": column.group}
                for column in offered_columns(export.market)
            ],
            "groups": [{"id": group, "label": label} for group, label in GROUPS],
            "defaultColumns": DEFAULT_COLUMNS,
            "statuses": [{"id": status, "label": label} for status, label in STATUSES],
            "dates": _market_dates(export.market),
            "sections": [section.name for section in setup.sections] if setup else [],
            "tiers": [tier.name for tier in setup.tiers] if setup else [],
            "questions": offered_questions(export.market),
            "discordStates": offered_discord_states(export.market),
            "paymentStates": [{"id": state, "label": label}
                              for state, label in Payments.BALANCE_STATES.items()]
                             if _offers_payment_states(export.market) else [],
        },
    }, 200


_DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def export(market_id: str, body: Any, requesting_user: str) -> Tuple[str, str]:
    built = _build(market_id, body, requesting_user)
    day = body.get("day")
    if not isinstance(day, str) or not _DAY.match(day):
        day = _today()

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(built.header)
    writer.writerows(built.rows)
    filename = MarketsApi._market_csv_filename(built.market.name, market_id, f"vendors_{day}")
    return BYTE_ORDER_MARK + buffer.getvalue(), filename
