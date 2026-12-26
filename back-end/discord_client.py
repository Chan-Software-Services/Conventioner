import logging
import os
import time
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote, urlencode

import requests

import discord_fake as DiscordFake
from client_errors import ClientError
from utils.configured_secret import configured_secret

logger = logging.getLogger(__name__)

CLIENT_ID_ENV = "DISCORD_CLIENT_ID"
CLIENT_SECRET_ENV = "DISCORD_CLIENT_SECRET"
BOT_TOKEN_ENV = "DISCORD_BOT_TOKEN"

API = "https://discord.com/api/v10"
AUTHORIZE_URL = "https://discord.com/oauth2/authorize"
TOKEN_URL = "https://discord.com/api/oauth2/token"

MANAGE_ROLES = 1 << 28
CREATE_INSTANT_INVITE = 1 << 0
BOT_PERMISSIONS = MANAGE_ROLES | CREATE_INSTANT_INVITE
GUILD_INSTALL = 0

TIMEOUT_SECONDS = 10
RATE_LIMIT_WAITS = 3
LONGEST_RATE_LIMIT_WAIT_SECONDS = 10
AUDIT_REASON_LIMIT = 512
REMAINING_HEADER = "X-RateLimit-Remaining"
RESET_AFTER_HEADER = "X-RateLimit-Reset-After"
MEMBERS_PAGE = 1000
USER_AGENT = "DiscordBot (https://conventioner.io, 1.0)"

NOT_SET_UP = "Discord is not set up on this Conventioner."
CONNECT_AGAIN = (
    "Discord did not accept this connection. Connect Discord again from the market's Tools tab."
)
BOT_NOT_IN_SERVER = (
    "Conventioner's bot can no longer reach this server: it may have been removed. "
    "Connect Discord again to add it back."
)
SLOW_DOWN = "Discord asked Conventioner to slow down. Wait a moment, then try again."
SETTINGS_REFUSED = (
    "Discord refused this Conventioner's Discord settings. Whoever runs this Conventioner needs to "
    "check them."
)
OUT_OF_REACH = "Conventioner could not reach Discord just now. Try again in a moment."
MEMBER_GONE = "No longer in the server."

UNKNOWN_GUILD = 10004
UNKNOWN_MEMBER = 10007
UNKNOWN_ROLE = 10011
UNKNOWN_USER = 10013
MISSING_ACCESS = 50001
MISSING_PERMISSIONS = 50013


def role_above_bot(role_name: str) -> str:
    return (
        f"Conventioner's role is below {role_name}, or may not manage roles. In Discord, open "
        "Server Settings, then Roles, and drag the Conventioner role above it."
    )


def role_gone(role_name: str) -> str:
    return (
        f"The server no longer has the role {role_name}. "
        "Choose the role again on the Discord card, on the market's Tools tab."
    )


class OutOfTime(Exception):
    pass


class DiscordNotSetUp(ClientError):
    status = 503


class DiscordRefused(ClientError):
    status = 400


class MemberGone(ClientError):
    status = 400


class DiscordUnavailable(ClientError):
    status = 502


@dataclass(frozen=True)
class Credentials:
    client_id: str
    client_secret: str
    bot_token: str


@dataclass(frozen=True)
class Server:
    id: str
    name: str


@dataclass(frozen=True)
class Role:
    id: str
    name: str
    below_bot: bool


@dataclass(frozen=True)
class Member:
    id: str
    username: str
    roles: Tuple[str, ...]
    display_name: Optional[str] = None
    nick: Optional[str] = None


def credentials() -> Optional[Credentials]:
    if DiscordFake.on():
        return Credentials(DiscordFake.CLIENT_ID, DiscordFake.CLIENT_SECRET, DiscordFake.BOT_TOKEN)
    values = [configured_secret(os.getenv(name, ""))
              for name in (CLIENT_ID_ENV, CLIENT_SECRET_ENV, BOT_TOKEN_ENV)]
    if not all(values):
        return None
    return Credentials(*values)


def required_credentials() -> Credentials:
    values = credentials()
    if values is None:
        raise DiscordNotSetUp(NOT_SET_UP)
    return values


