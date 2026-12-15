"""``migrations/migrate_retire_old_sign_in_fields.py`` on the server, run as an operator runs it: on
a database holding every index the boot builds and the two lookup indexes the release before built
on the old token fields, whose ``$unset`` over a document that holds some of the fields and whose
index listing and drops the hermetic fake only models.
"""
import pytest

from migrate_retire_old_sign_in_fields import OLD_FIELDS, migrate

OLD_INDEXES = ["password_reset_token_1", "verification_token_1"]


@pytest.fixture
def users(boot_indexes):
    """The users collection with the boot's indexes and the two old token indexes, built by hand
    as the release before built them, so this holds whether or not the boot still builds them;
    and three accounts: one holding every old field beside its records, one holding two of them
    and one holding none."""
    collection = boot_indexes["users"]
    for field in ("password_reset_token", "verification_token"):
        collection.create_index([(field, 1)])
    collection.insert_many([
        {"id": "u-1", "email": "one@example.com", "password": "fixture-hash",
         "email_verified": True, "login_id": "fixture-login-1",
         "secrets": {"code": {"hash": "fixture-code-hash", "state": "live"}},
         "otp": "fixture-code", "otp_expires": "2026-11-20T00:00:00+00:00", "otp_attempts": 2,
         "password_reset_token": "fixture-reset",
         "password_reset_token_expires": "2026-11-20T00:00:00+00:00",
         "verification_token": "fixture-verify",
         "verification_token_expires": "2026-11-20T00:00:00+00:00"},
        {"id": "u-2", "email": "two@example.com", "password": "fixture-hash",
         "email_verified": False, "login_id": "fixture-login-2", "secrets": {},
         "verification_token": None, "password_reset_token": None},
        {"id": "u-3", "email": "three@example.com", "password": "fixture-hash",
         "email_verified": True, "login_id": "fixture-login-3",
         "secrets": {"reset": {"hash": "fixture-reset-hash", "state": "live"}}},
    ])
    return collection


def _stored(collection):
    return {doc["id"]: doc for doc in collection.find({}, {"_id": 0})}


def _without_old_fields(doc):
    return {key: value for key, value in doc.items() if key not in OLD_FIELDS}


def test_a_dry_run_changes_neither_the_documents_nor_the_indexes(users):
    before = _stored(users)
    indexes = users.index_information()

    counts = migrate(users.database, dry_run=True)

    assert _stored(users) == before
    assert users.index_information() == indexes
    assert sorted(counts.pop("indexes")) == sorted(OLD_INDEXES)
    assert counts == {"removed": 2, "already_clear": 1}


def test_a_run_unsets_every_old_field_and_drops_exactly_the_two_old_indexes(users):
    before = _stored(users)
    indexes = set(users.index_information())
    assert {"id_1", "login_id_1", *OLD_INDEXES} <= indexes

    counts = migrate(users.database)

    assert _stored(users) == {key: _without_old_fields(doc) for key, doc in before.items()}
    assert set(users.index_information()) == indexes - set(OLD_INDEXES)
    assert sorted(counts.pop("indexes")) == sorted(OLD_INDEXES)
    assert counts == {"removed": 2, "already_clear": 1}


def test_a_second_run_is_a_no_op(users):
    migrate(users.database)
    settled = _stored(users)
    indexes = users.index_information()

    again = migrate(users.database)

    assert _stored(users) == settled
    assert users.index_information() == indexes
    assert again == {"removed": 0, "already_clear": 3, "indexes": []}


def test_what_the_release_before_puts_back_is_cleared_by_a_second_run(users):
    # Rolled back to the release before after a run, its boot builds an old index again and its
    # writes put an old field back on an account; after the roll forward, a second run clears both.
    migrate(users.database)
    users.create_index([("verification_token", 1)])
    users.update_one({"id": "u-3"}, {"$set": {"verification_token": "fixture-verify",
                                              "otp_attempts": 1}})

    counts = migrate(users.database)

    assert counts == {"removed": 1, "already_clear": 2, "indexes": ["verification_token_1"]}
    assert not [doc for doc in _stored(users).values() if set(OLD_FIELDS) & set(doc)]
    assert not set(OLD_INDEXES) & set(users.index_information())
