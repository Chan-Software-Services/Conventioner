from urllib.parse import urlsplit

import pytest

from conftest import skip_without_real_dependencies

skip_without_real_dependencies()

import utils.email as email_mod
from utils.deployment import INSECURE_LOCAL_DEV_VAR
from utils.email import (
    RESEND_API_KEY_VAR,
    MailerNotConfiguredError,
    assert_mailer_configured,
    frontend_url,
    sendable_key,
)

PUBLISHED_PLACEHOLDER = "re_xxxxxxxxxxxxxxxxxxxxxxxxxxxxx"

A_REAL_KEY = "re_QYt3bK9wLm2ZpR7vX4nHs6Ja"


@pytest.fixture
def local_dev(monkeypatch):
    monkeypatch.setenv(INSECURE_LOCAL_DEV_VAR, "true")


@pytest.fixture
def deployed(monkeypatch):
    monkeypatch.delenv(INSECURE_LOCAL_DEV_VAR, raising=False)


@pytest.fixture(autouse=True)
def no_key(monkeypatch):
    monkeypatch.delenv(RESEND_API_KEY_VAR, raising=False)


class TestADeploymentThatCannotSendMail:
    def test_refuses_to_start_without_a_key(self, deployed):
        with pytest.raises(MailerNotConfiguredError) as exc:
            assert_mailer_configured()

        assert RESEND_API_KEY_VAR in str(exc.value)
        assert INSECURE_LOCAL_DEV_VAR in str(exc.value)

    def test_boots_once_the_key_is_set(self, deployed, monkeypatch):
        monkeypatch.setenv(RESEND_API_KEY_VAR, A_REAL_KEY)

        assert_mailer_configured()

    def test_an_opted_in_local_dev_machine_still_boots_without_one(self, local_dev):
        assert_mailer_configured()


class TestAPlaceholderIsNotAKey:
    def test_boot_refuses_the_placeholder_this_repo_published(self, deployed, monkeypatch):
        monkeypatch.setenv(RESEND_API_KEY_VAR, PUBLISHED_PLACEHOLDER)

        with pytest.raises(MailerNotConfiguredError) as exc:
            assert_mailer_configured()

        assert RESEND_API_KEY_VAR in str(exc.value)
        assert "placeholder" in str(exc.value)

    def test_a_local_dev_machine_is_refused_it_too(self, local_dev, monkeypatch):
        monkeypatch.setenv(RESEND_API_KEY_VAR, PUBLISHED_PLACEHOLDER)

        with pytest.raises(MailerNotConfiguredError):
            assert_mailer_configured()

    def test_it_never_becomes_the_key_the_mailer_sends_with(self, monkeypatch):
        monkeypatch.setenv(RESEND_API_KEY_VAR, PUBLISHED_PLACEHOLDER)

        assert sendable_key() == ""
        assert not email_mod.ready_mailer()


class TestABlankKeyIsNoKey:
    def test_whitespace_is_not_a_key(self, deployed, monkeypatch):
        monkeypatch.setenv(RESEND_API_KEY_VAR, "   ")

        with pytest.raises(MailerNotConfiguredError):
            assert_mailer_configured()

    def test_whitespace_does_not_ready_the_mailer(self, monkeypatch):
        monkeypatch.setenv(RESEND_API_KEY_VAR, "   ")

        assert sendable_key() == ""
        assert not email_mod.ready_mailer()

    def test_a_real_key_does(self, monkeypatch):
        monkeypatch.setenv(RESEND_API_KEY_VAR, A_REAL_KEY)

        assert sendable_key() == A_REAL_KEY
        assert email_mod.ready_mailer()


class TestALocalLinkPointsAt127001:
    @pytest.mark.parametrize("unset", [None, ""], ids=["absent", "blank"])
    def test_an_unset_frontend_url_is_127_0_0_1(self, monkeypatch, unset):
        if unset is None:
            monkeypatch.delenv("FRONTEND_URL", raising=False)
        else:
            monkeypatch.setenv("FRONTEND_URL", unset)
        assert urlsplit(frontend_url()).hostname == "127.0.0.1"

    def test_a_deployment_s_own_is_kept(self, monkeypatch):
        monkeypatch.setenv("FRONTEND_URL", "https://conventioner.io")
        assert frontend_url() == "https://conventioner.io"

    @pytest.mark.parametrize("set_to", ["https://conventioner.io/", "  https://conventioner.io/  "])
    def test_one_trailing_slash_makes_no_doubled_slash_in_a_mailed_link(self, monkeypatch, set_to):
        import resend
        from types import SimpleNamespace

        sent = []
        monkeypatch.setenv("FRONTEND_URL", set_to)
        monkeypatch.setenv(RESEND_API_KEY_VAR, A_REAL_KEY)
        monkeypatch.setattr(email_mod, "_email_disabled", lambda: False)
        monkeypatch.setattr(
            resend.Emails, "send", lambda payload: sent.append(payload) or SimpleNamespace(id="m1")
        )

        assert email_mod.send_password_reset_email("organizer@example.com", "a-token")

        [mail] = sent
        for part in (mail["html"], mail["text"]):
            assert "https://conventioner.io/reset-password?token=a-token" in part
            assert "//reset-password" not in part
