#!/usr/bin/env python3
"""The back end's check-only ruff gate: CI's backend job, scripts/nm-test.sh and the gate's lint.

    ruff_gate.py [--root DIR] [--update]

It runs two checks, over the Python files under DIR (back-end/ unless told), with the ruff the dev
lock pins and DIR's ruff.toml:

- `ruff check`: F401, F841, E302, E303, E305 and W293, each of whose hits fails it;
- the long lines: E501 at 100 characters, held against DIR's ruff-e501-baseline.json, which lists
  every file's long lines as their lengths, longest first. A line past 100 that the baseline does
  not list, or one longer than the baseline's, fails; so does a baseline that lists a line which has
  since been shortened or removed, so the baseline only shrinks. `--update` rewrites it from the
  files as they are, but only when each file's long lines are lengths the old baseline lists for
  that file, each as many times as it lists it, so an update can only drop entries (a line
  shortened but still past 100 is not one: break it to 100 or less); it refuses otherwise, naming
  the line, and it writes a baseline that is not there.

The baseline holds lengths, not line numbers, so moving a long line, or editing the lines around
it, never touches it. It is what makes a line past 100 a failure for new code without a rewrite of
the 900 lines already past it.

Before either it reads the `ruff==` pin in back-end/requirements-dev.in and stops, naming both
versions, when the python's own `ruff --version` is not that.

Exit status: 0 when both checks pass, 1 when either fails, 2 when ruff is missing or not the pin, or ruff itself errors.
"""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

BACK_END = Path(__file__).resolve().parents[1] / "back-end"
BASELINE = "ruff-e501-baseline.json"
LENGTH = re.compile(r"\((\d+) > \d+\)")


def ruff(root, *args):
    """ruff run in root as `python -m ruff`, the interpreter's own install."""
    try:
        return subprocess.run(
            [sys.executable, "-m", "ruff", "check", "--no-cache", *args],
            cwd=root, capture_output=True, text=True, check=False,
        )
    except OSError as err:
        sys.exit(f"ruff_gate: cannot run ruff: {err}")


def check_the_pin():
    """The message that stops the gate when this python's ruff is not the one back-end/requirements-dev.in pins."""
    pins = re.findall(r"^ruff==([0-9][0-9.]*)$", (BACK_END / "requirements-dev.in").read_text(), re.MULTILINE)
    if not pins:
        return "ruff_gate: back-end/requirements-dev.in pins no ruff"
    version = subprocess.run(
        [sys.executable, "-m", "ruff", "--version"], capture_output=True, text=True, check=False
    ).stdout.strip()
    if version != f"ruff {pins[0]}":
        return f"ruff_gate: the dev lock pins ruff {pins[0]}, but this python runs {version or 'no ruff'}"
    return None


def long_lines(root):
    """{path relative to root: [(length, row), ...]}, longest first, from E501 as the config sets it."""
    run = ruff(root, "--select", "E501", "--output-format", "json")
    if run.returncode not in (0, 1):
        print(run.stdout + run.stderr, file=sys.stderr)
        sys.exit(2)
    found = {}
    for hit in json.loads(run.stdout or "[]"):
        if hit["code"] != "E501":
            continue
        path = Path(hit["filename"]).resolve().relative_to(root.resolve()).as_posix()
        length = int(LENGTH.search(hit["message"]).group(1))
        found.setdefault(path, []).append((length, hit["location"]["row"]))
    return {path: sorted(lines, key=lambda line: (-line[0], line[1])) for path, lines in found.items()}


def read_baseline(root):
    path = root / BASELINE
    return json.loads(path.read_text()) if path.exists() else {}


def write_baseline(root, found):
    """One file to a line, so two branches that move different files merge without a conflict."""
    rows = [f"  {json.dumps(path)}: {json.dumps([length for length, _ in found[path]])}" for path in sorted(found)]
    (root / BASELINE).write_text("{\n" + ",\n".join(rows) + "\n}\n" if rows else "{}\n")


def judge(found, baseline):
    """The lines past what the baseline lists, and the baseline entries with no line left."""
    over, stale = [], []
    for path in sorted(set(found) | set(baseline)):
        lines, listed = found.get(path, []), baseline.get(path, [])
        for i, (length, row) in enumerate(lines):
            if i >= len(listed) or length > listed[i]:
                over.append(f"{path}:{row}: {length} characters, past 100")
        for i, length in enumerate(listed):
            if i >= len(lines) or lines[i][0] < length:
                stale.append(f"{path}: the baseline lists a line of {length} characters that is shorter or gone")
    return over, stale


def new_lines(found, baseline):
    """The long lines whose length the baseline does not list for their file, or lists fewer times."""
    added = []
    for path in sorted(found):
        left = list(baseline.get(path, []))
        for length, row in found[path]:
            if length in left:
                left.remove(length)
            else:
                added.append(f"{path}:{row}: {length} characters, not a length the baseline lists")
    return added


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--root", type=Path, default=BACK_END)
    parser.add_argument("--update", action="store_true", help="rewrite the E501 baseline from the files")
    args = parser.parse_args()
    root = args.root

    off_the_pin = check_the_pin()
    if off_the_pin:
        print(off_the_pin, file=sys.stderr)
        return 2
    failed = False
    check = ruff(root)
    if check.returncode not in (0, 1):
        print(check.stdout + check.stderr, file=sys.stderr)
        return 2
    if check.returncode == 1:
        print(check.stdout + check.stderr, end="")
        print("ruff_gate: ruff check failed: fix each hit above (ruff.toml says what each rule is)", file=sys.stderr)
        failed = True

    found = long_lines(root)
    if args.update:
        added = new_lines(found, read_baseline(root)) if (root / BASELINE).exists() else []
        if added:
            print("\n".join(added))
            print("ruff_gate: --update only shrinks the baseline; break those lines instead", file=sys.stderr)
            return 1
        write_baseline(root, found)
        print(f"ruff_gate: wrote {BASELINE}: {sum(map(len, found.values()))} long lines in {len(found)} files")
        return 1 if failed else 0

    over, stale = judge(found, read_baseline(root))
    for line in over:
        print(line)
    if over:
        print(
            "ruff_gate: a line past 100 characters: break it (a comment onto two lines, an argument list onto "
            "one line each, a long string onto adjacent literals); never add it to the baseline",
            file=sys.stderr,
        )
    for line in stale:
        print(line)
    if stale:
        print(
            f"ruff_gate: the baseline lists a long line that is gone: run scripts/ruff_gate.py --update and "
            f"commit {BASELINE}",
            file=sys.stderr,
        )
    if over or stale:
        failed = True
    if failed:
        return 1
    print(f"ruff_gate: OK ({sum(map(len, found.values()))} long lines, all in the baseline)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
