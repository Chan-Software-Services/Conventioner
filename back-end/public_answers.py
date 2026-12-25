import re
import unicodedata
from typing import Any, Optional
from urllib.parse import unquote, urlsplit

NAME_LIMIT = 80
WEBSITE_LIMIT = 200
HANDLE_LIMIT = 30

_AT_GAP = 3
_LOCAL_END = re.compile(r"[^\s@<>()\[\]/?#&=:,;\"']")
_DOMAIN_AFTER_AT = re.compile(
    rf"\s{{0,{_AT_GAP}}}(?:\[[^\]\s]{{1,255}}\]|[\w-]{{1,63}}(?:\.[\w-]{{1,63}}){{1,16}})")
_INSTAGRAM_PAGES = frozenset(
    {"p", "reel", "reels", "explore", "stories", "accounts", "direct", "tv", "about", "legal"})
_WHITESPACE = re.compile(r"\s+")
_NAME_SPACE = re.compile(r"[\s\u115f\u1160\u2800\u3164\uffa0]+")
_NEVER_DRAWN = frozenset(map(chr, (0x2065, *range(0xfff0, 0xfffd), *range(0xe0000, 0xe1000))))
_INKLESS_CATEGORIES = frozenset({"Cc", "Cf", "Mn", "Mc", "Me"})
_BARE_DOMAIN = re.compile(r"^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(/\S*)?$")
_HOST = re.compile(r"^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$")
_HANDLE = re.compile(rf"^(?=[._]*[A-Za-z0-9])[A-Za-z0-9._]{{1,{HANDLE_LIMIT}}}$")
_INSTAGRAM_ADDRESS = re.compile(
    r"^(?:https?://)?(?:www\.)?instagram\.com/([^/?#\s]+)/?(?:\?\S*)?$", re.IGNORECASE)


def _without_what_shows_nothing(text: str) -> str:
    unseen = {
        ord(char): None for char in set(text) if not char.isspace() and _shows_nothing(char)
    }
    return _NAME_SPACE.sub(" ", text.translate(unseen)) if unseen else text


def _has_email(text: str) -> bool:
    text = unicodedata.normalize("NFKC", text)
    if "@" not in text:
        return False
    seen = _without_what_shows_nothing(text)
    return _spells_an_address(text) or (seen != text and _spells_an_address(seen))


def _spells_an_address(text: str) -> bool:
    at = text.find("@")
    while at != -1:
        before = text[max(0, at - _AT_GAP - 1):at].rstrip()
        if before and _LOCAL_END.match(before[-1]) and _DOMAIN_AFTER_AT.match(text, at + 1):
            return True
        at = text.find("@", at + 1)
    return False


def _drawn(char: str) -> bool:
    return char == "\u200d" or unicodedata.category(char) not in ("Cc", "Cf")


def _shows_nothing(char: str) -> bool:
    return (
        char == " " or char in _NEVER_DRAWN
        or unicodedata.category(char) in _INKLESS_CATEGORIES)


def _text(raw: Any) -> Optional[str]:
    if not isinstance(raw, str):
        return None
    text = raw.strip()
    return text or None


def public_name(raw: Any) -> Optional[str]:
    text = _text(raw)
    if text is None:
        return None
    text = "".join(char for char in _NAME_SPACE.sub(" ", text) if _drawn(char))
    text = _NAME_SPACE.sub(" ", text).strip()
    if not text or _has_email(text):
        return None
    text = text[:NAME_LIMIT].strip()
    return None if all(_shows_nothing(char) for char in text) else text


def public_website(raw: Any) -> Optional[str]:
    text = _text(raw)
    if text is None or _WHITESPACE.search(text):
        return None
    if any(unicodedata.category(char) in ("Cc", "Cf") for char in text):
        return None
    if "://" not in text:
        if not _BARE_DOMAIN.match(text):
            return None
        text = f"https://{text}"
    if len(text) > WEBSITE_LIMIT:
        return None
    try:
        parts = urlsplit(text)
        host = parts.hostname
    except ValueError:
        return None
    if parts.scheme.lower() not in ("http", "https") or not host or not _HOST.match(host):
        return None
    if "@" in parts.netloc:
        return None
    if any(_has_email(unquote(part)) for part in (parts.path, parts.query, parts.fragment)):
        return None
    return text


def instagram_handle(raw: Any) -> Optional[str]:
    text = _text(raw)
    if text is None:
        return None
    address = _INSTAGRAM_ADDRESS.match(text)
    if address:
        handle = address.group(1)
    elif text.startswith("@"):
        handle = text[1:]
    else:
        handle = text
    if handle.lower() in _INSTAGRAM_PAGES:
        return None
    return handle if _HANDLE.match(handle) else None
