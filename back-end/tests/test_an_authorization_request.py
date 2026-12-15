"""What a connected app's authorization request becomes (T847, ticket 03).

``GET /oauth/authorize`` is where an app sends the organizer's browser. It is public: the client is
named by an address and trusted by nothing it says. A request whose client document cannot be read,
or whose ``redirect_uri`` the document did not register, never goes to the redirect, since an
address that is not the client's must never be sent a browser; it goes to the front end's own
``/connect/refused``. Every later fault goes back to the (now trusted) redirect as an OAuth error
that carries ``state`` and the issuer (RFC 9207). A good request is kept, under the hash of the id
the browser is sent on with, for ten minutes.
"""
import hashlib
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qsl, urlsplit

import pytest

from conftest import skip_without_real_dependencies

skip_without_real_dependencies()

import app as app_module
import sign_in_limits
from connected_apps import client_documents as ClientDocuments
from connected_apps import consent as Consent
from utils.deployment import INSECURE_LOCAL_DEV_VAR, PLATFORM_SIGNALS
from utils.email import FRONTEND_URL_VAR

API_URL = "https://api.example.test"
FRONTEND_URL = "https://app.example.test"
RESOURCE = f"{API_URL}/mcp"
CLIENT_ID = "https://claude.example.test/client.json"
REDIRECT = "https://claude.example.test/callback"
CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
OFF = {"error": "Connected apps are not set up on this Conventioner."}


@pytest.fixture
def connector(monkeypatch, client_documents_cache):
    """A Conventioner whose connector is on, and an app that registered ``REDIRECT``."""
    for signal in PLATFORM_SIGNALS:
        monkeypatch.delenv(signal, raising=False)
    monkeypatch.setenv(INSECURE_LOCAL_DEV_VAR, "true")
    monkeypatch.setenv("API_URL", API_URL)
    monkeypatch.setenv(FRONTEND_URL_VAR, FRONTEND_URL)
    client_documents_cache.documents.append({
        "_id": CLIENT_ID,
        "document": {"client_id": CLIENT_ID, "client_name": "Claude",
                     "redirect_uris": [REDIRECT, "http://127.0.0.1/cb"]},
        "expires_at": datetime.now(timezone.utc) + timedelta(hours=1),
    })
    return app_module.app.test_client()


def _asking(**overrides):
    query = {
        "response_type": "code", "client_id": CLIENT_ID, "redirect_uri": REDIRECT,
        "code_challenge": CHALLENGE, "code_challenge_method": "S256", "resource": RESOURCE,
        "state": "xyz", "scope": "markets:read markets:write offline_access",
    }
    query.update(overrides)
    return {key: value for key, value in query.items() if value is not None}


def _where(answer):
    """The address a 302 sends to: its path and query, and the origin as a prefix."""
    assert answer.status_code == 302, answer.get_data(as_text=True)
    return answer.headers["Location"]


def _query_of(location):
    return dict(parse_qsl(urlsplit(location).query))


class TestTheConnectorIsOff:
    def test_it_answers_404_and_the_off_sentence(self, monkeypatch, connected_app_requests):
        monkeypatch.setenv(INSECURE_LOCAL_DEV_VAR, "true")
        monkeypatch.delenv("API_URL", raising=False)

        answer = app_module.app.test_client().get("/oauth/authorize", query_string=_asking())

        assert answer.status_code == 404
        assert answer.get_json() == OFF
        assert connected_app_requests.documents == []


class TestAnAppThatCannotBeTrusted:
    def test_a_refused_client_document_goes_to_the_refused_page_not_the_client(
            self, connector, connected_app_requests, monkeypatch):
        def refuse(client_id):
            raise ClientDocuments.ClientDocumentRefused("The client did not answer.")

        monkeypatch.setattr(ClientDocuments, "read", refuse)

        answer = connector.get("/oauth/authorize", query_string=_asking())

        assert _where(answer) == f"{FRONTEND_URL}/connect/refused?reason=client"
        assert connected_app_requests.documents == []

    def test_a_client_id_that_is_no_address_goes_to_the_refused_page(
            self, connector, connected_app_requests):
        answer = connector.get("/oauth/authorize", query_string=_asking(client_id="not an address"))

        assert _where(answer) == f"{FRONTEND_URL}/connect/refused?reason=client"

    def test_a_missing_client_id_goes_to_the_refused_page(self, connector, connected_app_requests):
        answer = connector.get("/oauth/authorize", query_string=_asking(client_id=None))

        assert _where(answer) == f"{FRONTEND_URL}/connect/refused?reason=client"

    @pytest.mark.parametrize("redirect_uri", [
        None, "", "https://evil.example.test/callback", f"{REDIRECT}/", f"{REDIRECT}?x=1",
        "http://claude.example.test/callback", "http://127.0.0.1/other",
        "http://localhost/cb",
    ])
    def test_a_redirect_the_document_did_not_register_goes_to_the_refused_page(
            self, connector, connected_app_requests, redirect_uri):
        answer = connector.get("/oauth/authorize", query_string=_asking(redirect_uri=redirect_uri))

        location = _where(answer)
        assert location == f"{FRONTEND_URL}/connect/refused?reason=redirect"
        assert connected_app_requests.documents == []

    def test_neither_refusal_is_ever_sent_to_the_clients_redirect(self, connector):
        answer = connector.get(
            "/oauth/authorize", query_string=_asking(redirect_uri="https://evil.example.test/cb"))

        assert "evil.example.test" not in _where(answer)


