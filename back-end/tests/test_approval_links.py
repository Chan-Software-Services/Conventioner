from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from conftest import (
    FakeOrganizations,
    WriteCut,
    install_organizations,
    sessions_load_through_get_user,
    skip_without_real_dependencies,
)

skip_without_real_dependencies()

import account_secrets  # noqa: E402
import app as app_module  # noqa: E402
import api.users as UsersApi  # noqa: E402
import approval_links as ApprovalLinks  # noqa: E402
import history as History  # noqa: E402
import organization_approval as OrganizationApproval  # noqa: E402
import site_admin as SiteAdmin  # noqa: E402
import usage_limits as UsageLimits  # noqa: E402
import utils.email as Email  # noqa: E402
from tombstone import DELETING  # noqa: E402
from unique_indexes import UniqueIndexError  # noqa: E402

ORG_ID = "org-1"
SITE_ADMIN = SimpleNamespace(id="user-site-admin", email="site-admin@example.com")
OWNER = SimpleNamespace(id="user-owner", email="owner@example.com")
ADMIN = SimpleNamespace(id="user-admin", email="admin@example.com")
MEMBER = SimpleNamespace(id="user-member", email="member@example.com")
STRANGER = SimpleNamespace(id="user-stranger", email="stranger@example.com")
PEOPLE = (SITE_ADMIN, OWNER, ADMIN, MEMBER, STRANGER)
PLACES = {OWNER.id: "owner", ADMIN.id: "admin", MEMBER.id: "member"}

LINK_ENDED = (
    "This approval link has been used, has run out, or was withdrawn. Ask for a new one.")
ALREADY_ENDED = "That link has already been used or has ended."
NOT_THE_SITE_ADMIN = "Only Conventioner's site admin does this."
ONLY_OWNER_OR_ADMIN = "Only an organization's owner or an admin approves it."

MADE_AT = datetime(2026, 12, 1, 9, 30, tzinfo=timezone.utc)
FRONTEND = "https://conventioner.example.com"


@pytest.fixture
def people(monkeypatch):
    by_email = {person.email: person for person in PEOPLE}
    by_id = {person.id: person for person in PEOPLE}

    def account(email):
        person = by_email.get(email)
        return person and SimpleNamespace(
            id=person.id, email=email, is_active=True, is_authenticated=True,
            is_anonymous=False, get_id=lambda e=email: e,
        )
    monkeypatch.setattr(UsersApi, "get_user", account)
    monkeypatch.setattr(UsersApi, "get_user_by_id", lambda user_id: by_id.get(user_id))
    monkeypatch.setattr(app_module.login_manager, "session_protection", None)
    sessions_load_through_get_user(monkeypatch)
    monkeypatch.setenv(SiteAdmin.SITE_ADMIN_EMAILS_VAR, SITE_ADMIN.email)
    monkeypatch.setenv("FRONTEND_URL", FRONTEND)
    monkeypatch.setattr(Email, "frontend_url", lambda: FRONTEND)


@pytest.fixture
def clock(monkeypatch):
    held = SimpleNamespace(now=MADE_AT)
    monkeypatch.setattr(ApprovalLinks, "now", lambda: held.now)
    return held


def an_organization(**overrides):
    org_id = overrides.get("id", ORG_ID)
    return {
        "_id": f"mongo-{org_id}", "id": org_id, "name": "Ember Markets", "people": dict(PLACES),
        "markets": [], "theme": None, **overrides,
    }


@pytest.fixture
def organizations(monkeypatch, people, clock):
    return install_organizations(
        monkeypatch, FakeOrganizations(an_organization(), approved=False))


@pytest.fixture
def links(market_records):
    return market_records.approval_links


@pytest.fixture
def history(market_records):
    return market_records.history


def signed_in_as(person):
    client = app_module.app.test_client()
    with client.session_transaction() as session:
        session["_user_id"] = person.email
        session["_fresh"] = True
    return client


def make_a_link():
    answer = signed_in_as(SITE_ADMIN).post("/site-admin/approval-links")
    assert answer.status_code == 201, answer.get_json()
    link = answer.get_json()["link"]
    return link["url"].split("#", 1)[1], link["id"]


def read(person, token):
    return signed_in_as(person).post("/approval-links/read", json={"token": token})


def redeem(person, token, **target):
    return signed_in_as(person).post("/approval-links/redeem", json={"token": token, **target})


def approval_of(organizations, org_id=ORG_ID):
    return next(doc for doc in organizations.docs if doc["id"] == org_id).get("approval")


def lose_the_claims_finishing_write(monkeypatch, links):
    held = {"lost": False}

    class Losing:
        def __getattr__(self, name):
            return getattr(links, name)

        def update_one(self, query, update, *args, **kwargs):
            if "redeemed.approved_at" in update.get("$set", {}) and not held["lost"]:
                held["lost"] = True
                raise WriteCut()
            return links.update_one(query, update, *args, **kwargs)

    monkeypatch.setattr(ApprovalLinks, "approval_links_collection", Losing())
    return held


