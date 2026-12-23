import threading
from contextlib import contextmanager
from datetime import datetime, timezone

import pytest

from test_choosing_reviewers_deals_the_open_applications import (  # noqa: F401  (the fixture)
    ADMIN, ANA, BEN, CAT, MARKET, OPEN, _application, _choose, world,
)

import api.applications as ApplicationsApi
import api.market_actions as Actions
import api.markets as MarketsApi
import application_status as ReviewState
import history as History
import review_team as ReviewTeam
from conftest import let_in
from datatypes import VerdictGiver


class Clock:
    def __init__(self, land_at, then):
        self.steps = 0
        self.land_at = land_at
        self.then = then
        self.landed = False
        self.inside = False

    def tick(self):
        if self.inside or self.landed:
            return
        self.steps += 1
        if self.steps == self.land_at:
            self.landed = True
            self.inside = True
            try:
                self.then()
            finally:
                self.inside = False


class Counted:
    lock = threading.RLock()

    def __init__(self, inner, clock):
        self.inner = inner
        self.clock = clock

    def __getattr__(self, name):
        attr = getattr(self.inner, name)
        if not callable(attr):
            return attr

        def step(*args, **kwargs):
            self.clock.tick()
            with Counted.lock:
                return attr(*args, **kwargs)
        return step


def _market(world):
    return world.markets.find_one({"id": MARKET})


def _dealt_seven(world):
    world.market()
    world.applications.delete_many({})
    for v in OPEN:
        world.applications.insert_one(_application(v, int(v[1:])))
    world.history.delete_many({})
    assert _choose([ANA, BEN, CAT]).status_code == 200


def _held_by(world, deal, until):
    world.markets.update_one(
        {"id": MARKET}, {"$set": {"reviewTeam.dealing": {"by": deal, "until": until}}})


def _arrive(world, name, day):
    world.applications.insert_one(_application(
        name, day, arriving={"actor": f"{name}@vendor.test", "action": History.APPLY}))
    ReviewTeam.deal_arrivals(MarketsApi.market_from_document(_market(world)))


@contextmanager
def _counting(world, clock):
    places = [(ReviewTeam, "markets_collection", world.markets),
              (MarketsApi, "markets_collection", world.markets),
              (ApplicationsApi, "applications_collection", world.applications)]
    was = [getattr(module, name) for module, name, _inner in places]
    for module, name, inner in places:
        setattr(module, name, Counted(inner, clock))
    try:
        yield clock
    finally:
        for (module, name, _inner), before in zip(places, was):
            setattr(module, name, before)


def _steps_of(world, run):
    _dealt_seven(world)
    with _counting(world, Clock(land_at=None, then=None)) as clock:
        run()
    return clock.steps


def _reviewer_of(world):
    return {doc["id"][len("app-"):]: (doc.get("reviewer") or {}).get("email")
            for doc in world.applications.find({})}


def _nothing_held(world):
    assert "dealing" not in (_market(world).get("reviewTeam") or {})


def _no_open_outside_every_share(world):
    market = MarketsApi.market_from_document(_market(world))
    able = {person.email for person in ReviewTeam.eligible(market, None)}
    if not able:
        return
    for doc in world.applications.find({}):
        if ReviewState.state_of(doc) is ReviewState.State.OPEN:
            assert (doc.get("reviewer") or {}).get("email") in able, doc["id"]
        assert not doc.get(ApplicationsApi.ARRIVING_FIELD), doc["id"]


def _nothing_left_waiting_or_held(world):
    assert not any(doc.get(ApplicationsApi.ARRIVING_FIELD) for doc in world.applications.find({}))
    _nothing_held(world)
    _no_open_outside_every_share(world)


def _first_come_first_served(world, land_at):
    _nothing_held(world)
    assert set(_reviewer_of(world).values()) == {None}, land_at
    assert _market(world)["reviewTeam"]["reviewers"] == []


