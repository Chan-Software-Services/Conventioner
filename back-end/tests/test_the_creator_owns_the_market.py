"""Whoever creates a market owns it, whatever the request says (bug 46).

`POST /markets` took the owner from the request body and only counted that there was one, so a
client could create a market owned by another user, or by an id that is nobody - which then sat in
the creator's organization with no one able to manage it.
"""
from types import SimpleNamespace

import pytest

from conftest import (
    FakeOrganizations,
    install_organizations,
    sessions_load_through_get_user,
    skip_without_real_dependencies,
)

skip_without_real_dependencies()

import app as app_module
import api.markets as MarketsApi
import api.users as UsersApi

OWNER_EMAIL = "owner@example.com"


@pytest.fixture
def created(monkeypatch):
    """Sign in, and capture the market ``create_market`` is handed instead of storing it."""
    monkeypatch.setattr(app_module.login_manager, "session_protection", None)
    sessions_load_through_get_user(monkeypatch)
    monkeypatch.setattr(
        UsersApi, "get_user",
        lambda email: SimpleNamespace(
            id="user-1", email=email, is_active=True, is_authenticated=True,
            is_anonymous=False, get_id=lambda e=email: e,
        ) if email == OWNER_EMAIL else None,
    )
    monkeypatch.setattr(MarketsApi, "organization_refusal", lambda *_args: None)
    monkeypatch.setattr(MarketsApi, "organization_market_count", lambda _organization_id: 0)
    # An approved organization: only one creates markets (T832, ADR 0052).
    install_organizations(monkeypatch, FakeOrganizations({
        "_id": "mongo-org-1", "id": "org-1", "name": "Org", "people": {"user-1": "owner"}}))
    seen = []

    def create_market(market, owner_email):
        seen.append(market)
        return None, "market-1"

    monkeypatch.setattr(MarketsApi, "create_market", create_market)
    client = app_module.app.test_client()
    with client.session_transaction() as session:
        session["_user_id"] = OWNER_EMAIL
        session["_fresh"] = True
    return client, seen


@pytest.mark.parametrize("roles", [
    {"someone-else": "owner"},
    {"undefined": "owner"},
    {"user-1": "viewer", "someone-else": "owner"},
    {},
])
def test_the_body_cannot_say_who_owns_the_market(created, roles):
    client, seen = created

    response = client.post("/markets", json={
        "name": "Spring Market", "creationDate": "2026-01-01", "organizationId": "org-1",
        "roles": roles,
    })

    assert response.status_code == 201, response.get_json()
    assert seen[0].roles == {"user-1": "owner"}
