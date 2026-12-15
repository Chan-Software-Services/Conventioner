"""``migrations/migrate_drop_account_organizations.py`` on the server, run as an operator runs it:
its ``$exists`` filter and ``$unset``, which the hermetic fake only models, on accounts holding the
field as a list, empty or full, as a null, and not at all."""
from migrate_drop_account_organizations import migrate


def _stored(users):
    return {doc["id"]: doc for doc in users.find({}, {"_id": 0})}


def _users(real_db):
    users = real_db["users"]
    users.insert_many([
        {"id": "u-1", "email": "one@example.com", "organizations": [], "email_verified": True},
        {"id": "u-2", "email": "two@example.com", "organizations": ["org-1"], "markets": ["m-1"]},
        {"id": "u-3", "email": "three@example.com", "organizations": None},
        {"id": "u-4", "email": "four@example.com", "email_verified": True},
    ])
    return users


def test_a_dry_run_changes_nothing_and_a_run_removes_the_field_from_every_account_once(real_db):
    users = _users(real_db)
    before = _stored(users)

    assert migrate(real_db, dry_run=True) == {"removed": 3, "already_clear": 1}
    assert _stored(users) == before

    assert migrate(real_db) == {"removed": 3, "already_clear": 1}
    assert _stored(users) == {key: {k: v for k, v in doc.items() if k != "organizations"}
                              for key, doc in before.items()}

    after = _stored(users)
    assert migrate(real_db) == {"removed": 0, "already_clear": 4}
    assert _stored(users) == after
