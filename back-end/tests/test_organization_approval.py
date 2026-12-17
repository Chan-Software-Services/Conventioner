"""Only an approved organization creates markets (T832, ADR 0052).

An organization carries ``approval`` once the site admin, an approval link or the operator has
approved it. ``organization_approval`` writes the field, beside ``create_organization``'s insert
for a site admin; the gate is
``create_owned_market``'s, so a market already made keeps its upload and its run when its
organization's approval is revoked. The site admin is a short list of addresses in
``SITE_ADMIN_EMAILS``, outside every permission table (ADR 0019).
"""
import copy
import io
from types import SimpleNamespace

import pytest
from pymongo.errors import DuplicateKeyError

from conftest import (
    FakeGridFS,
    FakeMarketsCollection,
    FakeOrganizations,
    accounts_by_id,
    install_organizations,
    sessions_load_through_get_user,
    skip_without_real_dependencies,
    stored_market,
)
from test_the_placement_endpoint import SETUP_OBJECT
from test_reading_the_history import PagedHistory

import api.markets as MarketsApi
import api.placements as PlacementsApi
import api.organizations as OrgsApi
import api.users as UsersApi
import history as History
import organization_approval as OrganizationApproval
import services.gridfs_service as GridfsService
import site_admin as SiteAdmin
from client_errors import ForbiddenError
from datatypes import MarketPhase
from tombstone import DELETING

ORG = "org-1"
OWNER = SimpleNamespace(id="user-owner", email="owner@example.com")
ADMIN = SimpleNamespace(id="user-admin", email="Admin@Example.com")
STRANGER = SimpleNamespace(id="user-stranger", email="stranger@example.com")
THE_SENTENCE = "Only approved organizations create markets."
NOT_THE_SITE_ADMIN = "Only Conventioner's site admin does this."


def organization(**overrides):
    return {
        "_id": "mongo-org", "id": ORG, "name": "Ember Markets", "people": {OWNER.id: "owner"},
        "markets": [], "theme": None, **overrides,
    }


@pytest.fixture
def history(monkeypatch):
    fake = PagedHistory()
    monkeypatch.setattr(History, "history_collection", fake)
    return fake


@pytest.fixture
def site_admins(monkeypatch):
    monkeypatch.setenv(SiteAdmin.SITE_ADMIN_EMAILS_VAR, ADMIN.email)


def entries(history):
    return [doc for doc in history.docs if doc.get("organization_id") == ORG]


