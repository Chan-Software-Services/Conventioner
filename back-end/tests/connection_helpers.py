"""What the connected-app tests share: an organizer signed in, an app's request they allowed, and the
tokens an app got for it (T847)."""
from datetime import timedelta
from types import SimpleNamespace
from urllib.parse import parse_qsl, urlsplit

import pytest

from conftest import FakeApplicationsCollection, sessions_load_through_get_user

import app as app_module
import api.permissions as PermissionsApi
import api.users as UsersApi
from connected_apps import consent as Consent
from connected_apps import store as Store
from utils.deployment import INSECURE_LOCAL_DEV_VAR, PLATFORM_SIGNALS
from utils.email import FRONTEND_URL_VAR

API_URL = "https://api.example.test"
FRONTEND_URL = "https://app.example.test"
RESOURCE = f"{API_URL}/mcp"
CLIENT_ID = "https://claude.example.test/client.json"
REDIRECT = "https://claude.example.test/callback"
VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
EMAIL = "organizer@example.test"
ALL_THREE = ["markets:read", "markets:write", "offline_access"]


def account(email=EMAIL, user_id="user-1", login_id="login-1"):
    return SimpleNamespace(
        id=user_id, email=email, login_id=login_id, sign_in=email, is_active=True,
        is_authenticated=True, is_anonymous=False, get_id=lambda: email)


def organizer_fixture(monkeypatch, accounts):
    """The connector on, and one client per account in ``accounts`` ({email: account}); returns a
    function that makes a client signed in as an email."""
    for signal in PLATFORM_SIGNALS:
        monkeypatch.delenv(signal, raising=False)
    monkeypatch.setenv(INSECURE_LOCAL_DEV_VAR, "true")
    monkeypatch.setenv("API_URL", API_URL)
    monkeypatch.setenv(FRONTEND_URL_VAR, FRONTEND_URL)
    sessions_load_through_get_user(monkeypatch)
    monkeypatch.setattr(UsersApi, "get_user", lambda email: accounts.get(email))
    monkeypatch.setattr(PermissionsApi, "get_user_organizations", lambda email: [])
    monkeypatch.setattr(app_module.login_manager, "session_protection", None)
    # The connector asks the users collection which login id an account holds now.
    users = FakeApplicationsCollection()
    for held in accounts.values():
        users.documents.append({
            "id": held.id, "email": held.email, "login_id": held.login_id,
            "password": "fixture-password-hash", "email_verified": True})
    monkeypatch.setattr(UsersApi, "users_collection", users)

    def signed_in_as(email):
        client = app_module.app.test_client()
        with client.session_transaction() as held:
            held["_user_id"] = email
        return client

    signed_in_as.users = users
    return signed_in_as


def ask(**overrides):
    """A request the authorization endpoint kept: its id."""
    asked = {
        "client_id": CLIENT_ID, "client_name": "Claude", "redirect_uri": REDIRECT,
        "code_challenge": Consent.challenge_of(VERIFIER), "scopes": list(ALL_THREE),
        "state": "xyz", "resource": RESOURCE,
    }
    asked.update(overrides)
    return Consent.ask(**asked)


def allowed_code(browser, changes=True, **asked):
    """The organizer allows a new request; the code the app is sent back with."""
    request_id = ask(**asked)
    answer = browser.post(f"/oauth/requests/{request_id}/allow", json={"changes": changes})
    assert answer.status_code == 200, answer.get_data(as_text=True)
    return dict(parse_qsl(urlsplit(answer.get_json()["redirect"]).query))["code"]


def code_form(code, **overrides):
    form = {
        "grant_type": "authorization_code", "code": code, "client_id": CLIENT_ID,
        "redirect_uri": REDIRECT, "code_verifier": VERIFIER, "resource": RESOURCE,
    }
    form.update(overrides)
    return {name: value for name, value in form.items() if value is not None}


def exchange(app_client, code, **overrides):
    return app_client.post("/oauth/token", data=code_form(code, **overrides))


def refresh(app_client, refresh_token, **overrides):
    form = {"grant_type": "refresh_token", "refresh_token": refresh_token, "client_id": CLIENT_ID}
    form.update(overrides)
    return app_client.post("/oauth/token", data={n: v for n, v in form.items() if v is not None})


def connect(browser, app_client, changes=True, **asked):
    """A whole connection: the answer of the token endpoint to a good code."""
    code = allowed_code(browser, changes, **asked)
    answer = exchange(app_client, code, **{
        name: asked[name] for name in ("client_id", "redirect_uri", "resource") if name in asked})
    assert answer.status_code == 200, answer.get_data(as_text=True)
    return answer.get_json()


def move_the_clock(monkeypatch, by: timedelta):
    """Every clock of the connector, ``by`` later than now."""
    from datetime import datetime, timezone

    later = lambda: datetime.now(timezone.utc) + by  # noqa: E731
    monkeypatch.setattr(Store, "now", later)
    monkeypatch.setattr(Consent, "now", later)