class TestALoopbackRedirect:
    """A registered ``http`` loopback address may be asked at any port (RFC 8252)."""

    @pytest.mark.parametrize("asked", [
        "http://127.0.0.1/cb", "http://127.0.0.1:54321/cb", "http://127.0.0.1:1/cb",
    ])
    def test_any_port_matches_the_registered_loopback_address(self, connector, asked):
        answer = connector.get("/oauth/authorize", query_string=_asking(redirect_uri=asked))

        assert _where(answer).startswith(f"{FRONTEND_URL}/connect/")
        assert "refused" not in _where(answer)

    @pytest.mark.parametrize("asked", [
        "http://127.0.0.1:54321/other", "http://127.0.0.1:54321/cb?x=1",
        "https://127.0.0.1:54321/cb", "http://127.0.0.2:54321/cb",
        "http://localhost:54321/cb",
    ])
    def test_the_path_the_query_the_scheme_and_the_host_must_still_match(self, connector, asked):
        answer = connector.get("/oauth/authorize", query_string=_asking(redirect_uri=asked))

        assert _where(answer) == f"{FRONTEND_URL}/connect/refused?reason=redirect"

    def test_a_registered_address_that_is_not_loopback_is_matched_exactly(
            self, connector, client_documents_cache):
        client_documents_cache.documents[0]["document"]["redirect_uris"] = [
            "http://example.test/cb"]

        answer = connector.get(
            "/oauth/authorize", query_string=_asking(redirect_uri="http://example.test:81/cb"))

        assert _where(answer) == f"{FRONTEND_URL}/connect/refused?reason=redirect"


class TestALaterFaultGoesBackToTheRedirect:
    def _error(self, answer):
        location = _where(answer)
        assert location.startswith(f"{REDIRECT}?")
        return _query_of(location)

    def test_a_response_type_but_code_is_unsupported(self, connector, connected_app_requests):
        query = self._error(connector.get(
            "/oauth/authorize", query_string=_asking(response_type="token")))

        assert query["error"] == "unsupported_response_type"
        assert query["error_description"]
        assert query["state"] == "xyz"
        assert query["iss"] == API_URL
        assert connected_app_requests.documents == []

    @pytest.mark.parametrize("fault", [
        {"code_challenge": None},
        {"code_challenge": ""},
        {"code_challenge": "short"},
        {"code_challenge": "a" * 129},
        {"code_challenge": "a" * 42 + "+"},
        {"code_challenge_method": "plain"},
        {"code_challenge_method": None},
        {"resource": None},
    ])
    def test_a_missing_or_weak_challenge_or_no_resource_is_an_invalid_request(
            self, connector, connected_app_requests, fault):
        query = self._error(connector.get("/oauth/authorize", query_string=_asking(**fault)))

        assert query["error"] == "invalid_request"
        assert query["error_description"]
        assert query["state"] == "xyz"
        assert query["iss"] == API_URL
        assert connected_app_requests.documents == []

    @pytest.mark.parametrize("resource", [
        f"{API_URL}/other", f"{API_URL}/mcp/", "https://other.example.test/mcp", API_URL,
    ])
    def test_a_resource_that_is_not_this_servers_is_an_invalid_target(
            self, connector, connected_app_requests, resource):
        query = self._error(connector.get(
            "/oauth/authorize", query_string=_asking(resource=resource)))

        assert query["error"] == "invalid_target"
        assert query["state"] == "xyz"
        assert query["iss"] == API_URL
        assert connected_app_requests.documents == []

    def test_state_is_left_out_when_the_app_sent_none(self, connector):
        query = self._error(connector.get(
            "/oauth/authorize", query_string=_asking(response_type="token", state=None)))

        assert "state" not in query
        assert query["iss"] == API_URL

    def test_the_redirects_own_query_is_kept(self, connector, client_documents_cache):
        client_documents_cache.documents[0]["document"]["redirect_uris"] = [f"{REDIRECT}?tab=1"]

        location = _where(connector.get("/oauth/authorize", query_string=_asking(
            redirect_uri=f"{REDIRECT}?tab=1", response_type="token")))

        query = _query_of(location)
        assert query["tab"] == "1"
        assert query["error"] == "unsupported_response_type"

    def test_the_description_never_repeats_what_the_app_sent(self, connector):
        query = self._error(connector.get("/oauth/authorize", query_string=_asking(
            response_type="<script>alert(1)</script>")))

        assert "script" not in query["error_description"]


