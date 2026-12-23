from types import SimpleNamespace

import pytest
from flask import Flask

import api.applicants as ApplicantsApi
import api.applicant_auth as ApplicantAuthApi
import db_config as test_db_config
from conftest import FakeSlugMarketsCollection, stored_market
from datatypes import MarketPhase, market_name_slug
from market_documents import applicant_intake_market_by_slug, vendor_page_market_by_slug

SLUG = market_name_slug("Test Market")
TOKEN = {"application_id": "app-1", "market_id": "market-123", "email": "vendor@example.com"}


def _market(intake_mode="form", phase=MarketPhase.APPLICATIONS, **overrides):
    doc = stored_market(phase=phase, **overrides)
    if intake_mode is not None:
        doc["intakeMode"] = intake_mode
    return doc


class TestTheLookupItself:
    def test_a_form_market_is_found(self):
        collection = FakeSlugMarketsCollection(_market("form"))
        assert applicant_intake_market_by_slug(collection, SLUG) is not None

    def test_a_csv_market_is_not(self):
        collection = FakeSlugMarketsCollection(_market("csv"))
        assert applicant_intake_market_by_slug(collection, SLUG) is None

    def test_a_market_naming_no_intake_mode_is_not(self):
        collection = FakeSlugMarketsCollection(_market(intake_mode=None))
        assert applicant_intake_market_by_slug(collection, SLUG) is None

    def test_an_unknown_slug_is_not(self):
        collection = FakeSlugMarketsCollection(_market("form"))
        assert applicant_intake_market_by_slug(collection, "no-such-market") is None

    def test_a_draft_form_market_is_not(self):
        draft = _market("form")
        draft["phase"] = "draft"
        draft["isDraft"] = True
        collection = FakeSlugMarketsCollection(draft)
        assert applicant_intake_market_by_slug(collection, SLUG) is None

    def test_a_csv_market_is_indistinguishable_from_an_absent_one(self):
        csv_market = FakeSlugMarketsCollection(_market("csv"))
        empty = FakeSlugMarketsCollection([])
        assert applicant_intake_market_by_slug(csv_market, SLUG) == applicant_intake_market_by_slug(
            empty, SLUG
        )

    def test_the_caller_still_gets_only_the_fields_it_named(self):
        collection = FakeSlugMarketsCollection(_market("form", resultsPublished=True))
        applicant_intake_market_by_slug(collection, SLUG, fields=("id", "resultsPublished"))
        assert "setupObject" not in (collection.last_projection or {})
        assert "assignmentObject" not in (collection.last_projection or {})

    def test_intake_mode_is_projected_even_when_the_caller_does_not_name_it(self):
        collection = FakeSlugMarketsCollection(_market("form"))
        found = applicant_intake_market_by_slug(collection, SLUG, fields=("id",))
        assert found is not None

    def test_the_vendor_page_still_serves_a_csv_market_on_its_days(self):
        collection = FakeSlugMarketsCollection(
            _market("csv", phase=MarketPhase.MARKET_DAYS),
        )
        assert vendor_page_market_by_slug(collection, SLUG) is not None


@pytest.fixture
def applicant_markets(monkeypatch):
    holder = SimpleNamespace(collection=None)

    class _Db(dict):
        def __getitem__(self, name):
            assert name == "markets"
            return holder.collection

    monkeypatch.setattr(test_db_config, "get_database", lambda *_a, **_kw: _Db())

    def use(doc):
        holder.collection = FakeSlugMarketsCollection(doc)
        return holder.collection

    return use


