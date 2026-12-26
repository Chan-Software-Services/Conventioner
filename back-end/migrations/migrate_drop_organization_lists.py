#!/usr/bin/env python3
import argparse
import os
import sys
from typing import Any, Dict, List

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from pymongo.errors import OperationFailure  # noqa: E402

DESCRIPTION = (
    "Remove every stored organization's three lists of people, and their indexes (T583, ADR "
    "0025)."
)
LISTS = ("owner", "admins", "members")
_NOT_OPTIONS = frozenset({"v", "key", "ns"})
INDEX_NOT_FOUND = 27
HOLDS_A_MAP_AND_A_LIST = {
    "people": {"$type": "object"},
    "$or": [{field: {"$exists": True}} for field in LISTS],
}


def list_indexes(organizations) -> List[str]:
    return [name for name, info in organizations.index_information().items()
            if [tuple(part) for part in info["key"]] in ([(field, 1)] for field in LISTS)
            and set(info) <= _NOT_OPTIONS]


def _drop(organizations, name: str) -> None:
    try:
        organizations.drop_index(name)
    except OperationFailure as error:
        if error.code != INDEX_NOT_FOUND:
            raise


def migrate(db, dry_run: bool = False) -> Dict[str, Any]:
    organizations = db.organizations
    counts: Dict[str, Any] = {"no_map": 0, "removed": 0, "already_clear": 0, "indexes": [],
                              "refused": False}

    stored = list(organizations.find({}, {"id": 1, "people": 1}))
    no_map = [doc for doc in stored if not isinstance(doc.get("people"), dict)]
    if no_map:
        counts.update(no_map=len(no_map), refused=True)
        print(f"Refused: {len(no_map)} organization(s) hold no people map, so their lists are the "
              "only record of their people. Nothing was changed.")
        for doc in no_map:
            print(f"  ! {doc.get('id')}: no people map")
        unfolded = [doc for doc in no_map if "people" not in doc]
        if unfolded:
            print("Fold the ones with no people field first with migrate_organization_people.py "
                  "from the last commit that holds it, then run this again:")
            print('  cd "$(git rev-parse --show-toplevel)"')
            print('  git worktree add ../fold "$(git rev-list -n 1 HEAD -- '
                  'back-end/migrations/migrate_organization_people.py)^"')
        if len(unfolded) < len(no_map):
            print("Repair the ones whose people field is not a map by hand, then run this again.")
        return counts

    if dry_run:
        counts["removed"] = len(list(organizations.find(HOLDS_A_MAP_AND_A_LIST, {"id": 1})))
    else:
        result = organizations.update_many(HOLDS_A_MAP_AND_A_LIST,
                                           {"$unset": {field: "" for field in LISTS}})
        counts["removed"] = result.matched_count
    counts["already_clear"] = max(len(stored) - counts["removed"], 0)

    counts["indexes"] = list_indexes(organizations)
    if not dry_run:
        for name in counts["indexes"]:
            _drop(organizations, name)

    print(f"{'Would remove' if dry_run else 'Removed'} owner, admins and members from "
          f"{counts['removed']} organization(s); {counts['already_clear']} already held only "
          "their people map.")
    if counts["indexes"]:
        print(f"{'Would drop' if dry_run else 'Dropped'} the index(es): "
              f"{', '.join(counts['indexes'])}.")
    else:
        print("No list index left to drop.")
    if not counts["removed"] and not counts["indexes"]:
        print("Nothing to remove: the migration has already run.")
    return counts


def main() -> None:
    parser = argparse.ArgumentParser(description=DESCRIPTION)
    parser.add_argument("--dry-run", action="store_true",
                        help="Say what would be removed and dropped; write nothing")
    args = parser.parse_args()

    from db_config import get_database

    counts = migrate(get_database(), dry_run=args.dry_run)
    sys.exit(1 if counts["refused"] else 0)


if __name__ == "__main__":
    main()
