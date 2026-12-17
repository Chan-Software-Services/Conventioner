"""A market connected to a Discord server: the Discord card on the market's Tools tab (E46/F01/S02).

An Admin connects the market through Discord's own approval screen, which adds Conventioner's bot
to a server they manage, then picks the role a later run gives each vendor (Daniel, T92 Q11: "the
role is decided by the organizer"), the form's question that holds each vendor's Discord username
(Q12), and an optional invite link to share.

**Connecting is two requests around Discord's screen.** ``start`` keeps a one-time state in the
person's session, bound to this market, and answers the screen's address; Discord sends the person
back to the app's ``/discord/connected`` page with a code and that state, and the page posts both to
``connect``, which spends the state and asks Discord which server the code added the bot to. A state
this session never started, one another person started, one for another market or one left too
long is refused, so nobody can connect a market by sending someone a link.

**The card is a manual tool, not part of the plan** (Daniel, Q10, Q19): no phase gates it, and it
stays editable in every phase until the market is archived, unlike Market Setup's plan. Every
write asks the table's "Connect Discord and give roles" row (Admin by default, Q19: "admins only"),
loads through ``_market_change`` so an archived market refuses it, and records its change in the
market's history through the asking that let it in, the fields before and after.

**"Check Discord" reads who is in the server** (E46/F01/S03), from the Vendors page, under the same
row: it lists the server's members and matches each vendor's username, as the organizer reads it,
against their usernames alone, never a display name (Daniel, Q19), then keeps each vendor's state
with when it was checked. A check is one entry in the history, naming each vendor whose state it
changed. It reads the members for ``MEMBERS_READ_SECONDS`` at most, as a run does, and a read
that runs out writes and records nothing.

**A vendor "Not found" is offered possible matches** (E46/F01/S05): the members whose username,
display name or server nickname looks like the username on file, each shown in the vendor's
drawer as "Possible match: <name> @<username>". The check only offers them; confirming is the
ordinary update of the vendor's answer, saving the member's username (``api.vendor_info``, the row
"Update a vendor's info"), so the next check matches them, and declining keeps the member from
being offered to that vendor again. Never applied by the check itself (Daniel, Q19: never by a
display name alone).

**"Give roles" gives the card's role to every assigned vendor in the server** (E46/F01/S04), under
the same row: it reads the members as a check does, asks Discord to give the role to each assigned
vendor matched who does not hold it, never takes a role away, and keeps the run's report beside the
states it updates. A run is one entry in the history, naming each vendor it gave the role or whose
state it changed. It asks Discord for ``ROLE_RUN_SECONDS`` at most, the members read within the
first ``MEMBERS_READ_SECONDS`` of them, so the back end's function is never ended mid-run with
roles given and nothing recorded: the vendors it had no time for are "not given yet", and a second
run gives them.
"""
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

#: The app's page Discord sends the person back to. Registered as a redirect in the Developer Portal
#: for each deployment: ``FRONTEND_URL`` followed by this path.
REDIRECT_PATH = "/discord/connected"
#: Where the started connection is kept in the person's session until the page posts it back.
SESSION_KEY = "discord_connecting"
#: How long the approval screen may take.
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

#: What a server's connection is, and what is forgotten when the market connects to another one:
#: the card's choices for that server, and what its check and its last run found there.
SERVER_FIELDS = ("guild_id", "guild_name")
SERVER_CHOICES = ("role_id", "role_name", "invite_link", "checked_at", "vendor_states",
                  "declined_matches", "role_run")
#: What a check and the last "Give roles" run found, forgotten too when the card's username
#: question changes: the states and the run's outcomes were read against the old question's answers.
CHECK_FIELDS = ("checked_at", "vendor_states", "role_run")
#: What the history records of a change to the card: its fields, never who connected it or when,
#: which the entry's actor and time already say, and never a check, which records its own entry.
RECORDED_FIELDS = ("guild_id", "guild_name", "role_id", "role_name", "invite_link",
                   "username_question")

