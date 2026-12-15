"""What a connected app learns of Conventioner before it asks anything: the authorization server's
metadata (RFC 8414), the one variable that turns the connector on, and the boot's two refusals.

``API_URL`` is the back end's own public origin. Unset, the connector is off, as Discord is without
its values; set, it is the issuer, and ``<API_URL>/mcp`` is the protected resource a token is for.
The boot refuses a deployed ``API_URL`` that is not an ``https://`` origin, since
the issuer, every endpoint the metadata names and the resource the client asks for are built from it,
and a client that follows an ``http://`` one sends a code and a token in the clear.
"""
import logging

import pytest

from conftest import skip_without_real_dependencies
from test_email import A_REAL_KEY
from test_secret_key import A_REAL_SECRET

skip_without_real_dependencies()

from pymongo.errors import OperationFailure

import app as app_module
from connected_apps import client_documents as ClientDocuments
from connected_apps import consent as Consent
from utils.captcha import TURNSTILE_SECRET_KEY_VAR
from utils.cors import CORS_ALLOWED_ORIGINS_VAR
from utils.deployment import INSECURE_LOCAL_DEV_VAR, LOCAL_SWITCHES, PLATFORM_SIGNALS
from utils.email import FRONTEND_URL_VAR, FROM_EMAIL_VAR, RESEND_API_KEY_VAR
from utils.proxy import TRUSTED_PROXY_HOPS_VAR
from utils.secret_key import SECRET_KEY_VAR
from utils.session_storage import ON_DISK, SESSION_TYPE_VAR

API_URL_VAR = "API_URL"
OFF = {"error": "Connected apps are not set up on this Conventioner."}
METADATA_PATH = "/.well-known/oauth-authorization-server"


@pytest.fixture
def client(monkeypatch):
    for signal in PLATFORM_SIGNALS:
        monkeypatch.delenv(signal, raising=False)
    monkeypatch.setenv(INSECURE_LOCAL_DEV_VAR, "true")
    return app_module.app.test_client()


def _metadata(api_url):
    return {
        "issuer": api_url,
        "authorization_endpoint": f"{api_url}/oauth/authorize",
        "token_endpoint": f"{api_url}/oauth/token",
        "revocation_endpoint": f"{api_url}/oauth/revoke",
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "revocation_endpoint_auth_methods_supported": ["none"],
        "scopes_supported": ["markets:read", "markets:write", "offline_access"],
        "client_id_metadata_document_supported": True,
        "authorization_response_iss_parameter_supported": True,
    }


class TestTheMetadata:
    def test_it_answers_the_servers_endpoints_from_the_one_variable(self, client, monkeypatch):
        monkeypatch.setenv(API_URL_VAR, "https://api.example.test")

        answer = client.get(METADATA_PATH)

        assert answer.status_code == 200
        assert answer.get_json() == _metadata("https://api.example.test")

    def test_it_can_be_cached_for_five_minutes(self, client, monkeypatch):
        monkeypatch.setenv(API_URL_VAR, "https://api.example.test")

        assert client.get(METADATA_PATH).headers["Cache-Control"] == "public, max-age=300"

    def test_one_trailing_slash_is_dropped(self, client, monkeypatch):
        monkeypatch.setenv(API_URL_VAR, "https://api.example.test/")

        assert client.get(METADATA_PATH).get_json() == _metadata("https://api.example.test")

    def test_a_loopback_origin_with_a_port_is_taken_under_the_hatch(self, client, monkeypatch):
        monkeypatch.setenv(API_URL_VAR, "http://127.0.0.1:5001")

        assert client.get(METADATA_PATH).get_json() == _metadata("http://127.0.0.1:5001")

    @pytest.mark.parametrize("unset", [None, "", "   "], ids=["absent", "empty", "spaces"])
    def test_without_it_the_connector_is_off(self, client, monkeypatch, unset):
        if unset is None:
            monkeypatch.delenv(API_URL_VAR, raising=False)
        else:
            monkeypatch.setenv(API_URL_VAR, unset)

        answer = client.get(METADATA_PATH)

        assert answer.status_code == 404
        assert answer.get_json() == OFF

    def test_it_asks_for_nothing_and_needs_no_sign_in(self, client, monkeypatch):
        monkeypatch.setenv(API_URL_VAR, "https://api.example.test")

        assert client.get(METADATA_PATH, headers={"Origin": "https://client.example.test"}).status_code == 200


# What the boot refuses


@pytest.fixture
def deployment(monkeypatch):
    """A deployment that has been told everything else the check asks for, with no ``API_URL``."""
    for variable in (INSECURE_LOCAL_DEV_VAR, API_URL_VAR, *PLATFORM_SIGNALS, *LOCAL_SWITCHES):
        monkeypatch.delenv(variable, raising=False)
    monkeypatch.setenv(TURNSTILE_SECRET_KEY_VAR, "prod-secret")
    monkeypatch.setenv(RESEND_API_KEY_VAR, A_REAL_KEY)
    monkeypatch.setenv(SECRET_KEY_VAR, A_REAL_SECRET)
    monkeypatch.setenv(CORS_ALLOWED_ORIGINS_VAR, "https://app.example.com")
    monkeypatch.setenv(SESSION_TYPE_VAR, ON_DISK)
    monkeypatch.setenv(TRUSTED_PROXY_HOPS_VAR, "1")
    monkeypatch.setenv(FRONTEND_URL_VAR, "https://conventioner.io")
    monkeypatch.setenv(FROM_EMAIL_VAR, "registration@conventioner.io")


