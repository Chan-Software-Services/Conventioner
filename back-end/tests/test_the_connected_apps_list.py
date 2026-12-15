"""The organizer's list of connected apps, and disconnecting one (T847, ticket 04).

``GET /connected-apps`` lists the signed-in account's connections, newest first, with what the
screen shows (the app's name and host, its scopes, when it connected and when it was last used).
``DELETE /connected-apps/<id>`` ends one of the caller's own; another account's answers 404, as an
id that does not exist does, so the id tells nothing; signed out answers 401.
"""
from datetime import datetime, timedelta

import pytest

from conftest import skip_without_real_dependencies

skip_without_real_dependencies()

import app as app_module
from connected_apps import store as Store
from connection_helpers import account, connect, move_the_clock, organizer_fixture, refresh

MINE = "organizer@example.test"
OTHERS = "other@example.test"
CODEX = "https://codex.example.test/client.json"


@pytest.fixture
def accounts(monkeypatch):
    return organizer_fixture(monkeypatch, {
        MINE: account(MINE, "user-1", "login-1"),
        OTHERS: account(OTHERS, "user-2", "login-2"),
    })


@pytest.fixture
def mine(accounts):
    return accounts(MINE)


def _connect(browser, **asked):
    return connect(browser, app_module.app.test_client(), **asked)


def _listed(browser):
    answer = browser.get("/connected-apps")
    assert answer.status_code == 200
    return answer.get_json()


class TestListing:
    def test_none_is_an_empty_list(self, mine):
        assert _listed(mine) == []

    def test_a_connection_is_listed_with_what_the_screen_shows(self, mine):
        _connect(mine)

        [listed] = _listed(mine)

        assert set(listed) == {
            "id", "clientName", "clientHost", "scopes", "connectedAt", "lastUsedAt"}
        assert listed["clientName"] == "Claude"
        assert listed["clientHost"] == "claude.example.test"
        assert listed["scopes"] == ["markets:read", "markets:write", "offline_access"]
        assert datetime.fromisoformat(listed["connectedAt"]).utcoffset() == timedelta(0)
        assert listed["lastUsedAt"] is None

    def test_the_answer_holds_no_secret(self, mine, connected_apps_held):
        tokens = _connect(mine)

        body = mine.get("/connected-apps").get_data(as_text=True)

        assert tokens["access_token"] not in body
        assert tokens["refresh_token"] not in body
        assert "login_id" not in body and "login-1" not in body

    def test_the_newest_is_first(self, mine, monkeypatch):
        _connect(mine)
        move_the_clock(monkeypatch, timedelta(minutes=5))
        _connect(mine, client_id=CODEX, client_name="Codex")

        assert [listed["clientName"] for listed in _listed(mine)] == ["Codex", "Claude"]

    def test_last_used_shows_after_a_token_is_used(self, mine):
        tokens = _connect(mine)
        Store.check(tokens["access_token"])

        [listed] = _listed(mine)

        assert datetime.fromisoformat(listed["lastUsedAt"]).utcoffset() == timedelta(0)

    def test_only_the_callers_own_are_listed(self, mine, accounts):
        _connect(mine)
        _connect(accounts(OTHERS), client_id=CODEX, client_name="Codex")

        assert [listed["clientName"] for listed in _listed(mine)] == ["Claude"]
        assert [listed["clientName"] for listed in _listed(accounts(OTHERS))] == ["Codex"]

    def test_signed_out_is_401(self):
        assert app_module.app.test_client().get("/connected-apps").status_code == 401


class TestDisconnecting:
    def test_one_of_ones_own_ends(self, mine):
        tokens = _connect(mine)
        [listed] = _listed(mine)

        answer = mine.delete(f"/connected-apps/{listed['id']}")

        assert answer.status_code == 200
        assert answer.get_json() == {"message": "Disconnected."}
        assert _listed(mine) == []
        assert Store.check(tokens["access_token"]) is None
        assert refresh(app_module.app.test_client(), tokens["refresh_token"]).status_code == 400

    def test_the_others_stay(self, mine):
        _connect(mine)
        kept = _connect(mine, client_id=CODEX, client_name="Codex")
        # The newest is Codex; ending the older one leaves it connected.
        mine.delete(f"/connected-apps/{_listed(mine)[1]['id']}")

        assert [listed["clientName"] for listed in _listed(mine)] == ["Codex"]
        assert Store.check(kept["access_token"]) is not None

    def test_another_accounts_is_404_and_stays(self, mine, accounts):
        tokens = _connect(accounts(OTHERS))
        [theirs] = _listed(accounts(OTHERS))

        answer = mine.delete(f"/connected-apps/{theirs['id']}")

        assert answer.status_code == 404
        assert Store.check(tokens["access_token"]) is not None
        assert len(_listed(accounts(OTHERS))) == 1

    def test_an_unknown_id_answers_the_same_404(self, mine, accounts):
        tokens = _connect(accounts(OTHERS))
        [theirs] = _listed(accounts(OTHERS))

        unknown = mine.delete("/connected-apps/no-such-connection")
        other = mine.delete(f"/connected-apps/{theirs['id']}")

        assert unknown.status_code == other.status_code == 404
        assert unknown.get_json() == other.get_json()
        assert Store.check(tokens["access_token"]) is not None

    def test_disconnecting_twice_is_404_the_second_time(self, mine):
        _connect(mine)
        [listed] = _listed(mine)

        assert mine.delete(f"/connected-apps/{listed['id']}").status_code == 200
        assert mine.delete(f"/connected-apps/{listed['id']}").status_code == 404

    def test_signed_out_is_401_and_ends_nothing(self, mine):
        tokens = _connect(mine)
        [listed] = _listed(mine)

        answer = app_module.app.test_client().delete(f"/connected-apps/{listed['id']}")

        assert answer.status_code == 401
        assert Store.check(tokens["access_token"]) is not None