class TestTheGate:
    @pytest.fixture
    def world(self, monkeypatch, history):
        organizations = install_organizations(
            monkeypatch, FakeOrganizations(organization(), approved=False))
        markets = SimpleNamespace(inserted=[])
        monkeypatch.setattr(MarketsApi, "organization_refusal", lambda *_args: None)

        def create_market(market, _email):
            markets.inserted.append(market)
            return None, "market-1"

        monkeypatch.setattr(MarketsApi, "create_market", create_market)
        monkeypatch.setattr(MarketsApi, "organization_market_count", lambda _organization_id: 0)
        return SimpleNamespace(organizations=organizations, markets=markets)

    def create(self):
        return MarketsApi.create_owned_market(OWNER, {
            "name": "Spring Fair", "organization_id": ORG, "creation_date": "2026-11-01T00:00:00Z"})

    def test_an_unapproved_organization_is_refused_with_its_sentence_and_nothing_is_written(
            self, world, history):
        with pytest.raises(ForbiddenError) as refused:
            self.create()

        assert refused.value.status == 403
        assert refused.value.message == THE_SENTENCE
        assert MarketsApi.ONLY_APPROVED_CREATE_MARKETS == THE_SENTENCE
        assert world.markets.inserted == []
        assert world.organizations.writes == []
        assert history.docs == []

    def test_an_approved_organization_creates_as_before(self, world, history):
        assert OrganizationApproval.approve(ORG, OrganizationApproval.SITE_ADMIN, ADMIN.email)

        assert self.create() == "market-1"
        assert len(world.markets.inserted) == 1

    def test_a_revoked_organization_is_refused_again(self, world):
        OrganizationApproval.approve(ORG, OrganizationApproval.SITE_ADMIN, ADMIN.email)
        OrganizationApproval.revoke(ORG)

        with pytest.raises(ForbiddenError):
            self.create()

    @pytest.fixture
    def owner_client(self, monkeypatch):
        """Signed in as the owner of a market of ``ORG``, which a test puts in the phase it needs
        through ``put_market``; the market's stores are the suite's fakes."""
        skip_without_real_dependencies()
        import app as app_module

        # The daily and storage quotas are not under test: only the gate on creation is.
        monkeypatch.setenv("DISABLE_USAGE_LIMITS", "true")
        monkeypatch.setattr(app_module.login_manager, "session_protection", None)
        sessions_load_through_get_user(monkeypatch)
        monkeypatch.setattr(UsersApi, "get_user", lambda email: SimpleNamespace(
            id=OWNER.id, email=email, is_active=True, is_authenticated=True, is_anonymous=False,
            get_id=lambda e=email: e) if email == OWNER.email else None)
        monkeypatch.setattr(GridfsService, "_fs", FakeGridFS())
        monkeypatch.setattr(PlacementsApi, "solver_vendors_for", lambda _market: [])
        monkeypatch.setattr(MarketsApi, "solver_vendors_for", lambda _market: [])
        client = app_module.app.test_client()
        with client.session_transaction() as session:
            session["_user_id"] = OWNER.email
            session["_fresh"] = True

        def put_market(phase):
            monkeypatch.setattr(MarketsApi, "markets_collection", FakeMarketsCollection(
                stored_market(phase, organizationId=ORG, roles={OWNER.id: "owner"},
                              setupObject=SETUP_OBJECT)))

        client.put_market = put_market
        return client

    @staticmethod
    def answers_of(client):
        """What a floorplan upload to a market in Draft, and a run of one in Assignment, answer."""
        client.put_market(MarketPhase.DRAFT)
        upload = client.post(
            "/floorplans/upload", content_type="multipart/form-data",
            data={
                "market_id": "market-123",
                "file": (io.BytesIO(b"\x89PNG\r\n\x1a\n"), "hall.png"),
            })
        client.put_market(MarketPhase.ASSIGNMENT)
        run = client.post("/markets/market-123/assignment")
        return [(response.status_code, response.get_json().get("error"))
                for response in (upload, run)]

    def test_revoking_writes_the_organizations_approval_and_nothing_else(
            self, world, owner_client):
        """The gate is on creation alone: a market the organization holds keeps its upload and its
        run, which no write of its approval touches, and which answer as they did when it was
        approved."""
        OrganizationApproval.approve(ORG, OrganizationApproval.SITE_ADMIN, ADMIN.email)
        approved_answers = self.answers_of(owner_client)
        assert [status for status, _error in approved_answers] == [201, 400]
        world.organizations.writes.clear()

        OrganizationApproval.revoke(ORG)

        [(query, update)] = world.organizations.writes
        assert update == {"$unset": {"approval": ""}}
        assert query["id"] == ORG
        assert world.markets.inserted == []
        assert not OrganizationApproval.is_approved(world.organizations.doc)
        revoked_answers = self.answers_of(owner_client)
        assert revoked_answers == approved_answers
        assert THE_SENTENCE not in [error for _status, error in revoked_answers]


