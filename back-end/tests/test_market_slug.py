import pytest

from conftest import FakeMarketsCollection, stored_market

import api.markets as MarketsApi
import market_write as MarketWrite
import api.permissions as PermissionsApi
from datatypes import Market, MarketPhase, market_name_slug
from market_documents import market_by_slug, market_from_document


@pytest.fixture
def collection(monkeypatch):
    fake = FakeMarketsCollection(stored_market(phase=MarketPhase.MARKET_DAYS))
    monkeypatch.setattr(MarketsApi, "markets_collection", fake)
    monkeypatch.setattr(MarketWrite, "markets_collection", MarketsApi.markets_collection)
    monkeypatch.setattr(PermissionsApi, "user_has_permission", lambda *_args, **_kwargs: True)
    return fake


def _market(**overrides) -> Market:
    kwargs = {
        "name": "Spring Market",
        "creation_date": "2026-01-01T00:00:00Z",
        "roles": {"user-1": "owner"},
        "modification_list": [],
        "assignment_object": {"vendorAssignments": [], "assignmentStatistics": None},
    }
    kwargs.update(overrides)
    return Market(**kwargs)


class TestTheSlugIsDerivedFromTheName:
    def test_it_is_the_fold_the_front_end_links_with(self):
        assert _market(name="Café Market").slug == "cafe-market"

    def test_a_market_with_no_usable_name_slugs_to_nothing(self):
        assert _market(name="!!!").slug == ""

    def test_it_cannot_be_set_from_a_request_body(self):
        market = _market(name="Spring Market", slug="someone-elses-market")

        assert market.slug == "spring-market"

    def test_parsing_a_stored_market_recomputes_it(self):
        doc = stored_market(phase=MarketPhase.MARKET_DAYS, name="Spring Market", slug="stale-slug")

        assert market_from_document(doc).slug == "spring-market"


class TestEveryWritePersistsIt:
    def test_create_stores_the_slug(self, collection):
        collection.doc = None

        MarketsApi.create_market(_market(name="Café Market"), "owner@example.com")

        assert collection.inserted["slug"] == "cafe-market"

    def test_renaming_a_draft_moves_its_public_url(self, collection):
        collection.doc = stored_market()

        MarketsApi.rename_market("market-123", "Renamed Market", "user-1")

        written = collection.last_update["$set"]
        assert written["name"] == "Renamed Market"
        assert written["slug"] == "renamed-market"


RUNNING = (MarketPhase.MARKET_DAYS,)


class TestTheLookupUsesTheStoredSlug:
    class _Collection:
        def __init__(self, docs):
            self.docs = docs
            self.queries = []
            self.projections = []

        def find(self, query, projection=None):
            from conftest import mongo_matches
            self.queries.append(query)
            self.projections.append(projection)
            matched = [dict(d) for d in self.docs if mongo_matches(d, query)]
            if projection is not None:
                matched = [
                    {k: v for k, v in d.items() if k in projection or k == "_id"} for d in matched
                ]
            return iter(matched)

    def test_the_market_is_found_by_its_stored_slug(self):
        collection = self._Collection([
            stored_market(phase=MarketPhase.MARKET_DAYS, name="Café Market"),
        ])

        found = market_by_slug(collection, "cafe-market", RUNNING)

        assert found["name"] == "Café Market"
        assert collection.queries[0]["slug"] == "cafe-market"

    def test_the_rule_the_query_uses_is_the_rule_the_links_use(self):
        doc = stored_market(phase=MarketPhase.MARKET_DAYS, name="Café Market")

        assert doc["slug"] == market_name_slug("Café Market")


class TestThePublicLookupFetchesOnlyWhatItServes:
    def _collection(self):
        return TestTheLookupUsesTheStoredSlug._Collection([
            stored_market(phase=MarketPhase.MARKET_DAYS, name="Spring Market"),
        ])

    def test_a_caller_gets_the_fields_it_asked_for(self):
        collection = self._collection()

        found = market_by_slug(collection, "spring-market", RUNNING, ("id", "application_form"))

        assert found["id"]
        assert "assignmentObject" not in found
        assert "modificationList" not in found

    def test_the_fields_the_lookup_itself_reads_are_never_projected_away(self):
        collection = self._collection()

        found = market_by_slug(collection, "spring-market", RUNNING, ("id",))

        assert found is not None
        for field in ("name", "phase", "isDraft"):
            assert field in collection.projections[0]

    def test_a_caller_that_names_nothing_still_gets_the_whole_document(self):
        collection = self._collection()

        found = market_by_slug(collection, "spring-market", RUNNING)

        assert collection.projections[0] is None
        assert "assignmentObject" in found
