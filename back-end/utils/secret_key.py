import hashlib
import hmac
import logging
import os
import secrets

from utils.configured_secret import configured_secret, is_published
from utils.deployment import (
    INSECURE_LOCAL_DEV_VAR,
    insecure_local_dev,
    warn_insecure_local_dev,
)

logger = logging.getLogger(__name__)

SECRET_KEY_VAR = "SECRET_KEY"

MINIMUM_SECRET_LENGTH = 32

_ephemeral_secret = None

ORGANIZER_SESSIONS = "organizer sessions"
VENDOR_TOKENS = "vendor tokens"


class SecretKeyNotConfiguredError(RuntimeError):
    pass


def signing_secret() -> str:
    value = os.getenv(SECRET_KEY_VAR, "")
    _reject_a_secret_that_is_not_one(value)

    configured = configured_secret(value)
    if configured:
        return configured

    if insecure_local_dev():
        return _ephemeral_dev_secret()

    raise SecretKeyNotConfiguredError(
        f"{SECRET_KEY_VAR} is not set. Every signing key this process uses is derived from it, the "
        f"organizer's session cookie's among them, so a process without one has no way to tell a "
        f"session it issued from a session an attacker wrote -- and a session an attacker wrote "
        f"reads and overwrites any organizer's markets, vendors and applications, with no password "
        f"and no login. There is deliberately no default: a fallback secret in a repository is a "
        f"published key. Set {SECRET_KEY_VAR} to a long random string (for example "
        f"`python -c 'import secrets; print(secrets.token_urlsafe(48))'`), or set "
        f"{INSECURE_LOCAL_DEV_VAR}=true if this really is a local development machine."
    )


def derived_key(secret: str, purpose: str) -> str:
    return hmac.new(secret.encode(), f"conventioner {purpose}".encode(), hashlib.sha256).hexdigest()


def vendor_token_key() -> str:
    return derived_key(signing_secret(), VENDOR_TOKENS)


def _reject_a_secret_that_is_not_one(value: str) -> None:
    if is_published(value):
        raise SecretKeyNotConfiguredError(
            f"{SECRET_KEY_VAR} is set to a value this repository has published. It appears in the "
            f"source history, the env template or the deploy guide, so it is readable by anyone who "
            f"can read the repo - which makes it a key, not a secret: a session cookie naming any "
            f"organizer can be minted from it and spent against the organizer API with no password "
            f"and no login. That is the exact vulnerability this check exists to close, and setting "
            f"the old value back would close nothing. Generate a real one with "
            f"`python -c 'import secrets; print(secrets.token_urlsafe(48))'`. Rotating the key ends "
            f"every session currently signed with it, so organizers will be asked to log in again "
            f"once; a key everyone already holds is not the alternative."
        )

    configured = configured_secret(value)
    if configured and len(configured) < MINIMUM_SECRET_LENGTH:
        raise SecretKeyNotConfiguredError(
            f"{SECRET_KEY_VAR} is {len(configured)} characters long. A signing key is only worth the "
            f"work it takes to guess: every signing key is derived from this one, the organizer's "
            f"session cookie's among them, and a short one is brute-forced offline from a "
            f"single cookie, after which sessions for any organizer can be minted at will. At least "
            f"{MINIMUM_SECRET_LENGTH} characters, and random rather than chosen - "
            f"`python -c 'import secrets; print(secrets.token_urlsafe(48))'`."
        )


def _ephemeral_dev_secret() -> str:
    global _ephemeral_secret
    if _ephemeral_secret is None:
        _ephemeral_secret = secrets.token_urlsafe(48)
        warn_insecure_local_dev(f"a configured signing secret ({SECRET_KEY_VAR})")
        logger.warning(
            "Signing with a random secret generated for this process. Sessions will not survive a "
            "restart. Set %s to keep them across restarts.",
            SECRET_KEY_VAR,
        )
    return _ephemeral_secret
