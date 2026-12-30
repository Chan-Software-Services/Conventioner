import os
import shutil
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "scripts" / "lock-backend-requirements.sh"


@pytest.mark.parametrize("flag", ["--help", "-h"])
def test_help_prints_the_usage_and_compiles_nothing(tmp_path, flag):
    for folder in ("scripts", "back-end", "bin"):
        (tmp_path / folder).mkdir()
    shutil.copy(SCRIPT, tmp_path / "scripts")
    (tmp_path / "back-end" / "requirements-dev.in").write_text("uv==0.0.0\n")
    (tmp_path / "back-end" / ".python-version").write_text("3.12\n")
    calls = tmp_path / "calls.log"
    for name in ("uv", "uvx"):
        stub = tmp_path / "bin" / name
        stub.write_text(f'#!/usr/bin/env bash\necho "{name} $*" >>"{calls}"\n')
        stub.chmod(0o755)

    result = subprocess.run(
        [str(tmp_path / "scripts" / SCRIPT.name), flag],
        env=dict(os.environ, PATH=f"{tmp_path / 'bin'}{os.pathsep}{os.environ['PATH']}"),
        capture_output=True,
        text=True,
    )

    assert result.returncode == 0, result.stderr
    assert "Usage: scripts/lock-backend-requirements.sh [uv pip compile options]" in result.stdout
    assert not calls.exists()
