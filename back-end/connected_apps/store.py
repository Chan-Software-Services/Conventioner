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

CONNECTION_EXPIRY_INDEX = "connected_app_refresh_expires_at"
CONNECTION_USER_INDEX = "connected_app_user"
TOKEN_EXPIRY_INDEX = "connected_app_token_expires_at"
TOKEN_CONNECTION_INDEX = "connected_app_token_connection"

SECRET_BYTES = 32

LAST_USED_EVERY = timedelta(hours=1)

db = get_database()
connections_collection = db[CONNECTIONS_COLLECTION]
tokens_collection = db[TOKENS_COLLECTION]


class ConnectedAppStoreIndexError(RuntimeError):
    pass


def now() -> datetime:
    return datetime.now(timezone.utc)


def _hash(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def _account_login_id(user_id: Any) -> Optional[str]:
    from api import users as UsersApi

    account = UsersApi.users_collection.find_one({"id": user_id}, {"login_id": 1})
    return None if account is None else account.get("login_id")


def _issue(connection_id: str, kind: str, scopes: List[str], lifetime: timedelta) -> str:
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
    connections_collection.delete_one({"_id": connection_id})
    tokens_collection.delete_many({"connection_id": connection_id})


def end_connection(connection_id: Any) -> None:
    if isinstance(connection_id, str) and connection_id:
        _end_connection(connection_id)


def end(connection_id: Any, user_id: Any) -> bool:
    if not (isinstance(connection_id, str) and connection_id and user_id):
        return False
    gone = connections_collection.delete_one({"_id": connection_id, "user_id": user_id})
    if gone.deleted_count == 0:
        return False
    tokens_collection.delete_many({"connection_id": connection_id})
    return True


def end_all(user_id: Any) -> int:
    if not user_id:
        return 0
    ids = [held["_id"] for held in connections_collection.find({"user_id": user_id}, {"_id": 1})]
    if not ids:
        return 0
    connections_collection.delete_many({"user_id": user_id})
    tokens_collection.delete_many({"connection_id": {"$in": ids}})
    return len(ids)


def _live_connection(connection_id: Any) -> Optional[Dict[str, Any]]:
    connection = connections_collection.find_one({"_id": connection_id})
    if connection is None:
        return None
    login_id = _account_login_id(connection["user_id"])
    if not login_id or login_id != connection["login_id"]:
        return None
    return connection


def check(access_token: Any) -> Optional[Dict[str, Any]]:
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

    def __init__(self, error: str, description: str):
        super().__init__(description)
        self.error = error
        self.description = description


INVALID_REFRESH = "The refresh token is not valid."


def rotate(
        refresh_token: str, client_id: str, scope: Optional[str],
        resource: Optional[str]) -> Dict[str, Any]:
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
        raise Refused("invalid_grant", INVALID_REFRESH)
    return answer


def revoke(token: Any, client_id: Any = None) -> None:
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
    if moment is None:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.isoformat()


def listing(user_id: Any) -> List[Dict[str, Any]]:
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
    try:
        connections_collection.create_index(
            [("refresh_expires_at", 1)], expireAfterSeconds=0, name=CONNECTION_EXPIRY_INDEX)
        connections_collection.create_index([("user_id", 1)], name=CONNECTION_USER_INDEX)
        tokens_collection.create_index(
            [("expires_at", 1)], expireAfterSeconds=0, name=TOKEN_EXPIRY_INDEX)
        tokens_collection.create_index([("connection_id", 1)], name=TOKEN_CONNECTION_INDEX)
    except PyMongoError as exc:
        raise ConnectedAppStoreIndexError(
            f"Could not build the indexes on {CONNECTIONS_COLLECTION} and {TOKENS_COLLECTION} "
            f"({type(exc).__name__}, code {getattr(exc, 'code', None)}): without them an ended "
            f"connection is never removed and ending an account's connections scans every one."
        ) from None
