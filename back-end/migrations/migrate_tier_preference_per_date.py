#!/usr/bin/env python3
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from db_config import get_database  # noqa: E402
from essential_fields import AVAILABLE_DATES_KEY, TIER_PREFERENCE_KEY  # noqa: E402


def migrate(dry_run: bool = False) -> int:
    db = get_database()
    applications = db["applications"]

    changed = stranded = 0
    for doc in applications.find({f"form_data.{TIER_PREFERENCE_KEY}": {"$exists": True}}):
        form_data = doc.get("form_data") or {}
        tiers = form_data.get(TIER_PREFERENCE_KEY)

        if isinstance(tiers, dict):
            continue
        if not isinstance(tiers, list):
            continue

        who = doc.get("applicant_email", doc.get("id"))
        dates = form_data.get(AVAILABLE_DATES_KEY) or []
        if tiers and not dates:
            stranded += 1
            print(f"  ? {who}: {tiers} but no available dates, left alone")
            continue

        per_date = {date: list(tiers) for date in dates}
        changed += 1
        print(f"  - {who}: {tiers} -> {len(per_date)} date(s)")
        if not dry_run:
            applications.update_one(
                {"_id": doc["_id"]},
                {"$set": {f"form_data.{TIER_PREFERENCE_KEY}": per_date}},
            )

    verb = "would convert" if dry_run else "converted"
    print(f"\n{verb} {changed} application(s).")
    if stranded:
        print(f"{stranded} left alone because they name no available dates.")
    return changed


if __name__ == "__main__":
    raise SystemExit(0 if migrate(dry_run="--dry-run" in sys.argv) >= 0 else 1)
