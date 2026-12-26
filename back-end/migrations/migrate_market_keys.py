#!/usr/bin/env python3
import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from db_config import get_database
from market_documents import (
    MARKET_MIGRATION_IDS,
    MARKET_SLUG_INDEX,
    MARKETS_COLLECTION,
    SCHEMA_COLLECTION,
    MarketSlugCollisionError,
    apply_market_key_migration,
    market_slug_collisions,
    pending_market_key_rewrites,
)


def legacy_keys(doc, normalized):
    return sorted(key for key in doc if key not in normalized)


def added_keys(doc, normalized):
    return sorted(key for key in normalized if key not in doc)


def migrate(db, dry_run=False):
    markers = ", ".join(repr(marker) for marker in MARKET_MIGRATION_IDS)
    if dry_run:
        pending = pending_market_key_rewrites(db)
        for doc, normalized in pending:
            dropped = legacy_keys(doc, normalized)
            added = added_keys(doc, normalized)
            print(
                f"[DRY RUN] market {doc.get('id')}: rewrite into canonical form"
                + (f" (drop {', '.join(dropped)})" if dropped else "")
                + (f" (add {', '.join(added)})" if added else "")
            )
        clashes = market_slug_collisions(list(db[MARKETS_COLLECTION].find({})))
        for slug, docs in sorted(clashes.items()):
            names = ", ".join(repr(doc.get("name")) for doc in docs)
            print(f"[DRY RUN] /{slug} is shared by {names}: rename all but one first")
        print(f"\nDRY RUN: would rewrite {len(pending)} market(s)")
        print(f"DRY RUN: would build the '{MARKET_SLUG_INDEX}' index")
        print(f"DRY RUN: would record {markers} in '{SCHEMA_COLLECTION}'")
        return

    rewritten = apply_market_key_migration(db)

    print(f"Rewrote {rewritten} market(s)")
    if not rewritten:
        print("Nothing to rewrite -- every market document was already canonical.")
    print(f"Built the '{MARKET_SLUG_INDEX}' index on the markets collection")
    print(f"Recorded {markers} in '{SCHEMA_COLLECTION}' -- the app will boot.")


def main():
    parser = argparse.ArgumentParser(
        description="Rewrite market documents into canonical form (camelCase keys, stored slug)"
    )
    parser.add_argument("--dry-run", action="store_true", help="Preview changes without applying")
    args = parser.parse_args()

    db = get_database()
    try:
        migrate(db, dry_run=args.dry_run)
    except MarketSlugCollisionError as clash:
        print(clash, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