def authorization_url(values: Credentials, state: str, redirect_uri: str) -> str:
    if DiscordFake.on():
        return DiscordFake.authorization_url(state, redirect_uri)
    return AUTHORIZE_URL + "?" + urlencode({
        "client_id": values.client_id,
        "scope": "bot",
        "permissions": str(BOT_PERMISSIONS),
        "response_type": "code",
        "redirect_uri": redirect_uri,
        "state": state,
        "integration_type": str(GUILD_INSTALL),
    })


def connected_server(values: Credentials, code: str, redirect_uri: str) -> Server:
    answer = _send(
        "POST", TOKEN_URL, auth=(values.client_id, values.client_secret),
        data={"grant_type": "authorization_code", "code": code, "redirect_uri": redirect_uri},
    )
    if answer.status_code == 401:
        _refused_settings("the code exchange")
    if answer.status_code == 400:
        raise DiscordRefused(CONNECT_AGAIN)
    body = _body(answer)
    guild = body.get("guild") if isinstance(body, dict) else None
    if not isinstance(guild, dict) or not guild.get("id"):
        raise DiscordRefused(CONNECT_AGAIN)
    return Server(str(guild["id"]), str(guild.get("name") or ""))


def server_roles(values: Credentials, guild_id: str) -> List[Role]:
    me = _bot(values, "GET", "/users/@me")
    member = _bot(values, "GET", f"/guilds/{guild_id}/members/{me['id']}")
    roles = _bot(values, "GET", f"/guilds/{guild_id}/roles")
    position = {str(role["id"]): int(role.get("position") or 0) for role in roles}
    bot_top = max((position.get(str(role_id), 0) for role_id in member.get("roles") or []),
                  default=0)
    offered = [
        role for role in roles
        if str(role["id"]) != str(guild_id) and not role.get("managed")
    ]
    offered.sort(key=lambda role: -position[str(role["id"])])
    return [
        Role(str(role["id"]), str(role.get("name") or ""), position[str(role["id"])] < bot_top)
        for role in offered
    ]


def server_members(values: Credentials, guild_id: str,
                   deadline: Optional[float] = None) -> List[Member]:
    members: List[Member] = []
    after = "0"
    while True:
        page = _bot(values, "GET", f"/guilds/{guild_id}/members",
                    params={"limit": MEMBERS_PAGE, "after": after}, deadline=deadline)
        page = page if isinstance(page, list) else []
        for member in page:
            user = member.get("user") or {}
            if user.get("id"):
                members.append(Member(
                    str(user["id"]), str(user.get("username") or ""),
                    tuple(str(role) for role in member.get("roles") or []),
                    display_name=_name(user.get("global_name")), nick=_name(member.get("nick"))))
        if len(page) < MEMBERS_PAGE or not members:
            return members
        after = members[-1].id


class RoleGrants:
    def __init__(self, values: Credentials, guild_id: str, role_id: str, role_name: str, *,
                 reason: str, deadline: float) -> None:
        self._values = values
        self._guild_id = guild_id
        self._role_id = role_id
        self._role_name = role_name
        self._reason = audit_reason(reason)
        self._deadline = deadline
        self._refills_at = 0.0

    def give(self, member_id: str) -> None:
        refill = self._refills_at - clock()
        if refill > 0:
            if clock() + refill >= self._deadline:
                raise OutOfTime()
            _wait(refill)
        path = f"/guilds/{self._guild_id}/members/{member_id}/roles/{self._role_id}"
        answer = _send("PUT", API + path, deadline=self._deadline, headers={
            "Authorization": f"Bot {self._values.bot_token}",
            "X-Audit-Log-Reason": self._reason,
        })
        self._note_limit(answer)
        if answer.ok:
            return
        if answer.status_code == 401:
            _refused_settings("the bot's token")
        body = _body(answer)
        code = body.get("code") if isinstance(body, dict) else None
        if answer.status_code == 404 and code in (UNKNOWN_MEMBER, UNKNOWN_USER):
            raise MemberGone(MEMBER_GONE)
        if answer.status_code == 404 and code == UNKNOWN_ROLE:
            raise DiscordRefused(role_gone(self._role_name))
        if answer.status_code == 403 and code == MISSING_PERMISSIONS:
            raise DiscordRefused(role_above_bot(self._role_name))
        if answer.status_code in (403, 404):
            raise DiscordRefused(BOT_NOT_IN_SERVER)
        logger.warning("Discord answered %s to giving a role", answer.status_code)
        raise DiscordUnavailable(OUT_OF_REACH)

    def _note_limit(self, answer: Any) -> None:
        headers = getattr(answer, "headers", None) or {}
        try:
            remaining = int(headers.get(REMAINING_HEADER))
            reset_after = float(headers.get(RESET_AFTER_HEADER))
        except (TypeError, ValueError):
            return
        self._refills_at = clock() + reset_after if remaining <= 0 else 0.0


