"""A connected app's client document is fetched with care (T847, ticket 02).

An app's client id is the address of its own JSON document, which an attacker can name: the
authorization request is public, so any visitor can make the server fetch any address. The fetch
therefore resolves the host first, refuses every address that is not public, connects to the
address it vetted (so a second resolution cannot swap it), follows no redirect, and bounds the
time and the size. Each rule is proved here with the network faked at the socket: the name
resolution, the connection and the TLS wrap are replaced, and everything above them, the address
vetting, the HTTP request and its parsing, runs as it does in production.
"""
import json
import socket
import threading
import time
from datetime import datetime, timedelta, timezone

import pytest

from connected_apps import client_documents as ClientDocuments

URL = "https://client.example.test/client.json"
PUBLIC_ADDRESS = "93.184.216.34"
NOW = datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc)


def a_document(**overrides):
    document = {
        "client_id": URL,
        "client_name": "Claude",
        "redirect_uris": ["https://claude.ai/api/mcp/auth_callback"],
        "token_endpoint_auth_method": "none",
        "grant_types": ["authorization_code", "refresh_token"],
    }
    document.update(overrides)
    return document


def reply(body=b"", status="200 OK", content_type="application/json", headers=None,
          content_length=True):
    """One HTTP/1.1 answer, as bytes."""
    if isinstance(body, (dict, list)):
        body = json.dumps(body).encode()
    lines = [f"HTTP/1.1 {status}"]
    if content_type is not None:
        lines.append(f"Content-Type: {content_type}")
    if content_length:
        lines.append(f"Content-Length: {len(body)}")
    lines.append("Connection: close")
    lines.extend(f"{name}: {value}" for name, value in (headers or {}).items())
    return ("\r\n".join(lines) + "\r\n\r\n").encode() + body


class FakeSocket:
    """A connection, with the server's answer as ``(seconds it takes, bytes)`` steps."""

    def __init__(self, network, address, steps):
        self.network = network
        self.address = address
        self.steps = list(steps)
        self.timeout = None
        self.sent = b""
        self.pending = bytearray()
        self.delivered = 0
        self.closed = False

    def settimeout(self, timeout):
        self.timeout = timeout

    def gettimeout(self):
        return self.timeout

    def sendall(self, data, *_args):
        self.sent += data

    def recv_into(self, buffer, nbytes=0, *_args):
        if not self.pending:
            if not self.steps:
                return 0
            seconds, data = self.steps.pop(0)
            if self.timeout is not None and seconds > self.timeout:
                self.network.clock += self.timeout
                raise TimeoutError("timed out")
            self.network.clock += seconds
            self.pending += data
        count = min(len(buffer), len(self.pending))
        buffer[:count] = self.pending[:count]
        del self.pending[:count]
        self.delivered += count
        return count

    def recv(self, size, *_args):
        buffer = bytearray(size)
        return bytes(buffer[:self.recv_into(buffer)])

    def shutdown(self, *_args):
        pass

    def close(self):
        self.closed = True


class FakeContext:
    minimum_version = None

    def __init__(self, network):
        self.network = network
        network.contexts.append(self)

    def wrap_socket(self, sock, server_hostname=None, **_kwargs):
        self.network.handshakes.append(server_hostname)
        return sock


class Network:
    """The name resolution, the connections and the TLS wrap, and what went through them."""

    def __init__(self, monkeypatch):
        self.names = {}
        self.answers = {}
        self.lookups = []
        self.test_thread = threading.current_thread()
        self.connections = []
        self.handshakes = []
        self.contexts = []
        self.sockets = []
        self.clock = 0.0
        monkeypatch.setattr(socket, "getaddrinfo", self._getaddrinfo)
        monkeypatch.setattr(socket, "create_connection", self._create_connection)
        monkeypatch.setattr(ClientDocuments.ssl, "create_default_context", lambda *a, **k: FakeContext(self))
        monkeypatch.setattr(ClientDocuments, "_monotonic", lambda: self.clock)

    def serves(self, answer, host="client.example.test", addresses=(PUBLIC_ADDRESS,)):
        """``host`` resolves to ``addresses``, each answering with ``answer`` (a ``reply`` or a
        list of ``(seconds, bytes)`` steps)."""
        self.names[host] = list(addresses)
        for address in addresses:
            self.answers[address] = answer

    def _getaddrinfo(self, host, port, *args, **_kwargs):
        # A lookup counts when the test's thread or the reader's own resolver thread makes it: the
        # suite's MongoClient, made on import, dials its unreachable address from monitor threads
        # of its own while a test runs, and that is no lookup of the reader's.
        thread = threading.current_thread()
        if thread is self.test_thread or thread.name == "client-document-resolve":
            self.lookups.append((host, port))
        if host not in self.names:
            raise socket.gaierror(socket.EAI_NONAME, "Name or service not known")
        return [(socket.AF_INET6 if ":" in address else socket.AF_INET, socket.SOCK_STREAM, 6, "",
                 (address, port, 0, 0) if ":" in address else (address, port))
                for address in self.names[host]]

    def _create_connection(self, address, timeout=None, *_args, **_kwargs):
        self.connections.append((address[0], address[1]))
        answer = self.answers[address[0]]
        steps = [(0, answer)] if isinstance(answer, bytes) else answer
        made = FakeSocket(self, address, steps)
        made.timeout = timeout
        self.sockets.append(made)
        return made

    @property
    def sent(self):
        return b"".join(made.sent for made in self.sockets)


