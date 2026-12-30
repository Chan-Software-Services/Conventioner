import importlib.util

import pytest
from stacks import REPO, run_seed, slot_path

WALK = REPO / "scripts" / "seed_walk_market.sh"
EXPLICIT = {"COMPOSE_PROJECT_NAME": "nmtest-1", "TH_MONGO_PORT": "49153", "TH_BACKEND_PORT": "49154", "TH_FRONTEND_PORT": "49155"}


def walk(checkout, tmp_path, *args, **env):
    return run_seed(checkout, tmp_path, *args, script=WALK, **env)


def test_with_no_stack_given_it_refuses_and_touches_nothing(tmp_path):
    result, calls = walk(tmp_path / "Conventioner", tmp_path)

    assert result.returncode == 2
    assert calls == []
    assert "refusing to guess" in result.stderr
    for remedy in ("th-compose.sh ports", "team-stack env", "--primary"):
        assert remedy in result.stderr


def test_a_stack_named_in_part_is_refused(tmp_path):
    result, calls = walk(tmp_path / "Conventioner", tmp_path, COMPOSE_PROJECT_NAME="nmtest-1")

    assert result.returncode == 2
    assert calls == []
    assert "names only part of a stack" in result.stderr


@pytest.mark.parametrize("where", ["slot", "exported"])
def test_primary_beside_another_stack_is_refused(tmp_path, where):
    if where == "slot":
        result, calls = walk(slot_path(tmp_path, 3), tmp_path, "--primary")
    else:
        result, calls = walk(tmp_path / "Conventioner", tmp_path, "--primary", **EXPLICIT)

    assert result.returncode == 2
    assert calls == []
    assert "--primary" in result.stderr


def test_an_unknown_argument_is_refused(tmp_path):
    result, calls = walk(slot_path(tmp_path, 3), tmp_path, "--yes")

    assert result.returncode == 2
    assert calls == []
    assert "unknown argument" in result.stderr


@pytest.mark.parametrize(
    "where, env, ports",
    [
        ("slot", {}, "backend=5031, frontend=5203"),
        ("exported", EXPLICIT, "backend=49154, frontend=49155"),
    ],
)
def test_it_reads_the_stack_it_was_told_and_never_starts_one(tmp_path, where, env, ports):
    checkout = slot_path(tmp_path, 3) if where == "slot" else tmp_path / "Conventioner"
    result, calls = walk(checkout, tmp_path, STACK_STOPPED="1", **env)

    assert f"(ports: {ports})" in result.stdout
    assert result.returncode == 3
    assert "never starts one" in result.stderr
    assert calls == ["th-compose.sh ps --format {{.Service}}"]


def test_both_seeds_take_the_stack_by_the_one_rule():
    rule = (REPO / "scripts" / "lib" / "stack-identity.sh").read_text()
    assert "stack_identity()" in rule
    for seed in ("seed_fixture.sh", "seed_walk_market.sh"):
        text = (REPO / "scripts" / seed).read_text()
        assert 'source "$SCRIPT_DIR/lib/stack-identity.sh"' in text, seed
        assert 'stack_identity "$PROJECT_DIR" "$PRIMARY"' in text, seed
        assert "STACK_VARS" not in text and r"\.treehouse/" not in text, seed


def the_seeds_python(monkeypatch):
    text = WALK.read_text()
    source = text.split("exec python3 -I - <<'PY'\n", 1)[1].split("\nPY\n", 1)[0]
    for name, value in {"SEED_PROJECT_DIR": str(REPO), "SEED_BACKEND_URL": "https://127.0.0.1:1",
                        "SEED_FRONTEND_URL": "http://127.0.0.1:1", "SEED_EMAIL": "e2e@example.com",
                        "SEED_PASSWORD": "unused", "SEED_TODAY": "2026-12-05"}.items():
        monkeypatch.setenv(name, value)
    namespace = {"__name__": "seed_walk_market"}
    exec(compile(source, str(WALK), "exec"), namespace)
    return namespace


def the_common_name_pools():
    path = REPO / "back-end" / "tests" / "fixtures" / "synthetic_form_exports.py"
    spec = importlib.util.spec_from_file_location("synthetic_form_exports", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.GIVEN_NAMES, module.FAMILY_NAMES


def test_every_vendor_it_makes_is_named_from_the_common_name_pools(monkeypatch):
    given, family = the_common_name_pools()
    vendors = the_seeds_python(monkeypatch)["make_vendors"]()

    assert len(vendors) == 184
    for vendor in vendors:
        first, last = vendor["full_name"].split(" ")
        assert first in given, vendor["full_name"]
        assert last in family, vendor["full_name"]
        assert vendor["preferred"] in ("", first)
        assert vendor["email"].startswith(f"{first.lower()}.{last.lower()}{vendor['n']}@")


def test_every_run_makes_the_same_vendors(monkeypatch):
    assert the_seeds_python(monkeypatch)["make_vendors"]() == the_seeds_python(monkeypatch)["make_vendors"]()


@pytest.mark.parametrize("flag", ["--help", "-h"])
def test_help_prints_the_usage_and_touches_no_stack(tmp_path, flag):
    result, calls = walk(tmp_path / "Conventioner", tmp_path, flag)

    assert result.returncode == 0, result.stderr
    assert "Usage: [SEED_TODAY=YYYY-MM-DD] scripts/seed_walk_market.sh [--primary]" in result.stdout
    assert calls == []
