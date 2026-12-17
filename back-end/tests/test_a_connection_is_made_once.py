"""An app's code becomes a connection once, and its refresh token is rotated (T847, ticket 04).

``POST /oauth/token`` takes only a form. A code exchanged with the verifier, client, redirect and
resource it was given for answers the OAuth 2.1 token response; a refresh token only when
``offline_access`` was granted. Each mismatch, an expired code and a used one answer
``invalid_grant`` without spending the code, and a code presented again ends the connection it made.
A refresh rotates: the new access token may narrow the scope, a rotated token presented again ends
the connection, and one past thirty days is refused. An access token lives an hour. A connection
ended between the two inserts of the pair an exchange or a refresh issues, by a Disconnect or a
replay, leaves neither token, and the exchange or refresh answers ``invalid_grant``. Revocation
(RFC 7009) answers 200 for every token, an unknown one included.
"""
from datetime import timedelta

import pytest

from conftest import skip_without_real_dependencies

skip_without_real_dependencies()

import api.users as UsersApi
import app as app_module
import sign_in_limits
from connected_apps import consent as Consent
from connected_apps import store as Store
from connection_helpers import (
    ALL_THREE, CLIENT_ID, RESOURCE, account, allowed_code, ask, code_form, connect,
    exchange, move_the_clock, organizer_fixture, refresh)


@pytest.fixture
def organizer(monkeypatch):
    return organizer_fixture(monkeypatch, {"organizer@example.test": account()})("organizer@example.test")


@pytest.fixture
def app_client(organizer):
    """The app: no cookie, no session, on a Conventioner whose connector is on."""
    return app_module.app.test_client()


def _connections(connected_apps_held):
    return connected_apps_held[0].documents


def _tokens(connected_apps_held):
    return connected_apps_held[1].documents


