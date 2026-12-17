"""Where the organizer's session is kept, and why no default can be right.

A container keeps sessions on disk. A serverless function has no disk that outlives a request and has
to keep the session in the signed cookie. Whichever of those two you make the default is silently
wrong on the other host - and the one this app had was derived from ``FLASK_ENV``, which the
Dockerfile pins to ``development``, so the derivation answered "disk" on exactly the deployments that
have none.

So it is configuration now, and an unset value is a refusal that names itself rather than an
``OSError`` on a read-only filesystem at import.
"""

import itertools
import warnings
from time import time as real_time

import pytest

from conftest import skip_without_real_dependencies

skip_without_real_dependencies()

from cachelib.file import FileSystemCache
from flask import Flask, session

from utils.deployment import INSECURE_LOCAL_DEV_VAR
from utils.session_storage import (
    IN_COOKIE,
    ON_DISK,
    SESSION_FOLDER,
    SESSION_TYPE_VAR,
    SWEEP_ABOVE_FILES,
    SessionStorageNotConfiguredError,
    install_session_storage,
    session_backend,
)


@pytest.fixture
def local_dev(monkeypatch):
    monkeypatch.setenv(INSECURE_LOCAL_DEV_VAR, "true")


@pytest.fixture
def deployed(monkeypatch):
    """Anything that has not opted in -- which is every deployment, and the default."""
    monkeypatch.delenv(INSECURE_LOCAL_DEV_VAR, raising=False)


class TestADeploymentThatHasNotSaid:
    def test_refuses_to_start(self, monkeypatch, deployed):
        monkeypatch.delenv(SESSION_TYPE_VAR, raising=False)

        with pytest.raises(SessionStorageNotConfiguredError) as exc:
            session_backend()

        assert SESSION_TYPE_VAR in str(exc.value), "the refusal has to name the variable"
        assert IN_COOKIE in str(exc.value), "and the value a serverless deployment needs"

    @pytest.mark.parametrize("flask_env", ["development", "production", ""])
    def test_the_refusal_does_not_depend_on_flask_env(self, monkeypatch, deployed, flask_env):
        """The image ships FLASK_ENV=development and nothing overrides it. Deriving the backend from
        it handed every deployment built from that image the on-disk store, which is the one a
        serverless deployment cannot have."""
        monkeypatch.setenv("FLASK_ENV", flask_env)
        monkeypatch.delenv(SESSION_TYPE_VAR, raising=False)

        with pytest.raises(SessionStorageNotConfiguredError):
            session_backend()

    @pytest.mark.parametrize("backend", [ON_DISK, IN_COOKIE])
    def test_a_backend_this_app_serves_is_taken(self, monkeypatch, deployed, backend):
        monkeypatch.setenv(SESSION_TYPE_VAR, backend)

        assert session_backend() == backend

    def test_a_backend_this_app_does_not_serve_is_refused(self, monkeypatch, deployed):
        """flask-session raises on a backend it does not recognize, so the alternative to refusing
        here is the same refusal with a worse message and a stack trace."""
        monkeypatch.setenv(SESSION_TYPE_VAR, "redis")

        with pytest.raises(SessionStorageNotConfiguredError) as exc:
            session_backend()

        assert "redis" in str(exc.value)


class TestAnOptedInLocalDevMachine:
    def test_keeps_sessions_on_the_disk_it_has(self, monkeypatch, local_dev):
        monkeypatch.delenv(SESSION_TYPE_VAR, raising=False)

        assert session_backend() == ON_DISK

    def test_it_says_so(self, monkeypatch, local_dev, caplog):
        monkeypatch.delenv(SESSION_TYPE_VAR, raising=False)

        with caplog.at_level("WARNING"):
            session_backend()

        assert SESSION_TYPE_VAR in caplog.text


class TestInstallingIt:
    def test_the_on_disk_store_is_a_server_side_one(self, tmp_path, monkeypatch):
        monkeypatch.chdir(tmp_path)
        app = Flask(__name__)
        app.config["SECRET_KEY"] = "a-secret-the-signer-can-be-built-against"

        with warnings.catch_warnings():
            # flask-session's own `filesystem` interface is deprecated, and said so on every run.
            warnings.simplefilter("error", DeprecationWarning)
            install_session_storage(app, ON_DISK)

        assert type(app.session_interface).__name__ == "CacheLibSessionInterface"
        assert isinstance(app.config["SESSION_CACHELIB"], FileSystemCache)
        assert (tmp_path / SESSION_FOLDER).is_dir()

    def test_the_cookie_only_store_installs_nothing(self, tmp_path, monkeypatch):
        """flask-session has no `null` backend: handing it one raises `ValueError` at import, which
        is what the deployment guide's `SESSION_TYPE=null` would have done. Flask's own session
        interface already signs the session into the cookie, which is the whole of what a serverless
        function can keep - so the right move is not to install a store at all."""
        monkeypatch.chdir(tmp_path)
        app = Flask(__name__)
        app.config["SECRET_KEY"] = "a-secret-the-signer-can-be-built-against"
        default_interface = app.session_interface

        install_session_storage(app, IN_COOKIE)

        assert app.session_interface is default_interface
        assert app.config["SESSION_TYPE"] == IN_COOKIE
        assert "SESSION_FILE_DIR" not in app.config
        assert "SESSION_CACHELIB" not in app.config

    def test_the_cookie_only_store_touches_no_disk(self, tmp_path, monkeypatch):
        """The failure this closes: `os.makedirs` on a read-only serverless filesystem, at import,
        turning every request into a 500 that names nothing."""
        monkeypatch.chdir(tmp_path)
        app = Flask(__name__)
        app.config["SECRET_KEY"] = "a-secret-the-signer-can-be-built-against"

        install_session_storage(app, IN_COOKIE)

        assert list(tmp_path.iterdir()) == []