#: What a check's states are read against: a card that changes any of them while the members are
#: read refuses the check's write rather than be undone by it, or carry states read for another.
CHECKED_AGAINST = ("guild_id", "role_id", "username_question")
#: A run's refusal when the market changed while it asked Discord: unlike every other refused
#: write, the run's grants were made in Discord whatever the market took, so it does not say its
#: change was not saved.
CHANGED_WHILE_GIVING = (
    "The Discord card changed while roles were being given. The roles given are in the market's "
    "history; check Discord again."
)


class RolesGivenOnAChangedMarket(MarketChanged):
    """A run whose market changed while it asked Discord: ``MarketChanged``, which the front end
    re-reads the market on, in the run's own words, since the roles it gave stay given."""

    def __init__(self, latest: Dict[str, Any]):
        super().__init__(latest)
        self.message = CHANGED_WHILE_GIVING

    def body(self) -> Dict[str, Any]:
        return {**super().body(), "error": CHANGED_WHILE_GIVING}


NO_ROLE = "Choose the role to give on the Discord card first, on the market's Tools tab."

#: How long a run may ask Discord, from the route's start. The back end runs as a Vercel function
#: with Fluid compute (``back-end/vercel.json``), which Vercel ends at its maximum duration: 300
#: seconds by default, and at most, on the Hobby plan. A run asks for far less, since the organizer
#: watches "Giving roles…" meanwhile and a connection idle for a minute may be closed on the way;
#: what it had no time for, a second run gives.
ROLE_RUN_SECONDS = 50
#: How long the members are read, from the route's start: a check's whole time, and the share of a
#: run's that leaves its grants at least 35 seconds. At half a second a page of 1000, a slow pace
#: for Discord, 29 full pages and a last one fit: a server of fewer than 30,000 members.
MEMBERS_READ_SECONDS = 15
NOT_GIVEN_YET = (
    "A run asks Discord for under a minute, and Discord was still pacing it. "
    "Give roles again to finish."
)
MEMBERS_TOO_SLOW = "Discord was slow to list the server's members. Give roles again."
CHECK_TOO_SLOW = "Discord was slow to list the server's members. Check Discord again."
#: The run's grants as the server's audit log names them, so its moderators can tell them from a
#: role given by hand.
AUDIT_REASON = "Conventioner: Give roles for {market}"

#: Each vendor as a check finds them, in the order the Vendors page counts them.
HAS_ROLE = "has_role"
IN_SERVER = "in_server"
NOT_FOUND = "not_found"
NO_USERNAME = "no_username"
STATES = (HAS_ROLE, IN_SERVER, NOT_FOUND, NO_USERNAME)
#: What a page shows of a vendor beside the check's own states (E46/F01/S05), worked out on each
#: read by ``shown_vendors``, never stored: a vendor not found with a member still offered, and a
#: vendor whose username changed since the check read it.
POSSIBLE_MATCH = "possible_match"
CHECK_AGAIN = "check_again"
SHOWN = (HAS_ROLE, IN_SERVER, POSSIBLE_MATCH, NOT_FOUND, NO_USERNAME, CHECK_AGAIN)

#: How many members a vendor is offered at most as possible matches, in username order.
POSSIBLE_MATCHES_OFFERED = 5
NOT_OFFERED = (
    "That member is not offered as a possible match for this vendor. Check Discord again."
)

#: Each of ``SHOWN`` as the Vendors page says it (`discordCheck.ts`), and the export writes it.
STATE_LABELS = {
    HAS_ROLE: "Has the role",
    IN_SERVER: "In the server",
    POSSIBLE_MATCH: "Possible match",
    NOT_FOUND: "Not found",
    NO_USERNAME: "No username",
    CHECK_AGAIN: "Check again",
}

