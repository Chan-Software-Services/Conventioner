"""Two branches that each change every knowledge-graph node the way a task does merge as plain text.

GitHub's merge queue merges files as text and runs no custom merge driver, so a node's front matter is laid out
to merge that way (docs/README.md, "Nodes merge as text").
This merges as the queue does: `git merge-tree --write-tree` in a throwaway repository with no merge config.
The edits keep an unchanged line between branch A's and branch B's in every node but a `verified` line, the one
line both branches set where a node has one, so a conflict comes from the layout of the node or from that line
(the control test below).
"""

import os
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))

import knowledge_graph  # noqa: E402

REPO = SCRIPTS.parent

# Git config of the machine, the user's and the system's, never reaches the throwaway repository.
GIT_ENV = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"}


def git(repo, *args, check=True):
    return subprocess.run(
        ["git", *args], cwd=repo, capture_output=True, text=True, check=check, env=GIT_ENV
    )


def real_nodes(monkeypatch):
    """Every node the checker reads, as `{path: text}`, bytes kept as they are."""
    monkeypatch.chdir(REPO)
    repo = knowledge_graph.Repo()
    return {
        path: Path(repo.root, path).read_bytes().decode("utf-8")
        for path in sorted(repo.nodes)
    }


def front_matter_lines(lines):
    """The index of the closing `---` of a node's front matter, or None when it has none."""
    if not lines or lines[0].rstrip("\r\n") != "---":
        return None
    for i in range(1, len(lines)):
        if lines[i].rstrip("\r\n") == "---":
            return i
    return None


def describes_span(lines, end):
    """The indices of the entries of `describes`, empty when the node has none."""
    for i in range(1, end):
        if lines[i].startswith("describes:"):
            span = []
            for j in range(i + 1, end):
                if not lines[j].startswith("  - "):
                    break
                span.append(j)
            return i, span
    return None, []


def eol_of(lines):
    return "\r\n" if lines and lines[0].endswith("\r\n") else "\n"


def task_a(text, n):
    """One task: a `describes` path inserted after the first entry (before the only one), the title edited.

    Any single-value line a task wrote, a `verified:` day, is set to the task's day.
    """
    lines = text.splitlines(keepends=True)
    eol = eol_of(lines)
    end = front_matter_lines(lines)
    if end is not None:
        _, span = describes_span(lines, end)
        for i in range(1, end):
            if lines[i].startswith("verified:"):
                lines[i] = f"verified: 2026-11-0{n % 9 + 1}{eol}"
        if span:
            at = span[0] + 1 if len(span) > 1 else span[0]
            lines.insert(at, f"  - docs/zz-task-a-{n}.md{eol}")
            end += 1
    for i in range((end or 0) + 1, len(lines)):
        if lines[i].startswith("# "):
            lines[i] = lines[i].rstrip("\r\n") + " (task A)" + eol
            break
    return "".join(lines)


def task_b(text, n):
    """Another task: a `describes` path inserted after the last entry, a line appended to the end of the body.

    Any single-value line a task wrote, a `verified:` day, is set to this task's day.
    """
    lines = text.splitlines(keepends=True)
    eol = eol_of(lines)
    end = front_matter_lines(lines)
    if end is not None:
        _, span = describes_span(lines, end)
        for i in range(1, end):
            if lines[i].startswith("verified:"):
                lines[i] = f"verified: 2026-11-2{n % 9}{eol}"
        if span:
            lines.insert(span[-1] + 1, f"  - docs/zz-task-b-{n}.md{eol}")
    if lines and not lines[-1].endswith("\n"):
        lines[-1] += eol
    lines.append(f"A line task B appended.{eol}")
    return "".join(lines)


