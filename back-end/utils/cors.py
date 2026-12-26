import logging
import os
import re
from typing import List, Pattern, Union

from flask_cors import CORS

from utils.deployment import (
    INSECURE_LOCAL_DEV_VAR,
    insecure_local_dev,
    warn_insecure_local_dev,
)

logger = logging.getLogger(__name__)

CORS_ALLOWED_ORIGINS_VAR = "CORS_ALLOWED_ORIGINS"

AllowedOrigin = Union[str, Pattern[str]]

LOOPBACK_ORIGINS = re.compile(r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$", re.IGNORECASE)

_ORIGIN_SYNTAX = re.compile(r"^https?://[A-Za-z0-9.\-]+(:\d+)?$")


class CorsConfigError(RuntimeError):
    pass


def allowed_origins() -> List[AllowedOrigin]:
    entries = [entry.strip() for entry in os.getenv(CORS_ALLOWED_ORIGINS_VAR, "").split(",")]
    entries = [entry for entry in entries if entry]

    if "*" in entries:
        raise CorsConfigError(
            f"{CORS_ALLOWED_ORIGINS_VAR} contains `*`. This API is served with credentials, and a "
            f"credentialed wildcard means every page the browser sends this API's cookies from "
            f"can read and write the API - markets, vendors, applications - as whoever is signed "
            f"in. List the origins that may do that, in full (`https://app.example.com`), or set "
            f"{INSECURE_LOCAL_DEV_VAR}=true to allow loopback origins on a development machine."
        )

    malformed = [entry for entry in entries if not _ORIGIN_SYNTAX.match(entry)]
    if malformed:
        raise CorsConfigError(
            f"{CORS_ALLOWED_ORIGINS_VAR} holds {malformed!r}, which are not origins. A browser "
            f"sends `Origin: scheme://host[:port]` with no trailing slash and no path, and an entry "
            f"in any other shape matches nothing - so the origin it was meant to allow is refused "
            f"at the browser instead. Write each one as, for example, `https://app.example.com`."
        )

    if entries:
        return list(entries)

    if insecure_local_dev():
        warn_insecure_local_dev(f"a configured browser origin list ({CORS_ALLOWED_ORIGINS_VAR})")
        logger.warning(
            "Allowing credentialed requests from any loopback origin (%s). Set %s to the origins "
            "this deployment's front end is served from.",
            LOOPBACK_ORIGINS.pattern, CORS_ALLOWED_ORIGINS_VAR,
        )
        return [LOOPBACK_ORIGINS]

    raise CorsConfigError(
        f"{CORS_ALLOWED_ORIGINS_VAR} is not set. It is the comma-separated list of browser origins "
        f"allowed to make credentialed requests to this API (for example "
        f"`https://app.example.com`). Without it there is nothing to check an `Origin` against, and "
        f"a policy that allows every origin while carrying the API's cookies lets every page the "
        f"browser sends them from read and write the API as whoever is signed in. "
        f"There is deliberately no default and no wildcard. Set {CORS_ALLOWED_ORIGINS_VAR}, or set "
        f"{INSECURE_LOCAL_DEV_VAR}=true if this really is a local development machine."
    )


def origin_is_allowed(origin: str, origins: List[AllowedOrigin]) -> bool:
    for allowed in origins:
        if isinstance(allowed, re.Pattern):
            if allowed.fullmatch(origin):
                return True
        elif allowed.casefold() == origin.casefold():
            return True
    return False


def install_cors(app, origins: List[AllowedOrigin]) -> None:
    CORS(app, origins=origins, supports_credentials=True)


def describe_origins(origins: List[AllowedOrigin]) -> str:
    return ", ".join(
        origin.pattern if isinstance(origin, re.Pattern) else origin for origin in origins
    )