class TestMakingALink:
    def test_the_site_admin_is_answered_the_address_once_and_the_token_is_kept_only_as_its_hash(
            self, organizations, links, clock):
        answer = signed_in_as(SITE_ADMIN).post("/site-admin/approval-links")

        assert answer.status_code == 201
        link = answer.get_json()["link"]
        assert set(link) == {"id", "url", "endsAt"}
        assert link["url"].startswith(f"{FRONTEND}/organizations/approval#")
        token = link["url"].split("#", 1)[1]
        assert len(token) >= 43
        assert link["endsAt"] == (MADE_AT + timedelta(days=14)).isoformat()
        [stored] = links.documents
        assert stored["token_hash"] == account_secrets.hash_link(token)
        assert stored["made_by"] == SITE_ADMIN.email
        assert stored["made_at"] == MADE_AT
        assert stored["expires_at"] == MADE_AT + timedelta(days=14)
        assert token not in repr(links.documents)

    def test_two_links_have_two_tokens(self, organizations, links):
        first, _ = make_a_link()
        second, _ = make_a_link()

        assert first != second
        assert len({doc["token_hash"] for doc in links.documents}) == 2

    def test_the_list_holds_the_waiting_links_newest_first_with_no_token(
            self, organizations, links, clock):
        _, first = make_a_link()
        clock.now = MADE_AT + timedelta(hours=1)
        token, second = make_a_link()
        clock.now = MADE_AT + timedelta(hours=2)
        _, third = make_a_link()
        redeem(OWNER, token, organizationId=ORG_ID)

        answer = signed_in_as(SITE_ADMIN).get("/site-admin/approval-links")

        assert answer.status_code == 200
        assert [link["id"] for link in answer.get_json()["links"]] == [third, first]
        assert set(answer.get_json()["links"][0]) == {"id", "madeAt", "endsAt"}
        assert token not in answer.get_data(as_text=True)
        assert second not in answer.get_data(as_text=True)

    def test_a_link_past_its_end_is_not_listed_though_the_ttl_has_not_removed_it(
            self, organizations, links, clock):
        make_a_link()
        clock.now = MADE_AT + timedelta(days=14, seconds=1)

        answer = signed_in_as(SITE_ADMIN).get("/site-admin/approval-links")

        assert answer.get_json() == {"links": []}
        assert len(links.documents) == 1

    def test_withdrawing_a_link_ends_it(self, organizations, links):
        token, link_id = make_a_link()

        answer = signed_in_as(SITE_ADMIN).delete(f"/site-admin/approval-links/{link_id}")

        assert answer.status_code == 200
        assert links.documents == []
        ended = redeem(OWNER, token, organizationId=ORG_ID)
        assert (ended.status_code, ended.get_json()["error"]) == (404, LINK_ENDED)

    def test_withdrawing_one_gone_or_never_made_is_404_with_its_sentence(
            self, organizations, links):
        _, link_id = make_a_link()
        signed_in_as(SITE_ADMIN).delete(f"/site-admin/approval-links/{link_id}")

        for gone in (link_id, "no-such-link"):
            answer = signed_in_as(SITE_ADMIN).delete(f"/site-admin/approval-links/{gone}")
            assert (answer.status_code, answer.get_json()["error"]) == (404, ALREADY_ENDED)

    def test_withdrawing_a_used_link_is_404_and_leaves_it(self, organizations, links):
        token, link_id = make_a_link()
        assert redeem(OWNER, token, organizationId=ORG_ID).status_code == 200

        answer = signed_in_as(SITE_ADMIN).delete(f"/site-admin/approval-links/{link_id}")

        assert (answer.status_code, answer.get_json()["error"]) == (404, ALREADY_ENDED)
        assert len(links.documents) == 1

    @pytest.mark.parametrize("person", [OWNER, ADMIN, MEMBER, STRANGER])
    def test_anyone_but_the_site_admin_is_refused_each_route_and_nothing_is_read_or_written(
            self, organizations, links, person):
        _, link_id = make_a_link()
        before = [dict(doc) for doc in links.documents]
        client = signed_in_as(person)

        answers = [
            client.post("/site-admin/approval-links"),
            client.get("/site-admin/approval-links"),
            client.delete(f"/site-admin/approval-links/{link_id}"),
        ]

        for answer in answers:
            assert (answer.status_code, answer.get_json()["error"]) == (403, NOT_THE_SITE_ADMIN)
        assert links.documents == before

    def test_signed_out_is_401(self, organizations):
        client = app_module.app.test_client()

        assert client.post("/site-admin/approval-links").status_code == 401
        assert client.get("/site-admin/approval-links").status_code == 401
        assert client.delete("/site-admin/approval-links/x").status_code == 401


