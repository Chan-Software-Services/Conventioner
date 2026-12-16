"""Only a tool of the table signs in as a connected app's organizer (T847, ticket 07).

The connection is put on an in-process request as the WSGI environ key ``CONNECTED_APP_KEY``, which a
client's headers cannot set, and ``app.a_request_loader`` honours it for a ``(method, rule)`` some row of
the tool table lists and for nothing else.
The in-process request carries no cookie and its answer's cookies are dropped, and a browser's sign-in
by the session or the legacy remember cookie is read as before.
"""
import pytest
from flask import jsonify, request
from flask_login import login_required

from conftest import (
    FakeOrganizations, FakeSlugMarketsCollection, install_organizations,
    skip_without_real_dependencies, stored_market)

skip_without_real_dependencies()

import app as app_module
import api.markets as MarketsApi
from connected_apps import in_process
from connected_apps.in_process import CONNECTED_APP_KEY, Asker
from connection_helpers import EMAIL, account, organizer_fixture

CONNECTION = {
    "connection_id": "connection-1", "user_id": "user-1", "client_id": "client-1",
    "client_name": "A fixture client", "resource": "https://api.example.test/mcp",
    "scopes": ["markets:read"],
}


@pytest.fixture
def organizer(monkeypatch):
    held = {EMAIL: account(EMAIL, "user-1", "login-1")}
    signed_in_as = organizer_fixture(monkeypatch, held)
    install_organizations(monkeypatch, FakeOrganizations())
    monkeypatch.setattr(MarketsApi, "markets_collection", FakeSlugMarketsCollection([
        stored_market(id="market-1", _id="mongo-1", name="Spring Fair", roles={"user-1": "owner"}),
    ]))
    return signed_in_as(EMAIL)


@pytest.fixture
def client(organizer):
    return app_module.app.test_client(use_cookies=False)


def asking(method, path, client, connection=CONNECTION, **headers):
    return client.open(
        path, method=method, headers=headers, base_url="https://api.example.test",
        environ_overrides={CONNECTED_APP_KEY: connection} if connection else None)


class TestTheEnvironKeyIsOnlyThisProcesss:
    def test_a_route_of_the_table_signs_the_connections_account_in(self, organizer, client):
        assert asking("GET", "/markets", client).status_code == 200

    @pytest.mark.parametrize("name", [
        CONNECTED_APP_KEY, "Conventioner-Connected-App", "Conventioner.Connected-App",
        "X-Conventioner-Connected-App", "Conventioner_Connected_App"])
    def test_a_header_named_like_the_key_signs_nobody_in(self, organizer, client, name):
        answer = asking("GET", "/markets", client, connection=None, **{name: "user-1"})

        assert answer.status_code == 401

    @pytest.mark.parametrize("method, path", [
        ("POST", "/organizations"), ("GET", "/check-session"), ("POST", "/logout"),
        ("GET", "/connected-apps"), ("DELETE", "/markets/market-1")])
    def test_a_route_outside_the_table_answers_401(self, organizer, client, method, path):
        assert asking(method, path, client).status_code == 401

    def test_a_route_that_is_not_one_answers_404_not_a_sign_in(self, organizer, client):
        assert asking("GET", "/no-such-route", client).status_code == 404


class TestTheAnswersCookiesAreNotKept:
    @pytest.fixture
    def cookie_setting_view(self, monkeypatch):
        """``GET /markets`` swapped for a view that sets a cookie and says what cookies it was sent."""
        sent = []

        @login_required
        def view():
            sent.append(dict(request.cookies))
            answer = jsonify({"markets": []})
            answer.set_cookie("session", "kept-by-no-one")
            answer.set_cookie("__Host-organizer_remember", "kept-by-no-one", secure=True)
            return answer

        monkeypatch.setitem(app_module.app.view_functions, "get_markets_by_owner_email", view)
        return sent

    def test_the_next_request_is_sent_no_cookie(self, organizer, cookie_setting_view):
        asker = Asker(CONNECTION)

        assert asker.get("/markets").status == 200
        assert asker.get("/markets").status == 200

        assert cookie_setting_view == [{}, {}]

    def test_a_browser_that_follows_has_none(self, organizer, cookie_setting_view):
        Asker(CONNECTION).get("/markets")

        browser = app_module.app.test_client()

        assert browser.get_cookie("session") is None
        assert browser.get("/markets").status_code == 401

    def test_the_asker_signs_in_nothing_on_the_server(self, organizer, cookie_setting_view):
        Asker(CONNECTION).get("/markets")

        assert app_module.app.test_client().get("/check-session").status_code == 401


class TestABrowsersSignInIsReadAsBefore:
    def test_a_session_still_signs_the_account_in(self, organizer):
        assert organizer.get("/markets").status_code == 200

    def test_a_browser_with_no_sign_in_is_refused(self, organizer):
        assert app_module.app.test_client().get("/markets").status_code == 401

    def test_the_legacy_remember_cookie_signs_no_one_in(self, organizer):
        from flask_login.utils import encode_cookie
        browser = app_module.app.test_client()
        with app_module.app.test_request_context():
            browser.set_cookie("remember_token", encode_cookie("login-1.r.1700000000"))

        assert browser.get("/markets").status_code == 401
