import re

import pytest

from conftest import skip_without_real_dependencies

skip_without_real_dependencies()

from flask import Flask

from utils.cors import (
    CORS_ALLOWED_ORIGINS_VAR,
    CorsConfigError,
    allowed_origins,
    install_cors,
)
from utils.deployment import INSECURE_LOCAL_DEV_VAR

EVIL = "https://evil.example.com"


@pytest.fixture
def local_dev(monkeypatch):
    monkeypatch.setenv(INSECURE_LOCAL_DEV_VAR, "true")
    monkeypatch.delenv(CORS_ALLOWED_ORIGINS_VAR, raising=False)


@pytest.fixture
def deployed(monkeypatch):
    monkeypatch.delenv(INSECURE_LOCAL_DEV_VAR, raising=False)
    monkeypatch.delenv(CORS_ALLOWED_ORIGINS_VAR, raising=False)


def _allow_origin_for(origin, monkeypatch, **env):
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    app = Flask(__name__)

    @app.route("/markets")
    def markets():
        return {"markets": []}

    install_cors(app, allowed_origins())
    with app.test_client() as client:
        response = client.get("/markets", headers={"Origin": origin})
        return response.headers.get("Access-Control-Allow-Origin")


class TestTheOriginList:
    def test_a_deployment_refuses_to_guess(self, deployed):
        with pytest.raises(CorsConfigError) as exc:
            allowed_origins()

        assert CORS_ALLOWED_ORIGINS_VAR in str(exc.value)
        assert INSECURE_LOCAL_DEV_VAR in str(exc.value)

    @pytest.mark.parametrize("flask_env", ["development", "production", ""])
    def test_the_refusal_does_not_depend_on_flask_env(self, monkeypatch, deployed, flask_env):
        monkeypatch.setenv("FLASK_ENV", flask_env)

        with pytest.raises(CorsConfigError):
            allowed_origins()

    def test_the_configured_origins_are_the_ones_allowed(self, monkeypatch, deployed):
        monkeypatch.setenv(
            CORS_ALLOWED_ORIGINS_VAR, "https://app.example.com, https://admin.example.com",
        )

        assert allowed_origins() == ["https://app.example.com", "https://admin.example.com"]

    def test_a_credentialed_wildcard_is_refused_even_when_asked_for(self, monkeypatch, deployed):
        monkeypatch.setenv(CORS_ALLOWED_ORIGINS_VAR, "https://app.example.com, *")

        with pytest.raises(CorsConfigError) as exc:
            allowed_origins()

        assert CORS_ALLOWED_ORIGINS_VAR in str(exc.value)

    @pytest.mark.parametrize(
        "value", ["https://app.example.com/", "app.example.com", "https://app.example.com/apply"],
    )
    def test_an_entry_that_is_not_an_origin_is_refused(self, monkeypatch, deployed, value):
        monkeypatch.setenv(CORS_ALLOWED_ORIGINS_VAR, value)

        with pytest.raises(CorsConfigError):
            allowed_origins()

    def test_an_opted_in_local_dev_machine_falls_back_to_loopback_only(self, local_dev):
        origins = allowed_origins()

        assert [isinstance(origin, re.Pattern) for origin in origins] == [True]
        assert origins[0].match("http://localhost:5174")
        assert not origins[0].match(EVIL)

    def test_a_local_dev_machine_still_takes_a_configured_list(self, monkeypatch, local_dev):
        monkeypatch.setenv(CORS_ALLOWED_ORIGINS_VAR, "https://app.example.com")

        assert allowed_origins() == ["https://app.example.com"]


class TestTheHeaderTheBrowserIsAnsweredWith:
    def test_a_configured_origin_is_allowed(self, monkeypatch, deployed):
        allowed = _allow_origin_for(
            "https://app.example.com",
            monkeypatch,
            **{CORS_ALLOWED_ORIGINS_VAR: "https://app.example.com"},
        )

        assert allowed == "https://app.example.com"

    def test_any_other_origin_is_not(self, monkeypatch, deployed):
        allowed = _allow_origin_for(
            EVIL, monkeypatch, **{CORS_ALLOWED_ORIGINS_VAR: "https://app.example.com"},
        )

        assert allowed is None

    def test_a_dev_machine_answers_loopback_and_nothing_else(self, monkeypatch, local_dev):
        assert _allow_origin_for("http://localhost:5174", monkeypatch) == "http://localhost:5174"
        assert _allow_origin_for(EVIL, monkeypatch) is None

    def test_a_public_website_is_not_let_into_the_private_network(self, monkeypatch, deployed):
        monkeypatch.setenv(CORS_ALLOWED_ORIGINS_VAR, "https://app.example.com")
        app = Flask(__name__)

        @app.route("/markets")
        def markets():
            return {"markets": []}

        install_cors(app, allowed_origins())
        with app.test_client() as client:
            response = client.options("/markets", headers={
                "Origin": "https://app.example.com",
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Private-Network": "true",
            })

        assert response.headers.get("Access-Control-Allow-Private-Network") != "true"
