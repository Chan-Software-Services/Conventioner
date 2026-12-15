"""An organizer's answer to a connected app's request is taken once (T847, ticket 03).

The consent screen reads the request (``GET /oauth/requests/<id>``) and answers it (``allow`` or
``deny``). All three are signed in, and the two writes ride the request-origin check. An answer is
one conditional write from ``asked`` to ``allowed`` or ``denied``, so a double click, a replayed
request and a second tab cannot answer it twice; each of these, an expired request and an unknown id
answer the same "has ended" 404. Allowing grants ``markets:read`` always, ``markets:write`` only
when the app asked for it and the organizer left the box ticked, and ``offline_access`` when asked;
it stores the hash of a code that lives sixty seconds and answers the redirect the browser is sent
on to, carrying ``code``, ``state`` and the issuer beside the redirect's own query.
"""
import hashlib
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from urllib.parse import parse_qsl, urlsplit

import pytest

from conftest import sessions_load_through_get_user, skip_without_real_dependencies

skip_without_real_dependencies()

import app as app_module
import api.permissions as PermissionsApi
import api.users as UsersApi
from connected_apps import consent as Consent
from utils.deployment import INSECURE_LOCAL_DEV_VAR, PLATFORM_SIGNALS
from utils.email import FRONTEND_URL_VAR

API_URL = "https://api.example.test"
FRONTEND_URL = "https://app.example.test"
RESOURCE = f"{API_URL}/mcp"
REDIRECT = "https://claude.example.test/callback"
CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
EMAIL = "organizer@example.test"
ENDED = {"error": "This connection request has ended. Start again from the app."}
ALL_THREE = ["markets:read", "markets:write", "offline_access"]


def _account():
    return SimpleNamespace(
        id="user-1", email=EMAIL, login_id="login-1", sign_in=EMAIL, is_active=True,
        is_authenticated=True, is_anonymous=False, get_id=lambda: EMAIL)


@pytest.fixture
def organizer(monkeypatch):
    """The connector on, and an organizer of two organizations signed in."""
    for signal in PLATFORM_SIGNALS:
        monkeypatch.delenv(signal, raising=False)
    monkeypatch.setenv(INSECURE_LOCAL_DEV_VAR, "true")
    monkeypatch.setenv("API_URL", API_URL)
    monkeypatch.setenv(FRONTEND_URL_VAR, FRONTEND_URL)
    sessions_load_through_get_user(monkeypatch)
    monkeypatch.setattr(UsersApi, "get_user", lambda email: _account() if email == EMAIL else None)
    monkeypatch.setattr(
        PermissionsApi, "get_user_organizations",
        lambda email: [SimpleNamespace(name="Zebra Fairs"), SimpleNamespace(name="Apple Market")])
    monkeypatch.setattr(app_module.login_manager, "session_protection", None)
    client = app_module.app.test_client()
    with client.session_transaction() as session:
        session["_user_id"] = EMAIL
    return client


def _ask(**overrides):
    """A request the authorization endpoint kept: the id the browser is sent on with."""
    asked = {
        "client_id": "https://claude.example.test/client.json", "client_name": "Claude",
        "redirect_uri": REDIRECT, "code_challenge": CHALLENGE, "scopes": list(ALL_THREE),
        "state": "xyz", "resource": RESOURCE,
    }
    asked.update(overrides)
    return Consent.ask(**asked)


def _hash(secret):
    return hashlib.sha256(secret.encode()).hexdigest()


def _kept(connected_app_requests, request_id):
    [document] = [d for d in connected_app_requests.documents if d["_id"] == _hash(request_id)]
    return document


def _redirect_of(answer):
    assert answer.status_code == 200, answer.get_data(as_text=True)
    location = answer.get_json()["redirect"]
    parts = urlsplit(location)
    return f"{parts.scheme}://{parts.netloc}{parts.path}", dict(parse_qsl(parts.query))


