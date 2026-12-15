"""A connected app's client document: the JSON an app's client id points at, fetched with care.

A connected app (Claude, ChatGPT) names itself by the address of its own document, a Client ID
Metadata Document. The authorization request that carries it is public, so any visitor can make this
server fetch any address they like. ``read`` therefore treats the address as hostile:

- the id is a plain ``https://`` address with a path, at most 512 ASCII characters, with no
  fragment or user info and no port but 443 (``check_client_id``);
- the host is resolved once and every address it resolves to must be a public one, so a name that
  answers one public and one private address is refused whole;
- the connection is made to the address that was vetted, with the host name only for TLS (the
  certificate is checked against it) and for ``Host``, so a second resolution cannot swap it;
- no redirect is followed, the answer must be a 200 of a JSON type, uncompressed, of at most
  64 KiB, and the whole fetch (resolving the host, connecting, the TLS handshake's operations, the
  headers and the body) has 5 seconds, a deadline each step is given what is left of, so a host
  that drips bytes or a name server that stalls cannot hold a worker;
- the document is validated down to the three things a consent screen shows, and a document that
  fails any rule is refused, never cached, and not repeated in the refusal.

A valid document is kept in ``client_documents`` by its address for the ``max-age`` it answered
with, clamped to 5 minutes to 24 hours (an hour without one), and the lookup ignores an entry past
``expires_at`` whether or not the TTL index has removed it yet. A failure is never kept: the next
request asks again.

**The fake is on only when asked for twice**: ``CLIENT_DOCUMENT_FAKE`` set true, and only under
``ALLOW_INSECURE_LOCAL_DEV`` (``utils.deployment``), as ``discord_fake`` is. A local stack and its
E2E cannot reach a public ``https://`` client id, so with it on the document is read from
``fake_client_documents`` (``{_id: <client id>, document: {...}}``) and validated as a fetched one
is, and nothing is fetched or cached. Each use is logged as the hatch logs every defense it turns
off.
"""
import ipaddress
import json
import logging
import re
import socket
import ssl
import threading
import time
import unicodedata
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlsplit

from pymongo.errors import PyMongoError

from db_config import get_database
from utils.deployment import insecure_local_dev, switch_on, warn_insecure_local_dev

logger = logging.getLogger(__name__)

CLIENT_DOCUMENTS_COLLECTION = "client_documents"
EXPIRES_AT_FIELD = "expires_at"
#: The index the boot builds (``ensure_client_document_indexes``), by name.
EXPIRY_INDEX = "client_document_ttl"

FAKE_VAR = "CLIENT_DOCUMENT_FAKE"
FAKE_COLLECTION = "fake_client_documents"

MAX_CLIENT_ID_LENGTH = 512
FETCH_SECONDS = 5.0
MAX_DOCUMENT_BYTES = 64 * 1024
#: The most a status line and headers may take.
MAX_HEAD_BYTES = 16 * 1024
#: The most a read from the socket asks for.
_READ_BYTES = 8192
MIN_CACHE_SECONDS = 5 * 60
MAX_CACHE_SECONDS = 24 * 60 * 60
DEFAULT_CACHE_SECONDS = 60 * 60

MAX_NAME_LENGTH = 100
MAX_REDIRECT_URIS = 20
MAX_REDIRECT_URI_LENGTH = 2048
_LOOPBACK_REDIRECT_HOSTS = ("127.0.0.1", "localhost", "::1")
_HOST_NAME = re.compile(r"[a-z0-9.-]+")


class ClientDocumentIndexError(RuntimeError):
    """The client documents cannot be indexed, so the process refuses to boot."""


class ClientDocumentRefused(Exception):
    """The client id, the fetch or the document broke a rule.

    ``reason`` is what the browser is sent back to the app with (always ``"client"``: the app is
    one Conventioner cannot trust, whichever rule it broke); the message names the rule and never
    repeats what the app sent.
    """

    reason = "client"


documents_collection = get_database()[CLIENT_DOCUMENTS_COLLECTION]


def now() -> datetime:
    """Now, in UTC; a function so a test sets the moment."""
    return datetime.now(timezone.utc)


def _monotonic() -> float:
    return time.monotonic()


