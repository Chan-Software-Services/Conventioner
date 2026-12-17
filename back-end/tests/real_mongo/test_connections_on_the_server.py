"""A connected app's connection kept on a real server (T847, ADR 0046): the indexes and TTLs the
server stores, one connection from two exchanges of one code at once, and one rotation from two
refreshes of one token at once, the other ending the connection."""
import pytest

from connected_apps import store
from connection_helpers import (
    API_URL, FRONTEND_URL, allowed_code, exchange, refresh)
from real_mongo import harness
from utils.email import FRONTEND_URL_VAR

ORGANIZER = "fixture-connections-organizer@example.com"


@pytest.fixture
def connector(boot_indexes, signed_in, connected_apps_held, monkeypatch):
    """The connector on, an organizer signed in on the real server, and an app's anonymous client."""
    import app as app_module

    monkeypatch.setenv("API_URL", API_URL)
    monkeypatch.setenv(FRONTEND_URL_VAR, FRONTEND_URL)
    browser = signed_in(ORGANIZER)
    connections, tokens = connected_apps_held
    return browser, app_module.app.test_client, connections, tokens


def _indexes(collection):
    return collection.index_information()


def test_the_connections_are_indexed_and_expire_on_their_own(connector, connected_app_requests):
    requests = connected_app_requests
    _browser, _client, connections, tokens = connector

    held = _indexes(requests)
    assert held["connected_app_request_expires_at"]["key"] == [("expires_at", 1)]
    assert held["connected_app_request_expires_at"]["expireAfterSeconds"] == 0
    assert held["connected_app_request_code"]["key"] == [("code_hash", 1)]
    assert "expireAfterSeconds" not in held["connected_app_request_code"]

    held = _indexes(connections)
    assert held["connected_app_refresh_expires_at"]["key"] == [("refresh_expires_at", 1)]
    assert held["connected_app_refresh_expires_at"]["expireAfterSeconds"] == 0
    assert held["connected_app_user"]["key"] == [("user_id", 1)]
    assert "expireAfterSeconds" not in held["connected_app_user"]

    held = _indexes(tokens)
    assert held["connected_app_token_expires_at"]["key"] == [("expires_at", 1)]
    assert held["connected_app_token_expires_at"]["expireAfterSeconds"] == 0
    assert held["connected_app_token_connection"]["key"] == [("connection_id", 1)]
    assert "expireAfterSeconds" not in held["connected_app_token_connection"]


def test_two_exchanges_of_one_code_at_once_make_one_connection(connector):
    browser, new_client, connections, tokens = connector
    code = allowed_code(browser)
    harness.warm(connections, 2)

    answers = harness.race(2, lambda _i: exchange(new_client(), code))

    assert not [a for a in answers if isinstance(a, BaseException)], answers
    assert sorted(a.status_code for a in answers) == [200, 400]
    refused = next(a for a in answers if a.status_code == 400)
    assert refused.get_json()["error"] == "invalid_grant"
    # The one connection holds its access and refresh token, and no more; unless the refused
    # exchange read the code as used after the winner recorded its connection, which then ends it
    # with its tokens, as a replayed code does. Never two connections, never a token left over.
    assert (connections.count_documents({}), tokens.count_documents({})) in {(1, 2), (0, 0)}


def test_two_refreshes_of_one_token_at_once_rotate_once_and_end_the_connection(connector):
    browser, new_client, connections, tokens = connector
    code = allowed_code(browser)
    first = exchange(new_client(), code).get_json()
    harness.warm(tokens, 2)

    answers = harness.race(2, lambda _i: refresh(new_client(), first["refresh_token"]))

    assert not [a for a in answers if isinstance(a, BaseException)], answers
    assert sorted(a.status_code for a in answers) == [200, 400]
    refused = next(a for a in answers if a.status_code == 400)
    assert refused.get_json()["error"] == "invalid_grant"
    # The replay ended the connection, and the winner's new pair went with it, however its two
    # inserts fell against the replay's delete: never one token of the pair left behind.
    assert connections.count_documents({}) == 0
    assert tokens.count_documents({}) == 0
    winner = next(a for a in answers if a.status_code == 200).get_json()
    assert store.check(winner["access_token"]) is None
    assert refresh(new_client(), winner["refresh_token"]).status_code == 400


def test_a_replay_between_the_winners_two_tokens_leaves_neither(connector, monkeypatch):
    browser, new_client, connections, tokens = connector
    code = allowed_code(browser)
    first = exchange(new_client(), code).get_json()
    issued = store._issue
    replays = []

    def issue_then_replay_after_the_access_token(connection_id, kind, scopes, lifetime):
        secret = issued(connection_id, kind, scopes, lifetime)
        if kind == store.ACCESS:
            # The replay lands between the winner's two inserts: of the winner's pair, its delete
            # of the connection's tokens sees only the access token, and the refresh token is
            # issued after it.
            replays.append(refresh(new_client(), first["refresh_token"]))
        return secret

    monkeypatch.setattr(store, "_issue", issue_then_replay_after_the_access_token)

    won = refresh(new_client(), first["refresh_token"])

    assert [a.status_code for a in replays] == [400]
    assert won.status_code == 200
    assert connections.count_documents({}) == 0
    assert tokens.count_documents({}) == 0
    winner = won.get_json()
    assert store.check(winner["access_token"]) is None
    assert refresh(new_client(), winner["refresh_token"]).status_code == 400
