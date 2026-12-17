import hmac
import logging
import re
import secrets
import time
import unicodedata
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

from flask import session

import api.applications as ApplicationsApi
import api.market_actions as Actions
import api.markets as MarketsApi
import api.vendor_info as VendorInfo
import discord_client as Discord
import history as History
import result_outcome as ResultOutcome
from assignment.utils import convert_keys_to_camel_case
from client_errors import BadRequestError
from datatypes import (
    ApplicationType, DiscordConnection, DiscordPossibleMatch, DiscordRoleOutcome, DiscordRoleRun,
    DiscordVendorState, Market,
)
from market_documents import market_doc_key
from market_write import MarketChanged, write_market
from utils.email import frontend_url
from utils.email_address import normalized_email
from utils.request_body import string_field

logger = logging.getLogger(__name__)

REDIRECT_PATH = "/discord/connected"
SESSION_KEY = "discord_connecting"
STATE_LIFETIME_SECONDS = 15 * 60

NOT_STARTED_HERE = (
    "This Discord connection was not started here, or took too long. "
    "Connect Discord again from the market's Tools tab."
)
NOT_CONNECTED = "This market is not connected to Discord. Connect Discord first."
NOT_A_ROLE = "That role is not one Conventioner can give in this server. Choose another."
NOT_A_TEXT_QUESTION = "The username question must be one of the form's text questions."
INVITE_LINK_LIMIT = 200
NOT_AN_INVITE_LINK = "An invite link is a web address starting https://, like https://discord.gg/abc123."

NO_USERNAME_QUESTION = (
    "Choose the username question on the Discord card first, on the market's Tools tab."
)
USERNAME_QUESTION_GONE = (
    "The username question is no longer on the application form. "
    "Choose the username question again on the Discord card, on the market's Tools tab."
)

SERVER_FIELDS = ("guild_id", "guild_name")
SERVER_CHOICES = ("role_id", "role_name", "invite_link", "checked_at", "vendor_states",
                  "declined_matches", "role_run")
CHECK_FIELDS = ("checked_at", "vendor_states", "role_run")
RECORDED_FIELDS = ("guild_id", "guild_name", "role_id", "role_name", "invite_link",
                   "username_question")

CHECKED_AGAINST = ("guild_id", "role_id", "username_question")
CHANGED_WHILE_GIVING = (
    "The Discord card changed while roles were being given. The roles given are in the market's "
    "history; check Discord again."
)


class RolesGivenOnAChangedMarket(MarketChanged):
    def __init__(self, latest: Dict[str, Any]):
        super().__init__(latest)
        self.message = CHANGED_WHILE_GIVING

    def body(self) -> Dict[str, Any]:
        return {**super().body(), "error": CHANGED_WHILE_GIVING}


NO_ROLE = "Choose the role to give on the Discord card first, on the market's Tools tab."

ROLE_RUN_SECONDS = 50
MEMBERS_READ_SECONDS = 15
NOT_GIVEN_YET = (
    "A run asks Discord for under a minute, and Discord was still pacing it. "
    "Give roles again to finish."
)
MEMBERS_TOO_SLOW = "Discord was slow to list the server's members. Give roles again."
CHECK_TOO_SLOW = "Discord was slow to list the server's members. Check Discord again."
AUDIT_REASON = "Conventioner: Give roles for {market}"

HAS_ROLE = "has_role"
IN_SERVER = "in_server"
NOT_FOUND = "not_found"
NO_USERNAME = "no_username"
STATES = (HAS_ROLE, IN_SERVER, NOT_FOUND, NO_USERNAME)
POSSIBLE_MATCH = "possible_match"
CHECK_AGAIN = "check_again"
SHOWN = (HAS_ROLE, IN_SERVER, POSSIBLE_MATCH, NOT_FOUND, NO_USERNAME, CHECK_AGAIN)

POSSIBLE_MATCHES_OFFERED = 5
NOT_OFFERED = (
    "That member is not offered as a possible match for this vendor. Check Discord again."
)

STATE_LABELS = {
    HAS_ROLE: "Has the role",
    IN_SERVER: "In the server",
    POSSIBLE_MATCH: "Possible match",
    NOT_FOUND: "Not found",
    NO_USERNAME: "No username",
    CHECK_AGAIN: "Check again",
}

