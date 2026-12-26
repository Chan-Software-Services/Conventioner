#!/usr/bin/env python3
import argparse
import os
import sys
from typing import Dict

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

HOLDS_THE_FIELD = {"organizations": {"$exists": True}}
HELP_TEXT = "Remove the unused organizations list from every account."


def migrate(db, dry_run: bool = False) -> Dict[str, int]:
    users = db.users
    total = len(list(users.find({}, {"id": 1})))
    if dry_run:
        removed = len(list(users.find(HOLDS_THE_FIELD, {"id": 1})))
    else:
        removed = users.update_many(HOLDS_THE_FIELD, {"$unset": {"organizations": ""}}).matched_count
    counts = {"removed": removed, "already_clear": max(total - removed, 0)}

    print(f"{'Would remove' if dry_run else 'Removed'} organizations from "
          f"{counts['removed']} account(s); {counts['already_clear']} already held none.")
    if not counts["removed"]:
        print("Nothing to remove: the migration has already run.")
    return counts


def main() -> None:
    parser = argparse.ArgumentParser(description=HELP_TEXT)
    parser.add_argument("--dry-run", action="store_true",
                        help="Say how many accounts would change; write nothing")
    args = parser.parse_args()

    from db_config import get_database

    migrate(get_database(), dry_run=args.dry_run)


if __name__ == "__main__":
    main()