class TestReadingALink:
    def test_it_lists_the_organizations_the_caller_owns_or_administers_that_are_unapproved_by_name(
            self, monkeypatch, people, clock, links):
        install_organizations(monkeypatch, FakeOrganizations(
            an_organization(id="org-b", name="beta Club"),
            an_organization(id="org-a", name="Alpha Club", people={OWNER.id: "owner"}),
            an_organization(id="org-done", name="Done Club", approval={
                "at": "2026-01-01T00:00:00+00:00", "by": None, "via": "existing"}),
            an_organization(id="org-member", name="Member Club",
                            people={OWNER.id: "member", ADMIN.id: "owner"}),
            an_organization(id="org-other", name="Other Club", people={ADMIN.id: "owner"}),
            an_organization(id="org-gone", name="Gone Club", **{DELETING: "2026-11-01"}),
            approved=False,
        ))
        token, _ = make_a_link()

        answer = read(OWNER, token)

        assert answer.status_code == 200
        assert answer.get_json() == {"organizations": [
            {"id": "org-a", "name": "Alpha Club"}, {"id": "org-b", "name": "beta Club"}]}

    def test_it_writes_nothing_and_does_not_claim_the_link(
            self, organizations, links, history):
        token, _ = make_a_link()
        before = [dict(doc) for doc in links.documents]
        written = len(organizations.writes)

        read(OWNER, token)
        read(OWNER, token)

        assert links.documents == before
        assert len(organizations.writes) == written
        assert history.documents == []
        assert redeem(OWNER, token, organizationId=ORG_ID).status_code == 200

    def test_a_caller_holding_no_organization_is_answered_none(self, organizations, links):
        token, _ = make_a_link()

        assert read(STRANGER, token).get_json() == {"organizations": []}

    def test_every_link_that_cannot_be_used_is_answered_alike(
            self, organizations, links, clock):
        used, _ = make_a_link()
        redeem(OWNER, used, organizationId=ORG_ID)
        withdrawn, link_id = make_a_link()
        signed_in_as(SITE_ADMIN).delete(f"/site-admin/approval-links/{link_id}")
        ran_out, _ = make_a_link()
        clock.now = MADE_AT + timedelta(days=14, seconds=1)

        answers = [read(OWNER, token) for token in (used, withdrawn, ran_out, "never-made", "")]
        answers.append(signed_in_as(OWNER).post("/approval-links/read", json={"token": 7}))
        answers.append(signed_in_as(OWNER).post("/approval-links/read", json={"other": 1}))

        assert {(a.status_code, a.get_data(as_text=True)) for a in answers} == {
            (404, answers[0].get_data(as_text=True))}
        assert answers[0].get_json() == {"error": LINK_ENDED, "code": "approval_link_ended"}