GIVEN = "given"
ALREADY_HAD = "already_had"
NOT_YET = "not_yet"
FAILED = "failed"
OUTCOMES = (GIVEN, ALREADY_HAD, NOT_FOUND, NO_USERNAME, NOT_YET, FAILED)

_OLD_TAG = re.compile(r"#\d{4}$")


def redirect_uri() -> str:
    return frontend_url() + REDIRECT_PATH


def _now() -> float:
    return time.time()


def start(market_id: str, requesting_user: str) -> Dict[str, str]:
    MarketsApi._market_change(market_id, requesting_user, Actions.CONNECT_DISCORD)
    values = Discord.required_credentials()
    state = f"{market_id}.{secrets.token_urlsafe(24)}"
    session[SESSION_KEY] = {
        "state": state, "market_id": market_id, "by": requesting_user, "at": _now()}
    return {"url": Discord.authorization_url(values, state, redirect_uri())}


def connect(market_id: str, code: Optional[str], state: Optional[str], requesting_user: str) -> None:
    change = MarketsApi._market_change(market_id, requesting_user, Actions.CONNECT_DISCORD)
    market = change.market
    values = Discord.required_credentials()
    started = session.pop(SESSION_KEY, None)
    if not _state_is_this_sessions(started, market_id, requesting_user, state) or not code:
        raise BadRequestError(NOT_STARTED_HERE)

    server = Discord.connected_server(values, code, redirect_uri())
    before = market.discord or DiscordConnection()
    after = before.model_copy(update={
        "guild_id": server.id, "guild_name": server.name,
        **({} if before.guild_id == server.id else {field: None for field in SERVER_CHOICES}),
        "username_question": (
            before.username_question if before.username_question in _text_questions(market)
            else _discord_question(market)
        ),
    })
    _write(market, before, after, History.DISCORD_CONNECTED, change.asked)


def roles(market_id: str, requesting_user: str) -> List[Dict[str, Any]]:
    market = MarketsApi._load_market_for(market_id, requesting_user, Actions.CONNECT_DISCORD)
    connection = _connection(market)
    return [
        {"id": role.id, "name": role.name, "belowBot": role.below_bot}
        for role in Discord.server_roles(Discord.required_credentials(), connection.guild_id)
    ]


def save(market_id: str, body: Dict[str, Any], requesting_user: str) -> None:
    change = MarketsApi._market_change(market_id, requesting_user, Actions.CONNECT_DISCORD)
    market = change.market
    try:
        before = _connection(market)
        update = _card_update(market, before, body)
    except (BadRequestError, Discord.DiscordRefused) as refusal:
        logger.warning("Discord card save refused for market %s: %s", market.id, refusal.message)
        raise
    _write(market, before, before.model_copy(update=update), History.DISCORD_SETTINGS,
           change.asked)


def _card_update(
    market: Market, connection: DiscordConnection, body: Dict[str, Any],
) -> Dict[str, Any]:
    update: Dict[str, Any] = {}

    if "roleId" in body:
        role_id = _string(body, "roleId")
        if role_id:
            offered = {role.id: role for role in Discord.server_roles(
                Discord.required_credentials(), connection.guild_id)}
            if role_id not in offered:
                raise BadRequestError(NOT_A_ROLE)
            update.update(role_id=role_id, role_name=offered[role_id].name)
        else:
            update.update(role_id=None, role_name=None)

    if "usernameQuestion" in body:
        key = _string(body, "usernameQuestion")
        if key and key not in _text_questions(market):
            raise BadRequestError(NOT_A_TEXT_QUESTION)
        update["username_question"] = key or None

    if "inviteLink" in body:
        link = _string(body, "inviteLink").strip()
        if link and not _is_invite_link(link):
            raise BadRequestError(NOT_AN_INVITE_LINK)
        update["invite_link"] = link or None

    return update


