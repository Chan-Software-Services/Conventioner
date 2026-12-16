"""scripts/impeccable-detect.sh, the report-only run of Impeccable's `detect` CLI that CI's
`impeccable-detect` job and a person run.

Its pin table is read as text: the exact versions and the digests are the script's owned contract,
which a person bumps by hand. Everything else runs the script, in a throwaway repository, with a stub
`npm` on PATH that installs a fake engine and a stub Vite that answers on 127.0.0.1, so what it
refuses, what it reports and what never fails it are seen from its exit code and its output.
"""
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

# What the fake engine does for each page and width: exit 2 with a finding, a clean page, a page it
# could not scan, and the outputs that are not a list of findings.
FAKE_ENGINE = r"""#!/usr/bin/env bash
env >"$FAKE_ENGINE_ENV"
viewport="" url=""
while [ $# -gt 0 ]; do
  case "$1" in
    --viewport) viewport="$2"; shift ;;
    http*) url="$1" ;;
  esac
  shift
done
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
        },
        "engine_env": tmp_path / "engine.env",
        "npm_args": tmp_path / "npm.args",
        "vite_record": tmp_path / "vite.json",
    }


def run(repo, script_text, *args, cwd=None):
    script = repo["repo"] / "scripts" / "impeccable-detect.sh"
    script.write_text(script_text)
    script.chmod(0o755)
    env = {k: v for k, v in repo["env"].items() if k != "GITHUB_STEP_SUMMARY"}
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

    # An exact version, never a range or a tag, which would move the scanned code under a pull request.
    assert re.search(r'^IMPECCABLE_VERSION="\d+\.\d+\.\d+"$', text, re.MULTILINE)
    assert re.search(r'^ENGINE_VERSION="\d+\.\d+\.\d+"$', text, re.MULTILINE)
    digests = re.findall(r"^\s+((?:darwin|linux)-(?:arm64|x64))\) echo ([0-9a-f]+) ;;$", text, re.MULTILINE)
    assert sorted(target for target, _ in digests) == ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64"]
    assert all(len(digest) == 64 for _, digest in digests)
    # CI's runner is linux-x64, the one digest this task's evidence was taken for.
    assert dict(digests)["linux-x64"] == "0354725e3ddf16801514decb27d0a21d41c2451b524608065f07689cfa57c3d8"


def test_the_digests_are_not_an_associative_array_which_macos_bash_3_does_not_have():
    # /bin/bash on a Mac is 3.2, where `declare -A` stops the script under `set -e` before its first
    # argument check; the digest is chosen by a `case`, as the target is.
    assert not re.search(r"^\s*(declare|local|typeset)\s+-[a-zA-Z]*A", SCRIPT.read_text(), re.MULTILINE)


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

    # Exit 2 with a finding: counted, and annotated from the JSON the artifact keeps.
    assert "- `/login` at 1280x800: 1 findings" in lines
    assert "- `/login` at 390x844: 0 findings" in lines
    notices = [line for line in lines if line.startswith("::notice ")]
    assert notices == [
        "::notice title=Impeccable Low contrast text%2C /login at 1280x800::"
        "[low-contrast] 1.9:1 (need 4.5:1) (p)%0AText does not meet WCAG AA contrast requirements."
    ]
    assert json.loads((out / "login-1280x800.json").read_text()) == [FINDING]

    # Exit 1, empty output, output that is not JSON and JSON that is not a list: each a warning.
    warnings = [line for line in lines if line.startswith("::warning title=Impeccable detect::")]
    assert len(warnings) == 4
    assert any("/reset-password-request at 1280x800" in w and "no browser found" in w for w in warnings)
    assert "- `/reset-password-request` at 1280x800: not scanned (exit 1)" in lines
    assert "- `/reset-password-request` at 390x844: not scanned (no list of findings)" in lines
    assert "- `/dev/components` at 1280x800: not scanned (no list of findings)" in lines
    assert "- `/dev/components` at 390x844: not scanned (no list of findings)" in lines
    assert any(line.endswith(": 1 findings, 4 scans not made") for line in lines)

    # The engine ran with every network switch off and its home in the temporary directory.
    engine_env = dict(
        line.split("=", 1) for line in repo["engine_env"].read_text().splitlines() if "=" in line
    )
    for switch in ("IMPECCABLE_OFFLINE", "IMPECCABLE_NO_TELEMETRY", "IMPECCABLE_NO_UPDATE_CHECK", "DO_NOT_TRACK"):
        assert engine_env[switch] == "1"
    assert not Path(engine_env["HOME"]).exists()

    # Nothing runs before the digest check: the install keeps lifecycle scripts off and takes no
    # lock file, so the launcher's and the engine package's scripts never run.
    npm_args = repo["npm_args"].read_text().splitlines()
    assert "--ignore-scripts" in npm_args
    assert "--no-package-lock" in npm_args

    # The dev server listens on loopback alone, on the port it was given and no other.
    vite = json.loads(repo["vite_record"].read_text())
    assert vite["argv"][vite["argv"].index("--host") + 1] == "127.0.0.1"
    assert vite["argv"][vite["argv"].index("--port") + 1] == repo["env"]["IMPECCABLE_PORT"]
    assert "--strictPort" in vite["argv"]


def test_a_scan_by_hand_loads_nothing_off_host_whatever_the_callers_environment_holds(repo):
    # Vite reads front-end/.env, which invites a Turnstile site key (a script from Cloudflare on
    # /login) and may hold an error tracker's DSN; a variable of the process wins over the file, so
    # the script sets each blank for the dev server.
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
