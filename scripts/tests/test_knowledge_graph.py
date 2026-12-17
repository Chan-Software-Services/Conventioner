"""The knowledge-graph checker, driven the way CI drives it: a small git repository, the CLI, its output."""

import os
import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import knowledge_graph  # noqa: E402


def git(repo, *args, date=None):
    env = {**os.environ, "GIT_COMMITTER_DATE": date} if date else None
    return subprocess.run(
        ["git", *args], cwd=repo, capture_output=True, text=True, check=True, env=env
    ).stdout.strip()


@pytest.fixture
def repo(tmp_path, monkeypatch):
    git(tmp_path, "init", "-q", "-b", "dev")
    git(tmp_path, "config", "user.email", "test@example.com")
    git(tmp_path, "config", "user.name", "Test")
    git(tmp_path, "config", "commit.gpgsign", "false")
    monkeypatch.chdir(tmp_path)
    return tmp_path


def write(repo, files):
    for name, text in files.items():
        path = repo / name
        if text is None:
            path.unlink()
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")


def commit(repo, files, message="change", date="2026-10-10T12:00:00+08:00"):
    write(repo, files)
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "--allow-empty", "-m", message, f"--date={date}", date=date)
    return git(repo, "rev-parse", "HEAD")


def run(capsys, *argv):
    code = knowledge_graph.main(list(argv))
    out = capsys.readouterr().out
    return code, out


def errors(capsys, *argv):
    code, out = run(capsys, *argv)
    return code, [line for line in out.splitlines() if ": " in line and line.split(":", 2)[1].isdigit()]


def node(layer, kind, body, describes=None, sources=None, status=None):
    lines = ["---", f"layer: {layer}", f"kind: {kind}"]
    if describes is not None:
        lines.append("describes:")
        lines += [f"  - {d}" for d in describes]
    if sources is not None:
        lines.append("sources:")
        lines += [f"  - {s}" for s in sources]
    if status is not None:
        lines.append(f"status: {status}")
    lines.append("---")
    return "\n".join(lines) + "\n" + body


GUARDS_PY = '''\
import os


LIMIT = 3


def judge(market):
    return market


@decorated
def blocked(market):
    """A refused move."""
    return None


class Guard:
    def evaluate(self, market):
        return True
'''


def graph():
    """A whole, passing graph: two hubs, a business rule and the module that keeps it."""
    return {
        "README.md": "# Project\n\nStart with [the docs](docs/README.md).\n",
        "AGENTS.md": "# Agents\n\nRead [the docs](docs/README.md).\n",
        "back-end/guards.py": GUARDS_PY,
        "docs/README.md": (
            "# The graph\n\n"
            "- [Rules](business/rules/README.md)\n"
            "- [Modules](implementation/modules/README.md)\n"
        ),
        "docs/business/rules/README.md": "# Rules\n\n- [Moves are judged](moves-are-judged.md) - one line\n",
        "docs/implementation/modules/README.md": "# Modules\n\n- [Guards](guards.md) - one line\n",
        "docs/business/rules/moves-are-judged.md": node(
            "business",
            "rule",
            "# Moves are judged\n\nEvery move is judged first.\n\n"
            "## Where it is kept\n\n[Guards](../../implementation/modules/guards.md#why)\n",
            sources=["E31/F01", "wayfinding/the-order-of-the-work/03"],
        ),
        "docs/implementation/modules/guards.md": node(
            "implementation",
            "module",
            "# Guards\n\nThe guards live in [guards.py](../../../back-end/guards.py).\n\n"
            "## Why\n\nThey keep [moves are judged](../../business/rules/moves-are-judged.md).\n",
            describes=["back-end/guards.py#judge"],
        ),
    }


# check: the whole graph


def test_a_whole_graph_passes(repo, capsys):
    commit(repo, graph())
    code, out = run(capsys, "check")
    assert code == 0, out


def test_a_repository_with_no_graph_yet_passes(repo, capsys):
    commit(repo, {"README.md": "# Project\n\nSee [startup](docs/STARTUP.md).\n", "docs/STARTUP.md": "# Startup\n"})
    assert run(capsys, "check")[0] == 0


def test_errors_are_path_line_message_sorted(repo, capsys):
    files = graph()
    files["README.md"] += "\n[gone](docs/gone.md)\n"
    files["AGENTS.md"] += "\n[gone](nowhere.md)\n"
    commit(repo, files)
    code, lines = errors(capsys, "check")
    assert code == 1
    assert lines == [
        "AGENTS.md:5: broken link: nowhere.md",
        "README.md:5: broken link: docs/gone.md",
    ]


def test_it_runs_from_a_subdirectory(repo, capsys, monkeypatch):
    commit(repo, graph())
    monkeypatch.chdir(repo / "docs")
    assert run(capsys, "check")[0] == 0


# check: the frontmatter schema


def rule_with(**overrides):
    files = graph()
    files["docs/business/rules/moves-are-judged.md"] = overrides.pop("text")
    return files


RULE_BODY = (
    "# Moves are judged\n\n"
    "[Guards](../../implementation/modules/guards.md)\n"
)


VERIFIED_MESSAGE = (
    'a node carries no verified: its day is its newest commit, and a commit trailer "Verified: <path>" '
    "records a read that changed nothing"
)


@pytest.mark.parametrize(
    "frontmatter, message",
    [
        ("layer: business\nkind: policy", "3: unknown kind: policy"),
        ("layer: implementation\nkind: rule", "2: a rule is in the business layer, not implementation"),
        ("kind: rule", "1: missing required key: layer"),
        ("layer: business\nkind: rule\nstatus: accepted", "4: a rule has no status"),
        ("layer: business\nkind: rule\nowner: daniel", "4: unknown frontmatter key: owner"),
        ("kind: rule\nlayer: business", "1: frontmatter keys out of order"),
        ("layer: business\nkind: rule\nsources:\n  - E31/F01/S01\n  - wayfinding/v0-1-0/map\n"
         "  - brain-dump/2026-10-19#4\n  - qc/2026-09-21\n  - bug/39\n  - known-gap/1\n  - decision/2026-10-20\n"
         "  - .scratch/backlog/E31.md",
         "12: not a source string: .scratch/backlog/E31.md"),
        ("layer: business\nkind: rule\nsources: [E31, story 4]", "4: not a source string: story 4"),
        # the old shapes, each refused by its own message, at its own line
        ("layer: business\nkind: rule\nverified: 2026-10-01",
         "4: " + VERIFIED_MESSAGE.replace("<path>", "docs/business/rules/moves-are-judged.md")),
        ("layer: business\nkind: rule\nsources:\n  - E31\n  - T15",
         "6: a task id is not a source: T15 (git log and the pull request name the task)"),
        ("layer: business\nkind: rule\nsources: [T604, E31]",
         "4: a task id is not a source: T604 (git log and the pull request name the task)"),
        ("layer: business\nkind: rule\nsources:", "4: sources is empty: drop the key"),
        ("layer: business\nkind: rule\nsources: []", "4: sources is empty: drop the key"),
    ],
)
def test_the_schema_names_each_failure(repo, capsys, frontmatter, message):
    commit(repo, rule_with(text=f"---\n{frontmatter}\n---\n{RULE_BODY}"))
    code, lines = errors(capsys, "check")
    assert code == 1
    assert any(line.startswith("docs/business/rules/moves-are-judged.md:" + message) for line in lines), lines


