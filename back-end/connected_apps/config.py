import os
from datetime import timedelta
from typing import Optional
from urllib.parse import urlsplit

from utils.deployment import INSECURE_LOCAL_DEV_VAR, insecure_local_dev

API_URL_VAR = "API_URL"

OFF_SENTENCE = "Connected apps are not set up on this Conventioner."

READ_SCOPE = "markets:read"
WRITE_SCOPE = "markets:write"
REFRESH_SCOPE = "offline_access"
SCOPES = (READ_SCOPE, WRITE_SCOPE, REFRESH_SCOPE)
RESOURCE_SCOPES = (READ_SCOPE, WRITE_SCOPE)

REQUEST_LIFETIME = timedelta(minutes=10)
CODE_LIFETIME = timedelta(seconds=60)
ACCESS_TOKEN_LIFETIME = timedelta(hours=1)
REFRESH_TOKEN_LIFETIME = timedelta(days=30)

_LOOPBACK_HOSTS = ("127.0.0.1", "localhost")


class ConnectedAppsConfigError(RuntimeError):
    pass


def _origin(value: str) -> Optional[str]:
    try:
        parts = urlsplit(value)
        host = parts.hostname
        port = parts.port
    except ValueError:
        return None
    if not host or parts.path not in ("", "/") or parts.query or parts.fragment:
        return None
    if parts.username is not None or parts.password is not None:
        return None
    if value.endswith(("?", "#")):
        return None
    if parts.scheme == "https":
        return value.rstrip("/") if value.endswith("/") else value
    if parts.scheme == "http" and insecure_local_dev() and host in _LOOPBACK_HOSTS and port:
        return value.rstrip("/") if value.endswith("/") else value
    return None


def _value() -> str:
    return os.getenv(API_URL_VAR, "").strip()


def assert_api_url_configured() -> None:
    value = _value()
    if value and _origin(value) is None:
        raise ConnectedAppsConfigError(
            f"{API_URL_VAR} is {value!r}, which is not an https:// origin with no path. It is the "
            f"address of this back end that connected apps are sent to and the issuer they sign in "
            f"under, so it must be an origin such as https://api.conventioner.io (or, under "
            f"{INSECURE_LOCAL_DEV_VAR}, http://127.0.0.1:<port> or http://localhost:<port>). "
            f"Unset it to leave connected apps off."
        )


def api_url() -> Optional[str]:
    value = _value()
    if not value:
        return None
    assert_api_url_configured()
    return _origin(value)


def enabled() -> bool:
    return api_url() is not None


def issuer() -> Optional[str]:
    return api_url()


def resource() -> Optional[str]:
    base = api_url()
    return None if base is None else f"{base}/mcp"


def endpoint(path: str) -> str:
    return f"{api_url()}{path}"
