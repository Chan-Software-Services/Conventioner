"""Every field this product looks a document up by is indexed.

The ids of markets, organizations and users were indexed only on databases old enough to have run
``migrations/migrate_to_uuid.py``. A database created since - every dev stack, CI, and any new
deployment - had none of them, nor an index on an application's id, on a user's email, or on the
market a check-in or a placement change belongs to. Each of those reads was a scan of the whole
collection: nothing a fresh test database notices, and everything a full one does. On a stack
holding 25,000 applications, a 314-row import scanned them all twice per row and took 12 seconds.

Declared here once, and built at boot. These are lookups only. Where a collection's correctness
rests on a UNIQUE index, the module that relies on it builds that index and refuses to serve
without it (``api.applications``, ``market_documents``, ``api.applicant_auth``, and each new one
through ``unique_indexes``, as ``api.attendance`` and ``payments`` do): a unique index that will
not build is a decision about data, and it belongs with the guarantee, not with a speed-up.
"""
import logging
from typing import Any, Dict, List, Optional, Tuple

import account_secrets
import db_config
from api.applications import APPLICATIONS_COLLECTION
from deletion_trail import DELETION_TRAIL_COLLECTION
from history import HISTORY_COLLECTION
from market_documents import MARKETS_COLLECTION, market_doc_key
from payments import PAYMENTS_COLLECTION
from vendor_notes import VENDOR_NOTES_COLLECTION

logger = logging.getLogger(__name__)

ORGANIZATIONS_COLLECTION = "organizations"
USERS_COLLECTION = "users"

# Each entry is the fields one index covers, in order. A collection read by a field that is not
# here is read by scanning it, so a new lookup belongs here when it is written.
LOOKUP_INDEXES: Dict[str, List[Tuple[str, ...]]] = {
    MARKETS_COLLECTION: [
        (market_doc_key("id"),),
        # An organization's markets: the Markets list, and deleting an organization.
        (market_doc_key("organization_id"),),
        # The markets a person holds a role on: a role is a key of the roles map, named by the
        # person's id, so only a wildcard index covers it.
        (f"{market_doc_key('roles')}.$**",),
    ],
    ORGANIZATIONS_COLLECTION: [
        ("id",),
        # "The organizations this person is in" (`organization_people.of_person`): a place is a
        # key of the people map, named by the person's id, so only a wildcard index covers it, as
        # `roles.$**` covers a market's.
        ("people.$**",),
    ],
    # The images a market's floorplans hold, summed by the organization's byte quota
    # (`usage_limits`, `gridfs_service.bytes_held_for_markets`) and deleted with the market.
    "floorplan_images.files": [
        ("metadata.marketId",),
    ],
    USERS_COLLECTION: [
        ("id",),
        # The email is not here: `api.users.ensure_user_indexes` builds it UNIQUE (E32/F03/S04).
        *((field,) for field in account_secrets.LOOKUP_FIELDS),
        # Every signed-in request loads the account by it, from its sign-in's record.
        ("login_id",),
    ],
    APPLICATIONS_COLLECTION: [
        ("id",),
        # The applications waiting to be dealt as they arrived, read while a deal holds the market.
        ("market_id", "arriving"),
    ],
    # The check-ins are not here: `api.attendance.ensure_attendance_indexes` builds
    # (market_id, vendor_email, date) UNIQUE (T270), and its prefix serves a vendor's check-ins.
    # A market's history, deleted with the market; and read a page at a time, newest first,
    # wherever a list of it stands (`history.entries_page`). An organization's
    # own history is read the same way in Manage organization, and deleted with it by its prefix.
    HISTORY_COLLECTION: [
        ("market_id",),
        ("market_id", "at", "id"),
        ("organization_id", "at", "id"),
    ],
    # A market's notes, read whole by each page that shows its vendors, and one vendor's written.
    VENDOR_NOTES_COLLECTION: [
        ("market_id", "vendor_email"),
    ],
    # A vendor's payments, read one vendor at a time by the drawer's Payment tab and deleted with
    # the market.
    PAYMENTS_COLLECTION: [
        ("market_id", "vendor_email"),
    ],
    # What is kept of a vendor's table-days is not here: `payments.ensure_payment_indexes` builds
    # (market_id, vendor_email, date) UNIQUE (T270), and its prefix serves a vendor's days.
    DELETION_TRAIL_COLLECTION: [
        ("organization_id",),
    ],
}


def _indexed_fields(collection: Any) -> set:
    """The field lists the collection's existing indexes cover, whatever their names or options."""
    return {
        tuple(field for field, _direction in info["key"])
        for info in collection.index_information().values()
    }


def _boot_database() -> Any:
    """The database boot builds into. Its own function, so the test suite - which has no database -
    can answer it in-process, as it answers the migration probe."""
    return db_config.get_database()


def ensure_lookup_indexes(db: Optional[Any] = None) -> List[str]:
    """Build every index in ``LOOKUP_INDEXES`` the database lacks, and say which were built.

    An index on the same fields already there is left alone, whatever its options: the migrated
    databases hold unique id indexes under the default names, and asking for a plain one beside
    them would be refused as a conflict.
    """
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
