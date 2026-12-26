import secrets
import string


def generate_verification_token() -> str:
    return secrets.token_urlsafe(24)


def generate_reset_token() -> str:
    return secrets.token_urlsafe(24)


def generate_otp() -> str:
    return ''.join(secrets.choice(string.digits) for _ in range(6))
