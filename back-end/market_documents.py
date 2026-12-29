from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple

from assignment.utils import (
    convert_keys_to_camel_case,
    convert_keys_to_snake_case,
    snake_to_camel,
)
from datatypes import (
    IntakeMode,
    Market,
    MarketPhase,
    applications_stopped_from_market_document,
    intake_mode_from_market_document,
    market_name_slug,
    phase_from_market_document,
)
from tombstone import live

MONGO_ID_KEY = "_id"

MARKETS_COLLECTION = "markets"
SCHEMA_COLLECTION = "schema_migrations"
MARKET_KEY_MIGRATION_ID = "market_document_keys"
MARKET_SLUG_MIGRATION_ID = "market_slugs"
MARKET_SLUG_UNIQUE_MIGRATION_ID = "market_slugs_unique"

MARKET_MIGRATION_IDS = (
    MARKET_KEY_MIGRATION_ID,
    MARKET_SLUG_MIGRATION_ID,
    MARKET_SLUG_UNIQUE_MIGRATION_ID,
)

MARKET_SLUG_INDEX = "market_slug"

MARKET_KEY_MIGRATION = "migrations/migrate_market_keys.py"

MARKET_KEY_MIGRATION_RECOVERY = (
    f"Run: docker compose run --rm backend python {MARKET_KEY_MIGRATION}"
)


class MarketKeyMigrationError(RuntimeError):
    pass


class MarketKeyMigrationMissingError(MarketKeyMigrationError):
    def __init__(self, missing: Sequence[str]) -> None:
        super().__init__(
            f"The market-document migration has not been applied to this database: no "
            f"{', '.join(repr(marker) for marker in missing)} marker in the "
            f"'{SCHEMA_COLLECTION}' collection. Readers name the canonical camelCase key only, so "
            f"any market still stored under legacy snake_case keys is invisible to the public "
            f"vendor page and to organization-scoped market lists; the public slug lookup "
            f"names the stored slug, so any market that has not been given one is invisible to "
            f"every public URL it appears on.\n{MARKET_KEY_MIGRATION_RECOVERY}"
        )
        self.missing = tuple(missing)


class MarketKeyMigrationUnverifiableError(MarketKeyMigrationError):
    def __init__(self, cause: BaseException) -> None:
        super().__init__(
            f"Could not read the market-document migration markers "
            f"({', '.join(repr(marker) for marker in MARKET_MIGRATION_IDS)}) from the "
            f"'{SCHEMA_COLLECTION}' collection ({type(cause).__name__}, code "
            f"{getattr(cause, 'code', None)}). An unknown migration state is not a "
            f"migrated one, so this refuses to serve rather than risk hiding every market "
            f"stored under legacy keys. Make the database reachable, then confirm the "
            f"migration manually:\n{MARKET_KEY_MIGRATION_RECOVERY}"
        )
        self.cause = cause


def read_market_key_migration_marker(
    db: Any, migration_id: str = MARKET_KEY_MIGRATION_ID,
) -> Optional[Dict[str, Any]]:
    return db[SCHEMA_COLLECTION].find_one({MONGO_ID_KEY: migration_id})


def assert_market_key_migration_recorded(db: Any) -> None:
    missing = []
    for migration_id in MARKET_MIGRATION_IDS:
        try:
            marker = read_market_key_migration_marker(db, migration_id)
        except Exception as e:
            raise MarketKeyMigrationUnverifiableError(e) from e
        if marker is None:
            missing.append(migration_id)
    if missing:
        raise MarketKeyMigrationMissingError(missing)


def record_market_key_migration(db: Any) -> None:
    applied_at = datetime.now(timezone.utc).isoformat()
    for migration_id in MARKET_MIGRATION_IDS:
        db[SCHEMA_COLLECTION].update_one(
            {MONGO_ID_KEY: migration_id},
            {"$set": {"appliedAt": applied_at}},
            upsert=True,
        )


class MarketSlugCollisionError(MarketKeyMigrationError):
    def __init__(self, clashes: Dict[str, List[Dict[str, Any]]]) -> None:
        lines = [
            f"  /{slug}: "
            + ", ".join(f"{doc.get('name')!r} (id {doc.get('id')})" for doc in docs)
            for slug, docs in sorted(clashes.items())
        ]
        super().__init__(
            "These markets share a public address, and a public address must belong to one "
            "market. Rename all but one market in each group, then run the migration again:\n"
            + "\n".join(lines)
        )
        self.clashes = clashes


