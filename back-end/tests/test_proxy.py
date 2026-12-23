import pytest

from conftest import skip_without_real_dependencies

skip_without_real_dependencies()

from flask import Flask, request
from werkzeug.middleware.proxy_fix import ProxyFix

from utils.deployment import INSECURE_LOCAL_DEV_VAR
from utils.proxy import (
    TRUSTED_PROXY_HOPS_VAR,
    TrustedProxyConfigError,
    install_trusted_proxy_fix,
    trusted_proxy_hops,
)


def _app_reporting_the_caller() -> Flask:
    app = Flask(__name__)

    @app.route("/whoami")
    def whoami():
        return {"ip": request.remote_addr}

    return app


@pytest.fixture
def local_dev(monkeypatch):
    monkeypatch.setenv(INSECURE_LOCAL_DEV_VAR, "true")


@pytest.fixture
def deployed(monkeypatch):
    monkeypatch.delenv(INSECURE_LOCAL_DEV_VAR, raising=False)


class TestTrustedProxyHops:
    def test_an_opted_in_local_dev_machine_defaults_to_trusting_nothing(
        self, monkeypatch, local_dev,
    ):
        monkeypatch.delenv(TRUSTED_PROXY_HOPS_VAR, raising=False)

        assert trusted_proxy_hops() == 0

    def test_a_deployment_refuses_to_guess(self, monkeypatch, deployed):
        monkeypatch.delenv(TRUSTED_PROXY_HOPS_VAR, raising=False)

        with pytest.raises(TrustedProxyConfigError) as exc:
            trusted_proxy_hops()

        assert TRUSTED_PROXY_HOPS_VAR in str(exc.value)
        assert INSECURE_LOCAL_DEV_VAR in str(exc.value)

    @pytest.mark.parametrize("flask_env", ["development", "production", ""])
    def test_the_refusal_does_not_depend_on_flask_env(self, monkeypatch, deployed, flask_env):
        monkeypatch.setenv("FLASK_ENV", flask_env)
        monkeypatch.delenv(TRUSTED_PROXY_HOPS_VAR, raising=False)

        with pytest.raises(TrustedProxyConfigError):
            trusted_proxy_hops()

    def test_a_deployment_takes_an_explicit_zero(self, monkeypatch, deployed):
        monkeypatch.setenv(TRUSTED_PROXY_HOPS_VAR, "0")

        assert trusted_proxy_hops() == 0

    def test_a_count_is_read(self, monkeypatch, deployed):
        monkeypatch.setenv(TRUSTED_PROXY_HOPS_VAR, "2")

        assert trusted_proxy_hops() == 2

    @pytest.mark.parametrize("value", ["yes", "1.5", "-1"])
    def test_a_value_that_is_not_a_hop_count_is_refused(self, monkeypatch, local_dev, value):
        monkeypatch.setenv(TRUSTED_PROXY_HOPS_VAR, value)

        with pytest.raises(TrustedProxyConfigError):
            trusted_proxy_hops()


class TestInstallTrustedProxyFix:
    def test_no_hops_reads_no_forwarded_header(self):
        app = _app_reporting_the_caller()

        install_trusted_proxy_fix(app, 0)

        assert not isinstance(app.wsgi_app, ProxyFix)

    def test_the_declared_hops_are_the_ones_trusted(self):
        app = _app_reporting_the_caller()

        install_trusted_proxy_fix(app, 1)

        assert isinstance(app.wsgi_app, ProxyFix)
        assert app.wsgi_app.x_for == 1


class TestTheAddressARequestIsCreditedTo:
    def _remote_addr(self, hops, **headers):
        app = _app_reporting_the_caller()
        install_trusted_proxy_fix(app, hops)
        with app.test_client() as client:
            return client.get(
                "/whoami", headers=headers, environ_base={"REMOTE_ADDR": "10.0.0.1"},
            ).get_json()["ip"]

    def test_with_no_proxy_a_forged_header_is_ignored(self):
        addr = self._remote_addr(0, **{"X-Forwarded-For": "198.51.100.7"})

        assert addr == "10.0.0.1"

    def test_behind_one_proxy_the_caller_is_the_hop_the_proxy_appended(self):
        addr = self._remote_addr(1, **{"X-Forwarded-For": "203.0.113.5"})

        assert addr == "203.0.113.5"

    def test_a_caller_cannot_forge_the_address_it_is_counted_at(self):
        addr = self._remote_addr(1, **{"X-Forwarded-For": "1.2.3.4, 5.6.7.8, 203.0.113.5"})

        assert addr == "203.0.113.5"

    def test_two_trusted_hops_read_past_the_second_one(self):
        addr = self._remote_addr(2, **{"X-Forwarded-For": "203.0.113.5, 172.16.0.9"})

        assert addr == "203.0.113.5"
