import copy
import uuid
from types import SimpleNamespace

import pytest

from conftest import COMPLETE_PLAN, IMPORT_TIME_STAND_INS, STUBBED_MODULES, stored_market
from real_mongo import harness

FIXTURE_PASSWORD = "fixture-password-1"


@pytest.fixture(scope="session")
def real_mongo_client():
    if STUBBED_MODULES:
        pytest.skip("requires the real backend dependencies; running on stubs for "
                    + ", ".join(sorted(STUBBED_MODULES)))
    server = harness.the_server()
    if server.skip:
        pytest.skip(server.skip)
    if server.fail:
        pytest.fail(server.fail, pytrace=False)
    from pymongo import MongoClient

    client = MongoClient(server.uri)
    yield client
    client.close()


@pytest.fixture
def real_db(real_mongo_client, monkeypatch):
    with harness.fresh_database(real_mongo_client) as db:
        harness.bind_handles(db, monkeypatch, IMPORT_TIME_STAND_INS)
        yield db


@pytest.fixture
def applications(real_db):
    import api.applications as ApplicationsApi

    return ApplicationsApi.applications_collection


@pytest.fixture
def market_records(real_db):
    import api.applicant_auth as ApplicantAuth
    import api.attendance as AttendanceApi
    import approval_links as ApprovalLinks
    import history as History
    import invitations as Invitations
    import payments as Payments
    import remembered_sign_ins as RememberedSignIns
    import services.gridfs_service as GridfsService
    import vendor_notes as VendorNotes

    return SimpleNamespace(
        approval_links=ApprovalLinks.approval_links_collection,
        invitations=Invitations.invitations_collection,
        attendance=AttendanceApi.attendance_collection,
        challenges=ApplicantAuth.challenges_collection,
        remembered=RememberedSignIns.remembered_collection,
        history=History.history_collection, notes=VendorNotes.vendor_notes_collection,
        placement_history=History.legacy_placement_collection,
        payments=Payments.payments_collection, amounts_owed=Payments.amounts_owed_collection,
        images=GridfsService._fs,
    )


@pytest.fixture
def sign_in_attempts(real_db):
    import sign_in_limits

    return sign_in_limits.attempts_collection


@pytest.fixture
def quota_reservations(real_db):
    import usage_limits

    return usage_limits.reservations_collection


@pytest.fixture
def organizer_sessions(real_db):
    import organizer_sessions as OrganizerSessions

    return OrganizerSessions.sessions_collection


@pytest.fixture
def connected_apps_held(real_db):
    import connected_apps.store as ConnectedAppStore

    return ConnectedAppStore.connections_collection, ConnectedAppStore.tokens_collection


@pytest.fixture
def client_documents_cache(real_db):
    import connected_apps.client_documents as ClientDocuments

    return ClientDocuments.documents_collection


@pytest.fixture
def connected_app_requests(real_db):
    import connected_apps.consent as ConnectedAppConsent

    return ConnectedAppConsent.requests_collection


@pytest.fixture
def human_check():
    return None


@pytest.fixture
def boot_indexes(real_db, monkeypatch):
    harness.build_boot_indexes(monkeypatch)
    return real_db


@pytest.fixture
def signed_in(real_db):
    import app as app_module
    import api.users as UsersApi
    from create_account import create_account

    accounts = []

    def sign_in(email: str):
        account_id = create_account(UsersApi.users_collection, email, FIXTURE_PASSWORD)
        client = app_module.app.test_client()
        response = client.post("/login", json={"email": email, "password": FIXTURE_PASSWORD})
        assert response.status_code == 200, response.get_json()
        client.account_id, client.email = account_id, email
        accounts.append(client)
        return client

    sign_in.accounts = accounts
    return sign_in


@pytest.fixture
def market_in(real_db, signed_in):
    from market_documents import MARKETS_COLLECTION

    def make(phase, **overrides):
        if not signed_in.accounts:
            raise AssertionError("market_in needs an organizer: call signed_in(email) first")
        fresh = uuid.uuid4().hex[:12]
        fields = {
            "id": str(uuid.uuid4()),
            "name": f"Test Market {fresh}",
            "roles": {signed_in.accounts[0].account_id: "owner"},
            "setupObject": copy.deepcopy(COMPLETE_PLAN),
        }
        fields.update(overrides)
        document = stored_market(phase, **fields)
        real_db[MARKETS_COLLECTION].insert_one(document)
        return document

    return make


@pytest.fixture
def allocated(real_db):
    from conftest import made_from_now, stored_assignment
    from market_documents import MARKETS_COLLECTION

    def store(market, rows, revision=1):
        markets = real_db[MARKETS_COLLECTION]
        assignment = stored_assignment(
            "run", rows, made_from=made_from_now(markets.find_one({"id": market["id"]})),
            revision=revision)
        markets.update_one({"id": market["id"]}, {"$set": {"assignmentObject": assignment}})
        market["assignmentObject"] = assignment
        return assignment

    return store


@pytest.fixture
def interleave(monkeypatch):
    return lambda target, then: harness.interleave(monkeypatch, target, then)


@pytest.fixture
def race():
    return harness.race