def test_a_verified_key_is_refused_by_its_own_message_not_as_an_unknown_key(repo, capsys):
    commit(repo, rule_with(text=f"---\nlayer: business\nkind: rule\nverified: 2026-10-01\n---\n{RULE_BODY}"))
    code, lines = errors(capsys, "check")
    assert code == 1
    assert [line for line in lines if "verified" in line] == [
        "docs/business/rules/moves-are-judged.md:4: "
        + VERIFIED_MESSAGE.replace("<path>", "docs/business/rules/moves-are-judged.md")
    ]


def test_a_task_id_is_one_error_not_two(repo, capsys):
    commit(repo, rule_with(text=f"---\nlayer: business\nkind: rule\nsources:\n  - T15\n---\n{RULE_BODY}"))
    code, lines = errors(capsys, "check")
    assert lines == [
        "docs/business/rules/moves-are-judged.md:5: a task id is not a source: T15 "
        "(git log and the pull request name the task)"
    ]


def test_every_source_kind_but_a_task_id_passes(repo, capsys):
    sources = [
        "E31/F01/S01",
        "wayfinding/v0-1-0/map",
        "wayfinding/the-order-of-the-work/03",
        "brain-dump/2026-10-19#4",
        "qc/2026-09-21",
        "bug/39",
        "known-gap/1",
        "decision/2026-10-20",
    ]
    files = graph()
    files["docs/business/rules/moves-are-judged.md"] = node(
        "business", "rule", RULE_BODY, sources=sources
    )
    commit(repo, files)
    assert errors(capsys, "check") == (0, [])


def test_a_describes_out_of_order_names_the_entry_and_the_one_above_it(repo, capsys):
    files = graph()
    files["back-end/a.py"] = "A = 1\n"
    files["docs/implementation/modules/guards.md"] = node(
        "implementation",
        "module",
        "# Guards\n\n[a](../../../back-end/a.py) [g](../../../back-end/guards.py)\n\n"
        "## Why\n\n[rule](../../business/rules/moves-are-judged.md)\n",
        describes=["back-end/guards.py#judge", "back-end/a.py", "back-end/guards.py#blocked"],
    )
    commit(repo, files)
    code, lines = errors(capsys, "check")
    assert code == 1
    assert lines == [
        "docs/implementation/modules/guards.md:6: describes out of order: back-end/a.py sorts before "
        "back-end/guards.py#judge"
    ]


def test_describes_is_compared_as_written_so_a_file_comes_before_its_own_symbols(repo, capsys):
    files = graph()
    files["docs/implementation/modules/guards.md"] = node(
        "implementation",
        "module",
        "# Guards\n\n[g](../../../back-end/guards.py)\n\n"
        "## Why\n\n[rule](../../business/rules/moves-are-judged.md)\n",
        describes=["back-end/guards.py", "back-end/guards.py#Guard.evaluate", "back-end/guards.py#LIMIT"],
    )
    commit(repo, files)
    assert errors(capsys, "check") == (0, [])


def test_a_record_carries_no_describes_and_an_adr_a_status(repo, capsys):
    files = graph()
    files["docs/README.md"] += "- [ADRs](adr/README.md)\n- [Records](records/README.md)\n"
    files["docs/adr/README.md"] = "# ADRs\n\n- [One](0001-one.md)\n"
    files["docs/records/README.md"] = "# Records\n\n- [Bugs](MVP_BUGS.md)\n"
    files["docs/adr/0001-one.md"] = node("implementation", "adr", "# One\n")
    files["docs/records/MVP_BUGS.md"] = node(
        "implementation", "record", "# Bugs\n\n[guards](../../back-end/guards.py)\n", describes=["back-end/guards.py"]
    )
    commit(repo, files)
    code, lines = errors(capsys, "check")
    assert code == 1
    assert lines == [
        "docs/adr/0001-one.md:1: a adr requires status",
        "docs/records/MVP_BUGS.md:4: a record has no describes",
    ]


def test_describes_must_exist_and_be_linked(repo, capsys):
    files = graph()
    files["docs/implementation/modules/guards.md"] = node(
        "implementation",
        "module",
        "# Guards\n\n[guards.py](../../../back-end/guards.py)\n\n"
        "## Why\n\n[moves are judged](../../business/rules/moves-are-judged.md)\n",
        describes=[
            "README.md",
            "back-end",
            "back-end/gone.py",
            "back-end/guards.py#Guard.evaluate",
            "back-end/guards.py#LIMIT",
            "back-end/guards.py#judge",
            "back-end/guards.py#vanished",
            "back-end/missing/",
        ],
    )
    commit(repo, files)
    code, lines = errors(capsys, "check")
    assert code == 1
    assert lines == [
        "docs/implementation/modules/guards.md:5: the body never links described file: README.md",
        "docs/implementation/modules/guards.md:6: a described directory ends in /: back-end",
        "docs/implementation/modules/guards.md:7: describes a file that is not tracked: back-end/gone.py",
        "docs/implementation/modules/guards.md:11: describes a symbol not found: back-end/guards.py#vanished",
        "docs/implementation/modules/guards.md:12: describes a directory that is not tracked: back-end/missing/",
    ]


def test_a_module_describes_something(repo, capsys):
    files = graph()
    files["docs/implementation/modules/guards.md"] = node(
        "implementation", "module", "# Guards\n\n## Why\n\n[rule](../../business/rules/moves-are-judged.md)\n"
    )
    commit(repo, files)
    code, lines = errors(capsys, "check")
    assert lines == ["docs/implementation/modules/guards.md:1: a module requires describes"]


def test_typescript_and_vue_symbols_are_found(repo, capsys):
    files = graph()
    files["front-end/src/stores/market.ts"] = (
        "import { x } from 'y';\n\nexport const useMarketStore = defineStore();\n\n"
        "export async function refresh() {\n  return 1;\n}\n\ninterface Held {\n  id: string;\n}\n"
    )
    files["front-end/src/Rail.vue"] = "<script setup lang=\"ts\">\nconst phases = [];\nfunction move() {}\n</script>\n"
    files["docs/implementation/modules/guards.md"] = node(
        "implementation",
        "module",
        "# Guards\n\n[store](../../../front-end/src/stores/market.ts) [rail](../../../front-end/src/Rail.vue)\n"
        "## Why\n\n[rule](../../business/rules/moves-are-judged.md)\n",
        describes=[
            "front-end/src/Rail.vue#move",
            "front-end/src/stores/market.ts#Held",
            "front-end/src/stores/market.ts#refresh",
            "front-end/src/stores/market.ts#useMarketStore",
            "front-end/src/stores/market.ts#x",
        ],
    )
    commit(repo, files)
    code, lines = errors(capsys, "check")
    assert lines == [
        "docs/implementation/modules/guards.md:9: describes a symbol not found: front-end/src/stores/market.ts#x"
    ]


def test_a_hub_must_not_carry_frontmatter(repo, capsys):
    files = graph()
    files["docs/README.md"] = "---\nlayer: business\n---\n" + files["docs/README.md"]
    commit(repo, files)
    code, lines = errors(capsys, "check")
    assert lines == ["docs/README.md:1: a hub must not carry frontmatter"]