class TestRedeemingForAnExistingOrganization:
    def test_the_owner_approves_it_by_the_link_and_the_link_is_claimed_with_the_target(
            self, organizations, links, history):
        token, link_id = make_a_link()

        answer = redeem(OWNER, token, organizationId=ORG_ID)

        assert answer.status_code == 200
        assert answer.get_json() == {"organization": {"id": ORG_ID, "name": "Ember Markets"}}
        approval = approval_of(organizations)
        assert (approval["via"], approval["by"], approval["link_id"]) == (
            "link", OWNER.email, link_id)
        [claimed] = links.documents
        assert claimed["redeemed"] == {
            "at": MADE_AT, "by_user_id": OWNER.id, "by_email": OWNER.email,
            "organization_id": ORG_ID, "approved_at": MADE_AT}
        [entry] = [doc for doc in history.documents if doc.get("organization_id") == ORG_ID]
        assert entry["detail"] == {"via": "link"}
        assert OWNER.email in repr(entry) or OWNER.id in repr(entry)

    def test_an_admin_of_the_organization_may_too(self, organizations, links):
        token, _ = make_a_link()

        assert redeem(ADMIN, token, organizationId=ORG_ID).status_code == 200
        assert approval_of(organizations)["by"] == ADMIN.email

    def test_the_link_works_once(self, organizations, links):
        token, _ = make_a_link()
        redeem(OWNER, token, organizationId=ORG_ID)

        again = redeem(OWNER, token, organizationName="Second Club")
        other = redeem(ADMIN, token, organizationId=ORG_ID)

        assert again.get_json()["organization"]["id"] == ORG_ID
        assert len(organizations.docs) == 1
        assert (other.status_code, other.get_json()["error"]) == (404, LINK_ENDED)

    def test_a_member_is_refused_403_and_the_link_is_not_claimed(self, organizations, links):
        token, _ = make_a_link()

        answer = redeem(MEMBER, token, organizationId=ORG_ID)

        assert (answer.status_code, answer.get_json()["error"]) == (403, ONLY_OWNER_OR_ADMIN)
        assert "redeemed" not in links.documents[0]
        assert approval_of(organizations) is None

    def test_a_stranger_and_an_unknown_id_are_404_and_the_link_is_not_claimed(
            self, organizations, links):
        token, _ = make_a_link()

        for person, org_id in ((STRANGER, ORG_ID), (OWNER, "no-such-org")):
            answer = redeem(person, token, organizationId=org_id)
            assert (answer.status_code, answer.get_json()["error"]) == (
                404, "Organization not found")
        assert "redeemed" not in links.documents[0]

    def test_a_deleted_organization_is_not_found_and_the_link_is_not_claimed(
            self, organizations, links):
        organizations.docs[0][DELETING] = "2026-11-01"
        token, _ = make_a_link()

        answer = redeem(OWNER, token, organizationId=ORG_ID)

        assert (answer.status_code, answer.get_json()["error"]) == (404, "Organization not found")
        assert "redeemed" not in links.documents[0]

    def test_an_approved_organization_is_409_and_the_link_is_not_claimed(
            self, organizations, links):
        organizations.docs[0]["approval"] = {"at": "2026-01-01T00:00:00+00:00", "by": None,
                                             "via": "existing"}
        token, _ = make_a_link()

        answer = redeem(OWNER, token, organizationId=ORG_ID)

        assert (answer.status_code, answer.get_json()["error"]) == (
            409, "Ember Markets can already create markets.")
        assert "redeemed" not in links.documents[0]

    def test_a_link_that_ran_out_is_not_redeemed(self, organizations, links, clock):
        token, _ = make_a_link()
        clock.now = MADE_AT + timedelta(days=14, seconds=1)

        answer = redeem(OWNER, token, organizationId=ORG_ID)

        assert (answer.status_code, answer.get_json()["error"]) == (404, LINK_ENDED)
        assert approval_of(organizations) is None

    def test_the_target_deleted_between_judgement_and_approval_is_404_with_the_link_claimed(
            self, organizations, links):
        token, _ = make_a_link()
        organizations.before_write = lambda: organizations.docs[0].update({DELETING: "2026-11-01"})

        answer = redeem(OWNER, token, organizationId=ORG_ID)

        assert (answer.status_code, answer.get_json()["error"]) == (404, "Organization not found")
        assert links.documents[0]["redeemed"]["organization_id"] == ORG_ID

    def test_a_retry_naming_a_new_organization_never_makes_one_under_the_gone_targets_id(
            self, organizations, links):
        token, _ = make_a_link()
        organizations.before_write = lambda: organizations.docs[0].update({DELETING: "2026-11-01"})
        redeem(OWNER, token, organizationId=ORG_ID)
        organizations.before_write = None
        stored = [dict(doc) for doc in organizations.docs]

        answer = redeem(OWNER, token, organizationName="Fresh Club")

        assert (answer.status_code, answer.get_json()["error"]) == (404, "Organization not found")
        assert organizations.docs == stored
        assert links.documents[0]["redeemed"]["organization_id"] == ORG_ID


class TestRedeemingForANewOrganization:
    def test_a_new_organization_is_made_owned_by_the_caller_and_approved_by_the_link(
            self, organizations, links, history):
        token, link_id = make_a_link()

        answer = redeem(STRANGER, token, organizationName="  Cinder Club ")

        assert answer.status_code == 200
        made = answer.get_json()["organization"]
        assert made["name"] == "Cinder Club"
        document = next(doc for doc in organizations.docs if doc["id"] == made["id"])
        assert document["people"] == {STRANGER.id: "owner"}
        assert document["approval"]["via"] == "link"
        assert document["approval"]["link_id"] == link_id
        assert links.documents[0]["redeemed"]["organization_id"] == made["id"]
        assert links.documents[0]["redeemed"]["new_organization"] is True

    def test_a_blank_name_is_400_and_the_link_is_not_claimed(self, organizations, links):
        token, _ = make_a_link()

        for name in ("", "   "):
            answer = redeem(STRANGER, token, organizationName=name)
            assert answer.status_code == 400
        assert "redeemed" not in links.documents[0]
        assert len(organizations.docs) == 1

    def test_an_owner_of_the_most_organizations_is_refused_and_the_link_is_not_claimed(
            self, organizations, links):
        token, _ = make_a_link()
        for number in range(UsageLimits.ORGANIZATIONS_OWNED_PER_ACCOUNT):
            organizations.docs.append(an_organization(
                id=f"owned-{number}", name=f"Owned {number}", people={STRANGER.id: "owner"}))
        stored = [dict(doc) for doc in organizations.docs]

        answer = redeem(STRANGER, token, organizationName="Cinder Club")

        assert (answer.status_code, answer.get_json()["error"]) == (
            400, UsageLimits.ORGANIZATIONS_SENTENCE.format(
                limit=f"{UsageLimits.ORGANIZATIONS_OWNED_PER_ACCOUNT:,}"))
        assert "redeemed" not in links.documents[0]
        assert organizations.docs == stored

    def test_neither_a_name_nor_an_id_is_400(self, organizations, links):
        token, _ = make_a_link()

        assert redeem(STRANGER, token).status_code == 400
        assert "redeemed" not in links.documents[0]

    def test_a_name_the_caller_already_holds_is_409_and_the_link_is_not_claimed(
            self, organizations, links):
        token, _ = make_a_link()

        answer = redeem(OWNER, token, organizationName="ember markets")

        assert answer.status_code == 409
        assert "redeemed" not in links.documents[0]
        assert len(organizations.docs) == 1

    def test_a_name_another_account_holds_is_allowed(self, organizations, links):
        token, _ = make_a_link()

        assert redeem(STRANGER, token, organizationName="Ember Markets").status_code == 200