def ensure_client_document_indexes() -> None:
    """Build the TTL index that removes a cached document once it has expired.

    Raises ``ClientDocumentIndexError`` when it cannot; ``app.py``'s boot refuses to start on it.
    """
    try:
        documents_collection.create_index(
            [(EXPIRES_AT_FIELD, 1)], expireAfterSeconds=0, name=EXPIRY_INDEX,
        )
    except PyMongoError as exc:
        # The driver's message is not repeated, nor kept as the cause, as the other boot checks do.
        raise ClientDocumentIndexError(
            f"Could not build the indexes on {CLIENT_DOCUMENTS_COLLECTION} "
            f"({type(exc).__name__}, code {getattr(exc, 'code', None)}): without it an expired "
            f"client document is never removed."
        ) from None


def _fake_collection():
    return get_database()[FAKE_COLLECTION]


def _fake_on() -> bool:
    if not switch_on(FAKE_VAR) or not insecure_local_dev():
        return False
    warn_insecure_local_dev(f"A connected app's client document ({FAKE_VAR}: a fake answers for it)")
    return True


def _refuse(rule: str) -> ClientDocumentRefused:
    return ClientDocumentRefused(rule)


def check_client_id(client_id: Any) -> str:
    """The client id when it is an address the fetch may be asked for.

    Raises:
        ClientDocumentRefused: when it is not.
    """
    if not isinstance(client_id, str) or not client_id:
        raise _refuse("The client id is not an address.")
    if len(client_id) > MAX_CLIENT_ID_LENGTH:
        raise _refuse("The client id is longer than 512 characters.")
    if not all(33 <= ord(char) < 127 for char in client_id) or "\\" in client_id:
        raise _refuse("The client id holds a character an address may not.")
    if not client_id.startswith("https://") or "#" in client_id:
        raise _refuse("The client id is not an https:// address without a fragment.")
    try:
        parts = urlsplit(client_id)
        port = parts.port
        host = parts.hostname
    except ValueError:
        raise _refuse("The client id is not a well-formed address.") from None
    if parts.scheme != "https" or not host or "@" in parts.netloc:
        raise _refuse("The client id has no host, or has user info.")
    if port not in (None, 443):
        raise _refuse("The client id names a port but 443.")
    if parts.path in ("", "/"):
        raise _refuse("The client id has no path.")
    if not _HOST_NAME.fullmatch(host) and _ip(host) is None:
        raise _refuse("The client id names a host that is not a name or an address.")
    return client_id


def _ip(text: str):
    try:
        return ipaddress.ip_address(text)
    except ValueError:
        return None


def _public(address) -> bool:
    """Whether ``address`` may be connected to: global, and none of the ranges Python's ``is_global``
    leaves out (multicast) or that wrap another address (IPv4-mapped, 6to4, NAT64), whose embedded
    IPv4 is vetted as well."""
    if (address.is_multicast or address.is_unspecified or address.is_loopback or address.is_link_local
            or address.is_reserved or address.is_private or not address.is_global):
        return False
    if address.version == 4:
        return address not in ipaddress.ip_network("100.64.0.0/10")
    if address.is_site_local:
        return False
    embedded = []
    if address.ipv4_mapped is not None:
        embedded.append(address.ipv4_mapped)
    packed = address.packed
    if packed[:2] == b"\x20\x02":
        embedded.append(ipaddress.IPv4Address(packed[2:6]))
    if packed[:12] == bytes.fromhex("0064ff9b0000000000000000"):
        embedded.append(ipaddress.IPv4Address(packed[12:]))
    return all(_public(each) for each in embedded)


def _lookup(host: str, port: int, deadline: "_Deadline"):
    """``socket.getaddrinfo`` for ``host``, given what is left of the deadline.

    The resolver takes no timeout, so it runs on a thread the request waits for only that long: a
    name server that answers slowly ends the fetch at the deadline, not at the resolver's own retries.
    The thread is a daemon and finishes alone when the resolver does.
    """
    outcome: Dict[str, Any] = {}

    def resolve() -> None:
        try:
            outcome["found"] = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except (OSError, UnicodeError):
            outcome["failed"] = True

    worker = threading.Thread(target=resolve, name="client-document-resolve", daemon=True)
    worker.start()
    worker.join(deadline.left())
    if worker.is_alive():
        raise _refuse("The client did not answer in time.")
    if "found" not in outcome:
        raise _refuse("The client's host does not resolve.")
    return outcome["found"]


