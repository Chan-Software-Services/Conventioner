from datetime import datetime, timezone
from typing import Optional

import account_secrets

OLD_SIGN_IN_FIELDS = (
    "otp", "otp_expires", "otp_attempts",
    "password_reset_token", "password_reset_token_expires",
    "verification_token", "verification_token_expires",
)


def live_code(code: str, expires_at: Optional[datetime] = None, tries: int = 0) -> dict:
    if expires_at is None:
        expires_at = datetime.now(timezone.utc) + account_secrets.CODE_LIFE
    return {
        "hash": account_secrets.hash_code(code),
        "expires_at": expires_at,
        "next_allowed_at": expires_at + account_secrets.CODE_WAIT,
        "tries": tries,
        "state": account_secrets.LIVE,
    }


def live_link(link: str, expires_at: Optional[datetime] = None) -> dict:
    if expires_at is None:
        expires_at = datetime.now(timezone.utc) + account_secrets.RESET_LIFE
    return {
        "hash": account_secrets.hash_link(link),
        "expires_at": expires_at,
        "next_allowed_at": expires_at + account_secrets.RESET_WAIT,
        "tries": 0,
        "state": account_secrets.LIVE,
    }


def live_verification_link(link: str, expires_at: Optional[datetime] = None) -> dict:
    if expires_at is None:
        expires_at = datetime.now(timezone.utc) + account_secrets.VERIFY_LIFE
    return {
        "hash": account_secrets.hash_link(link),
        "expires_at": expires_at,
        "next_allowed_at": expires_at - account_secrets.VERIFY_LIFE,
        "tries": 0,
        "state": account_secrets.LIVE,
    }


def stored_code(account: dict) -> Optional[dict]:
    return (account.get("secrets") or {}).get("code")


def stored_link(account: dict) -> Optional[dict]:
    return (account.get("secrets") or {}).get("reset")


def stored_verification_link(account: dict) -> Optional[dict]:
    return (account.get("secrets") or {}).get("verify")
