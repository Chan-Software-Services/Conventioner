import logging
from datetime import datetime, timezone
from typing import Any, Dict, List

from pymongo.errors import DuplicateKeyError

from db_config import get_database

logger = logging.getLogger(__name__)

DELETION_TRAIL_COLLECTION = "deletion_trail"

db = get_database()
deletion_trail_collection = db[DELETION_TRAIL_COLLECTION]

ORGANIZATION_DELETED = "organization_deleted"


def record_organization_deletion(
    organization: Dict[str, Any], markets: List[Dict[str, Any]], actor_email: str, trail_id: str,
) -> str:
    entry = {
        "id": trail_id,
        "kind": ORGANIZATION_DELETED,
        "at": datetime.now(timezone.utc).isoformat(),
        "actor_email": actor_email,
        "organization_id": organization.get("id"),
        "organization_name": organization.get("name"),
        "markets": markets,
    }
    try:
        deletion_trail_collection.insert_one({"_id": trail_id, **entry})
    except DuplicateKeyError:
        return trail_id
    logger.info(
        "Organization %s (%s) deleted by %s, taking %d market(s)",
        organization.get("name"),
        organization.get("id"),
        actor_email,
        len(markets),
    )
    return trail_id


def is_recorded(trail_id: str) -> bool:
    return deletion_trail_collection.find_one({"_id": trail_id}, {"_id": 1}) is not None


def entries_for_organization(org_id: str) -> List[Dict[str, Any]]:
    found = deletion_trail_collection.find({"organization_id": org_id})
    return [{key: value for key, value in doc.items() if key != "_id"} for doc in found]
