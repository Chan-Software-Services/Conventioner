from pathlib import Path
from types import SimpleNamespace

import pytest

from conftest import FakeOrganizations, mongo_matches

import api.markets as MarketsApi
import api.organizations as OrgsApi
import api.permissions as PermissionsApi
import api.users as UsersApi
from datatypes import MarketRole
from market_documents import (
    MARKETS_COLLECTION,
    MARKET_KEY_MIGRATION_ID,
    MARKET_MIGRATION_IDS,
    MARKET_SLUG_INDEX,
    MONGO_ID_KEY,
    SCHEMA_COLLECTION,
    MarketKeyMigrationMissingError,
    MarketKeyMigrationUnverifiableError,
    assert_market_key_migration_recorded,
    market_doc_field,
    market_doc_filter,
)
from migrate_market_keys import migrate

USER_ID = "user-1"
MARKET_OWNER_ID = "market-owner"
USER_EMAIL = "member@example.com"
ORG_ID = "org-1"
OTHER_ORG_ID = "org-2"


def _market(market_id, org_key="organizationId", org_id=ORG_ID, roles=None):
    return {
        "_id": f"mongo-{market_id}",
        "id": market_id,
        "name": f"Market {market_id}",
        "creationDate": "2026-01-01T00:00:00Z",
        "roles": roles if roles is not None else {MARKET_OWNER_ID: MarketRole.OWNER.value},
        "modificationList": [],
        "assignmentObject": {"vendorAssignments": [], "assignmentStatistics": None},
        "isDraft": True,
        org_key: org_id,
    }


def _organization(org_id):
    return {
        "id": org_id, "_id": f"mongo-{org_id}", "name": "Test Org",
        "people": {"org-owner": "owner", USER_ID: "member"}, "markets": [],
    }


class FakeMarketsCollection:
    def __init__(self, docs):
        self.docs = docs
        self.indexes = []

    def create_index(self, keys, name=None, **_kwargs):
        self.indexes.append((keys, name))

    def index_information(self):
        return {}

    def _matches(self, doc, query):
        return mongo_matches(doc, query)

    def find(self, query, _projection=None):
        return iter([dict(doc) for doc in self.docs if self._matches(doc, query)])

    def find_one(self, query, _projection=None):
        return next(self.find(query), None)

    def replace_one(self, query, replacement):
        for index, doc in enumerate(self.docs):
            if self._matches(doc, query):
                self.docs[index] = replacement
                return SimpleNamespace(modified_count=1)
        return SimpleNamespace(modified_count=0)

    def update_one(self, query, update):
        for index, doc in enumerate(self.docs):
            if self._matches(doc, query):
                if "$set" in update:
                    doc.update(update["$set"])
                else:
                    doc.update(update)
                return SimpleNamespace(matched_count=1, modified_count=1, upserted_id=None)
        return SimpleNamespace(matched_count=0, modified_count=0, upserted_id=None)

    def update_many(self, query, update):
        matched = [doc for doc in self.docs if self._matches(doc, query)]
        for doc in matched:
            doc.update(update.get("$set", {}))
            for key in update.get("$unset", {}):
                doc.pop(key, None)
        return SimpleNamespace(matched_count=len(matched))

    def delete_one(self, query):
        for index, doc in enumerate(self.docs):
            if self._matches(doc, query):
                self.docs.pop(index)
                return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)


class FakeSchemaCollection:
    def __init__(self):
        self.docs = {}

    def find_one(self, query):
        return self.docs.get(query[MONGO_ID_KEY])

    def update_one(self, query, update, upsert=False):
        doc = self.docs.get(query[MONGO_ID_KEY])
        if doc is None:
            if not upsert:
                return SimpleNamespace(matched_count=0)
            doc = dict(query)
            self.docs[query[MONGO_ID_KEY]] = doc
        doc.update(update.get("$set", {}))
        return SimpleNamespace(matched_count=1)


class FakeDatabase:
    def __init__(self, markets):
        self.collections = {
            MARKETS_COLLECTION: markets,
            SCHEMA_COLLECTION: FakeSchemaCollection(),
        }

    def __getitem__(self, name):
        return self.collections[name]


