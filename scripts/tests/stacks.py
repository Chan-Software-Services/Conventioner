import os
import shutil
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
SEED = REPO / "scripts" / "seed_fixture.sh"

STACK_PREFIXES = ("COMPOSE_", "TH_", "TEAM_")
STACK_NAMES = {"CI", "BACKEND_URL", "FRONTEND_PORT", "FRONTEND_URL", "DISABLE_EMAIL", "DISABLE_CAPTCHA"}


def slot_path(root, number):
    return root / ".treehouse" / "Conventioner-abc123" / str(number) / "Conventioner"


def compose_available():
    if shutil.which("docker") is None:
        return False
    return subprocess.run(["docker", "compose", "version"], capture_output=True).returncode == 0


def clean_env(**extra):
    env = {k: v for k, v in os.environ.items() if not k.startswith(STACK_PREFIXES) and k not in STACK_NAMES}
    env.update(extra)
    return env


SEED_STUB = """#!/usr/bin/env bash
printf '%s %s\\n' "$(basename "$0")" "$*" >> "$CALL_LOG"
case "$(basename "$0")" in
  sleep) ;;
  curl) case " $* " in *" -w "*) [ -n "${BACKEND_SILENT:-}" ] && echo 000 || echo 200 ;; *) echo '{}' ;; esac ;;
  *) case " $* " in *" ps "*) [ -n "${STACK_STOPPED:-}" ] || echo backend ;; esac ;;
esac
exit 0
"""


def run_seed(checkout, tmp_path, *args, script=SEED, **env):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir(exist_ok=True)
    for name in ("docker", "curl", "sleep"):
        (bin_dir / name).write_text(SEED_STUB)
        (bin_dir / name).chmod(0o755)
    scripts = checkout / "scripts"
    scripts.mkdir(parents=True, exist_ok=True)
    shutil.copy(script, scripts)
    shutil.copytree(REPO / "scripts" / "lib", scripts / "lib", dirs_exist_ok=True)
    (scripts / "th-compose.sh").write_text(SEED_STUB)
    (scripts / "th-compose.sh").chmod(0o755)
    log = tmp_path / "calls.log"
    log.write_text("")
    result = subprocess.run(
        [str(scripts / script.name), *args],
        env=clean_env(PATH=f"{bin_dir}:{os.environ['PATH']}", CALL_LOG=str(log), **env),
        capture_output=True,
        text=True,
    )
    return result, log.read_text().splitlines()