@pytest.fixture
def network(monkeypatch):
    return Network(monkeypatch)


@pytest.fixture
def cache(client_documents_cache):
    return client_documents_cache


@pytest.fixture
def clock(monkeypatch):
    moment = {"now": NOW}
    monkeypatch.setattr(ClientDocuments, "now", lambda: moment["now"])
    return moment


@pytest.fixture(autouse=True)
def no_switch(monkeypatch):
    for name in ("ALLOW_INSECURE_LOCAL_DEV", "CLIENT_DOCUMENT_FAKE"):
        monkeypatch.delenv(name, raising=False)


def refused(url=URL):
    with pytest.raises(ClientDocuments.ClientDocumentRefused) as raised:
        ClientDocuments.read(url)
    return raised.value


class TestTheClientId:
    @pytest.mark.parametrize("client_id", [
        "https://client.example.test/client.json",
        "https://client.example.test:443/client.json",
        "https://client.example.test/oauth/clients/claude?version=2",
        "https://a.test/x",
        "https://client.example.test/" + "a" * 480,
    ])
    def test_takes_an_https_address_with_a_path(self, client_id):
        assert ClientDocuments.check_client_id(client_id) == client_id

    @pytest.mark.parametrize("client_id, why", [
        ("http://client.example.test/client.json", "not https"),
        ("HTTPS://client.example.test/client.json", "not exactly https"),
        ("ftp://client.example.test/client.json", "another scheme"),
        ("client.example.test/client.json", "no scheme"),
        ("https://client.example.test", "no path"),
        ("https://client.example.test/", "the root path"),
        ("https://client.example.test:8443/client.json", "another port"),
        ("https://client.example.test:80/client.json", "port 80"),
        ("https://client.example.test:notaport/client.json", "a port that is not one"),
        ("https://client.example.test/client.json#fragment", "a fragment"),
        ("https://client.example.test/client.json#", "an empty fragment"),
        ("https://user@client.example.test/client.json", "user info"),
        ("https://user:secret@client.example.test/client.json", "a password"),
        ("https:///client.json", "no host"),
        ("https://client.example.test/" + "a" * 500, "more than 512 characters"),
        ("https://client.example.test/a b", "a space"),
        ("https://client.example.test/a\r\nHost: evil.test", "a line break"),
        ("https://client.example.test/\x00", "a control character"),
        ("https://clïent.example.test/client.json", "not ASCII"),
        ("", "empty"),
        (None, "not a string"),
        (7, "not a string"),
        (["https://client.example.test/client.json"], "not a string"),
    ])
    def test_refuses(self, client_id, why, network):
        with pytest.raises(ClientDocuments.ClientDocumentRefused):
            ClientDocuments.read(client_id)
        assert network.lookups == [], f"a client id that is {why} reached the network"

    def test_takes_exactly_512_characters(self):
        client_id = "https://client.example.test/" + "a" * (512 - len("https://client.example.test/"))
        assert len(client_id) == 512
        assert ClientDocuments.check_client_id(client_id) == client_id


class TestTheAddressesItConnectsTo:
    @pytest.mark.parametrize("address", [
        "10.0.0.1", "10.255.255.255", "172.16.0.1", "172.31.255.255", "192.168.1.1",
        "127.0.0.1", "127.255.255.254",
        "169.254.169.254", "169.254.0.1",
        "224.0.0.1", "239.255.255.250",
        "240.0.0.1", "255.255.255.255",
        "0.0.0.0", "0.1.2.3",
        "100.64.0.1", "100.100.100.200", "100.127.255.255",
        "192.0.0.1", "192.0.2.1", "198.18.0.1", "198.51.100.1", "203.0.113.1",
        "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1", "2001:db8::1",
        "::ffff:10.0.0.1", "::ffff:127.0.0.1", "::ffff:169.254.169.254", "::ffff:192.168.1.1",
        "::ffff:100.64.0.1",
        "2002:0a00:0001::1", "2002:7f00:0001::1",
        "64:ff9b::a00:1", "64:ff9b::7f00:1",
    ])
    def test_refuses_one_that_is_not_public(self, address, network):
        network.serves(reply(a_document()), addresses=(address,))
        refused()
        assert network.connections == []

    @pytest.mark.parametrize("address", [PUBLIC_ADDRESS, "8.8.8.8", "1.1.1.1", "100.63.255.255",
                                          "2606:4700:4700::1111", "2001:4860:4860::8888"])
    def test_takes_a_public_one(self, address, network, cache):
        network.serves(reply(a_document()), addresses=(address,))
        assert ClientDocuments.read(URL)["client_name"] == "Claude"
        assert network.connections == [(address, 443)]

    def test_refuses_a_name_resolving_to_one_public_and_one_private_address(self, network):
        network.serves(reply(a_document()), addresses=(PUBLIC_ADDRESS, "10.0.0.5"))
        refused()
        assert network.connections == []

    def test_refuses_a_name_whose_private_address_comes_first(self, network):
        network.serves(reply(a_document()), addresses=("127.0.0.1", PUBLIC_ADDRESS))
        refused()
        assert network.connections == []

    def test_refuses_an_ip_literal_that_is_private(self, network):
        network.serves(reply(a_document()), host="10.0.0.5", addresses=("10.0.0.5",))
        refused("https://10.0.0.5/client.json")
        assert network.connections == []

    def test_refuses_an_ip_literal_in_another_spelling(self, network):
        # 2130706433 is 127.0.0.1 to the resolver; the answer is what is vetted, not the spelling.
        network.serves(reply(a_document()), host="2130706433", addresses=("127.0.0.1",))
        refused("https://2130706433/client.json")
        assert network.connections == []

    def test_refuses_a_name_that_does_not_resolve(self, network):
        refused("https://nowhere.example.test/client.json")
        assert network.connections == []

    def test_refuses_a_name_that_resolves_to_nothing(self, network):
        network.names["client.example.test"] = []
        refused()
        assert network.connections == []


