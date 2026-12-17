"""pull-registry-images.sh pulls the e2e stack's registry images, retrying a failed pull, and says
when Docker Hub refused it for its limit on anonymous pulls.

The script is run for real, with a stub `docker` that logs each call and prints what the test gives
it, and with no pause between tries.
"""

import os
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "scripts" / "pull-registry-images.sh"

DOCKER = """#!/usr/bin/env bash
printf 'docker %s\\n' "$*" >> "$CALL_LOG"
printf '%s\\n' "$PULL_OUTPUT"
exit "$PULL_EXIT"
"""

ANNOTATION = "::error::Docker Hub refused a pull for its limit on anonymous pulls"


def run(tmp_path, output, exit_code):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    docker = bin_dir / "docker"
    docker.write_text(DOCKER)
    docker.chmod(0o755)
    runner_temp = tmp_path / "runner-temp"
    runner_temp.mkdir()
    log = tmp_path / "calls.log"
    log.write_text("")
    env = {
        **os.environ,
        "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
        "CALL_LOG": str(log),
        "PULL_OUTPUT": output,
        "PULL_EXIT": str(exit_code),
        "PULL_RETRY_SECONDS": "0",
        "RUNNER_TEMP": str(runner_temp),
    }
    result = subprocess.run([str(SCRIPT)], env=env, capture_output=True, text=True, timeout=60)
    return result, log.read_text().splitlines()


def test_a_pull_that_succeeds_exits_0_and_annotates_nothing(tmp_path):
    result, calls = run(tmp_path, "mongodb Pulled", 0)

    assert result.returncode == 0, result.stderr
    assert calls == ["docker compose pull mongodb mongo-express"]
    assert ANNOTATION not in result.stdout


def test_a_registry_500_with_a_layer_id_holding_429_is_not_the_limit(tmp_path):
    output = (
        "4290ab12cd34 Pulling fs layer 0B\n"
        "Error response from daemon: received unexpected HTTP status: 500 Internal Server Error"
    )

    result, calls = run(tmp_path, output, 1)

    assert result.returncode == 1
    assert calls == ["docker compose pull mongodb mongo-express"] * 6
    assert "::error::" not in result.stdout


def test_docker_hubs_refusal_for_its_limit_is_annotated(tmp_path):
    output = (
        "4290ab12cd34 Pulling fs layer 0B\n"
        "Error response from daemon: Get https://auth.docker.io/token: 429 Too Many Requests"
    )

    result, calls = run(tmp_path, output, 1)

    assert result.returncode == 1
    assert len(calls) == 6
    assert ANNOTATION in result.stdout
