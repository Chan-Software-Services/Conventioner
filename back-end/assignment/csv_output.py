from typing import Any, Dict, Iterable, List, Optional, Tuple
import csv
import io
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

NAME_COLUMN = "Name"
FULL_NAME_COLUMN = "Full name"
EMAIL_COLUMN = "Email"
APPROVAL_COLUMN = "Approval"

FORMULA_LEADS = ("=", "+", "-", "@", "\t", "\r", "\n")


def as_text_cell(value: str) -> str:
    return "'" + value if value.startswith(FORMULA_LEADS) else value


def build_market_csv_rows(
    market_dict: Dict[str, Any], vendor_names: Optional[Dict[str, str]] = None,
    full_names: Optional[Dict[str, str]] = None, not_approved: Iterable[str] = (),
) -> Tuple[List[str], List[Dict[str, str]]]:
    names = vendor_names or {}
    full = full_names or {}
    outside = {address.strip().lower() for address in not_approved}
    setup = market_dict.get("setup_object") or {}
    assignment = market_dict.get("assignment_object") or {}
    vendor_assignments = assignment.get("vendor_assignments") or []
    dates = [market_date["date"] for market_date in (setup.get("market_dates") or [])]

    placements: Dict[str, Dict[str, str]] = {}
    for placement in vendor_assignments:
        email = placement.get("email") or ""
        if not email:
            continue
        by_date = placements.setdefault(email, {})
        by_date[placement.get("date")] = (
            f"{placement.get('table_code')} - {placement.get('table_choice')}"
        )

    fieldnames = [NAME_COLUMN, FULL_NAME_COLUMN, EMAIL_COLUMN, APPROVAL_COLUMN] + dates
    rows = [
        {
            NAME_COLUMN: as_text_cell(names.get(email.strip().lower(), "")),
            FULL_NAME_COLUMN: as_text_cell(full.get(email.strip().lower(), "")),
            EMAIL_COLUMN: as_text_cell(email),
            APPROVAL_COLUMN: "Not approved" if email.strip().lower() in outside else "Approved",
            **{date: by_date.get(date, "") for date in dates},
        }
        for email, by_date in placements.items()
    ]
    return fieldnames, rows


def write_market_csv(
    market_dict: Dict[str, Any], target, vendor_names: Optional[Dict[str, str]] = None,
    full_names: Optional[Dict[str, str]] = None, not_approved: Iterable[str] = (),
) -> None:
    fieldnames, rows = build_market_csv_rows(market_dict, vendor_names, full_names, not_approved)
    writer = csv.DictWriter(target, fieldnames=fieldnames)
    writer.writeheader()
    for row in rows:
        writer.writerow(row)


def market_csv_to_string(
    market_dict: Dict[str, Any], vendor_names: Optional[Dict[str, str]] = None,
    full_names: Optional[Dict[str, str]] = None, not_approved: Iterable[str] = (),
) -> str:
    buffer = io.StringIO()
    write_market_csv(market_dict, buffer, vendor_names, full_names, not_approved)
    return buffer.getvalue()


def convert_market_data_to_csv(market_dict: Dict[str, Any], csv_filename: str) -> str:
    with open(csv_filename, "w", newline="", encoding="utf-8") as csv_file:
        write_market_csv(market_dict, csv_file)
    return csv_filename
