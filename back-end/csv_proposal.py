import re
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import date, datetime
from typing import Any, Callable, Dict, List, Optional, Sequence, Set, Tuple

import essential_fields as EssentialFields
import typesafe_client as TypeSafe
import usage_limits as UsageLimits
from csv_import import (
    GRID_HEADER, NONE_WORDS, RESERVED_TARGETS, collapse_header, column_groups,
    UNTICKED, normalized_submitted_at, parse_csv, parse_date, resolve_value, split_options,
    tiers_answer_dates,
)
from datatypes import MarketPhase, phase_from_market_document
from market_documents import market_doc_field

SHARED_BY = 3
NEARLY_ALL = 0.97
MOSTLY_DIFFERENT = 0.7
MOSTLY_DIFFERENT_FROM = 20

CHECK_SEVERAL_ANSWERS = "Could allow several answers"
CHECK_ORGANIZER = "Read as a column your team added"
CHECK_RARE_OPTIONS = "Has options few applicants chose"
CHECK_NAMES_SOMEONE = "Has an option that names someone"
CHECK_UPLOAD = "A file upload in your Google Form: applicants here paste a link instead"
CHECK_MAYBE_TEAM = "Could be a column your team added"
CHECK_CEILING_UNSURE = (
    "A heading mentions a number of days: check whether it limits days per vendor")
CHECK_UNREACHABLE = "Couldn't reach TypeSafe"

CONFIDENT = 0.8


FATE_SUBMITTED_AT = "submitted_at"
FATE_APPLICANT_EMAIL = "applicant_email"
FATE_ESSENTIAL = "essential"
FATE_CUSTOM = "custom"
FATE_LEFT_OUT = "left_out"

LEFT_OUT_ORGANIZER = "organizer"
LEFT_OUT_DUPLICATE = "duplicate"
LEFT_OUT_EMPTY = "empty"

EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
URL = re.compile(r"https?://|www\.|\.com\b|\.ca\b", re.IGNORECASE)
HANDLE = re.compile(r"(^|\s)@\w")
PHONE = re.compile(r"\+?\d[\d\s().-]{8,}\d")
SPELLED_EMAIL = re.compile(
    r"[\w.+-]+\s*[\[(]?\s*\bat\b\s*[\])]?\s*[\w-]+\s*[\[(]?\s*\bdot\b\s*[\])]?\s*\w+",
    re.IGNORECASE)
DOMAIN = re.compile(r"\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\b", re.IGNORECASE)
ANY_HANDLE = re.compile(r"(^|\W)@\s*\w")
SHORT_PHONE = re.compile(r"\b\d{3}[\s.-]?\d{4}\b|\b\d{7,}\b")
TIME_YEAR_OR_DATE = re.compile(
    r"(?:[01]?\d|2[0-3])[.:][0-5]\d|(?:19|20)\d{2}"
    r"|(?:0?[1-9]|[12]\d|3[01])\.(?:0?[1-9]|1[0-2])\.(?:19|20)?\d{2}")
NUMBER_RANGE = re.compile(r"(\d{3,5})\s*[-\u2013]\s*(\d{3,5})")
STREET = re.compile(
    r"\b\d+(?:st|nd|rd|th)?\s+"
    r"(?:(?!(?:a|an|and|all|at|by|either|for|in|near|of|on|or|the|to)\b)[a-z0-9]+\s+){1,3}"
    r"(?:street|st|avenue|ave|road|rd|boulevard|blvd|"
    r"drive|dr|lane|crescent|cres|court|place|pl|way|terrace|ter|highway|hwy)\b\.?"
    r"|\b(?:unit|suite|ste|apt|apartment)\.?\s*#?\s*\d+\b(?!\s+of\b)|\bp\.?\s*o\.?\s*box\s*\d",
    re.IGNORECASE)
NUMBER = re.compile(r"^\s*\$?\d+(\.\d+)?\s*$")
DRIVE_UPLOAD = re.compile(r"^https://drive\.google\.com/open\?id=")
DATE_LIKE = re.compile(r"^\d{1,4}[/-]\d{1,2}[/-]\d{1,4}$")

NUMBER_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7}
CEILING = re.compile(
    rf"\b(?:up to|a maximum of|at most|no more than)\s+(\d+|{'|'.join(NUMBER_WORDS)})"
    r"\s+(?:market\s+)?days?\b", re.IGNORECASE)
YEAR_SPREAD = 2