class TestTheConnectionItMakes:
    def test_is_made_to_the_vetted_address_with_the_host_name_for_tls_and_host(self, network, cache):
        network.serves(reply(a_document()))
        ClientDocuments.read(URL)
        assert network.connections == [(PUBLIC_ADDRESS, 443)]
        assert network.handshakes == ["client.example.test"]
        request = network.sent
        assert request.startswith(b"GET /client.json HTTP/1.1\r\n")
        assert b"\r\nHost: client.example.test\r\n" in request

    def test_resolves_the_name_once_so_a_second_resolution_cannot_swap_it(self, network, cache):
        network.serves(reply(a_document()))
        ClientDocuments.read(URL)
        assert network.lookups == [("client.example.test", 443)]

    def test_keeps_the_query_in_the_request_target(self, network, cache):
        url = "https://client.example.test/clients/claude?version=2"
        network.serves(reply(a_document(client_id=url)))
        ClientDocuments.read(url)
        assert network.sent.startswith(b"GET /clients/claude?version=2 HTTP/1.1\r\n")

    def test_names_no_port_in_host_for_the_default_one(self, network, cache):
        url = "https://client.example.test:443/client.json"
        network.serves(reply(a_document(client_id=url)))
        ClientDocuments.read(url)
        assert b"\r\nHost: client.example.test\r\n" in network.sent

    def test_connects_to_an_ipv6_address_with_the_host_name_for_tls(self, network, cache):
        network.serves(reply(a_document()), addresses=("2606:4700:4700::1111",))
        ClientDocuments.read(URL)
        assert network.connections == [("2606:4700:4700::1111", 443)]
        assert network.handshakes == ["client.example.test"]

    def test_asks_for_the_bytes_as_they_are(self, network, cache):
        network.serves(reply(a_document()))
        ClientDocuments.read(URL)
        assert b"\r\nAccept-Encoding: identity\r\n" in network.sent
        assert b"\r\nAccept: application/json" in network.sent

    def test_sends_nothing_that_identifies_the_organizer_or_the_session(self, network, cache):
        network.serves(reply(a_document()))
        ClientDocuments.read(URL)
        lowered = network.sent.lower()
        assert b"cookie" not in lowered
        assert b"authorization" not in lowered

    def test_closes_the_connection(self, network, cache):
        network.serves(reply(a_document()))
        ClientDocuments.read(URL)
        assert all(made.closed for made in network.sockets)

    def test_closes_the_connection_on_a_refusal(self, network):
        network.serves(reply(b"{}", status="404 Not Found"))
        refused()
        assert all(made.closed for made in network.sockets)

    def test_tries_the_next_vetted_address_when_one_does_not_answer(self, network, cache, monkeypatch):
        network.serves(reply(a_document()), addresses=(PUBLIC_ADDRESS, "8.8.8.8"))
        real = network._create_connection

        def first_refuses(address, timeout=None, *args, **kwargs):
            if address[0] == PUBLIC_ADDRESS:
                network.connections.append(address)
                raise ConnectionRefusedError()
            return real(address, timeout, *args, **kwargs)

        monkeypatch.setattr(socket, "create_connection", first_refuses)
        assert ClientDocuments.read(URL)["client_name"] == "Claude"
        assert network.connections == [(PUBLIC_ADDRESS, 443), ("8.8.8.8", 443)]

    def test_refuses_when_no_address_answers(self, network, monkeypatch):
        network.serves(reply(a_document()))

        def never(*_args, **_kwargs):
            raise ConnectionRefusedError()

        monkeypatch.setattr(socket, "create_connection", never)
        refused()

    def test_connects_with_nothing_older_than_tls_1_2(self, network, cache):
        import ssl

        network.serves(reply(a_document()))
        ClientDocuments.read(URL)
        assert [c.minimum_version for c in network.contexts] == [ssl.TLSVersion.TLSv1_2]

    def test_refuses_a_certificate_that_does_not_verify(self, network, monkeypatch):
        import ssl

        network.serves(reply(a_document()))

        class Failing(FakeContext):
            def wrap_socket(self, sock, server_hostname=None, **_kwargs):
                raise ssl.SSLCertVerificationError("certificate verify failed")

        monkeypatch.setattr(ClientDocuments.ssl, "create_default_context",
                            lambda *a, **k: Failing(network))
        refused()


