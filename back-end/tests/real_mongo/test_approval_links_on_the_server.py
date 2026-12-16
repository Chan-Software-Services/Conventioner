"""Approval links on a real server, with real threads meeting (T832).

A link is claimed by one conditional write, ``find_one_and_update`` on the link not yet redeemed,
and the approval is a second conditional write on the organization not yet approved. The hermetic
suite proves the order and the answers over the shared fakes (``test_approval_links.py``); these
run the losing branch where it lives: each racing thread judges on its own read of the link, and
only then do the writes meet on the server. The indexes the links rest on are in
``test_the_boot_indexes_on_the_server.py``.
"""
import pytest

import approval_links as ApprovalLinks
import site_admin as SiteAdmin

ADMIN = "link-admin@example.com"
FIRST = "link-first@example.com"
SECOND = "link-second@example.com"
LINK_ENDED = ApprovalLinks.LINK_ENDED


@pytest.fixture
def site_admin(monkeypatch, signed_in):
    """The site admin, signed in."""
    monkeypatch.setenv(SiteAdmin.SITE_ADMIN_EMAILS_VAR, ADMIN)
    return signed_in(ADMIN)


@pytest.fixture
def token(site_admin, market_records):
    """The token of one waiting link, made through the route as the site admin makes it."""
    answer = site_admin.post("/site-admin/approval-links")
    assert answer.status_code == 201, answer.get_json()
    return answer.get_json()["link"]["url"].rsplit("#", 1)[1]


def _redeem(client, token, **target):
    return client.post("/approval-links/redeem", json={"token": token, **target})


def _organization(client, name):
    answer = client.post("/organizations", json={"name": name})
    assert answer.status_code in (200, 201), answer.get_json()
    return answer.get_json()["organization_id"]


def _approved(db, organization_id):
    return "approval" in db["organizations"].find_one({"id": organization_id})


class TestTheLinkIsStoredAsAHash:
    def test_the_token_is_nowhere_in_the_database(self, real_db, token, market_records):
        stored = list(market_records.approval_links.find({}))

        assert len(stored) == 1
        assert token not in repr(stored)
        assert set(stored[0]) == {"_id", "id", "token_hash", "made_by", "made_at", "expires_at"}


class TestTwoRedemptionsOfOneLinkAtOnce:
    def test_two_accounts_with_one_link_approve_one_organization(
            self, boot_indexes, signed_in, site_admin, token, race, market_records):
        first, second = signed_in(FIRST), signed_in(SECOND)
        ids = [_organization(first, "First Club"), _organization(second, "Second Club")]
        clients = (first, second)

        answers = race(2, lambda i: _redeem(clients[i], token, organizationId=ids[i]))

        assert sorted(answer.status_code for answer in answers) == [200, 404]
        [loser] = [answer for answer in answers if answer.status_code == 404]
        assert loser.get_json()["error"] == LINK_ENDED
        assert sorted(_approved(boot_indexes, organization_id) for organization_id in ids) == [
            False, True]
        [claimed] = list(market_records.approval_links.find({}))
        winner = next(i for i, answer in enumerate(answers) if answer.status_code == 200)
        assert claimed["redeemed"]["by_email"] == clients[winner].email
        assert claimed["redeemed"]["organization_id"] == ids[winner]

    def test_one_account_with_two_new_organizations_makes_and_approves_one(
            self, boot_indexes, signed_in, site_admin, token, race):
        club = signed_in(FIRST)

        answers = race(2, lambda i: _redeem(club, token, organizationName=f"New Club {i}"))

        # The loser meets the winner's claim as its own retry: it finishes what is missing and
        # answers 200, or finds the organization approved (404) or its name held already (409).
        statuses = sorted(answer.status_code for answer in answers)
        assert statuses[0] == 200
        assert statuses[1] in (200, 404, 409)
        organizations = list(boot_indexes["organizations"].find({}))
        assert len(organizations) == 1
        assert _approved(boot_indexes, organizations[0]["id"])

    def test_one_account_redeeming_for_one_organization_twice_approves_it_once(
            self, boot_indexes, signed_in, site_admin, token, race):
        club = signed_in(FIRST)
        organization_id = _organization(club, "Only Club")

        answers = race(2, lambda i: _redeem(club, token, organizationId=organization_id))

        # The second is a retry that finishes the approval (200), or finds it done (404).
        assert sorted(answer.status_code for answer in answers)[0] == 200
        assert {answer.status_code for answer in answers} <= {200, 404}
        organization = boot_indexes["organizations"].find_one({"id": organization_id})
        assert organization["approval"]["via"] == "link"
        approvals = list(boot_indexes["history"].find(
            {"organization_id": organization_id, "kind": "approved"}))
        assert len(approvals) <= 1


class TestAnAnsweredLinkIsGoneToEveryoneElse:
    def test_a_later_redemption_by_another_account_is_told_the_link_ended(
            self, boot_indexes, signed_in, site_admin, token):
        first, second = signed_in(FIRST), signed_in(SECOND)
        redeemed = _redeem(first, token, organizationId=_organization(first, "First Club"))
        other = _organization(second, "Second Club")

        answer = _redeem(second, token, organizationId=other)

        assert redeemed.status_code == 200
        assert (answer.status_code, answer.get_json()["error"]) == (404, LINK_ENDED)
        assert not _approved(boot_indexes, other)
