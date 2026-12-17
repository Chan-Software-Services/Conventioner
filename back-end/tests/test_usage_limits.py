"""What an organization or an account may hold, and what a caller may ask in a day (T832).

``usage_limits`` holds every limit and every sentence; the markets, the organizations and the
floorplan bytes are refused where a market, an organization or an upload is made, and the sign-up
day count joins ``sign_in_limits``. ``DISABLE_USAGE_LIMITS`` is the local switch that turns the
quotas and the daily caps off (never the answer and note lengths, never the sign-up day count), and
a deployed host refuses it.
"""
import io
import logging
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from conftest import (
    FakeAttemptsCollection,
    FakeGridFS,
    FakeOrganizations,
    FakeSlugMarketsCollection,
    install_organizations,
    sessions_load_through_get_user,
    skip_without_real_dependencies,
    stored_market,
)
from test_reading_the_history import PagedHistory
from test_the_organizations_history import History_ as OrganizationsHistory

skip_without_real_dependencies()

import api.markets as MarketsApi
import api.organizations as OrgsApi
import api.floorplans as FloorplansApi
import app as app_module
import history as History
import services.gridfs_service as GridfsService
import sign_in_limits
import usage_limits
import utils.deployment as Deployment
from client_errors import BadRequestError
from datatypes import MarketPhase
from tombstone import DELETING, new_tombstone

DISABLE = "DISABLE_USAGE_LIMITS"
OWNER = SimpleNamespace(id="user-owner", email="owner@example.com")
ORG = "org-1"
NOW = datetime(2026, 11, 3, 12, 0, tzinfo=timezone.utc)
MB = 1_000_000


@pytest.fixture(autouse=True)
def limits_on(monkeypatch):
    """The suite's own state: the switch off, so every test of a quota meets it."""
    monkeypatch.delenv(DISABLE, raising=False)


# The switch


class TestTheSwitch:
    def test_the_limits_are_on_by_default(self):
        assert usage_limits.limits_on() is True

    @pytest.mark.parametrize("value", ["true", "1", " TRUE ", "True"])
    def test_the_switch_turns_them_off(self, monkeypatch, value):
        monkeypatch.setenv(DISABLE, value)

        assert usage_limits.limits_on() is False

    @pytest.mark.parametrize("value", ["", "false", "0", "no"])
    def test_any_other_value_leaves_them_on(self, monkeypatch, value):
        monkeypatch.setenv(DISABLE, value)

        assert usage_limits.limits_on() is True

    def test_it_is_one_of_the_local_switches(self):
        assert DISABLE in Deployment.LOCAL_SWITCHES

    def test_a_deployed_host_refuses_it_and_names_what_it_turns_off(self, monkeypatch):
        monkeypatch.setenv("VERCEL", "1")
        monkeypatch.setenv(DISABLE, "true")

        with pytest.raises(Deployment.LocalSwitchOnDeployedHostError) as refused:
            Deployment.assert_no_local_switch_on_deployed_host()

        message = str(refused.value)
        assert "DISABLE_USAGE_LIMITS" in message
        assert "DISABLE_USAGE_LIMITS turns off the usage limits" in message

    def test_a_local_boot_with_the_limits_off_says_so(self, monkeypatch, caplog):
        monkeypatch.setenv(DISABLE, "true")
        caplog.set_level(logging.WARNING, logger="usage_limits")

        usage_limits.warn_when_off()

        warned = " ".join(record.getMessage() for record in caplog.records)
        assert DISABLE in warned

    def test_a_boot_with_the_limits_on_says_nothing(self, caplog):
        caplog.set_level(logging.WARNING, logger="usage_limits")

        usage_limits.warn_when_off()

        assert caplog.records == []


# The numbers and the sentences