class TestNoRedirectIsFollowed:
    @pytest.mark.parametrize("status", ["301 Moved Permanently", "302 Found", "303 See Other",
                                         "307 Temporary Redirect", "308 Permanent Redirect"])
    def test_refuses_a_redirect_and_never_asks_where_it_points(self, status, network, cache):
        network.serves(reply(b"", status=status, headers={"Location": "https://other.example.test/x"}))
        network.names["other.example.test"] = [PUBLIC_ADDRESS]
        refused()
        assert network.connections == [(PUBLIC_ADDRESS, 443)]
        assert network.lookups == [("client.example.test", 443)]
        assert cache.documents == []

    def test_refuses_a_redirect_to_a_private_address_without_connecting(self, network):
        network.serves(reply(b"", status="302 Found",
                             headers={"Location": "http://169.254.169.254/latest/meta-data/"}))
        refused()
        assert network.connections == [(PUBLIC_ADDRESS, 443)]


class TestWhatTheAnswerMustBe:
    @pytest.mark.parametrize("status", ["201 Created", "204 No Content", "400 Bad Request",
                                         "401 Unauthorized", "403 Forbidden", "404 Not Found",
                                         "500 Internal Server Error", "503 Service Unavailable"])
    def test_refuses_any_answer_but_200(self, status, network, cache):
        network.serves(reply(a_document(), status=status))
        refused()
        assert cache.documents == []

    @pytest.mark.parametrize("content_type", [
        "application/json", "application/json; charset=utf-8", "APPLICATION/JSON",
        "application/ld+json", "application/jwk-set+json; charset=UTF-8",
    ])
    def test_takes_a_json_type(self, content_type, network, cache):
        network.serves(reply(a_document(), content_type=content_type))
        assert ClientDocuments.read(URL)["client_name"] == "Claude"

    @pytest.mark.parametrize("content_type", [
        "text/html", "text/plain", "text/json", "application/xml", "application/octet-stream",
        "application/jsonp", "image/png", "multipart/form-data; boundary=json", None, "",
    ])
    def test_refuses_a_type_that_is_not_json(self, content_type, network, cache):
        network.serves(reply(a_document(), content_type=content_type))
        refused()
        assert cache.documents == []

    def test_refuses_a_compressed_answer_it_would_have_to_unpack(self, network, cache):
        network.serves(reply(a_document(), headers={"Content-Encoding": "gzip"}))
        refused()

    @pytest.mark.parametrize("body", [b"", b"not json", b"{", b"\xff\xfe", b"null", b"[]", b'"text"',
                                       b"7", b"true"])
    def test_refuses_a_body_that_is_not_a_json_object(self, body, network, cache):
        network.serves(reply(body))
        refused()
        assert cache.documents == []

    def test_refuses_an_answer_that_is_not_http(self, network):
        network.serves(b"SSH-2.0-OpenSSH_9.6\r\n")
        refused()

    def test_refuses_an_answer_that_ends_before_its_length(self, network):
        full = reply(a_document())
        network.serves(full[:-10])
        refused()

    def test_reads_a_chunked_answer(self, network, cache):
        body = json.dumps(a_document()).encode()
        chunked = (b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"
                   b"Transfer-Encoding: chunked\r\nConnection: close\r\n\r\n"
                   + f"{len(body):x}".encode() + b"\r\n" + body + b"\r\n0\r\n\r\n")
        network.serves(chunked)
        assert ClientDocuments.read(URL)["client_name"] == "Claude"

    def test_reads_an_answer_that_ends_with_the_connection(self, network, cache):
        body = json.dumps(a_document()).encode()
        network.serves(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"
                       b"Connection: close\r\n\r\n" + body)
        assert ClientDocuments.read(URL)["client_name"] == "Claude"