# check: links and fragments


def test_fragments_follow_github_slugs_duplicates_and_explicit_anchors(repo, capsys):
    files = graph()
    files["docs/OPS.md"] = (
        "# Operations\n\n## Pre-deploy: required *production* environment\n\n"
        "## Steps\n\n## Steps\n\n#### `schema_migrations` Collection\n\n"
        "### 4. The review card puts the applicant's name last\n\n"
        '<a id="bug-39"></a>\n\n```\n# Not a heading\n```\n'
    )
    files["README.md"] += (
        "\n[a](docs/OPS.md#pre-deploy-required-production-environment)\n"
        "[b](docs/OPS.md#steps-1)\n"
        "[c](docs/OPS.md#schema_migrations-collection)\n"
        "[d](docs/OPS.md#4-the-review-card-puts-the-applicants-name-last)\n"
        "[e](docs/OPS.md#bug-39)\n"
        "[f](#project)\n"
        "[g](docs/OPS.md#steps-2)\n"
        "[h](docs/OPS.md#not-a-heading)\n"
        "[i](#nowhere)\n"
        "[j](back-end/guards.py#L3)\n"
    )
    commit(repo, files)
    code, lines = errors(capsys, "check")
    assert lines == [
        "README.md:11: broken fragment: docs/OPS.md#steps-2",
        "README.md:12: broken fragment: docs/OPS.md#not-a-heading",
        "README.md:13: broken fragment: #nowhere",
    ]


def test_links_in_code_are_not_links(repo, capsys):
    files = graph()
    files["README.md"] += (
        "\n```markdown\n[gone](gone.md)\n```\n\n"
        "~~~\n[gone](gone.md)\n~~~\n\n"
        "Write `[gone](gone.md)` like this, or ``[gone](gone.md)``.\n"
    )
    commit(repo, files)
    assert run(capsys, "check")[0] == 0


def test_images_reference_definitions_and_external_links(repo, capsys):
    files = graph()
    files["README.md"] += (
        "\n![logo](docs/logo.png) [![badge](docs/badge.svg)](https://ci.example.com)\n"
        "[site](https://example.com/x.md) <https://example.com> [mail](mailto:a@b.c)\n\n"
        "[ref]: docs/missing.md\n"
    )
    commit(repo, {**files, "docs/logo.png": "png"})
    code, lines = errors(capsys, "check")
    assert lines == [
        "README.md:5: broken link: docs/badge.svg",
        "README.md:8: broken link: docs/missing.md",
    ]


def test_a_link_to_a_directory_or_from_the_root_resolves(repo, capsys):
    files = graph()
    files["README.md"] += "\n[code](back-end/) [code](/back-end) [up](../outside.md)\n"
    commit(repo, files)
    code, lines = errors(capsys, "check")
    assert lines == ["README.md:5: broken link: ../outside.md"]


def test_graph_files_never_link_into_scratch_and_others_may(repo, capsys):
    files = graph()
    files[".scratch/backlog/E31.md"] = "# E31\n"
    files["docs/MVP_KNOWN_GAPS.md"] = "# Gaps\n\n[epic](../.scratch/backlog/E31.md)\n"
    files["README.md"] += "\n[gaps](docs/MVP_KNOWN_GAPS.md)\n"
    files["docs/README.md"] += "\n[epic](../.scratch/backlog/E31.md)\n"
    commit(repo, files)
    code, lines = errors(capsys, "check")
    assert lines == ["docs/README.md:6: a graph file never links into .scratch/: ../.scratch/backlog/E31.md"]


def test_scratch_symlinks_and_the_changelog_are_not_checked(repo, capsys):
    files = graph()
    files[".scratch/notes.md"] = "[gone](gone.md)\n"
    files["CHANGELOG.md"] = "[gone](gone.md)\n"
    commit(repo, files)
    (repo / "CLAUDE.md").symlink_to("AGENTS.md")
    commit(repo, {})
    assert run(capsys, "check")[0] == 0


DESIGN_MD = (
    "---\n"
    "version: alpha\n"
    "name: Project\n"
    'description: "Not a [link](gone.md) while it is front matter."\n'
    "colors:\n"
    '  primary: "{colors.green}" # the format\'s name for --green\n'
    '  green: "#36826f" # white text on it: 4.59\n'
    "typography:\n"
    "  text-sm:\n"
    "    fontFamily: Outfit\n"
    "    fontSize: 14px\n"
    "---\n"
    "\n"
    "# The design contract\n"
    "\n"
    "## Colors\n"
    "\n"
    "[Guards](docs/implementation/modules/guards.md#why) say why.\n"
)


def test_design_mds_front_matter_is_another_formats_and_never_read_as_a_nodes(repo, capsys):
    commit(repo, {**graph(), "DESIGN.md": DESIGN_MD})
    code, out = run(capsys, "check")
    assert code == 0, out


def test_design_mds_body_links_are_checked(repo, capsys):
    design = DESIGN_MD.replace("guards.md#why", "guards.md#gone") + "\n[x](nowhere.md)\n"
    commit(repo, {**graph(), "DESIGN.md": design})
    code, lines = errors(capsys, "check")
    assert lines == [
        "DESIGN.md:18: broken fragment: docs/implementation/modules/guards.md#gone",
        "DESIGN.md:20: broken link: nowhere.md",
    ]


# check: folders, reachability, back-links


def test_a_node_sits_in_the_folder_of_its_kind_under_a_kebab_name(repo, capsys):
    files = graph()
    files["docs/business/rules/README.md"] += "- [Flow](a-flow.md)\n- [Odd](Odd_Name.md)\n"
    files["docs/business/rules/a-flow.md"] = node("business", "flow", "# A flow\n")
    files["docs/business/rules/Odd_Name.md"] = node("business", "rule", "# Odd\n")
    files["docs/business/stray.md"] = node("business", "rule", "# Stray\n")
    files["docs/README.md"] += "- [Stray](business/stray.md)\n"
    commit(repo, files)
    code, lines = errors(capsys, "check")
    assert lines == [
        "docs/business/rules/Odd_Name.md:1: a node's file name is kebab-case",
        "docs/business/rules/a-flow.md:1: docs/business/rules/ holds only nodes of kind rule",
        "docs/business/stray.md:1: a file under docs/business/ or docs/implementation/ belongs in a kind folder",
    ]


def test_a_graph_folder_has_its_readme(repo, capsys):
    files = graph()
    del files["docs/implementation/modules/README.md"]
    files["docs/README.md"] = files["docs/README.md"].replace(
        "implementation/modules/README.md", "implementation/modules/guards.md"
    )
    commit(repo, files)
    code, lines = errors(capsys, "check")
    assert lines == ["docs/implementation/modules/README.md:1: a graph folder has a README.md hub"]


def test_before_the_graph_has_an_entry_folders_and_hubs_wait(repo, capsys):
    commit(repo, {"README.md": "# Project\n", "CONTEXT.md": "# Terms\n", "docs/adr/0001-one.md": "# One\n"})
    assert run(capsys, "check")[0] == 0


