import json
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "import_gate.py"
LIST = "back-end/import-gate-baseline.json"
PASSES = "import_gate: OK (15 modules; on the list: 1 imports into route modules, 5 modules in circles)\n"
NO_ROUTE_MODULE = "import_gate: a shared module may not import a route module, inside a function either: take"
NO_CIRCLE = "import_gate: no module may join a circle of imports: undo one import of each circle above"
OUT_OF_DATE = (
    f"import_gate: {LIST} is not what the modules hold: run `python3 scripts/import_gate.py --update` and commit it\n"
)
BACK_END = {
    "app.py": "import api.markets\nimport connected_apps.routes\nimport old\nimport store\n",
    "api/markets.py": "import api.permissions\nimport left\nimport right\nimport store\n",
    "api/permissions.py": "ROLES = ()\n",
    "api/users.py": "USERS = ()\n",
    "connected_apps/routes.py": "ROUTES = ()\n",
    "far.py": "FAR = 1\n",
    "left.py": "import left_two\n",
    "left_two.py": "import left\nimport near\nimport shapes\n",
    "near.py": "import far\n",
    "old.py": "import api.users\n",
    "right.py": "import right_two\n",
    "right_three.py": "import right\n",
    "right_two.py": "import right_three\n",
    "shapes.py": "def read():\n    import left\n",
    "store.py": "LIMIT = 3\n",
    "tests/test_store.py": "import api.users\nimport store\n",
}
LISTED = {
    "into_routes": [["old", "api.users"]],
    "circles": [["left", "left_two"], ["right", "right_three", "right_two"]],
    "set_aside": [["old", "api.users"], ["shapes", "left"]],
}


def git(root, *args):
    subprocess.run(["git", "-C", str(root), *args], check=True, capture_output=True)


def write(root, files):
    for name, text in files.items():
        file = root / "back-end" / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)


def write_list(root, entries):
    (root / LIST).write_text(json.dumps(entries, indent=2) + "\n")


def commit_to_dev(root):
    git(root, "add", "-A")
    git(root, "commit", "-qm", "dev")
    git(root, "update-ref", "refs/remotes/origin/dev", "HEAD")


@pytest.fixture
def repo(tmp_path):
    git(tmp_path, "init", "-q", "-b", "dev")
    git(tmp_path, "config", "user.email", "fixture@example.com")
    git(tmp_path, "config", "user.name", "Fixture")
    write(tmp_path, BACK_END)
    write_list(tmp_path, LISTED)
    commit_to_dev(tmp_path)
    return tmp_path


def run(*args):
    result = subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True, check=False)
    return result.returncode, result.stdout + result.stderr


def gate(root, *args):
    return run("--root", str(root), *args)


def test_an_unchanged_back_end_passes(repo):
    assert gate(repo) == (0, PASSES)


@pytest.mark.parametrize(
    ("source", "line"),
    [("LIMIT = 3\nimport api.users\n", 2), ("LIMIT = 3\n\n\ndef read():\n    from api import users\n", 5)],
    ids=["at the top of the file", "inside a function"],
)
def test_a_new_import_from_a_shared_module_into_a_route_module_is_refused(repo, source, line):
    write(repo, {"store.py": source})
    code, out = gate(repo)
    assert code == 1, out
    assert out.startswith(f"back-end/store.py:{line} imports api.users\n{NO_ROUTE_MODULE}")


@pytest.mark.parametrize(
    ("file", "source"),
    [
        ("store.py", "class Store:\n    import api.users\n"),
        ("store.py", "try:\n    LIMIT = 3\nexcept ValueError:\n    import api.users\n"),
        ("store.py", "if len('a'):\n    LIMIT = 3\nelse:\n    import api.users\n"),
        ("store.py", "match 3:\n    case 3:\n        import api.users\n"),
        ("store.py", "from api.users import USERS\n"),
        ("api/permissions.py", "from . import users\n"),
        ("api/permissions.py", "from .users import USERS\n"),
    ],
    ids=["class", "except", "else", "case", "a name of it", "relative", "a name of a relative one"],
)
def test_an_import_is_counted_wherever_it_stands_and_however_it_is_written(repo, file, source):
    write(repo, {file: source})
    code, out = gate(repo)
    assert code == 1, out
    assert f"back-end/{file}:{len(source.splitlines())} imports api.users\n" in out