class TestFiveSecondsForTheWholeFetch:
    def test_takes_a_fetch_that_finishes_in_time(self, network, cache):
        answer = reply(a_document())
        head, body = answer.split(b"\r\n\r\n", 1)
        network.serves([(2.0, head + b"\r\n\r\n"), (2.0, body)])
        assert ClientDocuments.read(URL)["client_name"] == "Claude"
        assert network.clock == 4.0

    def test_refuses_a_name_server_that_does_not_answer_in_time(self, network, monkeypatch):
        # The resolution of the client id's host is part of the fetch: a resolver that holds on
        # past the deadline must not hold the request (and its worker) with it.
        monkeypatch.setattr(ClientDocuments, "FETCH_SECONDS", 0.3)
        network.serves(reply(a_document()))
        release = threading.Event()

        def stalled(host, port, *args, **kwargs):
            release.wait(10)
            return network._getaddrinfo(host, port)

        monkeypatch.setattr(socket, "getaddrinfo", stalled)
        began = time.monotonic()
        try:
            refused()
            assert time.monotonic() - began < 2.0
            assert network.connections == []
        finally:
            release.set()

    def test_refuses_an_answer_that_never_starts(self, network):
        network.serves([(30.0, reply(a_document()))])
        refused()
        assert network.clock <= 5.0

    def test_refuses_steps_that_are_each_in_time_and_together_are_not(self, network, cache):
        answer = reply(a_document())
        head, body = answer.split(b"\r\n\r\n", 1)
        network.serves([(3.0, head + b"\r\n\r\n"), (3.0, body)])
        refused()
        assert network.clock <= 5.0
        assert cache.documents == []

    def test_refuses_a_header_that_drips_a_line_a_second(self, network):
        steps = [(1.0, b"HTTP/1.1 200 OK\r\n")] + [(1.0, f"X-Slow-{n}: x\r\n".encode()) for n in range(30)]
        network.serves(steps)
        refused()
        assert network.clock <= 5.0

    def test_refuses_a_body_that_drips_a_byte_a_second(self, network):
        body = json.dumps(a_document()).encode()
        head = reply(body).split(b"\r\n\r\n", 1)[0] + b"\r\n\r\n"
        network.serves([(0.0, head)] + [(1.0, body[i:i + 1]) for i in range(len(body))])
        refused()
        assert network.clock <= 5.0

    def test_spends_what_the_connection_took_from_the_five_seconds(self, network, monkeypatch):
        network.serves([(3.0, reply(a_document()))])
        real = network._create_connection

        def slow_connection(address, timeout=None, *args, **kwargs):
            assert timeout == 5.0
            network.clock += 3.0
            return real(address, timeout, *args, **kwargs)

        monkeypatch.setattr(socket, "create_connection", slow_connection)
        refused()
        assert network.clock <= 5.0

    def test_gives_the_connection_no_more_than_what_is_left(self, network, cache, monkeypatch):
        network.serves(reply(a_document()))
        given = []
        real = network._create_connection

        def watching(address, timeout=None, *args, **kwargs):
            given.append(timeout)
            return real(address, timeout, *args, **kwargs)

        monkeypatch.setattr(socket, "create_connection", watching)
        ClientDocuments.read(URL)
        assert given and all(0 < seconds <= 5.0 for seconds in given)


class TestSixtyFourKibiBytes:
    @staticmethod
    def padded(size):
        body = json.dumps(a_document()).encode()
        return body + b" " * (size - len(body))

    def test_takes_exactly_64_kib(self, network, cache):
        network.serves(reply(self.padded(64 * 1024)))
        assert ClientDocuments.read(URL)["client_name"] == "Claude"

    def test_refuses_one_byte_more(self, network, cache):
        network.serves(reply(self.padded(64 * 1024 + 1)))
        refused()
        assert cache.documents == []

    def test_refuses_a_declared_length_over_the_cap_without_reading_the_body(self, network):
        head = (b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"
                b"Content-Length: 10000000\r\nConnection: close\r\n\r\n")
        network.serves([(0, head), (0, b" " * 200_000)])
        refused()
        assert network.sockets[0].delivered < 64 * 1024

    def test_stops_reading_a_body_with_no_length_at_the_cap(self, network, cache):
        head = b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n"
        endless = [(0, b" " * 16384) for _ in range(500)]
        network.serves([(0, head)] + endless)
        refused()
        assert network.sockets[0].delivered <= 64 * 1024 + 16384 + 8192
        assert cache.documents == []

    def test_stops_reading_a_chunked_body_at_the_cap(self, network):
        head = (b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n"
                b"Transfer-Encoding: chunked\r\nConnection: close\r\n\r\n")
        chunk = f"{16384:x}".encode() + b"\r\n" + b" " * 16384 + b"\r\n"
        network.serves([(0, head)] + [(0, chunk) for _ in range(500)])
        refused()
        assert network.sockets[0].delivered <= 64 * 1024 + 16384 + 8192

    def test_refuses_a_header_block_that_is_endless(self, network):
        head = b"HTTP/1.1 200 OK\r\n" + b"".join(f"X-{n}: {'a' * 100}\r\n".encode() for n in range(500))
        network.serves([(0, head)])
        refused()


