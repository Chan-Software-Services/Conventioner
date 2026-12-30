import hashlib
import json
import os
import platform
import re
import shutil
import socket
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "impeccable-detect.sh"

TARGETS = {
    ("Linux", "x86_64"): "linux-x64",
    ("Linux", "aarch64"): "linux-arm64",
    ("Linux", "arm64"): "linux-arm64",
    ("Darwin", "arm64"): "darwin-arm64",
    ("Darwin", "x86_64"): "darwin-x64",
}
TARGET = TARGETS.get((platform.system(), platform.machine()))

FINDING = {
    "antipattern": "low-contrast",
    "name": "Low contrast text",
    "description": "Text does not meet WCAG AA contrast requirements.",
    "severity": "warning",
    "category": "quality",
    "file": "http://127.0.0.1/login",
    "line": 0,
    "snippet": "1.9:1 (need 4.5:1)",
    "selector": "p",
}

SOURCE_FINDING = {
    "antipattern": "side-tab",
    "name": "Side-tab accent border",
    "description": "A bar down one side of a rounded box.",
    "severity": "warning",
    "category": "slop",
    "line": 7,
    "snippet": "border-left: 4px solid red",
}

FAILING_RULES = (
    "side-tab",
    "border-accent-on-rounded",
    "gradient-text",
    "radial-halo",
    "radial-spotlight-glow",
    "repeating-stripes-gradient",
    "design-system-font",
    "kicker-above-heading",
    "hero-eyebrow-chip",
    "all-caps-body",
    "nested-cards",
    "em-dash-overuse",
    "marketing-buzzword",
)
CATALOG = [{"id": rule} for rule in (*FAILING_RULES, "straggler", "overused-font", "low-contrast")]

FAKE_ENGINE = r"""#!/usr/bin/env bash
env >"$FAKE_ENGINE_ENV"
viewport="" url="" paths=()
while [ $# -gt 0 ]; do
  case "$1" in
    --list-rules) cat "$FAKE_RULES"; exit "${FAKE_RULES_EXIT:-0}" ;;
    --viewport) viewport="$2"; shift ;;
    http*) url="$1" ;;
    detect | --*) ;;
    *) paths+=("$1") ;;
  esac
  shift
done
if [ -z "$url" ]; then
  { pwd; printf '%s\n' "${paths[@]}"; } >"$FAKE_SOURCE_RECORD"
  cat "$FAKE_SOURCE_FINDINGS"
  exit "${FAKE_SOURCE_EXIT:-0}"
fi
case "${url#http://127.0.0.1:*/}@$viewport" in
  login@1280x800) cat "$FAKE_FINDINGS"; exit 2 ;;
  login@390x844) echo '[]' ;;
  reset-password-request@1280x800) echo 'no browser found' >&2; exit 1 ;;
  reset-password-request@390x844) : ;;
  dev/components@1280x800) echo 'starting chrome'; exit 2 ;;
  dev/components@390x844) echo '{"findings": []}' ;;
esac
"""

FAKE_NPM = r"""#!/usr/bin/env bash
printf '%s\n' "$@" >"$FAKE_NPM_ARGS"
prefix=""
while [ $# -gt 0 ]; do
  case "$1" in
    --prefix) prefix="$2"; shift ;;
  esac
  shift
done
mkdir -p "$prefix/node_modules/@impeccable/cli-$FAKE_TARGET/bin"
cp "$FAKE_ENGINE_SOURCE" "$prefix/node_modules/@impeccable/cli-$FAKE_TARGET/bin/impeccable"
"""

FAKE_VITE = r"""const http = require("http");
const fs = require("fs");
fs.writeFileSync(process.env.FAKE_VITE_RECORD, JSON.stringify({ argv: process.argv.slice(2), env: process.env }));
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
http.createServer((req, res) => res.end("<html></html>")).listen(port, "127.0.0.1");
"""