MARKET_SLUG_INDEX_FILTER = {"slug": {"$gt": ""}}


def market_slug_collisions(docs: Sequence[Dict[str, Any]]) -> Dict[str, List[Dict[str, Any]]]:
    by_slug: Dict[str, List[Dict[str, Any]]] = {}
    for doc in docs:
        slug = market_name_slug(doc.get("name") or "")
        if slug:
            by_slug.setdefault(slug, []).append(doc)
    return {slug: group for slug, group in by_slug.items() if len(group) > 1}


def ensure_market_slug_index(db: Any) -> None:
    markets = db[MARKETS_COLLECTION]
    clashes = market_slug_collisions(list(markets.find({})))
    if clashes:
        raise MarketSlugCollisionError(clashes)
    existing = markets.index_information().get(MARKET_SLUG_INDEX)
    if existing is not None and not existing.get("unique"):
        markets.drop_index(MARKET_SLUG_INDEX)
    markets.create_index(
        market_doc_key("slug"),
        name=MARKET_SLUG_INDEX,
        unique=True,
        partialFilterExpression=MARKET_SLUG_INDEX_FILTER,
    )


def pending_market_key_rewrites(db: Any) -> List[Tuple[Dict[str, Any], Dict[str, Any]]]:
    rewrites = (
        (doc, normalize_market_document(doc)) for doc in db[MARKETS_COLLECTION].find({})
    )
    return [(doc, normalized) for doc, normalized in rewrites if doc != normalized]


def apply_market_key_migration(db: Any) -> int:
    rewritten = 0
    for doc, normalized in pending_market_key_rewrites(db):
        result = db[MARKETS_COLLECTION].replace_one(
            {MONGO_ID_KEY: doc[MONGO_ID_KEY]}, normalized
        )
        rewritten += result.modified_count
    ensure_market_slug_index(db)
    record_market_key_migration(db)
    return rewritten


def market_doc_key(field: str) -> str:
    return snake_to_camel(field)


def market_doc_filter(field: str, value: Any) -> Dict[str, Any]:
    return {market_doc_key(field): value}


def market_doc_field(document: Dict[str, Any], field: str, default: Any = None) -> Any:
    return document.get(market_doc_key(field), default)


def market_doc_projection(fields: Sequence[str]) -> Dict[str, Any]:
    return {market_doc_key(field): 1 for field in fields}


NEVER_SERVED_FIELDS: Tuple[str, ...] = ("door_code", "theme")
SAVE_ID_KEY = "saveId"


def leave_out_what_no_read_serves(document: Dict[str, Any]) -> None:
    for field in NEVER_SERVED_FIELDS:
        document.pop(market_doc_key(field), None)
    plan = market_doc_field(document, "setup_object") or {}
    for floorplan in plan.get("floorplans") or []:
        floorplan.pop(SAVE_ID_KEY, None)


_SLUG_LOOKUP_FIELDS: Tuple[str, ...] = ("name", "phase", "is_draft")


APPLICANT_SURFACE_PHASES = tuple(phase for phase in MarketPhase if phase is not MarketPhase.DRAFT)


def non_draft_market_prefilter() -> Dict[str, Any]:
    return {
        "$nor": [
            {"isDraft": True, "phase": "draft"},
        ]
    }


def market_by_slug(
    collection: Any,
    market_slug: str,
    serving_phases: Sequence[MarketPhase],
    fields: Optional[Sequence[str]] = None,
) -> Optional[Dict[str, Any]]:
    if not market_slug:
        return None
    target = market_slug.strip().lower()
    query = live({**non_draft_market_prefilter(), **market_doc_filter("slug", target)})
    projection = (
        None if fields is None else market_doc_projection((*_SLUG_LOOKUP_FIELDS, *fields))
    )
    for candidate in collection.find(query, projection):
        if market_name_slug(candidate.get("name", "")) != target:
            continue
        if phase_from_market_document(candidate) not in serving_phases:
            continue
        return candidate
    return None


_DOCUMENT_READ_FIELDS = ("phase", "intake_mode")


def market_serves_applicants(market_doc: Dict[str, Any]) -> bool:
    return intake_mode_from_market_document(market_doc) is IntakeMode.FORM


