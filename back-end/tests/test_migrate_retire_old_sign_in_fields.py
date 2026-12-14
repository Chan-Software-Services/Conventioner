"""The migration that retires the old sign-in fields (T855) names the same seven fields the tests
treat as old, drops only an ascending single-key index on exactly one of the two indexed fields
whatever its name, counts an index another run dropped first as dropped, raises any other failure of
a drop, and in a dry run writes and drops nothing."""
import copy

import pytest
from pymongo.errors import OperationFailure

import db_config
import migrate_retire_old_sign_in_fields as Migration
from migrate_retire_old_sign_in_fields import migrate
from sign_in_secrets import OLD_SIGN_IN_FIELDS

BOOT_INDEXES = {
    "_id_": {"v": 2, "key": [("_id", 1)]},
    "email_1": {"v": 2, "key": [("email", 1)], "unique": True},
    "password_reset_token_1": {"v": 2, "key": [("password_reset_token", 1)]},
    "verification_token_1": {"v": 2, "key": [("verification_token", 1)]},
    "secrets.reset.hash_1": {"v": 2, "key": [("secrets.reset.hash", 1)]},
}
OLD_INDEXES = ["password_reset_token_1", "verification_token_1"]


class FakeUsers:
    """The users collection: its documents, its indexes and the writes made to it."""

    def __init__(self, indexes=None):
        self.indexes = copy.deepcopy(BOOT_INDEXES if indexes is None else indexes)
        self.dropped = []
        self.updates = []
        self.held = 0
        self.total = 3
        self.drop_fails = None

    def count_documents(self, query):
        return self.total if not query else self.held

    def update_many(self, query, update):
        self.updates.append((query, update))
        matched, self.held = self.held, 0
        return type("Result", (), {"matched_count": matched})()

    def index_information(self):
        return copy.deepcopy(self.indexes)

    def drop_index(self, name):
        if self.drop_fails:
            fail, self.drop_fails = self.drop_fails, None
            fail(name)
        if name not in self.indexes:
            raise OperationFailure(f"index not found with name [{name}]", code=27)
        del self.indexes[name]
        self.dropped.append(name)


class FakeDb:
    def __init__(self, users):
        self.users = users


def test_it_names_the_fields_the_tests_treat_as_old():
    assert Migration.OLD_FIELDS == OLD_SIGN_IN_FIELDS


def test_a_run_unsets_every_old_field_and_drops_only_the_two_old_indexes():
    users = FakeUsers()
    users.held = 2

    counts = migrate(FakeDb(users))

    assert counts == {"removed": 2, "already_clear": 1, "indexes": OLD_INDEXES}
    assert users.updates == [(Migration.HOLDS_AN_OLD_FIELD,
                              {"$unset": {field: "" for field in OLD_SIGN_IN_FIELDS}})]
    assert users.dropped == OLD_INDEXES
    assert sorted(users.indexes) == ["_id_", "email_1", "secrets.reset.hash_1"]


def test_a_dry_run_writes_and_drops_nothing(capsys):
    users = FakeUsers()
    users.held = 2

    counts = migrate(FakeDb(users), dry_run=True)

    assert counts == {"removed": 2, "already_clear": 1, "indexes": OLD_INDEXES}
    assert users.updates == [] and users.dropped == [] and users.held == 2
    assert sorted(users.indexes) == sorted(BOOT_INDEXES)
    out = capsys.readouterr().out
    assert "Would unset the old sign-in fields on 2 account(s); 1 held none." in out


def test_an_index_with_another_option_or_key_is_left_alone():
    users = FakeUsers({
        "_id_": {"v": 2, "key": [("_id", 1)]},
        "renamed": {"v": 2, "key": [("verification_token", 1)]},
        "sparse_reset": {"v": 2, "key": [("password_reset_token", 1)], "sparse": True},
        "compound": {"v": 2, "key": [("verification_token", 1), ("email", 1)]},
        "descending": {"v": 2, "key": [("password_reset_token", -1)]},
    })

    counts = migrate(FakeDb(users))

    assert counts["indexes"] == ["renamed"]
    assert sorted(users.indexes) == ["_id_", "compound", "descending", "sparse_reset"]


def test_an_index_another_run_dropped_first_counts_as_dropped():
    users = FakeUsers()

    def another_run_drops_it(name):
        del users.indexes[name]

    users.drop_fails = another_run_drops_it

    assert migrate(FakeDb(users))["indexes"] == OLD_INDEXES
    assert sorted(users.indexes) == ["_id_", "email_1", "secrets.reset.hash_1"]


def test_any_other_failure_of_a_drop_is_raised():
    users = FakeUsers()

    def not_allowed(_name):
        raise OperationFailure("not authorized", code=13)

    users.drop_fails = not_allowed

    with pytest.raises(OperationFailure):
        migrate(FakeDb(users))


def test_a_second_run_says_it_has_already_run(capsys):
    users = FakeUsers()
    migrate(FakeDb(users))
    capsys.readouterr()

    again = migrate(FakeDb(users))

    assert again == {"removed": 0, "already_clear": 3, "indexes": []}
    assert capsys.readouterr().out.splitlines() == [
        "Unset the old sign-in fields on 0 account(s); 3 held none.",
        "No old index left to drop.",
        "Nothing to remove: the migration has already run.",
    ]


def test_main_passes_dry_run_through(monkeypatch):
    users = FakeUsers()
    users.held = 1
    monkeypatch.setattr(db_config, "get_database", lambda: FakeDb(users))
    monkeypatch.setattr("sys.argv", ["migrate_retire_old_sign_in_fields.py", "--dry-run"])

    Migration.main()

    assert users.updates == [] and users.dropped == []
