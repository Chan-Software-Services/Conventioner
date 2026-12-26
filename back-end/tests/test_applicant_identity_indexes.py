import logging
import traceback

import pytest
from pymongo.errors import DuplicateKeyError, OperationFailure, PyMongoError

from conftest import skip_without_real_dependencies

from datatypes import ApplicationOrigin, ApplicationType

import api.applications as ApplicationsApi
import application_status as ReviewState


@pytest.fixture(autouse=True)
def unbuilt(monkeypatch):
    monkeypatch.setattr(ApplicationsApi, "_indexes_ready", False)


def _arrive(market_id="market-123", email="vendor@example.com",
            application_type=ApplicationType.MAIN):
    return ReviewState.arrive(market_id, email, ApplicationOrigin.APPLIED, None,
                              ReviewState.Arrival(email, "apply"),
                              application_type=application_type)


def _unbuildable(collection, monkeypatch):
    def boom(*_args, **_kwargs):
        raise PyMongoError("E11000 duplicate key error: index build failed")

    monkeypatch.setattr(collection, "create_index", boom)


class TestTheApplicationIdentityIndex:
    def test_an_index_that_will_not_build_refuses(self, applications, monkeypatch):
        _unbuildable(applications, monkeypatch)

        with pytest.raises(ApplicationsApi.ApplicationIndexError):
            ApplicationsApi.ensure_application_indexes()

    def test_the_refusal_names_the_duplicates_that_are_blocking_it(self, applications, monkeypatch):
        _unbuildable(applications, monkeypatch)

        with pytest.raises(ApplicationsApi.ApplicationIndexError) as exc:
            ApplicationsApi.ensure_application_indexes()

        message = str(exc.value)
        assert ApplicationsApi.APPLICANT_IDENTITY_INDEX in message
        assert "duplicates" in message

    def test_the_refusal_names_the_duplicates_by_id_and_never_by_address(
        self, applications, monkeypatch, caplog,
    ):
        skip_without_real_dependencies()
        import app as app_module

        monkeypatch.setattr(ApplicationsApi, "_indexes_ready", False)
        duplicate = dict(market_id="market-123", applicant_email="dup-applicant@example.com",
                         application_type="main")
        applications.documents.extend([
            dict(duplicate, id="app-1"), dict(duplicate, id="app-2"),
            dict(duplicate, id="app-3", application_type="waitlist"),
        ])

        def duplicate_key(*_args, **_kwargs):
            raise OperationFailure(
                "E11000 duplicate key error collection: test.applications index: "
                'market_applicant_type_unique dup key: { applicant_email: "dup-applicant@example.com" }',
                code=11000,
            )

        monkeypatch.setattr(applications, "create_index", duplicate_key)

        with pytest.raises(ApplicationsApi.ApplicationIndexError) as refused:
            app_module.verify_application_indexes()

        printed = "".join(traceback.format_exception(refused.value))
        assert "app-1, app-2" in str(refused.value)
        assert "app-3" not in str(refused.value), "a waitlist application beside a main one is no duplicate"
        assert "OperationFailure, code 11000" in str(refused.value)
        refusals = [r for r in caplog.records if r.levelno == logging.CRITICAL]
        assert len(refusals) == 2, "the module's refusal and the boot's"
        assert "dup-applicant@example.com" not in caplog.text
        assert "dup-applicant@example.com" not in printed

    def test_no_application_is_stored_while_the_index_is_absent(self, applications, monkeypatch):
        _unbuildable(applications, monkeypatch)

        with pytest.raises(ApplicationsApi.ApplicationIndexError):
            _arrive()

        assert applications.documents == []

    def test_an_index_that_builds_lets_the_application_be_stored(self, applications):
        stored = _arrive()

        assert stored.applicant_email == "vendor@example.com"
        assert len(applications.documents) == 1


class TestCreatingAnApplicationConcurrently:
    def test_two_calls_for_the_same_identity_leave_one_document(self, applications):
        first = _arrive()
        second = _arrive()

        assert len(applications.documents) == 1
        assert first.applicant_email == "vendor@example.com"
        assert second.applicant_email == "vendor@example.com"

    def test_the_second_call_is_a_no_op_not_an_error(self, applications):
        _arrive()

        second = _arrive()

        assert second is not None
        assert second.applicant_email == "vendor@example.com"

    def test_a_waitlist_application_alongside_a_main_one_is_not_a_duplicate(self, applications):
        _arrive(application_type=ApplicationType.MAIN)
        _arrive(application_type=ApplicationType.WAITLIST)

        assert len(applications.documents) == 2

    def test_different_markets_do_not_collide(self, applications):
        _arrive(market_id="market-a")
        _arrive(market_id="market-b")

        assert len(applications.documents) == 2

    def test_the_upsert_recovers_from_a_duplicate_key_race(self, applications, monkeypatch):
        calls = 0
        real_upsert = applications.find_one_and_update

        def one_duplicate(*args, **kwargs):
            nonlocal calls
            calls += 1
            if calls == 1:
                raise DuplicateKeyError("E11000 duplicate key error")
            return real_upsert(*args, **kwargs)

        monkeypatch.setattr(applications, "find_one_and_update", one_duplicate)

        _arrive()
        monkeypatch.setattr(applications, "find_one_and_update", one_duplicate)

        stored = _arrive()

        assert stored is not None
        assert stored.applicant_email == "vendor@example.com"
        assert len(applications.documents) == 1
