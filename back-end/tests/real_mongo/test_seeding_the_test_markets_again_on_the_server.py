import copy

import pytest

import api.markets as MarketsApi
import seed_test_markets as Seeder
from datatypes import MarketPhase, market_name_slug

OWNER = "seeding-owner@example.com"
ONLINE, GOOGLE_FORM = (market_name_slug(market.name) for market in Seeder.TEST_MARKETS)
THE_OWNERS_QUESTION = {"key": "stall", "label": "What is your stall called?", "type": "text",
                       "required": True, "options": [], "order": 0}
A_REVIEW_SETUP_OF_THEIR_OWN = (
    {"keys": ["stall"]},
    {"rules": [{"key": "essential_table_choice", "answers": ["half"]}]},
)
BOTH_REVIEW_DECISIONS_TAKEN_BACK = (
    {"keys": [], "nothingLeadsTheCard": False},
    {"rules": [], "noAutomaticRejections": False},
)
THE_SEEDERS_WRITES = ("save_plan", "save_application_form", "save_review_highlights",
                      "save_rejection_rules", "take_move")


class TheRunStopped(Exception):
    pass


def _stored(real_db, slug):
    return real_db["markets"].find_one({"slug": slug}, {"_id": 0})


def _history(real_db, market):
    return list(real_db["history"].find({"market_id": market["id"]}).sort("_id", 1))


def _saved(response):
    assert response.status_code == 200, response.get_json()


def _the_owner_changes(client, market, highlights, rules):
    at = f"/markets/{market['id']}"
    plan = copy.deepcopy(market["setupObject"])
    plan["sections"][0]["count"] = 3
    _saved(client.put(f"{at}/plan", json={
        "setupObject": plan, "planRevision": market["planRevision"]}))
    _saved(client.put(f"{at}/application-form", json={
        "fields": [THE_OWNERS_QUESTION], "formRevision": market["formRevision"]}))
    _saved(client.put(f"{at}/review-highlights", json=highlights))
    _saved(client.put(f"{at}/rejection-rules", json=rules))


@pytest.mark.parametrize("highlights, rules", [
    pytest.param(*A_REVIEW_SETUP_OF_THEIR_OWN, id="a review setup of their own"),
    pytest.param(*BOTH_REVIEW_DECISIONS_TAKEN_BACK, id="both review decisions taken back"),
])
def test_a_second_run_leaves_what_the_owner_changed_on_the_draft(
        real_db, signed_in, highlights, rules):
    client = signed_in(OWNER)
    Seeder.seed_test_markets(OWNER)
    seeded = _stored(real_db, GOOGLE_FORM)
    _the_owner_changes(client, seeded, highlights, rules)
    as_the_owner_left_it = _stored(real_db, GOOGLE_FORM)
    its_history = _history(real_db, seeded)
    assert as_the_owner_left_it["setupObject"]["sections"][0]["count"] == 3
    assert [field["key"] for field in as_the_owner_left_it["applicationForm"]["fields"]] == [
        "stall"]
    assert as_the_owner_left_it["reviewHighlights"] == highlights["keys"]
    assert as_the_owner_left_it["nothingLeadsTheCard"] is False
    assert [rule["key"] for rule in as_the_owner_left_it["rejectionRules"]] == [
        rule["key"] for rule in rules["rules"]]
    assert as_the_owner_left_it["noAutomaticRejections"] is False

    Seeder.seed_test_markets(OWNER)

    assert _stored(real_db, GOOGLE_FORM) == as_the_owner_left_it
    assert _history(real_db, seeded) == its_history


def test_a_run_stopped_at_any_of_its_writes_is_finished_by_the_next(
        real_db, signed_in, monkeypatch):
    signed_in(OWNER)

    def stop(*_args, **_kwargs):
        raise TheRunStopped()

    for write in THE_SEEDERS_WRITES:
        with monkeypatch.context() as stopped_here:
            stopped_here.setattr(MarketsApi, write, stop)
            with pytest.raises(TheRunStopped):
                Seeder.seed_test_markets(OWNER)

    Seeder.seed_test_markets(OWNER)

    online, google_form = _stored(real_db, ONLINE), _stored(real_db, GOOGLE_FORM)
    assert online["phase"] == MarketPhase.APPLICATIONS.value
    assert google_form["phase"] == MarketPhase.DRAFT.value
    for market in (online, google_form):
        assert [section["name"] for section in market["setupObject"]["sections"]] == [
            "Hall A", "Hall B"]
        assert [field["key"] for field in market["applicationForm"]["fields"]] == ["product_type"]
        assert (market["reviewHighlights"], market["nothingLeadsTheCard"]) == ([], True)
        assert (market["rejectionRules"], market["noAutomaticRejections"]) == ([], True)
    assert sorted(entry["kind"] or entry["action"] for entry in _history(real_db, online)) == [
        "form", "move-phase", "plan", "rejection_rules", "review_highlights"]
