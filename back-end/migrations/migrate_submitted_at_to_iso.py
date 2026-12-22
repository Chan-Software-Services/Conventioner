#!/usr/bin/env python3
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from csv_import import normalized_submitted_at  # noqa: E402
from db_config import get_database  # noqa: E402


def migrate(dry_run: bool = False) -> int:
    db = get_database()
    applications = db["applications"]

    changed = unreadable = 0
    for doc in applications.find({"submitted_at": {"$nin": [None, ""]}}):
        raw = doc.get("submitted_at")
        try:
            iso = normalized_submitted_at(raw)
        except ValueError:
            unreadable += 1
            print(f"  ? {doc.get('applicant_email', doc.get('id'))}: cannot read {raw!r}, left alone")
            continue

        if iso == raw:
            continue

        changed += 1
        print(f"  - {doc.get('applicant_email', doc.get('id'))}: {raw!r} -> {iso!r}")
        if not dry_run:
            applications.update_one({"_id": doc["_id"]}, {"$set": {"submitted_at": iso}})

    verb = "would rewrite" if dry_run else "rewrote"
    print(f"\n{verb} {changed} application(s).")
    if unreadable:
        print(f"{unreadable} left alone because their timestamp could not be read.")
    return changed


if __name__ == "__main__":
    raise SystemExit(0 if migrate(dry_run="--dry-run" in sys.argv) >= 0 else 1)