def _assert_even_and_next(world, names, team, turn):
    dealt = _reviewer_of(world)
    counts = {person: [dealt[n] for n in names].count(person) for person in team}
    assert sorted(counts.values(), reverse=True) == [
        len(names) // len(team) + (1 if i < len(names) % len(team) else 0)
        for i in range(len(team))], dealt
    assert _market(world)["reviewTeam"]["turn"] == turn
    _arrive(world, "next", 40)
    assert _reviewer_of(world)["next"] == team[turn % len(team)]
    assert _market(world)["reviewTeam"]["turn"] == turn + 1


def _last_deal_of(world, name):
    return [e for e in world.history.find({}) if e["kind"] == History.DEALT
            and f"app-{name}" in e["subject"]["application_ids"]][-1]


class TestAnArrivalAtEveryStepOfAChange:
    def _land_at_each_step(self, world, team, check):
        change = lambda: _choose(team)  # noqa: E731
        steps = _steps_of(world, change)
        assert steps > 5
        for land_at in range(1, steps + 2):
            _dealt_seven(world)
            with _counting(world, Clock(land_at, lambda: _arrive(world, "x", 21))):
                assert change().status_code == 200
            if land_at == steps + 1:
                _arrive(world, "x", 21)
            check(world, land_at)

    def test_a_new_team_deals_it_evenly_and_skips_no_one(self, world):
        def check(world, land_at):
            _nothing_left_waiting_or_held(world)
            assert _reviewer_of(world)["x"] == _last_deal_of(world, "x")["detail"]["after"][
                "app-x"]["reviewer"], land_at
            _assert_even_and_next(world, [*OPEN, "x"], [BEN, CAT], turn=8)

        self._land_at_each_step(world, [BEN, CAT], check)

    def test_no_team_leaves_it_first_come_first_served(self, world):
        self._land_at_each_step(world, [], _first_come_first_served)


class TestAChangeAtEveryStepOfAnArrival:
    @pytest.mark.parametrize("team", [[BEN, CAT], []], ids=["a new team", "no team"])
    def test_the_change_deals_after_the_arrival_and_skips_no_one(self, world, monkeypatch, team):
        monkeypatch.setattr(ReviewTeam, "HOLD_PAUSE_SECONDS", 0.001)
        arrival = lambda: _arrive(world, "x", 21)  # noqa: E731
        steps = _steps_of(world, arrival)
        assert steps > 3
        for land_at in range(1, steps + 1):
            _dealt_seven(world)
            answers = []
            change = threading.Thread(target=lambda: answers.append(_choose(team)))
            with _counting(world, Clock(land_at, change.start)):
                arrival()
                change.join(timeout=10)
            assert [a.status_code for a in answers] == [200], land_at
            if team:
                _nothing_left_waiting_or_held(world)
                _assert_even_and_next(world, [*OPEN, "x"], team, turn=8)
            else:
                _first_come_first_served(world, land_at)


class TestTwoArrivalsAtOnce:
    def test_at_every_step_of_one_the_other_takes_the_next_turn(self, world):
        arrival = lambda: _arrive(world, "x", 21)  # noqa: E731
        steps = _steps_of(world, arrival)
        for land_at in range(1, steps + 1):
            _dealt_seven(world)
            with _counting(world, Clock(land_at, lambda: _arrive(world, "y", 22))):
                arrival()
            _nothing_left_waiting_or_held(world)
            dealt = _reviewer_of(world)
            assert sorted([dealt["x"], dealt["y"]]) == [BEN, CAT], land_at
            _assert_even_and_next(world, [*OPEN, "x", "y"], [ANA, BEN, CAT], turn=9)


