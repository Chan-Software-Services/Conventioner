import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import utils.env_file as env_file_mod
from utils.env_file import BACK_END_DIR, DEFAULT_ENV_FILE, load_env_file

VAR = "A_VARIABLE_FOR_THIS_TEST"


def test_the_file_the_back_end_reads_is_the_one_startup_md_names():
    assert DEFAULT_ENV_FILE == BACK_END_DIR / ".env"
    assert (BACK_END_DIR / ".env.example").is_file()


def test_a_variable_in_the_file_reaches_the_process(monkeypatch, tmp_path):
    monkeypatch.delenv(VAR, raising=False)
    env_file = tmp_path / ".env"
    env_file.write_text(f"{VAR}=from-the-file\n")

    load_env_file(env_file)

    assert os.environ[VAR] == "from-the-file"


def test_the_real_environment_wins(monkeypatch, tmp_path):
    monkeypatch.setenv(VAR, "from-the-environment")
    env_file = tmp_path / ".env"
    env_file.write_text(f"{VAR}=from-the-file\n")

    load_env_file(env_file)

    assert os.environ[VAR] == "from-the-environment"


def test_a_missing_file_is_not_an_error(tmp_path):
    load_env_file(tmp_path / "nothing-here")


def test_this_suite_reads_no_env_file_at_all():
    assert not env_file_mod.ENV_FILE.exists()


def test_the_path_it_loads_is_the_one_env_file_names_when_it_is_called(monkeypatch, tmp_path):
    monkeypatch.delenv(VAR, raising=False)
    env_file = tmp_path / ".env"
    env_file.write_text(f"{VAR}=from-the-file\n")
    monkeypatch.setattr(env_file_mod, "ENV_FILE", env_file)

    load_env_file()

    assert os.environ[VAR] == "from-the-file"
