#!/usr/bin/env python3
"""Approve every organization that exists before the deploy that gates market creation (T832, ADR 0052).

Why: from that deploy only an approved organization creates markets (``create_owned_market``), and
an organization is approved when it carries ``approval``. Every organization made before it is
one an organizer already runs, so each is approved here as ``via: existing`` with ``by`` null: it
keeps creating markets, and the site admin's Approvals page lists it as approved, not as waiting.

What it writes, for each live organization with no ``approval``: one conditional write through
``organization_approval.approve`` and its history entry
(``approve-organization``, kind ``approved``, ``via: existing``, no actor). An organization being
deleted is left alone. Beside another run, a write that finds the organization approved changes
nothing and records nothing.

It runs once. When a run completes it records ``MIGRATION_ID`` in ``schema_migrations``, and a later
run finds that marker and changes nothing: a revocation made since is never undone, because an
organization the site admin revoked has no ``approval`` and would otherwise be approved again. A
dry run writes no marker.

When to run it: BEFORE the deploy, and why, are written in full in the section
``migrate_approve_existing_organizations.py`` of ``docs/RELEASING.md``.

Usage, from ``back-end/`` (the production database address passed inline, never from ``.env``):
    MONGODB_URI='<production URI>' python migrations/migrate_approve_existing_organizations.py --dry-run
    MONGODB_URI='<production URI>' python migrations/migrate_approve_existing_organizations.py

``--dry-run`` prints the count and the ids it would approve, never a name, and writes nothing.
"""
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


def migrate(db, dry_run: bool = False) -> Dict[str, Any]:
    """Approve every live, unapproved organization as ``existing``, or say which would be, once.
    Returns the counts it printed: ``found`` (the ids to approve), ``approved`` and
    ``already_approved``."""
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
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true",
                        help="Say how many organizations would be approved, by id; write nothing")
    args = parser.parse_args()

    from db_config import get_database

    migrate(get_database(), dry_run=args.dry_run)


if __name__ == "__main__":
    main()
