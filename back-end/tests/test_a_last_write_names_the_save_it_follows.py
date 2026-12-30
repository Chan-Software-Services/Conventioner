import copy
import json

import pytest

from conftest import FakeOrganizations, skip_without_real_dependencies

skip_without_real_dependencies()

import api.floorplans_save as FloorplansSave  # noqa: E402
import api.markets as MarketsApi  # noqa: E402
import api.organizations as OrgsApi  # noqa: E402
import api.users as UsersApi  # noqa: E402
from datatypes import FloorplanObject  # noqa: E402
from test_a_floorplan_save_keeps_the_market_readable import (  # noqa: E402,F401 - fixtures by name
    FULL_PLAN, MARKET_ID, _floorplan, _moved, _refused_as_stale, _settled_market,
    _settled_sentence, _with_plan, client, market,
)

SAVE_OUT = "11111111-1111-4111-8111-111111111111"
ANOTHER_SAVE = "22222222-2222-4222-8222-222222222222"
LAST_WRITE = "33333333-3333-4333-8333-333333333333"


def _send(client, floorplan, revision, **ids):
    return client.post("/floorplans/save-to-market", json={
        "market_id": MARKET_ID, "floorplan": floorplan, "revision": revision, **ids})


def _saved(response):
    assert response.status_code == 200, response.get_json()
    return response.get_json()["floorplan"]


def _stored(market, floorplan_id="fp-1"):
    return next(held for held in market.doc["setupObject"]["floorplans"]
                if held["id"] == floorplan_id)


@pytest.fixture
def at_revision_three(market):
    _with_plan(market, floorplans=[_floorplan(revision=3)])
    return market


class TestTheSaveThatMadeARevisionIsNamedOnIt:
    def test_a_save_leaves_its_id_beside_the_revision_it_made(self, client, at_revision_three):
        _saved(_send(client, _floorplan(), 3, save_id=SAVE_OUT))

        held = _stored(at_revision_three)
        assert (held["revision"], held["saveId"]) == (4, SAVE_OUT)

    def test_a_save_that_names_no_id_leaves_none(self, client, at_revision_three):
        _saved(_send(client, _floorplan(), 3, save_id=SAVE_OUT))

        _saved(_send(client, _floorplan(), 4))

        assert "saveId" not in _stored(at_revision_three)

    def test_an_id_inside_the_posted_layout_is_not_taken(self, client, at_revision_three):
        _saved(_send(client, _floorplan(saveId=ANOTHER_SAVE), 3))

        assert "saveId" not in _stored(at_revision_three)

    @pytest.mark.parametrize("unreadable", [7, [SAVE_OUT]])
    def test_a_stored_save_id_the_server_cannot_read_counts_as_none(
            self, client, market, unreadable):
        _with_plan(market, floorplans=[_floorplan(revision=3, saveId=unreadable)])

        _saved(_send(client, _floorplan(), 3, save_id=SAVE_OUT))

        held = _stored(market)
        assert (held["revision"], held["saveId"]) == (4, SAVE_OUT)

    @pytest.mark.parametrize("unreadable", [7, [SAVE_OUT]])
    def test_a_posted_save_id_the_server_cannot_read_counts_as_none(
            self, client, at_revision_three, unreadable):
        floorplan = _saved(_send(client, _floorplan(saveId=unreadable), 3))

        assert floorplan["revision"] == 4
        assert "saveId" not in _stored(at_revision_three)

    def test_another_layouts_save_keeps_this_ones(self, client, market):
        _with_plan(market, floorplans=[
            _floorplan(revision=3),
            _floorplan("fp-2", "loc-old", tables=[], sectionStyles=[], startingCounts=[])])
        _saved(_send(client, _floorplan(), 3, save_id=SAVE_OUT))

        _saved(_send(client, _floorplan("fp-2", "loc-old", tables=[], sectionStyles=[]), 1,
                     save_id=ANOTHER_SAVE))

        assert _stored(market)["saveId"] == SAVE_OUT
        assert _stored(market, "fp-2")["saveId"] == ANOTHER_SAVE

    def test_a_plan_write_keeps_it(self, client, at_revision_three):
        _saved(_send(client, _floorplan(), 3, save_id=SAVE_OUT))

        response = client.put(f"/markets/{MARKET_ID}/plan", json={
            "setupObject": {**copy.deepcopy(FULL_PLAN),
                            "marketDates": [{"date": "2099-09-01"}]},
            "planRevision": at_revision_three.doc.get("planRevision") or 0})

        assert response.status_code == 200, response.get_json()
        assert at_revision_three.doc["setupObject"]["marketDates"][0]["date"] == "2099-09-01"
        held = _stored(at_revision_three)
        assert (held["revision"], held["saveId"]) == (4, SAVE_OUT)