def test_every_node_and_hub_is_reachable(repo, capsys):
    files = graph()
    files["CONTEXT.md"] = "# Terms\n"
    files["docs/business/rules/lonely.md"] = node(
        "business", "rule", "# Lonely\n\n[pair](paired.md)\n"
    )
    files["docs/business/rules/paired.md"] = node("business", "rule", "# Paired\n\n[lonely](lonely.md)\n")
    commit(repo, files)
    code, lines = errors(capsys, "check")
    assert lines == [
        "CONTEXT.md:1: not reachable from README.md or AGENTS.md",
        "docs/business/rules/lonely.md:1: not reachable from README.md or AGENTS.md",
        "docs/business/rules/paired.md:1: not reachable from README.md or AGENTS.md",
    ]


def test_a_cross_layer_link_is_answered(repo, capsys):
    files = graph()
    files["docs/implementation/modules/guards.md"] = files["docs/implementation/modules/guards.md"].replace(
        "They keep [moves are judged](../../business/rules/moves-are-judged.md).\n", ""
    )
    commit(repo, files)
    code, lines = errors(capsys, "check")
    assert lines == [
        "docs/business/rules/moves-are-judged.md:14: docs/implementation/modules/guards.md "
        "does not link back to this business node"
    ]


def test_a_link_within_a_layer_may_be_one_way(repo, capsys):
    files = graph()
    files["docs/business/rules/README.md"] += "- [Other](other.md)\n"
    files["docs/business/rules/other.md"] = node("business", "rule", "# Other\n\n[judged](moves-are-judged.md)\n")
    commit(repo, files)
    assert run(capsys, "check")[0] == 0


# check: a flow's "Covered by"

COVERED_BY = "a Covered by is a list, one test a line, sorted by file name"
INLINE_COVERED_BY = "Covered by: `the-judge.spec.ts`, `a-move-is-judged.spec.ts`.\n"


def with_a_node(kind, body):
    """The whole graph, with one more node of `kind` in its folder holding `body` under its title."""
    folder = {"flow": "flows", "rule": "rules"}[kind]
    files = graph()
    if kind == "flow":
        files["docs/README.md"] += "- [Flows](business/flows/README.md)\n"
        files["docs/business/flows/README.md"] = "# Flows\n\n- [Judging](judging.md) - one line\n"
    else:
        files["docs/business/rules/README.md"] += "- [Judging](judging.md) - one line\n"
    files[f"docs/business/{folder}/judging.md"] = node("business", kind, "# Judging\n\n" + body)
    return files


SORTED_COVERED_BY = (
    "## J1. Judge a move\n\n"
    "1. Choose the move.\n\n"
    "Covered by:\n"
    "- `a-move-is-judged.spec.ts`\n"
    "- `back-end/tests/test_guards.py` for the guards,\n"
    "  and what they say\n"
    '- [`Blocked.test.ts`](../../../back-end/guards.py) ("a refused move"), for the refusal\n'
    "- `the-judge.spec.ts`\n"
    "\n"
    "Covered by:\n"
    "- `the-judge.spec.ts`\n"
)


def test_a_covered_by_listed_one_test_a_line_in_order_passes(repo, capsys):
    commit(repo, with_a_node("flow", SORTED_COVERED_BY))
    code, lines = errors(capsys, "check")
    assert (code, lines) == (0, [])


def test_a_covered_by_with_prettiers_blank_line_before_its_list_passes(repo, capsys):
    """Prettier writes one blank line between a paragraph's last line and the list after it."""
    commit(repo, with_a_node("flow", SORTED_COVERED_BY.replace("Covered by:\n", "Covered by:\n\n")))
    code, lines = errors(capsys, "check")
    assert (code, lines) == (0, [])


@pytest.mark.parametrize(
    "body, line",
    [
        (INLINE_COVERED_BY, 7),
        ("Covered by:\n- `the-judge.spec.ts`\n- `a-move-is-judged.spec.ts`\n", 9),
        ("Covered by:\n- `the-judge.spec.ts`\n- the sweeps at 390px\n", 9),
        ("Covered by:\n\n- `the-judge.spec.ts`\n- `a-move-is-judged.spec.ts`\n", 10),
        ("Covered by:\n\n\n- `the-judge.spec.ts`\n", 7),
        ("Covered by:\nThe judge's spec.\n", 7),
        ("Covered by:\n\nThe judge's spec.\n", 7),
        ("Covered by:\n\n", 7),
        ("Covered by:\n- `the-judge.spec.ts`\nThe rule it obeys.\n", 9),
        ("Covered by:\n\n- `the-judge.spec.ts`\nThe rule it obeys.\n", 10),
    ],
    ids=["inline", "unsorted", "an item with no code span", "unsorted after a blank line",
         "two blank lines before the list", "no list", "a blank line and no list", "a blank line ending the file",
         "a line run on to the last item", "a line run on after a blank line"],
)
def test_a_covered_by_written_another_way_is_refused(repo, capsys, body, line):
    commit(repo, with_a_node("flow", body))
    code, lines = errors(capsys, "check")
    assert code == 1
    assert lines == [f"docs/business/flows/judging.md:{line}: {COVERED_BY}"]


@pytest.mark.parametrize(
    "kind, body",
    [("rule", INLINE_COVERED_BY), ("flow", f"```text\n{INLINE_COVERED_BY}```\n")],
    ids=["a rule", "a flow's code block"],
)
def test_a_covered_by_outside_a_flow_or_in_a_code_block_is_left_alone(repo, capsys, kind, body):
    commit(repo, with_a_node(kind, body))
    assert errors(capsys, "check") == (0, [])


# drift


def drift_graph(describes):
    files = graph()
    files["front-end/src/stores/market.ts"] = (
        "export const useMarketStore = defineStore();\n\n"
        "export async function refresh() {\n  return 1;\n}\n\nexport function clear() {\n  return 0;\n}\n"
    )
    links = "".join(f"[f](../../../{d.partition('#')[0]})\n" for d in describes)
    files["docs/implementation/modules/guards.md"] = node(
        "implementation",
        "module",
        "# Guards\n\n" + links + "\n## Why\n\n[rule](../../business/rules/moves-are-judged.md)\n",
        describes=describes,
    )
    return files


BASE_DAY = "2026-10-01T12:00:00+08:00"
GUARDS_NODE = "docs/implementation/modules/guards.md"
ANSWER = (
    "re-read it, then change the node or add the trailer "
    '"Verified: docs/implementation/modules/guards.md" (the node\'s own path, never the code file\'s) to a commit'
)


def drifted(repo, capsys, describes, change, *argv):
    commit(repo, drift_graph(describes), "base", date=BASE_DAY)
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, change)
    return errors(capsys, "drift", "--base", "dev", *argv)


