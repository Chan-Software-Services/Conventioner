import importlib
import os
import sys
import threading
import uuid
from typing import Any, Callable, Dict, List, NamedTuple, Optional, Tuple

import db_config
from conftest import BACK_END_DIR

TESTS_DIR = os.path.join(BACK_END_DIR, "tests")

URI_VARIABLE = "REAL_MONGODB_URI"
REQUIRED_VARIABLE = "REAL_MONGODB_REQUIRED"

NOT_SET = "REAL_MONGODB_URI is not set: the real-MongoDB tests run in CI's backend job"
REQUIRED_BUT_NOT_SET = "REAL_MONGODB_REQUIRED is set but REAL_MONGODB_URI is not"

DATABASE_PREFIX = "real_mongo_"


class Server(NamedTuple):
    uri: Optional[str] = None
    skip: Optional[str] = None
    fail: Optional[str] = None


def server_refusal(uri: str) -> Optional[str]:
    if uri.startswith("mongodb+srv://"):
        return (f"Refusing {URI_VARIABLE}: a mongodb+srv:// URI names a hosted cluster by DNS, and "
                "the real-MongoDB tests run only on a test server on this machine.")
    targets = db_config.uri_targets(uri)
    if not targets:
        return (f"Refusing {URI_VARIABLE}: it is not a mongodb:// connection string naming a host, "
                "so it names no test server on this machine.")
    for host, port in targets:
        if not db_config.is_loopback(host):
            return (f"Refusing {URI_VARIABLE}: {host} is not a loopback address, and the "
                    "real-MongoDB tests run only on a test server on this machine.")
        if port == db_config.PRIMARY_STACK_PORT:
            return (f"Refusing {URI_VARIABLE}: {host}:{port} is the primary checkout's stack's "
                    "MongoDB. Name a worktree stack's (127.0.0.1:$TH_MONGO_PORT) or CI's service "
                    "(127.0.0.1:27117).")
    return None


def the_server(environ=None) -> Server:
    environ = os.environ if environ is None else environ
    uri = (environ.get(URI_VARIABLE) or "").strip()
    if not uri:
        if (environ.get(REQUIRED_VARIABLE) or "").strip().lower() in db_config._TRUTHY:
            return Server(fail=REQUIRED_BUT_NOT_SET)
        return Server(skip=NOT_SET)
    refusal = server_refusal(uri)
    if refusal:
        return Server(fail=refusal)
    return Server(uri=uri)


def fresh_database_name() -> str:
    return DATABASE_PREFIX + uuid.uuid4().hex[:12]


class fresh_database:
    def __init__(self, client):
        self.client = client
        self.name = fresh_database_name()

    def __enter__(self):
        return self.client[self.name]

    def __exit__(self, *_exc):
        assert self.name.startswith(DATABASE_PREFIX)
        self.client.drop_database(self.name)
        return False


def is_back_end_file(path: str) -> bool:
    parts = os.path.relpath(os.path.abspath(path), BACK_END_DIR).split(os.sep)
    if parts[0] in ("..", "tests", "migrations") or parts[0].startswith("."):
        return False
    return "site-packages" not in parts


def back_end_modules() -> List[Any]:
    return [module for module in list(sys.modules.values())
            if getattr(module, "__file__", None) and is_back_end_file(module.__file__)]


def _handle_types():
    from gridfs import GridFS
    from pymongo.collection import Collection
    from pymongo.database import Database

    return Database, Collection, GridFS


def _the_database_of(handle) -> Any:
    Database, Collection, GridFS = _handle_types()
    if isinstance(handle, Database):
        return handle
    if isinstance(handle, Collection):
        return handle.database
    if isinstance(handle, GridFS):
        return handle._collection.database
    return None


def bound_value(value, db, get_database) -> Tuple[bool, Any]:
    Database, Collection, GridFS = _handle_types()
    if isinstance(value, Database):
        return True, db
    if isinstance(value, Collection):
        return True, db[value.name]
    if isinstance(value, GridFS):
        return True, GridFS(db, collection=value._collection.name)
    if get_database is not None and value is get_database:
        return True, lambda *_args, **_kwargs: db
    return False, None


def _is_a_tests_stand_in(value) -> bool:
    if isinstance(value, type):
        return False
    module = sys.modules.get(type(value).__module__)
    path = getattr(module, "__file__", None) or ""
    return os.path.abspath(path).startswith(TESTS_DIR + os.sep)


