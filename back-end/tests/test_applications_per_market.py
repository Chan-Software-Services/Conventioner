"""A market holds at most 2,000 applications (T832).

``application_status._upsert`` is the one door of every new application, so the vendor's first
save, an import row and a vendor added by hand all meet the limit there (a 409 for the save and
the added vendor, a skipped row for the import), and an application already stored when the write
begins never does. An import that would take the market past it is refused whole, before a row or the saved mapping is written (a 400). The limit is a quota:
``DISABLE_USAGE_LIMITS`` turns it off. The tests lower it to a handful of applications.
"""
import pytest

from conftest import FakeMarketsCollection, stored_market

import api.added_vendors as AddedVendors
import api.applicants as ApplicantsApi
import api.markets as MarketsApi
import api.permissions as PermissionsApi
import application_status as ReviewState
import csv_import as CsvImport
import test_essential_fields as Essential
import usage_limits
from client_errors import ConflictError
from datatypes import (
    Application, ApplicationOrigin, ApplicationStatus, MarketPerson, MarketPhase,
)
from test_csv_import import GOOD_ROW, MAPPING, _csv, markets  # noqa: F401 (a fixture)
from test_taking_applications_stops_and_resumes import _doc, _install

LIMIT = 3
FULL = "This market holds 3 applications, the most a market may hold."
ADDER = MarketPerson(user_id="user-editor", email="editor@market.test")


@pytest.fixture(autouse=True)
def a_small_market(monkeypatch):
    """Limits on, and a market that holds ``LIMIT`` applications."""
    monkeypatch.delenv("DISABLE_USAGE_LIMITS", raising=False)
    monkeypatch.setattr(usage_limits, "APPLICATIONS_PER_MARKET", LIMIT)


def _hold(applications, count: int, market_id: str = "market-123", prefix: str = "held") -> None:
    for number in range(count):
        applications.insert_one(Application(
            id=f"{prefix}-{number}", market_id=market_id,
            applicant_email=f"{prefix}{number}@example.com", form_data={},
            status=ApplicationStatus.OPEN,
        ).model_dump())


def _held(applications, market_id: str = "market-123") -> int:
    return sum(1 for doc in applications.documents if doc["market_id"] == market_id)


def _row(number: int) -> str:
    return GOOD_ROW.replace("nadia@ember.test", f"vendor{number}@ember.test")


class TestTheVendorsFirstSave:
    def _save(self, doc, email):
        return ApplicantsApi.save_applicant_application(
            "test-market", Essential._token(email=email),
            {**Essential.VALID_ANSWERS, "business_name": "Acme"},
            ApplicantsApi.applicant_form_version(doc),
        )

    def test_a_full_market_refuses_a_new_vendor_and_writes_nothing(
            self, monkeypatch, applications):
        doc = _doc()
        _install(monkeypatch, doc)
        _hold(applications, LIMIT)

        with pytest.raises(ConflictError) as refused:
            self._save(doc, "late@example.com")

        assert str(refused.value) == FULL
        assert _held(applications) == LIMIT

    def test_a_market_one_short_takes_the_vendor(self, monkeypatch, applications):
        doc = _doc()
        _install(monkeypatch, doc)
        _hold(applications, LIMIT - 1)

        _body, status = self._save(doc, "last@example.com")

        assert status == 200
        assert _held(applications) == LIMIT

    def test_a_vendor_who_applied_still_saves_on_a_full_market(self, monkeypatch, applications):
        doc = _doc()
        _install(monkeypatch, doc)
        _hold(applications, LIMIT - 1)
        Essential._seed_application(applications)
        assert _held(applications) == LIMIT

        body, status = self._save(doc, "vendor@example.com")

        assert status == 200, body
        assert _held(applications) == LIMIT

    def test_another_markets_applications_are_not_counted(self, monkeypatch, applications):
        doc = _doc()
        _install(monkeypatch, doc)
        _hold(applications, LIMIT, market_id="another-market")

        _body, status = self._save(doc, "new@example.com")

        assert status == 200

    def test_the_switch_turns_the_quota_off(self, monkeypatch, applications):
        monkeypatch.setenv("DISABLE_USAGE_LIMITS", "true")
        doc = _doc()
        _install(monkeypatch, doc)
        _hold(applications, LIMIT)

        _body, status = self._save(doc, "late@example.com")

        assert status == 200


