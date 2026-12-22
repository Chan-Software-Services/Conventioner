#!/usr/bin/env python3
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from db_config import get_database


def migrate_market_roles():
    db = get_database()
    markets_collection = db["markets"]

    markets = list(markets_collection.find({}))
    migrated_count = 0

    print(f"Found {len(markets)} markets to clean up...")

    for market in markets:
        market_id = market.get("_id")
        update_data = {"$unset": {}}

        if 'owner' in market:
            update_data["$unset"]["owner"] = ""
        if 'editors' in market:
            update_data["$unset"]["editors"] = ""
        if 'viewers' in market:
            update_data["$unset"]["viewers"] = ""

        set_data = {}
        if 'roles' not in market or not market.get('roles'):
            print(f"  ⚠ Warning: Market {market.get('name', 'unknown')} has no roles dict!")
            continue

        if 'organization' not in market:
            set_data["organization"] = None
        if 'theme' not in market:
            set_data["theme"] = None

        if update_data["$unset"] or set_data:
            if set_data:
                update_data["$set"] = set_data
            markets_collection.update_one(
                {"_id": market_id},
                update_data
            )
            migrated_count += 1
            print(f"  ✓ Cleaned up market: {market.get('name', 'unknown')}")

    print(f"\n✅ Cleaned up {migrated_count} markets")
    return migrated_count


def migrate_organization_structure():
    db = get_database()
    organizations_collection = db["organizations"]

    organizations = list(organizations_collection.find({}))
    migrated_count = 0

    if not organizations:
        print("No organizations found.")
        return 0

    print(f"\nFound {len(organizations)} organizations to clean up...")

    for org in organizations:
        org_id = org.get("_id")
        update_data = {"$unset": {}}

        if 'users' in org:
            update_data["$unset"]["users"] = ""

        set_data = {}
        if 'theme' not in org:
            set_data["theme"] = None

        if update_data["$unset"] or set_data:
            if set_data:
                update_data["$set"] = set_data
            organizations_collection.update_one(
                {"_id": org_id},
                update_data
            )
            migrated_count += 1
            print(f"  ✓ Cleaned up organization: {org.get('name', 'unknown')}")

    print(f"\n✅ Cleaned up {migrated_count} organizations")
    return migrated_count


def main():
    print("=" * 60)
    print("Starting role migration...")
    print("=" * 60)

    try:
        market_count = migrate_market_roles()

        org_count = migrate_organization_structure()

        print("\n" + "=" * 60)
        print(f"Migration complete!")
        print(f"  - Markets migrated: {market_count}")
        print(f"  - Organizations migrated: {org_count}")
        print("=" * 60)

    except Exception as e:
        print(f"\n❌ Migration failed: {str(e)}")
        import traceback
        traceback.print_exc()
        sys.exit(1)


if __name__ == "__main__":
    main()
