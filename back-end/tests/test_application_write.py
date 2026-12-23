import pytest

from conftest import FakeMarketsCollection, stored_market

import application_status as ReviewState
import essential_fields as EssentialFields
from application_write import (
    ANSWERS_MOVED, record_application_answers, validate_application_answers,
)
from datatypes import ApplicationStatus


DATES = ["2026-08-01", "2026-08-08"]
SECTIONS = ["Main Hall", "Garden"]
TIERS = ["Gold", "Silver"]

SETUP_CAMEL = {
    "priority": [],
    "marketDates": [{"date": date} for date in DATES],
    "tiers": [{"id": index, "name": name} for index, name in enumerate(TIERS)],
    "locations": [],
    "sections": [{"name": name, "count": 4} for name in SECTIONS],
    "assignmentOptions": {},
    "floorplans": [],
}

FORM_FIELDS = [
    {"key": "business_name", "label": "Business Name", "type": "text", "required": True,
     "options": [], "order": 0},
]

ANSWERS = {
    "business_name": "Vermilion Ceramics",
    "essential_full_name": "Ana Rivera",
    "essential_available_dates": ["2026-08-08", "2026-08-01"],
    "essential_max_dates": 2,
    "essential_tier_preference": {"2026-08-08": ["Gold"], "2026-08-01": ["Gold"]},
    "essential_table_choice": "half",
    "essential_table_share_email": "buddy@example.com",
    "essential_section_ranking": ["Garden", "Main Hall"],
}


def _market_doc():
    return stored_market(
        setupObject=SETUP_CAMEL,
        applicationForm={"fields": FORM_FIELDS, "essentialOptions": None},
    )


def _app_doc(**overrides):
    doc = {
        "id": "app-1",
        "market_id": "market-123",
        "applicant_email": "vendor@example.com",
        "form_data": {},
        "status": "",
        "application_type": "main",
    }
    doc.update(overrides)
    return doc


APPLICANT = ReviewState.Arrival("vendor@example.com", "apply")


def _record(markets, market_doc, read, answers, imported=False):
    recorded = record_application_answers(
        markets, market_doc, read, answers,
        source=ReviewState.Source.IMPORT if imported else ReviewState.Source.APPLICANT,
        arrival=APPLICANT)
    return recorded.error, recorded.application


@pytest.fixture
def markets():
    return FakeMarketsCollection(_market_doc())


