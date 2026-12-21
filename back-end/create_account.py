#!/usr/bin/env python3
import argparse
import getpass
import sys
import uuid
from typing import Any

from flask_bcrypt import Bcrypt

import account_secrets
from utils.email_address import normalized_email

bcrypt = Bcrypt()

MIN_PASSWORD_LENGTH = 8
DESCRIPTION = "Create an organizer account by hand, or verify one stuck unverified. For operators."


class AccountError(Exception):
    pass


def _address(email: str) -> str:
    address = normalized_email(email)
    if "@" not in address or "." not in address.split("@")[-1]:
        raise AccountError(f"{email!r} is not an email address.")
    return address


def create_account(users: Any, email: str, password: str) -> str:
    address = _address(email)
    if len(password) < MIN_PASSWORD_LENGTH:
        raise AccountError(f"The password must be at least {MIN_PASSWORD_LENGTH} characters.")
    if users.find_one({"email": address}):
        raise AccountError(
            f"{address} already has an account. If it is unverified, run `verify` instead."
        )
    account_id = str(uuid.uuid4())
    users.insert_one({
        "id": account_id,
        "email": address,
        "password": bcrypt.generate_password_hash(password).decode("utf-8"),
        "email_verified": True,
    })
    return account_id


def verify_account(users: Any, email: str) -> None:
    address = _address(email)
    if not account_secrets.verify_by_hand(users, address):
        raise AccountError(f"No account for {address}.")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=DESCRIPTION)
    parser.add_argument("action", choices=["create", "verify"])
    parser.add_argument("email")
    args = parser.parse_args(argv)

    from db_config import get_database
    users = get_database()["users"]
    try:
        if args.action == "create":
            password = getpass.getpass("Password (8+ characters): ")
            if getpass.getpass("Again: ") != password:
                raise AccountError("The two passwords differ.")
            account_id = create_account(users, args.email, password)
            print(f"Created a verified account for {_address(args.email)} (id {account_id}).")
        else:
            verify_account(users, args.email)
            print(f"{_address(args.email)} is verified.")
    except AccountError as e:
        print(f"Not done: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