class TestACutAfterTheClaim:
    @pytest.fixture
    def cut(self, organizations):
        organizations.cut_at = 2

    def test_the_same_accounts_retry_makes_what_is_missing_and_approves(
            self, organizations, links, cut):
        token, link_id = make_a_link()
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, STRANGER.email, organization_name="Cinder Club")
        [claim] = [doc["redeemed"] for doc in links.documents]
        assert [doc["id"] for doc in organizations.docs].count(claim["organization_id"]) == 1
        assert approval_of(organizations, claim["organization_id"]) is None

        answer = redeem(STRANGER, token, organizationName="Cinder Club")

        assert answer.status_code == 200
        assert answer.get_json()["organization"] == {
            "id": claim["organization_id"], "name": "Cinder Club"}
        assert [doc["id"] for doc in organizations.docs].count(claim["organization_id"]) == 1
        assert approval_of(organizations, claim["organization_id"])["link_id"] == link_id

    def test_a_cut_before_the_new_organization_is_made_is_finished_by_the_retry(
            self, organizations, links):
        organizations.cut_at = 1
        token, _ = make_a_link()
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, STRANGER.email, organization_name="Cinder Club")
        [claim] = [doc["redeemed"] for doc in links.documents]
        assert [doc["id"] for doc in organizations.docs] == [ORG_ID]

        answer = redeem(STRANGER, token, organizationName="Cinder Club")

        assert answer.status_code == 200
        assert answer.get_json()["organization"]["id"] == claim["organization_id"]

    def test_anyone_elses_retry_is_a_used_link(self, organizations, links, cut):
        token, _ = make_a_link()
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, STRANGER.email, organization_name="Cinder Club")

        for person in (OWNER, ADMIN):
            answer = redeem(person, token, organizationName="Cinder Club")
            assert (answer.status_code, answer.get_json()["error"]) == (404, LINK_ENDED)
            answer = redeem(person, token, organizationId=ORG_ID)
            assert (answer.status_code, answer.get_json()["error"]) == (404, LINK_ENDED)
        assert approval_of(organizations) is None

    def test_a_cut_while_approving_an_existing_organization_is_finished_by_the_retry(
            self, organizations, links):
        organizations.cut_at = 1
        token, _ = make_a_link()
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, OWNER.email, organization_id=ORG_ID)

        answer = redeem(OWNER, token, organizationId=ORG_ID)

        assert answer.status_code == 200
        assert approval_of(organizations)["via"] == "link"

    def test_the_same_accounts_retry_after_the_link_approved_it_answers_as_the_redeem_did(
            self, organizations, links):
        token, link_id = make_a_link()
        first = redeem(STRANGER, token, organizationName="Cinder Club")

        answer = redeem(STRANGER, token, organizationName="Cinder Club")

        assert answer.status_code == 200
        assert answer.get_json() == first.get_json()
        assert len(organizations.docs) == 2
        assert approval_of(organizations, first.get_json()["organization"]["id"])[
            "link_id"] == link_id

    def test_a_replay_after_the_site_admin_revoked_it_is_a_used_link_and_approves_nothing(
            self, organizations, links, history):
        token, _ = make_a_link()
        redeem(OWNER, token, organizationId=ORG_ID)
        OrganizationApproval.revoke(ORG_ID)
        entries = len(history.documents)

        answer = redeem(OWNER, token, organizationId=ORG_ID)

        assert (answer.status_code, answer.get_json()["error"]) == (404, LINK_ENDED)
        assert approval_of(organizations) is None
        assert len(history.documents) == entries

    def test_anyone_elses_retry_after_the_link_approved_it_is_a_used_link(
            self, organizations, links):
        token, _ = make_a_link()
        redeem(OWNER, token, organizationId=ORG_ID)

        answer = redeem(ADMIN, token, organizationId=ORG_ID)

        assert (answer.status_code, answer.get_json()["error"]) == (404, LINK_ENDED)

    def test_a_retry_after_the_organization_was_approved_another_way_is_a_used_link(
            self, organizations, links):
        organizations.cut_at = 1
        token, _ = make_a_link()
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, OWNER.email, organization_id=ORG_ID)
        OrganizationApproval.approve(ORG_ID, OrganizationApproval.SITE_ADMIN, by=ADMIN.email)

        answer = redeem(OWNER, token, organizationId=ORG_ID)

        assert (answer.status_code, answer.get_json()["error"]) == (404, LINK_ENDED)
        assert approval_of(organizations)["via"] == "site_admin"

    def test_a_revoke_after_a_lost_finishing_write_ends_the_link_and_approves_nothing(
            self, organizations, links, monkeypatch):
        token, link_id = make_a_link()
        lose_the_claims_finishing_write(monkeypatch, links)
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, OWNER.email, organization_id=ORG_ID)
        assert approval_of(organizations)["link_id"] == link_id
        assert "approved_at" not in links.documents[0]["redeemed"]

        assert OrganizationApproval.revoke(ORG_ID) is True

        for answer in (read(OWNER, token), redeem(OWNER, token, organizationId=ORG_ID)):
            assert (answer.status_code, answer.get_json()["error"]) == (404, LINK_ENDED)
        assert approval_of(organizations) is None

    def test_a_revoke_marks_the_claim_finished_before_it_takes_the_approval(
            self, organizations, links):
        token, _ = make_a_link()
        redeem(OWNER, token, organizationId=ORG_ID)
        seen = []
        original = organizations.update_one

        def watching(query, update, *args, **kwargs):
            seen.append(("approved_at" in links.documents[0]["redeemed"], list(update)))
            return original(query, update, *args, **kwargs)
        organizations.update_one = watching

        OrganizationApproval.revoke(ORG_ID)

        assert seen[-1] == (True, ["$unset"])

    def test_a_revoke_of_an_approval_no_link_made_touches_no_link(
            self, organizations, links):
        token, _ = make_a_link()
        OrganizationApproval.approve(ORG_ID, OrganizationApproval.SITE_ADMIN, by=ADMIN.email)
        before = [dict(doc) for doc in links.documents]

        assert OrganizationApproval.revoke(ORG_ID) is True

        assert links.documents == before
        assert approval_of(organizations) is None
        assert read(OWNER, token).status_code == 200