TIMESTAMP_HEADER = "timestamp"
ORGANIZER_HEADER = re.compile(
    r"^(status|notes?|screening notes|accepted\b.*|approved\b.*|decision|paid\b.*|column \d+)$",
    re.IGNORECASE)
CHECKBOX_LEAD = re.compile(r"^(i certify|i understand|i agree|i confirm|i acknowledge)\b",
                           re.IGNORECASE)
DECISIONS = {"accepted", "rejected", "approved", "declined", "waitlist", "waitlisted", "pending",
             "true", "false", "y", "n", "accept", "reject"}
YES_NO = {"yes", "no", "available", "x"}
BUSINESS_NAME_QUESTION = re.compile(r"\bbusiness name\b")
DAY_COUNT_QUESTION = re.compile(r"\b(how many|number of|max(imum)?)\b.*\bdays?\b")

VIEW_VALUES = 10
VIEW_OPTIONS = 15
OPTION_SHARE = 0.04

LABEL_MAX = 120
KEY_MAX = 40


def _identifying(value: str) -> bool:
    return bool(EMAIL.search(value) or URL.search(value) or HANDLE.search(value)
                or PHONE.search(value))


def _names_someone(value: str) -> bool:
    if any(pattern.search(value) for pattern in (EMAIL, SPELLED_EMAIL, URL, DOMAIN, ANY_HANDLE,
                                                  STREET)):
        return True
    return any(not _not_a_phone(found.group().strip())
               for pattern in (PHONE, SHORT_PHONE) for found in pattern.finditer(value))


def _not_a_phone(digits: str) -> bool:
    parts = [part for part in re.split(r"[\s()\-\u2013]+", digits) if part]
    if parts and all(TIME_YEAR_OR_DATE.fullmatch(part) for part in parts):
        return True
    found = NUMBER_RANGE.fullmatch(digits)
    if not found or len(found.group(1)) + len(found.group(2)) > 9:
        return False
    low, high = int(found.group(1)), int(found.group(2))
    return low < high and low % 10 in (9, 0, 1) and high % 10 in (9, 0, 1)


def _applicant_column(rows: List[List[str]], width: int) -> Optional[int]:
    for column in range(width):
        values = [row[column].strip() for row in rows if row[column].strip()]
        if values and sum(1 for v in values if EMAIL.fullmatch(v)) / len(values) > 0.95:
            return column
    return None


RESPONSE_CELLS = 3


def _is_response(row: List[str]) -> bool:
    return sum(1 for cell in row if cell.strip()) >= min(RESPONSE_CELLS, len(row))