def check(market_id: str, requesting_user: str) -> Dict[str, Any]:
    deadline = Discord.clock() + MEMBERS_READ_SECONDS
    change = MarketsApi._market_change(market_id, requesting_user, Actions.CONNECT_DISCORD)
    market = change.market
    before = _connection(market)
    question = _username_question(market, before)

    try:
        members = _server_members(before, deadline=deadline)
    except Discord.OutOfTime:
        raise Discord.DiscordUnavailable(CHECK_TOO_SLOW)
    vendors = _vendors_usernames(market_id, question)
    states = _states(vendors, members, before)
    after = before.model_copy(update={"checked_at": _checked_at(), "vendor_states": states})
    _write_found(market, before, after, ("checked_at", "vendor_states"),
                 unchanged=CHECKED_AGAINST + ("checked_at",))

    counts = _counts(STATES, (vendor.state for vendor in states))
    changed = _changed_states(before, states, vendors)
    change.asked.record(
        kind=History.DISCORD_CHECKED,
        vendors=[email for _, email in changed],
        subject={"application_ids": [app_id for app_id, _ in changed]},
        detail=_state_detail(before, states, changed, counts))
    return {"counts": counts, "checkedAt": after.checked_at}


def give_roles(market_id: str, requesting_user: str) -> Dict[str, Any]:
    started = Discord.clock()
    deadline = started + ROLE_RUN_SECONDS
    change = MarketsApi._market_change(market_id, requesting_user, Actions.CONNECT_DISCORD)
    market = change.market
    before = _connection(market)
    if not before.role_id:
        raise BadRequestError(NO_ROLE)
    question = _username_question(market, before)
    values = Discord.required_credentials()

    try:
        members = _server_members(before, deadline=started + MEMBERS_READ_SECONDS)
    except Discord.OutOfTime:
        raise Discord.DiscordUnavailable(MEMBERS_TOO_SLOW)
    by_username = _by_username(members)
    vendors = _vendors_usernames(market_id, question)
    states = {vendor.application_id: vendor for vendor in _states(vendors, members, before)}
    seated = ResultOutcome.seated_addresses(market)
    role_name = before.role_name or ""
    grants = Discord.RoleGrants(values, before.guild_id, before.role_id, role_name,
                                reason=AUDIT_REASON.format(market=market.name), deadline=deadline)
    outcomes: List[DiscordRoleOutcome] = []
    given: List[str] = []
    stopped: Optional[tuple] = None
    for app_id, email, _answer, username in vendors:
        if normalized_email(email) not in seated:
            continue
        member = by_username.get(username) if username else None
        reason = None
        if not username:
            outcome = NO_USERNAME
        elif member is None:
            outcome = NOT_FOUND
        elif before.role_id in member.roles:
            outcome = ALREADY_HAD
        elif stopped:
            outcome, reason = stopped
        else:
            try:
                grants.give(member.id)
                outcome = GIVEN
                given.append(app_id)
                states[app_id] = states[app_id].model_copy(update={"state": HAS_ROLE})
            except Discord.MemberGone as gone:
                outcome, reason = FAILED, str(gone)
                states[app_id] = states[app_id].model_copy(update={"state": NOT_FOUND})
            except Discord.OutOfTime:
                stopped = (NOT_YET, NOT_GIVEN_YET)
                outcome, reason = stopped
            except (Discord.DiscordRefused, Discord.DiscordUnavailable) as refused:
                stopped = (FAILED, str(refused))
                outcome, reason = stopped
        outcomes.append(DiscordRoleOutcome(application_id=app_id, outcome=outcome, reason=reason))

    ran_at = _checked_at()
    counts = _counts(OUTCOMES, (each.outcome for each in outcomes))
    found = list(states.values())
    after = before.model_copy(update={
        "checked_at": ran_at, "vendor_states": found,
        "role_run": DiscordRoleRun(ran_at=ran_at, role_name=role_name or None, outcomes=outcomes),
    })
    try:
        _write_found(market, before, after, ("checked_at", "vendor_states", "role_run"))
        refused: Optional[MarketChanged] = None
    except MarketChanged as changed:
        refused = changed
    written = refused is None
    changed = _changed_states(before, found, vendors) if written else []
    named = {app_id for app_id, _ in changed} | set(given)
    named_vendors = [(app_id, email) for app_id, email, *_ in vendors if app_id in named]
    change.asked.record(
        kind=History.DISCORD_ROLES_GIVEN,
        vendors=[email for _, email in named_vendors],
        subject={"application_ids": [app_id for app_id, _ in named_vendors]},
        detail={"role_name": role_name, "given": given,
                **_state_detail(before, found, named_vendors, counts)})
    if refused is not None:
        raise RolesGivenOnAChangedMarket(refused.latest)
    return {"counts": counts, "ranAt": ran_at}


