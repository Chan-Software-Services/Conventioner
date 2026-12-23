import json
import shutil
import subprocess
import tomllib
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
CONFIG = "comment-check.toml"
BASELINE = "comment-check-baseline.json"
CHECKED_EXTENSIONS = (
    "py",
    "pyi",
    "ts",
    "mts",
    "cts",
    "tsx",
    "js",
    "mjs",
    "cjs",
    "jsx",
    "css",
    "vue",
    "rs",
)
MISSING = (
    "comment-check is not on PATH: install the version .github/workflows/test.yml pins, which "
    "CI's 'Install comment-check' step downloads (on a team machine team-doctor names the "
    "install of agent-team's bin/lib/tools.lock pin, which may be newer)"
)
GIT_IDENTITY = ("-c", "user.name=Test", "-c", "user.email=test@example.com")

ALLOWLISTED = {
    "back-end/allowed.py": (
        "#!/usr/bin/env python3\n"
        "# -*- coding: utf-8 -*-\n"
        "# noqa: E501\n"
        "value = 1  # type: ignore[attr-defined]\n"
        "if value:  # pragma: no cover\n"
        "    pass\n"
    ),
    "front-end/allowed.ts": (
        "// eslint-disable-next-line no-console\n"
        "console.log(1)\n"
        "// @ts-expect-error\n"
        'const a: number = "x"\n'
        "const b = import(/* @vite-ignore */ a)\n"
    ),
    "front-end/allowed.js": ("// @vitest-environment happy-dom\nexport const a = 1\n"),
    "front-end/Allowed.vue": (
        "<template>\n  <!-- prettier-ignore -->\n  <div />\n</template>\n"
        '<script setup lang="ts">\n'
        "// eslint-disable-next-line no-console\n"
        "console.log(1)\n"
        "</script>\n"
    ),
    "front-end/allowed.css": "/* stylelint-disable-next-line */\na {\n  color: red;\n}\n",
}

NEW_FILES_WITH_A_COMMENT = {
    "a Python comment": ("back-end/new.py", "value = 1  # why\n"),
    "a Python module docstring": ("back-end/new.py", '"""What it is."""\nvalue = 1\n'),
    "a TypeScript comment": ("front-end/new.ts", "// why\nexport const a = 1\n"),
    "a JavaScript block comment": ("front-end/new.js", "/* why */\nexport const a = 1\n"),
    "a CSS comment": ("front-end/new.css", "/* why */\na {\n  color: red;\n}\n"),
    "a Vue template comment": (
        "front-end/New.vue",
        "<template>\n  <!-- why -->\n  <div />\n</template>\n",
    ),
}

VUE_COMMENTS = {
    "template": (
        "<template>\n  <!-- why -->\n  <div />\n</template>\n"
        '<script setup lang="ts">\nconst a = 1\n</script>\n'
    ),
    "script": (
        "<template>\n  <div />\n</template>\n"
        '<script setup lang="ts">\n// why\nconst a = 1\n</script>\n'
    ),
}


def comment_check():
    found = shutil.which("comment-check")
    if found is None:
        pytest.fail(MISSING, pytrace=False)
    return found


def git(root, *args):
    return subprocess.run(
        ["git", *GIT_IDENTITY, *args],
        cwd=root,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


def tracked(root):
    return git(root, "ls-files").splitlines()


def under(path, entries):
    return any(path.startswith(entry) for entry in entries)


def uncovered(root):
    config = tomllib.loads((root / CONFIG).read_text())
    include = config["include"]
    exclude = config.get("exclude", [])
    return [
        path
        for path in tracked(root)
        if path.rsplit(".", 1)[-1] in CHECKED_EXTENSIONS
        and (not under(path, include) or under(path, exclude))
    ]


def run_check(root, *args):
    result = subprocess.run(
        [comment_check(), *args],
        cwd=root,
        capture_output=True,
        text=True,
    )
    return result.returncode, result.stdout + result.stderr


def write(root, path, text):
    target = root / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text)


def commit(root, message):
    git(root, "add", "-A")
    git(root, "commit", "-q", "--no-verify", "-m", message)
    return git(root, "rev-parse", "HEAD")


@pytest.fixture
def repo(tmp_path):
    comment_check()
    root = tmp_path / "repo"
    (root / "docs" / "adr").mkdir(parents=True)
    (root / "docs" / "adr" / ".gitkeep").write_text("")
    shutil.copy(REPO / CONFIG, root / CONFIG)
    write(root, "back-end/app.py", "value = 1\n# why\n")
    write(root, "front-end/src/b.ts", "export const b = 1\n")
    write(root, "front-end/src/A.vue", '<template>\n  <div />\n</template>\n<script setup lang="ts">\nconst a = 1\n</script>\n')
    git(root, "init", "-q", "-b", "dev")
    git(root, "add", "-A")
    code, output = run_check(root, "baseline", "--init")
    assert code == 0, output
    commit(root, "chore: start")
    return root