class TestAGoodRequest:
    def _asked(self, connector, **overrides):
        answer = connector.get("/oauth/authorize", query_string=_asking(**overrides))
        location = _where(answer)
        prefix = f"{FRONTEND_URL}/connect/"
        assert location.startswith(prefix), location
        return location[len(prefix):]

    def test_it_is_kept_under_the_hash_of_the_id_the_browser_is_sent_on_with(
            self, connector, connected_app_requests):
        request_id = self._asked(connector)

        [kept] = connected_app_requests.documents
        assert kept["_id"] == hashlib.sha256(request_id.encode()).hexdigest()
        assert len(request_id) >= 43
        assert request_id not in str(kept)

    def test_it_holds_what_the_screen_and_the_code_need(self, connector, connected_app_requests):
        self._asked(connector)

        [kept] = connected_app_requests.documents
        assert kept["client_id"] == CLIENT_ID
        assert kept["client_name"] == "Claude"
        assert kept["redirect_uri"] == REDIRECT
        assert kept["code_challenge"] == CHALLENGE
        assert kept["scopes"] == ["markets:read", "markets:write", "offline_access"]
        assert kept["state"] == "xyz"
        assert kept["resource"] == RESOURCE
        assert kept["status"] == "asked"
        assert kept["user_id"] is None
        assert kept["code_hash"] is None

    def test_it_lives_ten_minutes(self, connector, connected_app_requests):
        before = datetime.now(timezone.utc)
        self._asked(connector)
        after = datetime.now(timezone.utc)

        [kept] = connected_app_requests.documents
        assert before <= kept["created_at"] <= after
        assert kept["expires_at"] - kept["created_at"] == timedelta(minutes=10)

    def test_every_request_gets_an_id_of_its_own(self, connector, connected_app_requests):
        assert self._asked(connector) != self._asked(connector)
        assert len(connected_app_requests.documents) == 2

    def test_a_loopback_request_keeps_the_port_it_asked(self, connector, connected_app_requests):
        self._asked(connector, redirect_uri="http://127.0.0.1:54321/cb")

        [kept] = connected_app_requests.documents
        assert kept["redirect_uri"] == "http://127.0.0.1:54321/cb"

    def test_an_app_that_sent_no_state_is_kept_without_one(self, connector, connected_app_requests):
        self._asked(connector, state=None)

        [kept] = connected_app_requests.documents
        assert kept["state"] is None


class TestTheScopesAsked:
    def _kept_scopes(self, connector, connected_app_requests, **overrides):
        connector.get("/oauth/authorize", query_string=_asking(**overrides))
        [kept] = connected_app_requests.documents
        return kept["scopes"]

    def test_none_asked_is_all_three(self, connector, connected_app_requests):
        assert self._kept_scopes(connector, connected_app_requests, scope=None) == [
            "markets:read", "markets:write", "offline_access"]

    def test_an_empty_scope_asks_for_none_and_is_all_three(self, connector, connected_app_requests):
        assert self._kept_scopes(connector, connected_app_requests, scope="") == [
            "markets:read", "markets:write", "offline_access"]

    def test_an_unknown_scope_is_ignored(self, connector, connected_app_requests):
        assert self._kept_scopes(
            connector, connected_app_requests, scope="markets:read nonsense admin") == ["markets:read"]

    def test_read_is_added_when_the_known_scopes_lack_it(self, connector, connected_app_requests):
        assert self._kept_scopes(connector, connected_app_requests, scope="offline_access") == [
            "markets:read", "offline_access"]

    def test_write_alone_gains_read(self, connector, connected_app_requests):
        assert self._kept_scopes(connector, connected_app_requests, scope="markets:write") == [
            "markets:read", "markets:write"]

    def test_only_unknown_scopes_ask_for_read_alone(self, connector, connected_app_requests):
        assert self._kept_scopes(connector, connected_app_requests, scope="nonsense") == ["markets:read"]

    def test_a_repeated_scope_is_kept_once_in_the_servers_order(self, connector, connected_app_requests):
        assert self._kept_scopes(
            connector, connected_app_requests, scope="offline_access markets:read markets:read") == [
            "markets:read", "offline_access"]


class TestTheCallerLimit:
    def test_the_sixty_first_request_in_a_window_is_a_429_with_retry_after(
            self, connector, connected_app_requests):
        for _ in range(60):
            assert connector.get("/oauth/authorize", query_string=_asking()).status_code == 302

        answer = connector.get("/oauth/authorize", query_string=_asking())

        assert answer.status_code == 429
        assert int(answer.headers["Retry-After"]) > 0
        assert "minute" in answer.get_json()["error"]
        assert len(connected_app_requests.documents) == 60

    def test_the_limit_is_the_callers_own_and_sixty_in_a_quarter_hour(self):
        limit = sign_in_limits.CONNECT_AUTHORIZE_PER_CALLER

        assert limit.name == "connect:authorize:caller"
        assert limit.attempts == 60
        assert limit.window == timedelta(minutes=15)
        assert limit in sign_in_limits.LIMITS

    def test_an_off_connector_counts_nothing(self, monkeypatch, sign_in_attempts):
        monkeypatch.setenv(INSECURE_LOCAL_DEV_VAR, "true")
        monkeypatch.delenv("API_URL", raising=False)

        app_module.app.test_client().get("/oauth/authorize", query_string=_asking())

        assert sign_in_attempts.docs == {}