def _username_question(market: Market, connection: DiscordConnection) -> str:
    question = connection.username_question
    if not question:
        raise BadRequestError(NO_USERNAME_QUESTION)
    if question not in _text_questions(market):
        raise BadRequestError(USERNAME_QUESTION_GONE)
    return question


def _server_members(connection: DiscordConnection, deadline: float) -> List[Discord.Member]:
    return Discord.server_members(Discord.required_credentials(), connection.guild_id,
                                  deadline=deadline)


def _by_username(members: List[Discord.Member]) -> Dict[str, Discord.Member]:
    by_username: Dict[str, Discord.Member] = {}
    for member in members:
        by_username.setdefault(tidied_username(member.username), member)
    return by_username


def _states(vendors: List[tuple], members: List[Discord.Member],
            connection: DiscordConnection) -> List[DiscordVendorState]:
    by_username = _by_username(members)
    declined = connection.declined_matches or {}
    states = []
    for app_id, _email, answer, username in vendors:
        state = _state(username, by_username, connection.role_id)
        offered, more = (_possible_matches(answer, members, declined.get(app_id) or [])
                         if state == NOT_FOUND else ([], 0))
        states.append(DiscordVendorState(
            application_id=app_id, state=state, answer=answer,
            possible_matches=offered or None, more_matches=more or None))
    return states


def _write_found(market: Market, before: DiscordConnection, after: DiscordConnection,
                 fields: tuple, unchanged: tuple = CHECKED_AGAINST) -> None:
    stored = convert_keys_to_camel_case(after.model_dump(include=set(fields) - {"vendor_states"}))
    if "vendor_states" in fields:
        stored["vendorStates"] = [convert_keys_to_camel_case(vendor.model_dump(exclude_none=True))
                                  for vendor in after.vendor_states or []]
    write_market(
        market, {"$set": {_discord_key(key, camel=True): value for key, value in stored.items()}},
        holds=tuple(_discord_key(field) for field in unchanged))


def _discord_key(field: str, camel: bool = False) -> str:
    return f"{market_doc_key('discord')}.{field if camel else market_doc_key(field)}"


def _counts(kinds: tuple, found: Any) -> Dict[str, int]:
    counts = {kind: 0 for kind in kinds}
    for kind in found:
        counts[kind] = counts.get(kind, 0) + 1
    return counts


def _changed_states(before: DiscordConnection, states: List[DiscordVendorState],
                    vendors: List[tuple]) -> List[tuple]:
    was = {vendor.application_id: vendor.state for vendor in before.vendor_states or []}
    now = {vendor.application_id: vendor.state for vendor in states}
    return [(app_id, email) for app_id, email, *_ in vendors
            if was.get(app_id) != now.get(app_id)]


def _state_detail(before: DiscordConnection, states: List[DiscordVendorState],
                  changed: List[tuple], counts: Dict[str, int]) -> Dict[str, Any]:
    was = {vendor.application_id: vendor.state for vendor in before.vendor_states or []}
    now = {vendor.application_id: vendor.state for vendor in states}
    return {
        "before": {app_id: was.get(app_id) for app_id, _ in changed},
        "after": {app_id: now.get(app_id) for app_id, _ in changed},
        "addresses": {app_id: email for app_id, email in changed},
        "counts": counts,
    }


def tidied_username(written: str) -> str:
    username = written.strip().lower().lstrip("@").strip()
    return _OLD_TAG.sub("", username).strip()


def looks_alike(written: str) -> str:
    folded = unicodedata.normalize("NFKC", tidied_username(written)).casefold()
    return "".join(character for character in folded if character.isalnum())


def _possible_matches(
    answer: Optional[str], members: List[Discord.Member], declined: List[str],
) -> Tuple[List[DiscordPossibleMatch], int]:
    wanted = looks_alike(answer or "")
    if not wanted:
        return [], 0
    offered = sorted(
        (member for member in members
         if member.username not in declined
         and wanted in {looks_alike(name) for name in
                        (member.username, member.display_name or "", member.nick or "")}),
        key=lambda member: member.username)
    return [
        DiscordPossibleMatch(username=member.username, display_name=member.display_name,
                             nick=member.nick)
        for member in offered[:POSSIBLE_MATCHES_OFFERED]
    ], max(len(offered) - POSSIBLE_MATCHES_OFFERED, 0)


