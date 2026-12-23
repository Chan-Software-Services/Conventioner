from types import SimpleNamespace

import pytest

from conftest import mongo_matches, mongo_project

import api.markets as MarketsApi
import api.organizations as OrgsApi
import api.permissions as PermissionsApi
import api.users as UsersApi
from datatypes import MarketPhase, MarketRole
from market_documents import market_from_document

USER_ID = "user-1"
USER_EMAIL = "owner@example.com"


def _pre_migration_market(market_id, is_draft):
    return {
        "_id": f"mongo-{market_id}",
        "id": market_id,
        "name": f"Market {market_id}",
        "creationDate": "2026-01-01T00:00:00Z",
        "roles": {USER_ID: MarketRole.OWNER.value},
        "modificationList": [],
        "assignmentObject": {"vendorAssignments": [], "assignmentStatistics": None},
        "isDraft": is_draft,
    }


class FakeMarketsCollection:
    def __init__(self, docs):
        self.docs = docs

    def find_one(self, query, projection=None):
        return next(self.find(query, projection), None)

    def find(self, query, projection=None):
        return iter([mongo_project(dict(doc), projection)
                     for doc in self.docs if mongo_matches(doc, query)])


@pytest.fixture
def collection(monkeypatch):
    docs = [
        _pre_migration_market("draft-market", is_draft=True),
        _pre_migration_market("published-market", is_draft=False),
    ]
    fake = FakeMarketsCollection(docs)
    monkeypatch.setattr(MarketsApi, "markets_collection", fake)
    monkeypatch.setattr(
        UsersApi, "get_user", lambda _email: SimpleNamespace(id=USER_ID, email=USER_EMAIL)
    )
    monkeypatch.setattr(
        UsersApi, "get_user_by_id", lambda _uid: SimpleNamespace(id=USER_ID, email=USER_EMAIL)
    )
    monkeypatch.setattr(OrgsApi, "organization_documents_of", lambda _user_id: [])
    monkeypatch.setattr(OrgsApi, "get_organization", lambda _oid: None)
    monkeypatch.setattr(
        PermissionsApi, "get_user_market_role", lambda *_args, **_kwargs: MarketRole.OWNER
    )
    return fake


@pytest.mark.parametrize(
    "market_id,expected_phase",
    [
        ("draft-market", MarketPhase.DRAFT),
        ("published-market", MarketPhase.ARCHIVED),
    ],
)
def test_list_and_detail_agree_on_derived_phase(collection, market_id, expected_phase):
    listed = {m["id"]: m for m in MarketsApi.get_markets_for_user(USER_EMAIL)}
    detail = MarketsApi.get_market_for_user(USER_EMAIL, market_id)

    assert listed[market_id]["phase"] == expected_phase.value
    assert detail["phase"] == expected_phase.value


def test_stored_phase_wins_over_is_draft(collection):
    collection.docs.append(
        {
            **_pre_migration_market("migrated-market", is_draft=True),
            "phase": MarketPhase.APPLICATIONS.value,
        }
    )

    listed = {m["id"]: m for m in MarketsApi.get_markets_for_user(USER_EMAIL)}

    assert listed["migrated-market"]["phase"] == MarketPhase.APPLICATIONS.value


def test_market_context_derives_phase_for_pre_migration_document(collection):
    context = MarketsApi.load_market_context("published-market")

    assert context.market.phase == MarketPhase.ARCHIVED


def test_unrecognized_stored_phase_degrades_instead_of_breaking_the_list(collection):
    collection.docs.append(
        {
            **_pre_migration_market("future-market", is_draft=False),
            "phase": "phase_from_a_future_build",
        }
    )

    listed = {m["id"]: m for m in MarketsApi.get_markets_for_user(USER_EMAIL)}

    assert listed["future-market"]["phase"] == MarketPhase.ARCHIVED.value
    assert listed["draft-market"]["phase"] == MarketPhase.DRAFT.value


