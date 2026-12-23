import re

PUBLISHED_VALUES = frozenset({
    "temp_key_change_in_production",
    "your-secret-key-here-change-in-production",
    "your-strong-secret-key-here",
    "your-secret-key-here",
    "re_xxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    "your-resend-api-key",
    "6lcxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    "your-recaptcha-secret-key",
})

_PLACEHOLDER_SHAPES = (
    re.compile(r"xxxx", re.IGNORECASE),
    re.compile(r"^your[-_ ]", re.IGNORECASE),
    re.compile(r"^<.*>$"),
    re.compile(r"^\dx0{20,}[A-Za-z]{2}$"),
)


def is_published(value: str) -> bool:
    candidate = (value or "").strip()
    if not candidate:
        return False
    if candidate.lower() in PUBLISHED_VALUES:
        return True
    return any(shape.search(candidate) for shape in _PLACEHOLDER_SHAPES)


def configured_secret(value: str) -> str:
    candidate = (value or "").strip()
    if is_published(candidate):
        return ""
    return candidate