@pytest.mark.parametrize("guard", ["TYPE_CHECKING", "typing.TYPE_CHECKING"])
def test_a_type_only_import_is_not_counted(repo, guard):
    write(repo, {"store.py": f"if {guard}:\n    import api.users\n"})
    assert gate(repo) == (0, PASSES)

    write(repo, {"store.py": f"if {guard}:\n    LIMIT = 3\nelse:\n    import api.users\n"})
    code, out = gate(repo)
    assert code == 1, out
    assert "back-end/store.py:4 imports api.users\n" in out


def test_a_shared_module_that_lives_in_api_may_be_imported(repo):
    write(repo, {"store.py": "import api.permissions\n"})
    assert gate(repo) == (0, PASSES)


def test_a_module_nothing_imports_may_import_a_route_module(repo):
    write(repo, {"app.py": BACK_END["app.py"] + "import api.users\n"})
    assert gate(repo) == (0, PASSES)


def test_a_module_that_joins_a_circle_is_refused(repo):
    write(repo, {
        "store.py": "LIMIT = 3\n\n\ndef read():\n    import left\n",
        "left_two.py": "import left\nimport shapes\nimport store\n",
    })
    code, out = gate(repo)
    assert code == 1, out
    assert out.startswith(
        "store joins a circle, now of 3 modules:\n"
        "    back-end/store.py:5 imports left\n"
        "    back-end/left.py:1 imports left_two\n"
        "    back-end/left_two.py:3 imports store\n"
        f"{NO_CIRCLE}"
    )


def test_modules_drawn_in_by_one_import_are_named_together_with_one_way_round(repo):
    write(repo, {"far.py": "import left\n"})
    code, out = gate(repo)
    assert code == 1, out
    assert out.startswith(
        "far, near join a circle, now of 4 modules:\n"
        "    back-end/far.py:1 imports left\n"
        "    back-end/left.py:1 imports left_two\n"
        "    back-end/left_two.py:2 imports near\n"
        "    back-end/near.py:1 imports far\n"
        f"{NO_CIRCLE}"
    )


def test_the_way_round_goes_through_the_circle_when_the_joining_modules_import_each_other(repo):
    write(repo, {
        "left.py": "import left_two\nimport store\n",
        "store.py": "import fresh\n",
        "fresh.py": "import store\nimport left\n",
    })
    code, out = gate(repo)
    assert code == 1, out
    assert out.startswith(
        "fresh, store join a circle, now of 4 modules:\n"
        "    back-end/fresh.py:2 imports left\n"
        "    back-end/left.py:2 imports store\n"
        "    back-end/store.py:1 imports fresh\n"
        f"{NO_CIRCLE}"
    )


@pytest.mark.parametrize(
    ("files", "said"),
    [
        (
            {"store.py": "import right\nimport right_two\n", "right_three.py": "import right\nimport store\n"},
            "store joins a circle, now of 4 modules:\n"
            "    back-end/store.py:2 imports right_two\n"
            "    back-end/right_two.py:1 imports right_three\n"
            "    back-end/right_three.py:2 imports store\n",
        ),
        (
            {
                "right.py": "import right_two\nimport right_three\n",
                "right_three.py": "import right\nimport store\n",
                "right_two.py": "import right_three\nimport wider\n",
                "store.py": "import right\nimport wide\n",
                "wide.py": "import right_two\n",
                "wider.py": "import store\n",
            },
            "store, wide, wider join a circle, now of 6 modules:\n"
            "    back-end/store.py:1 imports right\n"
            "    back-end/right.py:2 imports right_three\n"
            "    back-end/right_three.py:2 imports store\n",
        ),
    ],
    ids=["past the first module of the circle", "past longer ways out and back"],
)
def test_the_way_round_is_the_shortest(repo, files, said):
    write(repo, files)
    code, out = gate(repo)
    assert code == 1, out
    assert out.startswith(said + NO_CIRCLE)


