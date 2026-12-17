import base64
import hashlib
import ipaddress
import re
import secrets
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, List, Optional
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pymongo import ReturnDocument
from pymongo.errors import PyMongoError

from connected_apps import config
from db_config import get_database

REQUESTS_COLLECTION = "connected_app_requests"
EXPIRES_AT_FIELD = "expires_at"
EXPIRY_INDEX = "connected_app_request_expires_at"
CODE_INDEX = "connected_app_request_code"

ASKED = "asked"
ALLOWED = "allowed"
DENIED = "denied"
USED = "used"

ENDED_SENTENCE = "This connection request has ended. Start again from the app."

DENIED_DESCRIPTION = "The organizer did not allow the connection."

requests_collection = get_database()[REQUESTS_COLLECTION]


class ConnectedAppRequestIndexError(Exception):
    pass


def ensure_connected_app_request_indexes() -> None:
    try:
        requests_collection.create_index(
            [(EXPIRES_AT_FIELD, 1)], expireAfterSeconds=0, name=EXPIRY_INDEX,
        )
        requests_collection.create_index([("code_hash", 1)], name=CODE_INDEX)
    except PyMongoError as exc:
        raise ConnectedAppRequestIndexError(
            f"Could not build the indexes on {REQUESTS_COLLECTION} "
            f"({type(exc).__name__}, code {getattr(exc, 'code', None)}): without them an expired "
            f"request is never removed and a code is found by a scan."
        ) from None


def now() -> datetime:
    return datetime.now(timezone.utc)


def _hash(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def _is_loopback(host: Optional[str]) -> bool:
    if host is None:
        return False
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def redirect_matches(registered: Iterable[str], asked: Any) -> bool:
    if not isinstance(asked, str) or not asked:
        return False
    return any(address == asked or _same_but_the_port(address, asked) for address in registered)


def _same_but_the_port(registered: str, asked: str) -> bool:
    try:
        kept, wanted = urlsplit(registered), urlsplit(asked)
        kept.port, wanted.port
    except ValueError:
        return False
    return (
        kept.scheme == wanted.scheme == "http" and _is_loopback(kept.hostname)
        and kept.hostname == wanted.hostname and kept.path == wanted.path
        and kept.query == wanted.query and not kept.fragment and not wanted.fragment)


def normalise_scopes(raw: Optional[str]) -> List[str]:
    if not (raw or "").strip():
        return list(config.SCOPES)
    asked = set(raw.split())
    known = [scope for scope in config.SCOPES if scope in asked]
    if config.READ_SCOPE not in known:
        known.insert(0, config.READ_SCOPE)
    return known


def host_of(address: str) -> str:
    parts = urlsplit(address)
    host = parts.hostname or ""
    if ":" in host:
        host = f"[{host}]"
    try:
        port = parts.port
    except ValueError:
        port = None
    return f"{host}:{port}" if port is not None else host


def _redirect_with(redirect_uri: str, parameters: Dict[str, Optional[str]]) -> str:
    parts = urlsplit(redirect_uri)
    query = parse_qsl(parts.query, keep_blank_values=True)
    query += [(name, value) for name, value in parameters.items() if value is not None]
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))


def error_redirect(
        redirect_uri: str, state: Optional[str], error: str, description: str) -> str:
    return _redirect_with(redirect_uri, {
        "error": error, "error_description": description, "state": state, "iss": config.issuer(),
    })


def ask(
        *, client_id: str, client_name: str, redirect_uri: str, code_challenge: str,
        scopes: List[str], state: Optional[str], resource: str) -> str:
    request_id = secrets.token_urlsafe(32)
    created_at = now()
    requests_collection.insert_one({
        "_id": _hash(request_id),
        "client_id": client_id,
        "client_name": client_name,
        "redirect_uri": redirect_uri,
        "code_challenge": code_challenge,
        "scopes": list(scopes),
        "state": state,
        "resource": resource,
        "created_at": created_at,
        EXPIRES_AT_FIELD: created_at + config.REQUEST_LIFETIME,
        "status": ASKED,
        "user_id": None,
        "code_hash": None,
    })
    return request_id


def _live(request_id: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(request_id, str) or not request_id:
        return None
    return {"_id": _hash(request_id), "status": ASKED, EXPIRES_AT_FIELD: {"$gt": now()}}


def read(request_id: Any) -> Optional[Dict[str, Any]]:
    live = _live(request_id)
    return None if live is None else requests_collection.find_one(live)


def allow(request_id: Any, *, changes: bool, user_id: str, login_id: str) -> Optional[str]:
    request = read(request_id)
    if request is None:
        return None
    asked = request["scopes"]
    granted = [
        scope for scope in config.SCOPES
        if scope in asked and (scope != config.WRITE_SCOPE or changes is True)]
    code = secrets.token_urlsafe(32)
    at = now()
    answered = requests_collection.find_one_and_update(
        _live(request_id),
        {"$set": {
            "status": ALLOWED, "granted_scopes": granted, "user_id": user_id, "login_id": login_id,
            "code_hash": _hash(code), "code_expires_at": at + config.CODE_LIFETIME,
            EXPIRES_AT_FIELD: at + config.REQUEST_LIFETIME,
        }},
        return_document=ReturnDocument.AFTER,
    )
    if answered is None:
        return None
    return _redirect_with(answered["redirect_uri"], {
        "code": code, "state": answered.get("state"), "iss": config.issuer(),
    })


def deny(request_id: Any) -> Optional[str]:
    live = _live(request_id)
    if live is None:
        return None
    answered = requests_collection.find_one_and_update(
        live, {"$set": {"status": DENIED}}, return_document=ReturnDocument.AFTER)
    if answered is None:
        return None
    return error_redirect(
        answered["redirect_uri"], answered.get("state"), "access_denied", DENIED_DESCRIPTION)


def challenge_of(code_verifier: str) -> str:
    digest = hashlib.sha256(code_verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


_VERIFIER_SHAPE = re.compile(r"[A-Za-z0-9._~-]{43,128}")


def redeem(
        code: str, *, client_id: str, redirect_uri: str, resource: str,
        code_verifier: str) -> Optional[Dict[str, Any]]:
    if not _VERIFIER_SHAPE.fullmatch(code_verifier):
        return None
    return requests_collection.find_one_and_update(
        {
            "code_hash": _hash(code), "status": ALLOWED, "code_expires_at": {"$gt": now()},
            "client_id": client_id, "redirect_uri": redirect_uri, "resource": resource,
            "code_challenge": challenge_of(code_verifier),
        },
        {"$set": {"status": USED, "used_at": now()}},
        return_document=ReturnDocument.AFTER,
    )


def connected(code: str, connection_id: str) -> None:
    requests_collection.update_one(
        {"code_hash": _hash(code), "status": USED}, {"$set": {"connection_id": connection_id}})


def replayed(code: str) -> Optional[str]:
    used = requests_collection.find_one({"code_hash": _hash(code), "status": USED})
    return None if used is None else used.get("connection_id")
