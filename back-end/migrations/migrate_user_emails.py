#!/usr/bin/env python3
import os
import sys
from typing import Any, Dict, List

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from utils.email_address import normalized_email  # noqa: E402


class UserEmailCollisionError(RuntimeError):
    def __init__(self, clashes: List[List[str]]) -> None:
        groups = "; ".join(", ".join(ids) for ids in clashes)
        super().__init__(
            f"{len(clashes)} address(es) belong to more than one account (account ids: {groups}). "
            "Nothing was written. Keep one account per address, then run this again."
        )
        self.clashes = clashes


def lowercase_user_emails(users: Any, dry_run: bool = False) -> int:
    accounts = list(users.find({}, {"id": 1, "email": 1}))
    by_address: Dict[str, List[str]] = {}
    for account in accounts:
        by_address.setdefault(normalized_email(account.get("email")), []).append(
            str(account.get("id"))
        )
    clashes = [ids for ids in by_address.values() if len(ids) > 1]
    if clashes:
        raise UserEmailCollisionError(clashes)

    changed = 0
    for account in accounts:
        email = account.get("email") or ""
        if email == normalized_email(email):
            continue
        changed += 1
        print(f"  - account {account.get('id')}: address lowercased")
        if not dry_run:
            users.update_one({"id": account.get("id")}, {"$set": {"email": normalized_email(email)}})
    return changed


def main() -> int:
    from db_config import get_database

    dry_run = "--dry-run" in sys.argv[1:]
    try:
        changed = lowercase_user_emails(get_database()["users"], dry_run=dry_run)
    except UserEmailCollisionError as clash:
        print(f"❌ {clash}")
        return 1
    verb = "would be" if dry_run else "were"
    print(f"✅ {changed} account address(es) {verb} lowercased.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