class TestTheTable:
    def test_the_limits_are_the_spec_s(self):
        assert usage_limits.MARKETS_PER_ORGANIZATION == 50
        assert usage_limits.ORGANIZATIONS_OWNED_PER_ACCOUNT == 10
        assert usage_limits.FLOORPLAN_BYTES_PER_ORGANIZATION == 200 * MB
        assert usage_limits.APPLICATIONS_PER_MARKET == 2_000
        assert usage_limits.ANSWER_CHARACTERS == 10_000
        assert usage_limits.NOTE_CHARACTERS == 10_000
        assert usage_limits.ASSIGNMENT_RUNS_PER_ORGANIZATION_DAY == 50
        assert usage_limits.TYPESAFE_PROPOSALS_PER_ORGANIZATION_DAY == 20
        assert sign_in_limits.SIGN_UP_PER_CALLER_DAY.attempts == 100

    def test_the_sentences_are_the_spec_s(self):
        assert usage_limits.markets_refusal("Ember Markets", lambda: 50) == (
            "Ember Markets holds 50 markets, the most an organization may hold. "
            "Delete a market it no longer needs to make room.")
        assert usage_limits.organizations_refusal(lambda: 10) == (
            "You own 10 organizations, the most one account may own. "
            "Delete one you no longer need to make room.")
        assert usage_limits.floorplan_bytes_refusal(
            "Ember Markets", lambda: 197_900_000, 4 * MB) == (
            "Ember Markets's floorplans take 197 MB of the 200 MB an organization may store. "
            "Remove a floorplan it no longer needs, or send a smaller file.")
        assert usage_limits.applications_refusal(lambda: 2_000) == (
            "This market holds 2,000 applications, the most a market may hold.")
        assert usage_limits.import_refusal(lambda: 1_900, 250) == (
            "This file would bring the market to 2,150 applications, past the 2,000 a market "
            "may hold. Send a smaller file, or take the rest in another market.")
        assert usage_limits.answer_refusal("Booth size", "x" * 10_001) == (
            "'Booth size' can be at most 10,000 characters.")
        assert usage_limits.note_refusal("x" * 10_001) == (
            "A note can be at most 10,000 characters.")


class TestAQuotaIsRefusedPastItsLimitAndNotAtIt:
    def test_markets(self):
        assert usage_limits.markets_refusal("Org", lambda: 49) is None
        assert usage_limits.markets_refusal("Org", lambda: 50) is not None

    def test_organizations(self):
        assert usage_limits.organizations_refusal(lambda: 9) is None
        assert usage_limits.organizations_refusal(lambda: 10) is not None

    def test_floorplan_bytes_to_exactly_the_limit(self):
        limit = usage_limits.FLOORPLAN_BYTES_PER_ORGANIZATION
        assert usage_limits.floorplan_bytes_refusal("Org", lambda: limit - 10, 10) is None
        assert usage_limits.floorplan_bytes_refusal("Org", lambda: limit - 10, 11) is not None

    def test_applications(self):
        assert usage_limits.applications_refusal(lambda: 1_999) is None
        assert usage_limits.applications_refusal(lambda: 2_000) is not None

    def test_an_import_may_bring_the_market_to_its_limit(self):
        assert usage_limits.import_refusal(lambda: 1_900, 100) is None
        assert usage_limits.import_refusal(lambda: 1_900, 101) is not None

    def test_a_text_of_exactly_the_limit_is_taken(self):
        assert usage_limits.answer_refusal("Booth size", "x" * 10_000) is None
        assert usage_limits.note_refusal("x" * 10_000) is None

    @pytest.mark.parametrize("refusal", [
        lambda: usage_limits.markets_refusal("Org", lambda: 10**6),
        lambda: usage_limits.organizations_refusal(lambda: 10**6),
        lambda: usage_limits.floorplan_bytes_refusal("Org", lambda: 10**9, 1),
        lambda: usage_limits.applications_refusal(lambda: 10**6),
        lambda: usage_limits.import_refusal(lambda: 10**6, 1),
    ])
    def test_the_switch_off_refuses_nothing_and_counts_nothing(self, monkeypatch, refusal):
        monkeypatch.setenv(DISABLE, "true")

        assert refusal() is None

    def test_the_switch_off_never_runs_a_count(self, monkeypatch):
        monkeypatch.setenv(DISABLE, "true")

        def count():
            raise AssertionError("a count ran while the limits were off")

        assert usage_limits.markets_refusal("Org", count) is None
        assert usage_limits.organizations_refusal(count) is None
        assert usage_limits.floorplan_bytes_refusal("Org", count, 1) is None
        assert usage_limits.applications_refusal(count) is None
        assert usage_limits.import_refusal(count, 1) is None

    def test_the_text_lengths_hold_with_the_switch_off(self, monkeypatch):
        monkeypatch.setenv(DISABLE, "true")

        assert usage_limits.answer_refusal("Booth size", "x" * 10_001) is not None
        assert usage_limits.note_refusal("x" * 10_001) is not None