#: Each assigned vendor as a "Give roles" run leaves them, in the order its report counts them.
GIVEN = "given"
ALREADY_HAD = "already_had"
NOT_YET = "not_yet"
FAILED = "failed"
OUTCOMES = (GIVEN, ALREADY_HAD, NOT_FOUND, NO_USERNAME, NOT_YET, FAILED)

#: An old Discord tag, "name#1234", from before usernames were unique: its number is not part of
#: the username a member now has.
_OLD_TAG = re.compile(r"#\d{4}$")


def redirect_uri() -> str:
    return frontend_url() + REDIRECT_PATH


def _now() -> float:
    return time.time()


def start(market_id: str, requesting_user: str) -> Dict[str, str]:
    """Begin connecting: keep a one-time state for this market and answer Discord's screen.

    The state leads with the market's id, so the page Discord sends the person back to knows which
    market to post to and to return to; the random part is what is checked.
    """
    MarketsApi._market_change(market_id, requesting_user, Actions.CONNECT_DISCORD)
    values = Discord.required_credentials()
    state = f"{market_id}.{secrets.token_urlsafe(24)}"
    session[SESSION_KEY] = {
        "state": state, "market_id": market_id, "by": requesting_user, "at": _now()}
    return {"url": Discord.authorization_url(values, state, redirect_uri())}


def connect(market_id: str, code: Optional[str], state: Optional[str], requesting_user: str) -> None:
    """Finish connecting: spend the state, and keep the server Discord says the bot was added to.

    Connecting again to the same server keeps the card's choices; to another server forgets that
    server's role and invite link. A username question is chosen when none is yet: the form's
    first text question whose label names Discord, as a market started from a Google Form with a
    "Discord Username" question has (Q12).
    """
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
    """The connected server's roles for the card's choice, highest first."""
    market = MarketsApi._load_market_for(market_id, requesting_user, Actions.CONNECT_DISCORD)
    connection = _connection(market)
    return [
        {"id": role.id, "name": role.name, "belowBot": role.below_bot}
        for role in Discord.server_roles(Discord.required_credentials(), connection.guild_id)
    ]


def save(market_id: str, body: Dict[str, Any], requesting_user: str) -> None:
    """Change the card's choices: any of ``roleId``, ``usernameQuestion`` and ``inviteLink``.

    A refusal is logged in its own words, which our code wrote with nothing sent in them, so the log
    says which one it was and never holds what the organizer typed.
    """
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
    """The connection's fields a save changes, each judged as it is read.

    A role is one the server has and the bot may be given to hold: never ``@everyone`` or an
    integration's own. One above the bot's own may be chosen; the card says to move the bot's role
    above it, since until then giving it fails.
    """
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
    """Read who is in the server, keep each vendor's state with when it was checked, and answer
    how many are in each.

    Every main application of the market is a vendor checked, by its username as the organizer
    reads it (an update in its place, ``effective_answers``). The username question is checked
    again here, since it is checked only when the card saves it and the form may have lost it
    since. The members are read within ``MEMBERS_READ_SECONDS``: a read that runs out writes and
    records nothing, and answers ``CHECK_TOO_SLOW``.
    """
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
    # A run or another check that wrote since this one began read the members later, and a run's
    # grants are newer than any list read before them: this check's states are not put back over
    # theirs.
    _write_found(market, before, after, ("checked_at", "vendor_states"),
                 unchanged=CHECKED_AGAINST + ("checked_at",))

    counts = _counts(STATES, (vendor.state for vendor in states))
    changed = _changed_states(before, states, vendors)
    change.asked.record(
        kind=History.DISCORD_CHECKED,
        vendors=[email for _, email in changed],
        subject={"application_ids": [app_id for app_id, _ in changed]},
        # Each vendor's address beside their state, by application id: ``vendors`` leaves out an
        # application with no address, so it does not pair with the ids by position.
        detail=_state_detail(before, states, changed, counts))
    return {"counts": counts, "checkedAt": after.checked_at}