def test_two_circles_that_become_one_are_refused(repo):
    write(repo, {
        "left_two.py": "import left\nimport right\n",
        "right_two.py": "import right_three\nimport left\n",
    })
    code, out = gate(repo)
    assert code == 1, out
    assert out.startswith(
        "left, left_two join a circle, now of 5 modules:\n"
        "    back-end/left_two.py:2 imports right\n"
        "    back-end/right.py:1 imports right_two\n"
        "    back-end/right_two.py:2 imports left\n"
        f"{NO_CIRCLE}"
    )


def test_a_new_circle_is_refused(repo):
    write(repo, {"store.py": "import fresh\n", "fresh.py": "def read():\n    import store\n"})
    code, out = gate(repo)
    assert code == 1, out
    assert out.startswith(
        "fresh, store join a circle, now of 2 modules:\n"
        "    back-end/fresh.py:2 imports store\n"
        "    back-end/store.py:1 imports fresh\n"
        f"{NO_CIRCLE}"
    )


def test_a_new_import_inside_a_listed_circle_passes(repo):
    write(repo, {"right_three.py": "import right\nimport right_two\n"})
    assert gate(repo) == (0, PASSES)


def test_a_module_that_uses_one_whose_import_back_is_set_aside_passes(repo):
    write(repo, {"left.py": "import left_two\nimport helper\n", "helper.py": "import shapes\n"})
    code, out = gate(repo)
    assert code == 0, out
    assert "OK (16 modules" in out


def test_a_route_module_outside_api_may_import_a_route_module(repo):
    write(repo, {
        "connected_apps/routes.py": "import api.users\n",
        "api/markets.py": BACK_END["api/markets.py"] + "import connected_apps.routes\n",
    })
    assert gate(repo) == (0, PASSES)

    write(repo, {"store.py": "from connected_apps import routes\n"})
    code, out = gate(repo)
    assert code == 1, out
    assert out.startswith(f"back-end/store.py:1 imports connected_apps.routes\n{NO_ROUTE_MODULE}")


INTO_A_ROUTE_MODULE = {"store.py": "import api.users\n"}
INTO_A_CIRCLE = {"store.py": "import left\n", "left_two.py": "import left\nimport shapes\nimport store\n"}


@pytest.mark.parametrize(
    ("files", "added", "refused"),
    [
        (INTO_A_ROUTE_MODULE, {"into_routes": [["old", "api.users"], ["store", "api.users"]]}, NO_ROUTE_MODULE),
        (INTO_A_CIRCLE, {"circles": [["left", "left_two", "store"], LISTED["circles"][1]]}, NO_CIRCLE),
        (INTO_A_CIRCLE, {"set_aside": [*LISTED["set_aside"], ["store", "left"]]}, NO_CIRCLE),
    ],
    ids=["an import into a route module", "a module in a circle", "an import set aside"],
)
def test_a_line_added_to_the_list_by_hand_allows_nothing(repo, files, added, refused):
    write(repo, files)
    write_list(repo, LISTED | added)
    code, out = gate(repo)
    assert code == 1, out
    assert refused in out


