"""Each quota holds exactly under a concurrent burst, on a real server (T832).

A quota is checked, then its write follows; with nothing between them, ten requests at the edge each
read "one short of the limit" and all pass. Each quota's check is a reservation
(``usage_limits.reservation``) taken before the write and given back after it, so a burst is let
through only up to the limit. The hermetic suite proves each quota's count and sentence over fakes
(``test_usage_limits.py``); these run the burst where it lives, on real threads: the markets,
organizations and uploads through the route on a test client of their own, the applications through
``ReviewState.arrive``.
"""
import io

import pytest
from PIL import Image

import application_status as ReviewState
import organization_approval as OrganizationApproval
import usage_limits
from conftest import stored_market
from datatypes import ApplicationOrigin, MarketPhase
from real_mongo import harness

OWNER = "quota-owner@example.com"
BURST = 10


@pytest.fixture(autouse=True)
def limits_on(monkeypatch):
    monkeypatch.delenv(usage_limits.DISABLE_USAGE_LIMITS, raising=False)


def _approved_organization(real_db, client, name="Quota Club"):
    answer = client.post("/organizations", json={"name": name})
    assert answer.status_code in (200, 201), answer.get_json()
    organization_id = answer.get_json()["organization_id"]
    approval = OrganizationApproval.approval_of(OWNER, OrganizationApproval.OPERATOR)
    real_db["organizations"].update_one({"id": organization_id}, {"$set": {"approval": approval}})
    return organization_id


def _hold_markets(real_db, organization_id, owner_id, count):
    real_db["markets"].insert_many([
        stored_market(
            MarketPhase.DRAFT, id=f"held-{number}", name=f"Held Market {number}",
            organizationId=organization_id, roles={owner_id: "owner"})
        for number in range(count)])


def test_ten_creations_at_the_forty_ninth_market_make_one(boot_indexes, signed_in, race):
    owner = signed_in(OWNER)
    clients = [owner] + [_second_session(OWNER) for _ in range(BURST - 1)]
    organization_id = _approved_organization(boot_indexes, owner)
    _hold_markets(boot_indexes, organization_id, owner.account_id,
                  usage_limits.MARKETS_PER_ORGANIZATION - 1)
    harness.warm(boot_indexes["markets"], BURST)

    answers = race(BURST, lambda i: clients[i].post("/markets", json={
        "name": f"Burst Market {i}", "organizationId": organization_id,
        "creationDate": "2026-11-01T00:00:00Z"}))

    statuses = sorted(answer.status_code for answer in answers)
    assert statuses == [201] + [400] * (BURST - 1), [a.get_json() for a in answers]
    assert boot_indexes["markets"].count_documents(
        {"organizationId": organization_id}) == usage_limits.MARKETS_PER_ORGANIZATION


def _second_session(email):
    """Another sign-in of the account ``email``: its own client, signed in by ``POST /login``."""
    import app as app_module
    from real_mongo.conftest import FIXTURE_PASSWORD

    client = app_module.app.test_client()
    answer = client.post("/login", json={"email": email, "password": FIXTURE_PASSWORD})
    assert answer.status_code == 200, answer.get_json()
    return client


def test_ten_new_organizations_at_the_ninth_make_one(boot_indexes, signed_in, race):
    owner = signed_in(OWNER)
    clients = [owner] + [_second_session(OWNER) for _ in range(BURST - 1)]
    for number in range(usage_limits.ORGANIZATIONS_OWNED_PER_ACCOUNT - 1):
        assert owner.post("/organizations", json={"name": f"Held Club {number}"}).status_code in (
            200, 201)
    harness.warm(boot_indexes["organizations"], BURST)

    answers = race(BURST, lambda i: clients[i].post(
        "/organizations", json={"name": f"Burst Club {i}"}))

    assert sum(answer.status_code in (200, 201) for answer in answers) == 1, [
        (a.status_code, a.get_json()) for a in answers]
    assert boot_indexes["organizations"].count_documents({}) == (
        usage_limits.ORGANIZATIONS_OWNED_PER_ACCOUNT)


def _a_png():
    picture = io.BytesIO()
    Image.new("RGB", (40, 40), "white").save(picture, format="PNG")
    return picture.getvalue()


def test_ten_uploads_that_fit_one_more_image_store_one(
        boot_indexes, signed_in, market_in, race, monkeypatch):
    import services.gridfs_service as GridfsService

    owner = signed_in(OWNER)
    clients = [owner] + [_second_session(OWNER) for _ in range(BURST - 1)]
    organization_id = _approved_organization(boot_indexes, owner)
    market = market_in(MarketPhase.DRAFT, organizationId=organization_id)
    picture = _a_png()
    monkeypatch.setattr(usage_limits, "FLOORPLAN_BYTES_PER_ORGANIZATION", 2 * len(picture))
    GridfsService.upload_image(picture, "held.png", market["id"])
    harness.warm(boot_indexes["markets"], BURST)

    answers = race(BURST, lambda i: clients[i].post(
        "/floorplans/upload",
        data={"market_id": market["id"], "file": (io.BytesIO(picture), "plan.png")},
        content_type="multipart/form-data"))

    statuses = sorted(answer.status_code for answer in answers)
    assert statuses == [201] + [400] * (BURST - 1), [a.get_json() for a in answers]
    assert GridfsService.bytes_held_for_markets([market["id"]]) == 2 * len(picture)


def test_ten_first_saves_at_the_last_place_of_a_market_make_one(
        boot_indexes, applications, race, monkeypatch):
    market_id = "market-quota"
    monkeypatch.setattr(usage_limits, "APPLICATIONS_PER_MARKET", 3)

    def arrive(email):
        return ReviewState.arrive(
            market_id, email, ApplicationOrigin.APPLIED, None, ReviewState.Arrival(email, "apply"))

    for number in range(2):
        arrive(f"held-{number}@example.com")
    harness.warm(applications, BURST)

    answers = race(BURST, lambda i: arrive(f"burst-{i}@example.com"))

    refused = [a for a in answers if isinstance(a, ReviewState.MarketFull)]
    assert len(refused) == BURST - 1, answers
    assert applications.count_documents({"market_id": market_id}) == 3
