"""The connector is built once, on its first request, and importing the app does not build it (T847).

The MCP SDK and its bridge cost about half a second of CPU to import, so ``import app`` must not
import them.
The first request builds the connector under a lock, so two simultaneous first requests build one;
a start that fails answers 503 and leaves the next request to build again.
"""
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

from conftest import skip_without_real_dependencies

skip_without_real_dependencies()

import app as app_module
from connected_apps import connector
from connection_helpers import API_URL, organizer_fixture

BACK_END = Path(__file__).resolve().parent.parent
MCP_URL = "/mcp"


@pytest.fixture(autouse=True)
def no_connector_yet(monkeypatch):
    """Each test starts with no connector built, and leaves none behind."""
    monkeypatch.setattr(connector, "_connector", None)
    organizer_fixture(monkeypatch, {})
    yield
    built = connector._connector
    if built is not None and built.loop is not None:
        built.loop.call_soon_threadsafe(built.loop.stop)


def test_importing_the_app_imports_no_mcp_module():
    probe = (
        f"import sys; sys.path[:0] = [{str(BACK_END)!r}, {str(BACK_END / 'tests')!r}]\n"
        "import conftest, app\n"
        "loaded = sorted(n for n in sys.modules if n == 'mcp' or n.startswith('mcp.') "
        "or n == 'a2wsgi' or n.startswith('a2wsgi.'))\n"
        "print(','.join(loaded))\n"
    )
    done = subprocess.run(
        [sys.executable, "-I", "-c", probe], cwd=BACK_END, capture_output=True, text=True,
        env=dict(os.environ), timeout=120)
    assert done.returncode == 0, done.stderr
    assert done.stdout.strip() == ""


def test_two_simultaneous_first_requests_build_one_connector(monkeypatch):
    builds = []
    release = threading.Event()
    sentinel = connector.Connector(bridge=object(), loop=None)

    def slow_build():
        builds.append(threading.current_thread().name)
        release.wait(timeout=5)
        return sentinel

    monkeypatch.setattr(connector, "_build", slow_build)
    answers = []

    def first_request():
        answers.append(connector.get())

    callers = [threading.Thread(target=first_request) for _ in range(2)]
    for caller in callers:
        caller.start()
    time.sleep(0.2)
    release.set()
    for caller in callers:
        caller.join(timeout=5)

    assert len(builds) == 1
    assert answers == [sentinel, sentinel]
    assert connector.get() is sentinel


def test_a_failed_start_answers_503_and_the_next_request_builds_again(monkeypatch):
    attempts = []
    real_hold_open = connector._hold_open

    async def fails(server, up):
        attempts.append("failed")
        up.set_exception(RuntimeError("the session manager did not come up"))

    monkeypatch.setattr(connector, "_hold_open", fails)
    browser = app_module.app.test_client()
    answer = browser.get(MCP_URL, base_url=API_URL)
    answer.get_data()

    assert answer.status_code == 503
    assert answer.get_json() == {"error": "The connector is starting. Try again."}
    assert connector._connector is None

    monkeypatch.setattr(connector, "_hold_open", real_hold_open)
    again = browser.get(MCP_URL, base_url=API_URL)

    assert attempts == ["failed"]
    assert again.status_code == 401
    again.get_data()
    assert connector._connector is not None