@dataclass(frozen=True)
class ShownVendor:
    application_id: str
    state: str
    shown: str
    possible_matches: List[DiscordPossibleMatch]
    more_matches: int

    def served(self) -> Dict[str, Any]:
        return {
            "applicationId": self.application_id, "state": self.state, "shown": self.shown,
            "possibleMatches": [convert_keys_to_camel_case(match.model_dump())
                                for match in self.possible_matches],
            "moreMatches": self.more_matches,
        }


NOT_SERVED = ("vendor_states", "declined_matches")


def leave_out_what_is_not_served(market_document: Dict[str, Any]) -> None:
    key = market_doc_key("discord")
    connection = market_document.get(key)
    if isinstance(connection, dict):
        left_out = {market_doc_key(field) for field in NOT_SERVED}
        market_document[key] = {
            field: value for field, value in connection.items() if field not in left_out}


def shown_vendors(
    market: Market, applications: Optional[Iterable[Dict[str, Any]]] = None,
) -> Dict[str, ShownVendor]:
    connection = market.discord
    if connection is None or not connection.vendor_states:
        return {}
    question = connection.username_question
    if applications is None:
        applications = (
            ApplicationsApi.list_applications_with_answers(market.id, [question])
            if question else [])
    answers = {str(doc.get("id")): ApplicationsApi.effective_answers(doc).get(question)
               for doc in applications} if question else {}
    declined = connection.declined_matches or {}
    shown: Dict[str, ShownVendor] = {}
    for vendor in connection.vendor_states:
        if vendor.state not in STATES:
            continue
        app_id = vendor.application_id
        if app_id in answers and _changed_since(vendor, answers[app_id]):
            shown[app_id] = ShownVendor(app_id, vendor.state, CHECK_AGAIN, [], 0)
            continue
        gone = declined.get(app_id) or []
        offered = [match for match in vendor.possible_matches or [] if match.username not in gone]
        shown[app_id] = ShownVendor(
            app_id, vendor.state,
            POSSIBLE_MATCH if vendor.state == NOT_FOUND and offered else vendor.state,
            offered, vendor.more_matches or 0)
    return shown


def _changed_since(vendor: DiscordVendorState, answer: Any) -> bool:
    now = tidied_username(answer) if isinstance(answer, str) else ""
    if vendor.state == NO_USERNAME:
        return bool(now)
    if vendor.answer is None:
        return False
    return tidied_username(vendor.answer) != now


def decline_match(
    market_id: str, application_id: str, body: Dict[str, Any], requesting_user: str,
) -> None:
    change = MarketsApi._market_change(market_id, requesting_user, Actions.UPDATE_VENDOR_INFO)
    market = change.market
    connection = _connection(market)
    if connection.username_question:
        VendorInfo.assert_may_update_what_the_assignment_or_prices_read(
            change, [connection.username_question])
    username = _string(body, "username")
    vendor = next((state for state in connection.vendor_states or []
                   if state.application_id == application_id), None)
    offered = next((match for match in (vendor.possible_matches or [] if vendor else [])
                    if match.username == username), None)
    if not username or offered is None:
        raise BadRequestError(NOT_OFFERED)

    key = f"{market_doc_key('discord')}.{market_doc_key('declined_matches')}.{vendor.application_id}"
    write_market(market, {"$addToSet": {key: offered.username}}, holds=(_discord_key("guild_id"),))

    application = ApplicationsApi.find_application_by_id(vendor.application_id) or {}
    email = str(application.get(ApplicationsApi.APPLICANT_EMAIL_FIELD) or "").strip().lower()
    change.asked.record(
        kind=History.DISCORD_MATCH_DECLINED, vendors=[email] if email else [],
        subject={"application_id": vendor.application_id},
        detail={"username": offered.username, "display_name": offered.display_name,
                "nick": offered.nick, "answer": vendor.answer})


def _state(username: str, members: Dict[str, Discord.Member], role_id: Optional[str]) -> str:
    if not username:
        return NO_USERNAME
    member = members.get(username)
    if member is None:
        return NOT_FOUND
    return HAS_ROLE if role_id and role_id in member.roles else IN_SERVER