# The daily caps


class TestTheDailyCaps:
    @pytest.fixture
    def attempts(self, monkeypatch):
        fake = FakeAttemptsCollection()
        monkeypatch.setattr(sign_in_limits, "attempts_collection", fake)
        return fake

    def test_the_fifty_first_assignment_run_of_a_day_is_refused(self, attempts):
        for _ in range(50):
            assert usage_limits.daily_cap_refusal(
                usage_limits.ASSIGNMENT_RUNS, ORG, NOW) is None

        assert usage_limits.daily_cap_refusal(usage_limits.ASSIGNMENT_RUNS, ORG, NOW) is not None

    def test_the_twenty_first_typesafe_check_of_a_day_is_refused(self, attempts):
        for _ in range(20):
            assert usage_limits.daily_cap_refusal(
                usage_limits.TYPESAFE_PROPOSALS, ORG, NOW) is None

        assert usage_limits.daily_cap_refusal(usage_limits.TYPESAFE_PROPOSALS, ORG, NOW) is not None

    def test_another_organization_has_its_own_count(self, attempts):
        for _ in range(51):
            usage_limits.daily_cap_refusal(usage_limits.ASSIGNMENT_RUNS, ORG, NOW)

        assert usage_limits.daily_cap_refusal(
            usage_limits.ASSIGNMENT_RUNS, "org-2", NOW) is None

    def test_the_next_utc_day_counts_afresh(self, attempts):
        for _ in range(51):
            usage_limits.daily_cap_refusal(usage_limits.ASSIGNMENT_RUNS, ORG, NOW)

        tomorrow = datetime(2026, 11, 4, 0, 0, tzinfo=timezone.utc)
        assert usage_limits.daily_cap_refusal(
            usage_limits.ASSIGNMENT_RUNS, ORG, tomorrow) is None

    def test_the_wait_is_the_seconds_to_the_end_of_the_utc_day(self, attempts):
        for _ in range(50):
            usage_limits.daily_cap_refusal(usage_limits.ASSIGNMENT_RUNS, ORG, NOW)

        assert usage_limits.daily_cap_refusal(
            usage_limits.ASSIGNMENT_RUNS, ORG, NOW) == 12 * 3600

    def test_the_switch_off_counts_nothing_and_refuses_nothing(self, attempts, monkeypatch):
        monkeypatch.setenv(DISABLE, "true")

        for _ in range(60):
            assert usage_limits.daily_cap_refusal(
                usage_limits.ASSIGNMENT_RUNS, ORG, NOW) is None

        assert attempts.docs == {}

    def test_the_assignment_answer_is_the_429_with_its_sentence_and_wait(self, attempts):
        for _ in range(50):
            usage_limits.assignment_runs_refusal(ORG, "Ember Markets", NOW)

        with_app = app_module.app
        with with_app.test_request_context():
            response, status = usage_limits.assignment_runs_refusal(ORG, "Ember Markets", NOW)

        assert status == 429
        assert response.get_json() == {"error": (
            "Ember Markets has run the assignment 50 times today, the most a day allows. "
            "It can run again in 12 hours.")}
        assert response.headers["Retry-After"] == str(12 * 3600)

    def test_an_organization_name_with_braces_is_read_as_it_is(self, attempts):
        for _ in range(50):
            usage_limits.assignment_runs_refusal(ORG, "{wait} Fair {0}", NOW)

        with app_module.app.test_request_context():
            response, _status = usage_limits.assignment_runs_refusal(ORG, "{wait} Fair {0}", NOW)

        assert response.get_json()["error"].startswith("{wait} Fair {0} has run the assignment")

    def test_a_cap_that_is_not_met_answers_nothing(self, attempts):
        assert usage_limits.assignment_runs_refusal(ORG, "Ember Markets", NOW) is None


# The markets quota, at the create