def give_roles(market_id: str, requesting_user: str) -> Dict[str, Any]:
    """Give the card's role to every assigned vendor in the server, keep the run's report and each
    vendor's state as the run found them, and answer how many ended in each outcome.

    Assigned is holding a seat on any date of the stored assignment (``seated_addresses``). A run
    only ever gives: a vendor who lost their seat keeps the role they have (Daniel, T92 Q19). It
    reads the server's members once, as a check does, so it updates every vendor's state, and asks
    Discord to give the role only to an assigned vendor whose username a member has and who does
    not hold it yet. A refusal of one member (they left meanwhile) is theirs alone; any other
    refusal would refuse every grant alike, so the run stops asking and the rest fail with it.
    When its ``ROLE_RUN_SECONDS`` end, it stops asking too, and the rest are not given yet. The
    members are read within the first ``MEMBERS_READ_SECONDS`` of them, so the grants keep the
    rest: a read that runs out gives nobody the role and answers ``MEMBERS_TOO_SLOW``.

    Its states are written whatever a check wrote while it asked: its grants are newer than the
    members that check read.
    """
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
    #: Once the run stops asking: the outcome and reason of every vendor still to be asked.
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
    # The roles are given in Discord whether or not the market could be written: the history says
    # so either way, and the states only when they were kept.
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
    """The card's username question, checked again: the form may have lost it since it was saved."""
    question = connection.username_question
    if not question:
        raise BadRequestError(NO_USERNAME_QUESTION)
    if question not in _text_questions(market):
        raise BadRequestError(USERNAME_QUESTION_GONE)
    return question


def _server_members(connection: DiscordConnection, deadline: float) -> List[Discord.Member]:
    """The server's members, read by ``deadline``."""
    return Discord.server_members(Discord.required_credentials(), connection.guild_id,
                                  deadline=deadline)


def _by_username(members: List[Discord.Member]) -> Dict[str, Discord.Member]:
    """The members by their username, tidied as a vendor's is."""
    by_username: Dict[str, Discord.Member] = {}
    for member in members:
        by_username.setdefault(tidied_username(member.username), member)
    return by_username


def _states(vendors: List[tuple], members: List[Discord.Member],
            connection: DiscordConnection) -> List[DiscordVendorState]:
    """Each vendor's state as the members read, with the answer it was read for, and a vendor not
    found offered the members who look like them, leaving out those declined for them."""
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
    """Write ``fields`` of ``after``, and only while the market is as it was loaded: its phase,
    and the connection's ``unchanged`` fields, by default the server, the role and the username
    question the members were read against, since the members take seconds to read and a card
    saved meanwhile is not undone. A vendor's state leaves out what it does not have: no answer,
    no offer.

    Raises:
        MarketChanged: any of those moved since the market was loaded; nothing was written.
    """
    stored = convert_keys_to_camel_case(after.model_dump(include=set(fields) - {"vendor_states"}))
    if "vendor_states" in fields:
        stored["vendorStates"] = [convert_keys_to_camel_case(vendor.model_dump(exclude_none=True))
                                  for vendor in after.vendor_states or []]
    write_market(
        market, {"$set": {_discord_key(key, camel=True): value for key, value in stored.items()}},
        holds=tuple(_discord_key(field) for field in unchanged))


def _discord_key(field: str, camel: bool = False) -> str:
    """The stored key of a connection's field, ``discord.<field>``: ``field`` is the model's
    name, or with ``camel`` the stored one already."""
    return f"{market_doc_key('discord')}.{field if camel else market_doc_key(field)}"


def _counts(kinds: tuple, found: Any) -> Dict[str, int]:
    counts = {kind: 0 for kind in kinds}
    for kind in found:
        counts[kind] = counts.get(kind, 0) + 1
    return counts