class TestValidation:
    @pytest.fixture(autouse=True)
    def _network(self, network):
        self.network = network

    def read(self, document):
        self.network.serves(reply(document))
        return ClientDocuments.read(URL)

    def test_returns_what_a_consent_needs_and_no_more(self):
        document = self.read(a_document(logo_uri="https://client.example.test/logo.png",
                                        client_uri="https://client.example.test",
                                        scope="markets:read", software_id="x"))
        assert document == {
            "client_id": URL,
            "client_name": "Claude",
            "redirect_uris": ["https://claude.ai/api/mcp/auth_callback"],
        }

    def test_ignores_the_logo_and_every_other_key(self):
        document = self.read(a_document(logo_uri="https://evil.test/logo.png", extra={"a": 1}))
        assert "logo_uri" not in document and "extra" not in document

    @pytest.mark.parametrize("client_id", [
        "https://client.example.test/other.json", "https://client.example.test/client.json/",
        "https://CLIENT.example.test/client.json", "http://client.example.test/client.json",
        "", None, 7, ["https://client.example.test/client.json"],
    ])
    def test_refuses_a_client_id_that_is_not_the_address_it_was_fetched_from(self, client_id):
        with pytest.raises(ClientDocuments.ClientDocumentRefused):
            self.read(a_document(client_id=client_id))

    def test_refuses_a_document_with_no_client_id(self):
        document = a_document()
        del document["client_id"]
        with pytest.raises(ClientDocuments.ClientDocumentRefused):
            self.read(document)

    @pytest.mark.parametrize("name, expected", [
        ("Claude", "Claude"),
        ("  Claude  ", "Claude"),
        ("Fern\x07 Studio\n", "Fern Studio"),
        ("\x00\u200bClaude\x7f", "Claude"),
        ("Cla\u202eude\u2028", "Claude"),
        ("a" * 100, "a" * 100),
        ("Ünïcode Ápp", "Ünïcode Ápp"),
    ])
    def test_cleans_the_name_it_shows(self, name, expected):
        assert self.read(a_document(client_name=name))["client_name"] == expected

    @pytest.mark.parametrize("name", ["", "   ", "\x00\x01\x02", "\n\t", "a" * 101, None, 7, ["Claude"],
                                       {"en": "Claude"}, True])
    def test_refuses_a_name_that_is_not_one_to_show(self, name):
        with pytest.raises(ClientDocuments.ClientDocumentRefused):
            self.read(a_document(client_name=name))

    def test_refuses_a_document_with_no_name(self):
        document = a_document()
        del document["client_name"]
        with pytest.raises(ClientDocuments.ClientDocumentRefused):
            self.read(document)

    @pytest.mark.parametrize("uris", [
        ["https://claude.ai/api/mcp/auth_callback"],
        ["https://claude.ai/cb", "https://claude.com/cb"],
        ["http://127.0.0.1/callback"],
        ["http://127.0.0.1:33418/callback"],
        ["http://localhost:6274/oauth/callback"],
        ["http://[::1]:8080/cb"],
        ["https://chatgpt.com/connector/oauth/abc123"],
        [f"https://app{n}.example.test/cb" for n in range(20)],
    ])
    def test_takes_redirect_uris_that_are_https_or_a_loopback(self, uris):
        assert self.read(a_document(redirect_uris=uris))["redirect_uris"] == uris

    @pytest.mark.parametrize("uris", [
        [], None, "https://claude.ai/cb", {"a": "https://claude.ai/cb"}, 7,
        [f"https://app{n}.example.test/cb" for n in range(21)],
        ["/callback"], ["callback"], ["claude.ai/cb"], ["//claude.ai/cb"],
        ["http://claude.ai/cb"], ["http://127.0.0.1.example.test/cb"], ["http://localhost.example.test/cb"],
        ["http://192.168.1.1/cb"], ["http://0.0.0.0/cb"],
        ["ftp://claude.ai/cb"], ["javascript:alert(1)"], ["com.example.app:/oauth"],
        ["https://claude.ai/cb#fragment"], ["https://claude.ai/cb", "http://evil.test/cb"],
        ["https://user:pass@app.example.test/cb"], ["https://claude.ai/c b"], ["https:///cb"],
        [7], [None], [["https://claude.ai/cb"]], [""], ["https://claude.ai/" + "a" * 2100],
    ])
    def test_refuses_redirect_uris_that_are_not(self, uris):
        with pytest.raises(ClientDocuments.ClientDocumentRefused):
            self.read(a_document(redirect_uris=uris))

    def test_refuses_a_document_with_no_redirect_uris(self):
        document = a_document()
        del document["redirect_uris"]
        with pytest.raises(ClientDocuments.ClientDocumentRefused):
            self.read(document)

    @pytest.mark.parametrize("method", ["client_secret_basic", "client_secret_post",
                                         "private_key_jwt", "", None, 7, ["none"]])
    def test_refuses_a_client_that_authenticates_at_the_token_endpoint(self, method):
        with pytest.raises(ClientDocuments.ClientDocumentRefused):
            self.read(a_document(token_endpoint_auth_method=method))

    def test_takes_a_document_that_names_no_auth_method(self):
        document = a_document()
        del document["token_endpoint_auth_method"]
        assert self.read(document)["client_name"] == "Claude"

    @pytest.mark.parametrize("grants", [["authorization_code"], ["authorization_code", "refresh_token"],
                                         ["refresh_token", "authorization_code"]])
    def test_takes_grant_types_holding_the_code_grant(self, grants):
        assert self.read(a_document(grant_types=grants))["client_name"] == "Claude"

    @pytest.mark.parametrize("grants", [[], ["refresh_token"], ["client_credentials"], "authorization_code",
                                         None, 7, {"authorization_code": True}, [["authorization_code"]]])
    def test_refuses_grant_types_without_the_code_grant(self, grants):
        with pytest.raises(ClientDocuments.ClientDocumentRefused):
            self.read(a_document(grant_types=grants))

    def test_takes_a_document_that_names_no_grant_types(self):
        document = a_document()
        del document["grant_types"]
        assert self.read(document)["client_name"] == "Claude"

    def test_refuses_without_caching_an_invalid_document(self, cache):
        with pytest.raises(ClientDocuments.ClientDocumentRefused):
            self.read(a_document(client_name=""))
        assert cache.documents == []

    def test_a_refusal_names_the_reason_the_browser_is_sent(self):
        with pytest.raises(ClientDocuments.ClientDocumentRefused) as raised:
            self.read(a_document(client_name=""))
        assert raised.value.reason == "client"

    def test_a_refusal_does_not_repeat_the_document(self):
        with pytest.raises(ClientDocuments.ClientDocumentRefused) as raised:
            self.read(a_document(client_name="x" * 101, secret_looking="hunter2"))
        assert "hunter2" not in str(raised.value)
        assert "x" * 101 not in str(raised.value)