class TestReadingTheRequest:
    def test_it_names_the_app_where_it_is_and_where_it_returns(self, organizer):
        request_id = _ask()

        answer = organizer.get(f"/oauth/requests/{request_id}")

        assert answer.status_code == 200
        body = answer.get_json()
        assert body["clientName"] == "Claude"
        assert body["clientHost"] == "claude.example.test"
        assert body["redirectHost"] == "claude.example.test"

    def test_the_hosts_are_the_clients_and_the_redirects_own(self, organizer):
        request_id = _ask(
            client_id="https://app.vendor.test/id.json", redirect_uri="https://callback.other.test/cb")

        body = organizer.get(f"/oauth/requests/{request_id}").get_json()

        assert body["clientHost"] == "app.vendor.test"
        assert body["redirectHost"] == "callback.other.test"

    def test_a_loopback_redirect_names_its_host_and_port(self, organizer):
        request_id = _ask(redirect_uri="http://127.0.0.1:54321/cb")

        assert organizer.get(f"/oauth/requests/{request_id}").get_json()["redirectHost"] == (
            "127.0.0.1:54321")

    def test_it_says_whether_the_app_asks_to_change(self, organizer):
        asking = _ask(scopes=["markets:read", "markets:write"])
        reading = _ask(scopes=["markets:read", "offline_access"])

        assert organizer.get(f"/oauth/requests/{asking}").get_json()["asksToChange"] is True
        assert organizer.get(f"/oauth/requests/{reading}").get_json()["asksToChange"] is False

    def test_it_lists_the_organizations_the_organizer_acts_in_sorted(self, organizer):
        body = organizer.get(f"/oauth/requests/{_ask()}").get_json()

        assert body["organizations"] == ["Apple Market", "Zebra Fairs"]

    def test_it_gives_nothing_more(self, organizer):
        body = organizer.get(f"/oauth/requests/{_ask()}").get_json()

        assert set(body) == {
            "clientName", "clientHost", "redirectHost", "asksToChange", "organizations"}

    def test_reading_it_does_not_answer_it(self, organizer, connected_app_requests):
        request_id = _ask()

        organizer.get(f"/oauth/requests/{request_id}")
        organizer.get(f"/oauth/requests/{request_id}")

        assert _kept(connected_app_requests, request_id)["status"] == "asked"

    def test_an_unknown_id_has_ended(self, organizer):
        answer = organizer.get("/oauth/requests/nothing-like-it")

        assert answer.status_code == 404
        assert answer.get_json() == ENDED

    def test_an_expired_request_has_ended(self, organizer, connected_app_requests):
        request_id = _ask()
        _kept_document = _kept(connected_app_requests, request_id)
        _kept_document["expires_at"] = datetime.now(timezone.utc) - timedelta(seconds=1)

        answer = organizer.get(f"/oauth/requests/{request_id}")

        assert answer.status_code == 404
        assert answer.get_json() == ENDED

    def test_an_answered_request_has_ended(self, organizer):
        request_id = _ask()
        organizer.post(f"/oauth/requests/{request_id}/deny")

        answer = organizer.get(f"/oauth/requests/{request_id}")

        assert answer.status_code == 404
        assert answer.get_json() == ENDED

    def test_the_connector_off_is_404_with_its_own_sentence(self, organizer, monkeypatch):
        request_id = _ask()
        monkeypatch.delenv("API_URL")

        answer = organizer.get(f"/oauth/requests/{request_id}")

        assert answer.status_code == 404
        assert answer.get_json() == {"error": "Connected apps are not set up on this Conventioner."}