def test_the_list_is_read_where_the_branch_left_dev_and_not_at_devs_tip(repo):
    write(repo, INTO_A_ROUTE_MODULE)
    write_list(repo, LISTED | {"into_routes": [["old", "api.users"], ["store", "api.users"]]})
    commit_to_dev(repo)
    git(repo, "checkout", "-q", "-b", "feature", "HEAD~1")
    write(repo, INTO_A_ROUTE_MODULE)
    code, out = gate(repo)
    assert code == 1, out
    assert out.startswith(f"back-end/store.py:1 imports api.users\n{NO_ROUTE_MODULE}")


def test_a_base_with_no_list_allows_what_the_modules_hold(repo):
    (repo / LIST).unlink()
    commit_to_dev(repo)
    write_list(repo, {"set_aside": LISTED["set_aside"]})
    assert gate(repo, "--update") == (0, PASSES)
    assert json.loads((repo / LIST).read_text()) == LISTED


def test_a_deleted_list_fails_as_out_of_date(repo):
    (repo / LIST).unlink()
    code, out = gate(repo)
    assert code == 1, out
    assert out.endswith(OUT_OF_DATE)


def test_update_writes_nothing_while_an_import_is_refused(repo):
    write(repo, {"old.py": "", "store.py": "import api.users\n"})
    before = (repo / LIST).read_bytes()
    code, out = gate(repo, "--update")
    assert code == 1, out
    assert out.startswith(f"back-end/store.py:1 imports api.users\n{NO_ROUTE_MODULE}")
    assert (repo / LIST).read_bytes() == before


@pytest.mark.parametrize(
    ("untied", "gone"),
    [("old.py", '-      "old",\n'), ("right_two.py", '-      "right_two"\n'), ("shapes.py", '-      "shapes",\n')],
    ids=["an import into a route module", "a circle", "an import set aside"],
)
def test_an_exception_no_longer_needed_fails_until_update_drops_it(repo, untied, gone):
    write(repo, {untied: "LIMIT = 3\n"})
    code, out = gate(repo)
    assert code == 1, out
    assert gone in out
    assert out.endswith(OUT_OF_DATE)

    code, out = gate(repo, "--update")
    assert code == 0, out
    code, out = gate(repo)
    assert code == 0, out


def test_a_renamed_module_keeps_its_place_on_the_list(repo):
    git(repo, "mv", "back-end/old.py", "back-end/new.py")
    git(repo, "mv", "back-end/left.py", "back-end/west.py")
    write(repo, {
        "app.py": BACK_END["app.py"].replace("old", "new"),
        "api/markets.py": BACK_END["api/markets.py"].replace("left", "west"),
        "left_two.py": "import west\nimport near\nimport shapes\n",
        "shapes.py": "def read():\n    import west\n",
    })
    code, out = gate(repo)
    assert code == 1, out
    assert '+      "new",\n' in out
    assert out.endswith(OUT_OF_DATE)

    assert gate(repo, "--update") == (0, PASSES)
    assert json.loads((repo / LIST).read_text()) == {
        "into_routes": [["new", "api.users"]],
        "circles": [["left_two", "west"], ["right", "right_three", "right_two"]],
        "set_aside": [["new", "api.users"], ["shapes", "west"]],
    }


def test_a_new_file_is_read_before_it_is_added_and_an_ignored_one_never(repo):
    write(repo, {"fresh.py": "import api.users\n", "store.py": "import fresh\n"})
    code, out = gate(repo)
    assert code == 1, out
    assert out.startswith(f"back-end/fresh.py:1 imports api.users\n{NO_ROUTE_MODULE}")

    (repo / ".gitignore").write_text("back-end/fresh.py\n")
    assert gate(repo) == (0, PASSES)


def test_a_clone_without_origin_dev_is_told_to_fetch_it(repo):
    git(repo, "update-ref", "-d", "refs/remotes/origin/dev")
    code, out = gate(repo)
    assert code == 2, out
    assert out.startswith(
        "import_gate: git cannot say where this branch left origin/dev: run `git fetch origin dev`\n")


def test_the_back_end_tangles_no_further():
    code, out = run()
    assert code == 0, out
