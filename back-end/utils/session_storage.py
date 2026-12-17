"""Where this process keeps the organizer's session, and why it has to be told rather than guess.

There is no default that is right for both hosts this app is deployed to. A container or VM keeps
sessions on disk; a serverless function has no disk that outlives a request, so it has to keep the
session in the signed cookie instead. Pick either one as the default and it is wrong - silently, and
only on the other host.

That was the state this variable was in. ``SESSION_TYPE`` fell back to ``filesystem`` unless
``FLASK_ENV == "production"``, and the Dockerfile exported ``FLASK_ENV=development`` with nothing
overriding it - the same shape as the CORS hole this package exists to close: a variable derived from
another variable whose default lies. ``FLASK_ENV`` is gone from this repository entirely now, which
is what makes the rule structural: a variable nobody sets is one nobody can key on. A serverless deployment that trusted the derivation got
``filesystem``, ``os.makedirs`` raised on the read-only filesystem at import, and every request
answered 500 without naming a thing.

So the backend is configuration, and an unset value is a boot refusal that names itself - the same
answer, and for the same reason, as the four in ``check_public_endpoint_defenses`` (``app.py``). The
local-development escape hatch (see ``utils.deployment``) keeps sessions on disk, because a laptop
has one.

``null`` installs *nothing*: Flask's own session interface already keeps the session in the signed
cookie, which is the only store a serverless function has. flask-session has no ``null`` backend -
handing it one raises ``ValueError`` at import - so the cookie-only deployment is the one that does
not call ``Session(app)`` at all.
"""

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
    """cachelib's file cache with its eviction taken out.

    Past its threshold cachelib deletes the files that expire soonest until it is back under it, and
    a signed-in session is one of those files: the oldest sign-in on the disk was ended by whoever
    signed in after the threshold was crossed, and its browser's next request answered 401. One
    people-at-scale E2E test signs in about 150 accounts, so three workers crossed 500 files within
    a minute and a page lost its session. A stored session ends when it expires, or its browser
    signs out or signs in again, never because another browser signed in.

    What bounds the folder instead is the sign-in lifetime: files past their expiry are swept,
    at most once a minute and only while the folder holds more than ``SWEEP_ABOVE_FILES`` of them.
    """

    _last_sweep = 0.0

    def _prune(self) -> None:
        if self._file_count <= SWEEP_ABOVE_FILES:
            return
        if self._last_sweep and monotonic() - self._last_sweep < SWEEP_AT_MOST_EVERY_SECONDS:
            return
        self._last_sweep = monotonic()
        self._remove_expired(time())


class SessionStorageNotConfiguredError(RuntimeError):
    """Nothing has said where sessions live, and the wrong guess does not fail until it is deployed."""


def session_backend() -> str:
    """Where this deployment keeps the organizer's session.

    Returns:
        ``filesystem`` (server-side, on local disk) or ``null`` (in the signed cookie only).

    Raises:
        SessionStorageNotConfiguredError: when nothing is configured and this is not an opted-in
            local development process, or when the configured value is not a backend this app
            supports.
    """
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
    """Install the session store the check confirmed this host can actually keep.

    Takes the backend rather than reading it, for the same reason ``install_cors`` takes the origin
    list: asking whether this deployment is configured must not configure it.

    ``null`` installs nothing on purpose. Flask's own session interface signs the session into the
    cookie, which is what a serverless function needs and what flask-session cannot give it - there
    is no ``null`` backend, and ``Session(app)`` raises on one.
    """
    if backend != ON_DISK:
        app.config[SESSION_TYPE_VAR] = backend
        return

    # On disk, through cachelib's file cache handed to flask-session directly. Its own `filesystem`
    # interface is deprecated and said so in every test run (E26/F10/S02); this is the store it
    # wraps, at its owner-only file mode, but one that sweeps expired files and never evicts a live
    # one. `SESSION_TYPE` here is flask-session's name for the backend, not this variable's.
    os.makedirs(SESSION_FOLDER, exist_ok=True)
    app.config[SESSION_TYPE_VAR] = "cachelib"
    app.config["SESSION_CACHELIB"] = FileCacheThatNeverEvictsALiveSession(
        SESSION_FOLDER, threshold=SWEEP_ABOVE_FILES, mode=0o600
    )
    Session(app)


def keeps_sessions_on_disk(app: Flask) -> bool:
    """Whether this app's sessions are files in ``SESSION_FOLDER``: the one store that needs sweeping.

    Asked of what was installed rather than of ``SESSION_TYPE``, which holds flask-session's name
    for the backend (``cachelib``) and not this app's (``filesystem``).
    """
    return isinstance(app.config.get("SESSION_CACHELIB"), FileSystemCache)


def start_a_fresh_session() -> None:
    """Empty this request's session and, on a store that keeps it, give it a new id: every sign-in
    starts here, so no session cookie issued before a sign-in by password or code carries the new
    sign-in, and a restore by the remember cookie keeps nothing of the session it was sent.

    In the signed cookie (``null``) the cookie is the session, so the answer's cookie is a new one
    whatever it held. On disk the cookie only names a stored session, so the stored one is deleted
    and the session is saved under a new id. flask-session gives an empty session a new id as it
    opens it (it never takes an id it has nothing stored under), so only a session with something
    in it needs one here.
    """
    interface = current_app.session_interface
    if isinstance(interface, ServerSideSessionInterface):
        interface.regenerate(session)
    session.clear()
