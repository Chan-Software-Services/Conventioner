#!/usr/bin/env python3
import os
import sys
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from unique_indexes import (  # noqa: E402
    VENDOR_DAY_FIELDS,
    VENDOR_DAY_INDEXES,
    VENDOR_DAY_SHOWN,
    describe_groups,
    duplicate_groups,
)

CHECKED = tuple(VENDOR_DAY_INDEXES)


def check(database: Any) -> int:
    found = 0
    for name in CHECKED:
        groups = duplicate_groups(database[name], VENDOR_DAY_FIELDS, VENDOR_DAY_SHOWN)
        if not groups:
            print(f"{name}: no vendor's day has more than one record.")
            continue
        found += len(groups)
        days = "vendor's day has" if len(groups) == 1 else "vendor's days have"
        print(f"{name}: {len(groups)} {days} more than one record, by "
              f"{', '.join(VENDOR_DAY_SHOWN)} and record id:")
        for group in groups:
            print(f"  - {describe_groups([group], VENDOR_DAY_SHOWN)}")
    return 1 if found else 0


def main() -> int:
    from db_config import get_database

    return check(get_database())


if __name__ == "__main__":
    sys.exit(main())