class TestAnAddedVendor:
    @pytest.fixture(autouse=True)
    def a_market_on_its_days(self, monkeypatch):
        market = stored_market(MarketPhase.MARKET_DAYS)
        monkeypatch.setattr(MarketsApi, "markets_collection", FakeMarketsCollection(market))
        monkeypatch.setattr(PermissionsApi, "user_has_permission", lambda *_a, **_k: True)

    def test_a_full_market_refuses_an_added_vendor_and_writes_nothing(self, applications):
        _hold(applications, LIMIT)

        with pytest.raises(ConflictError) as refused:
            AddedVendors.add_vendor(
                "market-123", {"name": "Walk-in Wares", "email": "walk.in@example.com"}, ADDER)

        assert str(refused.value) == FULL
        assert _held(applications) == LIMIT

    def test_a_market_one_short_takes_the_vendor(self, applications):
        _hold(applications, LIMIT - 1)

        _body, status = AddedVendors.add_vendor(
            "market-123", {"name": "Walk-in Wares", "email": "walk.in@example.com"}, ADDER)

        assert status == 201

    def test_an_address_the_market_holds_is_still_told_so_on_a_full_market(self, applications):
        _hold(applications, LIMIT)

        with pytest.raises(AddedVendors.AddVendorRefused, match="already has an application"):
            AddedVendors.add_vendor(
                "market-123", {"name": "Held", "email": "held0@example.com"}, ADDER)


class TestAnImport:
    def _import(self, markets, *rows):
        return CsvImport.import_applications(markets, markets.doc, _csv(*rows), MAPPING)

    def test_a_file_that_would_pass_the_limit_is_refused_whole(self, markets, applications):
        _hold(applications, 2)

        body, status = self._import(markets, _row(1), _row(2))

        assert status == 400
        assert body["error"] == usage_limits.IMPORT_SENTENCE.format(total="4", limit=str(LIMIT))
        assert _held(applications) == 2

    def test_the_refusal_writes_no_mapping(self, markets, applications):
        _hold(applications, 2)
        before = dict(markets.doc)

        self._import(markets, _row(1), _row(2))

        assert markets.doc == before

    def test_a_file_that_reaches_the_limit_exactly_is_let_through(self, markets, applications):
        _hold(applications, 1)

        body, status = self._import(markets, _row(1), _row(2))

        assert status == 200, body
        assert body["created"] == 2
        assert _held(applications) == LIMIT

    def test_only_addresses_new_to_the_market_count(self, markets, applications):
        _hold(applications, 2)
        applications.insert_one(Application(
            id="vendor1", market_id="market-123", applicant_email="vendor1@ember.test",
            form_data={}, status=ApplicationStatus.OPEN).model_dump())
        assert _held(applications) == LIMIT

        body, status = self._import(markets, _row(1))

        assert status == 200, body
        assert body["created"] == 0 and body["updated"] == 1

    def test_an_address_listed_twice_counts_once(self, markets, applications):
        _hold(applications, 2)

        body, status = self._import(markets, _row(1), _row(1))

        assert status == 200, body
        assert body["created"] == 1

    def test_a_row_the_import_refuses_is_not_counted(self, markets, applications):
        _hold(applications, 2)
        no_name = _row(2).replace("Nadia Okonkwo", "").replace("Ember Ceramics", "")

        body, status = self._import(markets, _row(1), no_name)

        assert status == 200, body
        assert body["created"] == 1 and body["skipped"] == 1

    def test_the_switch_turns_the_check_off(self, monkeypatch, markets, applications):
        monkeypatch.setenv("DISABLE_USAGE_LIMITS", "true")
        _hold(applications, LIMIT)

        body, status = self._import(markets, _row(1), _row(2))

        assert status == 200, body
        assert body["created"] == 2

    def test_a_vendors_save_landing_mid_import_leaves_the_rows_written_and_names_the_refusal(
            self, monkeypatch, markets, applications):
        """The race (spec, "Failure modes"): the whole-file check passed, then a vendor's first
        save took the last place, so the import's second new row meets the limit in ``_upsert``.
        The first row stays, the second is skipped with the sentence, and the import answers."""
        _hold(applications, 1)
        written = CsvImport._write_row

        def a_vendor_saves_first(*args, **kwargs):
            outcome = written(*args, **kwargs)
            if _held(applications) == 2:
                _hold(applications, 1, prefix="racing")
            return outcome

        monkeypatch.setattr(CsvImport, "_write_row", a_vendor_saves_first)

        body, status = self._import(markets, _row(1), _row(2))

        assert status == 200, body
        assert body["created"] == 1
        assert body["skipped"] == 1
        assert [failure["error"] for failure in body["failures"]] == [FULL]
        assert _held(applications) == LIMIT
        assert applications.find_one({"applicant_email": "vendor1@ember.test"}) is not None


def test_the_one_door_refuses_an_arrival_of_any_origin(applications):
    _hold(applications, LIMIT)

    with pytest.raises(ConflictError, match="holds 3 applications"):
        ReviewState.arrive(
            "market-123", "new@example.com", ApplicationOrigin.APPLIED, None,
            ReviewState.Arrival("new@example.com", "apply"))
