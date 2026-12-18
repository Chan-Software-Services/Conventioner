import ipaddress
import os
import threading
from pymongo import MongoClient

SERVER_SELECTION_TIMEOUT_MS = 5000
CONNECT_TIMEOUT_MS = 5000
SOCKET_TIMEOUT_MS = 30000
MAX_POOL_SIZE = 20
MAX_IDLE_TIME_MS = 60000

MIGRATION_PROBE_TIMEOUT_MS = 3000


def get_mongodb_client(server_selection_timeout_ms=None):
    options = {
        "serverSelectionTimeoutMS": SERVER_SELECTION_TIMEOUT_MS,
        "connectTimeoutMS": CONNECT_TIMEOUT_MS,
        "socketTimeoutMS": SOCKET_TIMEOUT_MS,
        "timeoutMS": None,
        "maxPoolSize": MAX_POOL_SIZE,
        "maxIdleTimeMS": MAX_IDLE_TIME_MS,
    }
    if server_selection_timeout_ms is not None:
        options["serverSelectionTimeoutMS"] = server_selection_timeout_ms

    mongodb_uri = os.getenv('MONGODB_URI')
    if mongodb_uri:
        return MongoClient(mongodb_uri, **options)

    mongodb_host = os.getenv('MONGODB_HOST', '127.0.0.1')
    mongodb_port = os.getenv('MONGODB_PORT', '27017')
    mongodb_user = os.getenv('MONGODB_USER', 'admin')
    mongodb_password = os.getenv('MONGODB_PASSWORD', 'secret')
    mongodb_auth_db = os.getenv('MONGODB_AUTH_DB', 'admin')

    connection_string = f"mongodb://{mongodb_user}:{mongodb_password}@{mongodb_host}:{mongodb_port}/{mongodb_auth_db}"
    return MongoClient(connection_string, **options)


UNNAMED_DATABASE_REFUSAL = (
    "Refusing: neither MONGODB_HOST nor MONGODB_URI is set, so this would use 127.0.0.1:27017, "
    "which on a developer's machine is the primary checkout's stack. Run it in the back-end container "
    "of the stack you mean, which sets MONGODB_HOST (scripts/th-compose.sh exec backend python "
    "/app/<script>, or docker compose exec for the primary stack), or set MONGODB_HOST and "
    "MONGODB_PORT to that stack's MongoDB."
)

PRIMARY_STACK_REFUSAL = (
    "Refusing: the environment names {target}, which on a developer's machine is the primary "
    "checkout's stack, and a stale MONGODB_HOST (back-end/.env.example's 127.0.0.1, say) names it "
    "as easily as a meant one. Run it in the back-end container of the stack you mean (scripts/"
    "th-compose.sh exec backend python /app/<script>, or docker compose exec for the primary stack), "
    "or set MONGODB_PORT to a slot's MongoDB (27017 + slot * 10). To reach the primary stack's "
    "MongoDB from the host after all, set ALLOW_PRIMARY_STACK=true as well."
)

PRIMARY_STACK_PORT = 27017

_TRUTHY = ("true", "1")


def is_loopback(host):
    if host.lower() == "localhost":
        return True
    try:
        address = ipaddress.ip_address(host.strip("[]"))
    except ValueError:
        return False
    return address.is_loopback or address.is_unspecified


def _host_and_port(address, default_port):
    if address.startswith("["):
        host, _, rest = address[1:].partition("]")
        port = rest[1:] if rest.startswith(":") else ""
    elif address.count(":") == 1:
        host, port = address.split(":")
    else:
        host, port = address, ""
    return host, int(port) if port.isdigit() else default_port


def uri_targets(uri):
    if not uri.startswith("mongodb://"):
        return []
    hosts = uri[len("mongodb://"):].split("/", 1)[0].split("?", 1)[0].rpartition("@")[2]
    return [_host_and_port(h, PRIMARY_STACK_PORT) for h in hosts.split(",") if h]


def _targets():
    uri = os.getenv('MONGODB_URI')
    if uri:
        return uri_targets(uri)
    port = os.getenv('MONGODB_PORT', '')
    return [(os.environ['MONGODB_HOST'], int(port) if port.isdigit() else PRIMARY_STACK_PORT)]


def require_named_database():
    if not (os.getenv('MONGODB_URI') or os.getenv('MONGODB_HOST')):
        raise SystemExit(UNNAMED_DATABASE_REFUSAL)
    if os.getenv('ALLOW_PRIMARY_STACK', '').strip().lower() in _TRUTHY:
        return
    for host, port in _targets():
        if is_loopback(host) and port == PRIMARY_STACK_PORT:
            raise SystemExit(PRIMARY_STACK_REFUSAL.format(target=f"{host}:{port}"))


_default_clients = {}
_default_clients_lock = threading.Lock()


def get_database(db_name='conventioner', server_selection_timeout_ms=None):
    if server_selection_timeout_ms is not None:
        return get_mongodb_client(server_selection_timeout_ms)[db_name]

    with _default_clients_lock:
        client = _default_clients.get(db_name)
        if client is None:
            client = get_mongodb_client(None)
            _default_clients[db_name] = client
    return client[db_name]


def get_migration_probe_database(db_name='conventioner'):
    return get_database(db_name, server_selection_timeout_ms=MIGRATION_PROBE_TIMEOUT_MS)