def applicant_intake_market_by_slug(
    collection: Any, market_slug: str, fields: Optional[Sequence[str]] = None,
) -> Optional[Dict[str, Any]]:
    projected = None if fields is None else (*fields, "intake_mode")
    market_doc = market_by_slug(
        collection, market_slug, APPLICANT_SURFACE_PHASES, fields=projected,
    )
    if market_doc is None:
        return None
    if not market_serves_applicants(market_doc):
        return None
    return market_doc


def vendor_page_market_by_slug(
    collection: Any, market_slug: str, fields: Optional[Sequence[str]] = None,
) -> Optional[Dict[str, Any]]:
    projected = None if fields is None else (*fields, *_VENDOR_PAGE_GATE_FIELDS)
    market_doc = market_by_slug(
        collection, market_slug, APPLICANT_SURFACE_PHASES, fields=projected,
    )
    if market_doc is None:
        return None
    if market_serves_applicants(market_doc) or market_doc_field(market_doc, "results_published"):
        return market_doc
    if _reached_market_days(market_doc):
        return market_doc
    return None


def public_map_market_by_slug(collection: Any, market_slug: str) -> Optional[Market]:
    market_doc = vendor_page_market_by_slug(collection, market_slug)
    if market_doc is None:
        return None
    return _open_map_market(market_doc)


def public_map_is_open(market_doc: Dict[str, Any]) -> bool:
    return _open_map_market(market_doc) is not None


def _open_map_market(market_doc: Dict[str, Any]) -> Optional[Market]:
    if not results_are_out(market_doc):
        return None
    if phase_from_market_document(market_doc) is MarketPhase.ARCHIVED:
        return None
    try:
        market = market_from_document(market_doc)
    except Exception:
        return None
    import public_map as PublicMap
    return market if PublicMap.is_open(market) else None


def results_are_out(market_doc: Dict[str, Any]) -> bool:
    return bool(market_doc_field(market_doc, "results_published")) or _reached_market_days(market_doc)


_VENDOR_PAGE_GATE_FIELDS: Tuple[str, ...] = ("intake_mode", "results_published", "id", "phase_history")


def _reached_market_days(market_doc: Dict[str, Any]) -> bool:
    if phase_from_market_document(market_doc) is MarketPhase.MARKET_DAYS:
        return True
    import api.attendance as AttendanceApi
    return AttendanceApi.market_ran(market_doc)


def market_id_at_slug(collection: Any, market_slug: str) -> Optional[str]:
    if not market_slug:
        return None
    found = collection.find_one(
        market_doc_filter("slug", market_slug.strip().lower()), market_doc_projection(("id",)),
    )
    return (found or {}).get("id") or None


def market_dates_of(market_doc: Dict[str, Any]) -> List[str]:
    setup = market_doc_field(market_doc, "setup_object") or {}
    return sorted(
        str(entry.get("date"))
        for entry in (setup.get("marketDates") or [])
        if isinstance(entry, dict) and entry.get("date")
    )


def market_from_document(
    document: Dict[str, Any], market_snake: Optional[Dict[str, Any]] = None
) -> Market:
    if market_snake is not None:
        doc = convert_keys_to_snake_case(document)
        doc.update(market_snake)
    else:
        doc = convert_keys_to_snake_case(document)
    model_data = {
        k: v for k, v in doc.items()
        if k in Market.model_fields and k not in _DOCUMENT_READ_FIELDS
    }
    market = Market(**model_data)
    object.__setattr__(market, "phase", phase_from_market_document(document))
    object.__setattr__(market, "intake_mode", intake_mode_from_market_document(document))
    object.__setattr__(
        market, "applications_stopped", applications_stopped_from_market_document(document),
    )
    market._stored_document = document
    return market


def normalize_market_document(document: Dict[str, Any]) -> Dict[str, Any]:
    normalized: Dict[str, Any] = {}
    for key, value in document.items():
        if key == MONGO_ID_KEY:
            normalized[key] = value
            continue
        canonical_key = market_doc_key(convert_keys_to_snake_case({key: value}).popitem()[0])
        if canonical_key != key and canonical_key in document:
            continue
        normalized[canonical_key] = convert_keys_to_camel_case(value)

    normalized[market_doc_key("slug")] = market_name_slug(normalized.get("name") or "")
    return normalized