@pytest.fixture
def collection(monkeypatch):
    fake = FakeMarketsCollection([_market("camel-market")])
    monkeypatch.setattr(MarketsApi, "markets_collection", fake)
    monkeypatch.setattr(
        UsersApi, "get_user", lambda _email: SimpleNamespace(id=USER_ID, email=USER_EMAIL)
    )
    monkeypatch.setattr(
        UsersApi, "get_user_by_id", lambda _uid: SimpleNamespace(id=USER_ID, email=USER_EMAIL)
    )
    monkeypatch.setattr(
        OrgsApi, "organization_documents_of", lambda _user_id: [_organization(ORG_ID)]
    )
    monkeypatch.setattr(
        OrgsApi, "get_organization", lambda oid: _organization(oid) if oid == ORG_ID else None
    )
    monkeypatch.setattr(
        PermissionsApi, "get_user_market_role", lambda *_args, **_kwargs: MarketRole.VIEWER
    )
    return fake


def test_org_membership_alone_lists_the_org_markets(collection):
    listed = {m["id"]: m for m in MarketsApi.get_markets_for_user(USER_EMAIL)}

    assert listed["camel-market"]["actionRefusals"] == MarketsApi.role_action_refusals(
        MarketRole.VIEWER, MarketsApi.phase_from_market_document(listed["camel-market"]), {})


def test_org_name_attaches_to_the_list_entry(collection):
    listed = {m["id"]: m for m in MarketsApi.get_markets_for_user(USER_EMAIL)}

    assert listed["camel-market"]["organization_name"] == "Test Org"


def test_migrated_legacy_market_is_listed_by_its_org(collection):
    legacy = _market("legacy-market", org_key="organization_id")
    collection.docs.append(legacy)

    migrate(FakeDatabase(collection))
    listed = {m["id"]: m for m in MarketsApi.get_markets_for_user(USER_EMAIL)}

    assert listed["legacy-market"]["organization_name"] == "Test Org"


def test_market_moved_between_orgs_stops_being_listed_by_the_old_one(collection):
    moved = _market("moved-market", org_key="organization_id")
    moved["organizationId"] = OTHER_ORG_ID
    collection.docs.append(moved)

    migrate(FakeDatabase(collection))
    listed = {m["id"] for m in MarketsApi.get_markets_for_user(USER_EMAIL)}

    assert "moved-market" not in listed


@pytest.fixture
def org_delete(monkeypatch):
    fake = FakeMarketsCollection([_market("camel-market")])
    monkeypatch.setattr(OrgsApi, "markets_collection", fake)
    monkeypatch.setattr(
        OrgsApi, "organizations_collection", FakeOrganizations({"id": ORG_ID, "people": {USER_ID: "owner"}}))
    monkeypatch.setattr(
        OrgsApi.UsersApi, "get_user", lambda _email: SimpleNamespace(id=USER_ID, email=USER_EMAIL)
    )
    monkeypatch.setattr(
        OrgsApi.DeletionTrail, "record_organization_deletion", lambda *_a, **_k: "trail-1"
    )
    monkeypatch.setattr(OrgsApi.DeletionTrail, "is_recorded", lambda _trail_id: False)
    return fake


def test_deleting_an_org_deletes_the_markets_it_holds(org_delete):
    OrgsApi.delete_organization(ORG_ID, USER_EMAIL)

    assert [doc["id"] for doc in org_delete.docs] == []


def test_market_list_reads_each_org_once_and_no_member(collection, monkeypatch):
    org_reads, user_reads = [], []
    monkeypatch.setattr(
        OrgsApi, "get_organization",
        lambda oid: org_reads.append(oid) or _organization(oid),
    )
    monkeypatch.setattr(
        UsersApi, "get_user_by_id",
        lambda uid: user_reads.append(uid) or SimpleNamespace(id=uid, email=USER_EMAIL),
    )
    collection.docs = [
        _market(f"market-{i}", roles={USER_ID: MarketRole.OWNER.value}) for i in range(5)
    ]

    listed = MarketsApi.get_markets_for_user(USER_EMAIL)

    assert len(listed) == 5
    assert all(m["organization_name"] == "Test Org" for m in listed)
    assert all("role_emails" not in m for m in listed)
    assert org_reads == [], "the org was already fetched to resolve the user's memberships"
    assert user_reads == []


