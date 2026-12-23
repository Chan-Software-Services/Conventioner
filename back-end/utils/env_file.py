from pathlib import Path
from typing import Optional

from dotenv import load_dotenv

BACK_END_DIR = Path(__file__).resolve().parent.parent

DEFAULT_ENV_FILE = BACK_END_DIR / ".env"

ENV_FILE = DEFAULT_ENV_FILE


def load_env_file(path: Optional[Path] = None) -> None:
    load_dotenv(path or ENV_FILE, override=False)
