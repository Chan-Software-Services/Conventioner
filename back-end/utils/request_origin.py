from typing import List, Optional

from flask import jsonify, request

from utils.cors import AllowedOrigin, origin_is_allowed

REQUEST_ORIGIN_REFUSAL = "Request origin not allowed"

_METHODS_THAT_CHANGE_NOTHING = frozenset({"GET", "HEAD", "OPTIONS"})
_THE_BROWSERS_OWN = frozenset({"same-origin", "none"})


def request_origin_allowed(
    method: str,
    fetch_site: Optional[str],
    origin: Optional[str],
    origins: List[AllowedOrigin],
) -> bool:
    if method.upper() in _METHODS_THAT_CHANGE_NOTHING:
        return True
    if fetch_site is not None and fetch_site.lower() in _THE_BROWSERS_OWN:
        return True
    if origin is not None:
        return origin_is_allowed(origin, origins)
    return fetch_site is None


def install_request_origin_check(app, origins: List[AllowedOrigin]) -> None:
    @app.before_request
    def refuse_a_write_from_another_origin():
        if request_origin_allowed(
            request.method,
            request.headers.get("Sec-Fetch-Site"),
            request.headers.get("Origin"),
            origins,
        ):
            return None
        return jsonify({"error": REQUEST_ORIGIN_REFUSAL}), 403