def assert_the_claim_stands_unfinished_and_nothing_approved(organizations, links):
    assert approval_of(organizations) is None
    [stored] = links.documents
    assert "redeemed" in stored
    assert "approved_at" not in stored["redeemed"]


class TestReadingAClaimTheCutLeftUnfinished:

    @pytest.fixture
    def cut(self, organizations):
        organizations.cut_at = 2

    def test_the_same_account_is_offered_the_organization_it_claimed_and_finishes_it(
            self, organizations, links):
        organizations.cut_at = 1
        token, _ = make_a_link()
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, OWNER.email, organization_id=ORG_ID)
        before = [dict(doc) for doc in links.documents]
        written = len(organizations.writes)

        answer = read(OWNER, token)

        assert answer.status_code == 200
        assert answer.get_json() == {
            "organizations": [{"id": ORG_ID, "name": "Ember Markets"}], "resuming": True}
        assert links.documents == before
        assert len(organizations.writes) == written
        assert redeem(OWNER, token, organizationId=ORG_ID).status_code == 200
        assert approval_of(organizations)["via"] == "link"

    def test_a_new_organization_made_but_not_approved_is_offered_by_its_name(
            self, organizations, links, cut):
        token, _ = make_a_link()
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, STRANGER.email, organization_name="Cinder Club")
        [claim] = [doc["redeemed"] for doc in links.documents]

        answer = read(STRANGER, token)

        assert answer.get_json() == {
            "organizations": [{"id": claim["organization_id"], "name": "Cinder Club"}],
            "resuming": True}

    def test_a_new_organization_not_made_yet_is_offered_as_none_to_name_again(
            self, organizations, links):
        organizations.cut_at = 1
        token, _ = make_a_link()
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, STRANGER.email, organization_name="Cinder Club")

        answer = read(STRANGER, token)

        assert answer.get_json() == {"organizations": [], "resuming": True}
        assert redeem(STRANGER, token, organizationName="Cinder Club").status_code == 200

    def test_anyone_elses_read_is_a_used_link(self, organizations, links, cut):
        token, _ = make_a_link()
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, STRANGER.email, organization_name="Cinder Club")

        for person in (OWNER, ADMIN):
            answer = read(person, token)
            assert (answer.status_code, answer.get_json()["error"]) == (404, LINK_ENDED)

    def test_a_finished_claim_is_a_used_link_to_the_account_that_made_it(
            self, organizations, links):
        token, _ = make_a_link()
        redeem(OWNER, token, organizationId=ORG_ID)

        answer = read(OWNER, token)

        assert (answer.status_code, answer.get_json()["error"]) == (404, LINK_ENDED)

    def test_a_claim_whose_organization_was_approved_another_way_is_a_used_link(
            self, organizations, links):
        organizations.cut_at = 1
        token, _ = make_a_link()
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, OWNER.email, organization_id=ORG_ID)
        OrganizationApproval.approve(ORG_ID, OrganizationApproval.SITE_ADMIN, by=ADMIN.email)

        answer = read(OWNER, token)

        assert (answer.status_code, answer.get_json()["error"]) == (404, LINK_ENDED)

    def test_a_claim_the_link_approved_but_did_not_finish_is_read_as_resuming_and_finished(
            self, organizations, links, monkeypatch):
        token, link_id = make_a_link()
        lose_the_claims_finishing_write(monkeypatch, links)
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, OWNER.email, organization_id=ORG_ID)
        before = [dict(doc) for doc in links.documents]

        read_answer = read(OWNER, token)

        assert read_answer.status_code == 200
        assert read_answer.get_json() == {
            "organizations": [{"id": ORG_ID, "name": "Ember Markets"}], "resuming": True}
        assert links.documents == before
        retried = redeem(OWNER, token, organizationId=ORG_ID)
        assert retried.status_code == 200
        assert retried.get_json()["organization"]["id"] == ORG_ID
        assert "approved_at" in links.documents[0]["redeemed"]
        assert approval_of(organizations)["link_id"] == link_id

    def test_a_claimed_organization_the_account_no_longer_holds_is_a_used_link(
            self, organizations, links):
        organizations.cut_at = 1
        token, _ = make_a_link()
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, OWNER.email, organization_id=ORG_ID)
        organizations.docs[0]["people"] = {ADMIN.id: "owner"}

        answer = read(OWNER, token)

        assert (answer.status_code, answer.get_json()["error"]) == (404, LINK_ENDED)
        assert_the_claim_stands_unfinished_and_nothing_approved(organizations, links)
        retried = redeem(OWNER, token, organizationId=ORG_ID)
        assert (retried.status_code, retried.get_json()["error"]) == (
            404, "Organization not found")
        assert_the_claim_stands_unfinished_and_nothing_approved(organizations, links)

    def test_a_claimant_who_is_now_a_member_is_a_used_link_and_cannot_approve_on_a_retry(
            self, organizations, links):
        organizations.cut_at = 1
        token, _ = make_a_link()
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, OWNER.email, organization_id=ORG_ID)
        organizations.docs[0]["people"] = {OWNER.id: "member", ADMIN.id: "owner"}

        answer = read(OWNER, token)

        assert (answer.status_code, answer.get_json()["error"]) == (404, LINK_ENDED)
        retried = redeem(OWNER, token, organizationId=ORG_ID)
        assert (retried.status_code, retried.get_json()["error"]) == (403, ONLY_OWNER_OR_ADMIN)
        assert_the_claim_stands_unfinished_and_nothing_approved(organizations, links)

    def test_a_claim_the_link_approved_whose_claimant_lost_their_place_is_finished_by_a_retry(
            self, organizations, links, monkeypatch):
        token, link_id = make_a_link()
        lose_the_claims_finishing_write(monkeypatch, links)
        with pytest.raises(WriteCut):
            ApprovalLinks.redeem(token, OWNER.email, organization_id=ORG_ID)
        organizations.docs[0]["people"] = {ADMIN.id: "owner"}

        read_answer = read(OWNER, token)

        assert (read_answer.status_code, read_answer.get_json()["error"]) == (404, LINK_ENDED)
        assert "approved_at" not in links.documents[0]["redeemed"]
        retried = redeem(OWNER, token, organizationId=ORG_ID)
        assert retried.status_code == 200
        assert retried.get_json()["organization"] == {"id": ORG_ID, "name": "Ember Markets"}
        assert "approved_at" in links.documents[0]["redeemed"]
        assert approval_of(organizations)["link_id"] == link_id


