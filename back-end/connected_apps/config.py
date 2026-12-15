"""The one variable that turns the connector on, and what is built from it.

``API_URL`` is the back end's own public origin: ``https://api.conventioner.io`` in production. It is
the authorization server's issuer, and ``<API_URL>/mcp`` is the protected resource, the exact address
an organizer pastes into Claude or ChatGPT. Unset, the connector is off, as Discord is without its
values: every route of it answers 404 with ``OFF_SENTENCE``.

Everything a client is sent is built from it - the endpoints, the issuer a code comes back under,
the resource a token is for - so a deployed one must be an ``https://`` origin, and the boot refuses
one that is not (``assert_api_url_configured``, run by ``check_public_endpoint_defenses``). A client
that followed an ``http://`` one would send an authorization code and a token in the clear. Only a
process that has asked for the local-development hatch takes ``http://`` and only on a loopback
host, with a port, since that is the address a local stack answers at.
"""
import os
from datetime import timedelta
from typing import Optional
from urllib.parse import urlsplit

from utils.deployment import INSECURE_LOCAL_DEV_VAR, insecure_local_dev

API_URL_VAR = "API_URL"

#: The answer of every route of the connector while ``API_URL`` is unset.
OFF_SENTENCE = "Connected apps are not set up on this Conventioner."

#: What a token may do. ``markets:write`` only ever with ``markets:read``, which no tool works without.
READ_SCOPE = "markets:read"
WRITE_SCOPE = "markets:write"
REFRESH_SCOPE = "offline_access"
SCOPES = (READ_SCOPE, WRITE_SCOPE, REFRESH_SCOPE)
#: The scopes the protected resource names: never ``offline_access``, which is the client's to ask.
RESOURCE_SCOPES = (READ_SCOPE, WRITE_SCOPE)

#: How long each thing lives, from its making.
REQUEST_LIFETIME = timedelta(minutes=10)
CODE_LIFETIME = timedelta(seconds=60)
ACCESS_TOKEN_LIFETIME = timedelta(hours=1)
REFRESH_TOKEN_LIFETIME = timedelta(days=30)

#: The hosts a local stack answers at, which the hatch lets be ``http://``.
_LOOPBACK_HOSTS = ("127.0.0.1", "localhost")


class ConnectedAppsConfigError(RuntimeError):
    """``API_URL`` is set and is not an origin the connector can be served from."""


def _origin(value: str) -> Optional[str]:
    """The origin ``value`` names, without a trailing slash, or ``None`` when it is not an origin
    this process may serve the connector from."""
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
    """Refuse a set ``API_URL`` that is not an origin the connector can be served from.

    Unset is not a refusal: the connector is off. Under the hatch an ``http://`` origin on
    ``127.0.0.1`` or ``localhost`` with a port is taken.

    Raises:
        ConnectedAppsConfigError: when it is set and is not an ``https://`` origin with no path.
    """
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
    """This back end's public origin, or ``None`` when connected apps are off.

    Raises:
        ConnectedAppsConfigError: when it is set and is not an origin (the boot has refused it).
    """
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
    """The protected resource, the address an organizer pastes: ``<API_URL>/mcp``."""
    base = api_url()
    return None if base is None else f"{base}/mcp"


def endpoint(path: str) -> str:
    """The address of one of this server's endpoints; only asked while the connector is on."""
    return f"{api_url()}{path}"
