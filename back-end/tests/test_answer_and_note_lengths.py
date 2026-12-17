"""A text answer and a vendor note are each at most 10,000 characters (T832).

The cap holds a custom text answer, an essential text answer (the names, the table-share words and
the request), an organizer's update of either, an import row (skipped with its sentence) and an
organizer's note on a vendor. It is a bound on the size of what is stored, not a quota, so it holds
with ``DISABLE_USAGE_LIMITS`` set. Ten thousand characters is kept; one more is refused, in the
form's own words, with the question's label.
"""
import pytest

import csv_import as CsvImport
import essential_fields as EssentialFields
import usage_limits
import vendor_notes as VendorNotes
from application_write import validated_answer, form_data_errors
from client_errors import BadRequestError
from datatypes import EssentialFormOptions
from test_csv_import import GOOD_ROW, MAPPING, _csv, markets  # noqa: F401 (a fixture)

LIMIT = usage_limits.ANSWER_CHARACTERS
OPTIONS = EssentialFormOptions(dates=["2026-08-01"], sections=[], table_types=[], tiers=[])
NO_OPTIONS = EssentialFormOptions(dates=[], sections=[], table_types=[], tiers=[])
TEXT = {"key": "story", "label": "Your story", "type": "text", "required": False}


def _sentence(label: str) -> str:
    return f"'{label}' can be at most {LIMIT:,} characters."


def _long(extra: int = 0) -> str:
    return "x" * (LIMIT + extra)


@pytest.fixture(autouse=True)
def the_limit_holds_with_the_quota_off(monkeypatch):
    """The length is a bound on what is stored, so the switch that turns quotas off leaves it."""
    monkeypatch.setenv("DISABLE_USAGE_LIMITS", "true")


class TestACustomTextAnswer:
    def test_ten_thousand_characters_are_kept(self):
        error, value = validated_answer(TEXT, _long())

        assert (error, value) == (None, _long())

    def test_one_more_is_refused_with_the_sentence(self):
        error, _value = validated_answer(TEXT, _long(1))

        assert error == _sentence("Your story")

    def test_the_spaces_around_it_are_not_counted(self):
        error, _value = validated_answer(TEXT, f"  {_long()}  ")

        assert error is None

    def test_the_import_names_it_among_a_rows_reasons(self):
        errors = form_data_errors({"story": _long(1)}, [TEXT])

        assert errors == [_sentence("Your story")]


class TestAnEssentialTextAnswer:
    def _save(self, **answers):
        return EssentialFields.validated_essential_answers(
            {**{EssentialFields.FULL_NAME_KEY: "Ana Rivera"}, **answers}, NO_OPTIONS,
        )

    @pytest.mark.parametrize("key, label", [
        (EssentialFields.FULL_NAME_KEY, EssentialFields.FULL_NAME_LABEL),
        (EssentialFields.PREFERRED_NAME_KEY, EssentialFields.PREFERRED_NAME_LABEL),
        (EssentialFields.BUSINESS_NAME_KEY, EssentialFields.BUSINESS_NAME_LABEL),
    ])
    def test_a_name_of_ten_thousand_is_kept_and_one_more_refused(self, key, label):
        error, stored = self._save(**{key: _long()})
        assert error is None
        assert stored[key] == _long()

        error, stored = self._save(**{key: _long(1)})
        assert (error, stored) == (_sentence(label), {})

    def test_the_request_is_held_to_it(self):
        error, stored = self._save(**{EssentialFields.REQUEST_KEY: _long()})
        assert (error, stored[EssentialFields.REQUEST_KEY]) == (None, _long())

        error, _stored = self._save(**{EssentialFields.REQUEST_KEY: _long(1)})
        assert error == _sentence(EssentialFields.REQUEST_LABEL)

    def test_the_table_share_words_are_held_to_it(self):
        def reasons(words):
            return EssentialFields.essential_answer_errors(
                {EssentialFields.FULL_NAME_KEY: "Ana Rivera",
                 EssentialFields.TABLE_SHARE_EMAIL_KEY: words}, OPTIONS, limit_required=False,
            )

        sentence = _sentence(EssentialFields.TABLE_SHARE_EMAIL_LABEL)
        assert sentence not in reasons(_long())
        assert sentence in reasons(_long(1))

    def test_every_reason_is_named_not_only_the_first(self):
        errors = EssentialFields.essential_answer_errors(
            {EssentialFields.FULL_NAME_KEY: _long(1), EssentialFields.PREFERRED_NAME_KEY: _long(1)},
            NO_OPTIONS,
        )

        assert errors == [
            _sentence(EssentialFields.FULL_NAME_LABEL),
            _sentence(EssentialFields.PREFERRED_NAME_LABEL),
        ]


