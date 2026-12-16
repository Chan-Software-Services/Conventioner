"""use-docker-hub-mirror.sh points the Docker daemon at a mirror of Docker Hub, and says so.

Docker Hub counts an anonymous pull against its runner's address, and a GitHub-hosted runner shares
that address with every other job, so a run's pull of `mongo:7` failed with a 429 more often than
not. The daemon, given a mirror, asks it for every image it pulls or builds from, Docker Hub's
images included, and asks Docker Hub itself only for what the mirror lacks.

The script is run for real, over a daemon.json of the test's own, with a stub `sudo` that runs what
it is given, and stub `systemctl` and `docker` that log every call.
"""

import json
import os
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "scripts" / "use-docker-hub-mirror.sh"

# `sudo` runs what it is given, as the runner's does without a password.
SUDO = '#!/usr/bin/env bash\nexec "$@"\n'

# `systemctl` only logs, and `docker info` answers the mirrors the daemon.json names, as the daemon
# does once restarted, unless $DAEMON_IGNORES_IT.
SYSTEMCTL = "#!/usr/bin/env bash\nprintf 'systemctl %s\\n' \"$*\" >> \"$CALL_LOG\"\n"
DOCKER = """#!/usr/bin/env bash
printf 'docker %s\\n' "$*" >> "$CALL_LOG"
[ -z "${DAEMON_IGNORES_IT:-}" ] || exit 0
jq -r '.["registry-mirrors"][]? | . + "/"' "$DAEMON_JSON"
"""


def stub(directory, name, body):
    path = directory / name
    path.write_text(body)
    path.chmod(0o755)


def run(tmp_path, daemon_json=None, *args, **extra):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir(exist_ok=True)
    stub(bin_dir, "sudo", SUDO)
    stub(bin_dir, "systemctl", SYSTEMCTL)
    stub(bin_dir, "docker", DOCKER)
    daemon = tmp_path / "daemon.json"
    if daemon_json is not None:
        daemon.write_text(json.dumps(daemon_json))
    log = tmp_path / "calls.log"
    log.write_text("")
    env = {
        **os.environ,
        "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
        "CALL_LOG": str(log),
        "DAEMON_JSON": str(daemon),
        **extra,
    }
    result = subprocess.run([str(SCRIPT), *args], env=env, capture_output=True, text=True, timeout=60)
    return result, daemon, log.read_text().splitlines()


def test_a_runner_with_no_daemon_json_gets_one_naming_the_mirror_and_restarts_docker(tmp_path):
    result, daemon, calls = run(tmp_path)

    assert result.returncode == 0, result.stderr
    assert json.loads(daemon.read_text()) == {"registry-mirrors": ["https://mirror.gcr.io"]}
    assert calls[0] == "systemctl restart docker"


def test_what_the_daemon_json_already_holds_stays(tmp_path):
    held = {"exec-opts": ["native.cgroupdriver=cgroupfs"], "registry-mirrors": ["https://other.example"]}

    result, daemon, _ = run(tmp_path, held)

    assert result.returncode == 0, result.stderr
    assert json.loads(daemon.read_text()) == {
        "exec-opts": ["native.cgroupdriver=cgroupfs"],
        "registry-mirrors": ["https://mirror.gcr.io", "https://other.example"],
    }


def test_a_second_run_adds_the_mirror_once(tmp_path):
    result, daemon, _ = run(tmp_path, {"registry-mirrors": ["https://mirror.gcr.io"]})

    assert result.returncode == 0, result.stderr
    assert json.loads(daemon.read_text()) == {"registry-mirrors": ["https://mirror.gcr.io"]}


def test_the_mirror_is_an_argument(tmp_path):
    result, daemon, _ = run(tmp_path, None, "https://mirror.example")

    assert result.returncode == 0, result.stderr
    assert json.loads(daemon.read_text()) == {"registry-mirrors": ["https://mirror.example"]}


def test_the_log_names_the_mirror_the_daemon_reports(tmp_path):
    result, _, calls = run(tmp_path)

    assert "docker info --format {{range .RegistryConfig.Mirrors}}{{.}}{{println}}{{end}}" in calls
    assert "Docker Hub images are pulled through https://mirror.gcr.io" in result.stdout


def test_a_daemon_that_does_not_report_the_mirror_fails_the_run_plainly(tmp_path):
    result, _, _ = run(tmp_path, None, DAEMON_IGNORES_IT="1")

    assert result.returncode == 1
    assert "the Docker daemon does not report https://mirror.gcr.io as a registry mirror" in result.stderr


# The stack's pull step annotates a failed pull as Docker Hub's limit only on the text Docker's error
# carries, never on a layer's id: a pull lists each layer by 12 hex digits, and one holding `429`
# made a registry 500 read as the limit.
ACTION = REPO / ".github" / "actions" / "e2e-stack" / "action.yml"


def annotates_as_the_limit(pull_output):
    script = ACTION.read_text()
    pattern = next(line for line in script.splitlines() if "grep -qiE" in line).split("'")[1]
    return subprocess.run(["grep", "-qiE", pattern], input=pull_output, text=True).returncode == 0


def test_a_layer_id_holding_429_is_not_the_limit():
    assert not annotates_as_the_limit("4290ab12cd34 Pulling fs layer 0B\nError response from daemon: 500\n")


def test_docker_hubs_refusal_is_the_limit():
    refusal = "Get https://auth.docker.io/token: 429 Too Many Requests"
    assert annotates_as_the_limit(f"4290ab12cd34 Pulling fs layer 0B\n{refusal}\n")
    assert annotates_as_the_limit("toomanyrequests: You have reached your pull rate limit")