class TestTheLastWriteOfAClosingPage:
    def test_it_is_taken_over_the_save_it_follows(self, client, at_revision_three):
        _saved(_send(client, _floorplan(), 3, save_id=SAVE_OUT))

        floorplan = _saved(_send(client, _moved(_floorplan()), 3, save_id=LAST_WRITE,
                                 follows_save_id=SAVE_OUT))

        held = _stored(at_revision_three)
        assert floorplan["revision"] == held["revision"] == 5
        assert held["saveId"] == LAST_WRITE
        assert held["tables"][0]["xMm"] == 1500

    def test_it_is_taken_over_the_first_save_of_a_new_layout(self, client, market):
        _with_plan(market)
        _saved(_send(client, _floorplan(), 0, save_id=SAVE_OUT))

        floorplan = _saved(_send(client, _moved(_floorplan()), 0, save_id=LAST_WRITE,
                                 follows_save_id=SAVE_OUT))

        assert floorplan["revision"] == 2

    def test_it_is_taken_at_the_revision_read_when_the_save_out_never_landed(
        self, client, at_revision_three,
    ):
        floorplan = _saved(_send(client, _moved(_floorplan()), 3, save_id=LAST_WRITE,
                                 follows_save_id=SAVE_OUT))

        assert floorplan["revision"] == 4

    def test_the_save_out_is_refused_when_it_lands_after_it(
        self, client, at_revision_three, market_records,
    ):
        _saved(_send(client, _moved(_floorplan()), 3, save_id=LAST_WRITE,
                     follows_save_id=SAVE_OUT))
        market_records.history.documents.clear()

        response = _send(client, _floorplan(), 3, save_id=SAVE_OUT)

        _refused_as_stale(response, at_revision_three, market_records)
        assert _stored(at_revision_three)["tables"][0]["xMm"] == 1500

    @pytest.mark.parametrize("ids_of_the_other", [{"save_id": ANOTHER_SAVE}, {}],
                             ids=["with an id", "from a page that sends none"])
    @pytest.mark.parametrize("ids_of_the_last", [
        {"save_id": LAST_WRITE, "follows_save_id": SAVE_OUT},
        {"save_id": LAST_WRITE, "follows_save_id": None},
        {"save_id": LAST_WRITE},
        {},
    ], ids=["following its own", "following null", "following none", "naming none"])
    def test_another_persons_save_stands(
        self, client, at_revision_three, market_records, ids_of_the_other, ids_of_the_last,
    ):
        _saved(_send(client, _moved(_floorplan()), 3, **ids_of_the_other))
        market_records.history.documents.clear()
        written = copy.deepcopy(at_revision_three.doc)

        response = _send(client, _floorplan(tables=[]), 3, **ids_of_the_last)

        _refused_as_stale(response, at_revision_three, market_records)
        assert at_revision_three.doc == written

    def test_a_save_landed_over_the_one_it_follows_stands(
        self, client, at_revision_three, market_records,
    ):
        _saved(_send(client, _floorplan(), 3, save_id=SAVE_OUT))
        _saved(_send(client, _moved(_floorplan()), 4, save_id=ANOTHER_SAVE))
        market_records.history.documents.clear()

        response = _send(client, _floorplan(tables=[]), 3, save_id=LAST_WRITE,
                         follows_save_id=SAVE_OUT)

        _refused_as_stale(response, at_revision_three, market_records)

    def test_an_id_two_revisions_on_is_refused_though_it_matches(
        self, client, market, market_records,
    ):
        _with_plan(market, floorplans=[_floorplan(revision=5, saveId=SAVE_OUT)])

        response = _send(client, _floorplan(tables=[]), 3, save_id=LAST_WRITE,
                         follows_save_id=SAVE_OUT)

        _refused_as_stale(response, market, market_records)

    def test_a_save_landing_between_its_read_and_its_write_stands(
        self, client, at_revision_three, market_records, monkeypatch,
    ):
        _saved(_send(client, _floorplan(), 3, save_id=SAVE_OUT))
        market_records.history.documents.clear()
        read = MarketsApi.load_market_context

        def read_then_another_save_lands(market_id):
            context = read(market_id)
            _stored(at_revision_three).update(revision=5, saveId=ANOTHER_SAVE)
            at_revision_three.doc["planRevision"] += 1
            return context

        monkeypatch.setattr(MarketsApi, "load_market_context", read_then_another_save_lands)

        response = _send(client, _floorplan(tables=[]), 3, save_id=LAST_WRITE,
                         follows_save_id=SAVE_OUT)

        _refused_as_stale(response, at_revision_three, market_records)
        assert _stored(at_revision_three)["saveId"] == ANOTHER_SAVE

    def test_past_draft_the_revision_is_judged_before_the_settled_setup(self, client, market):
        _settled_market(market, floorplans=[_floorplan(revision=4, saveId=SAVE_OUT)])
        a_seat_fewer = _floorplan(tables=_floorplan()["tables"][:1])

        followed = _send(client, a_seat_fewer, 3, save_id=LAST_WRITE, follows_save_id=SAVE_OUT)
        stale = _send(client, a_seat_fewer, 3, save_id=LAST_WRITE, follows_save_id=ANOTHER_SAVE)

        assert (followed.status_code, stale.status_code) == (409, 409)
        assert followed.get_json() == {"error": _settled_sentence(market)}
        assert stale.get_json() == {"error": FloorplansSave.STALE_LAYOUT}