def pinned_digest(text, target):
    return re.search(rf"^\s+{target}\) echo ([0-9a-f]{{64}}) ;;$", text, re.MULTILINE).group(1)


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture
def repo(tmp_path):
    if TARGET is None or shutil.which("node") is None:
        pytest.skip("needs node and a platform the script pins an engine for")
    repo = tmp_path / "repo"
    (repo / "scripts").mkdir(parents=True)
    vite = repo / "front-end" / "node_modules" / "vite" / "bin" / "vite.js"
    vite.parent.mkdir(parents=True)
    vite.write_text(FAKE_VITE)
    for source in ("App.vue", "main.ts", "assets/base.css", "components/Card.vue", "__tests__/Card.spec.ts"):
        path = repo / "front-end" / "src" / source
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("")
    subprocess.run(["git", "init", "-q", str(repo)], check=True)

    stubs = tmp_path / "stubs"
    stubs.mkdir()
    npm = stubs / "npm"
    npm.write_text(FAKE_NPM)
    npm.chmod(0o755)
    engine = tmp_path / "engine"
    engine.write_text(FAKE_ENGINE)
    findings = tmp_path / "findings.json"
    findings.write_text(json.dumps([FINDING]))
    source_findings = tmp_path / "source-findings.json"
    source_findings.write_text("[]")
    rules = tmp_path / "rules.json"
    rules.write_text(json.dumps(CATALOG))
    return {
        "repo": repo,
        "engine": engine,
        "env": {
            **os.environ,
            "PATH": f"{stubs}{os.pathsep}{os.environ['PATH']}",
            "IMPECCABLE_PORT": str(free_port()),
            "FAKE_TARGET": TARGET,
            "FAKE_ENGINE_SOURCE": str(engine),
            "FAKE_ENGINE_ENV": str(tmp_path / "engine.env"),
            "FAKE_NPM_ARGS": str(tmp_path / "npm.args"),
            "FAKE_VITE_RECORD": str(tmp_path / "vite.json"),
            "FAKE_FINDINGS": str(findings),
            "FAKE_SOURCE_FINDINGS": str(source_findings),
            "FAKE_SOURCE_RECORD": str(tmp_path / "source.args"),
            "FAKE_RULES": str(rules),
        },
        "engine_env": tmp_path / "engine.env",
        "npm_args": tmp_path / "npm.args",
        "vite_record": tmp_path / "vite.json",
        "source_findings": source_findings,
        "source_record": tmp_path / "source.args",
    }


def run(repo, script_text, *args, cwd=None, summary=None):
    script = repo["repo"] / "scripts" / "impeccable-detect.sh"
    script.write_text(script_text)
    script.chmod(0o755)
    env = {k: v for k, v in repo["env"].items() if k != "GITHUB_STEP_SUMMARY"}
    if summary is not None:
        env["GITHUB_STEP_SUMMARY"] = str(summary)
    return subprocess.run(
        [str(script), *args],
        cwd=cwd or repo["repo"],
        env=env,
        capture_output=True,
        text=True,
        check=False,
        timeout=120,
    )


def with_fake_engine_pinned(repo):
    text = SCRIPT.read_text()
    fake = hashlib.sha256(repo["engine"].read_bytes()).hexdigest()
    return text.replace(pinned_digest(text, TARGET), fake)


def test_the_package_and_each_engine_are_pinned_by_an_exact_version_and_a_digest():
    text = SCRIPT.read_text()

    assert re.search(r'^IMPECCABLE_VERSION="\d+\.\d+\.\d+"$', text, re.MULTILINE)
    assert re.search(r'^ENGINE_VERSION="\d+\.\d+\.\d+"$', text, re.MULTILINE)
    digests = re.findall(r"^\s+((?:darwin|linux)-(?:arm64|x64))\) echo ([0-9a-f]+) ;;$", text, re.MULTILINE)
    assert sorted(target for target, _ in digests) == ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64"]
    assert all(len(digest) == 64 for _, digest in digests)
    assert dict(digests)["linux-x64"] == "0354725e3ddf16801514decb27d0a21d41c2451b524608065f07689cfa57c3d8"


def test_the_stack_doc_names_the_version_the_script_pins():
    version = re.search(r'^IMPECCABLE_VERSION="([^"]+)"$', SCRIPT.read_text(), re.MULTILINE).group(1)

    assert f"**Impeccable {version}**" in (ROOT / "docs" / "TECH_STACK.md").read_text()