class TestTheMarketsHold:
    def test_one_left_by_a_deal_that_stopped_lets_the_next_in(self, world):
        _dealt_seven(world)
        _held_by(world, "a-deal-that-stopped", "2026-01-01T00:00:00+00:00")

        _arrive(world, "x", 21)

        assert _reviewer_of(world)["x"] == BEN
        _nothing_left_waiting_or_held(world)

    def test_while_another_deal_holds_it_a_change_is_refused_in_words(self, world, monkeypatch):
        _dealt_seven(world)
        monkeypatch.setattr(ReviewTeam, "CHOICE_WAITS", 0)
        _held_by(world, "another", "2999-01-01T00:00:00+00:00")

        response = _choose([BEN, CAT])

        assert response.status_code == 409
        assert response.get_json()["error"] == ReviewTeam.DEALING_BUSY

    def test_an_arrival_that_finds_it_held_waits_for_whoever_holds_it_next(self, world):
        _dealt_seven(world)
        _held_by(world, "another", "2999-01-01T00:00:00+00:00")
        _arrive(world, "x", 21)
        assert _reviewer_of(world)["x"] is None

        world.markets.update_one({"id": MARKET}, {"$unset": {"reviewTeam.dealing": ""}})
        _arrive(world, "y", 22)

        dealt = _reviewer_of(world)
        assert (dealt["x"], dealt["y"]) == (BEN, CAT)
        _nothing_left_waiting_or_held(world)


class TestEveryLetGoLooksAgain:
    def test_a_burst_of_arrivals_each_landing_while_the_last_is_dealt_is_all_dealt(
            self, world, monkeypatch):
        _dealt_seven(world)
        real = ReviewState.deal
        burst = [f"b{n}" for n in range(12)]
        landed = []

        def another_lands_as_each_is_dealt(app_id, reviewer, was):
            if len(landed) < len(burst):
                landed.append(burst[len(landed)])
                _arrive(world, landed[-1], 22 + len(landed))
            return real(app_id, reviewer, was)

        monkeypatch.setattr(ReviewState, "deal", another_lands_as_each_is_dealt)
        _arrive(world, "x", 21)
        monkeypatch.setattr(ReviewState, "deal", real)

        assert landed == burst
        _nothing_left_waiting_or_held(world)
        _assert_even_and_next(world, [*OPEN, "x", *burst], [ANA, BEN, CAT], turn=20)

    def test_a_change_that_fails_holding_the_market_still_deals_what_arrived_meanwhile(
            self, world, monkeypatch):
        _dealt_seven(world)
        real = ReviewState.deal
        failed = []

        def an_arrival_lands_then_the_change_fails(app_id, reviewer, was):
            if failed:
                return real(app_id, reviewer, was)
            failed.append(True)
            _arrive(world, "x", 21)
            raise RuntimeError("the database went away")

        monkeypatch.setattr(ReviewState, "deal", an_arrival_lands_then_the_change_fails)
        with pytest.raises(RuntimeError):
            ReviewTeam.choose(MarketsApi.market_from_document(_market(world)), None,
                              [person for person in ReviewTeam.team_of(
                                  MarketsApi.market_from_document(_market(world))).reviewers
                               if person.email != ANA],
                              let_in(Actions.CHOOSE_REVIEWERS, _market(world)["id"], ANA))
        monkeypatch.setattr(ReviewState, "deal", real)

        assert not any(doc.get(ApplicationsApi.ARRIVING_FIELD)
                       for doc in world.applications.find({}))
        _nothing_held(world)
        assert _reviewer_of(world)["x"] is not None

    def test_a_deal_of_arrivals_that_fails_looks_again_before_its_error_goes_on(
            self, world, monkeypatch):
        _dealt_seven(world)
        real = ReviewState.deal
        failed = []

        def y_lands_then_the_deal_of_x_fails(app_id, reviewer, was):
            if app_id == "app-x" and not failed:
                failed.append(True)
                _arrive(world, "y", 22)
                raise RuntimeError("the database went away")
            return real(app_id, reviewer, was)

        monkeypatch.setattr(ReviewState, "deal", y_lands_then_the_deal_of_x_fails)
        with pytest.raises(RuntimeError):
            _arrive(world, "x", 21)
        monkeypatch.setattr(ReviewState, "deal", real)

        dealt = _reviewer_of(world)
        assert (dealt["x"], dealt["y"]) == (BEN, CAT)
        _nothing_left_waiting_or_held(world)