LINK_ID = "link-1"
CLAIMED_AT = MADE_AT + timedelta(minutes=1)


def a_claim(by=OWNER, **fields):
    return {"at": CLAIMED_AT, "by_user_id": by.id, "by_email": by.email,
            "organization_id": ORG_ID, **fields}


def an_approval(link_id=LINK_ID):
    return {"via": "link", "link_id": link_id}


STATES = ApprovalLinks.ClaimState

CLAIM_STATES = {
    "no claim": (None, an_organization(), OWNER, STATES.ANOTHER_ACCOUNTS),
    "another account's claim": (a_claim(by=ADMIN), an_organization(), OWNER,
                                STATES.ANOTHER_ACCOUNTS),
    "finished, still approved by the link": (
        a_claim(approved_at=CLAIMED_AT), an_organization(approval=an_approval()), OWNER,
        STATES.FINISHED_APPROVED),
    "finished, approved some other way since": (
        a_claim(approved_at=CLAIMED_AT),
        an_organization(approval={"via": "site_admin"}), OWNER, STATES.FINISHED_ENDED),
    "finished, revoked": (
        a_claim(approved_at=CLAIMED_AT), an_organization(), OWNER, STATES.FINISHED_ENDED),
    "finished, its organization gone": (
        a_claim(approved_at=CLAIMED_AT), None, OWNER, STATES.FINISHED_ENDED),
    "new organization, not made yet": (
        a_claim(new_organization=True), None, OWNER, STATES.TO_BE_MADE),
    "existing organization, gone": (a_claim(), None, OWNER, STATES.GONE),
    "unapproved, held by an owner": (a_claim(), an_organization(), OWNER, STATES.TO_APPROVE),
    "unapproved, held by an admin": (a_claim(by=ADMIN), an_organization(), ADMIN,
                                     STATES.TO_APPROVE),
    "unapproved, the caller is now a member": (
        a_claim(by=MEMBER), an_organization(), MEMBER, STATES.NOT_APPROVABLE),
    "unapproved, the caller has no place": (
        a_claim(by=STRANGER), an_organization(), STRANGER, STATES.NOT_APPROVABLE),
    "approved by the link, not marked finished": (
        a_claim(), an_organization(approval=an_approval()), OWNER,
        STATES.TO_BE_MARKED_FINISHED),
    "approved by the link, the caller no longer holds a place": (
        a_claim(by=STRANGER), an_organization(approval=an_approval()), STRANGER,
        STATES.TO_BE_MARKED_FINISHED_UNHELD),
    "approved by another link": (
        a_claim(), an_organization(approval=an_approval("link-2")), OWNER,
        STATES.APPROVED_OTHERWISE),
    "approved by the site admin": (
        a_claim(), an_organization(approval={"via": "site_admin"}), OWNER,
        STATES.APPROVED_OTHERWISE),
}


