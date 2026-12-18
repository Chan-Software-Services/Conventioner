import logging
import re
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlencode, urlparse

from utils.deployment import insecure_local_dev, switch_on, warn_insecure_local_dev

logger = logging.getLogger(__name__)

FAKE_VAR = "DISCORD_FAKE"
COLLECTION = "fake_discord_servers"
BOT_ID = "1565000000000000999"
CLIENT_ID = "fake-discord-client"
CLIENT_SECRET = "fake-discord-secret"
BOT_TOKEN = "fake-discord-bot-token"
CODE_PREFIX = "fake-discord-server-"

_API_PATH = re.compile(r"^/api/v\d+(?P<route>/.*)$")
_TOKEN_PATH = "/api/oauth2/token"
_GRANT_PATH = re.compile(r"^/members/(?P<member>[^/]+)/roles/(?P<role>[^/]+)$")


def on() -> bool:
    if not switch_on(FAKE_VAR):
        return False
    if not insecure_local_dev():
        return False
    warn_insecure_local_dev(f"Discord ({FAKE_VAR}: a fake answers for it)")
    return True


class Answer:
    def __init__(self, status_code: int, body: Any):
        self.status_code = status_code
        self.ok = status_code < 400
        self.headers: Dict[str, str] = {}
        self._body = body

    def json(self) -> Any:
        return self._body


def authorization_url(state: str, redirect_uri: str) -> str:
    first = _collection().find_one({}, sort=[("_id", 1)])
    code = CODE_PREFIX + (str(first.get("guildId")) if first else "none")
    return redirect_uri + "?" + urlencode({"code": code, "state": state})


def answer(method: str, url: str, params: Optional[Dict[str, Any]] = None,
           data: Optional[Dict[str, Any]] = None, **_ignored: Any) -> Answer:
    path = urlparse(url).path
    if method == "POST" and path == _TOKEN_PATH:
        return _code_exchange(data or {})
    matched = _API_PATH.match(path)
    if method not in ("GET", "PUT") or not matched:
        return _unknown()
    route = matched.group("route").rstrip("/")
    if route == "/users/@me":
        return Answer(200, {"id": BOT_ID, "username": "conventioner"})
    guild_id, rest = _guild_route(route)
    if guild_id is None:
        return _unknown()
    server = _collection().find_one({"guildId": guild_id})
    if server is None:
        return _unknown()
    grant = _GRANT_PATH.match(rest)
    if method == "PUT":
        return _give(server, *grant.groups()) if grant else _unknown()
    if rest == "/roles":
        return Answer(200, [{"id": guild_id, "name": "@everyone", "position": 0, "managed": False},
                            *server.get("roles", [])])
    if rest == f"/members/{BOT_ID}":
        return Answer(200, {"user": {"id": BOT_ID}, "roles": server.get("botRoles", [])})
    if rest == "/members":
        return Answer(200, _members_page(server.get("members", []), params or {}))
    return _unknown()


def _give(server: Dict[str, Any], member_id: str, role_id: str) -> Answer:
    members = {str(member["user"]["id"]) for member in server.get("members", [])}
    if member_id not in members:
        return Answer(404, {"message": "Unknown Member", "code": 10007})
    positions = {str(role["id"]): int(role.get("position") or 0)
                 for role in server.get("roles", [])}
    if role_id not in positions:
        return Answer(404, {"message": "Unknown Role", "code": 10011})
    bot_top = max((positions.get(str(role), 0) for role in server.get("botRoles", [])), default=0)
    if positions[role_id] >= bot_top:
        return Answer(403, {"message": "Missing Permissions", "code": 50013})
    fake_servers = _collection()
    fake_servers.update_one({"guildId": server["guildId"], "members.user.id": member_id},
                            {"$addToSet": {"members.$.roles": role_id}})
    return Answer(204, None)


def _code_exchange(data: Dict[str, Any]) -> Answer:
    code = str(data.get("code") or "")
    guild_id = code[len(CODE_PREFIX):] if code.startswith(CODE_PREFIX) else ""
    server = _collection().find_one({"guildId": guild_id}) if guild_id else None
    if server is None:
        return Answer(400, {"error": "invalid_grant"})
    return Answer(200, {"guild": {"id": guild_id, "name": server.get("name", "")}})


def _guild_route(route: str) -> Tuple[Optional[str], str]:
    parts = route.split("/", 3)
    if len(parts) < 3 or parts[1] != "guilds":
        return None, ""
    return parts[2], "/" + parts[3] if len(parts) > 3 else ""


def _members_page(members: List[Dict[str, Any]], params: Dict[str, Any]) -> List[Dict[str, Any]]:
    after = int(_first(params.get("after")) or 0)
    limit = int(_first(params.get("limit")) or 1)
    ordered = sorted(members, key=lambda member: int(member["user"]["id"]))
    return [member for member in ordered if int(member["user"]["id"]) > after][:limit]


def _first(value: Any) -> Any:
    return value[0] if isinstance(value, list) else value


def _unknown() -> Answer:
    return Answer(404, {"message": "Unknown Guild", "code": 10004})


def _collection():
    from db_config import get_database
    return get_database()[COLLECTION]
