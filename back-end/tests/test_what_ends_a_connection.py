"""What ends a connected app's connection (T847, ticket 04).

A connection lives only while its account exists with the login id it was made under (ADR 0029). So
what ends an account's sign-ins ends its connections: sign out everywhere, a password reset and
deleting the account, each ending every connection of that account and no other's. Signing out of
one browser does not. A login id replaced by any means makes the next token check fail, whether or
not the connection's documents were removed.
"""
import pytest

from conftest import (
    FakeOrganizations, FakeSlugMarketsCollection, install_organizations,
    skip_without_real_dependencies)

skip_without_real_dependencies()

import app as app_module
import api.markets as MarketsApi
from connected_apps import store as Store
from connection_helpers import account, connect, organizer_fixture, refresh
from sign_in_secrets import live_link

RESET_TOKEN = "fixture-reset-token"
MINE = "organizer@example.test"
OTHERS = "other@example.test"


@pytest.fixture
def accounts(monkeypatch):
    held = {
        MINE: account(MINE, "user-1", "login-1"),
        OTHERS: account(OTHERS, "user-2", "login-2"),
    }
    signed_in_as = organizer_fixture(monkeypatch, held)
    install_organizations(monkeypatch, FakeOrganizations())
    monkeypatch.setattr(MarketsApi, "markets_collection", FakeSlugMarketsCollection([]))
    return signed_in_as


@pytest.fixture
def mine(accounts):
    return accounts(MINE)


@pytest.fixture
def two_connections(accounts, mine):
    """One connection of each account: the tokens each app was given."""
    return {
        "mine": connect(mine, app_module.app.test_client()),
        "others": connect(accounts(OTHERS), app_module.app.test_client()),
    }


def _live(tokens):
    return Store.check(tokens["access_token"]) is not None


def _refreshes(tokens):
    return refresh(app_module.app.test_client(), tokens["refresh_token"]).status_code == 200


class TestWhatEndsEveryConnectionOfAnAccount:
    def test_sign_out_everywhere(self, mine, two_connections):
        assert mine.post("/logout-everywhere").status_code == 200

        assert not _live(two_connections["mine"])
        assert not _refreshes(two_connections["mine"])
        assert _live(two_connections["others"])
        assert _refreshes(two_connections["others"])

    def test_a_password_reset(self, accounts, two_connections):
        accounts.users.documents[0]["secrets"] = {"reset": live_link(RESET_TOKEN)}

        answer = app_module.app.test_client().post(
            "/reset-password", json={"token": RESET_TOKEN, "new_password": "a-new-password-1"})

        assert answer.status_code == 200, answer.get_data(as_text=True)
        assert not _live(two_connections["mine"])
        assert not _refreshes(two_connections["mine"])
        assert _live(two_connections["others"])
        assert _refreshes(two_connections["others"])

    def test_deleting_the_account(self, mine, accounts, two_connections, connected_apps_held):
        answer = mine.post("/delete-user", json={"email": MINE})

        assert answer.status_code == 200, answer.get_data(as_text=True)
        assert not _live(two_connections["mine"])
        assert not _refreshes(two_connections["mine"])
        assert _live(two_connections["others"])
        assert {held["user_id"] for held in connected_apps_held[0].documents} == {"user-2"}

    def test_every_connection_of_the_account_ends(self, mine, accounts):
        app_one, app_two = (connect(mine, app_module.app.test_client()) for _ in range(2))

        mine.post("/logout-everywhere")

        assert not _live(app_one)
        assert not _live(app_two)


class TestWhatDoesNotEndOne:
    def test_signing_out_of_one_browser(self, mine, two_connections):
        assert mine.post("/logout").status_code == 200

        assert _live(two_connections["mine"])
        assert _refreshes(two_connections["mine"])


class TestTheLoginIdIsTheConnectionsLife:
    @pytest.mark.parametrize("login_id", ["a-replaced-login-id", None], ids=["replaced", "missing"])
    def test_a_login_id_replaced_fails_the_next_check(self, accounts, two_connections, login_id):
        accounts.users.documents[0]["login_id"] = login_id

        assert not _live(two_connections["mine"])
        assert _live(two_connections["others"])

    def test_a_login_id_replaced_refuses_a_refresh(self, accounts, two_connections):
        accounts.users.documents[0]["login_id"] = "a-replaced-login-id"

        assert not _refreshes(two_connections["mine"])
        assert _refreshes(two_connections["others"])

    def test_an_account_that_is_gone_fails_the_next_check(self, accounts, two_connections):
        accounts.users.documents.pop(0)

        assert not _live(two_connections["mine"])
        assert _live(two_connections["others"])
