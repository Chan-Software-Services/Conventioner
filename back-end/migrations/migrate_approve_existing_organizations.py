#!/usr/bin/env python3
import argparse
import os
import sys
from datetime import datetime, timezone
from typing import Any, Dict, List

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import organization_approval as OrganizationApproval  # noqa: E402
from tombstone import live  # noqa: E402

MIGRATION_ID = "approve_existing_organizations_v1"
SCHEMA_COLLECTION = "schema_migrations"
HELP_TEXT = "Approve every organization that exists before the deploy that gates market creation."


def migrate(db, dry_run: bool = False) -> Dict[str, Any]:
    counts: Dict[str, Any] = {"found": [], "approved": 0, "already_approved": 0}
    if db[SCHEMA_COLLECTION].find_one({"_id": MIGRATION_ID}):
        print("Nothing to approve: the migration has already run.")
        return counts

    ids: List[str] = [doc["id"] for doc in db.organizations.find(
        live({OrganizationApproval.APPROVAL: {"$exists": False}}), {"id": 1})]
    counts["found"] = ids

    if dry_run:
        print(f"Would approve {len(ids)} organization(s) as existing.")
        for org_id in ids:
            print(f"  {org_id}")
        return counts

    for org_id in ids:
        if OrganizationApproval.approve(org_id, OrganizationApproval.EXISTING):
            counts["approved"] += 1
        else:
            counts["already_approved"] += 1

    print(f"Approved {counts['approved']} organization(s) as existing; "
          f"{counts['already_approved']} were approved or gone when reached.")
    if not ids:
        print("Nothing to approve: no live organization lacks an approval.")
    db[SCHEMA_COLLECTION].update_one(
        {"_id": MIGRATION_ID},
        {"$set": {"appliedAt": datetime.now(timezone.utc).isoformat()}},
        upsert=True,
    )
    print(f"Recorded '{MIGRATION_ID}' in '{SCHEMA_COLLECTION}': the migration will not run again.")
    return counts


def main() -> None:
    parser = argparse.ArgumentParser(description=HELP_TEXT)
    parser.add_argument("--dry-run", action="store_true",
                        help="Say how many organizations would be approved, by id; write nothing")
    args = parser.parse_args()

    from db_config import get_database

    migrate(get_database(), dry_run=args.dry_run)


if __name__ == "__main__":
    main()
