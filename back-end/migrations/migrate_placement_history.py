#!/usr/bin/env python3
import os
import sys
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def migrate_placement_history(db: Any, dry_run: bool = False) -> int:
    from api.market_actions import ASSIGN
    from history import HISTORY_COLLECTION, LEGACY_PLACEMENT_COLLECTION, placement_subject

    old = db[LEGACY_PLACEMENT_COLLECTION]
    entries = list(old.find({}))
    if dry_run or not entries:
        return len(entries)

    history = db[HISTORY_COLLECTION]
    for entry in entries:
        history.replace_one(
            {"_id": entry["_id"]},
            {
                **entry,
                "action": ASSIGN.id,
                "subject": placement_subject(entry.get("kind"), entry.get("detail") or {}),
            },
            upsert=True,
        )
    old.delete_many({"_id": {"$in": [entry["_id"] for entry in entries]}})
    if old.count_documents({}) == 0:
        old.drop()
    return len(entries)


def main() -> int:
    from db_config import get_database

    dry_run = "--dry-run" in sys.argv[1:]
    moved = migrate_placement_history(get_database(), dry_run=dry_run)
    verb = "would move" if dry_run else "moved"
    entries = "entry" if moved == 1 else "entries"
    print(f"✅ {moved} placement history {entries} {verb} into the history.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
