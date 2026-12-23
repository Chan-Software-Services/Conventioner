import json
import os
import subprocess
import sys

from utils.deployment import INSECURE_LOCAL_DEV_VAR, LOCAL_SWITCHES

TESTS_DIR = os.path.dirname(os.path.abspath(__file__))

TEST_SWITCHES = tuple(name for name in LOCAL_SWITCHES if name != INSECURE_LOCAL_DEV_VAR)

_PROBE = f"""
import json, os, sys
sys.path.insert(0, {TESTS_DIR!r})
import conftest
from utils.deployment import switch_on
print(json.dumps({{name: switch_on(name) for name in {list(LOCAL_SWITCHES)!r}}}))
"""


def _switches_a_test_sees(environment):
    done = subprocess.run(
        [sys.executable, "-c", _PROBE],
        env=environment,
        capture_output=True,
        text=True,
        timeout=60,
        check=True,
    )
    return json.loads(done.stdout.strip().splitlines()[-1])


def _shell(**exported):
    environment = {key: value for key, value in os.environ.items() if key not in LOCAL_SWITCHES}
    environment.update(exported)
    return environment


def test_a_switch_the_shell_exported_is_off_in_every_test():
    seen = _switches_a_test_sees(_shell(**{name: "true" for name in TEST_SWITCHES}))

    assert {name: seen[name] for name in TEST_SWITCHES} == {name: False for name in TEST_SWITCHES}


def test_a_shell_that_exported_none_sees_none():
    seen = _switches_a_test_sees(_shell())

    assert {name: seen[name] for name in TEST_SWITCHES} == {name: False for name in TEST_SWITCHES}


def test_the_hatch_stays_on_for_the_tests_that_set_a_switch():
    assert _switches_a_test_sees(_shell(**{name: "true" for name in TEST_SWITCHES}))[INSECURE_LOCAL_DEV_VAR]
