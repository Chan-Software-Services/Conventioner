from conftest import FakeMarketsCollection, client_market, stored_market

import api.markets as MarketsApi
import api.permissions as PermissionsApi
from datatypes import IntakeMode, MarketPhase, intake_mode_from_market_document
from market_documents import market_from_document


def _collection(monkeypatch, doc):
    fake = FakeMarketsCollection(doc)
    monkeypatch.setattr(MarketsApi, "markets_collection", fake)
    monkeypatch.setattr(PermissionsApi, "user_has_permission", lambda *_args, **_kwargs: True)
    return fake


class TestReadingItFromAStoredDocument:
    def test_a_document_that_names_no_intake_mode_is_csv(self):
        assert intake_mode_from_market_document(stored_market()) is IntakeMode.CSV

    def test_a_document_that_names_form_intake_is_form(self):
        doc = stored_market(intakeMode="form")
        assert intake_mode_from_market_document(doc) is IntakeMode.FORM

    def test_only_the_camel_case_spelling_is_read(self):
        doc = stored_market()
        doc.pop("intakeMode", None)
        doc["intake_mode"] = "form"
        assert intake_mode_from_market_document(doc) is IntakeMode.CSV

    def test_an_unrecognized_value_reads_as_csv_rather_than_raising(self):
        doc = stored_market(intakeMode="carrier_pigeon")
        assert intake_mode_from_market_document(doc) is IntakeMode.CSV

    def test_reading_an_unrecognized_value_does_not_rewrite_the_document(self):
        doc = stored_market(intakeMode="carrier_pigeon")
        intake_mode_from_market_document(doc)
        assert doc["intakeMode"] == "carrier_pigeon"

    def test_a_blank_value_is_csv(self):
        assert intake_mode_from_market_document(stored_market(intakeMode="")) is IntakeMode.CSV


class TestParsingAStoredMarket:
    def test_a_parsed_market_carries_the_stored_intake_mode(self):
        market = market_from_document(stored_market(intakeMode="form"))
        assert market.intake_mode is IntakeMode.FORM

    def test_a_parsed_market_with_no_stored_intake_mode_is_csv(self):
        assert market_from_document(stored_market()).intake_mode is IntakeMode.CSV

    def test_an_unrecognized_intake_mode_degrades_instead_of_failing_the_parse(self):
        market = market_from_document(stored_market(intakeMode="carrier_pigeon"))
        assert market.intake_mode is IntakeMode.CSV

    def test_an_unrecognized_phase_degrades_instead_of_failing_the_parse(self):
        doc = stored_market(phase=MarketPhase.ARCHIVED)
        doc["phase"] = "intermission"
        assert market_from_document(doc).phase is MarketPhase.ARCHIVED


class TestCreatingAMarket:
    def test_a_create_body_may_name_the_intake_mode(self, monkeypatch):
        fake = _collection(monkeypatch, None)
        MarketsApi.create_market(client_market(intake_mode=IntakeMode.FORM), "user-1")
        assert fake.inserted["intakeMode"] == "form"

    def test_a_market_created_without_one_is_csv(self, monkeypatch):
        fake = _collection(monkeypatch, None)
        MarketsApi.create_market(client_market(), "user-1")
        assert fake.inserted["intakeMode"] == "csv"