class TestTheMarketsQuota:
    @pytest.fixture
    def world(self, monkeypatch):
        history = PagedHistory()
        monkeypatch.setattr(History, "history_collection", history)
        organizations = install_organizations(monkeypatch, FakeOrganizations(
            {"_id": "o1", "id": ORG, "name": "Ember Markets", "people": {OWNER.id: "owner"},
             "markets": []},
            {"_id": "o2", "id": "org-2", "name": "Harbour Fair", "people": {OWNER.id: "owner"},
             "markets": []}))
        markets = FakeSlugMarketsCollection([])
        created = []

        def create_market(market, _email):
            created.append(market)
            return None, "market-new"

        monkeypatch.setattr(MarketsApi, "markets_collection", markets)
        monkeypatch.setattr(MarketsApi, "organization_refusal", lambda *_args: None)
        monkeypatch.setattr(MarketsApi, "create_market", create_market)
        return SimpleNamespace(markets=markets, created=created, organizations=organizations,
                               history=history)

    def hold(self, world, organization, count, phase=MarketPhase.DRAFT, **overrides):
        for number in range(count):
            world.markets.docs.append(stored_market(
                phase, id=f"{organization}-m{number}-{len(world.markets.docs)}",
                organizationId=organization, **overrides))

    def create(self, organization=ORG):
        return MarketsApi.create_owned_market(OWNER, {
            "name": "Spring Fair", "organization_id": organization,
            "creation_date": "2026-11-01T00:00:00Z"})

    def test_the_fiftieth_market_is_made(self, world):
        self.hold(world, ORG, 49)

        assert self.create() == "market-new"

    def test_the_fifty_first_is_refused_with_its_sentence_and_nothing_is_written(self, world):
        self.hold(world, ORG, 50)

        with pytest.raises(BadRequestError) as refused:
            self.create()

        assert refused.value.status == 400
        assert refused.value.message == (
            "Ember Markets holds 50 markets, the most an organization may hold. "
            "Delete a market it no longer needs to make room.")
        assert world.created == []
        assert world.history.docs == []

    def test_a_market_of_any_phase_counts(self, world):
        for phase in MarketPhase:
            self.hold(world, ORG, 1, phase=phase)
        self.hold(world, ORG, 50 - len(MarketPhase))

        with pytest.raises(BadRequestError):
            self.create()

    def test_another_organizations_markets_are_not_counted(self, world):
        self.hold(world, "org-2", 50)
        self.hold(world, ORG, 3)

        assert self.create() == "market-new"

    def test_a_market_being_deleted_is_not_counted(self, world):
        self.hold(world, ORG, 49)
        self.hold(world, ORG, 1, **{DELETING: new_tombstone(OWNER.email)})

        assert self.create() == "market-new"

    def test_a_request_ahead_in_the_queue_takes_the_last_place(self, world, quota_reservations):
        self.hold(world, ORG, 49)

        with usage_limits.reservation(usage_limits.markets_key(ORG)):
            with pytest.raises(BadRequestError):
                self.create()

        assert world.created == []
        assert self.create() == "market-new"
        assert quota_reservations.docs == {}

    def test_the_switch_off_makes_the_fifty_first(self, world, monkeypatch):
        monkeypatch.setenv(DISABLE, "true")
        self.hold(world, ORG, 60)

        assert self.create() == "market-new"


# The organizations quota, at the create