def test_an_engine_that_is_not_the_pinned_build_is_refused_and_never_run(repo):
    result = run(repo, SCRIPT.read_text(), "--github")

    assert result.returncode == 1
    assert "::error::" in result.stdout
    assert "sha256 is not the pinned one" in result.stdout
    assert not repo["engine_env"].exists()


def test_findings_unscannable_pages_and_unreadable_output_report_and_never_fail_it(repo, tmp_path):
    out = tmp_path / "reports"
    result = run(repo, with_fake_engine_pinned(repo), "--github", "--out", str(out))

    assert result.returncode == 0, result.stdout + result.stderr
    lines = result.stdout.splitlines()

    assert "- `/login` at 1280x800: 1 findings" in lines
    assert "- `/login` at 390x844: 0 findings" in lines
    notices = [line for line in lines if line.startswith("::notice ")]
    assert notices == [
        "::notice title=Impeccable Low contrast text%2C /login at 1280x800::"
        "[low-contrast] 1.9:1 (need 4.5:1) (p)%0AText does not meet WCAG AA contrast requirements."
    ]
    assert json.loads((out / "login-1280x800.json").read_text()) == [FINDING]

    warnings = [line for line in lines if line.startswith("::warning title=Impeccable detect::")]
    assert len(warnings) == 4
    assert any("/reset-password-request at 1280x800" in w and "no browser found" in w for w in warnings)
    assert "- `/reset-password-request` at 1280x800: not scanned (exit 1)" in lines
    assert "- `/reset-password-request` at 390x844: not scanned (no list of findings)" in lines
    assert "- `/dev/components` at 1280x800: not scanned (no list of findings)" in lines
    assert "- `/dev/components` at 390x844: not scanned (no list of findings)" in lines
    assert any(line.endswith(": 1 findings, 4 scans not made") for line in lines)

    engine_env = dict(
        line.split("=", 1) for line in repo["engine_env"].read_text().splitlines() if "=" in line
    )
    for switch in ("IMPECCABLE_OFFLINE", "IMPECCABLE_NO_TELEMETRY", "IMPECCABLE_NO_UPDATE_CHECK", "DO_NOT_TRACK"):
        assert engine_env[switch] == "1"
    assert not Path(engine_env["HOME"]).exists()

    npm_args = repo["npm_args"].read_text().splitlines()
    assert "--ignore-scripts" in npm_args
    assert "--no-package-lock" in npm_args

    vite = json.loads(repo["vite_record"].read_text())
    assert vite["argv"][vite["argv"].index("--host") + 1] == "127.0.0.1"
    assert vite["argv"][vite["argv"].index("--port") + 1] == repo["env"]["IMPECCABLE_PORT"]
    assert "--strictPort" in vite["argv"]
    assert vite["env"]["DEV_SERVER_CACHE_DIR"] == "node_modules/.vite-impeccable"
    assert "--bypass-lock" not in vite["argv"]

    after = run(repo, SCRIPT.read_text(), "--judge", str(out))

    assert after.returncode == 0, after.stdout + after.stderr
    assert after.stdout.splitlines() == ["Impeccable detect, the rules that fail: 0 findings"]


def test_the_source_is_scanned_from_the_repository_root_without_its_tests(repo):
    result = run(repo, with_fake_engine_pinned(repo), cwd=repo["repo"] / "front-end")

    assert result.returncode == 0, result.stdout + result.stderr
    cwd, *targets = repo["source_record"].read_text().splitlines()
    assert Path(cwd) == repo["repo"]
    assert targets == [
        "front-end/src/App.vue",
        "front-end/src/assets",
        "front-end/src/components",
        "front-end/src/main.ts",
    ]


