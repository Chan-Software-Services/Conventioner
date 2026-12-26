from typing import Any


def normalized_email(raw: Any) -> str:
    return str(raw or "").strip().lower()