class TestTheOrganizationsQuota:
    OTHER = SimpleNamespace(id="user-other", email="other@example.com")

    @pytest.fixture
    def stored(self, monkeypatch):
        organizations = install_organizations(monkeypatch, FakeOrganizations())
        people = {person.email: person for person in (OWNER, self.OTHER)}
        monkeypatch.setattr(OrgsApi.UsersApi, "get_user", people.get)
        monkeypatch.setattr(History, "history_collection", OrganizationsHistory())
        return organizations

    def hold(self, organizations, person, count, role="owner", **overrides):
        for _ in range(count):
            number = len(organizations.docs)
            organizations.docs.append({
                "_id": f"o{number}", "id": f"org-{number}", "name": f"Organization {number}",
                "people": {person.id: role}, "markets": [], **overrides})

    def test_the_tenth_organization_is_made(self, stored):
        self.hold(stored, OWNER, 9)

        assert OrgsApi.create_organization(OWNER.email, "Tenth")

    def test_the_eleventh_is_refused_with_its_sentence_and_nothing_is_written(self, stored):
        self.hold(stored, OWNER, 10)

        with pytest.raises(BadRequestError) as refused:
            OrgsApi.create_organization(OWNER.email, "Eleventh")

        assert refused.value.status == 400
        assert refused.value.message == (
            "You own 10 organizations, the most one account may own. "
            "Delete one you no longer need to make room.")
        assert stored.writes == []

    def test_organizations_held_as_admin_or_member_are_not_owned(self, stored):
        self.hold(stored, OWNER, 9)
        self.hold(stored, OWNER, 5, role="admin")
        self.hold(stored, OWNER, 5, role="member")

        assert OrgsApi.create_organization(OWNER.email, "Tenth")

    def test_another_accounts_organizations_are_not_counted(self, stored):
        self.hold(stored, self.OTHER, 10)

        assert OrgsApi.create_organization(OWNER.email, "First")

    def test_an_organization_being_deleted_is_not_counted(self, stored):
        self.hold(stored, OWNER, 9)
        self.hold(stored, OWNER, 1, **{DELETING: new_tombstone(OWNER.email)})

        assert OrgsApi.create_organization(OWNER.email, "Tenth")

    def test_the_organization_a_claim_is_making_is_not_counted_against_itself(self, stored):
        """The approval link's new organization is made with an id fixed by the link, so a retry
        that finds its own row met the limit by itself: it is not counted."""
        self.hold(stored, OWNER, 9)
        stored.docs.append({
            "_id": "fixed", "id": "org-fixed", "name": "Linked", "people": {OWNER.id: "owner"},
            "markets": []})

        assert OrgsApi._organizations_owned_by(OWNER.id, None) == 10
        assert OrgsApi._organizations_owned_by(OWNER.id, "org-fixed") == 9

    def test_a_fixed_id_new_organization_past_the_limit_is_refused(self, stored):
        self.hold(stored, OWNER, 10)

        with pytest.raises(BadRequestError):
            OrgsApi.create_organization(OWNER.email, "Linked", org_id="org-fixed")

    def test_the_switch_off_makes_the_eleventh(self, stored, monkeypatch):
        monkeypatch.setenv(DISABLE, "true")
        self.hold(stored, OWNER, 12)

        assert OrgsApi.create_organization(OWNER.email, "Thirteenth")


# The floorplan bytes quota, at the upload


PNG_HEADER = b"\x89PNG\r\n\x1a\n"


def png_of(length):
    """A file of ``length`` bytes that reads as a PNG by its first bytes."""
    return PNG_HEADER + b"\0" * (length - len(PNG_HEADER))


