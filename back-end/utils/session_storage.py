import logging
import os
from time import monotonic, time

from cachelib.file import FileSystemCache
from flask import Flask, current_app, session
from flask_session import Session
from flask_session.base import ServerSideSessionInterface

from utils.deployment import INSECURE_LOCAL_DEV_VAR, insecure_local_dev

logger = logging.getLogger(__name__)

SESSION_TYPE_VAR = "SESSION_TYPE"

ON_DISK = "filesystem"
IN_COOKIE = "null"

SESSION_FOLDER = "flask_session"

SWEEP_AT_MOST_EVERY_SECONDS = 60
SWEEP_ABOVE_FILES = 500


class FileCacheThatNeverEvictsALiveSession(FileSystemCache):
    _last_sweep = 0.0

    def _prune(self) -> None:
        if self._file_count <= SWEEP_ABOVE_FILES:
            return
        if self._last_sweep and monotonic() - self._last_sweep < SWEEP_AT_MOST_EVERY_SECONDS:
            return
        self._last_sweep = monotonic()
        self._remove_expired(time())


class SessionStorageNotConfiguredError(RuntimeError):
    pass


def session_backend() -> str:
    configured = os.getenv(SESSION_TYPE_VAR, "").strip().lower()

    if configured in (ON_DISK, IN_COOKIE):
        return configured

    if configured:
        raise SessionStorageNotConfiguredError(
            f"{SESSION_TYPE_VAR} is set to '{configured}', which is not a session backend this app "
            f"supports, and flask-session raises on an unrecognized one - so this process would "
            f"fail at import rather than serve anything. Set it to '{ON_DISK}' (sessions on local "
            f"disk: a container or a VM) or '{IN_COOKIE}' (sessions in the signed cookie only: a "
            f"serverless function, which has no disk that outlives a request)."
        )

    if insecure_local_dev():
        logger.warning(
            "%s is not set, so sessions are kept on disk ('%s'). That is this process's business "
            "because it has declared itself a local development one (%s); a deployment has to say "
            "where its sessions live, because the right answer depends on the host.",
            SESSION_TYPE_VAR, ON_DISK, INSECURE_LOCAL_DEV_VAR,
        )
        return ON_DISK

    raise SessionStorageNotConfiguredError(
        f"{SESSION_TYPE_VAR} is not set. It says where this process keeps the organizer's session, "
        f"and there is deliberately no default, because no default is right for both hosts this app "
        f"is deployed to: a serverless function has no disk that outlives a request, so '{ON_DISK}' "
        f"there fails at import - every request answers 500 and nothing names this variable - while "
        f"a container that kept its sessions in the cookie would be carrying state it has a disk "
        f"for. This used to be derived from FLASK_ENV, which the Dockerfile exported as 'development' "
        f"on every deployment built from it, so the derivation answered '{ON_DISK}' exactly where "
        f"it was wrong. Set {SESSION_TYPE_VAR}='{IN_COOKIE}' on a serverless host (Vercel) or "
        f"'{ON_DISK}' on a container or VM, or set {INSECURE_LOCAL_DEV_VAR}=true if this really is "
        f"a local development machine."
    )


def install_session_storage(app: Flask, backend: str) -> None:
    if backend != ON_DISK:
        app.config[SESSION_TYPE_VAR] = backend
        return

    os.makedirs(SESSION_FOLDER, exist_ok=True)
    app.config[SESSION_TYPE_VAR] = "cachelib"
    app.config["SESSION_CACHELIB"] = FileCacheThatNeverEvictsALiveSession(
        SESSION_FOLDER, threshold=SWEEP_ABOVE_FILES, mode=0o600
    )
    Session(app)


def start_a_fresh_session() -> None:
    interface = current_app.session_interface
    if isinstance(interface, ServerSideSessionInterface):
        interface.regenerate(session)
    session.clear()