def _resolve(host: str, port: int, deadline: "_Deadline") -> List[str]:
    """Every address ``host`` resolves to, each of them public, or a refusal."""
    found = _lookup(host, port, deadline)
    addresses: List[str] = []
    for entry in found:
        text = entry[4][0]
        address = _ip(text)
        if address is None or not _public(address):
            raise _refuse("The client's host resolves to an address that is not a public one.")
        if text not in addresses:
            addresses.append(text)
    if not addresses:
        raise _refuse("The client's host does not resolve.")
    return addresses


class _Deadline:
    """What is left of the five seconds the whole fetch has."""

    def __init__(self, seconds: float):
        self.ends = _monotonic() + seconds

    def left(self) -> float:
        remaining = self.ends - _monotonic()
        if remaining <= 0:
            raise _refuse("The client did not answer in time.")
        return remaining


def _connect(addresses: List[str], port: int, host: str, deadline: _Deadline):
    """A TLS connection to the first vetted address that answers, verified against ``host``."""
    context = ssl.create_default_context()
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    for address in addresses:
        sock = None
        try:
            sock = socket.create_connection((address, port), timeout=deadline.left())
            sock.settimeout(deadline.left())
            return context.wrap_socket(sock, server_hostname=host)
        except ClientDocumentRefused:
            _close(sock)
            raise
        except ssl.SSLError:
            _close(sock)
            raise _refuse("The client's certificate or TLS did not verify.") from None
        except OSError:
            _close(sock)
            continue
    raise _refuse("The client did not answer.")


def _close(sock) -> None:
    if sock is not None:
        try:
            sock.close()
        except OSError:
            pass


class _Reader:
    """Reads a socket under the deadline, and holds what has been read and not yet used."""

    def __init__(self, sock, deadline: _Deadline):
        self.sock = sock
        self.deadline = deadline
        self.buffer = bytearray()

    def send(self, data: bytes) -> None:
        try:
            self.sock.settimeout(self.deadline.left())
            self.sock.sendall(data)
        except OSError:
            raise _refuse("The client did not take the request.") from None

    def fill(self, size: int = _READ_BYTES) -> bool:
        """Read up to ``size`` bytes more; ``False`` at the end of the connection."""
        remaining = self.deadline.left()
        try:
            self.sock.settimeout(remaining)
            chunk = self.sock.recv(size)
        except OSError:
            raise _refuse("The client did not answer in time.") from None
        self.buffer += chunk
        return bool(chunk)

    def line(self, limit: int) -> bytes:
        """One line up to its CRLF, without it."""
        while True:
            end = self.buffer.find(b"\r\n")
            if end >= 0:
                line = bytes(self.buffer[:end])
                del self.buffer[:end + 2]
                return line
            if len(self.buffer) > limit:
                raise _refuse("The client's answer has a line that is too long.")
            if not self.fill():
                raise _refuse("The client's answer ended early.")

    def exactly(self, count: int) -> bytes:
        while len(self.buffer) < count:
            if not self.fill(min(_READ_BYTES, count - len(self.buffer))):
                raise _refuse("The client's answer ended before its length.")
        data = bytes(self.buffer[:count])
        del self.buffer[:count]
        return data

    def rest(self, limit: int) -> bytes:
        """Everything to the end of the connection, refusing more than ``limit`` bytes."""
        while len(self.buffer) <= limit:
            if not self.fill(min(_READ_BYTES, limit + 1 - len(self.buffer))):
                return bytes(self.buffer)
        raise _refuse("The client's document is larger than 64 KiB.")