class TestTheWriter:
    @pytest.fixture
    def organizations(self, monkeypatch, history):
        return install_organizations(monkeypatch, FakeOrganizations(organization(), approved=False))

    def test_approving_stores_when_by_whom_and_how(self, organizations, history):
        assert OrganizationApproval.approve(ORG, "site_admin", by=ADMIN.email) is True

        approval = organizations.doc["approval"]
        assert approval["by"] == ADMIN.email
        assert approval["via"] == "site_admin"
        assert approval["at"]
        assert "link_id" not in approval
        assert OrganizationApproval.is_approved(organizations.doc)

    def test_an_approval_by_link_keeps_the_link(self, organizations, history):
        OrganizationApproval.approve(ORG, "link", by="redeemer@example.com", link_id="link-9")

        assert organizations.doc["approval"]["link_id"] == "link-9"

    def test_the_write_is_conditional_on_no_approval_and_a_live_organization(
            self, organizations, history):
        OrganizationApproval.approve(ORG, "site_admin", by=ADMIN.email)

        [(query, update)] = organizations.writes
        assert query == {"id": ORG, "approval": {"$exists": False}, DELETING: {"$exists": False}}
        assert list(update) == ["$set"]

    def test_a_repeat_writes_nothing_and_answers_as_done(self, organizations, history):
        OrganizationApproval.approve(ORG, "site_admin", by=ADMIN.email)
        before = copy.deepcopy(organizations.doc)

        assert OrganizationApproval.approve(ORG, "link", by="x@example.com") is False

        assert organizations.doc == before
        assert len(entries(history)) == 1

    def test_an_organization_being_deleted_is_not_approved(self, monkeypatch, history):
        organizations = install_organizations(monkeypatch, FakeOrganizations(
            organization(deleting={"at": "t", "by": None, "trail_id": "x"}), approved=False))

        assert OrganizationApproval.approve(ORG, "site_admin", by=ADMIN.email) is False

        assert "approval" not in organizations.doc
        assert history.docs == []

    def test_revoking_unsets_and_a_repeat_changes_nothing(self, organizations, history):
        OrganizationApproval.approve(ORG, "site_admin", by=ADMIN.email)

        assert OrganizationApproval.revoke(ORG) is True
        assert "approval" not in organizations.doc
        assert OrganizationApproval.revoke(ORG) is False
        assert [entry["kind"] for entry in entries(history)] == [
            History.APPROVED, History.REVOKED]

    def test_a_via_outside_the_five_is_refused(self, organizations):
        with pytest.raises(ValueError):
            OrganizationApproval.approve(ORG, "a-friend", by=ADMIN.email)

    def test_is_approved_reads_an_absent_field_as_not(self):
        assert not OrganizationApproval.is_approved(organization())
        assert not OrganizationApproval.is_approved(None)
        assert OrganizationApproval.is_approved(organization(approval={"at": "t", "via": "x"}))


class TestWhatIsRecorded:
    @pytest.fixture
    def organizations(self, monkeypatch, history):
        return install_organizations(monkeypatch, FakeOrganizations(organization(), approved=False))

    def test_the_site_admin_is_not_named_in_the_organizations_history(
            self, organizations, history):
        OrganizationApproval.approve(ORG, "site_admin", by=ADMIN.email)
        OrganizationApproval.revoke(ORG)

        approved, revoked = entries(history)
        assert (approved["actor"], revoked["actor"]) == (None, None)
        assert approved["action"] == revoked["action"] == History.APPROVE_ORGANIZATION
        assert (approved["kind"], revoked["kind"]) == ("approved", "revoked")
        assert approved["detail"] == {"via": "site_admin"}
        assert revoked["detail"] == {"via": "site_admin"}

    def test_the_redeemer_of_a_link_is_the_actor(self, organizations, history):
        OrganizationApproval.approve(ORG, "link", by="redeemer@example.com", link_id="link-9")

        [entry] = entries(history)
        assert entry["actor"] == "redeemer@example.com"
        assert entry["detail"] == {"via": "link"}

    def test_no_other_way_names_its_approver(self, monkeypatch, history):
        for via in ("created_by_site_admin", "existing", "operator"):
            install_organizations(
                monkeypatch, FakeOrganizations(organization(), approved=False))
            history.docs.clear()

            OrganizationApproval.approve(ORG, via, by="someone@example.com")

            [entry] = entries(history)
            assert entry["actor"] is None, via
            assert entry["detail"] == {"via": via}