class TestAnIdIsShortText:
    @pytest.mark.parametrize("field", ["save_id", "follows_save_id"])
    @pytest.mark.parametrize("malformed", [
        7, True, "", "  ", ["a"], {"$ne": None}, "a" * 65])
    def test_any_other_is_refused_and_nothing_is_written(
        self, client, market, field, malformed,
    ):
        _with_plan(market, floorplans=[_floorplan(revision=3)])

        response = _send(client, _floorplan(tables=[]), 3, **{field: malformed})

        assert response.status_code == 400
        assert response.get_json() == {"error": f"{field} must be a short text"}
        assert market.last_update is None


class TestNoReadServesTheId:
    @pytest.fixture
    def saved(self, client, at_revision_three):
        response = _send(client, _floorplan(), 3, save_id=SAVE_OUT)
        assert _stored(at_revision_three)["saveId"] == SAVE_OUT
        return response

    def test_the_saves_own_answer(self, saved):
        assert SAVE_OUT not in saved.get_data(as_text=True)

    @pytest.mark.parametrize("path", [f"/markets/{MARKET_ID}", "/markets"])
    def test_a_read_of_the_market(self, client, saved, at_revision_three, monkeypatch, path):
        at_revision_three.doc["_id"] = "mongo-market-123"
        monkeypatch.setattr(UsersApi, "get_users_by_ids", lambda user_ids: {})
        monkeypatch.setattr(OrgsApi, "organizations_collection", FakeOrganizations())
        monkeypatch.setattr(
            at_revision_three, "find", lambda query, projection=None: iter(
                [copy.deepcopy(at_revision_three.doc)]), raising=False)

        response = client.get(path)

        assert response.status_code == 200, response.get_json()
        assert MARKET_ID in response.get_data(as_text=True)
        assert SAVE_OUT not in response.get_data(as_text=True)

    def test_a_plan_writes_answer(self, client, at_revision_three, saved):
        response = client.put(f"/markets/{MARKET_ID}/plan", json={
            "setupObject": copy.deepcopy(FULL_PLAN),
            "planRevision": at_revision_three.doc.get("planRevision") or 0})

        assert response.status_code == 200, response.get_json()
        assert SAVE_OUT not in response.get_data(as_text=True)

    def test_any_dump_of_the_layout(self):
        layout = FloorplanObject(id="fp-1", save_id=SAVE_OUT)

        assert SAVE_OUT not in json.dumps([layout.model_dump(), layout.model_dump_json()])
