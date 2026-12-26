from conftest import COMPLETE_PLAN, seen_as_stored
from test_back_to_review import MARKET, _market, world  # noqa: F401

VENDOR = "walk.in@example.com"
DAYS = ["2099-08-01", "2099-08-08"]
TWO_DAYS = {**COMPLETE_PLAN, "marketDates": [{"date": day} for day in DAYS]}


def _added(world):
    world.applications.documents = []
    markets = world.install(_market(setupObject=TWO_DAYS))
    added = world.client.post(f"/markets/{MARKET}/vendors",
                              json={"name": "Walk-in Wares", "email": VENDOR})
    assert added.status_code == 201, added.get_json()
    [doc] = [d for d in world.applications.documents if d["applicant_email"] == VENDOR]
    return markets, doc["id"]


def _answers(world, app_id, answers):
    updated = world.client.put(f"/markets/{MARKET}/applications/{app_id}/answers",
                               json={"answers": answers})
    assert updated.status_code == 200, updated.get_json()


def _offering(days):
    return {"essential_available_dates": days,
            "essential_tier_preference": {day: ["Gold"] for day in days}}


def _seated_by_hand(markets, day, table_choice="Full Table"):
    markets.doc["assignmentObject"]["vendorAssignments"].append({
        "email": VENDOR, "date": day, "tableCode": "Main Hall 4", "tableChoice": table_choice,
        "section": "Main Hall", "tier": "Gold", "location": "Main Hall", "handPlaced": True})


def _marks(world):
    statistics = world.client.get(f"/markets/{MARKET}/assignment-statistics")
    assert statistics.status_code == 200, statistics.get_json()
    return {entry["date"]: entry["overrides"]
            for entry in statistics.get_json()["overriddenPlacements"]
            if entry["email"] == VENDOR}


def _placeable(world):
    tables = world.client.get(f"/markets/{MARKET}/tables")
    assert tables.status_code == 200, tables.get_json()
    [walk_in] = [v for v in tables.get_json()["vendors"] if v["email"] == VENDOR]
    return walk_in


class TestAHandSeatOfAVendorAddedByHand:
    def test_past_the_dates_an_update_says_they_asked_for_it_is_marked(self, world):
        markets, app_id = _added(world)
        _answers(world, app_id, {"essential_max_dates": 1})
        for day in DAYS:
            _seated_by_hand(markets, day)

        assert _marks(world) == {DAYS[0]: ["max_dates"], DAYS[1]: ["max_dates"]}
        walk_in = _placeable(world)
        assert (walk_in["addedByHand"], walk_in["maxDates"]) == (True, 1)

    def test_at_a_table_size_an_update_says_they_did_not_ask_for_it_is_marked(self, world):
        markets, app_id = _added(world)
        _answers(world, app_id, {**_offering(DAYS), "essential_table_choice": "half"})
        _seated_by_hand(markets, DAYS[0])

        assert _marks(world) == {DAYS[0]: ["table_choice"]}

    def test_at_a_table_size_an_update_gave_them_with_no_date_it_is_marked(self, world):
        markets, app_id = _added(world)
        _answers(world, app_id, {"essential_table_choice": "half"})
        _seated_by_hand(markets, DAYS[0])

        assert _marks(world) == {DAYS[0]: ["table_choice"]}
        walk_in = _placeable(world)
        assert (walk_in["addedByHand"], walk_in["availableDates"], walk_in["tableChoice"]) == (
            True, [], "half")

    def test_on_a_date_an_update_says_they_did_not_offer_it_is_marked(self, world):
        markets, app_id = _added(world)
        _answers(world, app_id, _offering(DAYS[:1]))
        _seated_by_hand(markets, DAYS[1])

        assert _marks(world) == {DAYS[1]: ["date"]}

    def test_with_no_answers_it_is_not_marked(self, world):
        markets, _app_id = _added(world)
        for day in DAYS:
            _seated_by_hand(markets, day)

        assert _marks(world) == {}
        walk_in = _placeable(world)
        assert (walk_in["addedByHand"], walk_in["availableDates"]) == (True, [])
        assert not walk_in["tableChoice"]

    def test_rejected_afterwards_with_no_answers_it_is_marked_not_approved_alone(self, world):
        markets, app_id = _added(world)
        _seated_by_hand(markets, DAYS[0])
        back = world.client.post(f"/markets/{MARKET}/transition", json={"toPhase": "applications"})
        assert back.status_code == 200, back.get_json()
        rejected = world.client.put(f"/markets/{MARKET}/applications/{app_id}/review",
                                    json={"status": "reviewer_rejected",
                                          "seen": seen_as_stored(app_id)})
        assert rejected.status_code == 200, rejected.get_json()

        assert _marks(world) == {DAYS[0]: ["not_approved"]}
