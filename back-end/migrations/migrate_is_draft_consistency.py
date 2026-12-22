#!/usr/bin/env python3
import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from datatypes import MarketPhase
from db_config import get_database


DRAFT = MarketPhase.DRAFT.value
PUBLISHED = MarketPhase.ARCHIVED.value

NON_DRAFT_PHASE = {"$exists": True, "$ne": DRAFT}

REPAIRS = [
    (
        {"phase": DRAFT, "isDraft": False},
        {"phase": PUBLISHED},
        f"phase == draft, isDraft=false (published by the old build) -> phase {PUBLISHED}",
    ),
    (
        {"phase": NON_DRAFT_PHASE, "isDraft": True},
        {"isDraft": False},
        "phase != draft, isDraft=true -> isDraft false",
    ),
    (
        {"phase": DRAFT, "isDraft": {"$exists": False}},
        {"isDraft": True},
        "isDraft missing, phase=draft -> isDraft true",
    ),
    (
        {"phase": NON_DRAFT_PHASE, "isDraft": {"$exists": False}},
        {"isDraft": False},
        "isDraft missing, phase!=draft -> isDraft false",
    ),
]


def migrate(db, dry_run=False):
    collection = db.markets

    if dry_run:
        total = 0
        for query, changes, label in REPAIRS:
            for doc in collection.find(query):
                total += 1
                print(
                    f"[DRY RUN] market {doc.get('id')}: "
                    f"phase={doc.get('phase')} isDraft={doc.get('isDraft')} "
                    f"-> would set {changes} ({label})"
                )
        print(f"\nDRY RUN: would update {total} market(s)")
        return

    updated = 0
    for query, changes, label in REPAIRS:
        result = collection.update_many(query, {"$set": changes})
        if result.modified_count:
            print(f"  {label}: {result.modified_count}")
        updated += result.modified_count

    print(f"Updated {updated} market(s) total")
    if updated == 0:
        print("All markets already consistent -- migration was already applied.")


def main():
    parser = argparse.ArgumentParser(
        description="Bring isDraft and phase into agreement on every stored market"
    )
    parser.add_argument("--dry-run", action="store_true", help="Preview changes without applying")
    args = parser.parse_args()

    db = get_database()
    migrate(db, dry_run=args.dry_run)


if __name__ == "__main__":
    main()