def test_a_source_finding_is_counted_and_annotated_on_its_file_and_line(repo, tmp_path):
    finding = {**SOURCE_FINDING, "file": str(repo["repo"] / "front-end" / "src" / "components" / "Card.vue")}
    repo["source_findings"].write_text(json.dumps([finding]))
    repo["env"]["FAKE_SOURCE_EXIT"] = "2"
    out = tmp_path / "reports"

    result = run(repo, with_fake_engine_pinned(repo), "--github", "--out", str(out))

    assert result.returncode == 0, result.stdout + result.stderr
    lines = result.stdout.splitlines()
    assert (
        "::notice file=front-end/src/components/Card.vue,line=7,title=Impeccable Side-tab accent border%2C source::"
        "[side-tab] border-left: 4px solid red%0AA bar down one side of a rounded box."
    ) in lines
    assert lines.index("- `front-end/src`, source: 1 findings") < lines.index("- `/login` at 1280x800: 1 findings")
    assert any(line.endswith(": 2 findings, 4 scans not made") for line in lines)
    assert json.loads((out / "src.json").read_text()) == [finding]
    assert json.loads((out / "rules.json").read_text()) == CATALOG

    after = run(repo, SCRIPT.read_text(), "--judge", str(out))

    assert after.returncode == 1, after.stdout + after.stderr
    assert after.stdout.splitlines() == [
        "front-end/src/components/Card.vue:7: [side-tab] border-left: 4px solid red",
        "Impeccable detect, the rules that fail: 1 findings",
    ]


@pytest.mark.parametrize(
    ("status", "output", "reason"),
    [("1", "[]", "exit 1"), ("2", '{"findings": []}', "no list of findings")],
)
def test_an_unreadable_source_scan_is_warned_fails_no_report_and_fails_the_judge(repo, tmp_path, status, output, reason):
    repo["source_findings"].write_text(output)
    repo["env"]["FAKE_SOURCE_EXIT"] = status
    out = tmp_path / "reports"

    result = run(repo, with_fake_engine_pinned(repo), "--github", "--out", str(out))

    assert result.returncode == 0, result.stdout + result.stderr
    lines = result.stdout.splitlines()
    assert f"- `front-end/src`, source: not scanned ({reason})" in lines
    assert any(
        line.startswith("::warning title=Impeccable detect::front-end/src, source could not be scanned")
        for line in lines
    )
    assert any(line.endswith(": 1 findings, 5 scans not made") for line in lines)

    after = run(repo, SCRIPT.read_text(), "--judge", str(out))

    assert after.returncode == 1, after.stdout + after.stderr
    assert after.stdout.startswith("src.json is missing or not a list of findings: ")


def test_an_unreadable_rule_list_is_warned_and_never_fails_the_report(repo):
    repo["env"]["FAKE_RULES_EXIT"] = "1"

    result = run(repo, with_fake_engine_pinned(repo), "--github")

    assert result.returncode == 0, result.stdout + result.stderr
    assert "::warning title=Impeccable detect::the engine's rules could not be listed" in result.stdout


def test_a_scan_by_hand_loads_nothing_off_host_whatever_the_callers_environment_holds(repo):
    repo["env"]["VITE_TURNSTILE_SITE_KEY"] = "1x00000000000000000000AA"
    repo["env"]["VITE_SENTRY_DSN"] = "https://key@sentry.invalid/1"

    result = run(repo, with_fake_engine_pinned(repo))

    assert result.returncode == 0, result.stdout + result.stderr
    vite_env = json.loads(repo["vite_record"].read_text())["env"]
    assert vite_env["VITE_TURNSTILE_SITE_KEY"] == ""
    assert vite_env["VITE_SENTRY_DSN"] == ""


def test_without_github_it_writes_no_annotation(repo):
    result = run(repo, with_fake_engine_pinned(repo))

    assert result.returncode == 0, result.stdout + result.stderr
    assert "::notice" not in result.stdout


def test_a_relative_out_is_read_from_the_callers_directory(repo):
    result = run(repo, with_fake_engine_pinned(repo), "--out", "reports", cwd=repo["repo"] / "front-end")

    assert result.returncode == 0, result.stdout + result.stderr
    assert (repo["repo"] / "front-end" / "reports" / "login-1280x800.json").exists()
    assert not (repo["repo"] / "reports").exists()


def test_an_unknown_argument_is_refused_before_anything_installs():
    result = subprocess.run([str(SCRIPT), "--no-such-flag"], capture_output=True, text=True, check=False)

    assert result.returncode == 64
    assert "usage: scripts/impeccable-detect.sh" in result.stderr


