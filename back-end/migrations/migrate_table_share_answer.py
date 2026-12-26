#!/usr/bin/env python3
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from essential_fields import (  # noqa: E402
    TABLE_SHARE_ALSO_KEY, TABLE_SHARE_ANSWER_KEY, TABLE_SHARE_EMAIL_KEY, table_share_answers,
)


def migrate(db=None, dry_run: bool = False) -> int:
    if db is None:
        from db_config import get_database
        db = get_database()
    applications = db.applications

    changed = 0
    for doc in applications.find({
        f"form_data.{TABLE_SHARE_EMAIL_KEY}": {"$exists": True},
        "$or": [
            {f"form_data.{TABLE_SHARE_ANSWER_KEY}": {"$exists": False}},
            {f"form_data.{TABLE_SHARE_ALSO_KEY}": {"$exists": False}},
        ],
    }):
        answers = doc["form_data"]
        words = answers.get(TABLE_SHARE_ANSWER_KEY, answers.get(TABLE_SHARE_EMAIL_KEY))
        rewritten = table_share_answers(words)
        changed += 1
        found = "found" if rewritten[TABLE_SHARE_EMAIL_KEY] else "none"
        print(f"  - application {doc.get('id')}: partner {found}")
        if not dry_run:
            applications.update_one({"_id": doc["_id"]}, {"$set": {
                f"form_data.{key}": value for key, value in rewritten.items()
            }})

    verb = "would rewrite" if dry_run else "rewrote"
    print(f"\n{verb} {changed} application(s).")
    return changed


if __name__ == "__main__":
    raise SystemExit(0 if migrate(dry_run="--dry-run" in sys.argv) >= 0 else 1)
