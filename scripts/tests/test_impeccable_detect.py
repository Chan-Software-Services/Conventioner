"""scripts/impeccable-detect.sh, the report-only run of Impeccable's `detect` CLI that CI's
`impeccable-detect` job and a person run: what it pins, what it refuses to run unpinned and what it
keeps off the network. Read as text, since a real run installs a package and drives a browser (the
job does, on every pull request); only the argument check runs.
"""
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "impeccable-detect.sh"


def script():
    return SCRIPT.read_text()


def test_the_package_and_each_engine_are_pinned_by_an_exact_version_and_a_digest():
    text = script()

    # An exact version, never a range or a tag, which would move the scanned code under a pull request.
    assert re.search(r'^IMPECCABLE_VERSION="\d+\.\d+\.\d+"$', text, re.MULTILINE)
    assert re.search(r'^ENGINE_VERSION="\d+\.\d+\.\d+"$', text, re.MULTILINE)
    assert "@latest" not in text
    digests = re.findall(r"^\s+\[((?:darwin|linux)-(?:arm64|x64))\]=([0-9a-f]+)$", text, re.MULTILINE)
    assert sorted(target for target, _ in digests) == ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64"]
    assert all(len(digest) == 64 for _, digest in digests)
    # CI's runner is linux-x64, the one digest this task's evidence was taken for.
    assert dict(digests)["linux-x64"] == "0354725e3ddf16801514decb27d0a21d41c2451b524608065f07689cfa57c3d8"


def test_the_stack_doc_names_the_version_the_script_pins():
    version = re.search(r'^IMPECCABLE_VERSION="([^"]+)"$', script(), re.MULTILINE).group(1)

    assert f"**Impeccable {version}**" in (ROOT / "docs" / "TECH_STACK.md").read_text()


def test_it_installs_without_lifecycle_scripts_and_runs_the_engine_only_after_its_digest_matches():
    text = script()

    install = next(line for line in text.splitlines() if line.startswith("npm install"))
    assert "--ignore-scripts" in install
    assert "--no-package-lock" in install
    assert text.index('if [ "$actual" != "${ENGINE_SHA256[$target]}" ]') < text.index('"$engine" detect')
    # The engine is run by its own path, so the launcher's download fallback is never reached.
    assert text.count('"$engine" detect') == 2
    assert "npx impeccable" not in text


def test_it_turns_off_every_network_switch_the_engine_has_and_scans_only_the_loopback_dev_server():
    text = script()

    for switch in (
        "IMPECCABLE_OFFLINE=1",
        "IMPECCABLE_NO_TELEMETRY=1",
        "IMPECCABLE_NO_UPDATE_CHECK=1",
        "DO_NOT_TRACK=1",
    ):
        assert f"export {switch}" in text
    assert "--host 127.0.0.1" in text
    assert 'url="http://127.0.0.1:$PORT$page"' in text
    assert "https://" not in re.sub(r"^#.*$", "", text, flags=re.MULTILINE)


def test_a_finding_never_fails_it_but_an_unreadable_scan_warns_and_is_counted():
    text = script()

    # Exit 2 is the engine's "findings"; any other non-zero status is a scan not made, a warning.
    assert '[ "$status" -ne 0 ] && [ "$status" -ne 2 ]' in text
    assert "::warning title=Impeccable detect::" in text
    assert text.rstrip().endswith("fi")
    assert 'exit "$' not in text.split('echo "Impeccable detect')[-1]


def test_an_unknown_argument_is_refused_before_anything_installs():
    result = subprocess.run([str(SCRIPT), "--no-such-flag"], capture_output=True, text=True, check=False)

    assert result.returncode == 64
    assert "usage: scripts/impeccable-detect.sh" in result.stderr
