from typing import Any, Dict, Mapping, Optional

import api.applicant_auth as ApplicantAuth
import api.applications as ApplicationsApi
import api.attendance as AttendanceApi
import deletion_trail as DeletionTrail
import history as History
import invitations as Invitations
import payments as Payments
import remembered_sign_ins as RememberedSignIns
import services.gridfs_service as GridfsService
import vendor_notes as VendorNotes
from client_errors import NotFoundError
from market_documents import market_doc_field, market_doc_key
from tombstone import DELETING, live, tombstone_of


def mark_deleting(
    markets_collection: Any, document: Mapping[str, Any], tombstone: Dict[str, Any], *,
    holding_phase: bool = False,
) -> Optional[Dict[str, Any]]:
    condition: Dict[str, Any] = live({"id": document["id"]})
    if holding_phase:
        phase_key = market_doc_key("phase")
        condition[phase_key] = (
            document[phase_key] if phase_key in document else {"$exists": False})
    if markets_collection.update_one(condition, {"$set": {DELETING: tombstone}}).matched_count:
        return tombstone
    return tombstone_of(markets_collection.find_one({"id": document["id"]}))


def delete_records(market_id: str) -> None:
    ApplicationsApi.delete_applications_for_market(market_id)
    AttendanceApi.delete_attendance_for_market(market_id)
    ApplicantAuth.delete_challenges_for_market(market_id)
    RememberedSignIns.delete_for_market(market_id)
    History.delete_for_market(market_id)
    Invitations.delete_for_market(market_id)
    VendorNotes.delete_for_market(market_id)
    Payments.delete_for_market(market_id)
    GridfsService.delete_images_for_market(market_id)


def delete_market_and_records(markets_collection: Any, market_id: str) -> Any:
    delete_records(market_id)
    return markets_collection.delete_one({"id": market_id})


class MarketGoneUnderWrite(NotFoundError):
    def __init__(self) -> None:
        super().__init__("Market not found")


def kept_only_while_live(markets_collection: Any, market_id: str) -> None:
    if not deletion_decided(markets_collection, market_id):
        return
    delete_records(market_id)
    raise MarketGoneUnderWrite()


def deletion_decided(markets_collection: Any, market_id: str) -> bool:
    document = markets_collection.find_one({"id": market_id})
    while document is not None:
        held = tombstone_of(document)
        if held is None:
            return False
        if DeletionTrail.is_recorded(held["trail_id"]):
            return True
        organization_id = market_doc_field(document, "organization_id")
        if organization_id and _carries(_organization(organization_id), held):
            return False
        again = markets_collection.find_one({"id": market_id})
        if _carries(again, held):
            return True
        document = again
    return True


def organization_taken(organization_id: str) -> bool:
    organization = _organization(organization_id)
    if organization is None:
        return True
    held = tombstone_of(organization)
    return held is not None and DeletionTrail.is_recorded(held["trail_id"])


def _organization(organization_id: str) -> Optional[Dict[str, Any]]:
    import api.organizations as OrgsApi

    return OrgsApi.organizations_collection.find_one({"id": organization_id})


def _carries(document: Optional[Mapping[str, Any]], tombstone: Mapping[str, Any]) -> bool:
    held = tombstone_of(document)
    return held is not None and held.get("trail_id") == tombstone.get("trail_id")