def _changed_states(before: DiscordConnection, states: List[DiscordVendorState],
                    vendors: List[tuple]) -> List[tuple]:
    """Each vendor whose state is not the one the last check or run kept: id and address."""
    was = {vendor.application_id: vendor.state for vendor in before.vendor_states or []}
    now = {vendor.application_id: vendor.state for vendor in states}
    return [(app_id, email) for app_id, email, *_ in vendors
            if was.get(app_id) != now.get(app_id)]


def _state_detail(before: DiscordConnection, states: List[DiscordVendorState],
                  changed: List[tuple], counts: Dict[str, int]) -> Dict[str, Any]:
    """The states of the vendors a check or a run ``changed``, before and after, with each one's
    address, by application id, and how many it found in each state or outcome."""
    was = {vendor.application_id: vendor.state for vendor in before.vendor_states or []}
    now = {vendor.application_id: vendor.state for vendor in states}
    return {
        "before": {app_id: was.get(app_id) for app_id, _ in changed},
        "after": {app_id: now.get(app_id) for app_id, _ in changed},
        "addresses": {app_id: email for app_id, email in changed},
        "counts": counts,
    }


def tidied_username(written: str) -> str:
    """A username as a vendor may have written it, as Discord's own: lowercase, trimmed, with no
    leading ``@`` and no old ``#1234`` tag."""
    username = written.strip().lower().lstrip("@").strip()
    return _OLD_TAG.sub("", username).strip()


def looks_alike(written: str) -> str:
    """A name as a possible match compares it: tidied as a username is, its letters folded
    (``NFKC``, then case), and only its letters and digits kept, so "Maple Crafts 🍁",
    "maple_crafts" and "@MAPLE-crafts" all read "maplecrafts". Empty for a name with no letter or
    digit, which looks like nobody."""
    folded = unicodedata.normalize("NFKC", tidied_username(written)).casefold()
    return "".join(character for character in folded if character.isalnum())


def _possible_matches(
    answer: Optional[str], members: List[Discord.Member], declined: List[str],
) -> Tuple[List[DiscordPossibleMatch], int]:
    """The members whose username, display name or nickname looks like the vendor's answer, by
    username, leaving out the ones declined for this vendor: at most ``POSSIBLE_MATCHES_OFFERED``,
    and how many more looked alike, so the page can say the list is partial."""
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
    """One vendor as a page shows them (E46/F01/S05): the check's ``state``, what is ``shown``
    (one of ``SHOWN``), the members still offered as possible matches, and how many more looked
    alike than the check kept."""

    application_id: str
    state: str
    shown: str
    possible_matches: List[DiscordPossibleMatch]
    more_matches: int

    def served(self) -> Dict[str, Any]:
        """As the market read serves it, camelCase."""
        return {
            "applicationId": self.application_id, "state": self.state, "shown": self.shown,
            "possibleMatches": [convert_keys_to_camel_case(match.model_dump())
                                for match in self.possible_matches],
            "moreMatches": self.more_matches,
        }


#: What a check and a decline store as ``shown_vendors``'s inputs, which a market read never serves:
#: ``discordVendors`` is the one copy a page or the export reads (T156 rereview note 8).
NOT_SERVED = ("vendor_states", "declined_matches")


def leave_out_what_is_not_served(market_document: Dict[str, Any]) -> None:
    """Serve a raw market document's connection without ``NOT_SERVED``, as a copy, so the
    document it was read from keeps them."""
    key = market_doc_key("discord")
    connection = market_document.get(key)
    if isinstance(connection, dict):
        left_out = {market_doc_key(field) for field in NOT_SERVED}
        market_document[key] = {
            field: value for field, value in connection.items() if field not in left_out}