class TestExchangingACode:
    def test_a_good_code_answers_the_token_response(self, organizer, app_client):
        answer = exchange(app_client, allowed_code(organizer))

        assert answer.status_code == 200
        body = answer.get_json()
        assert set(body) == {"access_token", "token_type", "expires_in", "scope", "refresh_token"}
        assert body["token_type"] == "Bearer"
        assert body["expires_in"] == 3600
        assert body["scope"] == " ".join(ALL_THREE)
        assert body["access_token"] != body["refresh_token"]

    def test_the_answer_is_never_cached(self, organizer, app_client):
        answer = exchange(app_client, allowed_code(organizer))

        assert answer.headers["Cache-Control"] == "no-store"

    def test_without_offline_access_there_is_no_refresh_token(self, organizer, app_client):
        code = allowed_code(organizer, scopes=["markets:read", "markets:write"])

        body = exchange(app_client, code).get_json()

        assert "refresh_token" not in body
        assert body["scope"] == "markets:read markets:write"

    def test_without_changes_the_scope_is_read_only(self, organizer, app_client):
        body = exchange(app_client, allowed_code(organizer, changes=False)).get_json()

        assert body["scope"] == "markets:read offline_access"

    def test_the_connection_holds_the_account_the_app_and_the_login_id(
            self, organizer, app_client, connected_apps_held):
        exchange(app_client, allowed_code(organizer))

        [connection] = _connections(connected_apps_held)
        assert connection["user_id"] == "user-1"
        assert connection["login_id"] == "login-1"
        assert connection["client_id"] == CLIENT_ID
        assert connection["client_name"] == "Claude"
        assert connection["scopes"] == ALL_THREE
        assert connection["resource"] == RESOURCE
        assert connection["last_used_at"] is None

    def test_only_the_hash_of_a_token_is_kept(self, organizer, app_client, connected_apps_held):
        body = exchange(app_client, allowed_code(organizer)).get_json()

        kept = {token["_id"] for token in _tokens(connected_apps_held)}
        assert body["access_token"] not in kept
        assert body["refresh_token"] not in kept
        assert Store._hash(body["access_token"]) in kept
        assert Store._hash(body["refresh_token"]) in kept
        assert {token["kind"] for token in _tokens(connected_apps_held)} == {"access", "refresh"}

    def test_an_access_token_lives_an_hour_and_a_refresh_token_thirty_days(
            self, organizer, app_client, connected_apps_held):
        exchange(app_client, allowed_code(organizer))

        by_kind = {token["kind"]: token for token in _tokens(connected_apps_held)}
        lived = {kind: held["expires_at"] - connected_apps_held[0].documents[0]["created_at"]
                 for kind, held in by_kind.items()}
        assert timedelta(minutes=59) < lived["access"] <= timedelta(hours=1, seconds=5)
        assert timedelta(days=29, hours=23) < lived["refresh"] <= timedelta(days=30, seconds=5)

    def test_the_access_token_speaks_for_the_connection_for_an_hour(
            self, organizer, app_client, monkeypatch):
        body = exchange(app_client, allowed_code(organizer)).get_json()

        assert Store.check(body["access_token"])["user_id"] == "user-1"
        move_the_clock(monkeypatch, timedelta(minutes=59))
        assert Store.check(body["access_token"]) is not None
        move_the_clock(monkeypatch, timedelta(minutes=61))
        assert Store.check(body["access_token"]) is None

    @pytest.mark.parametrize("overrides", [
        {"code_verifier": "x" * 43},
        {"code_verifier": "short"},
        {"client_id": "https://other.example.test/client.json"},
        {"redirect_uri": "https://claude.example.test/other"},
        {"resource": "https://api.example.test/other"},
    ], ids=["verifier", "verifier-shape", "client", "redirect", "resource"])
    def test_each_mismatch_answers_invalid_grant(self, organizer, app_client, overrides):
        answer = exchange(app_client, allowed_code(organizer), **overrides)

        assert answer.status_code == 400
        assert answer.get_json()["error"] == "invalid_grant"
        assert answer.headers["Cache-Control"] == "no-store"

    def test_a_mismatch_does_not_spend_the_code(self, organizer, app_client):
        code = allowed_code(organizer)
        exchange(app_client, code, code_verifier="x" * 43)

        assert exchange(app_client, code).status_code == 200

    def test_an_unknown_code_answers_invalid_grant(self, app_client):
        answer = exchange(app_client, "no-such-code")

        assert answer.status_code == 400
        assert answer.get_json()["error"] == "invalid_grant"

    def test_an_expired_code_answers_invalid_grant(self, organizer, app_client, monkeypatch):
        code = allowed_code(organizer)
        move_the_clock(monkeypatch, timedelta(seconds=61))

        answer = exchange(app_client, code)

        assert answer.status_code == 400
        assert answer.get_json()["error"] == "invalid_grant"

    def test_a_code_given_late_in_its_request_lives_its_sixty_seconds(
            self, organizer, app_client, monkeypatch):
        request_id = ask()
        move_the_clock(monkeypatch, timedelta(minutes=9, seconds=50))
        organizer.post(f"/oauth/requests/{request_id}/allow", json={"changes": True})

        [request] = Consent.requests_collection.documents
        assert request["expires_at"] >= request["code_expires_at"]

    def test_an_account_no_longer_holding_the_login_id_gets_no_connection(
            self, organizer, app_client, connected_apps_held):
        code = allowed_code(organizer)
        [held] = UsersApi.users_collection.documents
        held["login_id"] = "login-2"

        answer = exchange(app_client, code)

        assert answer.status_code == 400
        assert answer.get_json()["error"] == "invalid_grant"
        assert _connections(connected_apps_held) == []
        assert _tokens(connected_apps_held) == []

    def test_a_deleted_account_gets_no_connection(
            self, organizer, app_client, connected_apps_held):
        code = allowed_code(organizer)
        UsersApi.users_collection.documents.clear()

        answer = exchange(app_client, code)

        assert answer.get_json()["error"] == "invalid_grant"
        assert _connections(connected_apps_held) == []

    def test_a_denied_request_has_no_code_to_exchange(self, organizer, app_client):
        request_id = ask()
        organizer.post(f"/oauth/requests/{request_id}/deny")

        assert exchange(app_client, "anything").get_json()["error"] == "invalid_grant"

    def test_a_used_code_answers_invalid_grant(self, organizer, app_client):
        code = allowed_code(organizer)
        assert exchange(app_client, code).status_code == 200

        answer = exchange(app_client, code)

        assert answer.status_code == 400
        assert answer.get_json()["error"] == "invalid_grant"

    def test_a_code_used_twice_ends_the_connection_it_made(
            self, organizer, app_client, connected_apps_held):
        code = allowed_code(organizer)
        body = exchange(app_client, code).get_json()
        assert Store.check(body["access_token"]) is not None

        exchange(app_client, code)

        assert Store.check(body["access_token"]) is None
        assert refresh(app_client, body["refresh_token"]).get_json()["error"] == "invalid_grant"
        assert _connections(connected_apps_held) == []
        assert _tokens(connected_apps_held) == []

    def test_a_disconnect_between_the_two_tokens_leaves_neither(
            self, organizer, app_client, connected_apps_held, monkeypatch):
        issued = Store._issue

        def issue_then_disconnect_after_the_access_token(connection_id, kind, scopes, lifetime):
            secret = issued(connection_id, kind, scopes, lifetime)
            if kind == Store.ACCESS:
                # The organizer's Disconnect lands between the exchange's two inserts: its delete
                # of the connection's tokens sees only the access token, and the refresh token is
                # issued after it.
                assert organizer.delete(f"/connected-apps/{connection_id}").status_code == 200
            return secret

        monkeypatch.setattr(Store, "_issue", issue_then_disconnect_after_the_access_token)

        answer = exchange(app_client, allowed_code(organizer))

        assert answer.status_code == 400
        assert answer.get_json()["error"] == "invalid_grant"
        assert _connections(connected_apps_held) == []
        assert _tokens(connected_apps_held) == []

    def test_a_missing_parameter_is_invalid_request(self, organizer, app_client):
        code = allowed_code(organizer)
        for name in ("code", "redirect_uri", "client_id", "code_verifier", "resource"):
            form = code_form(code)
            del form[name]
            answer = app_client.post("/oauth/token", data=form)

            assert answer.status_code == 400, name
            assert answer.get_json()["error"] == "invalid_request", name

    def test_another_grant_is_unsupported(self, app_client):
        answer = app_client.post("/oauth/token", data={"grant_type": "password"})

        assert answer.status_code == 400
        assert answer.get_json()["error"] == "unsupported_grant_type"

    def test_no_grant_is_invalid_request(self, app_client):
        answer = app_client.post("/oauth/token", data={"code": "x"})

        assert answer.get_json()["error"] == "invalid_request"

    def test_json_is_refused_whatever_it_holds(self, organizer, app_client):
        answer = app_client.post("/oauth/token", json=code_form(allowed_code(organizer)))

        assert answer.status_code == 400
        assert answer.get_json()["error"] == "invalid_request"

    def test_the_connector_off_is_404(self, organizer, app_client, monkeypatch):
        code = allowed_code(organizer)
        monkeypatch.delenv("API_URL")

        assert exchange(app_client, code).status_code == 404

    def test_the_calls_are_counted_per_caller(self, app_client, sign_in_attempts, monkeypatch):
        monkeypatch.setenv("API_URL", "https://api.example.test")
        limit = sign_in_limits.CONNECT_TOKEN_PER_CALLER
        answers = [app_client.post("/oauth/token", data={"grant_type": "x"}).status_code
                   for _ in range(limit.attempts + 1)]

        assert set(answers[:limit.attempts]) == {400}
        assert answers[-1] == 429


