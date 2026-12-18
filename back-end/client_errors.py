import logging
import traceback
from typing import Any, Dict, List, Tuple

from flask import Flask, Response, jsonify, request
from pydantic import ValidationError
from werkzeug.exceptions import HTTPException, RequestEntityTooLarge

import error_tracking
from host_limits import REQUEST_TOO_LARGE

logger = logging.getLogger(__name__)

INTERNAL_SERVER_ERROR = "Internal server error"

_LOGGED_VIEW_ARGS = error_tracking.NAMED_VIEW_ARGS


class ClientError(Exception):
    status = 400

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message

    def body(self) -> Dict[str, Any]:
        return {"error": self.message}


class BadRequestError(ClientError):
    status = 400


class ForbiddenError(ClientError):
    status = 403


class NotFoundError(ClientError):
    status = 404


class ConflictError(ClientError):
    status = 409


def field_named_copy(heading: str, error: ValidationError) -> str:
    problems = "; ".join(
        f"{_dotted(problem['loc'])}: {problem['msg']}" if problem["loc"] else problem["msg"]
        for problem in error.errors(include_url=False, include_context=False, include_input=False)
    )
    return f"{heading}: {problems}"


def parse_failure_detail(error: Exception) -> str:
    if not isinstance(error, ValidationError):
        return type(error).__name__
    return "; ".join(
        f"{_dotted(problem['loc'])} ({problem['type']})"
        for problem in error.errors(include_url=False, include_context=False, include_input=False)
    )


def _dotted(location: Tuple[Any, ...]) -> str:
    return ".".join(str(part) for part in location)


def answer_client_error(error: ClientError) -> Tuple[Response, int]:
    return jsonify(error.body()), error.status


def answer_too_large(_error: RequestEntityTooLarge) -> Tuple[Response, int]:
    return jsonify({"error": REQUEST_TOO_LARGE}), 413


def answer_unexpected(error: Exception) -> HTTPException | Tuple[Response, int]:
    if isinstance(error, HTTPException):
        return error
    error_tracking.report(error)
    concerning = "".join(
        f" {name}={request.view_args[name]}"
        for name in _LOGGED_VIEW_ARGS
        if request.view_args and name in request.view_args
    )
    logger.error(
        "Unexpected exception answering %s %s%s\n%s", request.method, request.endpoint, concerning,
        traceback_without_messages(error),
    )
    return jsonify({"error": INTERNAL_SERVER_ERROR}), 500


_CAUSE = "\n\nThe above exception was the direct cause of the following exception:\n\n"
_CONTEXT = "\n\nDuring handling of the above exception, another exception occurred:\n\n"


def traceback_without_messages(error: BaseException) -> str:
    parts: List[str] = []
    seen = set()
    current = error
    while True:
        seen.add(id(current))
        parts.append(_traceback_block(current))
        if current.__cause__ is not None:
            link, older = _CAUSE, current.__cause__
        elif current.__context__ is not None and not current.__suppress_context__:
            link, older = _CONTEXT, current.__context__
        else:
            break
        if id(older) in seen:
            break
        parts.append(link)
        current = older
    return "".join(reversed(parts))


def _traceback_block(error: BaseException) -> str:
    kind = type(error)
    qualified = (
        kind.__qualname__ if kind.__module__ in ("builtins", "__main__")
        else f"{kind.__module__}.{kind.__qualname__}"
    )
    if error.__traceback__ is None:
        return qualified
    frames = "".join(traceback.extract_tb(error.__traceback__).format())
    return f"Traceback (most recent call last):\n{frames}{qualified}"


def install_error_answers(app: Flask) -> None:
    app.register_error_handler(ClientError, answer_client_error)
    app.register_error_handler(RequestEntityTooLarge, answer_too_large)
    app.register_error_handler(Exception, answer_unexpected)