def stray_handles(db, modules=None) -> List[str]:
    modules = back_end_modules() if modules is None else modules
    stray = []
    for module in modules:
        for attribute, value in list(vars(module).items()):
            database = _the_database_of(value)
            if database is not None:
                if database.client is not db.client or database.name != db.name:
                    stray.append(f"{module.__name__}.{attribute}")
            elif _is_a_tests_stand_in(value):
                stray.append(f"{module.__name__}.{attribute} (a test's stand-in)")
    return sorted(stray)


def bind_handles(db, monkeypatch, stand_ins: Optional[Dict[Tuple[str, str], Any]] = None,
                 modules=None) -> None:
    for (module_name, attribute), original in (stand_ins or {}).items():
        monkeypatch.setattr(sys.modules[module_name], attribute, original)
    modules = back_end_modules() if modules is None else modules
    get_database = db_config.get_database
    for module in modules:
        for attribute, value in list(vars(module).items()):
            is_handle, replacement = bound_value(value, db, get_database)
            if is_handle:
                monkeypatch.setattr(module, attribute, replacement)
    stray = stray_handles(db, modules)
    if stray:
        raise AssertionError(f"Left unbound to {db.name}: {', '.join(stray)}")


BOOT_INDEX_BUILDS: Tuple[Tuple[str, str], ...] = (
    ("api.applications", "ensure_application_indexes"),
    ("api.applicant_auth", "ensure_applicant_login_indexes"),
    ("api.users", "ensure_user_indexes"),
    ("organizer_sessions", "ensure_organizer_session_indexes"),
    ("connected_apps.client_documents", "ensure_client_document_indexes"),
    ("connected_apps.consent", "ensure_connected_app_request_indexes"),
    ("connected_apps.store", "ensure_connected_app_store_indexes"),
    ("api.attendance", "ensure_attendance_indexes"),
    ("payments", "ensure_payment_indexes"),
    ("invitations", "ensure_invitation_indexes"),
    ("approval_links", "ensure_approval_link_indexes"),
    ("lookup_indexes", "ensure_lookup_indexes"),
)

_BUILT_ONCE_FLAGS = (("api.applications", "_indexes_ready"), ("api.applicant_auth", "_indexes_ready"))


def build_boot_indexes(monkeypatch) -> None:
    for module_name, flag in _BUILT_ONCE_FLAGS:
        monkeypatch.setattr(importlib.import_module(module_name), flag, False)
    for module_name, function in BOOT_INDEX_BUILDS:
        getattr(importlib.import_module(module_name), function)()


def _resolve(target: str) -> Tuple[Any, str]:
    parts = target.split(".")
    for split in range(len(parts) - 1, 0, -1):
        try:
            owner = importlib.import_module(".".join(parts[:split]))
        except ImportError:
            continue
        for name in parts[split:-1]:
            owner = getattr(owner, name)
        if not hasattr(owner, parts[-1]):
            raise AttributeError(f"{target}: {owner!r} has no {parts[-1]!r}")
        return owner, parts[-1]
    raise ImportError(f"{target}: no module in it imports")


def interleave(monkeypatch, target: str, then: Callable[[], Any]) -> None:
    owner, attribute = _resolve(target)
    original = getattr(owner, attribute)
    ran = []

    def wrapper(*args, **kwargs):
        result = original(*args, **kwargs)
        if not ran:
            ran.append(True)
            then()
        return result

    monkeypatch.setattr(owner, attribute, wrapper)


RACE_TIMEOUT_SECONDS = 60


def race(n: int, fn: Callable[[int], Any]) -> List[Any]:
    barrier = threading.Barrier(n, timeout=RACE_TIMEOUT_SECONDS)
    results: List[Any] = [None] * n

    def run(i):
        try:
            barrier.wait()
            results[i] = fn(i)
        except BaseException as error:  # noqa: B902 - the race hands every outcome back
            results[i] = error

    threads = [threading.Thread(target=run, args=(i,), daemon=True) for i in range(n)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(RACE_TIMEOUT_SECONDS)
    alive = [i for i, thread in enumerate(threads) if thread.is_alive()]
    if alive:
        raise AssertionError(f"race: threads {alive} still running after {RACE_TIMEOUT_SECONDS}s")
    return results


def warm(collection, n: int) -> None:
    for result in race(n, lambda _i: collection.find_one({})):
        if isinstance(result, BaseException):
            raise result