class TestTheThreeApplicationEndpoints:
    @pytest.mark.parametrize("intake_mode", ["csv", None])
    def test_the_public_form_is_not_served_for_a_csv_market(self, applicant_markets, intake_mode):
        applicant_markets(_market(intake_mode=intake_mode))
        body, status = ApplicantsApi.get_public_application_form(SLUG)
        assert status == 404

    def test_the_public_form_is_served_for_a_form_market(self, applicant_markets):
        applicant_markets(_market("form"))
        _, status = ApplicantsApi.get_public_application_form(SLUG)
        assert status == 200

    def test_a_csv_market_answers_the_public_form_as_an_unknown_slug_does(
        self, applicant_markets
    ):
        applicant_markets(_market("csv"))
        gated = ApplicantsApi.get_public_application_form(SLUG)
        applicant_markets(_market("form"))
        absent = ApplicantsApi.get_public_application_form("no-such-market")
        assert gated == absent

    def test_reading_an_application_is_refused_for_a_csv_market(self, applicant_markets):
        applicant_markets(_market("csv"))
        _, status = ApplicantsApi.get_applicant_application(SLUG, TOKEN)
        assert status == 404

    def test_a_csv_market_answers_an_application_read_as_an_unknown_slug_does(
        self, applicant_markets
    ):
        applicant_markets(_market("csv"))
        gated = ApplicantsApi.get_applicant_application(SLUG, TOKEN)
        applicant_markets(_market("form"))
        absent = ApplicantsApi.get_applicant_application("no-such-market", TOKEN)
        assert gated == absent

    def test_saving_an_application_is_refused_for_a_csv_market(self, applicant_markets):
        csv = _market("csv")
        applicant_markets(csv)
        _, status = ApplicantsApi.save_applicant_application(
            SLUG, TOKEN, {"a": "b"}, ApplicantsApi.applicant_form_version(csv))
        assert status == 404

    def test_a_csv_market_answers_an_application_save_as_an_unknown_slug_does(
        self, applicant_markets
    ):
        csv, form = _market("csv"), _market("form")
        applicant_markets(csv)
        gated = ApplicantsApi.save_applicant_application(
            SLUG, TOKEN, {"a": "b"}, ApplicantsApi.applicant_form_version(csv))
        applicant_markets(form)
        absent = ApplicantsApi.save_applicant_application(
            "no-such-market", TOKEN, {"a": "b"}, ApplicantsApi.applicant_form_version(form))
        assert gated == absent


@pytest.fixture
def auth_markets(monkeypatch):
    holder = SimpleNamespace(collection=None)

    class _Db(dict):
        def __getitem__(self, name):
            if name == "markets":
                return holder.collection
            return FakeSlugMarketsCollection([])

    monkeypatch.setattr(ApplicantAuthApi, "db", _Db())

    def use(doc):
        holder.collection = FakeSlugMarketsCollection(doc)
        return holder.collection

    return use


class TestTheTwoLoginEndpoints:
    def _request_code(self, slug):
        app = Flask(__name__)
        with app.test_request_context(
            f"/public/markets/{slug}/request-code",
            method="POST",
            json={"email": "someone@example.com", "captcha_token": "test-human-check"},
        ):
            body, status = ApplicantAuthApi.request_login_code(slug)
        return body.get_json(), status

    def _verify_code(self, slug):
        app = Flask(__name__)
        with app.test_request_context(
            f"/public/markets/{slug}/verify-code",
            method="POST",
            json={"email": "someone@example.com", "code": "123456"},
        ):
            body, status = ApplicantAuthApi.verify_login_code(slug)
        return body.get_json(), status

    def test_requesting_a_code_for_a_csv_market_answers_as_an_unknown_slug_does(
        self, auth_markets
    ):
        auth_markets(_market("csv"))
        gated = self._request_code(SLUG)
        auth_markets(_market("form"))
        absent = self._request_code("no-such-market")
        assert gated == absent

    def test_requesting_a_code_for_a_csv_market_stores_no_challenge(self, auth_markets, monkeypatch):
        stored = []
        monkeypatch.setattr(ApplicantAuthApi, "_store_challenge",
                            lambda *args, **kwargs: stored.append(args))
        auth_markets(_market("csv"))
        self._request_code(SLUG)
        assert stored == []

    def test_verifying_a_code_for_a_csv_market_answers_as_an_unknown_slug_does(self, auth_markets):
        auth_markets(_market("csv"))
        gated = self._verify_code(SLUG)
        auth_markets(_market("form"))
        absent = self._verify_code("no-such-market")
        assert gated == absent


class TestCheckInIsNotGated:
    @pytest.mark.parametrize("intake_mode", ["csv", "form", None])
    def test_the_vendor_page_serves_a_market_on_its_days_in_any_intake_mode(self, intake_mode):
        collection = FakeSlugMarketsCollection(
            _market(intake_mode=intake_mode, phase=MarketPhase.MARKET_DAYS),
        )
        assert vendor_page_market_by_slug(collection, SLUG) is not None

    def test_it_still_refuses_a_draft_market(self):
        draft = _market("csv")
        draft["phase"] = "draft"
        draft["isDraft"] = True
        assert vendor_page_market_by_slug(FakeSlugMarketsCollection(draft), SLUG) is None
