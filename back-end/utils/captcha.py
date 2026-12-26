import logging
import os
from typing import Optional

import requests
from flask import has_request_context, jsonify, request

from utils.configured_secret import configured_secret, is_published
from utils.deployment import (
    INSECURE_LOCAL_DEV_VAR,
    insecure_local_dev,
    switch_on,
    warn_insecure_local_dev,
)

TURNSTILE_SECRET_KEY_VAR = "TURNSTILE_SECRET_KEY"
SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
TURNSTILE_DASHBOARD = "https://dash.cloudflare.com/?to=/:account/turnstile"
SITEVERIFY_TIMEOUT_SECONDS = 3
MAX_TOKEN_LENGTH = 2048

SIGN_UP = "sign-up"
SIGN_IN = "sign-in"
VENDOR_SIGN_IN = "vendor-sign-in"

HUMAN_CHECK_NEEDED = "Confirm you're a person, then try again."

logger = logging.getLogger(__name__)


class CaptchaNotConfiguredError(RuntimeError):
    pass


def configured_value() -> str:
    return os.getenv(TURNSTILE_SECRET_KEY_VAR, "")


def verifiable_secret() -> str:
    return configured_secret(configured_value())


def assert_captcha_configured() -> None:
    if is_published(configured_value()):
        raise CaptchaNotConfiguredError(
            f"{TURNSTILE_SECRET_KEY_VAR} is set to a placeholder this repository has printed or to "
            f"one of Cloudflare's published test secrets, not to a secret. A test secret answers "
            f"the same for every token whoever sent it, and a placeholder is a key Cloudflare never "
            f"issued, so the human check this variable exists to hold up would check nothing. A "
            f"truthy placeholder is worse than a blank, because a check that asks only whether the "
            f"variable is set takes it for a configured secret. Set the secret of a Turnstile "
            f"widget for this hostname ({TURNSTILE_DASHBOARD}), or clear the variable and set "
            f"{INSECURE_LOCAL_DEV_VAR}=true (with DISABLE_CAPTCHA=true) if this is a local "
            f"development machine."
        )
    if verifiable_secret():
        return
    if insecure_local_dev():
        warn_insecure_local_dev("the human check")
        return
    raise CaptchaNotConfiguredError(
        f"{TURNSTILE_SECRET_KEY_VAR} is not set. Organizer sign-up and the vendor's code request ask "
        f"the human check (Cloudflare Turnstile), and without a secret there is nothing to check a "
        f"token against, so the check would pass every caller, on routes that write to the "
        f"database and send mail from this domain. "
        f"Set {TURNSTILE_SECRET_KEY_VAR} to the secret of a Turnstile widget for this hostname "
        f"({TURNSTILE_DASHBOARD}), or set {INSECURE_LOCAL_DEV_VAR}=true if this really is a local "
        f"development machine."
    )


def human_check_needed(key: str):
    return jsonify({key: HUMAN_CHECK_NEEDED, "captcha": "required"}), 403


def captcha_passes(token: Optional[str], action: str) -> bool:
    if not token:
        return False

    if insecure_local_dev() and switch_on("DISABLE_CAPTCHA"):
        warn_insecure_local_dev("the human check (DISABLE_CAPTCHA)")
        return True

    secret = verifiable_secret()
    if not secret:
        if not insecure_local_dev():
            logger.error("TURNSTILE_SECRET_KEY is not a usable secret, refusing the request")
            return False
        warn_insecure_local_dev("the human check (no secret configured)")
        return True

    if len(token) > MAX_TOKEN_LENGTH:
        logger.info("The human check refused a token longer than Cloudflare issues")
        return False

    data = {"secret": secret, "response": token}
    caller = _caller_address()
    if caller:
        data["remoteip"] = caller

    try:
        answer = requests.post(SITEVERIFY_URL, data=data, timeout=SITEVERIFY_TIMEOUT_SECONDS)
    except requests.RequestException as e:
        return _let_through(type(e).__name__)
    except Exception as e:
        logger.error("The human check failed: %s", type(e).__name__)
        return False

    if answer.status_code >= 500:
        return _let_through(f"HTTP {answer.status_code}")
    try:
        result = answer.json()
    except ValueError:
        return _let_through("not JSON")
    if not isinstance(result, dict):
        return _let_through("not JSON")

    codes = result.get("error-codes") or []
    if isinstance(codes, list) and "internal-error" in codes:
        return _let_through("internal-error")

    if result.get("success") is not True:
        logger.info("The human check refused a token")
        return False
    if result.get("action") != action:
        logger.info("The human check refused a token made for another action")
        return False
    return True


def _caller_address() -> Optional[str]:
    if not has_request_context():
        return None
    return request.remote_addr or None


def _let_through(kind: str) -> bool:
    logger.warning(
        "The human check could not be reached (%s); let through under the sign-in limits", kind)
    return True
