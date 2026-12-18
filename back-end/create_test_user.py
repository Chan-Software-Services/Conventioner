#!/usr/bin/env python3
import os
import sys
from datetime import datetime, timezone
from flask_bcrypt import Bcrypt
from db_config import get_database, require_named_database
from utils.email_address import normalized_email

HOSTED_REFUSAL = (
    "Refusing to make a fixture account: MONGODB_URI is set, so this would write to a hosted "
    "database (production is reached that way). A fixture account's password is hashed at "
    "bcrypt's lowest cost, and every stack names its database by MONGODB_HOST. An operator makes "
    "a real account with create_account.py."
)


def _users():
    if os.getenv("MONGODB_URI"):
        raise SystemExit(HOSTED_REFUSAL)
    require_named_database()
    return get_database()["users"]


FIXTURE_BCRYPT_ROUNDS = 4


def _hashed(password: str) -> str:
    return Bcrypt().generate_password_hash(password, rounds=FIXTURE_BCRYPT_ROUNDS).decode('utf-8')


def _insert_verified(users_collection, email: str, hashed_password: str, markets=None):
    user_doc = {
        "email": email,
        "password": hashed_password,
        "markets": markets or [],
        "email_verified": True,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    result = users_collection.insert_one(user_doc)
    if not result.inserted_id:
        return None
    user_id = str(result.inserted_id)
    users_collection.update_one({"_id": result.inserted_id}, {"$set": {"id": user_id}})
    return user_id


def create_test_user(email: str, password: str, markets=None):
    users_collection = _users()
    email = normalized_email(email)

    existing_user = users_collection.find_one({"email": email})
    if existing_user:
        print(f"❌ User with email '{email}' already exists!")
        return False

    user_id = _insert_verified(
        users_collection, email, _hashed(password), markets)
    if user_id:
        print(f"✅ Successfully created test user:")
        print(f"   Email: {email}")
        print(f"   Password: {password}")
        print(f"   User ID: {user_id}")
        return True
    else:
        print("❌ Failed to create user")
        return False


def create_test_users(emails, password: str) -> dict:
    users_collection = _users()
    hashed_password = None
    ids = {}
    for email in dict.fromkeys(normalized_email(email) for email in emails):
        existing_user = users_collection.find_one({"email": email})
        if existing_user:
            ids[email] = existing_user["id"]
            print(f"exists {email} {ids[email]}")
            continue
        if hashed_password is None:
            hashed_password = _hashed(password)
        user_id = _insert_verified(users_collection, email, hashed_password)
        if not user_id:
            sys.exit(f"Failed to create {email}")
        ids[email] = user_id
        print(f"created {email} {user_id}")
    return ids


USAGE = """Usage: python create_test_user.py <email> <password>
       python create_test_user.py --bulk <password> <email>...
Example: python create_test_user.py test@example.com testpassword"""


def main(argv):
    if argv[:1] == ["--bulk"] and len(argv) >= 3:
        create_test_users(argv[2:], argv[1])
    elif argv[:1] != ["--bulk"] and len(argv) >= 2:
        create_test_user(argv[0], argv[1])
    else:
        print(USAGE)
        sys.exit(1)


if __name__ == "__main__":
    main(sys.argv[1:])
