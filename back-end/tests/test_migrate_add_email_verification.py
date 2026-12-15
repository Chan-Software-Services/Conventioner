"""The old email-verification migration repairs only `email_verified`: run after the retirement of
the old sign-in fields, it leaves an account without them as it found it."""
import add_email_verification as Migration
from sign_in_secrets import OLD_SIGN_IN_FIELDS


class FakeUsers:
    def __init__(self, users):
        self.users = users
        self.updates = []

    def find(self, query):
        return [dict(user) for user in self.users]

    def update_one(self, query, update):
        self.updates.append((query, update))


class FakeDb:
    def __init__(self, users):
        self.users = users

    def __getitem__(self, name):
        assert name == "users"
        return self.users


def run(monkeypatch, documents):
    users = FakeUsers(documents)
    monkeypatch.setattr(Migration, "get_database", lambda: FakeDb(users))
    return Migration.migrate_user_fields(), users


def test_an_account_without_the_old_fields_is_left_without_them(monkeypatch):
    migrated, users = run(monkeypatch, [{"_id": 1, "email": "a@example.com", "email_verified": True}])

    assert migrated == 0
    assert users.updates == []


def test_it_writes_email_verified_and_none_of_the_old_fields(monkeypatch):
    migrated, users = run(monkeypatch, [{"_id": 1, "email": "a@example.com"}])

    assert migrated == 1
    assert users.updates == [({"_id": 1}, {"$set": {"email_verified": False}})]
    assert not set(users.updates[0][1]["$set"]) & set(OLD_SIGN_IN_FIELDS)


def test_an_account_that_still_holds_old_fields_keeps_them(monkeypatch):
    migrated, users = run(
        monkeypatch, [{"_id": 1, "email": "a@example.com", "email_verified": True, "otp": "x"}]
    )

    assert migrated == 0
    assert users.updates == []
