from typing import Dict, Iterable, List, Set

import api.applications as ApplicationsApi
from datatypes import ApplicationType, Market, VendorAssignmentResult
from utils.email_address import normalized_email

HAS_A_TABLE = "has_a_table"
NOT_ASSIGNED = "not_assigned"


def seated_from(placements: Iterable[VendorAssignmentResult]) -> Set[str]:
    return {normalized_email(placement.email) for placement in placements if placement.email}


def seated_addresses(market: Market) -> Set[str]:
    return seated_from(market.assignment_object.vendor_assignments or [])


def seats_of(address: str, placements: Iterable[VendorAssignmentResult]) -> List[Dict[str, str]]:
    mine = normalized_email(address)
    return [
        {
            "date": placement.date,
            "tableCode": placement.table_code,
            "tableChoice": placement.table_choice,
            "section": placement.section,
            "location": placement.location,
        }
        for placement in sorted(placements, key=lambda p: (p.date, p.table_code))
        if normalized_email(placement.email) == mine
    ]


def outcome_of(address: str, seated: Set[str]) -> str:
    return HAS_A_TABLE if normalized_email(address) in seated else NOT_ASSIGNED


def outcome_counts(market: Market) -> Dict[str, int]:
    seated = seated_addresses(market)
    counts = {"haveATable": 0, "notAssigned": 0}
    for document in ApplicationsApi.list_applications_for_market(market.id):
        kind = document.get("application_type") or ApplicationType.MAIN.value
        if kind != ApplicationType.MAIN.value:
            continue
        has = outcome_of(document.get("applicant_email") or "", seated) == HAS_A_TABLE
        counts["haveATable" if has else "notAssigned"] += 1
    return counts