class TestRefreshing:
    def test_a_refresh_answers_a_new_pair(self, organizer, app_client):
        first = connect(organizer, app_client)

        answer = refresh(app_client, first["refresh_token"])

        assert answer.status_code == 200
        second = answer.get_json()
        assert answer.headers["Cache-Control"] == "no-store"
        assert second["access_token"] != first["access_token"]
        assert second["refresh_token"] != first["refresh_token"]
        assert second["scope"] == first["scope"]
        assert second["expires_in"] == 3600
        assert Store.check(second["access_token"]) is not None

    def test_the_old_access_token_lives_on_to_its_own_end(self, organizer, app_client):
        first = connect(organizer, app_client)
        refresh(app_client, first["refresh_token"])

        assert Store.check(first["access_token"]) is not None

    def test_a_scope_narrows_the_new_access_token_only(self, organizer, app_client):
        first = connect(organizer, app_client)

        narrowed = refresh(app_client, first["refresh_token"], scope="markets:read").get_json()

        assert narrowed["scope"] == "markets:read"
        assert Store.check(narrowed["access_token"])["scopes"] == ["markets:read"]
        again = refresh(app_client, narrowed["refresh_token"]).get_json()
        assert again["scope"] == " ".join(ALL_THREE)

    def test_a_scope_wider_than_the_connections_is_invalid_scope(self, organizer, app_client):
        first = connect(organizer, app_client, changes=False)

        answer = refresh(app_client, first["refresh_token"], scope="markets:read markets:write")

        assert answer.status_code == 400
        assert answer.get_json()["error"] == "invalid_scope"
        assert refresh(app_client, first["refresh_token"]).status_code == 200

    def test_a_resource_other_than_the_connections_is_invalid_target(self, organizer, app_client):
        first = connect(organizer, app_client)

        answer = refresh(app_client, first["refresh_token"], resource="https://api.example.test/x")

        assert answer.status_code == 400
        assert answer.get_json()["error"] == "invalid_target"

    def test_the_connections_resource_is_accepted(self, organizer, app_client):
        first = connect(organizer, app_client)

        assert refresh(app_client, first["refresh_token"], resource=RESOURCE).status_code == 200

    def test_a_rotated_token_presented_again_ends_the_connection(
            self, organizer, app_client, connected_apps_held):
        first = connect(organizer, app_client)
        second = refresh(app_client, first["refresh_token"]).get_json()

        replay = refresh(app_client, first["refresh_token"])

        assert replay.status_code == 400
        assert replay.get_json()["error"] == "invalid_grant"
        assert refresh(app_client, second["refresh_token"]).get_json()["error"] == "invalid_grant"
        assert Store.check(second["access_token"]) is None
        assert _connections(connected_apps_held) == []

    def test_a_replay_between_the_winners_two_tokens_leaves_neither(
            self, organizer, app_client, connected_apps_held, monkeypatch):
        first = connect(organizer, app_client)
        issued = Store._issue
        replays = []

        def issue_then_replay_after_the_access_token(connection_id, kind, scopes, lifetime):
            secret = issued(connection_id, kind, scopes, lifetime)
            if kind == Store.ACCESS:
                # The replay lands between the winner's two inserts: of the winner's pair, its
                # delete of the connection's tokens sees only the access token, and the refresh
                # token is issued after it.
                replays.append(refresh(app_client, first["refresh_token"]))
            return secret

        monkeypatch.setattr(Store, "_issue", issue_then_replay_after_the_access_token)

        won = refresh(app_client, first["refresh_token"])

        assert [(a.status_code, a.get_json()["error"]) for a in replays] == [(400, "invalid_grant")]
        assert won.status_code == 400
        assert won.get_json()["error"] == "invalid_grant"
        assert _connections(connected_apps_held) == []
        assert _tokens(connected_apps_held) == []

    def test_another_clients_refresh_token_is_invalid_grant(self, organizer, app_client):
        first = connect(organizer, app_client)

        answer = refresh(
            app_client, first["refresh_token"], client_id="https://other.example.test/c.json")

        assert answer.get_json()["error"] == "invalid_grant"
        assert refresh(app_client, first["refresh_token"]).status_code == 200

    def test_an_unknown_token_is_invalid_grant(self, app_client):
        assert refresh(app_client, "no-such-token").get_json()["error"] == "invalid_grant"

    def test_an_access_token_is_not_a_refresh_token(self, organizer, app_client):
        first = connect(organizer, app_client)

        assert refresh(app_client, first["access_token"]).get_json()["error"] == "invalid_grant"

    def test_a_refresh_past_thirty_days_is_invalid_grant(
            self, organizer, app_client, monkeypatch):
        first = connect(organizer, app_client)
        move_the_clock(monkeypatch, timedelta(days=30, minutes=1))

        answer = refresh(app_client, first["refresh_token"])

        assert answer.status_code == 400
        assert answer.get_json()["error"] == "invalid_grant"

    def test_a_connection_used_within_thirty_days_lives_on(
            self, organizer, app_client, monkeypatch, connected_apps_held):
        first = connect(organizer, app_client)
        move_the_clock(monkeypatch, timedelta(days=29))
        second = refresh(app_client, first["refresh_token"]).get_json()

        move_the_clock(monkeypatch, timedelta(days=58))

        assert refresh(app_client, second["refresh_token"]).status_code == 200

    def test_a_refresh_extends_the_connections_life(
            self, organizer, app_client, monkeypatch, connected_apps_held):
        first = connect(organizer, app_client)
        before = _connections(connected_apps_held)[0]["refresh_expires_at"]
        move_the_clock(monkeypatch, timedelta(days=10))

        refresh(app_client, first["refresh_token"])

        assert _connections(connected_apps_held)[0]["refresh_expires_at"] > before + timedelta(days=9)

    def test_a_missing_parameter_is_invalid_request(self, organizer, app_client):
        first = connect(organizer, app_client)

        for name in ("refresh_token", "client_id"):
            answer = app_client.post("/oauth/token", data={
                "grant_type": "refresh_token", "refresh_token": first["refresh_token"],
                "client_id": CLIENT_ID, name: ""})

            assert answer.get_json()["error"] == "invalid_request", name

    def test_a_connection_made_without_a_refresh_token_ends_with_its_access_token(
            self, organizer, app_client, connected_apps_held):
        code = allowed_code(organizer, scopes=["markets:read"])
        exchange(app_client, code)

        [connection] = _connections(connected_apps_held)
        assert connection["refresh_expires_at"] - connection["created_at"] <= timedelta(
            hours=1, seconds=5)