class TestTheFloorplanBytesQuota:
    @pytest.fixture
    def world(self, monkeypatch):
        import test_floorplan_access as Access

        images = FakeGridFS()
        monkeypatch.setattr(GridfsService, "_fs", images)
        monkeypatch.setattr(History, "history_collection", PagedHistory())
        install_organizations(monkeypatch, FakeOrganizations(
            {"_id": "o1", "id": ORG, "name": "Ember Markets", "people": {"user-owner": "owner"},
             "markets": []},
            {"_id": "o2", "id": "org-2", "name": "Harbour Fair",
             "people": {"user-owner": "owner"}, "markets": []}))
        markets = FakeSlugMarketsCollection([
            stored_market(MarketPhase.DRAFT, id="m1", organizationId=ORG,
                          roles={"user-owner": "owner"}),
            stored_market(MarketPhase.DRAFT, id="m2", organizationId=ORG,
                          roles={"user-owner": "owner"}),
            stored_market(MarketPhase.DRAFT, id="m3", organizationId="org-2",
                          roles={"user-owner": "owner"}),
        ])
        monkeypatch.setattr(MarketsApi, "markets_collection", markets)
        monkeypatch.setattr(Access, "ACCOUNTS", {**Access.ACCOUNTS})
        return SimpleNamespace(images=images, markets=markets, access=Access)

    @pytest.fixture
    def client(self, world, sign_in_for_usage):
        return sign_in_for_usage("owner@example.com")

    def store(self, world, market, length):
        GridfsService._fs.put(b"\0" * length, filename="old.png", metadata={"marketId": market})

    def upload(self, client, market, data, name="hall.png", kind="image/png"):
        return client.post(
            "/floorplans/upload",
            data={"market_id": market, "file": (io.BytesIO(data), name, kind)},
            content_type="multipart/form-data")

    def test_an_upload_to_exactly_the_limit_is_stored(self, world, client):
        self.store(world, "m1", 196 * MB)

        response = self.upload(client, "m2", png_of(4 * MB))

        assert response.status_code == 201

    def test_an_upload_past_the_limit_is_refused_with_its_sentence_and_nothing_is_stored(
            self, world, client):
        self.store(world, "m1", 196 * MB + 1)
        stored_before = len(world.images.files)

        response = self.upload(client, "m2", png_of(4 * MB))

        assert response.status_code == 400
        assert response.get_json() == {"error": (
            "Ember Markets's floorplans take 196 MB of the 200 MB an organization may store. "
            "Remove a floorplan it no longer needs, or send a smaller file.")}
        assert len(world.images.files) == stored_before

    def test_the_bytes_of_two_markets_of_one_organization_are_summed(self, world, client):
        self.store(world, "m1", 100 * MB)
        self.store(world, "m2", 97 * MB)

        response = self.upload(client, "m1", png_of(4 * MB))

        assert response.status_code == 400
        assert "take 197 MB of the 200 MB" in response.get_json()["error"]

    def test_another_organizations_bytes_are_not_summed(self, world, client):
        self.store(world, "m3", 199 * MB)

        response = self.upload(client, "m1", png_of(4 * MB))

        assert response.status_code == 201

    def test_a_pdf_is_judged_by_its_pages_total(self, world, client, monkeypatch):
        self.store(world, "m1", 190 * MB)
        monkeypatch.setattr(
            FloorplansApi, "pdf_to_images",
            lambda _pdf, **_k: [png_of(4 * MB), png_of(4 * MB), png_of(4 * MB)])
        stored_before = len(world.images.files)

        response = self.upload(client, "m1", b"%PDF-1.4", "hall.pdf", "application/pdf")

        assert response.status_code == 400
        assert len(world.images.files) == stored_before

    def test_a_pdf_whose_pages_fit_is_stored_whole(self, world, client, monkeypatch):
        self.store(world, "m1", 188 * MB)
        monkeypatch.setattr(
            FloorplansApi, "pdf_to_images",
            lambda _pdf, **_k: [png_of(4 * MB), png_of(4 * MB), png_of(4 * MB)])

        response = self.upload(client, "m1", b"%PDF-1.4", "hall.pdf", "application/pdf")

        assert response.status_code == 201
        assert len(response.get_json()["pages"]) == 3

    def test_a_market_being_deleted_does_not_count(self, world, client):
        world.markets.docs.append(stored_market(
            MarketPhase.DRAFT, id="m4", organizationId=ORG, **{DELETING: new_tombstone("x@y.z")}))
        self.store(world, "m4", 199 * MB)

        response = self.upload(client, "m1", png_of(4 * MB))

        assert response.status_code == 201

    def test_the_switch_off_reads_no_bytes(self, world, client, monkeypatch):
        monkeypatch.setenv(DISABLE, "true")
        self.store(world, "m1", 199 * MB)

        response = self.upload(client, "m1", png_of(4 * MB))

        assert response.status_code == 201


@pytest.fixture
def sign_in_for_usage(monkeypatch):
    """A client signed in as the one account the upload tests use."""
    import api.users as UsersApi

    monkeypatch.setattr(app_module.login_manager, "session_protection", None)
    sessions_load_through_get_user(monkeypatch)
    account = SimpleNamespace(
        id="user-owner", email="owner@example.com", is_active=True, is_authenticated=True,
        is_anonymous=False, get_id=lambda: "owner@example.com")
    monkeypatch.setattr(
        UsersApi, "get_user", lambda email: account if email == account.email else None)

    def signed_in(email):
        client = app_module.app.test_client()
        with client.session_transaction() as session:
            session["_user_id"] = email
            session["_fresh"] = True
        return client

    return signed_in


# The sign-up day count


