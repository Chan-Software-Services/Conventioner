import pytest

from unittest.mock import MagicMock
import db_config as test_db_config
from datatypes import (
    VerdictGiver,
    Application,
    ApplicationStatus,
    ApplicationType,
    MarketPhase,
)
from api.applicants import (
    _application_response,
    _application_response_organizer,
    applicant_visible_status,
    publish_results,
    list_market_applications,
    review_application,
)
from conftest import (
    a_review_view,
    FakeApplicationsCollection, FakeMarketsCollection, let_in, reviewing, seen_as_read,
)

import api.applications as ApplicationsApi
import api.market_actions as Actions
import market_write as MarketWrite


@pytest.mark.parametrize("status", list(ApplicationStatus))
def test_before_the_results_are_out_every_application_reads_submitted(status):
    assert applicant_visible_status(status, False) == ApplicationStatus.OPEN


@pytest.mark.parametrize("status", list(ApplicationStatus))
def test_once_the_results_are_out_no_verdict_is_read_either(status):
    assert applicant_visible_status(status, True) == ApplicationStatus.OPEN


def _app(status: ApplicationStatus = ApplicationStatus.REVIEWER_APPROVED) -> Application:
    return Application(
        id="app-1",
        market_id="market-1",
        applicant_email="vendor@example.com",
        form_data={"shop_name": "Test Shop"},
        status=status,
        application_type=ApplicationType.MAIN,
        submitted_at="2026-07-01T00:00:00Z",
        updated_at="2026-07-02T00:00:00Z",
    )


def test_application_response_hides_verdict_when_unpublished():
    response = _application_response(_app(ApplicationStatus.REVIEWER_APPROVED), False)
    assert response["status"] == ApplicationStatus.OPEN.value


def test_application_response_hides_rejection_when_unpublished():
    response = _application_response(_app(ApplicationStatus.REVIEWER_REJECTED), False)
    assert response["status"] == ApplicationStatus.OPEN.value


def test_application_response_reads_an_outcome_once_the_results_are_out_never_a_verdict():
    response = _application_response(_app(ApplicationStatus.REVIEWER_APPROVED), True)
    assert response["status"] == ApplicationStatus.OPEN.value
    assert response["outcome"] == "not_assigned"


def test_application_response_shows_open_status_regardless():
    response = _application_response(_app(ApplicationStatus.OPEN), False)
    assert response["status"] == ApplicationStatus.OPEN.value


def test_application_response_organizer_always_sees_truth():
    response = _application_response_organizer(_app(ApplicationStatus.REVIEWER_APPROVED),
    a_review_view())
    assert response["status"] == ApplicationStatus.REVIEWER_APPROVED.value

    response = _application_response_organizer(_app(ApplicationStatus.REVIEWER_REJECTED),
    a_review_view())
    assert response["status"] == ApplicationStatus.REVIEWER_REJECTED.value

    response = _application_response_organizer(
        _app(ApplicationStatus.UNDER_REVIEW), a_review_view())
    assert response["status"] == ApplicationStatus.UNDER_REVIEW.value


def publishable(phase=MarketPhase.ASSIGNMENT, **overrides):
    from conftest import made_from_now, stored_assignment, stored_market
    doc = stored_market(phase, **{
        "id": "market-1",
        "intakeMode": "form",
        "resultsPublished": False,
        **overrides,
    })
    doc["assignmentObject"] = stored_assignment("run", [{
        "email": "ana@example.com", "date": "2026-11-18", "tableCode": "A 1",
        "tableChoice": "Full Table", "section": "A", "tier": "Gold", "location": "Main Hall",
    }], made_from=made_from_now(doc), revision=1)
    return doc


def _markets(monkeypatch, doc):
    fake = FakeMarketsCollection(doc)
    monkeypatch.setattr(test_db_config, "get_database", lambda: MagicMock(**{
        "__getitem__": lambda s, k: fake if k == "markets" else MagicMock(),
    }))
    monkeypatch.setattr(MarketWrite, "markets_collection", fake)
    return fake


def test_publish_results_flips_the_flag(monkeypatch):
    fake = _markets(monkeypatch, publishable())
    result, status = publish_results(
        "market-1", let_in(Actions.PUBLISH_RESULTS, "market-1", "owner@example.com"))

    assert status == 200
    assert result["results_published"] is True
    assert fake.doc.get("resultsPublished") is True
    assert fake.doc["assignmentObject"]["publishedRevision"] == 1


def test_a_google_form_market_publishes_its_results(monkeypatch):
    fake = _markets(monkeypatch, publishable(intakeMode="csv"))
    result, status = publish_results(
        "market-1", let_in(Actions.PUBLISH_RESULTS, "market-1", "owner@example.com"))

    assert status == 200
    assert result["results_published"] is True
    assert fake.doc.get("resultsPublished") is True


@pytest.mark.parametrize("intake_mode", ["form", "csv"])
def test_publishing_results_sends_no_email(monkeypatch, intake_mode):
    import resend
    import utils.email as Email
    monkeypatch.setattr(Email, "_email_disabled", lambda: False)
    monkeypatch.setattr(Email, "ready_mailer", lambda: True)
    sent = []
    monkeypatch.setattr(resend.Emails, "send", lambda *a, **k: sent.append((a, k)))
    _markets(monkeypatch, publishable(intakeMode=intake_mode))

    _, status = publish_results(
        "market-1", let_in(Actions.PUBLISH_RESULTS, "market-1", "owner@example.com"))

    assert status == 200
    assert sent == []