class TestTheSiteAdminsList:
    def test_unset_is_nobody(self, monkeypatch):
        monkeypatch.delenv(SiteAdmin.SITE_ADMIN_EMAILS_VAR, raising=False)

        assert SiteAdmin.site_admin_emails() == frozenset()
        assert not SiteAdmin.is_site_admin(ADMIN.email)
        assert not SiteAdmin.is_site_admin("")
        assert not SiteAdmin.is_site_admin(None)

    @pytest.mark.parametrize("value", ["", "   ", " , ,"])
    def test_empty_is_nobody(self, monkeypatch, value):
        monkeypatch.setenv(SiteAdmin.SITE_ADMIN_EMAILS_VAR, value)

        assert SiteAdmin.site_admin_emails() == frozenset()
        assert not SiteAdmin.is_site_admin(ADMIN.email)

    def test_spaces_and_capitals_change_nothing(self, monkeypatch):
        monkeypatch.setenv(SiteAdmin.SITE_ADMIN_EMAILS_VAR, "  Admin@Example.com , other@example.com,")

        assert SiteAdmin.site_admin_emails() == {"admin@example.com", "other@example.com"}
        assert SiteAdmin.is_site_admin("ADMIN@example.COM ")
        assert not SiteAdmin.is_site_admin(STRANGER.email)

    def test_an_entry_that_is_not_an_address_is_refused_by_its_position_alone(self, monkeypatch):
        monkeypatch.setenv(SiteAdmin.SITE_ADMIN_EMAILS_VAR, "a@example.com, not-an-address-secret")

        with pytest.raises(SiteAdmin.SiteAdminConfigError) as refused:
            SiteAdmin.site_admin_emails()

        assert "position 2" in str(refused.value)
        assert "not-an-address-secret" not in str(refused.value)
        assert "a@example.com" not in str(refused.value)
        assert SiteAdmin.is_site_admin("a@example.com"), "the valid entries still name themselves"
        assert not SiteAdmin.is_site_admin("not-an-address-secret")

    def test_the_refusal_for_anyone_else_is_a_403_with_its_sentence(self, monkeypatch):
        monkeypatch.delenv(SiteAdmin.SITE_ADMIN_EMAILS_VAR, raising=False)

        with pytest.raises(ForbiddenError) as refused:
            SiteAdmin.site_admin_refusal(STRANGER.email)

        assert (refused.value.status, refused.value.message) == (403, NOT_THE_SITE_ADMIN)


class TestCreatingAnOrganization:
    @pytest.fixture
    def organizations(self, monkeypatch, history):
        organizations = install_organizations(monkeypatch, FakeOrganizations(approved=False))
        accounts = {person.email: person for person in (OWNER, ADMIN, STRANGER)}
        monkeypatch.setattr(UsersApi, "get_user", lambda email: accounts.get(email))
        monkeypatch.setattr(OrgsApi, "_refuse_a_name_you_already_hold", lambda *_args: None)
        return organizations

    def test_a_site_admin_creates_it_approved_in_the_same_insert(
            self, organizations, history, site_admins):
        OrgsApi.create_organization(ADMIN.email, "Ember Markets")

        [(_query, inserted)] = organizations.writes
        assert inserted["approval"]["via"] == "created_by_site_admin"
        assert inserted["approval"]["by"] == ADMIN.email
        assert [document["name"] for document in organizations.docs] == ["Ember Markets"]

    def test_a_site_admins_organization_records_its_approval_in_its_history(
            self, organizations, history, site_admins):
        org_id = OrgsApi.create_organization(ADMIN.email, "Ember Markets")

        [entry] = [doc for doc in history.docs if doc.get("organization_id") == org_id]
        assert entry["action"] == History.APPROVE_ORGANIZATION
        assert entry["kind"] == History.APPROVED
        assert entry["detail"] == {"via": "created_by_site_admin"}
        assert entry.get("actor") is None

    def test_a_retried_claim_that_finds_it_made_records_nothing_again(
            self, organizations, history, site_admins, monkeypatch):
        OrgsApi.create_organization(ADMIN.email, "Ember Markets", org_id="org-fixed")

        def already_made(_document):
            raise DuplicateKeyError("E11000 duplicate key error")

        monkeypatch.setattr(organizations, "insert_one", already_made)

        OrgsApi.create_organization(ADMIN.email, "Ember Markets", org_id="org-fixed")

        assert len(history.docs) == 1

    def test_anyone_else_creates_it_unapproved_and_records_nothing(
            self, organizations, history, site_admins):
        OrgsApi.create_organization(OWNER.email, "Ember Markets")

        assert "approval" not in organizations.docs[0]
        assert history.docs == []

    def test_with_no_site_admin_named_it_is_unapproved(self, organizations, monkeypatch):
        monkeypatch.delenv(SiteAdmin.SITE_ADMIN_EMAILS_VAR, raising=False)

        OrgsApi.create_organization(ADMIN.email, "Ember Markets")

        assert "approval" not in organizations.docs[0]


