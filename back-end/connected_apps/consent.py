"""Single owner of the ``connected_app_requests`` collection: a connected app's request for consent (T847).

An app sends the organizer's browser to ``/oauth/authorize``. A good request is kept here, under the
hash of a random id the browser is sent on with, for ``REQUEST_LIFETIME``. The consent screen reads it
and the organizer answers it once: ``asked`` becomes ``allowed`` (a code, kept as its hash, that lives
``CODE_LIFETIME``) or ``denied``. An ``allowed`` request is redeemed once by the app's token request
and becomes ``used``, which is how a second use of the code is told from a code never given. Nothing
else reads or writes the collection.

**An answer is one conditional write.** ``asked`` and not yet expired is the filter of the write that
answers, so a double click, a replayed request and a second tab cannot answer it twice: the loser
matches nothing and is told the request has ended, as it is for an expired request and an unknown id.

**A redemption is one conditional write too.** The code, its app, redirect, resource and verifier are
all in the filter, so a caller who cannot use a code does not spend it, and of two redemptions of one
good code one wins; the loser, and any later use, is refused (``replayed`` finds the connection the
code made, so the store can end it).

**No secret is kept.** The request id and the code are random and kept as their SHA-256 hashes only;
the stored hash of a request id is not an id that answers (the id is hashed once more to be found).
A TTL index removes a request ``REQUEST_LIFETIME`` after it was made, or after it was allowed.

**A redirect is trusted only once matched.** ``redirect_matches`` is the one place that decides
whether an address is one the client registered; ``error_redirect`` and ``_redirect_with`` build every
address a browser is sent back to, keeping the redirect's own query and adding to it.
"""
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

#: What every route that finds no live request to answer says: expired, answered or never made.
ENDED_SENTENCE = "This connection request has ended. Start again from the app."

#: Shown to the app when the organizer cancels; never anything the app sent.
DENIED_DESCRIPTION = "The organizer did not allow the connection."

requests_collection = get_database()[REQUESTS_COLLECTION]


class ConnectedAppRequestIndexError(Exception):
    """The indexes on ``connected_app_requests`` could not be built."""


def ensure_connected_app_request_indexes() -> None:
    """Build the TTL index that removes a request once it has expired, and the index on ``code_hash``.

    The exchange of a code and a replay of one look a request up by its code's hash.

    Raises ``ConnectedAppRequestIndexError`` when it cannot; ``app.py``'s boot refuses to start on it.
    """
    try:
        requests_collection.create_index(
            [(EXPIRES_AT_FIELD, 1)], expireAfterSeconds=0, name=EXPIRY_INDEX,
        )
        requests_collection.create_index([("code_hash", 1)], name=CODE_INDEX)
    except PyMongoError as exc:
        # The driver's message is not repeated, nor kept as the cause, as the other boot checks do.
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
    """Whether ``asked`` is an address the client registered.

    An exact match, but for a registered ``http`` loopback address (127.0.0.1, ``localhost`` or
    ``::1``), which matches any port with the same scheme, host, path and query (RFC 8252): a native
    app listens on a port it is given at run time.
    """
    if not isinstance(asked, str) or not asked:
        return False
    return any(address == asked or _same_but_the_port(address, asked) for address in registered)


def _same_but_the_port(registered: str, asked: str) -> bool:
    try:
        kept, wanted = urlsplit(registered), urlsplit(asked)
        kept.port, wanted.port  # a port that is no number is no address
    except ValueError:
        return False
    return (
        kept.scheme == wanted.scheme == "http" and _is_loopback(kept.hostname)
        and kept.hostname == wanted.hostname and kept.path == wanted.path
        and kept.query == wanted.query and not kept.fragment and not wanted.fragment)


def normalise_scopes(raw: Optional[str]) -> List[str]:
    """The scopes this server knows out of those asked, in its own order, with ``markets:read`` added.

    None, or an empty ``scope``, asks for all three; unknown scopes are ignored; ``markets:write``
    never stands without ``markets:read``.
    """
    if not (raw or "").strip():
        return list(config.SCOPES)
    asked = set(raw.split())
    known = [scope for scope in config.SCOPES if scope in asked]
    if config.READ_SCOPE not in known:
        known.insert(0, config.READ_SCOPE)
    return known


def host_of(address: str) -> str:
    """The host of an address, with its port when it names one: what the organizer is shown."""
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
    """``redirect_uri`` with ``parameters`` added to its own query; a None value is left out."""
    parts = urlsplit(redirect_uri)
    query = parse_qsl(parts.query, keep_blank_values=True)
    query += [(name, value) for name, value in parameters.items() if value is not None]
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))


def error_redirect(
        redirect_uri: str, state: Optional[str], error: str, description: str) -> str:
    """The address an OAuth error is sent back to: ``error``, ``error_description``, ``state`` (when
    the app sent one) and the issuer (RFC 9207), beside the redirect's own query."""
    return _redirect_with(redirect_uri, {
        "error": error, "error_description": description, "state": state, "iss": config.issuer(),
    })


def ask(
        *, client_id: str, client_name: str, redirect_uri: str, code_challenge: str,
        scopes: List[str], state: Optional[str], resource: str) -> str:
    """Keep a good request for ten minutes and return the id the browser is sent on with."""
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
    """The filter of a request still to be answered, or None for an id that cannot be one."""
    if not isinstance(request_id, str) or not request_id:
        return None
    return {"_id": _hash(request_id), "status": ASKED, EXPIRES_AT_FIELD: {"$gt": now()}}


def read(request_id: Any) -> Optional[Dict[str, Any]]:
    """The request still to be answered, or None: expired, answered, or never made."""
    live = _live(request_id)
    return None if live is None else requests_collection.find_one(live)


def allow(request_id: Any, *, changes: bool, user_id: str, login_id: str) -> Optional[str]:
    """Allow the request: the address to send the browser on to, or None when it has ended.

    Grants ``markets:read`` always, ``markets:write`` only when the app asked for it and ``changes``
    is true, and ``offline_access`` when asked. Stores the hash of a code that lives sixty seconds,
    and keeps the request ten minutes from now, so it outlives its code and a replay can find it.
    """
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
    """Deny the request: the address to send the browser on to, or None when it has ended."""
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
    """The S256 code challenge of a verifier: ``BASE64URL(SHA256(verifier))`` without padding."""
    digest = hashlib.sha256(code_verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


#: RFC 7636's shape of a verifier: 43 to 128 characters of unreserved characters.
_VERIFIER_SHAPE = re.compile(r"[A-Za-z0-9._~-]{43,128}")


def redeem(
        code: str, *, client_id: str, redirect_uri: str, resource: str,
        code_verifier: str) -> Optional[Dict[str, Any]]:
    """Use a code once: the request it was given for, now ``used``, or None.

    The code, the app, its redirect, the resource and the verifier are all the filter of one
    conditional write, so a code that is wrong in any of them, expired or already used matches
    nothing and is not spent by a caller who cannot use it, and of two redemptions of one good code
    one wins.
    """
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
    """Record on the used request the connection its code made, so a second use can end it."""
    requests_collection.update_one(
        {"code_hash": _hash(code), "status": USED}, {"$set": {"connection_id": connection_id}})


def replayed(code: str) -> Optional[str]:
    """The connection a code made, when the code was used before; else None."""
    used = requests_collection.find_one({"code_hash": _hash(code), "status": USED})
    return None if used is None else used.get("connection_id")
