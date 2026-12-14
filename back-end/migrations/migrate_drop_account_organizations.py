#!/usr/bin/env python3
"""Remove the unused ``organizations`` list from every account.

Why: an account used to carry the ids of its organizations. Since the release that reads a
person's organizations from the organizations' own people maps nothing reads that list, and since
the one after, Register, ``create_account.py`` and ``create_test_user.py`` no longer write it, so a
new account never holds one. It stays on every older account, a second copy of who belongs where
that nothing keeps true.

What it writes: one ``$unset`` of ``organizations`` on every account that holds the field. An
account without it is left alone. Safe to run repeatedly, and beside another run.

**It must not run while production still serves code that reads the field.** The release before the
one that stopped reading it loads no account without ``organizations``, so none could sign in.
When it may run is written in full in the section ``migrate_drop_account_organizations.py`` of
``docs/RELEASING.md``.

Usage, from ``back-end/`` (the production database address passed inline, never from ``.env``):
    MONGODB_URI='<production URI>' python migrations/migrate_drop_account_organizations.py --dry-run
    MONGODB_URI='<production URI>' python migrations/migrate_drop_account_organizations.py

``--dry-run`` prints how many accounts a run would change, and writes nothing.
"""
import argparse
import os
import sys
from typing import Dict

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

#: An account the field can be removed from: one holding it, whatever its value.
HOLDS_THE_FIELD = {"organizations": {"$exists": True}}


def migrate(db, dry_run: bool = False) -> Dict[str, int]:
    """Remove ``organizations`` from every account holding it, or say how many would lose it.
    Returns the counts it printed: ``removed`` (the accounts changed, or to change) and
    ``already_clear`` (the accounts that held none)."""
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
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true",
                        help="Say how many accounts would change; write nothing")
    args = parser.parse_args()

    from db_config import get_database

    migrate(get_database(), dry_run=args.dry_run)


if __name__ == "__main__":
    main()