@pytest.fixture
def base(repo):
    return git(repo, "rev-parse", "HEAD")


def test_every_checked_tracked_file_is_under_an_include_entry():
    assert uncovered(REPO) == []


def test_a_tracked_file_outside_every_include_entry_fails_naming_it(tmp_path):
    root = tmp_path / "copy"
    root.mkdir()
    shutil.copy(REPO / CONFIG, root / CONFIG)
    write(root, "back-end/app.py", "value = 1\n")
    write(root, "tools/helper.ts", "export const a = 1\n")
    write(root, "notes/readme.md", "# Notes\n")
    git(root, "init", "-q", "-b", "dev")
    git(root, "add", "-A")
    assert uncovered(root) == ["tools/helper.ts"]


def test_a_file_under_an_exclude_entry_is_not_covered(tmp_path):
    root = tmp_path / "copy"
    root.mkdir()
    (root / CONFIG).write_text('include = ["back-end/"]\nexclude = ["back-end/vendor/"]\n')
    write(root, "back-end/vendor/lib.py", "value = 1\n")
    git(root, "init", "-q", "-b", "dev")
    git(root, "add", "-A")
    assert uncovered(root) == ["back-end/vendor/lib.py"]


def test_the_config_holds_the_policys_include_entries():
    config = tomllib.loads((REPO / CONFIG).read_text())
    assert config["include"] == [
        "back-end/",
        "front-end/",
        "scripts/",
        "docs/",
        ".github/",
        ".githooks/",
    ]
    assert config["adr_dir"] == "docs/adr/"
    assert "exclude" not in config


def test_a_missing_comment_check_fails_naming_how_to_install_it(monkeypatch):
    monkeypatch.setenv("PATH", "")
    with pytest.raises(pytest.fail.Exception) as raised:
        comment_check()
    assert "tools.lock" in str(raised.value)
    assert "Install comment-check" in str(raised.value)


def test_the_baseline_just_written_passes(repo):
    code, output = run_check(repo, "check")
    assert (code, output) == (0, "")


def test_a_comment_added_to_a_baselined_file_fails_naming_it(repo):
    write(repo, "back-end/app.py", "value = 1\n# why\n# and why\n")
    code, output = run_check(repo, "check")
    assert code != 0
    assert "back-end/app.py" in output
    assert "above" in output


@pytest.mark.parametrize("where", sorted(VUE_COMMENTS))
def test_a_vue_comment_counts_in_the_template_and_in_the_script(repo, where):
    write(repo, "front-end/src/A.vue", VUE_COMMENTS[where])
    code, output = run_check(repo, "check")
    assert code != 0
    assert "front-end/src/A.vue" in output
    assert "1 comment lines, above the 0" in output


@pytest.mark.parametrize("kind", sorted(NEW_FILES_WITH_A_COMMENT))
def test_a_new_file_with_any_comment_fails_naming_it(repo, kind):
    path, text = NEW_FILES_WITH_A_COMMENT[kind]
    write(repo, path, text)
    git(repo, "add", "-A")
    code, output = run_check(repo, "check")
    assert code != 0
    assert path in output
    assert "above the 0" in output


def test_a_comment_removed_without_lowering_fails_until_it_is_lowered(repo, base):
    write(repo, "back-end/app.py", "value = 1\n")
    code, output = run_check(repo, "check")
    assert code != 0
    assert "back-end/app.py" in output
    assert "lower it" in output
    code, output = run_check(repo, "baseline", "--base", base)
    assert code == 0, output
    assert run_check(repo, "check") == (0, "")
    assert run_check(repo, "check", "--base", base) == (0, "")
    assert json.loads((repo / BASELINE).read_text())["files"] == {}


def test_a_baseline_raised_by_hand_fails_against_the_base(repo, base):
    document = json.loads((repo / BASELINE).read_text())
    document["files"]["back-end/app.py"] = 5
    write(repo, "back-end/app.py", "value = 1\n# why\n# a\n# b\n# c\n# d\n")
    (repo / BASELINE).write_text(json.dumps(document, indent=2) + "\n")
    commit(repo, "chore: raise it")
    assert run_check(repo, "check")[0] == 0
    code, output = run_check(repo, "check", "--base", base)
    assert code != 0
    assert "only goes down" in output
    assert "back-end/app.py" in output


@pytest.mark.parametrize("path", sorted(ALLOWLISTED))
def test_a_new_file_of_allowlisted_forms_passes_with_no_baseline_entry(repo, path):
    write(repo, path, ALLOWLISTED[path])
    git(repo, "add", "-A")
    assert run_check(repo, "check") == (0, "")
    assert path not in json.loads((repo / BASELINE).read_text())["files"]
