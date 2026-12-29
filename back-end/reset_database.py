#!/usr/bin/env python3
import os

from db_config import get_database, require_named_database

APP_COLLECTIONS = (
    'organizations',
    'organization_logos',
    'markets',
    'users',
    'applications',
    'attendance',
    'applicant_login_challenges',
    'sign_in_attempts',
    'organizer_sessions',
    'vendor_remembered_sign_ins',
    'floorplan_templates',
    'source_data',
    'history',
    'placement_history',
    'deletion_trail',
    'vendor_notes',
    'payments',
    'amounts_owed',
    'invitations',
    'approval_links',
    'quota_reservations',
    'connected_apps',
    'connected_app_tokens',
    'connected_app_requests',
    'client_documents',
)

GRIDFS_BUCKETS = ('floorplan_images',)

PRESERVED = ('schema_migrations',)


HOSTED_REFUSAL = (
    "Refusing to reset: MONGODB_URI is set, so this would erase a hosted database (production "
    "is reached that way). This script resets the local stack and CI, which use MONGODB_HOST. "
    "Unset MONGODB_URI to reset a local database; a hosted one is never reset by a script."
)


def reset_database():
    if os.getenv("MONGODB_URI"):
        raise SystemExit(HOSTED_REFUSAL)
    require_named_database()
    db = get_database()

    names = set(db.list_collection_names())
    targets = list(APP_COLLECTIONS)
    for bucket in GRIDFS_BUCKETS:
        targets += [f'{bucket}.files', f'{bucket}.chunks']

    for name in targets:
        result = db[name].delete_many({})
        print(f"  {name}: deleted {result.deleted_count} document(s)")

    unlisted = names - set(targets) - set(PRESERVED)
    if unlisted:
        print("\n  Not cleared, and not in this script's list:")
        for name in sorted(unlisted):
            print(f"    {name}: {db[name].count_documents({})} document(s) left in place")
        print("  Add them to APP_COLLECTIONS if they are application data.")

    print("\n✅ Database reset complete")


if __name__ == "__main__":
    print("Resetting database...")
    reset_database()
