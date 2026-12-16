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
EXPIRY_INDEX = "client_document_ttl"

FAKE_VAR = "CLIENT_DOCUMENT_FAKE"
FAKE_COLLECTION = "fake_client_documents"

MAX_CLIENT_ID_LENGTH = 512
FETCH_SECONDS = 5.0
MAX_DOCUMENT_BYTES = 64 * 1024
MAX_HEAD_BYTES = 16 * 1024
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
    pass


class ClientDocumentRefused(Exception):

    reason = "client"


documents_collection = get_database()[CLIENT_DOCUMENTS_COLLECTION]


def now() -> datetime:
    return datetime.now(timezone.utc)


def _monotonic() -> float:
    return time.monotonic()


def ensure_client_document_indexes() -> None:
    try:
        documents_collection.create_index(
            [(EXPIRES_AT_FIELD, 1)], expireAfterSeconds=0, name=EXPIRY_INDEX,
        )
    except PyMongoError as exc:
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

    def __init__(self, seconds: float):
        self.ends = _monotonic() + seconds

    def left(self) -> float:
        remaining = self.ends - _monotonic()
        if remaining <= 0:
            raise _refuse("The client did not answer in time.")
        return remaining


def _connect(addresses: List[str], port: int, host: str, deadline: _Deadline):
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
        remaining = self.deadline.left()
        try:
            self.sock.settimeout(remaining)
            chunk = self.sock.recv(size)
        except OSError:
            raise _refuse("The client did not answer in time.") from None
        self.buffer += chunk
        return bool(chunk)

    def line(self, limit: int) -> bytes:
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
        while len(self.buffer) <= limit:
            if not self.fill(min(_READ_BYTES, limit + 1 - len(self.buffer))):
                return bytes(self.buffer)
        raise _refuse("The client's document is larger than 64 KiB.")


def _head(reader: _Reader) -> Tuple[int, Dict[str, List[str]]]:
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