class TestTheOnDiskStoreKeepsEverySessionThatIsLive:
    """cachelib's file cache deletes the soonest-to-expire file once it holds more than its
    threshold, live or not. A page that had signed in a moment ago answered 401 as soon as enough
    other sign-ins had been written after it: the lost session under load in the people-at-scale
    spec, where one test signs in about 150 accounts and three workers run at once."""

    @staticmethod
    def _on_disk_app(tmp_path, monkeypatch):
        monkeypatch.chdir(tmp_path)
        app = Flask(__name__)
        app.config["SECRET_KEY"] = "a-secret-the-signer-can-be-built-against"
        app.config["SESSION_PERMANENT"] = False
        install_session_storage(app, ON_DISK)

        @app.post("/sign-in/<who>")
        def sign_in(who):
            session["login_id"] = who
            return "", 204

        @app.get("/who")
        def who():
            return session.get("login_id", "nobody")

        return app

    @staticmethod
    def _a_clock_that_never_repeats(monkeypatch):
        """File expiries have a second's resolution, so sign-ins written in the same second tie
        and the cache picks among them by directory order. A clock that moves on at every read
        makes the first sign-in the soonest to expire, which is the one the old threshold
        deleted."""
        ticks = itertools.count(int(real_time()))
        monkeypatch.setattr("cachelib.file.time", lambda: next(ticks))

    def test_a_session_outlives_more_sign_ins_than_the_old_threshold(self, tmp_path, monkeypatch):
        app = self._on_disk_app(tmp_path, monkeypatch)
        self._a_clock_that_never_repeats(monkeypatch)
        first = app.test_client()
        first.post("/sign-in/first")

        for n in range(650):
            app.test_client().post(f"/sign-in/other-{n}")

        assert first.get("/who").get_data(as_text=True) == "first"

    def test_the_sessions_that_have_expired_are_still_swept(self, tmp_path, monkeypatch):
        app = self._on_disk_app(tmp_path, monkeypatch)
        cache = app.config["SESSION_CACHELIB"]
        for n in range(400):
            cache.set(f"expired-{n}", {"login_id": "gone"}, timeout=-10)

        for n in range(200):
            app.test_client().post(f"/sign-in/live-{n}")

        folder = tmp_path / SESSION_FOLDER
        kept = [path for path in folder.iterdir() if not cache._is_mgmt(path.name)]
        assert len(kept) == 200

    @staticmethod
    def _on_disk_files(tmp_path, cache):
        return [
            path for path in (tmp_path / SESSION_FOLDER).iterdir() if not cache._is_mgmt(path.name)
        ]

    @staticmethod
    def _expire_ten(cache):
        for n in range(10):
            cache.set(f"expired-{n}", {"login_id": "gone"}, timeout=-10)

    def test_the_sweep_runs_at_most_once_a_minute(self, tmp_path, monkeypatch):
        app = self._on_disk_app(tmp_path, monkeypatch)
        cache = app.config["SESSION_CACHELIB"]
        now = [1000.0]
        monkeypatch.setattr("utils.session_storage.monotonic", lambda: now[0])
        for n in range(SWEEP_ABOVE_FILES + 2):
            app.test_client().post(f"/sign-in/live-{n}")
        self._expire_ten(cache)
        live = len(self._on_disk_files(tmp_path, cache)) - 10

        now[0] += 30
        app.test_client().post("/sign-in/after-thirty-seconds")
        assert len(self._on_disk_files(tmp_path, cache)) == live + 10 + 1

        now[0] += 31
        app.test_client().post("/sign-in/after-a-minute")
        assert len(self._on_disk_files(tmp_path, cache)) == live + 2

    def test_the_sweep_waits_until_the_folder_holds_more_than_the_limit(
        self, tmp_path, monkeypatch
    ):
        app = self._on_disk_app(tmp_path, monkeypatch)
        cache = app.config["SESSION_CACHELIB"]
        # A clock a minute on at every read, so the once-a-minute gate is open at every sweep.
        ticks = itertools.count(1000, 61)
        monkeypatch.setattr("utils.session_storage.monotonic", lambda: next(ticks))
        self._expire_ten(cache)

        app.test_client().post("/sign-in/the-only-live-one")

        assert len(self._on_disk_files(tmp_path, cache)) == 11

    def test_the_sweep_runs_only_above_500_files_not_at_500(self, tmp_path, monkeypatch):
        """The limit is written out here, not read from ``SWEEP_ABOVE_FILES``, so a limit moved in
        the store fails this test rather than moving with it."""
        app = self._on_disk_app(tmp_path, monkeypatch)
        cache = app.config["SESSION_CACHELIB"]
        # A clock a minute on at every read, so the once-a-minute gate is open at every sweep.
        ticks = itertools.count(1000, 61)
        monkeypatch.setattr("utils.session_storage.monotonic", lambda: next(ticks))
        self._expire_ten(cache)
        for n in range(490):
            app.test_client().post(f"/sign-in/live-{n}")
        assert len(self._on_disk_files(tmp_path, cache)) == 500

        app.test_client().post("/sign-in/the-one-past-the-limit")
        assert len(self._on_disk_files(tmp_path, cache)) == 501

        app.test_client().post("/sign-in/the-one-that-sweeps")
        assert len(self._on_disk_files(tmp_path, cache)) == 492