def _head(reader: _Reader) -> Tuple[int, Dict[str, List[str]]]:
    """The status and the headers (by lowercase name) of the answer."""
    while b"\r\n\r\n" not in reader.buffer:
        if len(reader.buffer) > MAX_HEAD_BYTES:
            raise _refuse("The client's answer has headers that are too long.")
        if not reader.fill():
            raise _refuse("The client's answer ended early.")
    end = reader.buffer.find(b"\r\n\r\n")
    if end > MAX_HEAD_BYTES:
        raise _refuse("The client's answer has headers that are too long.")
    block = bytes(reader.buffer[:end])
    del reader.buffer[:end + 4]
    lines = block.split(b"\r\n")
    status = re.fullmatch(rb"HTTP/1\.[01] (\d{3})(?: .*)?", lines[0])
    if status is None:
        raise _refuse("The client's answer is not HTTP.")
    headers: Dict[str, List[str]] = {}
    for raw in lines[1:]:
        name, colon, value = raw.partition(b":")
        if not colon or not name or name != name.strip():
            raise _refuse("The client's answer has a header that is not well formed.")
        headers.setdefault(name.decode("latin-1").lower(), []).append(value.decode("latin-1").strip())
    return int(status.group(1)), headers


def _body(reader: _Reader, headers: Dict[str, List[str]]) -> bytes:
    encoding = headers.get("transfer-encoding")
    lengths = headers.get("content-length")
    if encoding is not None:
        if lengths is not None or [each.lower() for each in encoding] != ["chunked"]:
            raise _refuse("The client's answer is framed in a way that is not taken.")
        return _chunked(reader)
    if lengths is not None:
        if len(set(lengths)) != 1 or not lengths[0].isascii() or not lengths[0].isdigit():
            raise _refuse("The client's answer has a length that is not well formed.")
        length = int(lengths[0]) if len(lengths[0]) <= 12 else MAX_DOCUMENT_BYTES + 1
        if length > MAX_DOCUMENT_BYTES:
            raise _refuse("The client's document is larger than 64 KiB.")
        return reader.exactly(length)
    return reader.rest(MAX_DOCUMENT_BYTES)


def _chunked(reader: _Reader) -> bytes:
    body = bytearray()
    while True:
        size_text = reader.line(64).split(b";", 1)[0].strip()
        if not size_text or len(size_text) > 8 or not re.fullmatch(rb"[0-9a-fA-F]+", size_text):
            raise _refuse("The client's answer has a chunk that is not well formed.")
        size = int(size_text, 16)
        if size == 0:
            return bytes(body)
        if len(body) + size > MAX_DOCUMENT_BYTES:
            raise _refuse("The client's document is larger than 64 KiB.")
        body += reader.exactly(size)
        if reader.exactly(2) != b"\r\n":
            raise _refuse("The client's answer has a chunk that is not well formed.")


def _json_type(headers: Dict[str, List[str]]) -> bool:
    types = headers.get("content-type", [])
    if len(types) != 1:
        return False
    media = types[0].split(";", 1)[0].strip().lower()
    return media == "application/json" or (media.startswith("application/") and media.endswith("+json"))


def _max_age(headers: Dict[str, List[str]]) -> int:
    """Seconds to keep the document: its first ``max-age``, clamped; an hour without a usable one."""
    for directive in ",".join(headers.get("cache-control", [])).split(","):
        name, _, value = directive.strip().partition("=")
        if name.strip().lower() != "max-age":
            continue
        value = value.strip().strip('"')
        if not (value.isascii() and value.isdigit()):
            return DEFAULT_CACHE_SECONDS
        seconds = int(value) if len(value) <= 12 else MAX_CACHE_SECONDS
        return max(MIN_CACHE_SECONDS, min(MAX_CACHE_SECONDS, seconds))
    return DEFAULT_CACHE_SECONDS


def _fetch(client_id: str) -> Tuple[bytes, Dict[str, List[str]]]:
    """The body and headers of the document at ``client_id``, or a refusal."""
    deadline = _Deadline(FETCH_SECONDS)
    parts = urlsplit(client_id)
    host = parts.hostname
    addresses = _resolve(host, 443, deadline)
    sock = _connect(addresses, 443, host, deadline)
    try:
        reader = _Reader(sock, deadline)
        target = parts.path + (f"?{parts.query}" if parts.query else "")
        shown_host = f"[{host}]" if ":" in host else host
        reader.send(
            (f"GET {target} HTTP/1.1\r\nHost: {shown_host}\r\nAccept: application/json\r\n"
             f"Accept-Encoding: identity\r\nUser-Agent: Conventioner\r\nConnection: close\r\n\r\n"
             ).encode("ascii"))
        status, headers = _head(reader)
        if status != 200:
            raise _refuse("The client's address did not answer 200 (a redirect is not followed).")
        if not _json_type(headers):
            raise _refuse("The client's answer is not of a JSON type.")
        if headers.get("content-encoding", ["identity"]) != ["identity"]:
            raise _refuse("The client's answer is compressed.")
        return _body(reader, headers), headers
    finally:
        _close(sock)