class TestTheOrganizationsList:
    def test_it_serves_whether_each_is_approved_and_nothing_more_of_the_approval(
            self, monkeypatch):
        install_organizations(monkeypatch, FakeOrganizations(
            organization(id="org-yes", approval={
                "at": "2026-02-01T00:00:00+00:00", "by": ADMIN.email, "via": "site_admin"}),
            organization(id="org-no", _id="mongo-2"), approved=False))
        monkeypatch.setattr(UsersApi, "get_user", lambda email: OWNER)
        accounts_by_id(monkeypatch, lambda user_id: OWNER if user_id == OWNER.id else None)
        monkeypatch.setattr(OrgsApi, "markets_collection", SimpleNamespace(
            find=lambda *_args, **_kwargs: []))

        served = {org["id"]: org for org in OrgsApi.get_organizations_for_user(OWNER.email)}

        assert served["org-yes"]["approved"] is True
        assert served["org-no"]["approved"] is False
        assert all("approval" not in org for org in served.values())


class TestReadingOneOrganization:
    def test_a_member_is_told_whether_it_is_approved_and_never_by_whom(self, monkeypatch):
        install_organizations(monkeypatch, FakeOrganizations(
            organization(people={OWNER.id: "owner", STRANGER.id: "member"}, approval={
                "at": "2026-02-01T00:00:00+00:00", "by": ADMIN.email, "via": "site_admin"}),
            approved=False))
        monkeypatch.setattr(UsersApi, "get_user", lambda email: STRANGER)

        served = OrgsApi.read_organization(ORG, STRANGER.email)

        assert served["approved"] is True
        assert "approval" not in served
        assert ADMIN.email not in str(served)

    def test_an_unapproved_one_says_so(self, monkeypatch):
        install_organizations(monkeypatch, FakeOrganizations(organization(), approved=False))
        monkeypatch.setattr(UsersApi, "get_user", lambda email: OWNER)

        served = OrgsApi.read_organization(ORG, OWNER.email)

        assert served["approved"] is False
        assert "approval" not in served