class TestAllowing:
    def test_with_changes_it_grants_what_the_app_asked(self, organizer, connected_app_requests):
        request_id = _ask()

        organizer.post(f"/oauth/requests/{request_id}/allow", json={"changes": True})

        assert _kept(connected_app_requests, request_id)["granted_scopes"] == ALL_THREE

    def test_without_changes_it_grants_read_and_the_refresh(
            self, organizer, connected_app_requests):
        request_id = _ask()

        organizer.post(f"/oauth/requests/{request_id}/allow", json={"changes": False})

        assert _kept(connected_app_requests, request_id)["granted_scopes"] == [
            "markets:read", "offline_access"]

    def test_write_is_never_granted_when_the_app_did_not_ask(
            self, organizer, connected_app_requests):
        request_id = _ask(scopes=["markets:read"])

        organizer.post(f"/oauth/requests/{request_id}/allow", json={"changes": True})

        assert _kept(connected_app_requests, request_id)["granted_scopes"] == ["markets:read"]

    def test_the_refresh_is_never_granted_when_the_app_did_not_ask(
            self, organizer, connected_app_requests):
        request_id = _ask(scopes=["markets:read", "markets:write"])

        organizer.post(f"/oauth/requests/{request_id}/allow", json={"changes": True})

        assert _kept(connected_app_requests, request_id)["granted_scopes"] == [
            "markets:read", "markets:write"]

    def test_a_body_without_changes_is_without_changes(self, organizer, connected_app_requests):
        request_id = _ask()

        organizer.post(f"/oauth/requests/{request_id}/allow", json={})

        assert "markets:write" not in _kept(connected_app_requests, request_id)["granted_scopes"]

    @pytest.mark.parametrize("changes", ["true", 1, "yes", None, [True]])
    def test_only_a_true_boolean_allows_changes(self, organizer, connected_app_requests, changes):
        request_id = _ask()

        organizer.post(f"/oauth/requests/{request_id}/allow", json={"changes": changes})

        assert "markets:write" not in _kept(connected_app_requests, request_id)["granted_scopes"]

    def test_no_body_at_all_is_without_changes(self, organizer, connected_app_requests):
        request_id = _ask()

        answer = organizer.post(f"/oauth/requests/{request_id}/allow")

        assert answer.status_code == 200
        assert "markets:write" not in _kept(connected_app_requests, request_id)["granted_scopes"]

    def test_it_answers_the_redirect_with_a_code_the_state_and_the_issuer(self, organizer):
        request_id = _ask()

        base, query = _redirect_of(
            organizer.post(f"/oauth/requests/{request_id}/allow", json={"changes": True}))

        assert base == REDIRECT
        assert set(query) == {"code", "state", "iss"}
        assert query["state"] == "xyz"
        assert query["iss"] == API_URL
        assert len(query["code"]) >= 43

    def test_the_redirects_own_query_is_kept(self, organizer):
        request_id = _ask(redirect_uri=f"{REDIRECT}?tab=1")

        _, query = _redirect_of(
            organizer.post(f"/oauth/requests/{request_id}/allow", json={"changes": True}))

        assert query["tab"] == "1"
        assert {"code", "state", "iss"} <= set(query)

    def test_state_is_left_out_when_the_app_sent_none(self, organizer):
        request_id = _ask(state=None)

        _, query = _redirect_of(
            organizer.post(f"/oauth/requests/{request_id}/allow", json={"changes": True}))

        assert "state" not in query

    def test_a_state_with_reserved_characters_is_encoded_and_comes_back_whole(self, organizer):
        request_id = _ask(state="a b&c=d#e")

        _, query = _redirect_of(
            organizer.post(f"/oauth/requests/{request_id}/allow", json={"changes": True}))

        assert query["state"] == "a b&c=d#e"

    def test_it_keeps_the_hash_of_the_code_and_never_the_code(
            self, organizer, connected_app_requests):
        request_id = _ask()

        _, query = _redirect_of(
            organizer.post(f"/oauth/requests/{request_id}/allow", json={"changes": True}))

        kept = _kept(connected_app_requests, request_id)
        assert kept["code_hash"] == _hash(query["code"])
        assert query["code"] not in str(kept)

    def test_the_code_lives_sixty_seconds(self, organizer, connected_app_requests):
        request_id = _ask()
        before = datetime.now(timezone.utc)

        organizer.post(f"/oauth/requests/{request_id}/allow", json={"changes": True})

        kept = _kept(connected_app_requests, request_id)
        after = datetime.now(timezone.utc)
        assert before + timedelta(seconds=60) <= kept["code_expires_at"] <= (
            after + timedelta(seconds=60))

    def test_the_request_remembers_who_allowed_it_and_the_sign_in_they_used(
            self, organizer, connected_app_requests):
        request_id = _ask()

        organizer.post(f"/oauth/requests/{request_id}/allow", json={"changes": True})

        kept = _kept(connected_app_requests, request_id)
        assert kept["status"] == "allowed"
        assert kept["user_id"] == "user-1"
        assert kept["login_id"] == "login-1"

    def test_each_code_is_its_own(self, organizer):
        codes = {
            _redirect_of(organizer.post(
                f"/oauth/requests/{_ask()}/allow", json={"changes": True}))[1]["code"]
            for _ in range(5)}

        assert len(codes) == 5


class TestDenying:
    def test_it_answers_access_denied_to_the_redirect(self, organizer):
        request_id = _ask()

        base, query = _redirect_of(organizer.post(f"/oauth/requests/{request_id}/deny"))

        assert base == REDIRECT
        assert query["error"] == "access_denied"
        assert query["error_description"]
        assert query["state"] == "xyz"
        assert query["iss"] == API_URL
        assert "code" not in query

    def test_state_is_left_out_when_the_app_sent_none(self, organizer):
        request_id = _ask(state=None)

        _, query = _redirect_of(organizer.post(f"/oauth/requests/{request_id}/deny"))

        assert "state" not in query

    def test_the_redirects_own_query_is_kept(self, organizer):
        request_id = _ask(redirect_uri=f"{REDIRECT}?tab=1")

        _, query = _redirect_of(organizer.post(f"/oauth/requests/{request_id}/deny"))

        assert query["tab"] == "1"

    def test_it_ends_the_request_and_grants_nothing(self, organizer, connected_app_requests):
        request_id = _ask()

        organizer.post(f"/oauth/requests/{request_id}/deny")

        kept = _kept(connected_app_requests, request_id)
        assert kept["status"] == "denied"
        assert kept["code_hash"] is None
        assert kept["user_id"] is None