class _Column:
    def __init__(self, header: str, values: List[str], people: List[str], responses: int,
                 responding: List[bool], row_emails: List[Optional[str]],
                 applicant_emails: Set[str]):
        self.header = header
        self.label = collapse_header(header)
        self.values = values
        filled = [value.strip() for value in values if value.strip()]
        self.filled = len(filled)
        self.answered = [value for value, response in zip(values, responding)
                         if response and value.strip()]
        self.responses = responses or 1

        whole: Dict[str, Set[str]] = {}
        options: Dict[str, Set[str]] = {}
        self.answers_of: Dict[str, Set[str]] = {}
        self.options_of: Dict[str, Set[str]] = {}
        for value, person in zip(values, people):
            if value.strip():
                whole.setdefault(value.strip(), set()).add(person)
                self.answers_of.setdefault(person, set()).add(value.strip())
                for option in split_options(value):
                    options.setdefault(option, set()).add(person)
                    self.options_of.setdefault(person, set()).add(option)
        self.answer_counts = {value: len(who) for value, who in whole.items()}
        self.option_counts = {option: len(who) for option, who in options.items()}
        self.shared = _most_common(
            (value, count) for value, count in self.answer_counts.items()
            if count >= SHARED_BY and not _identifying(value))[:VIEW_VALUES]
        self.shared_options = _most_common(
            (option, count) for option, count in self.option_counts.items()
            if count >= SHARED_BY and not _identifying(option))[:VIEW_OPTIONS]

        def share(test) -> float:
            return (round(sum(1 for value in filled if test(value)) / self.filled, 2)
                    if filled else 0)

        self.distinct = len(set(filled))
        self.email = share(EMAIL.fullmatch)
        self.drive_upload = share(DRIVE_UPLOAD.search)
        self.numeric = share(NUMBER.match)
        self.date_like = share(DATE_LIKE.match)
        self.comma = share(lambda value: ", " in value)
        self.capitalised = share(lambda value: all(word[:1].isupper() for word in value.split()))
        self.link = share(URL.search)
        self.length_median = sorted(len(value) for value in filled)[len(filled) // 2] \
            if filled else 0
        self.words_median = sorted(len(value.split()) for value in filled)[len(filled) // 2] \
            if filled else 0
        pairs = [(value.strip().lower(), email) for value, email in zip(values, row_emails)
                 if value.strip()]
        self.same_row_email = round(
            sum(1 for value, email in pairs if email and value == email) / len(pairs), 2) \
            if pairs else 0
        self.other_row_email = round(
            sum(1 for value, email in pairs if value in applicant_emails and value != email)
            / len(pairs), 2) if pairs else 0

    @property
    def distinct_ratio(self) -> float:
        return self.distinct / self.filled if self.filled else 0

    @property
    def answered_share(self) -> float:
        return len(self.answered) / self.responses

    def is_choice_like(self) -> bool:
        return bool(self.filled) and sum(n for _, n in self.shared) / self.filled >= 0.5

    def is_choice_like_past_none_words(self) -> bool:
        real = sum(1 for value in self.values
                   if value.strip() and value.strip().lower() not in NONE_WORDS)
        shared = sum(n for value, n in self.shared if value.lower() not in NONE_WORDS)
        return bool(real) and shared / real >= 0.5

    def is_multi(self) -> bool:
        standalone = {value for value, _ in self.shared}
        joined = sum(
            1 for value, _ in self.shared
            if len(split_options(value)) >= 2
            and any(part in standalone for part in split_options(value)))
        return joined >= 1 and self.comma >= 0.02

    def joins_its_options(self) -> bool:
        standalone = {value for value, _ in self.shared}
        return any(
            sum(1 for part in split_options(value) if part in standalone) >= 2
            for value in self.answer_counts)


def _most_common(pairs) -> List[Tuple[str, int]]:
    return sorted(pairs, key=lambda pair: (-pair[1], pair[0]))


def label_and_help(header: str) -> Tuple[str, Optional[str]]:
    text = str(header).replace("\r\n", "\n").replace("\r", "\n").strip()
    first, _, rest = text.partition("\n")
    first, rest = first.strip(), rest.strip()
    if len(first) > LABEL_MAX:
        cut = _first_sentence_end(first)
        if cut is not None and cut < len(first):
            head, tail = first[:cut].strip(), first[cut:].strip()
            rest = (tail + ("\n" + rest if rest else "")).strip()
            first = head
    return first, rest or None


def _first_sentence_end(text: str) -> Optional[int]:
    depth = 0
    for position, char in enumerate(text):
        if char == "(":
            depth += 1
        elif char == ")":
            depth = max(depth - 1, 0)
        elif char in "?.!" and depth == 0 and (position + 1 == len(text)
                                                or text[position + 1] == " "):
            return position + 1
    return None


def key_for(label: str, taken: Set[str]) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", label.lower()).strip("_") or "question"
    if len(slug) > KEY_MAX:
        cut = slug[:KEY_MAX + 1]
        slug = cut[:cut.rfind("_")] if "_" in cut else slug[:KEY_MAX]
    if slug.startswith(EssentialFields.ESSENTIAL_KEY_PREFIX):
        slug = "q_" + slug
    key, n = slug, 2
    while key in taken:
        key, n = f"{slug}_{n}", n + 1
    taken.add(key)
    return key


def _a_choice_nearly_everyone_gave(column: _Column) -> bool:
    if not column.shared or column.shared[0][1] / column.filled < NEARLY_ALL:
        return False
    return all(value.casefold() in UNTICKED for value, _ in column.shared[1:])


def _field(column: _Column, taken_keys: Set[str]) -> Dict[str, Any]:
    label, help_text = label_and_help(column.header)
    field: Dict[str, Any] = {
        "key": key_for(label, taken_keys), "label": label, "helpText": help_text,
        "required": False, "options": [], "upload": False,
    }
    if column.drive_upload >= 0.9:
        field["type"] = "text"
        field["upload"] = True
    elif column.email >= 0.9:
        field["type"] = "email"
    elif _a_choice_nearly_everyone_gave(column) or (
            CHECKBOX_LEAD.match(column.label) and column.distinct <= 2):
        field["type"] = "checkbox"
    elif column.numeric >= 0.9:
        field["type"] = "number"
    elif column.date_like >= 0.9:
        field["type"] = "date"
    else:
        covered = sum(n for _, n in column.shared) / column.filled if column.filled else 0
        multi = column.is_multi()
        if covered >= 0.9 and column.distinct <= 12 and not multi:
            field["type"] = "select"
        elif multi and any(n / column.filled >= OPTION_SHARE for _, n in column.shared_options):
            field["type"] = "multi_select"
        else:
            field["type"] = "text"
    field["optionsByType"] = {
        "select": _choices(column.answer_counts, column.answers_of, column.filled, share_floor=0),
        "multi_select": _choices(column.option_counts, column.options_of, column.filled,
                                 share_floor=OPTION_SHARE),
    } if column.filled else {}
    chosen = field["optionsByType"].get(field["type"])
    if chosen:
        field["options"] = chosen["options"]
    return field


def _choices(counts: Dict[str, int], held: Dict[str, Set[str]], filled: int,
             share_floor: float) -> Dict[str, Any]:
    options = _options(counts, filled, share_floor)
    position = {option["value"]: index for index, option in enumerate(options)}
    answers = sorted(sorted(position[value] for value in values) for values in held.values())
    return {"options": options, "answers": answers, "check": _option_checks(options)}


def _option_checks(options: List[Dict[str, Any]]) -> List[str]:
    check = []
    if any(option["rare"] for option in options):
        check.append(CHECK_RARE_OPTIONS)
    if any(option["namesSomeone"] for option in options):
        check.append(CHECK_NAMES_SOMEONE)
    return check


def _options(counts: Dict[str, int], filled: int, share_floor: float) -> List[Dict[str, Any]]:
    def rare(count: int) -> bool:
        return count < SHARED_BY or count / filled < share_floor

    options = [
        {"value": value, "count": count, "rare": rare(count),
         "namesSomeone": _names_someone(value)}
        for value, count in _most_common(counts.items())
    ]
    for option in options:
        option["keep"] = not option["rare"] and not option["namesSomeone"]
    return ([option for option in options if option["keep"]]
            + [option for option in options if not option["keep"]])


def kept_readings(field: Dict[str, Any]) -> Dict[str, List[str]]:
    by_type = field.get("optionsByType") or {}

    def kept(reading: Optional[Dict[str, Any]]) -> List[str]:
        return [option["value"] for option in (reading or {}).get("options", [])
                if not option["rare"] and not _names_someone(option["value"])]

    return {"select": kept(by_type.get("select")),
            "multiSelect": kept(by_type.get("multi_select"))}


def every_reading(field: Dict[str, Any]) -> Optional[Dict[str, List[str]]]:
    by_type = field.get("optionsByType") or {}
    whole = by_type.get("select") or {"options": [], "answers": []}
    answered = len(whole["answers"])
    if answered >= MOSTLY_DIFFERENT_FROM and len(whole["options"]) / answered >= MOSTLY_DIFFERENT:
        return None

    def every(reading: Optional[Dict[str, Any]]) -> List[str]:
        return [option["value"] for option in (reading or {}).get("options", [])
                if not _names_someone(option["value"])]

    return {"select": every(by_type.get("select")),
            "multiSelect": every(by_type.get("multi_select"))}


def _classify(columns: List[_Column]) -> List[Dict[str, Any]]:
    lowered = [column.label.lower() for column in columns]
    timestamp = next((i for i, h in enumerate(lowered) if h == TIMESTAMP_HEADER), None)
    decided: List[Dict[str, Any]] = []
    have: Set[str] = set()
    email_found = False

    def left_out(reason: str, why: str) -> Dict[str, Any]:
        return {"fate": FATE_LEFT_OUT, "leftOut": reason, "why": why}

    def essential(key: str, why: str) -> Dict[str, Any]:
        have.add(key)
        return {"fate": FATE_ESSENTIAL, "essential": key, "why": why}

    for index, column in enumerate(columns):
        header = column.label
        grid = GRID_HEADER.match(header)
        options = [option for option, _ in column.shared_options]
        if not header:
            decided.append(left_out(LEFT_OUT_EMPTY, "Nobody answered it") if not column.filled
                           else left_out(LEFT_OUT_ORGANIZER, "It has no question above it"))
            continue
        if timestamp is not None and index < timestamp:
            decided.append(left_out(LEFT_OUT_ORGANIZER, "It sits before the form's first column"))
            continue
        if ORGANIZER_HEADER.match(header):
            decided.append(left_out(LEFT_OUT_ORGANIZER, "Its heading is one your team would add"))
            continue
        if lowered[index] == TIMESTAMP_HEADER:
            decided.append({"fate": FATE_SUBMITTED_AT, "why": "When each application arrived"})
            continue
        if column.same_row_email >= 0.5:
            decided.append(left_out(LEFT_OUT_DUPLICATE, "It repeats each row's email address"))
            continue
        if column.other_row_email >= 0.3:
            decided.append(essential(EssentialFields.TABLE_SHARE_EMAIL_KEY,
                                     "Its answers are other applicants' emails"))
            continue
        if (column.email >= 0.9 and not email_found and column.distinct_ratio >= 0.95
                and column.answered_share >= NEARLY_ALL):
            email_found = True
            decided.append({"fate": FATE_APPLICANT_EMAIL,
                            "why": "Everyone answered it with their own email"})
            continue
        if (BUSINESS_NAME_QUESTION.search(lowered[index])
                and not (grid or column.is_choice_like_past_none_words())
                and EssentialFields.BUSINESS_NAME_KEY not in have):
            decided.append(essential(EssentialFields.BUSINESS_NAME_KEY,
                                     "Its heading asks for a business name"))
            continue
        name_like = (column.capitalised >= 0.85 and column.numeric == 0
                     and not (grid or column.is_choice_like()))
        if (name_like and column.words_median >= 2 and column.distinct_ratio >= 0.95
                and EssentialFields.FULL_NAME_KEY not in have):
            decided.append(essential(EssentialFields.FULL_NAME_KEY,
                                     "Its answers are capitalised names of two or more words"))
            continue
        if (name_like and column.words_median == 1 and column.distinct_ratio >= 0.8
                and EssentialFields.PREFERRED_NAME_KEY not in have):
            decided.append(essential(EssentialFields.PREFERRED_NAME_KEY,
                                     "Its answers are capitalised single names"))
            continue
        if (column.shared and {v.lower() for v, _ in column.shared} <= DECISIONS
                and column.answered_share >= 0.5):
            decided.append(left_out(LEFT_OUT_ORGANIZER, "Its answers are review decisions"))
            continue
        if grid and parse_date(grid.group("option")):
            real = [o for o in options if o.lower() not in NONE_WORDS]
            if {o.lower() for o in real} <= YES_NO:
                decided.append(essential(EssentialFields.AVAILABLE_DATES_KEY,
                                         "A grid of the market's days, answered yes or no"))
            else:
                decided.append(essential(EssentialFields.TIER_PREFERENCE_KEY,
                                         "A grid of the market's days, answered with tiers"))
            continue
        if options and sum(1 for o in options if parse_date(o)) / len(options) >= 0.8:
            decided.append(essential(EssentialFields.AVAILABLE_DATES_KEY,
                                     "Its answers are the market's days"))
            continue
        values = [value for value, _ in column.shared]
        day_counts = [value for value in values if re.fullmatch(r"\d+ days?", value.lower())]
        if values and len(day_counts) / len(values) >= 0.8:
            decided.append(essential(EssentialFields.MAX_DATES_KEY,
                                     "Its answers are a number of days"))
            continue
        if (values and all(re.fullmatch(r"\d+", value) for value in values)
                and DAY_COUNT_QUESTION.search(header.lower())):
            decided.append(essential(EssentialFields.MAX_DATES_KEY,
                                     "It asks how many days, answered with a number"))
            continue
        joined = " ".join(options).lower()
        if "half" in joined and "full" in joined and len(options) <= 4:
            decided.append(essential(EssentialFields.TABLE_CHOICE_KEY,
                                     "Its answers choose a full or half table"))
            continue
        decided.append({"fate": FATE_CUSTOM, "why": "A question of your own"})
    return decided


def _plan(columns: List[_Column], decisions: List[Dict[str, Any]],
          market_doc: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    offering = EssentialFields.effective_essential_options(market_doc) if market_doc else None
    plan_dates = list(offering.dates) if offering else []
    plan_tiers = list(offering.tiers) if offering else []

    found = _dates(columns, decisions)
    for found_date in found:
        found_date["matches"] = next((d for d in plan_dates if _same_day(found_date, d)), None)
    tiers = [{"name": name, "matches": resolve_value(name, plan_tiers, {})[0]}
             for name in _tiers(columns, decisions)]

    disagreements = []
    if plan_dates:
        disagreements += [{"kind": "date", "value": d["text"]} for d in found if not d["matches"]]
    if plan_tiers:
        disagreements += [{"kind": "tier", "value": t["name"]} for t in tiers if not t["matches"]]
    return {
        "dates": found,
        "year": _fitting_year(found, columns, decisions),
        "tiers": tiers,
        "ceiling": _ceiling(columns),
        "disagreements": disagreements,
        "check": [],
    }


def _same_day(found: Dict[str, Any], plan_date: str) -> bool:
    try:
        day = date.fromisoformat(plan_date)
    except ValueError:
        return False
    return (day.month, day.day) == (found["month"], found["day"]) and (
        found["weekday"] is None or day.weekday() == found["weekday"])


def _dates(columns: List[_Column], decisions: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    found: Dict[Tuple[int, int], Dict[str, Any]] = {}

    def add(text: str, source: str) -> None:
        parsed = parse_date(text)
        if parsed and parsed[:2] not in found:
            month, day, weekday = parsed
            found[(month, day)] = {"text": text, "month": month, "day": day,
                                   "weekday": weekday, "from": source}

    for column, decided in zip(columns, decisions):
        if decided.get("essential") not in (EssentialFields.TIER_PREFERENCE_KEY,
                                            EssentialFields.AVAILABLE_DATES_KEY):
            continue
        grid = GRID_HEADER.match(column.label)
        if grid and parse_date(grid.group("option")):
            add(collapse_header(grid.group("option")), "header")
        elif decided["essential"] == EssentialFields.AVAILABLE_DATES_KEY:
            for option, _ in column.shared_options:
                add(option, "answers")
    return [found[key] for key in sorted(found)]


def _tiers(columns: List[_Column], decisions: List[Dict[str, Any]]) -> List[str]:
    places: Dict[str, List[float]] = {}
    for column, decided in zip(columns, decisions):
        if decided.get("essential") != EssentialFields.TIER_PREFERENCE_KEY:
            continue
        for value, count in column.shared:
            parts = [p for p in split_options(value) if p.lower() not in NONE_WORDS]
            for position, part in enumerate(parts):
                places.setdefault(part, []).extend([position / max(len(parts) - 1, 1)] * count)
        for option, count in column.shared_options:
            if option.lower() not in NONE_WORDS and option not in places:
                places[option] = [1.0] * count
    return sorted(places, key=lambda t: (sum(places[t]) / len(places[t]), -len(places[t])))


def _fitting_year(found: List[Dict[str, Any]], columns: List[_Column],
                  decisions: List[Dict[str, Any]]) -> Optional[int]:
    if not found:
        return None
    around = _submitted_year(columns, decisions) or date.today().year
    fitting = [
        year for year in range(around - YEAR_SPREAD, around + YEAR_SPREAD + 1)
        if all(_weekday_fits(year, d) for d in found)
    ]
    return fitting[0] if len(fitting) == 1 else None


def _weekday_fits(year: int, found: Dict[str, Any]) -> bool:
    try:
        return found["weekday"] is None or \
            date(year, found["month"], found["day"]).weekday() == found["weekday"]
    except ValueError:
        return False


def _submitted_year(columns: List[_Column], decisions: List[Dict[str, Any]]) -> Optional[int]:
    column = next((c for c, d in zip(columns, decisions) if d["fate"] == FATE_SUBMITTED_AT), None)
    if column is None:
        return None
    years = []
    for value in column.values:
        try:
            stamp = normalized_submitted_at(value)
        except ValueError:
            continue
        if stamp:
            years.append(datetime.fromisoformat(stamp).year)
    return sorted(years)[len(years) // 2] if years else None


def _ceiling(columns: List[_Column]) -> Optional[Dict[str, Any]]:
    for index, column in enumerate(columns):
        for sentence in _sentences(column.header):
            match = CEILING.search(sentence)
            if match:
                amount = match.group(1).lower()
                return {"days": int(amount) if amount.isdigit() else NUMBER_WORDS[amount],
                        "sentence": sentence, "column": index, "from": "rules"}
    return None


def _sentences(header: str) -> List[str]:
    return [sentence.strip() for line in str(header).splitlines()
            for sentence in re.split(r"(?<=[.?!])\s+", line.strip()) if sentence.strip()]


DAYS_MENTIONED = re.compile(
    rf"\b(\d+|{'|'.join(NUMBER_WORDS)})\s+(?:market\s+)?days?\b", re.IGNORECASE)


def _shape(column: _Column) -> str:
    if column.email >= 0.9:
        return "email addresses"
    if column.link >= 0.9:
        return "links"
    if column.numeric >= 0.9:
        return "numbers"
    return f"prose, around {column.length_median} characters"


def _team_column_state(column: _Column) -> str:
    return (f'Column header: "{column.label}"\n'
            f"Answered in {column.answered_share:.0%} of rows; "
            f"{column.distinct_ratio:.0%} of answers are distinct; "
            f"typical answer: {_shape(column)}.")


def _ceiling_state(column: _Column) -> str:
    return f'Question text: "{column.label}"'


def _team_candidates(columns: List[_Column], proposed: List[Dict[str, Any]]) -> List[int]:
    def answered_by_nearly_all(c: Dict[str, Any]) -> bool:
        return columns[c["index"]].answered_share >= NEARLY_ALL

    certain = [c["index"] for c in proposed
               if c["fate"] in (FATE_SUBMITTED_AT, FATE_APPLICANT_EMAIL, FATE_ESSENTIAL)
               or (c["fate"] == FATE_CUSTOM and c["field"] and answered_by_nearly_all(c))]
    after = max(certain, default=-1)
    return [c["index"] for c in proposed
            if c["index"] > after and c["fate"] == FATE_CUSTOM and c["field"]
            and c["field"]["type"] == "text" and not answered_by_nearly_all(c)
            and not _identifying(c["header"]) and not _names_someone(c["header"])]


def _ceiling_candidate(columns: List[_Column]) -> Optional[Tuple[int, str]]:
    for index, column in enumerate(columns):
        if _identifying(column.header) or _names_someone(column.header):
            continue
        for sentence in _sentences(column.header):
            if DAYS_MENTIONED.search(sentence):
                return index, sentence
    return None


def _ask_typesafe(asker: TypeSafe.Asker, columns: List[_Column], proposed: List[Dict[str, Any]],
                  plan: Dict[str, Any],
                  daily_cap: Optional[Callable[[], Optional[int]]] = None) -> Dict[str, Any]:
    questions = {(TypeSafe.TEAM_COLUMN, index): _team_column_state(columns[index])
                 for index in _team_candidates(columns, proposed)}
    ceiling = None if plan["ceiling"] else _ceiling_candidate(columns)
    if ceiling:
        questions[(TypeSafe.CEILING, ceiling[0])] = _ceiling_state(columns[ceiling[0]])
    if not questions:
        return {"asked": False}

    retry_after = daily_cap() if daily_cap else None
    if retry_after is not None:
        for (question, index) in questions:
            target = proposed[index]["check"] if question is TypeSafe.TEAM_COLUMN else plan["check"]
            target.append(UsageLimits.TYPESAFE_USED_CHECK)
        return {"asked": False, "dailyUsed": True, "retryAfter": retry_after}

    pool = ThreadPoolExecutor(max_workers=len(questions))
    futures = {(question, index): pool.submit(asker, state, question.instructions,
                                              question.criteria)
               for (question, index), state in questions.items()}
    wait(futures.values(), timeout=TypeSafe.DEADLINE_SECONDS)
    pool.shutdown(wait=False, cancel_futures=True)

    for (question, index), future in futures.items():
        answer = None
        if future.done() and not future.cancelled() and future.exception() is None:
            answer = future.result()
        choice = max(answer, key=answer.get) if answer else None
        sure = choice is not None and answer[choice] >= CONFIDENT
        if question is TypeSafe.TEAM_COLUMN:
            row = proposed[index]
            if not answer:
                row["check"].append(CHECK_UNREACHABLE)
            elif not sure:
                row["check"].append(CHECK_MAYBE_TEAM)
            elif choice == TypeSafe.STAFF_COLUMN:
                row.update(fate=FATE_LEFT_OUT, leftOut=LEFT_OUT_ORGANIZER,
                           why="TypeSafe read it as a column your team added")
                row["check"] = [CHECK_ORGANIZER]
        else:
            if not answer:
                plan["check"].append(CHECK_UNREACHABLE)
            elif not sure:
                plan["check"].append(CHECK_CEILING_UNSURE)
            elif choice != TypeSafe.NO_CEILING:
                plan["ceiling"] = {"days": int(choice), "sentence": ceiling[1], "column": index,
                                   "from": "typesafe"}
    return {"asked": True}


def proposal(headers: Sequence[str], rows: Sequence[Sequence[str]],
             market_doc: Optional[Dict[str, Any]] = None,
             asker: Optional[TypeSafe.Asker] = None,
             daily_cap: Optional[Callable[[], Optional[int]]] = None) -> Dict[str, Any]:
    width = len(headers)
    body = [(list(row) + [""] * width)[:width] for row in rows]
    applicant = _applicant_column(body, width)
    people = [
        row[applicant].strip().lower() if applicant is not None and row[applicant].strip()
        else f"row {index}" for index, row in enumerate(body)
    ]
    applicant_emails = {person for person in people if "@" in person}
    responding = [_is_response(row) for row in body]
    responses = sum(responding)

    columns = []
    for index, header in enumerate(headers):
        own = index == applicant
        columns.append(_Column(
            header, [row[index] for row in body], people, responses, responding,
            row_emails=[None] * len(body) if own else [p if "@" in p else None for p in people],
            applicant_emails=set() if own else applicant_emails,
        ))

    groups = {index: group.stem for group in column_groups(list(headers))
              for index in group.columns}
    decisions = _classify(columns)
    taken_keys: Set[str] = set(RESERVED_TARGETS)
    order = sorted(range(len(columns)), key=lambda i: decisions[i]["fate"] != FATE_CUSTOM)
    fields = {i: _field(columns[i], taken_keys) if columns[i].filled else None for i in order}
    proposed = []
    for index, (column, decided) in enumerate(zip(columns, decisions)):
        field = fields[index]
        check = []
        if decided.get("leftOut") == LEFT_OUT_ORGANIZER:
            check.append(CHECK_ORGANIZER)
        if decided["fate"] == FATE_CUSTOM and field:
            if field["upload"]:
                check.append(CHECK_UPLOAD)
            if field["type"] == "select" and column.joins_its_options():
                check.append(CHECK_SEVERAL_ANSWERS)
            check.extend(_option_checks(field["options"]))
        proposed.append({
            "index": index,
            "header": column.header,
            "group": groups.get(index),
            "answered": len(column.answered),
            "firstAnswers": column.answered[:3],
            "fate": decided["fate"],
            "essential": decided.get("essential"),
            "leftOut": decided.get("leftOut"),
            "why": decided["why"],
            "check": check,
            "field": field,
        })

    plan = _plan(columns, decisions, market_doc)
    typesafe = (
        _ask_typesafe(asker, columns, proposed, plan, daily_cap) if asker else {"asked": False})

    answered = {column["essential"] for column in proposed if column["essential"]}
    tier_columns = [c for c in proposed if c["essential"] == EssentialFields.TIER_PREFERENCE_KEY]
    if tiers_answer_dates(tier_columns):
        answered.add(EssentialFields.AVAILABLE_DATES_KEY)
    return {
        "rowCount": len(body),
        "responses": responses,
        "columns": proposed,
        "plan": plan,
        "typesafe": typesafe,
        "notAsked": [
            {"key": key, "label": label, **_unanswered(key)}
            for key, label in EssentialFields.ESSENTIAL_QUESTIONS if key not in answered
        ],
    }


def _unanswered(key: str) -> Dict[str, str]:
    if key == EssentialFields.MAX_DATES_KEY:
        return {"why": "No column in your file answers it, so each imported applicant may be "
                       "assigned on every date they can attend, up to your ceiling. Online "
                       "applicants are still asked."}
    return {"why": "No column in your file answers it"}


def refusal(market_doc: Dict[str, Any]) -> Optional[str]:
    if phase_from_market_document(market_doc) != MarketPhase.DRAFT:
        return "Only a draft market can be started from a Google Form's responses."
    form = market_doc_field(market_doc, "application_form") or {}
    if form.get("fields"):
        return ("This market's form already has questions of its own, so it can't be started "
                "from a Google Form's responses.")
    return None


def propose(market_doc: Dict[str, Any], csv_content: str) -> Tuple[Dict[str, Any], int]:
    reason = refusal(market_doc)
    if reason:
        return {"error": reason}, 409
    error, headers, rows = parse_csv(csv_content)
    if error:
        return {"error": error}, 400
    organization_id = market_doc.get("organizationId") or ""
    return proposal(
        headers, rows, market_doc, asker=TypeSafe.asker(),
        daily_cap=lambda: UsageLimits.daily_cap_refusal(
            UsageLimits.TYPESAFE_PROPOSALS, organization_id)), 200