class TestStartupCheck:
    def test_unmigrated_database_refuses_to_serve(self, collection):
        with pytest.raises(MarketKeyMigrationMissingError) as excinfo:
            assert_market_key_migration_recorded(FakeDatabase(collection))

        assert "migrations/migrate_market_keys.py" in str(excinfo.value)

    def test_migration_clears_the_refusal(self, collection):
        collection.docs.append(_market("legacy-market", org_key="organization_id"))
        db = FakeDatabase(collection)

        migrate(db)

        assert_market_key_migration_recorded(db)

    def test_marker_is_read_by_id_alone(self, collection):
        db = FakeDatabase(collection)
        migrate(db)

        marker = db[SCHEMA_COLLECTION].find_one({MONGO_ID_KEY: MARKET_KEY_MIGRATION_ID})

        assert marker is not None

    def test_unreadable_marker_refuses_to_serve(self):
        class UnreachableDatabase:
            def __getitem__(self, _name):
                return SimpleNamespace(
                    find_one=lambda _query: (_ for _ in ()).throw(
                        ConnectionError("no reachable servers")
                    )
                )

        with pytest.raises(MarketKeyMigrationUnverifiableError) as excinfo:
            assert_market_key_migration_recorded(UnreachableDatabase())

        assert "migrations/migrate_market_keys.py" in str(excinfo.value)
        assert isinstance(excinfo.value.cause, ConnectionError)
        assert "(ConnectionError, code None)" in str(excinfo.value)
        assert "no reachable servers" not in str(excinfo.value)

    def test_a_query_failure_is_not_reported_as_unreachable_and_ignored(self):
        class DeniedDatabase:
            def __getitem__(self, _name):
                return SimpleNamespace(
                    find_one=lambda _query: (_ for _ in ()).throw(
                        RuntimeError("not authorized to query schema_migrations")
                    )
                )

        with pytest.raises(MarketKeyMigrationUnverifiableError):
            assert_market_key_migration_recorded(DeniedDatabase())

    def test_the_refusal_names_the_command_that_clears_it(self, collection):
        with pytest.raises(MarketKeyMigrationMissingError) as excinfo:
            assert_market_key_migration_recorded(FakeDatabase(collection))

        assert (
            "docker compose run --rm backend python migrations/migrate_market_keys.py"
            in str(excinfo.value)
        )

    def test_a_fresh_docker_volume_seeds_every_marker_the_check_reads(self):
        source = (Path(__file__).resolve().parent.parent / "mongo-init.js").read_text()

        assert f"db.createCollection('{SCHEMA_COLLECTION}')" in source
        assert f"db.{SCHEMA_COLLECTION}.updateOne(" in source
        for marker in MARKET_MIGRATION_IDS:
            assert f"'{marker}'" in source

    def test_a_fresh_docker_volume_indexes_the_slug_the_public_lookup_queries(self):
        source = (Path(__file__).resolve().parent.parent / "mongo-init.js").read_text()

        assert f"db.{MARKETS_COLLECTION}.createIndex(" in source
        assert f"name: '{MARKET_SLUG_INDEX}'" in source
        assert "unique: true" in source
        assert "partialFilterExpression: { slug: { $gt: '' } }" in source


def test_deleting_an_org_deletes_a_migrated_legacy_market_too(org_delete):
    org_delete.docs.append(_market("legacy-market", org_key="organization_id"))
    migrate(FakeDatabase(org_delete))

    OrgsApi.delete_organization(ORG_ID, USER_EMAIL)

    assert "legacy-market" not in [doc["id"] for doc in org_delete.docs]


def test_market_doc_field_reads_the_persisted_key():
    assert market_doc_field({"organizationId": ORG_ID}, "organization_id") == ORG_ID


def test_market_doc_field_default_when_absent():
    assert market_doc_field({}, "organization_id", "fallback") == "fallback"


def test_market_doc_filter_names_the_persisted_key():
    assert market_doc_filter("organization_id", {"$in": [ORG_ID]}) == {
        "organizationId": {"$in": [ORG_ID]}
    }


def test_market_doc_filter_leaves_single_word_fields_alone():
    assert market_doc_filter("id", "m-1") == {"id": "m-1"}
