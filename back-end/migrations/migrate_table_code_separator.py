#!/usr/bin/env python3
import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from datatypes import table_code_for
from db_config import get_database


def rewritten_code(code, section_names):
    text = str(code or "")
    for name in sorted(section_names, key=len, reverse=True):
        if not name or not text.startswith(name):
            continue
        remainder = text[len(name):]
        if remainder.isdigit():
            return table_code_for(name, int(remainder))
    return None


def _migrated_market(document):
    setup = document.get("setupObject") or {}
    section_names = [
        str(section.get("name") or "")
        for section in (setup.get("sections") or [])
        if isinstance(section, dict)
    ]
    if not section_names:
        return {}, 0

    changes = {}
    assignment = document.get("assignmentObject") or {}

    for index, placement in enumerate(assignment.get("vendorAssignments") or []):
        if not isinstance(placement, dict):
            continue
        separated = rewritten_code(placement.get("tableCode"), section_names)
        if separated is not None:
            changes[f"assignmentObject.vendorAssignments.{index}.tableCode"] = separated

    statistics = assignment.get("assignmentStatistics") or {}
    for date, entries in (statistics.get("unassignedTables") or {}).items():
        if not isinstance(entries, list):
            continue
        for index, entry in enumerate(entries):
            if not isinstance(entry, dict):
                continue
            separated = rewritten_code(entry.get("tableCode"), section_names)
            if separated is not None:
                path = f"assignmentObject.assignmentStatistics.unassignedTables.{date}.{index}"
                changes[f"{path}.tableCode"] = separated

    return changes, len(changes)


def migrate(db, dry_run=False):
    collection = db.markets

    markets = 0
    codes = 0
    for document in collection.find({"assignmentObject.vendorAssignments.0": {"$exists": True}}):
        changes, count = _migrated_market(document)
        if not changes:
            continue
        markets += 1
        codes += count
        if dry_run:
            sample = next(iter(changes.items()))
            print(
                f"[DRY RUN] market {document.get('id')}: {count} table code(s), "
                f"e.g. {sample[0]} -> {sample[1]!r}"
            )
            continue
        collection.update_one({"_id": document["_id"]}, {"$set": changes})

    prefix = "DRY RUN: would update" if dry_run else "Updated"
    print(f"{prefix} {codes} table code(s) across {markets} market(s)")
    if markets == 0:
        print("Every stored table code already carries its separator.")


def main():
    parser = argparse.ArgumentParser(
        description="Separate section name from table number in every stored table code"
    )
    parser.add_argument("--dry-run", action="store_true", help="Preview changes without applying")
    args = parser.parse_args()

    migrate(get_database(), dry_run=args.dry_run)


if __name__ == "__main__":
    main()
