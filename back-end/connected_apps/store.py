"""Single owner of ``connected_apps`` and ``connected_app_tokens``: what an organizer has connected (T847).

A **connection** is one document in ``connected_apps``: the account that allowed an app, the login id
that account held, the app (``client_id``, ``client_name``), the scopes granted and the resource they
were granted for. It is made once, from a request the organizer allowed (``connect``), and it ends
when the organizer disconnects it, when its refresh token is replayed or revoked, when the account
ends it (``end_all``), or when it has no refresh token left to live by (a TTL on
``refresh_expires_at``).

A **token** is one document in ``connected_app_tokens``, ``access`` (an hour) or ``refresh`` (thirty
days from issue), kept under the SHA-256 of a random secret, as an organizer's sign-in is
(``organizer_sessions``): a copy of the database connects nobody. A refresh token is **rotated**, never
reused: the exchange marks it ``rotated_at`` in one conditional write and issues a new pair, so of two
refreshes of one token one rotates and the other finds it rotated; a rotated token presented again
ends the whole connection, because two holders of one refresh token mean it leaked.

**A connection is live only while its account is** (ADR 0029's rule for a sign-in, kept here): the
account exists and still holds the login id the connection was made under. The one write that
replaces the login id (a password reset, Sign out everywhere) ends every connection at once, and
``end_all`` clears what is left, as it does for an organizer's sign-ins. ``check`` is that live check.

**Use writes at most hourly.** ``check`` stamps ``last_used_at`` only when the last stamp is an hour
old, so a busy connection is not a write per request.

Nothing else reads or writes either collection; ``consent`` keeps the request a code is redeemed from.
"""
import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from pymongo import ReturnDocument
from pymongo.errors import PyMongoError

from connected_apps import config
from connected_apps.consent import host_of
from db_config import get_database

CONNECTIONS_COLLECTION = "connected_apps"
TOKENS_COLLECTION = "connected_app_tokens"

ACCESS = "access"
REFRESH = "refresh"

#: The indexes the boot builds (``ensure_connected_app_store_indexes``), by name.
CONNECTION_EXPIRY_INDEX = "connected_app_refresh_expires_at"
CONNECTION_USER_INDEX = "connected_app_user"
TOKEN_EXPIRY_INDEX = "connected_app_token_expires_at"
TOKEN_CONNECTION_INDEX = "connected_app_token_connection"

#: How many random bytes a token holds.
SECRET_BYTES = 32

#: How often ``check`` writes ``last_used_at`` for a connection in use.
LAST_USED_EVERY = timedelta(hours=1)

db = get_database()
connections_collection = db[CONNECTIONS_COLLECTION]
tokens_collection = db[TOKENS_COLLECTION]


class ConnectedAppStoreIndexError(RuntimeError):
    """The connections and their tokens cannot be indexed, so the process refuses to boot."""


def now() -> datetime:
    """The current time, in UTC; a function so a test can move the clock."""
    return datetime.now(timezone.utc)


