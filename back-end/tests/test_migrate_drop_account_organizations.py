"""The migration that removes an account's ``organizations`` list removes it from every account
holding it, whatever it holds; a dry run counts and writes nothing; and a second run changes
nothing."""
import copy

import pytest

import db_config
import migrate_drop_account_organizations as Migration
from conftest import FakeOrganizations
from migrate_drop_account_organizations import migrate


class FakeDb:
    def __init__(self, users):
        self.users = users


def _users():
    """Three accounts holding the field (an empty list, ids and a stale null), and one made after
    Register stopped writing it."""
    return FakeOrganizations(
        {"id": "u-1", "email": "one@example.com", "organizations": []},
        {"id": "u-2", "email": "two@example.com", "organizations": ["org-1", "org-2"]},
        {"id": "u-3", "email": "three@example.com", "organizations": None},
        {"id": "u-4", "email": "four@example.com"},
    )


def _without_the_field(doc):
    return {key: value for key, value in doc.items() if key != "organizations"}


def test_a_run_removes_the_field_from_every_account_and_changes_nothing_else(capsys):
    users = _users()
    before = copy.deepcopy(users.docs)

    counts = migrate(FakeDb(users))

    assert users.docs == [_without_the_field(doc) for doc in before]
    assert counts == {"removed": 3, "already_clear": 1}
    assert "Removed organizations from 3 account(s); 1 already held none." in capsys.readouterr().out


def test_a_dry_run_writes_nothing_and_says_what_a_run_would_do(capsys):
    users = _users()
    before = copy.deepcopy(users.docs)

    counts = migrate(FakeDb(users), dry_run=True)

    assert users.docs == before
    assert users.writes == []
    assert counts == {"removed": 3, "already_clear": 1}
    assert "Would remove organizations from 3 account(s); 1 already held none." in (
        capsys.readouterr().out)


def test_a_second_run_changes_nothing_and_says_it_has_run(capsys):
    users = _users()
    migrate(FakeDb(users))
    after_the_first = copy.deepcopy(users.docs)
    capsys.readouterr()

    counts = migrate(FakeDb(users))

    assert users.docs == after_the_first
    assert counts == {"removed": 0, "already_clear": 4}
    assert "Nothing to remove: the migration has already run." in capsys.readouterr().out


def test_an_empty_database_has_nothing_to_remove():
    assert migrate(FakeDb(FakeOrganizations())) == {"removed": 0, "already_clear": 0}


@pytest.mark.parametrize(("argv", "expected"), [
    ([], {"removed": 3, "already_clear": 1}),
    (["--dry-run"], {"removed": 3, "already_clear": 1}),
], ids=["a run", "a dry run"])
def test_main_reads_the_dry_run_flag(argv, expected, monkeypatch):
    users = _users()
    before = copy.deepcopy(users.docs)
    monkeypatch.setattr(db_config, "get_database", lambda: FakeDb(users))
    monkeypatch.setattr("sys.argv", ["migrate_drop_account_organizations.py", *argv])

    Migration.main()

    assert (users.docs == before) is bool(argv)