def audit_reason(text: str) -> str:
    while len(quote(text, safe="")) > AUDIT_REASON_LIMIT:
        text = text[:-1]
    return quote(text, safe="")


def _name(value: Any) -> Optional[str]:
    return value if isinstance(value, str) and value.strip() else None


def _bot(values: Credentials, method: str, path: str, **kwargs: Any) -> Any:
    answer = _send(method, API + path, headers={"Authorization": f"Bot {values.bot_token}"},
                   **kwargs)
    if answer.status_code == 401:
        _refused_settings("the bot's token")
    if answer.status_code in (403, 404):
        raise DiscordRefused(BOT_NOT_IN_SERVER)
    if not answer.ok:
        logger.warning("Discord answered %s to %s %s", answer.status_code, method,
                       path.split("/")[1])
        raise DiscordUnavailable(OUT_OF_REACH)
    return _body(answer)


def _refused_settings(what: str) -> None:
    logger.warning("Discord answered 401 to %s: check the deployment's Discord values", what)
    raise DiscordUnavailable(SETTINGS_REFUSED)


def _send(method: str, url: str, headers: Optional[Dict[str, str]] = None,
          deadline: Optional[float] = None, **kwargs: Any) -> Any:
    for waited in range(RATE_LIMIT_WAITS + 1):
        timeout: float = TIMEOUT_SECONDS
        if deadline is not None:
            timeout = min(timeout, deadline - clock())
            if timeout <= 0:
                raise OutOfTime()
        try:
            send = DiscordFake.answer if DiscordFake.on() else requests.request
            answer = send(
                method, url, timeout=timeout,
                headers={"User-Agent": USER_AGENT, **(headers or {})}, **kwargs)
        except requests.Timeout as e:
            if timeout < TIMEOUT_SECONDS:
                raise OutOfTime() from e
            logger.warning("Could not reach Discord: %s", type(e).__name__)
            raise DiscordUnavailable(OUT_OF_REACH) from e
        except requests.RequestException as e:
            logger.warning("Could not reach Discord: %s", type(e).__name__)
            raise DiscordUnavailable(OUT_OF_REACH) from e
        if answer.status_code != 429:
            break
        wait = _retry_after(answer)
        if waited == RATE_LIMIT_WAITS or wait is None or wait > LONGEST_RATE_LIMIT_WAIT_SECONDS:
            logger.warning("Discord answered 429 and asked to wait %s seconds", wait)
            raise DiscordUnavailable(SLOW_DOWN)
        if deadline is not None and clock() + wait >= deadline:
            raise OutOfTime()
        _wait(wait)
    if answer.status_code >= 500:
        logger.warning("Discord answered %s", answer.status_code)
        raise DiscordUnavailable(OUT_OF_REACH)
    return answer


def _retry_after(answer: Any) -> Optional[float]:
    body = _body(answer)
    said = body.get("retry_after") if isinstance(body, dict) else None
    if said is None:
        said = (getattr(answer, "headers", None) or {}).get("Retry-After")
    try:
        return max(float(said), 0.0) if said is not None else None
    except (TypeError, ValueError):
        return None


def _wait(seconds: float) -> None:
    time.sleep(seconds)


def clock() -> float:
    return time.monotonic()


def _body(answer: Any) -> Any:
    try:
        return answer.json()
    except ValueError:
        return None