@pytest.mark.parametrize("flag", ["--help", "-h"])
def test_help_prints_the_usage_and_options_before_anything_installs(repo, flag):
    result = run(repo, SCRIPT.read_text(), "--out", "a", flag)

    assert result.returncode == 0, result.stdout + result.stderr
    assert "scripts/impeccable-detect.sh [--github] [--out <directory>]" in result.stdout
    assert "scripts/impeccable-detect.sh [--github] --judge <directory>" in result.stdout
    assert not (repo["repo"] / "a").exists()
    assert not repo["npm_args"].exists()


@pytest.mark.parametrize("args", [("--out", "a", "--judge", "b"), ("--judge", "b", "--out", "a")])
def test_a_report_and_a_judge_in_one_run_are_refused(repo, args):
    result = run(repo, SCRIPT.read_text(), *args)

    assert result.returncode == 64, result.stdout + result.stderr
    assert "usage: scripts/impeccable-detect.sh" in result.stderr
    assert not (repo["repo"] / "a").exists()
    assert not repo["npm_args"].exists()


def scans(tmp_path, repo, source=(), pages=None):
    out = tmp_path / "scans"
    out.mkdir()
    (out / "rules.json").write_text(json.dumps(CATALOG))
    card = str(repo["repo"] / "front-end" / "src" / "components" / "Card.vue")
    (out / "src.json").write_text(json.dumps([{**finding, "file": card} for finding in source]))
    for name, findings in (pages or {}).items():
        (out / f"{name}.json").write_text(json.dumps(findings))
    return out


def judged(repo, out, *args):
    return run(repo, SCRIPT.read_text(), "--judge", str(out), *args)


def test_a_failing_rules_source_finding_fails_the_judge_on_its_file_and_line(repo, tmp_path):
    out = scans(tmp_path, repo, source=[SOURCE_FINDING])

    result = judged(repo, out, "--github")

    assert result.returncode == 1, result.stdout + result.stderr
    lines = result.stdout.splitlines()
    assert (
        "::error file=front-end/src/components/Card.vue,line=7,title=Impeccable Side-tab accent border%2C source::"
        "[side-tab] border-left: 4px solid red%0AA bar down one side of a rounded box."
    ) in lines
    assert lines[-1] == "Impeccable detect, the rules that fail: 1 findings"
    assert not repo["npm_args"].exists()
    assert not repo["vite_record"].exists()


def of_rule(rule, **more):
    return {**FINDING, "antipattern": rule, **more}


HEADING = "Impeccable detect, the rules that fail"


@pytest.mark.parametrize("rule", FAILING_RULES)
def test_each_failing_rule_fails_the_judge_on_a_page_advisory_or_not(repo, tmp_path, rule):
    out = scans(tmp_path, repo, pages={"dev-components-390x844": [of_rule(rule, severity="advisory")]})

    result = judged(repo, out, "--github")

    assert result.returncode == 1, result.stdout + result.stderr
    errors = [line for line in result.stdout.splitlines() if line.startswith("::error ")]
    assert len(errors) == 1, result.stdout
    assert f"/dev/components at 390x844::[{rule}] " in errors[0]
    assert "file=" not in errors[0]


def test_advisory_findings_of_the_rules_left_in_the_report_pass_the_judge(repo, tmp_path):
    left = [of_rule("straggler", severity="advisory"), of_rule("overused-font", severity="warning")]
    out = scans(tmp_path, repo, source=left, pages={"login-1280x800": left})

    result = judged(repo, out, "--github")

    assert result.returncode == 0, result.stdout + result.stderr
    assert result.stdout.splitlines() == [f"{HEADING}: 0 findings"]


@pytest.mark.parametrize("src", [None, "not JSON", '{"oops": 1}', "[null]"])
def test_a_source_scan_that_was_not_made_fails_the_judge(repo, tmp_path, src):
    out = scans(tmp_path, repo)
    (out / "src.json").unlink()
    if src is not None:
        (out / "src.json").write_text(src)

    result = judged(repo, out, "--github")

    assert result.returncode == 1, result.stdout + result.stderr
    assert "::error title=Impeccable not judged::src.json is missing or not a list of findings: " in result.stdout
    assert result.stdout.splitlines()[-1] == f"{HEADING}: 0 findings"


