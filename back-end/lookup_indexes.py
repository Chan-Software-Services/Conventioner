import logging
from typing import Any, Dict, List, Optional, Tuple

import account_secrets
import db_config
from api.applications import APPLICATIONS_COLLECTION
from deletion_trail import DELETION_TRAIL_COLLECTION
from history import HISTORY_COLLECTION
from market_documents import MARKETS_COLLECTION, market_doc_key
from organization_look import LOGOS_COLLECTION as ORGANIZATION_LOGOS_COLLECTION
from payments import PAYMENTS_COLLECTION
from vendor_notes import VENDOR_NOTES_COLLECTION

logger = logging.getLogger(__name__)

ORGANIZATIONS_COLLECTION = "organizations"
USERS_COLLECTION = "users"

LOOKUP_INDEXES: Dict[str, List[Tuple[str, ...]]] = {
    MARKETS_COLLECTION: [
        (market_doc_key("id"),),
        (market_doc_key("organization_id"),),
        (f"{market_doc_key('roles')}.$**",),
    ],
    ORGANIZATIONS_COLLECTION: [
        ("id",),
        ("people.$**",),
    ],
    "floorplan_images.files": [
        ("metadata.marketId",),
    ],
    USERS_COLLECTION: [
        ("id",),
        *((field,) for field in account_secrets.LOOKUP_FIELDS),
        ("login_id",),
    ],
    APPLICATIONS_COLLECTION: [
        ("id",),
        ("market_id", "arriving"),
    ],
    HISTORY_COLLECTION: [
        ("market_id",),
        ("market_id", "at", "id"),
        ("organization_id", "at", "id"),
    ],
    VENDOR_NOTES_COLLECTION: [
        ("market_id", "vendor_email"),
    ],
    PAYMENTS_COLLECTION: [
        ("market_id", "vendor_email"),
    ],
    DELETION_TRAIL_COLLECTION: [
        ("organization_id",),
    ],
    ORGANIZATION_LOGOS_COLLECTION: [
        ("organization_id",),
    ],
}


def _indexed_fields(collection: Any) -> set:
    return {
        tuple(field for field, _direction in info["key"])
        for info in collection.index_information().values()
    }


def _boot_database() -> Any:
    return db_config.get_database()


def ensure_lookup_indexes(db: Optional[Any] = None) -> List[str]:
    db = _boot_database() if db is None else db
    built = []
    for collection_name, indexes in LOOKUP_INDEXES.items():
        collection = db[collection_name]
        present = _indexed_fields(collection)
        for fields in indexes:
            if fields in present:
                continue
            collection.create_index([(field, 1) for field in fields])
            built.append(f"{collection_name}({', '.join(fields)})")
    if built:
        logger.info("Built lookup indexes: %s", "; ".join(built))
    return built
