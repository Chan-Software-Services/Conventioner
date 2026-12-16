"""A connected app's request to the app's own routes, made in this process (T847).

A tool never calls a service: it asks a route, as the organizer's own app would, through Werkzeug's
WSGI client, so the route's parsing, its ``@login_required``, the action table and every refusal are
the app's own, in the app's words.

The connection is put on the request as the WSGI environ key ``CONNECTED_APP_KEY``.
A client's headers arrive in the environ as ``HTTP_*`` and cannot set it, so only code in this process
can.
``app.a_request_loader`` reads it, and signs the connection's account in for that request alone, and
only for a route the tool table lists.
The request carries no cookie and no ``Origin``, and the answer's cookies are dropped.
"""
from dataclasses import dataclass
from typing import Any, Dict, Optional

import history as History
from connected_apps import config

CONNECTED_APP_KEY = "conventioner.connected_app"

_app = None


def bind(app) -> None:
    """Name the Flask app the requests are made of; ``app.py`` calls it once, at boot."""
    global _app
    _app = app


@dataclass(frozen=True)
class Answer:
    """What a route answered: its status and its JSON body (an empty dict when it had none)."""
    status: int
    body: Dict[str, Any]

    def sentence(self) -> str:
        """The route's own refusal sentence, or a plain one when it gave none."""
        error = self.body.get("error") if isinstance(self.body, dict) else None
        return error if isinstance(error, str) and error else "The request was refused."


class Asker:
    """Makes the app's requests as one connection (``store.check``'s answer)."""

    def __init__(self, connection: Dict[str, Any]):
        self._connection = connection

    def get(self, path: str) -> Answer:
        return self._ask("GET", path, None)

    def put(self, path: str, body: Dict[str, Any]) -> Answer:
        return self._ask("PUT", path, body)

    def post(self, path: str, body: Dict[str, Any]) -> Answer:
        return self._ask("POST", path, body)

    def _ask(self, method: str, path: str, body: Optional[Dict[str, Any]]) -> Answer:
        if _app is None:
            raise RuntimeError("The in-process client is not bound to the app.")
        client = _app.test_client(use_cookies=False)
        try:
            # A tool runs inside the request that called it, whose app context Flask would lend this
            # one: and with it the account an earlier request here signed in (``g``), which the
            # loader would then not be asked for again, nor set ``History.connected_app`` for.
            with _app.app_context():
                response = client.open(
                    path, method=method, json=body, base_url=config.api_url(),
                    environ_overrides={CONNECTED_APP_KEY: self._connection})
        finally:
            History.connected_app.set(None)
        parsed = response.get_json(silent=True)
        return Answer(response.status_code, parsed if isinstance(parsed, dict) else {})