class TestWhatAClaimIs:
    def test_the_table_has_a_row_for_every_state_a_claim_can_be_in(self):
        assert {row[3] for row in CLAIM_STATES.values()} == set(STATES)

    @pytest.mark.parametrize(
        "claim, org, asker, state", CLAIM_STATES.values(), ids=CLAIM_STATES.keys())
    def test_it_names_each_state_of_a_claim(self, monkeypatch, people, claim, org, asker, state):
        link = {"id": LINK_ID, **({"redeemed": claim} if claim else {})}
        monkeypatch.setattr(ApprovalLinks.OrgsApi, "get_organization", lambda org_id: org)
        caller = SimpleNamespace(id=asker.id)

        held = ApprovalLinks._claim_of(link, caller)

        assert held.state is state
        unread = (STATES.ANOTHER_ACCOUNTS, STATES.TO_BE_MADE, STATES.GONE)
        assert held.org == (None if state in unread else org)

    def test_a_link_that_is_gone_has_no_claim(self, people):
        assert ApprovalLinks._claim_of(None, SimpleNamespace(id=OWNER.id)).state \
            is STATES.ANOTHER_ACCOUNTS


class TestTheBootsIndexes:
    class Collection:
        name = "approval_links"

        def __init__(self, existing=None, fails_on_ttl=None):
            self.existing = existing or {}
            self.built = []
            self.fails_on_ttl = fails_on_ttl

        def index_information(self):
            return self.existing

        def create_index(self, keys, **options):
            if self.fails_on_ttl and "expireAfterSeconds" in options:
                raise self.fails_on_ttl
            self.built.append((keys, options))
            return options["name"]

    def test_it_builds_the_unique_hash_index_and_the_ttl_index(self, monkeypatch):
        collection = self.Collection()
        monkeypatch.setattr(ApprovalLinks, "approval_links_collection", collection)

        ApprovalLinks.ensure_approval_link_indexes()

        assert collection.built == [
            ([("token_hash", 1)], {"unique": True, "name": "approval_link_token_hash"}),
            ([("expires_at", 1)], {"expireAfterSeconds": 0, "name": "approval_link_ttl"}),
        ]

    def test_the_boot_refuses_to_start_without_the_unique_index(self, monkeypatch, caplog):
        def refuse():
            raise UniqueIndexError("no unique index")
        monkeypatch.setattr(ApprovalLinks, "ensure_approval_link_indexes", refuse)

        with pytest.raises(UniqueIndexError), caplog.at_level("CRITICAL"):
            app_module.verify_approval_link_indexes()

        assert "Refusing to start" in caplog.text

    def test_the_boot_refuses_to_start_without_the_ttl_index_and_says_nothing_of_the_driver(
            self, monkeypatch, caplog):
        from pymongo.errors import OperationFailure

        collection = self.Collection(
            existing={"approval_link_token_hash": {"unique": True}},
            fails_on_ttl=OperationFailure("secret driver text", code=13))
        monkeypatch.setattr(ApprovalLinks, "approval_links_collection", collection)

        with pytest.raises(ApprovalLinks.ApprovalLinkIndexError) as refused, \
                caplog.at_level("CRITICAL"):
            app_module.verify_approval_link_indexes()

        assert "secret driver text" not in str(refused.value) + caplog.text
        assert "Refusing to start" in caplog.text

    def test_the_boot_is_not_asked_to_build_what_stands(self, monkeypatch):
        collection = self.Collection(existing={"approval_link_token_hash": {"unique": True}})
        monkeypatch.setattr(ApprovalLinks, "approval_links_collection", collection)

        ApprovalLinks.ensure_approval_link_indexes()

        assert [options["name"] for _keys, options in collection.built] == ["approval_link_ttl"]


def test_the_collection_is_one_the_reset_clears():
    import reset_database

    assert "approval_links" in reset_database.APP_COLLECTIONS
    assert OrganizationApproval.LINK == "link"
    assert History.APPROVE_ORGANIZATION
