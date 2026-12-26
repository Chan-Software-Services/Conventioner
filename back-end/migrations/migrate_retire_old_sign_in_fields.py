#!/usr/bin/env python3
import argparse
import os
import sys
from typing import Any, Dict, List

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from pymongo.errors import OperationFailure  # noqa: E402

DESCRIPTION = (
    "Unset the old sign-in fields from every account, and drop their two lookup indexes "
    "(T855,"
)
OLD_FIELDS = (
    "otp", "otp_expires", "otp_attempts",
    "password_reset_token", "password_reset_token_expires",
    "verification_token", "verification_token_expires",
)
INDEXED_FIELDS = ("password_reset_token", "verification_token")
_NOT_OPTIONS = frozenset({"v", "key", "ns"})
INDEX_NOT_FOUND = 27
HOLDS_AN_OLD_FIELD = {"$or": [{field: {"$exists": True}} for field in OLD_FIELDS]}


def old_indexes(users) -> List[str]:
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
    parser = argparse.ArgumentParser(description=DESCRIPTION)
    parser.add_argument("--dry-run", action="store_true",
                        help="Say what would be unset and dropped; write nothing")
    args = parser.parse_args()

    from db_config import get_database

    migrate(get_database(), dry_run=args.dry_run)


if __name__ == "__main__":
    main()