def test_drift_warns_on_a_whole_file_and_names_both_answers(repo, capsys):
    code, lines = drifted(
        repo, capsys, ["back-end/guards.py"], {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n"}
    )
    assert code == 1
    assert lines == [
        "docs/implementation/modules/guards.md:5: back-end/guards.py changed, and this node describes "
        "back-end/guards.py; " + ANSWER
    ]


def test_drift_warns_at_the_line_of_the_entry_that_matched(repo, capsys):
    code, lines = drifted(
        repo,
        capsys,
        ["back-end/guards.py#judge", "front-end/src/stores/market.ts#clear"],
        {"front-end/src/stores/market.ts": drift_graph([])["front-end/src/stores/market.ts"].replace("return 0;", "return 3;")},
    )
    assert code == 1
    assert [line.split(":")[1] for line in lines] == ["6"]


def test_drift_warns_on_a_directory(repo, capsys):
    code, lines = drifted(repo, capsys, ["back-end/"], {"back-end/new.py": "x = 1\n"})
    assert code == 1
    assert [line.split(": ", 1)[1].split(",")[0] for line in lines] == ["back-end/new.py changed"]


def test_drift_is_quiet_when_the_node_is_touched_too(repo, capsys):
    files = drift_graph(["back-end/guards.py"])
    code, lines = drifted(
        repo,
        capsys,
        ["back-end/guards.py"],
        {
            "back-end/guards.py": GUARDS_PY + "\nNEW = 1\n",
            GUARDS_NODE: files[GUARDS_NODE] + "\nRe-read.\n",
        },
    )
    assert (code, lines) == (0, [])


def trailer(*paths):
    return "".join(f"\nVerified: {path}" for path in paths)


def test_drift_is_quiet_when_a_commit_of_the_range_names_the_node(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py"]), "base", date=BASE_DAY)
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n"})
    commit(repo, {}, "read it\n" + trailer(GUARDS_NODE))
    assert errors(capsys, "drift", "--base", "dev") == (0, [])


def test_drift_is_quiet_when_a_trailer_carries_other_trailers_and_several_nodes(repo, capsys):
    files = drift_graph(["back-end/guards.py"])
    files["docs/business/rules/moves-are-judged.md"] += "\nMore.\n"
    commit(repo, files, "base", date=BASE_DAY)
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n"})
    commit(
        repo,
        {},
        "read them\n\nCo-authored-by: Someone <a@example.com>\n"
        + trailer("docs/business/rules/moves-are-judged.md", GUARDS_NODE).lstrip("\n"),
    )
    assert errors(capsys, "drift", "--base", "dev") == (0, [])


def test_drift_is_quiet_for_a_trailer_on_the_merge_commit_that_caught_the_branch_up(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py"]), "base", date=BASE_DAY)
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n"})
    git(repo, "checkout", "-q", "dev")
    commit(repo, {"README.md": "# Project\n\nStart with [the docs](docs/README.md).\n\nMore.\n"}, "dev moved")
    git(repo, "checkout", "-q", "feature")
    git(repo, "merge", "-q", "--no-ff", "-m", "catch up\n" + trailer(GUARDS_NODE), "dev")
    assert errors(capsys, "drift", "--base", "dev") == (0, [])


def test_drift_still_warns_when_the_trailer_names_another_node(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py"]), "base", date=BASE_DAY)
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n"})
    commit(repo, {}, "read it\n" + trailer("docs/business/rules/moves-are-judged.md"))
    code, lines = errors(capsys, "drift", "--base", "dev")
    assert (code, len(lines)) == (1, 1)


def test_drift_fails_on_a_trailer_that_names_no_node(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py"]), "base", date=BASE_DAY)
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n"})
    sha = commit(repo, {}, "read it\n" + trailer("docs/implementation/modules/guard.md", GUARDS_NODE))
    code, out = run(capsys, "drift", "--base", "dev")
    assert code == 1
    assert f"{sha}: Verified: docs/implementation/modules/guard.md names no node" in out
    assert "1 warning" in out
    assert GUARDS_NODE + ":" not in out


def test_drift_counts_a_trailer_naming_a_file_that_is_no_node(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py"]), "base", date=BASE_DAY)
    git(repo, "checkout", "-q", "-b", "feature")
    sha = commit(repo, {}, "read it\n" + trailer("back-end/guards.py"))
    code, out = run(capsys, "drift", "--base", "dev")
    assert code == 1
    assert f"{sha}: Verified: back-end/guards.py names no node" in out


def test_drift_says_a_trailer_names_the_doc_node_never_the_code_file(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py"]), "base", date=BASE_DAY)
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, {}, "read it\n" + trailer("back-end/guards.py"))
    _, out = run(capsys, "drift", "--base", "dev")
    assert f"never the code file's; the node that describes it: {GUARDS_NODE} (describes back-end/guards.py)" in out


def test_the_drift_warning_says_the_trailer_is_the_nodes_own_path(repo, capsys):
    _, lines = drifted(repo, capsys, ["back-end/guards.py"], {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n"})
    assert "(the node's own path, never the code file's) to a commit" in lines[0]


def test_drift_ignores_a_verified_line_that_is_not_in_the_trailer_block(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py"]), "base", date=BASE_DAY)
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n"}, f"read it\n\nVerified: {GUARDS_NODE}\n\nA closing paragraph.")
    code, lines = errors(capsys, "drift", "--base", "dev")
    assert (code, len(lines)) == (1, 1)


def test_drift_is_quiet_when_nothing_described_changed(repo, capsys):
    code, lines = drifted(repo, capsys, ["back-end/guards.py"], {"README.md": "# Project\n\n[docs](docs/README.md)\n"})
    assert (code, lines) == (0, [])


# trailers


def message_file(tmp_path, text):
    path = tmp_path / "COMMIT_EDITMSG"
    path.write_text(text, encoding="utf-8")
    return str(path)


def base_with_guards(repo):
    commit(repo, drift_graph(["back-end/guards.py"]), "base", date=BASE_DAY)
    git(repo, "checkout", "-q", "-b", "feature")


def test_a_message_whose_trailer_names_a_code_file_is_refused_with_the_node_to_name(repo, capsys, tmp_path):
    base_with_guards(repo)
    path = message_file(tmp_path, "docs: read it\n\nVerified: back-end/guards.py\n")
    code, out = run(capsys, "trailers", "--message-file", path)
    assert code == 1
    assert (
        "Verified: back-end/guards.py names no node; a trailer names the doc node's own path, never the code file's; "
        f"the node that describes it: {GUARDS_NODE} (describes back-end/guards.py)"
    ) in out


def test_a_message_whose_trailer_names_a_node_passes(repo, capsys, tmp_path):
    base_with_guards(repo)
    path = message_file(tmp_path, f"docs: read it\n\nVerified: {GUARDS_NODE}\n")
    assert run(capsys, "trailers", "--message-file", path) == (0, "")


def test_a_message_without_a_trailer_passes(repo, capsys, tmp_path):
    base_with_guards(repo)
    assert run(capsys, "trailers", "--message-file", message_file(tmp_path, "fix: a thing\n")) == (0, "")


def test_every_trailer_that_names_no_node_is_listed_beside_the_one_that_does(repo, capsys, tmp_path):
    base_with_guards(repo)
    path = message_file(
        tmp_path,
        "docs: read them\n\n"
        f"Verified: {GUARDS_NODE}\nVerified: back-end/guards.py\nVerified: docs/implementation/modules/gone.md\n",
    )
    code, out = run(capsys, "trailers", "--message-file", path)
    assert code == 1
    assert "Verified: back-end/guards.py names no node" in out
    assert "Verified: docs/implementation/modules/gone.md names no node" in out
    assert f"Verified: {GUARDS_NODE} names" not in out
    gone = next(line for line in out.splitlines() if "gone.md" in line)
    assert "names no tracked file" in gone
    assert "correct it to the node's path" in gone
    assert "leave the trailer out" not in gone


def test_a_file_no_node_describes_is_told_to_leave_the_trailer_out(repo, capsys, tmp_path):
    base_with_guards(repo)
    path = message_file(tmp_path, "docs: read it\n\nVerified: README.md\n")
    code, out = run(capsys, "trailers", "--message-file", path)
    assert code == 1
    assert "Verified: README.md names no node; a trailer names the doc node's own path, never the code file's; no node describes it" in out


def test_a_trailer_naming_the_node_a_commit_adds_passes(repo, capsys, tmp_path):
    base_with_guards(repo)
    write(repo, {"docs/implementation/modules/new-guards.md": (repo / GUARDS_NODE).read_text()})
    git(repo, "add", "-A")
    path = message_file(tmp_path, "docs: add it\n\nVerified: docs/implementation/modules/new-guards.md\n")
    assert run(capsys, "trailers", "--message-file", path) == (0, "")


def test_a_verified_line_outside_the_trailer_block_and_the_editors_comments_are_not_read(repo, capsys, tmp_path):
    base_with_guards(repo)
    text = (
        f"docs: read it\n\nVerified: back-end/guards.py\n\nA closing paragraph.\n\n"
        f"Verified: {GUARDS_NODE}\n# Verified: back-end/guards.py\n"
    )
    assert run(capsys, "trailers", "--message-file", message_file(tmp_path, text)) == (0, "")


def test_the_branchs_commits_are_checked_by_their_sha(repo, capsys):
    base_with_guards(repo)
    commit(repo, {}, "read it\n" + trailer(GUARDS_NODE))
    bad = commit(repo, {}, "read it again\n" + trailer("back-end/guards.py"))
    code, out = run(capsys, "trailers", "--base", "dev")
    assert code == 1
    assert out.splitlines()[0].startswith(f"{bad}: Verified: back-end/guards.py names no node")
    assert f"{GUARDS_NODE} (describes back-end/guards.py)" in out


REWORD = "reword the message of each commit named above before the push; a later commit that names the node does not clear it"


def test_the_branchs_refusal_says_the_named_commit_must_be_reworded_before_the_push(repo, capsys):
    base_with_guards(repo)
    commit(repo, {}, "read it\n" + trailer("back-end/guards.py"))
    code, out = run(capsys, "trailers", "--base", "dev")
    assert code == 1
    assert out.splitlines()[-1] == REWORD


def test_a_later_commit_naming_the_node_does_not_clear_the_named_commit(repo, capsys):
    base_with_guards(repo)
    bad = commit(repo, {}, "read it\n" + trailer("back-end/guards.py"))
    commit(repo, {}, "read it again\n" + trailer(GUARDS_NODE))
    code, out = run(capsys, "trailers", "--base", "dev")
    assert code == 1
    assert f"{bad}: Verified: back-end/guards.py names no node" in out


def test_a_message_is_not_told_to_reword_a_commit_it_is_not_yet(repo, capsys, tmp_path):
    base_with_guards(repo)
    path = message_file(tmp_path, "docs: read it\n\nVerified: back-end/guards.py\n")
    code, out = run(capsys, "trailers", "--message-file", path)
    assert code == 1
    assert "reword" not in out


def test_drift_and_trailers_refuse_the_same_commits_of_the_branch(repo, capsys):
    base_with_guards(repo)
    first = commit(repo, {}, "one\n" + trailer("back-end/guards.py", "docs/implementation/modules/gone.md"))
    second = commit(repo, {}, "two\n" + trailer("README.md"))
    commit(repo, {}, "three\n" + trailer(GUARDS_NODE))
    _, drift_out = run(capsys, "drift", "--base", "dev")
    _, trailers_out = run(capsys, "trailers", "--base", "dev")
    refused = [
        f"{first}: Verified: back-end/guards.py names no node",
        f"{first}: Verified: docs/implementation/modules/gone.md names no node",
        f"{second}: Verified: README.md names no node",
    ]
    for prefix in refused:
        assert prefix in drift_out
        assert prefix in trailers_out
    drift_lines = [line for line in drift_out.splitlines() if "names no node" in line]
    assert drift_lines == [line for line in trailers_out.splitlines() if "names no node" in line]


def test_a_branch_whose_trailers_all_name_nodes_passes(repo, capsys):
    base_with_guards(repo)
    commit(repo, {}, "read it\n" + trailer(GUARDS_NODE))
    assert run(capsys, "trailers", "--base", "dev") == (0, "")


def test_a_commit_before_the_base_is_not_the_branchs_to_answer_for(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py"]), "base\n" + trailer("back-end/guards.py"), date=BASE_DAY)
    git(repo, "checkout", "-q", "-b", "feature")
    assert run(capsys, "trailers", "--base", "dev") == (0, "")


def test_trailers_needs_a_message_file_or_a_base(repo, capsys):
    with pytest.raises(SystemExit):
        knowledge_graph.main(["trailers"])
    with pytest.raises(SystemExit):
        knowledge_graph.main(["trailers", "--base", "dev", "--message-file", "x"])


def at_noon(file, day):
    return file, f"{day}T12:00:00+08:00"


@pytest.mark.parametrize(
    "day, changes, warns",
    [
        ("2026-10-05", [at_noon("back-end/guards.py", "2026-10-06")], True),
        ("2026-10-06", [at_noon("back-end/guards.py", "2026-10-06")], False),
        ("2026-10-07", [at_noon("back-end/guards.py", "2026-10-06")], False),
        # the newest commit to the file counts, by date rather than by order
        ("2026-10-07", [at_noon("back-end/guards.py", "2026-10-06"), at_noon("back-end/guards.py", "2026-10-08")], True),
        ("2026-10-07", [at_noon("back-end/guards.py", "2026-10-08"), at_noon("back-end/guards.py", "2026-10-06")], True),
        ("2026-10-08", [at_noon("back-end/guards.py", "2026-10-06"), at_noon("back-end/guards.py", "2026-10-08")], False),
        # a later commit that leaves the described file alone does not count
        ("2026-10-06", [at_noon("back-end/guards.py", "2026-10-06"), at_noon("README.md", "2026-10-08")], False),
        # the day is the committer's own: not UTC's
        ("2026-10-06", [("back-end/guards.py", "2026-10-06T07:00:00+08:00")], False),
        ("2026-10-05", [("back-end/guards.py", "2026-10-05T20:00:00-07:00")], False),
    ],
)
def test_drift_passes_a_node_whose_day_is_on_or_after_the_day_of_its_newest_change(
    repo, capsys, day, changes, warns
):
    # the node's day is its newest commit: here the commit that wrote it, on `day`
    files = drift_graph(["back-end/guards.py"])
    commit(repo, {GUARDS_NODE: files[GUARDS_NODE]}, "node", date="2026-09-01T12:00:00+08:00")
    commit(repo, {k: v for k, v in files.items() if k != GUARDS_NODE}, "base", date="2026-09-01T12:00:00+08:00")
    commit(repo, {GUARDS_NODE: files[GUARDS_NODE] + "\nRe-read.\n"}, "re-read", date=f"{day}T12:00:00+08:00")
    git(repo, "checkout", "-q", "-b", "feature")
    for n, (file, date) in enumerate(changes):
        commit(repo, {file: files[file] + f"\n# change {n}\n" * (n + 1)}, date=date)
    code, lines = errors(capsys, "drift", "--base", "dev")
    assert (code, len(lines)) == ((1, 1) if warns else (0, 0)), lines


def test_drift_reads_a_trailer_in_the_bases_history_as_the_nodes_day(repo, capsys):
    files = drift_graph(["back-end/guards.py"])
    commit(repo, files, "base", date="2026-09-01T12:00:00+08:00")
    commit(repo, {}, "read it\n" + trailer(GUARDS_NODE), date="2026-10-08T12:00:00+08:00")
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n"}, date="2026-10-07T12:00:00+08:00")
    assert errors(capsys, "drift", "--base", "dev") == (0, [])
    commit(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 2\n"}, date="2026-10-09T12:00:00+08:00")
    code, lines = errors(capsys, "drift", "--base", "dev")
    assert (code, len(lines)) == (1, 1)


def test_drift_dates_a_change_by_its_own_commit_not_the_merge_that_carries_it(repo, capsys):
    # CI checks out the pull request merged into its base, a merge commit made the day CI runs
    files = drift_graph(["back-end/guards.py"])
    commit(repo, files, "base", date="2026-10-01T12:00:00+08:00")
    commit(repo, {}, "read it\n" + trailer(GUARDS_NODE), date="2026-10-06T12:00:00+08:00")
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, {"back-end/guards.py": "NEW = 1\n" + files["back-end/guards.py"]}, date="2026-10-06T12:00:00+08:00")
    git(repo, "checkout", "-q", "dev")
    commit(repo, {"back-end/guards.py": files["back-end/guards.py"] + "\nOTHER = 1\n"}, "dev", "2026-10-07T12:00:00+08:00")
    git(repo, "merge", "-q", "--no-ff", "--no-commit", "feature")
    git(repo, "commit", "-q", "-m", "merge", "--date=2026-10-09T12:00:00+08:00", date="2026-10-09T12:00:00+08:00")
    code, lines = errors(capsys, "drift", "--base", "HEAD^1", "--head", "HEAD")
    assert (code, lines) == (0, [])


def test_drift_dates_a_rebased_change_by_the_day_it_reached_the_base(repo, capsys):
    # a rebase keeps the author date, so a change written before the node was re-read on dev must
    # still warn once it lands on top of that re-read
    files = drift_graph(["back-end/guards.py"])
    commit(repo, files, "base", date="2026-10-01T12:00:00+08:00")
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, {"back-end/guards.py": files["back-end/guards.py"] + "\nNEW = 1\n"}, date="2026-10-05T12:00:00+08:00")
    git(repo, "checkout", "-q", "dev")
    reread = files[GUARDS_NODE] + "\nRe-read.\n"
    commit(repo, {GUARDS_NODE: reread}, "re-read", "2026-10-08T12:00:00+08:00")
    git(repo, "checkout", "-q", "feature")
    git(repo, "rebase", "-q", "dev", date="2026-10-10T12:00:00+08:00")
    assert git(repo, "log", "-1", "--format=%as %cs") == "2026-10-05 2026-10-10"
    code, lines = errors(capsys, "drift", "--base", "dev")
    assert (code, len(lines)) == (1, 1), lines


@pytest.mark.parametrize(
    "entry, edit, warns",
    [
        ("back-end/guards.py#judge", ("    return market\n", "    return None\n"), True),
        ("back-end/guards.py#blocked", ("    return market\n", "    return None\n"), False),
        ("back-end/guards.py#blocked", ("@decorated\n", "@other\n"), True),
        ("back-end/guards.py#Guard.evaluate", ("        return True\n", "        return False\n"), True),
        ("back-end/guards.py#Guard.evaluate", ("LIMIT = 3\n", "LIMIT = 4\n"), False),
        ("back-end/guards.py#LIMIT", ("LIMIT = 3\n", "LIMIT = 4\n"), True),
        ("back-end/guards.py#blocked", ('    """A refused move."""\n', ""), True),
        ("front-end/src/stores/market.ts#refresh", ("  return 1;\n", "  return 2;\n"), True),
        ("front-end/src/stores/market.ts#refresh", ("  return 0;\n", "  return 3;\n"), False),
        ("front-end/src/stores/market.ts#clear", ("  return 0;\n", "  return 3;\n"), True),
    ],
)
def test_drift_narrows_a_symbol_to_its_span(repo, capsys, entry, edit, warns):
    file = entry.partition("#")[0]
    before = drift_graph([entry])[file]
    assert edit[0] in before
    code, lines = drifted(repo, capsys, [entry], {file: before.replace(edit[0], edit[1], 1)})
    assert code == (1 if warns else 0), lines
    assert len(lines) == (1 if warns else 0)


def test_drift_replays_a_merge_from_history(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py#judge"]), "base", date=BASE_DAY)
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, {"back-end/guards.py": GUARDS_PY.replace("    return market\n", "    return None\n")})
    git(repo, "checkout", "-q", "dev")
    commit(repo, {"README.md": "# Project\n\nStart with [the docs](docs/README.md).\n\nMore.\n"})
    git(repo, "merge", "-q", "--no-ff", "-m", "merge", "feature")
    merge = git(repo, "rev-parse", "HEAD")
    commit(repo, {"docs/implementation/modules/guards.md": None, "back-end/guards.py": None})
    code, lines = errors(capsys, "drift", "--base", f"{merge}^1", "--head", merge)
    assert code == 0  # the node is read from the working tree, where it is gone
    commit(repo, drift_graph(["back-end/guards.py#judge"]), date="2026-10-20T12:00:00+08:00")
    code, lines = errors(capsys, "drift", "--base", f"{merge}^1", "--head", merge)
    assert code == 1
    assert len(lines) == 1 and "back-end/guards.py changed" in lines[0]


# stale and ids


def test_stale_lists_old_nodes_whose_code_moved(repo, capsys):
    commit(repo, graph(), date="2020-01-01T12:00:00+08:00")
    commit(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n"}, date="2020-03-01T12:00:00+08:00")
    code, out = run(capsys, "stale")
    assert code == 0
    assert "docs/implementation/modules/guards.md: last verified 2020-01-01, 1 commit to its described files since" in out
    assert "moves-are-judged" not in out  # describes nothing
    assert "1 stale node " in out
    code, out = run(capsys, "stale", "--days", "100000")
    assert "0 stale nodes" in out


def test_stale_reads_a_later_edit_of_the_node_as_its_day(repo, capsys):
    commit(repo, graph(), date="2020-01-01T12:00:00+08:00")
    commit(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n"}, date="2020-03-01T12:00:00+08:00")
    files = graph()
    commit(repo, {GUARDS_NODE: files[GUARDS_NODE] + "\nRe-read.\n"}, date="2020-04-01T12:00:00+08:00")
    assert "0 stale nodes" in run(capsys, "stale")[1]


def test_stale_takes_a_node_off_the_list_when_a_later_trailer_names_it(repo, capsys):
    commit(repo, graph(), date="2020-01-01T12:00:00+08:00")
    commit(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n"}, date="2020-03-01T12:00:00+08:00")
    assert "1 stale node " in run(capsys, "stale")[1]
    commit(repo, {}, "read it\n" + trailer(GUARDS_NODE), date="2020-04-01T12:00:00+08:00")
    assert "0 stale nodes" in run(capsys, "stale")[1]
    commit(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 2\n"}, date="2020-05-01T12:00:00+08:00")
    out = run(capsys, "stale")[1]
    assert f"{GUARDS_NODE}: last verified 2020-04-01, 1 commit to its described files since" in out


def test_ids_lists_uncovered_work_items_with_counts(repo, capsys):
    files = graph()
    files["back-end/guards.py"] = GUARDS_PY + "# E31/F01/S02 E31/F01/S02 E22/F03 E36\n# E05E06 HE12\n"
    files["front-end/a.ts"] = "// E22/F03 and E31/F02\n"
    files[".scratch/x.md"] = "E99\n"
    files["CHANGELOG.md"] = "E98\n"
    commit(repo, files)
    code, out = run(capsys, "ids")
    assert code == 0
    lines = out.splitlines()
    assert lines[:-1] == ["    2 E22/F03", "    1 E31/F02", "    1 E36"]
    assert "3 work-item ids" in lines[-1] and "(4 citations)" in lines[-1]


# records


def records(capsys, *argv):
    code, out = run(capsys, "records", *argv)
    return code, out.splitlines()


def test_records_finds_the_node_that_describes_a_file(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py"]))
    code, lines = records(capsys, "back-end/guards.py")
    assert code == 0
    assert lines == ["back-end/guards.py", "  docs/implementation/modules/guards.md  (describes back-end/guards.py)"]


def test_records_finds_the_node_that_describes_a_symbol_of_a_file(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py#judge"]))
    code, lines = records(capsys, "back-end/guards.py")
    assert code == 0
    assert lines == [
        "back-end/guards.py",
        "  docs/implementation/modules/guards.md  (describes back-end/guards.py#judge)",
    ]


def test_records_finds_the_node_that_owns_a_directory(repo, capsys):
    commit(repo, drift_graph(["back-end/"]))
    code, lines = records(capsys, "back-end/guards.py")
    assert code == 0
    assert lines == ["back-end/guards.py", "  docs/implementation/modules/guards.md  (describes back-end/)"]


def test_records_given_a_directory_asks_for_a_file_in_it_rather_than_a_false_negative(repo, capsys):
    commit(repo, drift_graph(["back-end/"]))
    for asked in ("back-end", "back-end/"):
        code, lines = records(capsys, asked)
        assert code == 0
        assert lines == ["back-end", "  a directory: give a file in it"]
    code, lines = records(capsys, ".")
    assert code == 0
    assert lines == [".", "  a directory: give a file in it"]


def test_records_given_an_untracked_directory_says_no_record_describes_it(repo, capsys):
    commit(repo, drift_graph(["back-end/"]))
    code, lines = records(capsys, "front-end/src/nothing-here")
    assert code == 0
    assert lines == ["front-end/src/nothing-here", "  no record describes it"]


def test_records_says_when_no_node_describes_a_path(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py"]))
    code, lines = records(capsys, "front-end/src/stores/market.ts")
    assert code == 0
    assert lines == ["front-end/src/stores/market.ts", "  no record describes it"]


def test_records_lists_each_path_with_every_node_that_describes_it(repo, capsys):
    files = drift_graph(["back-end/guards.py#judge", "back-end/guards.py#blocked"])
    files["docs/implementation/modules/more.md"] = node(
        "implementation", "module", "# More\n\n[f](../../../back-end/guards.py)\n", describes=["back-end/"]
    )
    commit(repo, files)
    code, lines = records(capsys, "back-end/guards.py", "README.md")
    assert code == 0
    assert lines == [
        "back-end/guards.py",
        "  docs/implementation/modules/guards.md  (describes back-end/guards.py#judge, back-end/guards.py#blocked)",
        "  docs/implementation/modules/more.md  (describes back-end/)",
        "README.md",
        "  no record describes it",
    ]


def test_records_reads_a_path_from_a_subfolder_of_the_checkout(repo, capsys, monkeypatch):
    commit(repo, drift_graph(["back-end/guards.py"]))
    monkeypatch.chdir(repo / "back-end")
    code, lines = records(capsys, "guards.py", "./guards.py")
    assert lines == 2 * ["back-end/guards.py", "  docs/implementation/modules/guards.md  (describes back-end/guards.py)"]


def test_records_reads_an_absolute_path_inside_the_checkout_as_the_relative_one(repo, capsys, monkeypatch):
    commit(repo, drift_graph(["back-end/guards.py"]))
    absolute = str(repo / "back-end/guards.py")
    expected = ["back-end/guards.py", "  docs/implementation/modules/guards.md  (describes back-end/guards.py)"]
    code, lines = records(capsys, absolute)
    assert lines == expected
    monkeypatch.chdir(repo / "back-end")
    code, lines = records(capsys, absolute)
    assert lines == expected


def test_records_reads_an_absolute_path_through_a_symlinked_checkout(repo, capsys, tmp_path):
    commit(repo, drift_graph(["back-end/guards.py"]))
    link = tmp_path / "link-to-checkout"
    link.symlink_to(repo)
    code, lines = records(capsys, str(link / "back-end/guards.py"))
    assert lines == ["back-end/guards.py", "  docs/implementation/modules/guards.md  (describes back-end/guards.py)"]


def test_records_with_no_path_reads_the_files_changed_against_the_base(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py"]), "base")
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n", "back-end/new.py": "x = 1\n"})
    code, lines = records(capsys, "--base", "dev")
    assert code == 0
    assert lines == [
        "back-end/guards.py",
        "  docs/implementation/modules/guards.md  (describes back-end/guards.py)",
        "back-end/new.py",
        "  no record describes it",
    ]


def test_records_with_no_path_includes_the_work_not_yet_committed(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py"]), "base")
    git(repo, "checkout", "-q", "-b", "feature")
    write(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n", "back-end/new.py": "x = 1\n"})
    code, lines = records(capsys, "--base", "dev")
    assert lines == [
        "back-end/guards.py",
        "  docs/implementation/modules/guards.md  (describes back-end/guards.py)",
        "back-end/new.py",
        "  no record describes it",
    ]


def test_records_with_no_path_and_no_change_says_so(repo, capsys):
    commit(repo, drift_graph(["back-end/guards.py"]), "base")
    git(repo, "checkout", "-q", "-b", "feature")
    code, lines = records(capsys, "--base", "dev")
    assert code == 0
    assert lines == ["no file changed against dev"]


def test_records_lists_every_entry_the_drift_check_would_warn_on(repo, capsys):
    entries = ["back-end/guards.py", "back-end/guards.py#judge", "back-end/", "front-end/src/stores/market.ts#clear"]
    commit(repo, drift_graph(entries), "base", date=BASE_DAY)
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, {"back-end/guards.py": GUARDS_PY + "\nNEW = 1\n", "back-end/new.py": "x = 1\n"})
    _, warned = errors(capsys, "drift", "--base", "dev")
    _, lines = records(capsys, "--base", "dev")
    assert len(warned) == 3
    for warning in warned:
        hit, _, rest = warning.split(": ", 1)[1].partition(" changed, and this node describes ")
        entry = rest.partition(";")[0]
        listed = lines[lines.index(hit) + 1]
        assert listed.startswith("  docs/implementation/modules/guards.md") and entry in listed