class TestRecordApplicationAnswers:
    def test_it_runs_without_a_request_or_a_session(self, markets, applications):
        applications.insert_one(_app_doc())

        error, app = _record(
            markets, markets.doc, _app_doc(), ANSWERS,
        )

        assert error is None
        assert app is not None
        assert app.form_data["business_name"] == "Vermilion Ceramics"

    def test_answers_are_normalised_into_their_stored_shapes(self, markets, applications):
        applications.insert_one(_app_doc())

        _, app = _record(markets, markets.doc, _app_doc(), ANSWERS)

        assert app.form_data["essential_available_dates"] == DATES
        assert app.form_data["essential_tier_preference"] == {
            "2026-08-08": ["Gold"], "2026-08-01": ["Gold"],
        }
        assert app.form_data["essential_table_choice"] == "half"

    @pytest.mark.parametrize("imported", [False, True], ids=["online", "imported"])
    def test_both_doors_read_the_partners_address_out_of_the_answer(
        self, markets, applications, imported,
    ):
        applications.insert_one(_app_doc())
        answers = {**ANSWERS, "essential_table_share_email": "Share with Buddy@Example.com!"}

        _, app = _record(
            markets, markets.doc, _app_doc(), answers, imported=imported,
        )

        assert app.form_data["essential_table_share_email"] == "buddy@example.com"
        assert app.form_data["essential_table_share_answer"] == "Share with Buddy@Example.com!"

    def test_an_application_with_no_status_becomes_open(self, markets, applications):
        applications.insert_one(_app_doc())

        _record(markets, markets.doc, _app_doc(), ANSWERS)

        assert applications.find_one({"id": "app-1"})["status"] == ApplicationStatus.OPEN.value

    @pytest.mark.parametrize("imported", [False, True], ids=["applicant", "import"])
    def test_changed_answers_send_a_persons_approval_back_to_open(
        self, markets, applications, imported,
    ):
        approved = _app_doc(status=ApplicationStatus.REVIEWER_APPROVED.value,
                            verdict_by={"kind": "person", "email": "alex@market.test"},
                            verdict_at="2026-07-01T10:00:00+00:00")
        applications.insert_one(approved)

        recorded = record_application_answers(
            markets, markets.doc, approved, ANSWERS,
            source=ReviewState.Source.IMPORT if imported else ReviewState.Source.APPLICANT,
            arrival=APPLICANT)

        assert recorded.error is None and recorded.returned is True
        stored = applications.find_one({"id": "app-1"})
        assert stored["status"] == ApplicationStatus.OPEN.value
        assert "verdict_by" not in stored and "verdict_at" not in stored
        assert stored["arriving"] == APPLICANT.stored()
        assert stored["form_data"]["business_name"] == "Vermilion Ceramics"

    def test_answers_restated_keep_the_verdict(self, markets, applications):
        applications.insert_one(_app_doc())
        _record(markets, markets.doc, _app_doc(), ANSWERS)
        stored = applications.find_one({"id": "app-1"})
        applications.update_one({"id": "app-1"}, {"$set": {
            "status": ApplicationStatus.REVIEWER_APPROVED.value,
            "verdict_at": "2026-07-01T10:00:00+00:00"}})

        recorded = record_application_answers(
            markets, markets.doc, applications.find_one({"id": "app-1"}), ANSWERS,
            source=ReviewState.Source.APPLICANT, arrival=APPLICANT)

        assert recorded.error is None and recorded.returned is False
        assert applications.find_one({"id": "app-1"})["status"] == (
            ApplicationStatus.REVIEWER_APPROVED.value)
        assert stored["form_data"] == applications.find_one({"id": "app-1"})["form_data"]

    @pytest.mark.parametrize("imported", [False, True], ids=["applicant", "import"])
    def test_a_held_write_on_a_verdict_given_since_writes_nothing(
        self, markets, applications, imported,
    ):
        applications.insert_one(_app_doc(status=ApplicationStatus.REVIEWER_APPROVED.value,
                                         verdict_at="2026-07-01T10:00:00+00:00"))

        error, app = _record(
            markets, markets.doc, _app_doc(status=ApplicationStatus.OPEN.value), ANSWERS,
            imported=imported,
        )

        assert (error, app) == (ANSWERS_MOVED, None)
        stored = applications.find_one({"id": "app-1"})
        assert stored["form_data"] == {}
        assert stored["status"] == ApplicationStatus.REVIEWER_APPROVED.value

    def test_the_offering_is_frozen_before_the_answers_are_written(self, markets, applications):
        applications.insert_one(_app_doc())

        _record(markets, markets.doc, _app_doc(), ANSWERS)

        frozen = markets.last_update["$set"]["applicationForm.essentialOptions"]
        assert frozen["dates"] == DATES
        assert frozen["tiers"] == TIERS

    def test_a_refused_answer_writes_nothing(self, markets, applications):
        applications.insert_one(_app_doc())
        bad = {**ANSWERS, "essential_tier_preference": {"2026-08-01": ["Platinum"]}}

        error, app = _record(markets, markets.doc, _app_doc(), bad)

        assert error is not None and "does not offer" in error
        assert app is None
        assert applications.find_one({"id": "app-1"})["form_data"] == {}

    def test_a_missing_required_custom_answer_is_refused(self, markets, applications):
        applications.insert_one(_app_doc())
        bad = {key: value for key, value in ANSWERS.items() if key != "business_name"}

        error, app = _record(markets, markets.doc, _app_doc(), bad)

        assert error is not None and "'Business Name' is required" in error
        assert app is None

    def test_an_online_applicant_must_say_how_many_dates_they_want(self, markets, applications):
        applications.insert_one(_app_doc())
        no_limit = {k: v for k, v in ANSWERS.items() if k != "essential_max_dates"}

        error, app = _record(markets, markets.doc, _app_doc(), no_limit)
        imported, stored = _record(
            markets, markets.doc, _app_doc(), no_limit, imported=True,
        )

        assert error == "'Number of dates you want' is required." and app is None
        assert imported is None and stored.form_data["essential_max_dates"] is None
        assert validate_application_answers(markets.doc, no_limit) == error
        assert validate_application_answers(markets.doc, no_limit, imported=True) is None

    def test_a_frozen_offering_governs_over_the_live_plan(self, applications):
        applications.insert_one(_app_doc())
        doc = stored_market(
            setupObject=SETUP_CAMEL,
            applicationForm={
                "fields": FORM_FIELDS,
                "essentialOptions": {
                    "dates": ["2026-08-01"], "sections": SECTIONS,
                    "tableTypes": [EssentialFields.STUB_TABLE_TYPE], "tiers": TIERS,
                },
            },
        )
        markets = FakeMarketsCollection(doc)

        error, _ = _record(markets, doc, _app_doc(), ANSWERS)

        assert error is not None and "does not offer" in error


class TestAMarketThatAsksOnlyTheEssentialQuestions:
    def _essential_only_market(self):
        return stored_market(
            setupObject=SETUP_CAMEL,
            applicationForm={"fields": [], "essentialOptions": None},
        )

    def test_answers_are_accepted_when_the_form_has_no_custom_field(self, applications):
        applications.insert_one(_app_doc())
        doc = self._essential_only_market()
        markets = FakeMarketsCollection(doc)

        error, app = _record(markets, doc, _app_doc(), ANSWERS)

        assert error is None
        assert app is not None
        assert app.form_data["essential_available_dates"] == DATES
        assert app.status == ApplicationStatus.OPEN

    def test_the_dry_run_agrees_with_the_save(self, applications):
        doc = self._essential_only_market()

        assert validate_application_answers(doc, ANSWERS) is None

    def test_a_market_with_no_form_object_at_all_is_the_same_case(self, applications):
        applications.insert_one(_app_doc())
        doc = stored_market(setupObject=SETUP_CAMEL)
        markets = FakeMarketsCollection(doc)

        error, app = _record(markets, doc, _app_doc(), ANSWERS)

        assert error is None
        assert app is not None

    def test_a_market_that_asks_nothing_at_all_is_still_refused(self, applications):
        applications.insert_one(_app_doc())
        doc = stored_market(
            setupObject={
                "priority": [], "marketDates": [], "tiers": [], "locations": [],
                "sections": [], "assignmentOptions": {}, "floorplans": [],
            },
            applicationForm={"fields": [], "essentialOptions": None},
        )
        markets = FakeMarketsCollection(doc)

        error, app = _record(markets, doc, _app_doc(), {})

        assert error is not None
        assert "does not have an application form configured" in error
        assert app is None

    def test_a_custom_field_is_still_validated_when_there_is_one(self, markets, applications):
        applications.insert_one(_app_doc())
        missing = {key: value for key, value in ANSWERS.items() if key != "business_name"}

        error, app = _record(markets, markets.doc, _app_doc(), missing)

        assert error is not None and "required" in error
        assert app is None