def shown_vendors(
    market: Market, applications: Optional[Iterable[Dict[str, Any]]] = None,
) -> Dict[str, ShownVendor]:
    """Each vendor the last check kept, as a page shows them, by application id in the check's
    order; none before a check. The one statement of "Possible match" and "Check again", so the
    Vendors page, the drawer and the export agree (T156 review note 1).

    A state is read for the answer it kept, so an answer that now reads as another username was
    updated since (by an organizer's update, a confirmed match, the vendor's own edit or a
    re-import) and shows ``check_again``, with nothing offered, until the next check (T137 ticket
    28's note). ``applications`` are the market's, read here when not given.
    """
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
    """Whether ``answer``, the vendor's now, reads as another username than the one ``vendor``
    was checked for: compared as the check matches, tidied, so a change of case, spaces, a leading
    ``@`` or an old tag reads the same member. "No username" had nothing to read, so any username
    is new; any other state kept before the answer was kept beside it cannot tell."""
    now = tidied_username(answer) if isinstance(answer, str) else ""
    if vendor.state == NO_USERNAME:
        return bool(now)
    if vendor.answer is None:
        return False
    return tidied_username(vendor.answer) != now


def decline_match(
    market_id: str, application_id: str, body: Dict[str, Any], requesting_user: str,
) -> None:
    """The organizer says a member offered as a possible match is not this vendor (E46/F01/S05).

    The vendor stays "Not found", and the member is never offered to them again on this server.
    Asks the rows confirming asks: "Update a vendor's info", and "Update info the assignment or
    price reads" too where a price group reads the username question, since answering an offer is
    the vendor's info, not the check. Only a member the last check offered to this vendor may be
    declined.
    """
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

    # By the application's id as a check stored it, so the key is one of the market's own.
    key = f"{market_doc_key('discord')}.{market_doc_key('declined_matches')}.{vendor.application_id}"
    write_market(market, {"$addToSet": {key: offered.username}}, holds=(_discord_key("guild_id"),))

    application = ApplicationsApi.find_application_by_id(vendor.application_id) or {}
    email = str(application.get(ApplicationsApi.APPLICANT_EMAIL_FIELD) or "").strip().lower()
    # Under "Update a vendor's info" alone, as confirming records: the row a price group's
    # question asks is a check.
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
    """Each vendor's application id, address, answer as the organizer reads it (None when it is
    not a string) and tidied username, in the order the market's applications are read: one main
    application each."""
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
    """Forget the server, its role and its invite link; keep the username question, which is about
    the market's form. The bot stays in the server until someone removes it there: another market
    may still use it."""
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
    """Whether ``state`` is the one this session started, for this market, by this person: a
    second account signed in on the same browser cannot finish what the first one began."""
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
    """A choice's value: a string, or null for none. Anything else is refused, never queried."""
    if body.get(key) is None:
        return ""
    value = string_field(body, key)
    if value is None:
        raise BadRequestError(f"{key} must be a string.")
    return value


def asked_username_question(market: Market) -> Optional[str]:
    """The card's username question while the form still asks it as a text question, else None:
    a check asks for it again then (``USERNAME_QUESTION_GONE``)."""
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
    """Write the card's change, recorded through the asking that let it in, holding each field it
    changes as the market was loaded with it, so a change another tab saved to the same field
    meanwhile is not undone; a field it does not change, saved meanwhile, stands beside it.

    Raises:
        MarketChanged: the market moved, or a field this changes was changed, since it was
            loaded; nothing was written.
    """
    # A change of server forgets what was about the old one, and a change of the username question
    # what the check and the last run read against the old one (``CHECK_FIELDS``), whatever
    # ``before`` read of them: a check or a run may have written its fields after ``before`` was
    # loaded, so what is forgotten is not held.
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
        # A market the product creates stores ``discord: null``, and Mongo cannot create a field
        # under an explicit null parent: the first connection writes the whole sub-document,
        # holding the none it read.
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
    """The card's fields as the history keeps them: the question by its label as well as its key,
    since the history reads it by its label and the form may lose the question later."""
    labels = {field.key: field.label for field in (
        market.application_form.fields if market.application_form else [])}
    recorded = {field: getattr(connection, field) for field in RECORDED_FIELDS}
    recorded["username_question_label"] = labels.get(connection.username_question or "")
    return recorded