def merge_conflicts(tmp_path, nodes, gitattributes=None):
    """Merge branch A and branch B of `nodes` as the queue does; the conflicted paths, and git's exit code."""
    repo = tmp_path / "queue"
    repo.mkdir()
    git(repo, "init", "-q", "-b", "dev")
    git(repo, "config", "user.email", "test@example.com")
    git(repo, "config", "user.name", "Test")
    git(repo, "config", "commit.gpgsign", "false")

    def write(files):
        for name, text in files.items():
            path = repo / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(text.encode("utf-8"))

    def commit(message):
        git(repo, "add", "-A")
        git(repo, "commit", "-q", "--allow-empty", "-m", message)

    git(repo, "config", "core.autocrlf", "false")
    if gitattributes is not None:
        (repo / ".gitattributes").write_text(gitattributes, encoding="utf-8")
    write(nodes)
    commit("base")
    trailers = "\n".join(f"Verified: {path}" for path in nodes)
    for branch, task in (("a", task_a), ("b", task_b)):
        git(repo, "switch", "-q", "-c", branch, "dev")
        write({path: task(text, n) for n, (path, text) in enumerate(nodes.items())})
        commit(f"docs: task {branch.upper()} changes every node\n\n{trailers}\n")
    merged = git(repo, "merge-tree", "--write-tree", "--name-only", "a", "b", check=False)
    # The tree's id, then the conflicted paths, then a blank line and git's messages.
    listed = merged.stdout.split("\n\n")[0].splitlines()[1:]
    return repo, merged.returncode, listed


def test_two_tasks_that_each_change_every_node_merge_as_text(tmp_path, monkeypatch):
    nodes = real_nodes(monkeypatch)
    attributes = REPO / ".gitattributes"
    repo, code, conflicted = merge_conflicts(
        tmp_path, nodes, attributes.read_text(encoding="utf-8") if attributes.exists() else None
    )

    assert len(nodes) > 100
    assert conflicted == []
    assert code == 0


def test_no_merge_driver_applies_to_a_node(tmp_path, monkeypatch):
    nodes = real_nodes(monkeypatch)
    attributes = REPO / ".gitattributes"
    repo, _, _ = merge_conflicts(
        tmp_path, nodes, attributes.read_text(encoding="utf-8") if attributes.exists() else None
    )

    listed = git(repo, "check-attr", "merge", "--", *nodes).stdout.splitlines()

    assert len(listed) == len(nodes)
    assert [line for line in listed if not line.endswith(": merge: unspecified")] == []


CONTROL = """\
---
layer: implementation
kind: module
describes:
  - back-end/a.py
verified: 2026-10-01
---

# A module

Its body.
"""


def test_a_node_in_the_layout_with_a_verified_line_conflicts(tmp_path):
    """The control: the harness reports a conflict when two tasks write one line, so a pass above means something."""
    path = "docs/implementation/modules/a-module.md"
    _, code, conflicted = merge_conflicts(tmp_path, {path: CONTROL})

    assert code == 1
    assert conflicted == [path]


def test_a_node_in_the_layout_before_the_change_conflicts(tmp_path):
    """Today's layout, as `origin/dev` had it: a task id at the end of `sources`, and a day to bump."""
    path = "docs/implementation/modules/a-module.md"
    text = CONTROL.replace("verified: 2026-10-01", "sources:\n  - T1\nverified: 2026-10-01")
    _, code, conflicted = merge_conflicts(tmp_path, {path: text})

    assert code == 1
    assert conflicted == [path]


@pytest.mark.parametrize("layout", ["describes sorted", "describes one entry"])
def test_two_tasks_inserting_at_their_own_places_in_a_node_merge(tmp_path, layout):
    path = "docs/implementation/modules/a-module.md"
    entries = {"describes sorted": "  - back-end/a.py\n  - back-end/b.py\n", "describes one entry": "  - back-end/a.py\n"}
    text = (
        "---\nlayer: implementation\nkind: module\ndescribes:\n" + entries[layout] + "sources:\n  - E07\n---\n\n"
        "# A module\n\nIts body.\n"
    )
    _, code, conflicted = merge_conflicts(tmp_path, {path: text})

    assert conflicted == []
    assert code == 0
