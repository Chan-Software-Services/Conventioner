import pytest

from conftest import skip_without_real_dependencies

skip_without_real_dependencies()

import utils.secret_key as secret_key_module
from utils.configured_secret import PUBLISHED_VALUES
from utils.deployment import INSECURE_LOCAL_DEV_VAR
from utils.secret_key import (
    MINIMUM_SECRET_LENGTH,
    ORGANIZER_SESSIONS,
    SECRET_KEY_VAR,
    VENDOR_TOKENS,
    SecretKeyNotConfiguredError,
    derived_key,
    signing_secret,
    vendor_token_key,
)

PUBLISHED_FALLBACK = "TEMP_KEY_CHANGE_IN_PRODUCTION"

A_REAL_SECRET = "SGDdxXn4YCG4M5pDeUjXTt8g0MSTXNKAtePMxo96b3s"


@pytest.fixture(autouse=True)
def no_secret_carried_between_tests(monkeypatch):
    monkeypatch.setattr(secret_key_module, "_ephemeral_secret", None)


@pytest.fixture
def local_dev(monkeypatch):
    monkeypatch.setenv(INSECURE_LOCAL_DEV_VAR, "true")


@pytest.fixture
def deployed(monkeypatch):
    monkeypatch.delenv(INSECURE_LOCAL_DEV_VAR, raising=False)


class TestADeploymentWithoutASecret:
    def test_refuses_to_start(self, monkeypatch, deployed):
        monkeypatch.delenv(SECRET_KEY_VAR, raising=False)

        with pytest.raises(SecretKeyNotConfiguredError) as exc:
            signing_secret()

        assert SECRET_KEY_VAR in str(exc.value), "the refusal has to name the variable"
        assert INSECURE_LOCAL_DEV_VAR in str(exc.value)

    def test_an_empty_secret_is_no_secret(self, monkeypatch, deployed):
        monkeypatch.setenv(SECRET_KEY_VAR, "   ")

        with pytest.raises(SecretKeyNotConfiguredError):
            signing_secret()

    @pytest.mark.parametrize("flask_env", ["development", "production", ""])
    def test_the_refusal_does_not_depend_on_flask_env(self, monkeypatch, deployed, flask_env):
        monkeypatch.setenv("FLASK_ENV", flask_env)
        monkeypatch.delenv(SECRET_KEY_VAR, raising=False)

        with pytest.raises(SecretKeyNotConfiguredError):
            signing_secret()

    def test_a_configured_secret_is_the_one_used(self, monkeypatch, deployed):
        monkeypatch.setenv(SECRET_KEY_VAR, A_REAL_SECRET)

        assert signing_secret() == A_REAL_SECRET


class TestASecretThisRepositoryHasAlreadyPublished:
    @pytest.mark.parametrize("published", sorted(PUBLISHED_VALUES))
    def test_every_value_this_repo_ever_shipped_is_refused(
        self, monkeypatch, deployed, published,
    ):
        monkeypatch.setenv(SECRET_KEY_VAR, published)

        with pytest.raises(SecretKeyNotConfiguredError) as exc:
            signing_secret()

        assert "published" in str(exc.value)

    def test_a_placeholder_nobody_has_listed_yet_is_refused_by_its_shape(
        self, monkeypatch, deployed,
    ):
        monkeypatch.setenv(SECRET_KEY_VAR, "sk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx")

        with pytest.raises(SecretKeyNotConfiguredError) as exc:
            signing_secret()

        assert "published" in str(exc.value)

    def test_the_removed_fallback_is_one_of_them(self, monkeypatch, deployed):
        monkeypatch.setenv(SECRET_KEY_VAR, PUBLISHED_FALLBACK)

        with pytest.raises(SecretKeyNotConfiguredError):
            signing_secret()

    def test_the_case_it_is_typed_in_does_not_launder_it(self, monkeypatch, deployed):
        monkeypatch.setenv(SECRET_KEY_VAR, PUBLISHED_FALLBACK.lower())

        with pytest.raises(SecretKeyNotConfiguredError):
            signing_secret()

    def test_a_local_dev_machine_is_refused_it_too(self, monkeypatch, local_dev):
        monkeypatch.setenv(SECRET_KEY_VAR, PUBLISHED_FALLBACK)

        with pytest.raises(SecretKeyNotConfiguredError):
            signing_secret()


