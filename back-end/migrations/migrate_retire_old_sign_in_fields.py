#!/usr/bin/env python3
"""Unset the old sign-in fields from every account, and drop their two lookup indexes (T855,
ADR 0028 and ADR 0029).

Why: an account keeps each sign-in secret as a record under ``secrets`` (ADR 0028), and a sign-in
as a record in ``organizer_sessions`` (ADR 0029). The release that brought the records kept
reading the fields they replaced for one release, so an account whose code, reset link or
verification link was issued before it was upgraded on first read. The release that removed
that read is the one this script follows: no app code reads or writes ``otp``, ``otp_expires``,
``otp_attempts``, ``password_reset_token``, ``password_reset_token_expires``,
``verification_token`` or ``verification_token_expires`` any more, so a value left in one is a
stored secret that nothing keeps true.

What it writes:

- ``$unset`` of the seven fields on every account holding any of them, in one update filtered on
  that, so an account stored while this runs is left alone;
- a drop of each index of ``users`` on exactly one of ``password_reset_token`` and
  ``verification_token``, ascending and with no other option, whatever its name: the two the
  boot built for them. An index another run dropped first counts as dropped. Any other index on
  those fields is left alone.

It never touches ``secrets``, ``login_id`` or any other field. Safe to run repeatedly, and beside
another run.

When to run it and its dry run are written in full in the section
``migrate_retire_old_sign_in_fields.py`` of ``docs/RELEASING.md``, and what to do after a rollback
in its rollback paragraph.

Usage, from ``back-end/`` (the production database address passed inline, never from ``.env``):
    MONGODB_URI='<production URI>' python migrations/migrate_retire_old_sign_in_fields.py --dry-run
    MONGODB_URI='<production URI>' python migrations/migrate_retire_old_sign_in_fields.py

``--dry-run`` prints what a run would remove and drop, and writes nothing.
"""
import argparse
import os
import sys
from typing import Any, Dict, List

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from pymongo.errors import OperationFailure  # noqa: E402

#: The fields an account held its sign-in secrets in before the records.
OLD_FIELDS = (
    "otp", "otp_expires", "otp_attempts",
    "password_reset_token", "password_reset_token_expires",
    "verification_token", "verification_token_expires",
)
#: The two of them the boot indexed, to find an account by a link opened.
INDEXED_FIELDS = ("password_reset_token", "verification_token")
#: An index's options that are not options: an index with any other is not one the boot built.
_NOT_OPTIONS = frozenset({"v", "key", "ns"})
#: The server's code for an index that is not there: another run dropped it first.
INDEX_NOT_FOUND = 27
#: An account the fields can be removed from: one holding any of them.
HOLDS_AN_OLD_FIELD = {"$or": [{field: {"$exists": True}} for field in OLD_FIELDS]}


def old_indexes(users) -> List[str]:
    """The name of each index on exactly one indexed old field, ascending, with no other option."""
    return [name for name, info in users.index_information().items()
            if [tuple(part) for part in info["key"]] in ([(field, 1)] for field in INDEXED_FIELDS)
            and set(info) <= _NOT_OPTIONS]


def _drop(users, name: str) -> None:
    try:
        users.drop_index(name)
    except OperationFailure as error:
        if error.code != INDEX_NOT_FOUND:
            raise


def migrate(db, dry_run: bool = False) -> Dict[str, Any]:
    """Unset the fields and drop their indexes, or say what would be. Returns the counts it
    printed: ``removed``, ``already_clear`` and ``indexes`` (the names dropped or to drop)."""
    users = db.users
    counts: Dict[str, Any] = {"removed": 0, "already_clear": 0, "indexes": []}

    total = users.count_documents({})
    if dry_run:
        counts["removed"] = users.count_documents(HOLDS_AN_OLD_FIELD)
    else:
        result = users.update_many(HOLDS_AN_OLD_FIELD,
                                   {"$unset": {field: "" for field in OLD_FIELDS}})
        counts["removed"] = result.matched_count
    counts["already_clear"] = max(total - counts["removed"], 0)

    counts["indexes"] = old_indexes(users)
    if not dry_run:
        for name in counts["indexes"]:
            _drop(users, name)

    print(f"{'Would unset' if dry_run else 'Unset'} the old sign-in fields on "
          f"{counts['removed']} account(s); {counts['already_clear']} held none.")
    if counts["indexes"]:
        print(f"{'Would drop' if dry_run else 'Dropped'} the index(es): "
              f"{', '.join(counts['indexes'])}.")
    else:
        print("No old index left to drop.")
    if not counts["removed"] and not counts["indexes"]:
        print("Nothing to remove: the migration has already run.")
    return counts


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true",
                        help="Say what would be unset and dropped; write nothing")
    args = parser.parse_args()

    from db_config import get_database

    migrate(get_database(), dry_run=args.dry_run)


if __name__ == "__main__":
    main()