class TestTheRoutes:
    """The site admin's routes, and ``/check-session``'s answer."""

    @pytest.fixture
    def world(self, monkeypatch, history, site_admins):
        skip_without_real_dependencies()
        import app as app_module
        import api.site_admin_organizations as SiteAdminOrganizations

        organizations = install_organizations(monkeypatch, FakeOrganizations(
            organization(id="org-b", _id="m-b", name="beta Markets",
                         people={OWNER.id: "owner"}),
            organization(id="org-a", _id="m-a", name="Alpha Markets",
                         people={STRANGER.id: "owner"}, approval={
                             "at": "2026-02-01T00:00:00+00:00", "by": ADMIN.email,
                             "via": "site_admin"}),
            organization(id="org-gone", _id="m-g", name="Going",
                         deleting={"at": "t", "by": None, "trail_id": "x"}),
            approved=False))
        monkeypatch.setattr(SiteAdminOrganizations, "organizations_collection", organizations)
        pipelines = []

        def aggregate(pipeline):
            pipelines.append(pipeline)
            return iter([{"_id": "org-a", "count": 3}])

        monkeypatch.setattr(
            SiteAdminOrganizations, "markets_collection", SimpleNamespace(aggregate=aggregate))
        owner_reads = []
        accounts = {person.id: person for person in (OWNER, STRANGER)}

        def users_by_ids(user_ids):
            owner_reads.append(list(user_ids))
            return {user_id: accounts[user_id] for user_id in user_ids if user_id in accounts}

        monkeypatch.setattr(UsersApi, "get_users_by_ids", users_by_ids)
        people = {person.email: SimpleNamespace(
            **vars(person), is_active=True, is_authenticated=True, is_anonymous=False,
            get_id=lambda email=person.email: email) for person in (OWNER, ADMIN, STRANGER)}
        monkeypatch.setattr(UsersApi, "get_user", people.get)
        monkeypatch.setattr(app_module.login_manager, "session_protection", None)
        sessions_load_through_get_user(monkeypatch)
        client = app_module.app.test_client()

        def as_person(person):
            with client.session_transaction() as session:
                session["_user_id"] = person.email
                session["_fresh"] = True
            return client

        return SimpleNamespace(
            organizations=organizations, as_person=as_person, pipelines=pipelines,
            owner_reads=owner_reads, client=client)

    def test_the_list_is_every_live_organization_by_name_casefolded(self, world):
        response = world.as_person(ADMIN).get("/site-admin/organizations")

        assert response.status_code == 200
        assert response.get_json() == {"organizations": [
            {"id": "org-a", "name": "Alpha Markets", "ownerEmail": STRANGER.email,
             "marketCount": 3, "approved": True, "approvedAt": "2026-02-01T00:00:00+00:00",
             "approvedVia": "site_admin", "approvedBy": ADMIN.email},
            {"id": "org-b", "name": "beta Markets", "ownerEmail": OWNER.email,
             "marketCount": 0, "approved": False, "approvedAt": None, "approvedVia": None,
             "approvedBy": None},
        ]}

    def test_the_list_is_three_reads_however_many_organizations(self, world):
        world.as_person(ADMIN).get("/site-admin/organizations")

        assert len(world.organizations.queries) == 1
        assert len(world.owner_reads) == 1
        assert len(world.pipelines) == 1

    def test_approving_answers_the_row_and_records(self, world, history):
        response = world.as_person(ADMIN).put("/site-admin/organizations/org-b/approval")

        assert response.status_code == 200
        row = response.get_json()
        assert (row["id"], row["approved"], row["approvedVia"]) == ("org-b", True, "site_admin")
        stored = next(doc for doc in world.organizations.docs if doc["id"] == "org-b")
        assert stored["approval"]["by"] == ADMIN.email
        assert [entry["kind"] for entry in entries_of(history, "org-b")] == ["approved"]

    def test_approving_twice_answers_the_same_row_and_records_once(self, world, history):
        first = world.as_person(ADMIN).put("/site-admin/organizations/org-b/approval")
        second = world.as_person(ADMIN).put("/site-admin/organizations/org-b/approval")

        assert second.status_code == 200
        assert second.get_json() == first.get_json()
        assert len(entries_of(history, "org-b")) == 1

    def test_revoking_answers_the_row_and_records(self, world, history):
        response = world.as_person(ADMIN).delete("/site-admin/organizations/org-a/approval")

        assert response.status_code == 200
        assert response.get_json()["approved"] is False
        assert [entry["kind"] for entry in entries_of(history, "org-a")] == ["revoked"]
        assert world.as_person(ADMIN).delete(
            "/site-admin/organizations/org-a/approval").status_code == 200
        assert len(entries_of(history, "org-a")) == 1

    @pytest.mark.parametrize("org_id", ["org-nope", "org-gone"])
    @pytest.mark.parametrize("method", ["put", "delete"])
    def test_an_organization_that_is_not_live_is_a_404(self, world, org_id, method):
        response = getattr(world.as_person(ADMIN), method)(
            f"/site-admin/organizations/{org_id}/approval")

        assert response.status_code == 404
        assert response.get_json() == {"error": "Organization not found"}

    @pytest.mark.parametrize("method,path", [
        ("get", "/site-admin/organizations"),
        ("put", "/site-admin/organizations/org-b/approval"),
        ("delete", "/site-admin/organizations/org-b/approval"),
    ])
    def test_anyone_else_is_a_403_before_anything_is_read(self, world, method, path):
        response = getattr(world.as_person(STRANGER), method)(path)

        assert response.status_code == 403
        assert response.get_json() == {"error": NOT_THE_SITE_ADMIN}
        assert world.organizations.queries == []
        assert world.organizations.writes == []
        assert world.owner_reads == [] and world.pipelines == []

    @pytest.mark.parametrize("method,path", [
        ("get", "/site-admin/organizations"),
        ("put", "/site-admin/organizations/org-b/approval"),
        ("delete", "/site-admin/organizations/org-b/approval"),
    ])
    def test_with_no_site_admin_named_every_route_is_a_403(self, world, monkeypatch, method, path):
        monkeypatch.delenv(SiteAdmin.SITE_ADMIN_EMAILS_VAR)

        assert getattr(world.as_person(ADMIN), method)(path).status_code == 403

    @pytest.mark.parametrize("method,path", [
        ("get", "/site-admin/organizations"),
        ("put", "/site-admin/organizations/org-b/approval"),
        ("delete", "/site-admin/organizations/org-b/approval"),
    ])
    def test_signed_out_is_a_401(self, world, method, path):
        assert getattr(world.client, method)(path).status_code == 401

    def test_check_session_says_whether_the_account_is_the_site_admin(self, world):
        assert world.as_person(ADMIN).get("/check-session").get_json() == {
            "email": ADMIN.email, "siteAdmin": True}
        assert world.as_person(STRANGER).get("/check-session").get_json() == {
            "email": STRANGER.email, "siteAdmin": False}


def entries_of(history, org_id):
    return [doc for doc in history.docs if doc.get("organization_id") == org_id]
