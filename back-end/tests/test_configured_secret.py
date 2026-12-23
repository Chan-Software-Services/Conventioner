import inspect

import pytest

import utils.captcha as captcha_mod
import utils.email as email_mod
import utils.secret_key as secret_key_mod
from utils.configured_secret import (
    PUBLISHED_VALUES,
    configured_secret,
    is_published,
)

A_GENERATED_KEY = "SGDdxXn4YCG4M5pDeUjXTt8g0MSTXNKAtePMxo96b3s"


class TestAValueThisRepositoryHasPrinted:
    @pytest.mark.parametrize("published", sorted(PUBLISHED_VALUES))
    def test_is_not_a_secret(self, published):
        assert is_published(published)

    def test_the_case_it_is_typed_in_does_not_launder_it(self):
        assert is_published("TEMP_KEY_CHANGE_IN_PRODUCTION")

    def test_neither_does_the_whitespace_around_it(self):
        assert is_published("  your-resend-api-key\n")

    @pytest.mark.parametrize("placeholder", [
        "re_xxxxxxxxxxxx",
        "sk_XXXXXXXXXXXX",
        "your-api-key",
        "your_secret_here",
        "<generate: python -c 'import secrets; print(secrets.token_urlsafe(48))'>",
    ])
    def test_one_nobody_has_listed_yet_is_caught_by_its_shape(self, placeholder):
        assert is_published(placeholder)


class TestACloudflareTestKeyIsNotASecret:
    @pytest.mark.parametrize("published", [
        "1x0000000000000000000000000000000AA",
        "2x0000000000000000000000000000000AA",
        "3x0000000000000000000000000000000AA",
        "1x00000000000000000000AA",
        "3x00000000000000000000FF",
        "2x00000000000000000000AB",
    ])
    def test_is_not_a_secret(self, published):
        assert is_published(published)
        assert configured_secret(f"  {published}\n") == ""

    @pytest.mark.parametrize("real", [
        "0x4AAAAAAAB2cDeFgHiJkLmN",
        "0x4AAAAAAAB2cDeFgHiJkLmNoPqRsTuVwXyZ01",
        "1x000000000000000000AA",
    ], ids=["a site key", "a secret", "too few zeros"])
    def test_a_key_of_another_shape_is_not_mistaken_for_one(self, real):
        assert not is_published(real)


class TestARealSecret:
    def test_is_not_mistaken_for_a_placeholder(self):
        assert not is_published(A_GENERATED_KEY)
        assert not is_published("re_QYt3bK9wLm2ZpR7vX4nHs6Ja")

    def test_survives_the_read(self):
        assert configured_secret(A_GENERATED_KEY) == A_GENERATED_KEY

    def test_the_whitespace_a_env_file_carries_is_stripped(self):
        assert configured_secret(f"  {A_GENERATED_KEY}  ") == A_GENERATED_KEY


class TestAValueThatHoldsNoSecret:
    def test_an_unset_variable_holds_none(self):
        assert configured_secret("") == ""
        assert configured_secret(None) == ""

    def test_a_blank_one_holds_none(self):
        assert configured_secret("   ") == ""
        assert not is_published("   "), "blank is unset, not published - the refusals differ"

    def test_a_published_one_holds_none(self):
        assert configured_secret("re_xxxxxxxxxxxxxxxxxxxxxxxxxxxxx") == ""


class TestEverySecretAsksThisModule:
    @pytest.mark.parametrize("reads_the_secret", [
        secret_key_mod.signing_secret,
        captcha_mod.verifiable_secret,
        email_mod.sendable_key,
    ])
    def test_it_is_the_one_that_decides(self, reads_the_secret):
        assert "configured_secret" in inspect.getsource(reads_the_secret)

    @pytest.mark.parametrize("variable, reads_the_secret", [
        (secret_key_mod.SECRET_KEY_VAR, secret_key_mod.signing_secret),
        (captcha_mod.TURNSTILE_SECRET_KEY_VAR, captcha_mod.verifiable_secret),
        (email_mod.RESEND_API_KEY_VAR, email_mod.sendable_key),
    ])
    def test_each_one_reads_its_variable_when_it_is_asked(
        self, monkeypatch, variable, reads_the_secret,
    ):
        monkeypatch.setenv(variable, f"  {A_GENERATED_KEY}  ")

        assert reads_the_secret() == A_GENERATED_KEY
