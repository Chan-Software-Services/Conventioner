import subprocess
import sys
from pathlib import Path

BACK_END = Path(__file__).resolve().parent.parent

SCRIPTS = {
    "app", "create_account", "create_test_user", "generate_market_schema", "init_database",
    "reset_database", "seed_test_markets",
}

IMPORT_EACH_FIRST = """
import importlib, sys, traceback
back_end = sys.argv[1]
kept = set(sys.modules)
failed = []
for name in sys.argv[2:]:
    for loaded in [m for m in sys.modules if m not in kept]:
        if (getattr(sys.modules[loaded], "__file__", None) or "").startswith(back_end):
            del sys.modules[loaded]
    try:
        importlib.import_module(name)
    except Exception as error:
        failed.append(f"{name}: {type(error).__name__}: {error}")
print("\\n".join(failed))
sys.exit(1 if failed else 0)
"""


def modules():
    top = [path.stem for path in BACK_END.glob("*.py") if path.stem not in SCRIPTS]
    api = [f"api.{path.stem}" for path in (BACK_END / "api").glob("*.py")
           if path.stem != "__init__"]
    return sorted(top) + sorted(api)


def test_every_module_imports_as_the_first_of_a_fresh_interpreter():
    names = modules()
    assert "organization_people" in names and "api.permissions" in names

    run = subprocess.run(
        [sys.executable, "-c", IMPORT_EACH_FIRST, str(BACK_END), *names],
        cwd=BACK_END, capture_output=True, text=True, timeout=120,
    )

    assert run.returncode == 0, f"These modules do not import first:\n{run.stdout}{run.stderr}"