def _redirect_uri_ok(uri: Any) -> bool:
    if not isinstance(uri, str) or not uri or len(uri) > MAX_REDIRECT_URI_LENGTH:
        return False
    if not all(33 <= ord(char) < 127 for char in uri) or "#" in uri or "\\" in uri:
        return False
    try:
        parts = urlsplit(uri)
        parts.port
    except ValueError:
        return False
    if not parts.hostname or "@" in parts.netloc:
        return False
    if parts.scheme == "https":
        return True
    return parts.scheme == "http" and parts.hostname in _LOOPBACK_REDIRECT_HOSTS


def _clean_name(name: str) -> str:
    kept = "".join(char for char in name
                   if unicodedata.category(char)[0] != "C" and unicodedata.category(char) not in ("Zl", "Zp"))
    return kept.strip()


def validate(document: Any, client_id: str) -> Dict[str, Any]:
    """The three things a consent screen needs from ``document``, or a refusal.

    Raises:
        ClientDocumentRefused: when the document breaks a rule; the refusal does not repeat it.
    """
    if not isinstance(document, dict):
        raise _refuse("The client's document is not a JSON object.")
    if document.get("client_id") != client_id:
        raise _refuse("The client's document does not name the address it was fetched from.")
    name = document.get("client_name")
    name = _clean_name(name) if isinstance(name, str) else ""
    if not name or len(name) > MAX_NAME_LENGTH:
        raise _refuse("The client's document has no name that can be shown.")
    uris = document.get("redirect_uris")
    if (not isinstance(uris, list) or not 1 <= len(uris) <= MAX_REDIRECT_URIS
            or not all(_redirect_uri_ok(uri) for uri in uris)):
        raise _refuse("The client's document has redirect addresses that are not allowed.")
    if "token_endpoint_auth_method" in document and document["token_endpoint_auth_method"] != "none":
        raise _refuse("The client's document asks to authenticate at the token endpoint.")
    if "grant_types" in document:
        grants = document["grant_types"]
        if not isinstance(grants, list) or "authorization_code" not in grants:
            raise _refuse("The client's document does not use the authorization code grant.")
    return {"client_id": client_id, "client_name": name, "redirect_uris": list(uris)}


def _parse(body: bytes) -> Any:
    def reject(_constant):
        raise ValueError("not JSON")

    try:
        return json.loads(body.decode("utf-8"), parse_constant=reject)
    except (ValueError, RecursionError):
        raise _refuse("The client's answer is not JSON.") from None


def read(client_id: Any) -> Dict[str, Any]:
    """The validated document of the app at ``client_id``: from the cache while it holds, else fetched.

    Returns ``{"client_id", "client_name", "redirect_uris"}``.

    Raises:
        ClientDocumentRefused: when the id, the fetch or the document breaks a rule; nothing is kept.
    """
    client_id = check_client_id(client_id)
    if _fake_on():
        held = _fake_collection().find_one({"_id": client_id})
        if held is None:
            raise _refuse("The fake holds no document for that client id.")
        return validate(held.get("document"), client_id)
    kept = documents_collection.find_one({"_id": client_id, EXPIRES_AT_FIELD: {"$gt": now()}})
    if kept is not None:
        return kept["document"]
    body, headers = _fetch(client_id)
    document = validate(_parse(body), client_id)
    fetched_at = now()
    documents_collection.update_one(
        {"_id": client_id},
        {"$set": {"document": document, "fetched_at": fetched_at,
                  EXPIRES_AT_FIELD: fetched_at + timedelta(seconds=_max_age(headers))}},
        upsert=True,
    )
    return document