def _hash(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def _account_login_id(user_id: Any) -> Optional[str]:
    """The login id the account holds now, or None when there is no such account.

    ``api.users`` owns the accounts and imports this module to end connections, so it is read here.
    """
    from api import users as UsersApi

    account = UsersApi.users_collection.find_one({"id": user_id}, {"login_id": 1})
    return None if account is None else account.get("login_id")


def _issue(connection_id: str, kind: str, scopes: List[str], lifetime: timedelta) -> str:
    """Keep a new token of the connection by its hash; the secret for the app to hold."""
    secret = secrets.token_urlsafe(SECRET_BYTES)
    tokens_collection.insert_one({
        "_id": _hash(secret),
        "kind": kind,
        "connection_id": connection_id,
        "scopes": list(scopes),
        "expires_at": now() + lifetime,
        "rotated_at": None,
    })
    return secret


def _answer(access: str, scopes: List[str], refresh: Optional[str]) -> Dict[str, Any]:
    """The token endpoint's answer to a good exchange, as RFC 6749 section 5.1 shapes it."""
    answer: Dict[str, Any] = {
        "access_token": access,
        "token_type": "Bearer",
        "expires_in": int(config.ACCESS_TOKEN_LIFETIME.total_seconds()),
        "scope": " ".join(scopes),
    }
    if refresh is not None:
        answer["refresh_token"] = refresh
    return answer


def _issue_pair(
        connection_id: str, scopes: List[str], refresh_scopes: Optional[List[str]],
        lives_until: datetime) -> Optional[Dict[str, Any]]:
    """Issue a connection's tokens and confirm it after: the token answer, or None, and no token
    left, when the connection ended while they were issued.

    The access token, then the refresh token when ``refresh_scopes`` is given, then the connection's
    ``refresh_expires_at`` set to ``lives_until``. Whatever ends a connection deletes it before its
    tokens, and its delete of the tokens may run between the two inserts, leaving one of them. So
    the confirm runs after both: when it matches the connection, an ending's delete of its tokens
    comes after both inserts, so it leaves no half pair; when it matches nothing, this deletes the
    pair.
    The pair is whole or gone, never half.
    """
    access = _issue(connection_id, ACCESS, scopes, config.ACCESS_TOKEN_LIFETIME)
    refresh = None if refresh_scopes is None else _issue(
        connection_id, REFRESH, refresh_scopes, config.REFRESH_TOKEN_LIFETIME)
    confirmed = connections_collection.update_one(
        {"_id": connection_id}, {"$set": {"refresh_expires_at": lives_until}})
    if confirmed.matched_count == 0:
        issued = [_hash(secret) for secret in (access, refresh) if secret is not None]
        tokens_collection.delete_many({"_id": {"$in": issued}})
        return None
    return _answer(access, scopes, refresh)


def connect(request: Dict[str, Any]) -> Optional[tuple]:
    """Make the connection a redeemed request allowed: ``(connection id, the token answer)``.

    A refresh token is issued only when ``offline_access`` was granted. A connection without one has
    nothing to live by after its access token, so it ends with it. None, and no connection, when the
    account is gone or no longer holds the login id it allowed the request under, or when the
    connection ended while its tokens were issued.
    """
    login_id = _account_login_id(request["user_id"])
    if not login_id or login_id != request["login_id"]:
        return None
    at = now()
    scopes = list(request["granted_scopes"])
    refreshable = config.REFRESH_SCOPE in scopes
    connection_id = str(uuid.uuid4())
    lives_until = at + (
        config.REFRESH_TOKEN_LIFETIME if refreshable else config.ACCESS_TOKEN_LIFETIME)
    connections_collection.insert_one({
        "_id": connection_id,
        "user_id": request["user_id"],
        "login_id": request["login_id"],
        "client_id": request["client_id"],
        "client_name": request["client_name"],
        "scopes": scopes,
        "resource": request["resource"],
        "created_at": at,
        "last_used_at": None,
        "refresh_expires_at": lives_until,
    })
    answer = _issue_pair(connection_id, scopes, scopes if refreshable else None, lives_until)
    if answer is None:
        return None
    return connection_id, answer


def _end_connection(connection_id: str) -> None:
    """Delete a connection, then its tokens: the connection first, since a token is live only
    through it, so a failure between the two leaves nothing that answers."""
    connections_collection.delete_one({"_id": connection_id})
    tokens_collection.delete_many({"connection_id": connection_id})


def end_connection(connection_id: Any) -> None:
    """End the connection with this id, whoever's it is (a replayed code or refresh token)."""
    if isinstance(connection_id, str) and connection_id:
        _end_connection(connection_id)


def end(connection_id: Any, user_id: Any) -> bool:
    """End the account's own connection; false when it has none by that id (another's included)."""
    if not (isinstance(connection_id, str) and connection_id and user_id):
        return False
    gone = connections_collection.delete_one({"_id": connection_id, "user_id": user_id})
    if gone.deleted_count == 0:
        return False
    tokens_collection.delete_many({"connection_id": connection_id})
    return True


def end_all(user_id: Any) -> int:
    """End every connection of the account; how many there were."""
    if not user_id:
        return 0
    ids = [held["_id"] for held in connections_collection.find({"user_id": user_id}, {"_id": 1})]
    if not ids:
        return 0
    connections_collection.delete_many({"user_id": user_id})
    tokens_collection.delete_many({"connection_id": {"$in": ids}})
    return len(ids)


def _live_connection(connection_id: Any) -> Optional[Dict[str, Any]]:
    """The connection, when it exists and its account exists with the login id it was made under."""
    connection = connections_collection.find_one({"_id": connection_id})
    if connection is None:
        return None
    login_id = _account_login_id(connection["user_id"])
    if not login_id or login_id != connection["login_id"]:
        return None
    return connection


def check(access_token: Any) -> Optional[Dict[str, Any]]:
    """The connection an access token speaks for, or None: unknown, expired, not an access token, or
    its connection is not live.

    ``{"connection_id", "user_id", "client_id", "client_name", "resource", "scopes"}``, the scopes
    being the token's own.
    Writes ``last_used_at`` at most once an hour.
    """
    if not isinstance(access_token, str) or not access_token:
        return None
    token = tokens_collection.find_one(
        {"_id": _hash(access_token), "kind": ACCESS, "expires_at": {"$gt": now()}})
    if token is None:
        return None
    connection = _live_connection(token["connection_id"])
    if connection is None:
        return None
    at = now()
    connections_collection.update_one(
        {"_id": connection["_id"],
         "$or": [{"last_used_at": None}, {"last_used_at": {"$lt": at - LAST_USED_EVERY}}]},
        {"$set": {"last_used_at": at}})
    return {
        "connection_id": connection["_id"], "user_id": connection["user_id"],
        "client_id": connection["client_id"], "client_name": connection["client_name"],
        "resource": connection["resource"], "scopes": list(token["scopes"]),
    }


class Refused(Exception):
    """A grant that cannot be given; ``error`` is the OAuth error the endpoint answers with."""

    def __init__(self, error: str, description: str):
        super().__init__(description)
        self.error = error
        self.description = description


INVALID_REFRESH = "The refresh token is not valid."


def rotate(
        refresh_token: str, client_id: str, scope: Optional[str],
        resource: Optional[str]) -> Dict[str, Any]:
    """Exchange a refresh token for a new pair; raises ``Refused`` when it cannot be.

    ``scope`` may only narrow, and only the new access token: the new refresh token keeps the
    connection's scopes, so a narrow refresh does not narrow the connection. The old token is marked
    in one conditional write, so of two refreshes of it one rotates; the other, and any later
    presentation of it, ends the connection.
    """
    token = tokens_collection.find_one({"_id": _hash(refresh_token), "kind": REFRESH})
    if token is None:
        raise Refused("invalid_grant", INVALID_REFRESH)
    connection = connections_collection.find_one({"_id": token["connection_id"]})
    if connection is None or connection["client_id"] != client_id:
        raise Refused("invalid_grant", INVALID_REFRESH)
    if token.get("rotated_at") is not None:
        _end_connection(connection["_id"])
        raise Refused("invalid_grant", INVALID_REFRESH)
    if token["expires_at"].replace(tzinfo=timezone.utc) <= now():
        raise Refused("invalid_grant", INVALID_REFRESH)
    if _live_connection(connection["_id"]) is None:
        raise Refused("invalid_grant", INVALID_REFRESH)
    if resource is not None and resource != connection["resource"]:
        raise Refused("invalid_target", "The resource is not the one this connection was made for.")
    scopes = list(token["scopes"])
    if scope is not None:
        asked = scope.split()
        if not asked or any(name not in scopes for name in asked):
            raise Refused("invalid_scope", "The scope is wider than what was granted.")
        scopes = [name for name in scopes if name in asked]
    rotated = tokens_collection.find_one_and_update(
        {"_id": token["_id"], "rotated_at": None, "expires_at": {"$gt": now()}},
        {"$set": {"rotated_at": now()}},
        return_document=ReturnDocument.BEFORE,
    )
    if rotated is None:
        _end_connection(connection["_id"])
        raise Refused("invalid_grant", INVALID_REFRESH)
    answer = _issue_pair(
        connection["_id"], scopes, token["scopes"], now() + config.REFRESH_TOKEN_LIFETIME)
    if answer is None:
        # The connection ended while the pair was issued: the replay of this very token, or a
        # disconnect.
        raise Refused("invalid_grant", INVALID_REFRESH)
    return answer


def revoke(token: Any, client_id: Any = None) -> None:
    """Revoke a token (RFC 7009): a refresh token ends its connection, an access token ends itself.

    Quiet for a token that is unknown, already gone, or issued to another client: the caller is
    answered the same, so the endpoint is no way to learn which tokens exist.
    """
    if not isinstance(token, str) or not token:
        return
    held = tokens_collection.find_one({"_id": _hash(token)})
    if held is None:
        return
    if client_id is not None:
        connection = connections_collection.find_one({"_id": held["connection_id"]})
        if connection is None or connection["client_id"] != client_id:
            return
    if held["kind"] == REFRESH:
        _end_connection(held["connection_id"])
    else:
        tokens_collection.delete_one({"_id": held["_id"]})


def _iso(moment: Optional[datetime]) -> Optional[str]:
    """A stored time as the API writes one: ISO 8601 in UTC (the driver reads naive times)."""
    if moment is None:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.isoformat()


def listing(user_id: Any) -> List[Dict[str, Any]]:
    """The account's connections, newest first, as ``GET /connected-apps`` answers them."""
    held = connections_collection.find({"user_id": user_id}).sort("created_at", -1)
    return [{
        "id": connection["_id"],
        "clientName": connection["client_name"],
        "clientHost": host_of(connection["client_id"]),
        "scopes": list(connection["scopes"]),
        "connectedAt": _iso(connection["created_at"]),
        "lastUsedAt": _iso(connection.get("last_used_at")),
    } for connection in held]


def ensure_connected_app_store_indexes() -> None:
    """Build the TTL indexes that remove an ended connection and an expired token, and the indexes
    ``listing``, ``end_all`` and ``end_connection`` read by.

    Raises ``ConnectedAppStoreIndexError`` when it cannot; ``app.py``'s boot refuses to start on it.
    """
    try:
        connections_collection.create_index(
            [("refresh_expires_at", 1)], expireAfterSeconds=0, name=CONNECTION_EXPIRY_INDEX)
        connections_collection.create_index([("user_id", 1)], name=CONNECTION_USER_INDEX)
        tokens_collection.create_index(
            [("expires_at", 1)], expireAfterSeconds=0, name=TOKEN_EXPIRY_INDEX)
        tokens_collection.create_index([("connection_id", 1)], name=TOKEN_CONNECTION_INDEX)
    except PyMongoError as exc:
        # The driver's message is not repeated, nor kept as the cause, as the other boot checks do.
        raise ConnectedAppStoreIndexError(
            f"Could not build the indexes on {CONNECTIONS_COLLECTION} and {TOKENS_COLLECTION} "
            f"({type(exc).__name__}, code {getattr(exc, 'code', None)}): without them an ended "
            f"connection is never removed and ending an account's connections scans every one."
        ) from None