def _vendors_usernames(market_id: str, question: str) -> List[tuple]:
    vendors = []
    for doc in ApplicationsApi.list_applications_for_market(market_id):
        if doc.get(ApplicationsApi.APPLICATION_TYPE_FIELD) != ApplicationType.MAIN.value:
            continue
        answer = ApplicationsApi.effective_answers(doc).get(question)
        answer = answer if isinstance(answer, str) else None
        username = tidied_username(answer) if answer is not None else ""
        email = str(doc.get(ApplicationsApi.APPLICANT_EMAIL_FIELD) or "").strip().lower()
        vendors.append((str(doc.get("id")), email, answer, username))
    return vendors


def _checked_at() -> str:
    return datetime.now(timezone.utc).isoformat()


def disconnect(market_id: str, requesting_user: str) -> None:
    change = MarketsApi._market_change(market_id, requesting_user, Actions.CONNECT_DISCORD)
    market = change.market
    before = market.discord
    if before is None or not before.guild_id:
        return
    after = DiscordConnection(username_question=before.username_question)
    _write(market, before, after, History.DISCORD_DISCONNECTED, change.asked)


def _state_is_this_sessions(
    started: Any, market_id: str, requesting_user: str, state: Optional[str],
) -> bool:
    if not isinstance(started, dict) or not state:
        return False
    return (
        hmac.compare_digest(str(started.get("state", "")), state)
        and started.get("market_id") == market_id
        and started.get("by") == requesting_user
        and _now() - float(started.get("at") or 0) <= STATE_LIFETIME_SECONDS
    )


def _connection(market: Market) -> DiscordConnection:
    if market.discord is None or not market.discord.guild_id:
        raise BadRequestError(NOT_CONNECTED)
    return market.discord


def _string(body: Dict[str, Any], key: str) -> str:
    if body.get(key) is None:
        return ""
    value = string_field(body, key)
    if value is None:
        raise BadRequestError(f"{key} must be a string.")
    return value


def asked_username_question(market: Market) -> Optional[str]:
    question = market.discord.username_question if market.discord else None
    return question if question and question in _text_questions(market) else None


def _text_questions(market: Market) -> List[str]:
    form = market.application_form
    return [field.key for field in (form.fields if form else []) if field.type == "text"]


def _discord_question(market: Market) -> Optional[str]:
    form = market.application_form
    for field in form.fields if form else []:
        if field.type == "text" and "discord" in field.label.lower():
            return field.key
    return None


def _is_invite_link(link: str) -> bool:
    return (
        link.startswith("https://") and len(link) <= INVITE_LINK_LIMIT
        and not any(character.isspace() for character in link)
    )


def _write(
    market: Market, before: DiscordConnection, after: DiscordConnection, kind: str,
    asked: Actions.Asked,
) -> None:
    chosen = before.model_dump()
    changed = tuple(field for field, value in after.model_dump().items() if value != chosen[field])
    if after.guild_id != before.guild_id:
        forgotten: tuple = SERVER_CHOICES
    elif after.username_question != before.username_question:
        forgotten = CHECK_FIELDS
    else:
        forgotten = ()
    after = after.model_copy(update={field: None for field in forgotten})
    if market.discord is None:
        stored = convert_keys_to_camel_case(after.model_dump(exclude_none=True))
        update = ({"$set": {market_doc_key("discord"): stored}} if stored
                  else {"$unset": {market_doc_key("discord"): ""}})
        write_market(market, update, holds=(market_doc_key("discord"),))
    else:
        update: Dict[str, Any] = {}
        for field, value in after.model_dump().items():
            if value == chosen[field] and field not in forgotten:
                continue
            if value is None:
                update.setdefault("$unset", {})[_discord_key(field)] = ""
            else:
                update.setdefault("$set", {})[_discord_key(field)] = (
                    convert_keys_to_camel_case(value))
        if update:
            write_market(market, update, holds=tuple(_discord_key(field) for field in changed))
    asked.record(kind=kind, detail=lambda: History.changes(_recorded(market, before),
                                                           _recorded(market, after)))


def _recorded(market: Market, connection: DiscordConnection) -> Dict[str, Any]:
    labels = {field.key: field.label for field in (
        market.application_form.fields if market.application_form else [])}
    recorded = {field: getattr(connection, field) for field in RECORDED_FIELDS}
    recorded["username_question_label"] = labels.get(connection.username_question or "")
    return recorded