class TestAnAnswerIsGivenOnce:
    @pytest.mark.parametrize("first,second", [
        ("allow", "allow"), ("allow", "deny"), ("deny", "allow"), ("deny", "deny"),
    ])
    def test_a_second_answer_has_ended_and_changes_nothing(
            self, organizer, connected_app_requests, first, second):
        request_id = _ask()
        organizer.post(f"/oauth/requests/{request_id}/{first}", json={"changes": True})
        kept = dict(_kept(connected_app_requests, request_id))

        answer = organizer.post(f"/oauth/requests/{request_id}/{second}", json={"changes": True})

        assert answer.status_code == 404
        assert answer.get_json() == ENDED
        assert _kept(connected_app_requests, request_id) == kept

    @pytest.mark.parametrize("route", ["allow", "deny"])
    def test_an_expired_request_has_ended(self, organizer, connected_app_requests, route):
        request_id = _ask()
        _kept(connected_app_requests, request_id)["expires_at"] = (
            datetime.now(timezone.utc) - timedelta(seconds=1))

        answer = organizer.post(f"/oauth/requests/{request_id}/{route}", json={"changes": True})

        assert answer.status_code == 404
        assert answer.get_json() == ENDED
        assert _kept(connected_app_requests, request_id)["status"] == "asked"

    @pytest.mark.parametrize("route", ["allow", "deny"])
    def test_an_unknown_id_has_ended(self, organizer, route):
        answer = organizer.post(f"/oauth/requests/nothing-like-it/{route}", json={"changes": True})

        assert answer.status_code == 404
        assert answer.get_json() == ENDED

    def test_the_stored_hash_is_not_an_id_that_answers(self, organizer):
        request_id = _ask()

        answer = organizer.post(f"/oauth/requests/{_hash(request_id)}/allow", json={})

        assert answer.status_code == 404

    def test_a_concurrent_second_answer_loses_the_one_conditional_write(
            self, organizer, connected_app_requests, monkeypatch):
        """The other answer lands between this one's read and its write: this one writes nothing."""
        request_id = _ask()
        write = connected_app_requests.find_one_and_update
        once = []

        def another_tab_answers_first(query, update, **options):
            if not once:
                once.append(True)
                write(query, {"$set": {"status": "denied"}})
            return write(query, update, **options)

        monkeypatch.setattr(connected_app_requests, "find_one_and_update", another_tab_answers_first)

        answer = organizer.post(f"/oauth/requests/{request_id}/allow", json={"changes": True})

        assert answer.status_code == 404
        kept = _kept(connected_app_requests, request_id)
        assert kept["status"] == "denied"
        assert kept["code_hash"] is None


class TestSignedOut:
    @pytest.fixture
    def stranger(self, organizer):
        return app_module.app.test_client()

    def test_reading_is_401(self, organizer, stranger):
        assert stranger.get(f"/oauth/requests/{_ask()}").status_code == 401

    @pytest.mark.parametrize("route", ["allow", "deny"])
    def test_answering_is_401_and_answers_nothing(
            self, organizer, stranger, connected_app_requests, route):
        request_id = _ask()

        answer = stranger.post(f"/oauth/requests/{request_id}/{route}", json={"changes": True})

        assert answer.status_code == 401
        assert _kept(connected_app_requests, request_id)["status"] == "asked"


class TestACrossSiteWrite:
    FROM_ANOTHER_SITE = {"Origin": "https://other.example", "Sec-Fetch-Site": "cross-site"}

    @pytest.mark.parametrize("route", ["allow", "deny"])
    def test_it_is_refused_by_the_origin_check_and_answers_nothing(
            self, organizer, connected_app_requests, route):
        request_id = _ask()

        answer = organizer.post(
            f"/oauth/requests/{request_id}/{route}", json={"changes": True},
            headers=self.FROM_ANOTHER_SITE)

        assert answer.status_code == 403
        assert _kept(connected_app_requests, request_id)["status"] == "asked"

    def test_a_cross_site_read_is_not_a_write_and_is_let_through(self, organizer):
        request_id = _ask()

        answer = organizer.get(f"/oauth/requests/{request_id}", headers=self.FROM_ANOTHER_SITE)

        assert answer.status_code == 200
