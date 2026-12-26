from typing import Any, Dict, Optional

from flask import request

from client_errors import BadRequestError

NO_DATA_PROVIDED = "No data provided"
NOT_AN_OBJECT = "A JSON object is required"


def json_object(*, required: bool) -> Dict[str, Any]:
    body = request.get_json(silent=True)
    if body is None:
        if required:
            raise BadRequestError(NO_DATA_PROVIDED)
        return {}
    if not isinstance(body, dict):
        raise BadRequestError(NOT_AN_OBJECT)
    if required and not body:
        raise BadRequestError(NO_DATA_PROVIDED)
    return body


def string_field(body: Any, key: str) -> Optional[str]:
    if not isinstance(body, dict):
        return None
    value = body.get(key)
    return value if isinstance(value, str) else None


def flag_field(body: Any, key: str) -> bool:
    return isinstance(body, dict) and body.get(key) is True