class TestTheCache:
    def fetch(self, network, **headers):
        network.serves(reply(a_document(), headers=headers))
        return ClientDocuments.read(URL)

    def stored(self, cache):
        assert len(cache.documents) == 1
        return cache.documents[0]

    def test_keeps_a_valid_document_by_its_address(self, network, cache, clock):
        document = self.fetch(network)
        kept = self.stored(cache)
        assert kept["_id"] == URL
        assert kept["document"] == document
        assert kept["fetched_at"] == NOW

    @pytest.mark.parametrize("cache_control, seconds", [
        (None, 3600),
        ("public, max-age=600", 600),
        ("max-age=7200", 7200),
        ("MAX-AGE=7200", 7200),
        ('max-age="1800"', 1800),
        ("no-transform, max-age=900, public", 900),
        ("max-age=300", 300),
        ("max-age=86400", 86400),
        ("max-age=1", 300),
        ("max-age=0", 300),
        ("max-age=299", 300),
        ("max-age=86401", 86400),
        ("max-age=999999999999", 86400),
        ("max-age=-5", 3600),
        ("max-age=abc", 3600),
        ("max-age=", 3600),
        ("max-age=1.5", 3600),
        ("s-maxage=10", 3600),
        ("public", 3600),
        ("no-cache", 3600),
        ("max-age=600, max-age=7200", 600),
    ])
    def test_keeps_it_for_its_max_age_clamped_to_five_minutes_and_a_day(
            self, cache_control, seconds, network, cache, clock):
        headers = {} if cache_control is None else {"Cache-Control": cache_control}
        self.fetch(network, **headers)
        assert self.stored(cache)["expires_at"] == NOW + timedelta(seconds=seconds)

    def test_answers_from_the_cache_while_it_holds(self, network, cache, clock):
        self.fetch(network, **{"Cache-Control": "max-age=600"})
        clock["now"] = NOW + timedelta(seconds=599)
        network.connections.clear()
        network.lookups.clear()
        assert ClientDocuments.read(URL)["client_name"] == "Claude"
        assert network.connections == [] and network.lookups == []

    def test_fetches_again_once_it_has_expired(self, network, cache, clock):
        self.fetch(network, **{"Cache-Control": "max-age=600"})
        clock["now"] = NOW + timedelta(seconds=601)
        network.serves(reply(a_document(client_name="Claude 2")))
        assert ClientDocuments.read(URL)["client_name"] == "Claude 2"
        assert len(network.connections) == 2
        kept = self.stored(cache)
        assert kept["document"]["client_name"] == "Claude 2"
        assert kept["fetched_at"] == NOW + timedelta(seconds=601)

    def test_does_not_trust_an_expired_entry_the_ttl_index_has_not_yet_removed(self, network, cache, clock):
        cache.documents.append({"_id": URL, "document": a_document(client_name="Stale"),
                                "fetched_at": NOW - timedelta(hours=2),
                                "expires_at": NOW - timedelta(seconds=1)})
        network.serves(reply(a_document()))
        assert ClientDocuments.read(URL)["client_name"] == "Claude"

    def test_answers_a_cached_document_even_when_the_app_is_down(self, network, cache, clock):
        self.fetch(network)
        network.serves(reply(b"", status="503 Service Unavailable"))
        network.connections.clear()
        assert ClientDocuments.read(URL)["client_name"] == "Claude"
        assert network.connections == []

    def test_does_not_cache_a_failed_fetch(self, network, cache, clock):
        network.serves(reply(b"{}", status="404 Not Found"))
        refused()
        assert cache.documents == []
        network.serves(reply(a_document()))
        assert ClientDocuments.read(URL)["client_name"] == "Claude"
        assert len(network.connections) == 2

    def test_does_not_cache_a_private_address(self, network, cache, clock):
        network.serves(reply(a_document()), addresses=("10.0.0.1",))
        refused()
        assert cache.documents == []

    def test_does_not_cache_a_slow_one(self, network, cache, clock):
        network.serves([(30.0, reply(a_document()))])
        refused()
        assert cache.documents == []

    def test_refuses_each_time_an_invalid_document_is_asked_for(self, network, cache, clock):
        network.serves(reply(a_document(client_name="")))
        refused()
        refused()
        assert len(network.connections) == 2

    def test_keeps_a_document_per_address(self, network, cache, clock):
        other = "https://other.example.test/client.json"
        network.serves(reply(a_document()))
        network.serves(reply(a_document(client_id=other, client_name="Other")),
                       host="other.example.test", addresses=("8.8.8.8",))
        ClientDocuments.read(URL)
        ClientDocuments.read(other)
        assert sorted(kept["_id"] for kept in cache.documents) == [URL, other]

    def test_an_address_the_rules_refuse_never_reaches_the_cache_lookup(self, network, cache, clock):
        cache.documents.append({"_id": "http://client.example.test/client.json",
                                "document": a_document(),
                                "fetched_at": NOW, "expires_at": NOW + timedelta(hours=1)})
        with pytest.raises(ClientDocuments.ClientDocumentRefused):
            ClientDocuments.read("http://client.example.test/client.json")


class TestTheNetworkRecordsTheReadersLookups:
    def test_a_lookup_from_another_thread_is_not_the_readers(self, network):
        other = threading.Thread(target=lambda: _quietly_look_up("127.0.0.1", 1), name="monitor")
        other.start()
        other.join()
        assert network.lookups == []


