from dataclasses import dataclass
from typing import Any, Dict, Optional

import history as History
from connected_apps import config

CONNECTED_APP_KEY = "conventioner.connected_app"

_app = None


def bind(app) -> None:
    global _app
    _app = app


@dataclass(frozen=True)
class Answer:
    status: int
    body: Dict[str, Any]

    def sentence(self) -> str:
        error = self.body.get("error") if isinstance(self.body, dict) else None
        return error if isinstance(error, str) and error else "The request was refused."


class Asker:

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
            with _app.app_context():
                response = client.open(
                    path, method=method, json=body, base_url=config.api_url(),
                    environ_overrides={CONNECTED_APP_KEY: self._connection})
        finally:
            History.connected_app.set(None)
        parsed = response.get_json(silent=True)
        return Answer(response.status_code, parsed if isinstance(parsed, dict) else {})
