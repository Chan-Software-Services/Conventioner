import re

import pytest
from stacks import run_seed, slot_path

EXPLICIT = {"COMPOSE_PROJECT_NAME": "nmtest-1", "TH_MONGO_PORT": "49153", "TH_BACKEND_PORT": "49154", "TH_FRONTEND_PORT": "49155"}


def outside_a_slot(tmp_path):
    return tmp_path / "Conventioner"


def resets(calls):
    return [call for call in calls if "reset_database.py" in call]


def test_with_no_stack_given_it_refuses_and_touches_nothing(tmp_path):
    result, calls = run_seed(outside_a_slot(tmp_path), tmp_path)

    assert result.returncode != 0
    assert calls == []
    assert "refusing to guess" in result.stderr
    for remedy in ("COMPOSE_PROJECT_NAME", "th-compose.sh ports", "team-stack seed", "--primary"):
        assert remedy in result.stderr


@pytest.mark.parametrize(
    "variables",
    [
        {"COMPOSE_PROJECT_NAME": "nmtest-1"},
        {"COMPOSE_PROJECT_NAME": "nmtest-1", "TH_BACKEND_PORT": "49154", "TH_FRONTEND_PORT": "49155"},
        {"TH_BACKEND_PORT": "49154"},
    ],
    ids=["project-only", "no-mongo-port", "port-only"],
)
def test_a_stack_named_in_part_is_refused(tmp_path, variables):
    result, calls = run_seed(outside_a_slot(tmp_path), tmp_path, **variables)

    assert result.returncode != 0
    assert calls == []
    assert "names only part of a stack" in result.stderr


@pytest.mark.parametrize(
    "variables",
    [EXPLICIT, {"COMPOSE_PROJECT_NAME": "nmtest-1"}],
    ids=["explicit", "project-only"],
)
def test_primary_with_another_stack_named_is_refused(tmp_path, variables):
    result, calls = run_seed(outside_a_slot(tmp_path), tmp_path, "--primary", **variables)

    assert result.returncode != 0
    assert calls == []
    assert "--primary" in result.stderr


def test_primary_in_a_slot_is_refused(tmp_path):
    result, calls = run_seed(slot_path(tmp_path, 3), tmp_path, "--primary")

    assert result.returncode != 0
    assert calls == []
    assert "treehouse slot" in result.stderr


def test_an_unknown_argument_is_refused(tmp_path):
    result, calls = run_seed(outside_a_slot(tmp_path), tmp_path, "--primry")

    assert result.returncode != 0
    assert calls == []
    assert "--primry" in result.stderr


def test_the_explicit_stack_is_seeded_through_th_compose(tmp_path):
    result, calls = run_seed(outside_a_slot(tmp_path), tmp_path, **EXPLICIT)

    assert "Could not extract user ID" in result.stdout, result.stdout + result.stderr
    assert resets(calls) == ["th-compose.sh exec -T backend python /app/reset_database.py"]
    assert "curl -k -s -o /dev/null -w %{http_code} https://127.0.0.1:49154/" in calls


def test_a_slot_s_stack_is_seeded_through_th_compose(tmp_path):
    result, calls = run_seed(slot_path(tmp_path, 3), tmp_path)

    assert "Could not extract user ID" in result.stdout, result.stdout + result.stderr
    assert resets(calls) == ["th-compose.sh exec -T backend python /app/reset_database.py"]
    assert "curl -k -s -o /dev/null -w %{http_code} https://127.0.0.1:5031/" in calls


def test_primary_seeds_the_default_stack(tmp_path):
    result, calls = run_seed(outside_a_slot(tmp_path), tmp_path, "--primary")

    assert "Could not extract user ID" in result.stdout, result.stdout + result.stderr
    assert resets(calls) == ["docker compose exec -T backend python /app/reset_database.py"]
    assert "curl -k -s -o /dev/null -w %{http_code} https://127.0.0.1:5001/" in calls


def starts(calls):
    verbs = re.compile(r"(^| )(up|start|restart|run|create)( |$)")
    return [call for call in calls if not call.startswith("curl ") and verbs.search(call)]


TOLD = {
    "slot": (lambda tmp_path: slot_path(tmp_path, 3), (), {}),
    "explicit": (outside_a_slot, (), EXPLICIT),
    "primary": (outside_a_slot, ("--primary",), {}),
}


@pytest.mark.parametrize("told", TOLD, ids=list(TOLD))
def test_a_stack_that_is_not_running_is_refused_and_never_started(tmp_path, told):
    checkout, args, variables = TOLD[told]
    result, calls = run_seed(checkout(tmp_path), tmp_path, *args, STACK_STOPPED="1", **variables)

    assert result.returncode != 0
    assert starts(calls) == []
    assert resets(calls) == []
    assert "is not running" in result.stderr
    assert "up -d" in result.stderr


def test_a_back_end_that_never_answers_is_refused_before_the_reset(tmp_path):
    result, calls = run_seed(slot_path(tmp_path, 3), tmp_path, BACKEND_SILENT="1")

    assert result.returncode != 0
    assert resets(calls) == []
    assert "did not answer" in result.stderr
    assert "https://127.0.0.1:5031/" in result.stderr


def test_the_cookie_jar_is_made_under_tmpdir(tmp_path):
    jars = tmp_path / "jars"
    jars.mkdir()
    result, calls = run_seed(outside_a_slot(tmp_path), tmp_path, **EXPLICIT, TMPDIR=str(jars))

    assert "Could not extract user ID" in result.stdout, result.stdout + result.stderr
    named = [call.split()[call.split().index(flag) + 1] for call in calls if call.startswith("curl ") for flag in ("-c", "-b") if flag in call.split()]
    assert named, calls
    assert all(path.startswith(f"{jars}/conventioner_seed.") for path in named), named


@pytest.mark.parametrize("flag", ["--help", "-h"])
def test_help_prints_the_usage_and_touches_no_stack(tmp_path, flag):
    result, calls = run_seed(tmp_path / "Conventioner", tmp_path, flag)

    assert result.returncode == 0, result.stderr
    assert "Usage: scripts/seed_fixture.sh [--primary]" in result.stdout
    assert calls == []