class TestAReservationQueuesTheWritesOfOneQuota:
    """``reservation`` is a place in one quota subject's queue, held for a check and its write."""

    def test_the_first_place_has_nothing_ahead_and_leaves_the_collection_empty(
            self, quota_reservations):
        with usage_limits.reservation("markets:org") as ahead:
            assert ahead == 0
            assert len(quota_reservations.docs["markets:org"]["places"]) == 1
        assert quota_reservations.docs == {}

    def test_a_place_counts_the_weight_of_the_places_before_it(self, quota_reservations):
        with usage_limits.reservation("floorplan-bytes:org", 300):
            with usage_limits.reservation("floorplan-bytes:org", 50) as ahead:
                assert ahead == 300
                with usage_limits.reservation("floorplan-bytes:org", 7) as third:
                    assert third == 350
        assert quota_reservations.docs == {}

    def test_a_queue_is_one_subject_s(self, quota_reservations):
        with usage_limits.reservation("markets:one"):
            with usage_limits.reservation("markets:two") as ahead:
                assert ahead == 0

    def test_the_place_is_left_when_the_body_raises(self, quota_reservations):
        with pytest.raises(RuntimeError):
            with usage_limits.reservation("markets:org"):
                raise RuntimeError("the write failed")
        assert quota_reservations.docs == {}

    def test_a_place_older_than_the_drop_is_not_counted_and_is_pruned(
            self, quota_reservations, monkeypatch):
        clock = [1000.0]
        monkeypatch.setattr(usage_limits.time, "time", lambda: clock[0])
        with usage_limits.reservation("markets:org"):
            clock[0] += usage_limits.RESERVATION_SECONDS + 1
            with usage_limits.reservation("markets:org") as ahead:
                assert ahead == 0
                assert len(quota_reservations.docs["markets:org"]["places"]) == 1

    def test_the_limits_off_reserve_nothing(self, quota_reservations, monkeypatch):
        monkeypatch.setenv(DISABLE, "true")
        with usage_limits.reservation("markets:org") as ahead:
            assert ahead == 0
            assert quota_reservations.docs == {}


class TestTheSignUpDayCount:
    def test_it_is_a_hundred_a_day_per_caller(self):
        limit = sign_in_limits.SIGN_UP_PER_CALLER_DAY
        assert (limit.attempts, limit.window.total_seconds()) == (100, 86_400)
        assert limit in sign_in_limits.LIMITS

    def test_the_sign_up_bounds_carry_it(self):
        import api.users as UsersApi

        assert UsersApi._SIGN_UP.per_caller_day is sign_in_limits.SIGN_UP_PER_CALLER_DAY

    def test_the_hundred_and_first_request_of_a_day_is_refused(self, monkeypatch):
        attempts = FakeAttemptsCollection()
        monkeypatch.setattr(sign_in_limits, "attempts_collection", attempts)
        bounds = sign_in_limits.MailBounds(
            per_caller=sign_in_limits.SignInLimit(
                "t:caller", 1000, sign_in_limits.timedelta(hours=1)),
            per_caller_and_address=sign_in_limits.SIGN_UP_PER_CALLER_AND_ADDRESS,
            per_caller_and_address_hour=sign_in_limits.SIGN_UP_PER_CALLER_AND_ADDRESS_HOUR,
            per_address=sign_in_limits.SIGN_UP_PER_ADDRESS_HOUR,
            per_caller_day=sign_in_limits.SIGN_UP_PER_CALLER_DAY,
        )

        with app_module.app.test_request_context(environ_base={"REMOTE_ADDR": "203.0.113.7"}):
            refusals = [bounds.caller_refusal(NOW) for _ in range(101)]

        assert refusals[:100] == [None] * 100
        assert refusals[100] is not None
        assert refusals[100].seconds == 12 * 3600

    def test_the_day_count_holds_with_the_usage_switch_off(self, monkeypatch):
        """The sign-up day count is the sign-in limits', not a quota: the switch leaves it."""
        monkeypatch.setenv(DISABLE, "true")
        attempts = FakeAttemptsCollection()
        monkeypatch.setattr(sign_in_limits, "attempts_collection", attempts)
        bounds = sign_in_limits.MailBounds(
            per_caller=sign_in_limits.SignInLimit(
                "t:caller", 1000, sign_in_limits.timedelta(hours=1)),
            per_caller_and_address=sign_in_limits.SIGN_UP_PER_CALLER_AND_ADDRESS,
            per_caller_and_address_hour=sign_in_limits.SIGN_UP_PER_CALLER_AND_ADDRESS_HOUR,
            per_address=sign_in_limits.SIGN_UP_PER_ADDRESS_HOUR,
            per_caller_day=sign_in_limits.SIGN_UP_PER_CALLER_DAY,
        )

        with app_module.app.test_request_context(environ_base={"REMOTE_ADDR": "203.0.113.7"}):
            refusals = [bounds.caller_refusal(NOW) for _ in range(101)]

        assert refusals[100] is not None
