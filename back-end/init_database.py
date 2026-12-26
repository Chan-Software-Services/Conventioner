#!/usr/bin/env python3
from db_config import get_database
from lookup_indexes import ensure_lookup_indexes
from api.applications import (
    APPLICANT_EMAIL_FIELD,
    APPLICANT_IDENTITY_INDEX,
    APPLICATION_TYPE_FIELD,
    APPLICATIONS_COLLECTION,
    MARKET_ID_FIELD,
)
from market_documents import (
    MARKET_KEY_MIGRATION,
    MARKET_SLUG_INDEX,
    MARKETS_COLLECTION,
    SCHEMA_COLLECTION,
    ensure_market_slug_index,
    pending_market_key_rewrites,
    record_market_key_migration,
)


def init_database():
    db = get_database('conventioner')

    collections_to_create = [
        'users', 'markets', 'organizations', 'attendance',
        APPLICATIONS_COLLECTION, SCHEMA_COLLECTION,
    ]
    created_collections = []

    for collection_name in collections_to_create:
        if collection_name not in db.list_collection_names():
            db.create_collection(collection_name)
            print(f"✅ Created collection: {collection_name}")
            created_collections.append(collection_name)
        else:
            print(f"ℹ️  Collection already exists: {collection_name}")

    db[APPLICATIONS_COLLECTION].create_index([(MARKET_ID_FIELD, 1)])
    print(f"✅ Ensured index on {APPLICATIONS_COLLECTION}.{MARKET_ID_FIELD}")

    db[APPLICATIONS_COLLECTION].create_index(
        [(MARKET_ID_FIELD, 1), (APPLICANT_EMAIL_FIELD, 1), (APPLICATION_TYPE_FIELD, 1)],
        unique=True,
        name=APPLICANT_IDENTITY_INDEX,
    )
    print(f"✅ Ensured unique index {APPLICANT_IDENTITY_INDEX} on {APPLICATIONS_COLLECTION}")

    ensure_market_slug_index(db)
    print(f"✅ Ensured index {MARKET_SLUG_INDEX} on {MARKETS_COLLECTION}")

    for built in ensure_lookup_indexes(db):
        print(f"✅ Built lookup index {built}")

    existing_collections = db.list_collection_names()
    print(f"\n📊 Database 'conventioner' contains {len(existing_collections)} collection(s):")
    for coll in existing_collections:
        count = db[coll].count_documents({})
        print(f"   - {coll}: {count} document(s)")

    pending = pending_market_key_rewrites(db)
    if pending:
        print(f"\n⚠️  {len(pending)} market(s) are not in canonical form (legacy keys, or no slug).")
        print(f"   The app will refuse to boot. Run: python {MARKET_KEY_MIGRATION}")
    else:
        record_market_key_migration(db)
        print("\n✅ Market documents are in canonical form")

    if created_collections:
        print(f"\n✅ Successfully initialized database with collections: {', '.join(created_collections)}")
    else:
        print("\n✅ Database already initialized")

    return True


if __name__ == "__main__":
    init_database()