@pytest.mark.parametrize("rule", FAILING_RULES)
def test_a_rule_list_without_a_failing_rule_fails_the_judge(repo, tmp_path, rule):
    out = scans(tmp_path, repo)
    (out / "rules.json").write_text(json.dumps([entry for entry in CATALOG if entry["id"] != rule]))

    result = judged(repo, out, "--github")

    assert result.returncode == 1, result.stdout + result.stderr
    assert f"::error title=Impeccable not judged::rules.json lists no rule {rule}: " in result.stdout


@pytest.mark.parametrize("rules", [None, "not JSON", "{}"])
def test_a_missing_rule_list_fails_the_judge(repo, tmp_path, rules):
    out = scans(tmp_path, repo)
    (out / "rules.json").unlink()
    if rules is not None:
        (out / "rules.json").write_text(rules)

    result = judged(repo, out, "--github")

    assert result.returncode == 1, result.stdout + result.stderr
    assert "::error title=Impeccable not judged::rules.json is missing or not a list of rules: " in result.stdout


@pytest.mark.parametrize("page", [None, "", "{}"])
def test_a_page_that_was_not_scanned_is_passed_over(repo, tmp_path, page):
    out = scans(tmp_path, repo, pages={"login-390x844": []})
    if page is not None:
        (out / "login-1280x800.json").write_text(page)

    result = judged(repo, out, "--github")

    assert result.returncode == 0, result.stdout + result.stderr
    assert result.stdout.splitlines() == [f"{HEADING}: 0 findings"]


def test_the_judge_reads_a_directory_named_from_where_it_runs(repo, tmp_path):
    out = scans(tmp_path, repo, source=[SOURCE_FINDING])
    inside = repo["repo"] / "front-end"

    result = run(repo, SCRIPT.read_text(), "--judge", os.path.relpath(out, inside), cwd=inside)

    assert result.returncode == 1, result.stdout + result.stderr
    assert result.stdout.splitlines() == [
        "front-end/src/components/Card.vue:7: [side-tab] border-left: 4px solid red",
        f"{HEADING}: 1 findings",
    ]


def test_a_report_that_stops_early_leaves_the_judge_no_scan_of_an_earlier_run(repo, tmp_path):
    out = scans(tmp_path, repo, pages={"login-1280x800": [of_rule("side-tab")]})
    (out / "notes.json").write_text("{}")

    stopped = run(repo, SCRIPT.read_text(), "--out", str(out))
    after = judged(repo, out)

    assert stopped.returncode == 1, stopped.stdout + stopped.stderr
    assert after.returncode == 1, after.stdout + after.stderr
    catalog, source, total = after.stdout.splitlines()
    assert catalog.startswith("rules.json is missing or not a list of rules: ")
    assert source.startswith("src.json is missing or not a list of findings: ")
    assert total == f"{HEADING}: 0 findings"
    assert (out / "notes.json").exists()


def test_the_judge_without_a_directory_is_refused(repo):
    result = run(repo, SCRIPT.read_text(), "--judge")

    assert result.returncode != 0
    assert "--judge needs a directory" in result.stderr
    assert not repo["npm_args"].exists()


@pytest.mark.parametrize(
    ("source", "listed"),
    [
        ([], "none"),
        ([SOURCE_FINDING], "- front-end/src/components/Card.vue:7: `[side-tab] border-left: 4px solid red`"),
    ],
)
def test_the_judge_writes_its_own_summary_section(repo, tmp_path, source, listed):
    out = scans(tmp_path, repo, source=source)
    summary = tmp_path / "summary.md"

    run(repo, SCRIPT.read_text(), "--judge", str(out), summary=summary)

    assert summary.read_text() == f"### {HEADING}\n\n{listed}\n\n"


def test_the_summary_says_why_nothing_could_be_judged(repo, tmp_path):
    out = scans(tmp_path, repo)
    (out / "src.json").unlink()
    summary = tmp_path / "summary.md"

    run(repo, SCRIPT.read_text(), "--judge", str(out), summary=summary)

    lines = summary.read_text().splitlines()
    assert "none" not in lines
    assert any(line.startswith("- src.json is missing or not a list of findings: ") for line in lines)