def _refusal() -> str:
    with pytest.raises(app_module.PublicEndpointDefenseError) as exc:
        app_module.check_public_endpoint_defenses()
    return str(exc.value)


class TestTheBootsRefusalsOfTheApiUrl:
    def test_a_deployment_without_it_boots_with_the_connector_off(self, deployment):
        app_module.check_public_endpoint_defenses()

    def test_a_deployment_with_an_https_origin_boots(self, deployment, monkeypatch):
        monkeypatch.setenv(API_URL_VAR, "https://api.conventioner.io")

        app_module.check_public_endpoint_defenses()

    def test_a_trailing_slash_boots(self, deployment, monkeypatch):
        monkeypatch.setenv(API_URL_VAR, "https://api.conventioner.io/")

        app_module.check_public_endpoint_defenses()

    @pytest.mark.parametrize("value", [
        "http://api.conventioner.io",
        "http://127.0.0.1:5001",
        "api.conventioner.io",
        "https://api.conventioner.io/api",
        "https://api.conventioner.io/mcp",
        "https://api.conventioner.io?x=1",
        "https://api.conventioner.io#top",
        "https://",
        "ftp://api.conventioner.io",
    ])
    def test_a_deployment_refuses_one_that_is_not_an_https_origin(self, deployment, monkeypatch, value):
        monkeypatch.setenv(API_URL_VAR, value)

        message = _refusal()

        assert "API_URL" in message
        assert repr(value) in message

    def test_the_refusal_comes_with_the_others_in_one_message(self, deployment, monkeypatch):
        monkeypatch.setenv(API_URL_VAR, "http://api.conventioner.io")
        monkeypatch.delenv(TURNSTILE_SECRET_KEY_VAR)

        message = _refusal()

        assert "API_URL" in message and TURNSTILE_SECRET_KEY_VAR in message

    def test_the_hatch_takes_a_loopback_http_origin_with_a_port(self, deployment, monkeypatch):
        monkeypatch.setenv(INSECURE_LOCAL_DEV_VAR, "true")
        for value in ("http://127.0.0.1:5001", "http://localhost:5001"):
            monkeypatch.setenv(API_URL_VAR, value)

            app_module.check_public_endpoint_defenses()

    @pytest.mark.parametrize("value", [
        "http://api.conventioner.io",
        "http://127.0.0.1",
        "http://127.0.0.1:5001/api",
        "http://192.168.0.7:5001",
    ])
    def test_the_hatch_takes_no_other_http_origin(self, deployment, monkeypatch, value):
        monkeypatch.setenv(INSECURE_LOCAL_DEV_VAR, "true")
        monkeypatch.setenv(API_URL_VAR, value)

        assert repr(value) in _refusal()


# What the boot builds


class Indexes:
    """A collection that records the indexes built on it, or refuses to build them."""

    def __init__(self, build_fails=False):
        self.built = []
        self.build_fails = build_fails

    def create_index(self, keys, **options):
        if self.build_fails:
            raise OperationFailure("fixture: the index cannot be built", code=85)
        self.built.append((keys, options))
        return options.get("name")


def test_the_boot_builds_the_expiry_index_of_the_client_documents(monkeypatch):
    collection = Indexes()
    monkeypatch.setattr(ClientDocuments, "documents_collection", collection)

    app_module.verify_connected_app_indexes()

    assert collection.built == [
        ([("expires_at", 1)], {"expireAfterSeconds": 0, "name": "client_document_ttl"}),
    ]


def test_the_boot_refuses_to_start_when_they_cannot_be_built(monkeypatch, caplog):
    monkeypatch.setattr(ClientDocuments, "documents_collection", Indexes(build_fails=True))

    with caplog.at_level(logging.CRITICAL), \
            pytest.raises(ClientDocuments.ClientDocumentIndexError) as refusal:
        app_module.verify_connected_app_indexes()

    [logged] = [r for r in caplog.records if r.levelno == logging.CRITICAL]
    assert logged.getMessage().startswith(
        "Refusing to start: Could not build the indexes on client_documents "
        "(OperationFailure, code 85)")
    assert refusal.value.__cause__ is None


def test_the_boot_builds_the_indexes_of_the_authorization_requests(monkeypatch):
    collection = Indexes()
    monkeypatch.setattr(ClientDocuments, "documents_collection", Indexes())
    monkeypatch.setattr(Consent, "requests_collection", collection)

    app_module.verify_connected_app_indexes()

    assert collection.built == [
        ([("expires_at", 1)], {"expireAfterSeconds": 0, "name": "connected_app_request_expires_at"}),
        ([("code_hash", 1)], {"name": "connected_app_request_code"}),
    ]


def test_the_boot_refuses_to_start_without_the_authorization_requests_index(monkeypatch, caplog):
    monkeypatch.setattr(ClientDocuments, "documents_collection", Indexes())
    monkeypatch.setattr(Consent, "requests_collection", Indexes(build_fails=True))

    with caplog.at_level(logging.CRITICAL), \
            pytest.raises(Consent.ConnectedAppRequestIndexError):
        app_module.verify_connected_app_indexes()

    [logged] = [r for r in caplog.records if r.levelno == logging.CRITICAL]
    assert logged.getMessage().startswith(
        "Refusing to start: Could not build the indexes on connected_app_requests "
        "(OperationFailure, code 85)")