class TestASecretTooShortToStayOne:
    def test_a_short_key_is_refused(self, monkeypatch, deployed):
        monkeypatch.setenv(SECRET_KEY_VAR, "a" * (MINIMUM_SECRET_LENGTH - 1))

        with pytest.raises(SecretKeyNotConfiguredError) as exc:
            signing_secret()

        assert str(MINIMUM_SECRET_LENGTH) in str(exc.value)

    def test_the_generated_key_the_refusal_recommends_is_accepted(self, monkeypatch, deployed):
        import secrets

        generated = secrets.token_urlsafe(48)
        monkeypatch.setenv(SECRET_KEY_VAR, generated)

        assert signing_secret() == generated


class TestAnOptedInLocalDevMachine:
    def test_gets_a_secret_that_is_not_in_this_repository(self, monkeypatch, local_dev):
        monkeypatch.delenv(SECRET_KEY_VAR, raising=False)

        secret = signing_secret()

        assert secret
        assert secret != PUBLISHED_FALLBACK, "a committed fallback is a key anyone can read"

    def test_the_secret_is_unpredictable(self, monkeypatch, local_dev):
        monkeypatch.delenv(SECRET_KEY_VAR, raising=False)
        first = signing_secret()

        monkeypatch.setattr(secret_key_module, "_ephemeral_secret", None)
        second = signing_secret()

        assert first != second
        assert len(first) >= 32

    def test_the_secret_is_stable_within_the_process(self, monkeypatch, local_dev):
        monkeypatch.delenv(SECRET_KEY_VAR, raising=False)

        assert signing_secret() == signing_secret()

    def test_it_says_so_every_time(self, monkeypatch, local_dev, caplog):
        monkeypatch.delenv(SECRET_KEY_VAR, raising=False)

        with caplog.at_level("WARNING"):
            signing_secret()

        assert INSECURE_LOCAL_DEV_VAR in caplog.text
        assert SECRET_KEY_VAR in caplog.text


class TestEachSignerHasItsOwnKey:
    def test_the_keys_differ_from_each_other_and_from_the_secret(self):
        sessions = derived_key(A_REAL_SECRET, ORGANIZER_SESSIONS)
        tokens = derived_key(A_REAL_SECRET, VENDOR_TOKENS)

        assert len({sessions, tokens, A_REAL_SECRET}) == 3

    def test_a_key_is_the_same_for_the_same_secret(self):
        assert derived_key(A_REAL_SECRET, VENDOR_TOKENS) == derived_key(A_REAL_SECRET, VENDOR_TOKENS)

    def test_another_secret_gives_another_key(self):
        other = A_REAL_SECRET[::-1]

        assert derived_key(other, ORGANIZER_SESSIONS) != derived_key(A_REAL_SECRET, ORGANIZER_SESSIONS)
        assert derived_key(other, VENDOR_TOKENS) != derived_key(A_REAL_SECRET, VENDOR_TOKENS)

    def test_a_key_is_as_long_as_the_hash_it_comes_from(self):
        assert len(bytes.fromhex(derived_key(A_REAL_SECRET, VENDOR_TOKENS))) == 32

    def test_the_vendor_token_key_is_derived_from_the_configured_secret(self, monkeypatch, deployed):
        monkeypatch.setenv(SECRET_KEY_VAR, A_REAL_SECRET)

        assert vendor_token_key() == derived_key(A_REAL_SECRET, VENDOR_TOKENS)

    def test_the_vendor_token_key_refuses_as_the_secret_does(self, monkeypatch, deployed):
        monkeypatch.delenv(SECRET_KEY_VAR, raising=False)

        with pytest.raises(SecretKeyNotConfiguredError):
            vendor_token_key()