class TestRevoking:
    def _revoke(self, app_client, token, **extra):
        return app_client.post("/oauth/revoke", data={"token": token, **extra})

    def test_a_refresh_token_ends_its_connection(self, organizer, app_client, connected_apps_held):
        first = connect(organizer, app_client)

        answer = self._revoke(app_client, first["refresh_token"])

        assert answer.status_code == 200
        assert answer.get_json() == {}
        assert Store.check(first["access_token"]) is None
        assert _connections(connected_apps_held) == []
        assert _tokens(connected_apps_held) == []

    def test_an_access_token_ends_itself_only(self, organizer, app_client):
        first = connect(organizer, app_client)

        answer = self._revoke(app_client, first["access_token"])

        assert answer.status_code == 200
        assert Store.check(first["access_token"]) is None
        assert refresh(app_client, first["refresh_token"]).status_code == 200

    def test_an_unknown_token_answers_200_too(self, app_client):
        answer = self._revoke(app_client, "no-such-token")

        assert answer.status_code == 200
        assert answer.get_json() == {}

    def test_no_token_answers_200_too(self, app_client):
        assert app_client.post("/oauth/revoke", data={"other": "x"}).status_code == 200

    def test_a_token_revoked_twice_answers_200_both_times(self, organizer, app_client):
        first = connect(organizer, app_client)

        assert self._revoke(app_client, first["refresh_token"]).status_code == 200
        assert self._revoke(app_client, first["refresh_token"]).status_code == 200

    def test_another_clients_token_is_left_alone(self, organizer, app_client):
        first = connect(organizer, app_client)

        answer = self._revoke(
            app_client, first["refresh_token"], client_id="https://other.example.test/c.json")

        assert answer.status_code == 200
        assert Store.check(first["access_token"]) is not None

    def test_json_is_refused(self, app_client):
        assert app_client.post("/oauth/revoke", json={"token": "x"}).status_code == 400

    def test_the_connector_off_is_404(self, app_client, monkeypatch):
        monkeypatch.delenv("API_URL", raising=False)

        assert self._revoke(app_client, "x").status_code == 404