def _quietly_look_up(host, port):
    try:
        socket.getaddrinfo(host, port)
    except socket.gaierror:
        pass


class TestTheFake:
    FAKE_URL = "https://fake-client.example.test/client.json"

    @pytest.fixture
    def fakes(self, monkeypatch):
        from conftest import FakeApplicationsCollection

        collection = FakeApplicationsCollection()
        collection.documents.append({"_id": self.FAKE_URL, "document": a_document(
            client_id=self.FAKE_URL, client_name="A fake app")})
        monkeypatch.setattr(ClientDocuments, "_fake_collection", lambda: collection)
        return collection

    def test_the_collection_is_fake_client_documents(self):
        assert ClientDocuments.FAKE_COLLECTION == "fake_client_documents"
        assert ClientDocuments.FAKE_VAR == "CLIENT_DOCUMENT_FAKE"

    def test_is_read_when_both_switches_are_on(self, monkeypatch, network, fakes, cache):
        monkeypatch.setenv("ALLOW_INSECURE_LOCAL_DEV", "true")
        monkeypatch.setenv("CLIENT_DOCUMENT_FAKE", "true")
        document = ClientDocuments.read(self.FAKE_URL)
        assert document["client_name"] == "A fake app"
        assert network.lookups == [] and network.connections == []

    @pytest.mark.parametrize("value", ["true", "TRUE", " 1 ", "1"])
    def test_takes_each_spelling_of_on_the_other_switches_take(self, value, monkeypatch, network, fakes):
        monkeypatch.setenv("ALLOW_INSECURE_LOCAL_DEV", value)
        monkeypatch.setenv("CLIENT_DOCUMENT_FAKE", value)
        assert ClientDocuments.read(self.FAKE_URL)["client_name"] == "A fake app"

    def test_is_not_read_with_the_fake_switch_alone(self, monkeypatch, network, fakes, cache):
        monkeypatch.setenv("CLIENT_DOCUMENT_FAKE", "true")
        refused(self.FAKE_URL)
        assert network.lookups == [("fake-client.example.test", 443)]

    def test_is_not_read_with_the_hatch_alone(self, monkeypatch, network, fakes, cache):
        monkeypatch.setenv("ALLOW_INSECURE_LOCAL_DEV", "true")
        refused(self.FAKE_URL)
        assert network.lookups == [("fake-client.example.test", 443)]

    @pytest.mark.parametrize("value", ["false", "0", "", "yes", "on"])
    def test_is_not_read_when_the_fake_switch_is_not_on(self, value, monkeypatch, network, fakes):
        monkeypatch.setenv("ALLOW_INSECURE_LOCAL_DEV", "true")
        monkeypatch.setenv("CLIENT_DOCUMENT_FAKE", value)
        refused(self.FAKE_URL)
        assert network.lookups != []

    def test_a_deployed_host_never_reads_it(self, monkeypatch, network, fakes):
        monkeypatch.setenv("CLIENT_DOCUMENT_FAKE", "true")
        monkeypatch.setenv("VERCEL", "1")
        refused(self.FAKE_URL)
        assert network.lookups != []

    def test_a_document_it_does_not_hold_is_refused(self, monkeypatch, network, fakes):
        monkeypatch.setenv("ALLOW_INSECURE_LOCAL_DEV", "true")
        monkeypatch.setenv("CLIENT_DOCUMENT_FAKE", "true")
        refused("https://unknown.example.test/client.json")
        assert network.lookups == []

    def test_a_document_it_holds_is_validated_as_a_fetched_one_is(self, monkeypatch, network, fakes):
        monkeypatch.setenv("ALLOW_INSECURE_LOCAL_DEV", "true")
        monkeypatch.setenv("CLIENT_DOCUMENT_FAKE", "true")
        fakes.documents[0]["document"]["redirect_uris"] = ["http://evil.test/cb"]
        refused(self.FAKE_URL)

    def test_the_client_id_rules_still_apply(self, monkeypatch, network, fakes):
        monkeypatch.setenv("ALLOW_INSECURE_LOCAL_DEV", "true")
        monkeypatch.setenv("CLIENT_DOCUMENT_FAKE", "true")
        fakes.documents.append({"_id": "http://plain.example.test/x", "document": a_document()})
        refused("http://plain.example.test/x")

    def test_is_not_cached(self, monkeypatch, network, fakes, cache):
        monkeypatch.setenv("ALLOW_INSECURE_LOCAL_DEV", "true")
        monkeypatch.setenv("CLIENT_DOCUMENT_FAKE", "true")
        ClientDocuments.read(self.FAKE_URL)
        assert cache.documents == []

    def test_each_use_is_logged_as_the_hatch_logs_every_defense_it_turns_off(self, monkeypatch, network,
                                                                              fakes, caplog):
        monkeypatch.setenv("ALLOW_INSECURE_LOCAL_DEV", "true")
        monkeypatch.setenv("CLIENT_DOCUMENT_FAKE", "true")
        with caplog.at_level("WARNING"):
            ClientDocuments.read(self.FAKE_URL)
        assert "CLIENT_DOCUMENT_FAKE" in caplog.text