def test_publish_results_refuses_when_already_published(monkeypatch):
    _markets(monkeypatch, publishable(resultsPublished=True))
    result, status = publish_results(
        "market-1", let_in(Actions.PUBLISH_RESULTS, "market-1", "owner@example.com"))

    assert status == 409
    assert "already published" in result.get("error", "").lower()


def test_publish_results_404_on_missing_market(monkeypatch):
    _markets(monkeypatch, None)
    result, status = publish_results(
        "nonexistent", let_in(Actions.PUBLISH_RESULTS, "nonexistent", "owner@example.com"))

    assert status == 404


def test_publish_results_refuses_on_draft_market(monkeypatch):
    _markets(monkeypatch, publishable(MarketPhase.DRAFT))
    result, status = publish_results(
        "market-1", let_in(Actions.PUBLISH_RESULTS, "market-1", "owner@example.com"))

    assert status == 409
    assert "once tables have been allocated" in result.get("error", "")


def test_list_market_applications_returns_raw_statuses(monkeypatch):
    fake = FakeApplicationsCollection()
    fake.documents = [{
        "id": "app-1",
        "market_id": "market-1",
        "applicant_email": "vendor@example.com",
        "form_data": {"shop_name": "Test Shop"},
        "status": ApplicationStatus.REVIEWER_APPROVED.value,
        "application_type": ApplicationType.MAIN.value,
        "main_application_id": None,
        "submitted_at": "2026-07-01T00:00:00Z",
        "updated_at": "2026-07-02T00:00:00Z",
    }]
    monkeypatch.setattr(ApplicationsApi, "applications_collection", fake)

    result, status = list_market_applications("market-1", a_review_view())

    assert status == 200
    apps = result["applications"]
    assert len(apps) == 1
    assert apps[0]["status"] == ApplicationStatus.REVIEWER_APPROVED.value


REVIEWER = VerdictGiver(kind="person", user_id="user-1", email="reviewer@market.test")


def test_review_application_updates_status(monkeypatch):
    fake = FakeApplicationsCollection()
    fake.documents = [{
        "id": "app-1",
        "market_id": "market-1",
        "applicant_email": "vendor@example.com",
        "form_data": {},
        "status": ApplicationStatus.OPEN.value,
        "application_type": ApplicationType.MAIN.value,
        "main_application_id": None,
        "submitted_at": None,
        "updated_at": "2026-07-01T00:00:00Z",
    }]
    monkeypatch.setattr(ApplicationsApi, "applications_collection", fake)

    result, status = review_application(
        "market-1", "app-1", ApplicationStatus.REVIEWER_APPROVED, by=REVIEWER,
        reviewing=reviewing("market-1", REVIEWER.email), view=a_review_view(),
        seen=seen_as_read("app-1"),
    )

    assert status == 200
    assert result["application"]["status"] == ApplicationStatus.REVIEWER_APPROVED.value
    assert fake.documents[0]["status"] == ApplicationStatus.REVIEWER_APPROVED.value


def test_review_application_rejects_invalid_status(monkeypatch):
    fake = FakeApplicationsCollection()
    fake.documents = [{
        "id": "app-1",
        "market_id": "market-1",
        "applicant_email": "vendor@example.com",
        "form_data": {},
        "status": ApplicationStatus.OPEN.value,
        "application_type": ApplicationType.MAIN.value,
        "main_application_id": None,
        "submitted_at": None,
        "updated_at": "2026-07-01T00:00:00Z",
    }]
    monkeypatch.setattr(ApplicationsApi, "applications_collection", fake)

    result, status = review_application(
        "market-1", "app-1", ApplicationStatus.OPEN, by=REVIEWER,
        reviewing=reviewing("market-1", REVIEWER.email), view=a_review_view(),
        seen=seen_as_read("app-1"),
    )
    assert status == 400
    assert "invalid" in result["error"].lower()


def test_review_application_404_on_missing_app(monkeypatch):
    fake = FakeApplicationsCollection()
    monkeypatch.setattr(ApplicationsApi, "applications_collection", fake)

    result, status = review_application(
        "market-1", "nonexistent", ApplicationStatus.REVIEWER_APPROVED, by=REVIEWER,
        reviewing=reviewing("market-1", REVIEWER.email), view=a_review_view(),
        seen=seen_as_read("nonexistent"),
    )
    assert status == 404


def test_review_application_rejects_app_from_different_market(monkeypatch):
    fake = FakeApplicationsCollection()
    fake.documents = [{
        "id": "app-1",
        "market_id": "market-2",
        "applicant_email": "vendor@example.com",
        "form_data": {},
        "status": ApplicationStatus.OPEN.value,
        "application_type": ApplicationType.MAIN.value,
        "main_application_id": None,
        "submitted_at": None,
        "updated_at": "2026-07-01T00:00:00Z",
    }]
    monkeypatch.setattr(ApplicationsApi, "applications_collection", fake)

    result, status = review_application(
        "market-1", "app-1", ApplicationStatus.REVIEWER_APPROVED, by=REVIEWER,
        reviewing=reviewing("market-1", REVIEWER.email), view=a_review_view(),
        seen=seen_as_read("app-1"),
    )
    assert status == 404
