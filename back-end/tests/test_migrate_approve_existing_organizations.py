"""The migration that approves the organizations that exist before the gate (T832, ADR 0052)
approves each live, unapproved organization as ``existing`` with nobody as ``by``, once, with one
history entry each; leaves an approved one and one being deleted alone; says what it would do under
``--dry-run`` by id and never by name, writing nothing; and a second run changes nothing."""
from types import SimpleNamespace

import pytest

import migrate_approve_existing_organizations as Migration
import organization_approval as OrganizationApproval
from conftest import FakeOrganizations, install_organizations
from migrate_approve_existing_organizations import MIGRATION_ID, SCHEMA_COLLECTION, migrate
from test_organization_approval import entries_of, history, organization  # noqa: F401

NAMES = ("Fixture Owners Club", "Fixture Admins Guild", "Fixture Approved Co", "Fixture Going Co")


@pytest.fixture
def organizations(monkeypatch):
    return install_organizations(monkeypatch, FakeOrganizations(
        organization(id="org-1", _id="m-1", name=NAMES[0]),
        organization(id="org-2", _id="m-2", name=NAMES[1]),
        organization(id="org-3", _id="m-3", name=NAMES[2], approval={
            "at": "2026-01-01T00:00:00+00:00", "by": "a@example.com", "via": "site_admin"}),
        organization(id="org-4", _id="m-4", name=NAMES[3],
                     deleting={"at": "t", "by": None, "trail_id": "x"}),
        approved=False))


class FakeSchema:
    """The ``schema_migrations`` collection: markers by ``_id``, written as an upsert."""

    def __init__(self):
        self.markers = {}

    def find_one(self, query, projection=None):
        doc = self.markers.get(query["_id"])
        return dict(doc, _id=query["_id"]) if doc is not None else None

    def update_one(self, query, update, upsert=False):
        assert upsert
        self.markers[query["_id"]] = update["$set"]


class FakeDatabase:
    def __init__(self, organizations):
        self.organizations = organizations
        self.schema = FakeSchema()

    def __getitem__(self, name):
        assert name == SCHEMA_COLLECTION
        return self.schema


@pytest.fixture
def database(organizations):
    return FakeDatabase(organizations)


def test_each_live_unapproved_organization_is_approved_as_existing_by_nobody(
        organizations, history, database):
    counts = migrate(database)

    assert counts["found"] == ["org-1", "org-2"]
    assert counts["approved"] == 2
    by_id = {doc["id"]: doc for doc in organizations.docs}
    for org_id in ("org-1", "org-2"):
        approval = by_id[org_id]["approval"]
        assert (approval["via"], approval["by"]) == ("existing", None)
    assert by_id["org-3"]["approval"]["via"] == "site_admin"
    assert "approval" not in by_id["org-4"]


def test_each_approval_is_one_history_entry_with_no_actor(organizations, history, database):
    migrate(database)

    for org_id in ("org-1", "org-2"):
        entries = entries_of(history, org_id)
        assert [(entry["kind"], entry["detail"]) for entry in entries] == [
            ("approved", {"via": "existing"})]
        assert entries[0].get("actor") is None
    assert entries_of(history, "org-3") == []
    assert entries_of(history, "org-4") == []


def test_a_second_run_changes_nothing(organizations, history, database):
    migrate(database)
    before = [dict(doc) for doc in organizations.docs]

    counts = migrate(database)

    assert counts["found"] == [] and counts["approved"] == 0
    assert organizations.docs == before
    assert len(entries_of(history, "org-1")) == 1


def test_an_organization_approved_between_the_read_and_the_write_is_left_as_it_is(
        organizations, history, database, monkeypatch):
    """Another run, or the site admin, got there first: the conditional write changes nothing."""
    real_find = organizations.find

    def find_then_approve(query, projection=None):
        found = list(real_find(query, projection))
        next(doc for doc in organizations.docs if doc["id"] == "org-1")["approval"] = {
            "at": "2026-01-01T00:00:00+00:00", "by": "a@example.com", "via": "site_admin"}
        return iter(found)

    monkeypatch.setattr(organizations, "find", find_then_approve)

    counts = migrate(database)

    assert (counts["approved"], counts["already_approved"]) == (1, 1)
    assert next(doc for doc in organizations.docs
                if doc["id"] == "org-1")["approval"]["via"] == "site_admin"
    assert entries_of(history, "org-1") == []


def test_a_dry_run_lists_the_count_and_ids_and_writes_nothing(
        organizations, history, database, capsys):
    before = [dict(doc) for doc in organizations.docs]

    counts = migrate(database, dry_run=True)

    out = capsys.readouterr().out
    assert counts["found"] == ["org-1", "org-2"] and counts["approved"] == 0
    assert "2 organization" in out and "org-1" in out and "org-2" in out
    for name in NAMES:
        assert name not in out
    assert organizations.docs == before
    assert organizations.writes == []
    assert entries_of(history, "org-1") == []


def test_main_runs_the_migration_on_the_database(monkeypatch, organizations, history):
    import db_config

    monkeypatch.setattr(db_config, "get_database", lambda: FakeDatabase(organizations))
    monkeypatch.setattr(Migration.sys, "argv", ["migrate", "--dry-run"])

    Migration.main()

    assert organizations.writes == []


def test_a_second_run_after_a_revoke_leaves_the_revoked_organization_unapproved(
        organizations, history, database):
    migrate(database)
    OrganizationApproval.revoke("org-1")

    counts = migrate(database)

    assert counts["found"] == [] and counts["approved"] == 0
    assert "approval" not in next(doc for doc in organizations.docs if doc["id"] == "org-1")
    assert [entry["kind"] for entry in entries_of(history, "org-1")] == ["approved", "revoked"]


def test_a_dry_run_records_no_marker_and_a_real_run_records_it(
        organizations, history, database):
    migrate(database, dry_run=True)
    assert database.schema.markers == {}

    migrate(database)

    assert MIGRATION_ID in database.schema.markers
