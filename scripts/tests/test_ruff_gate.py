"""scripts/ruff_gate.py, run as CI runs it, on a small back end of its own beside the real ruff.toml.

Each test is one change a pull request may make to the back end, and what the gate says of it: one
hit of each rule fails, a line past 100 characters fails unless the baseline lists it at that
length or longer, and the baseline only ever shrinks.
"""
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "ruff_gate.py"
LONG = "x = '" + "a" * 100 + "'\n"  # 106 characters
CLEAN = "import os\n\n\ndef f():\n    return os.getcwd()\n"


@pytest.fixture
def back_end(tmp_path):
    root = tmp_path / "back-end"
    root.mkdir()
    shutil.copy(ROOT / "back-end" / "ruff.toml", root)
    (root / "clean.py").write_text(CLEAN)
    return root


def gate(root, *args):
    result = subprocess.run(
        [sys.executable, str(SCRIPT), "--root", str(root), *args],
        capture_output=True, text=True, check=False,
    )
    return result.returncode, result.stdout + result.stderr


def baseline(root):
    return json.loads((root / "ruff-e501-baseline.json").read_text())


def test_a_clean_back_end_passes(back_end):
    code, out = gate(back_end)
    assert code == 0, out
    assert "ruff_gate: OK (0 long lines" in out


@pytest.mark.parametrize(
    ("rule", "source"),
    [
        ("F401", "import os\n"),
        ("F841", "def f():\n    unused = 1\n"),
        ("E302", "x = 1\ndef f():\n    pass\n"),
        ("E303", "x = 1\n\n\n\ny = 2\n"),
        ("E305", "def f():\n    pass\nx = 1\n"),
        ("W293", "def f():\n    '''Doc.\n    \n    More.'''\n"),
    ],
)
def test_one_hit_of_each_rule_fails(back_end, rule, source):
    (back_end / "added.py").write_text(source)
    code, out = gate(back_end)
    assert code == 1, out
    assert "added.py" in out
    assert "ruff check failed" in out


def test_a_new_long_line_fails_and_names_the_line(back_end):
    (back_end / "added.py").write_text("\n" + LONG)
    code, out = gate(back_end)
    assert code == 1
    assert "added.py:2: 106 characters, past 100" in out
    assert "break it" in out


def test_a_baselined_long_line_passes_wherever_it_sits(back_end):
    (back_end / "old.py").write_text(LONG)
    assert gate(back_end, "--update")[0] == 0
    (back_end / "old.py").write_text("\n\ny = 1\n" + LONG)  # moved down: the baseline holds lengths
    code, out = gate(back_end)
    assert code == 0, out


def test_a_longer_baselined_line_fails(back_end):
    (back_end / "old.py").write_text(LONG)
    gate(back_end, "--update")
    (back_end / "old.py").write_text(LONG.replace("a" * 100, "a" * 120))
    code, out = gate(back_end)
    assert code == 1
    assert "old.py:1: 126 characters" in out


def test_a_second_long_line_in_a_file_with_one_baselined_fails(back_end):
    (back_end / "old.py").write_text(LONG)
    gate(back_end, "--update")
    (back_end / "old.py").write_text(LONG + LONG)
    code, out = gate(back_end)
    assert code == 1
    assert "old.py:2: 106 characters" in out


def test_a_shortened_line_leaves_a_stale_baseline_that_update_shrinks(back_end):
    (back_end / "old.py").write_text(LONG)
    gate(back_end, "--update")
    (back_end / "old.py").write_text("x = 1\n")
    code, out = gate(back_end)
    assert code == 1
    assert "shorter or gone" in out
    assert "--update" in out
    assert gate(back_end, "--update")[0] == 0
    assert baseline(back_end) == {}
    assert gate(back_end)[0] == 0


def test_update_refuses_to_add_a_long_line_to_an_existing_baseline(back_end):
    gate(back_end, "--update")
    (back_end / "added.py").write_text(LONG)
    code, out = gate(back_end, "--update")
    assert code == 1
    assert "only shrinks" in out
    assert baseline(back_end) == {}


def test_the_baseline_has_one_file_to_a_line(back_end):
    (back_end / "a.py").write_text(LONG)
    (back_end / "b.py").write_text(LONG + LONG)
    gate(back_end, "--update")
    lines = (back_end / "ruff-e501-baseline.json").read_text().splitlines()
    assert lines == ["{", '  "a.py": [106],', '  "b.py": [106, 106]', "}"]


def test_the_real_back_end_passes_on_its_own_baseline():
    code, out = gate(ROOT / "back-end")
    assert code == 0, out