class TestAnOrganizersUpdateOfAnAnswer:
    def test_an_essential_answer_is_held_to_it(self):
        current = {EssentialFields.FULL_NAME_KEY: "Ana Rivera"}

        error, stored = EssentialFields.validated_essential_update(
            current,
            {EssentialFields.PREFERRED_NAME_KEY: _long()},
            NO_OPTIONS,
            limit_required=False,
        )
        assert (error, stored) == (None, {EssentialFields.PREFERRED_NAME_KEY: _long()})

        error, stored = EssentialFields.validated_essential_update(
            current, {EssentialFields.PREFERRED_NAME_KEY: _long(1)}, NO_OPTIONS,
            limit_required=False,
        )
        assert (error, stored) == (_sentence(EssentialFields.PREFERRED_NAME_LABEL), {})

    def test_an_answer_the_update_leaves_is_not_judged(self):
        """What the vendor wrote and the update does not touch is not the organizer's to be refused
        for (an application stored before the cap may hold more)."""
        current = {EssentialFields.FULL_NAME_KEY: "Ana Rivera",
                   EssentialFields.REQUEST_KEY: _long(5)}

        error, _stored = EssentialFields.validated_essential_update(
            current, {EssentialFields.PREFERRED_NAME_KEY: "Ana"}, NO_OPTIONS, limit_required=False,
        )

        assert error is None


class TestAnImportRow:
    def test_a_long_answer_skips_the_row_with_the_sentence(self, markets, applications):  # noqa: F811
        row = GOOD_ROW.replace("Ember Ceramics", _long(1))

        body, _status = CsvImport.import_applications(markets, markets.doc, _csv(row), MAPPING)

        assert body["created"] == 0
        assert body["skipped"] == 1
        assert _sentence("Business Name") in body["failures"][0]["error"]

    def test_ten_thousand_is_imported(self, markets, applications):  # noqa: F811
        row = GOOD_ROW.replace("Ember Ceramics", _long())

        body, _status = CsvImport.import_applications(markets, markets.doc, _csv(row), MAPPING)

        assert (body["created"], body["skipped"]) == (1, 0)

    def test_a_long_name_skips_the_row_with_the_sentence(self, markets, applications):  # noqa: F811
        row = GOOD_ROW.replace("Nadia Okonkwo", _long(1))

        body, _status = CsvImport.import_applications(markets, markets.doc, _csv(row), MAPPING)

        assert body["skipped"] == 1
        assert _sentence(EssentialFields.FULL_NAME_LABEL) in body["failures"][0]["error"]


class TestANote:
    @pytest.fixture(autouse=True)
    def notes(self, monkeypatch):
        from conftest import FakeApplicationsCollection

        fake = FakeApplicationsCollection()
        monkeypatch.setattr(VendorNotes, "vendor_notes_collection", fake)
        return fake

    def test_ten_thousand_characters_are_kept(self):
        VendorNotes.write_note("m1", "ana@example.com", _long(), "org@example.com")

        assert VendorNotes.notes_for_market("m1")["ana@example.com"]["note"] == _long()

    def test_one_more_is_refused_with_the_sentence_and_nothing_is_written(self):
        with pytest.raises(BadRequestError) as refused:
            VendorNotes.write_note("m1", "ana@example.com", _long(1), "org@example.com")

        assert str(refused.value) == f"A note can be at most {LIMIT:,} characters."
        assert VendorNotes.notes_for_market("m1") == {}

    def test_the_spaces_around_it_are_not_counted(self):
        VendorNotes.write_note("m1", "ana@example.com", f" {_long()} ", "org@example.com")

        assert VendorNotes.notes_for_market("m1")["ana@example.com"]["note"] == _long()
