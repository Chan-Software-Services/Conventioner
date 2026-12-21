#!/usr/bin/env python3
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from db_config import get_database  # noqa: E402


def migrate(dry_run: bool = False) -> int:
    db = get_database()
    markets = db["markets"]

    published = abandoned = 0
    for doc in markets.find({"phase": "archived"}):
        assignment = doc.get("assignmentObject") or {}
        placements = assignment.get("vendorAssignments") or []
        name = doc.get("name", doc.get("id"))

        if not placements:
            abandoned += 1
            print(f"  . {name}: no assignment, left archived (abandoned)")
            continue

        published += 1
        print(f"  - {name}: {len(placements)} placement(s) -> market_days")
        if not dry_run:
            markets.update_one(
                {"_id": doc["_id"]},
                {"$set": {"phase": "market_days", "isDraft": False}},
            )

    verb = "would move" if dry_run else "moved"
    print(f"\n{verb} {published} published market(s) to market_days.")
    if abandoned:
        print(f"{abandoned} left archived because they carry no assignment.")
    return published


if __name__ == "__main__":
    raise SystemExit(0 if migrate(dry_run="--dry-run" in sys.argv) >= 0 else 1)