class TestServedIsDraftAgreesWithPhase:
    @pytest.fixture
    def contradictory(self, collection):
        collection.docs.append(
            {
                **_pre_migration_market("contradictory-market", is_draft=False),
                "phase": MarketPhase.DRAFT.value,
            }
        )
        return collection

    def test_list_serves_is_draft_derived_from_phase(self, contradictory):
        listed = {m["id"]: m for m in MarketsApi.get_markets_for_user(USER_EMAIL)}

        served = listed["contradictory-market"]
        assert served["phase"] == MarketPhase.DRAFT.value
        assert served["isDraft"] is True

    def test_detail_serves_is_draft_derived_from_phase(self, contradictory):
        served = MarketsApi.get_market_for_user(USER_EMAIL, "contradictory-market")

        assert served["phase"] == MarketPhase.DRAFT.value
        assert served["isDraft"] is True

    def test_a_published_market_is_served_as_not_draft(self, collection):
        listed = {m["id"]: m for m in MarketsApi.get_markets_for_user(USER_EMAIL)}
        detail = MarketsApi.get_market_for_user(USER_EMAIL, "published-market")

        assert listed["published-market"]["isDraft"] is False
        assert detail["isDraft"] is False


class TestSharedParser:
    def test_phase_is_derived_not_left_at_the_model_default(self):
        market = market_from_document(_pre_migration_market("m-1", is_draft=False))

        assert market.phase == MarketPhase.ARCHIVED

    def test_a_callers_adjusted_snake_copy_still_gets_the_documents_phase(self):
        document = _pre_migration_market("m-2", is_draft=False)
        snake = {
            "id": "m-2",
            "name": "Market m-2",
            "creation_date": "2026-01-01T00:00:00Z",
            "roles": {USER_ID: MarketRole.OWNER.value},
            "modification_list": [],
            "assignment_object": {"vendor_assignments": [], "assignment_date": ""},
            "is_draft": False,
        }

        market = market_from_document(document, snake)

        assert market.phase == MarketPhase.ARCHIVED

    def test_a_stored_phase_is_taken_as_given(self):
        document = {
            **_pre_migration_market("m-3", is_draft=True),
            "phase": MarketPhase.APPLICATIONS.value,
        }

        market = market_from_document(document)

        assert market.phase == MarketPhase.APPLICATIONS


def test_corrupt_market_document_is_logged(collection, caplog):
    collection.docs.append({**_pre_migration_market("corrupt-market", is_draft=True), "name": None})

    with caplog.at_level("WARNING"):
        context = MarketsApi.load_market_context("corrupt-market")

    assert context.market is None
    assert "corrupt-market" in caplog.text


class TestIntakeModeOnAServedDocument:
    def test_a_document_naming_no_intake_mode_is_served_as_csv(self, collection):
        served = MarketsApi.get_market_for_user(USER_EMAIL, "draft-market")
        assert served["intakeMode"] == "csv"

    def test_the_list_serves_the_same_answer_as_the_detail(self, collection):
        listed = {m["id"]: m for m in MarketsApi.get_markets_for_user(USER_EMAIL)}
        assert listed["draft-market"]["intakeMode"] == "csv"

    def test_a_stored_form_market_is_served_as_form(self, collection):
        collection.docs.append(
            {**_pre_migration_market("form-market", is_draft=True), "intakeMode": "form"}
        )
        served = MarketsApi.get_market_for_user(USER_EMAIL, "form-market")
        assert served["intakeMode"] == "form"

    def test_an_unrecognized_stored_value_is_never_handed_back(self, collection):
        collection.docs.append(
            {**_pre_migration_market("odd-market", is_draft=True), "intakeMode": "carrier_pigeon"}
        )
        served = MarketsApi.get_market_for_user(USER_EMAIL, "odd-market")
        assert served["intakeMode"] == "csv"