ANA_GIVER = VerdictGiver(kind="person", user_id="user-ana", email=ANA)
DAY_AFTER_THE_SEVEN_BEFORE_ARRIVALS = 20


def _decided_by_ana(world, how):
    _dealt_seven(world)
    now = datetime.now(timezone.utc).isoformat()
    ana = {"user_id": "user-ana", "email": ANA}
    verdict = {
        "undo": {"status": "reviewer_approved", "verdict_by": ANA_GIVER.model_dump(),
                 "undo_to": {"status": "open", "verdict_by": None, "verdict_at": None,
                             "follow_up_owner": None}},
        "rule": {"status": "reviewer_rejected", "verdict_reason": "Answered no",
                 "verdict_by": {"kind": "rule", "rule": "affiliation", "user_id": None,
                                "email": None}},
        "re-import": {"status": "reviewer_approved", "verdict_by": ANA_GIVER.model_dump()},
    }[how]
    world.applications.insert_one(_application(
        "r", DAY_AFTER_THE_SEVEN_BEFORE_ARRIVALS, reviewer=ana, **{**verdict, "verdict_at": now}))


def _return(world, how):
    read = ApplicationsApi.find_application_by_id("app-r")
    if how == "undo":
        written = ReviewState.undo(
            read, {"status": read["status"], "verdict_at": read["verdict_at"]}, ANA_GIVER,
            ReviewState.Arrival(ANA, "give-verdicts"))
    elif how == "rule":
        written = ReviewState.rule_returns(read, ReviewState.Arrival(ADMIN, "change-form"))
    else:
        written = ReviewState.answers_changed(
            read, ReviewState.Source.IMPORT,
            {"form_data": {"changed": True},
             "updated_at": datetime.now(timezone.utc).isoformat()},
            ReviewState.Arrival(ADMIN, "import-applications"))
    assert written
    ReviewTeam.deal_arrivals(MarketsApi.market_from_document(_market(world)))


RETURNS = ["undo", "rule", "re-import"]


def _returned_and_dealt_to_the_team_left(world, land_at):
    doc = world.applications.find_one({"id": "app-r"})
    assert ReviewState.state_of(doc) is ReviewState.State.OPEN, land_at
    _nothing_left_waiting_or_held(world)
    _assert_even_and_next(world, [*OPEN, "r"], [BEN, CAT], turn=8)
    _no_open_outside_every_share(world)


class TestAReturnAtEveryStepOfAChange:
    @pytest.mark.parametrize("how", RETURNS)
    def test_it_is_dealt_to_a_reviewer_still_chosen(self, world, how):
        change = lambda: _choose([BEN, CAT])  # noqa: E731
        _decided_by_ana(world, how)
        with _counting(world, Clock(land_at=None, then=None)) as counted:
            assert change().status_code == 200
        steps = counted.steps
        assert steps > 5
        for land_at in range(1, steps + 2):
            _decided_by_ana(world, how)
            with _counting(world, Clock(land_at, lambda: _return(world, how))):
                assert change().status_code == 200
            if land_at == steps + 1:
                _return(world, how)
            _returned_and_dealt_to_the_team_left(world, land_at)


class TestAChangeAtEveryStepOfAReturn:
    @pytest.mark.parametrize("how", RETURNS)
    def test_the_return_is_dealt_to_a_reviewer_still_chosen(self, world, monkeypatch, how):
        monkeypatch.setattr(ReviewTeam, "HOLD_PAUSE_SECONDS", 0.001)
        _decided_by_ana(world, how)
        with _counting(world, Clock(land_at=None, then=None)) as counted:
            _return(world, how)
        steps = counted.steps
        assert steps > 3
        for land_at in range(1, steps + 1):
            _decided_by_ana(world, how)
            answers = []
            change = threading.Thread(target=lambda: answers.append(_choose([BEN, CAT])))
            with _counting(world, Clock(land_at, change.start)):
                _return(world, how)
                change.join(timeout=10)
            assert [a.status_code for a in answers] == [200], land_at
            _returned_and_dealt_to_the_team_left(world, land_at)
