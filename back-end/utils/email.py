import html
import os
import logging
import unicodedata
from datetime import datetime, timezone
from urllib.parse import urlsplit

import resend
from resend.exceptions import ResendError

from utils.configured_secret import configured_secret, is_published
from utils.deployment import (
    INSECURE_LOCAL_DEV_VAR,
    insecure_local_dev,
    switch_on,
    warn_insecure_local_dev,
)

logger = logging.getLogger(__name__)

RESEND_API_KEY_VAR = "RESEND_API_KEY"
FRONTEND_URL_VAR = "FRONTEND_URL"
FROM_EMAIL_VAR = "FROM_EMAIL"

DEFAULT_FRONTEND_URL = "http://127.0.0.1:5173"
SHARED_SENDER = "onboarding@resend.dev"
DEFAULT_FROM_EMAIL = SHARED_SENDER

MAIL_TIMEOUT_SECONDS = 10

resend.default_http_client = resend.RequestsClient(timeout=MAIL_TIMEOUT_SECONDS)


def one_line(text: str) -> str:
    spaced = "".join(" " if unicodedata.category(c) == "Cc" else c for c in text)
    return " ".join(spaced.split())


def configured_value() -> str:
    return os.getenv(RESEND_API_KEY_VAR, "")


def sendable_key() -> str:
    return configured_secret(configured_value())


def frontend_url() -> str:
    url = os.getenv(FRONTEND_URL_VAR, "").strip() or DEFAULT_FRONTEND_URL
    return url[:-1] if url.endswith("/") else url


def from_email() -> str:
    return os.getenv(FROM_EMAIL_VAR, "").strip() or DEFAULT_FROM_EMAIL


class MailLinksNotConfiguredError(RuntimeError):
    pass


class SenderNotConfiguredError(RuntimeError):
    pass


def _an_https_origin(url: str) -> bool:
    try:
        parts = urlsplit(url)
        host = parts.hostname
    except ValueError:
        return False
    return (
        parts.scheme == "https"
        and bool(host)
        and parts.path in ("", "/")
        and not parts.query
        and not parts.fragment
    )


def assert_mail_links_configured() -> None:
    value = os.getenv(FRONTEND_URL_VAR, "").strip()
    if insecure_local_dev():
        if not value:
            warn_insecure_local_dev(
                f"a configured address for mailed links ({FRONTEND_URL_VAR}: they point at "
                f"{DEFAULT_FRONTEND_URL})"
            )
        return
    if not value:
        raise MailLinksNotConfiguredError(
            f"{FRONTEND_URL_VAR} is not set. It is where every link this product mails points - "
            f"the verification link, the reset link, the vendor's page, the door's link - and "
            f"Discord's redirect after connecting a server. Unset, each points at "
            f"{DEFAULT_FRONTEND_URL}. Set it to the address organizers sign in at "
            f"(https://conventioner.io in production), or set {INSECURE_LOCAL_DEV_VAR}=true if "
            f"this really is a local development machine."
        )
    if not _an_https_origin(value):
        raise MailLinksNotConfiguredError(
            f"{FRONTEND_URL_VAR} is {value!r}, which is not an https:// address with no path. "
            f"Every mailed link is this address plus a path, so it must be the origin organizers "
            f"sign in at, such as https://conventioner.io."
        )


def assert_sender_configured() -> None:
    value = os.getenv(FROM_EMAIL_VAR, "").strip()
    if insecure_local_dev():
        if not value:
            warn_insecure_local_dev(
                f"a configured sender ({FROM_EMAIL_VAR}: mail goes from {DEFAULT_FROM_EMAIL})"
            )
        return
    if value and "@" not in value:
        raise SenderNotConfiguredError(
            f"{FROM_EMAIL_VAR} is {value!r}, which is not an address. It is the address every mail "
            f"this product sends is from. Set it to an address on the domain verified in Resend "
            f"(registration@conventioner.io in production)."
        )
    if not value:
        raise SenderNotConfiguredError(
            f"{FROM_EMAIL_VAR} is not set. It is the address every mail this product sends is "
            f"from. Unset, mail goes from Resend's shared {SHARED_SENDER}, which delivers only to "
            f"the Resend account's own address. Set it to an address on the domain verified in "
            f"Resend (registration@conventioner.io in production), or set "
            f"{INSECURE_LOCAL_DEV_VAR}=true if this really is a local development machine."
        )
    if SHARED_SENDER in value.lower():
        raise SenderNotConfiguredError(
            f"{FROM_EMAIL_VAR} is Resend's shared {SHARED_SENDER}, which delivers only to the "
            f"Resend account's own address, so no organizer or vendor would receive a mail. Set it "
            f"to an address on the domain verified in Resend."
        )


def ready_mailer() -> bool:
    key = sendable_key()
    if not key:
        return False
    resend.api_key = key
    return True


class MailerNotConfiguredError(RuntimeError):
    pass


def assert_mailer_configured() -> None:
    if is_published(configured_value()):
        raise MailerNotConfiguredError(
            f"{RESEND_API_KEY_VAR} is set to a placeholder this repository has printed, not to a "
            f"key. Resend rejects it, so every verification link, reset link and OTP this product "
            f"owes is a 500 with the account rolled back behind it - the same deployment that "
            f"cannot onboard anybody, arrived at by way of a check that passed. A truthy "
            f"placeholder is worse than a blank, because a check that asks only whether the "
            f"variable is set takes it for a configured secret. Set a real key "
            f"(https://resend.com/api-keys), or clear the variable and set "
            f"{INSECURE_LOCAL_DEV_VAR}=true (with DISABLE_EMAIL=true) if this is a local "
            f"development machine."
        )
    if sendable_key():
        return
    if insecure_local_dev():
        warn_insecure_local_dev(f"outbound email ({RESEND_API_KEY_VAR})")
        return
    raise MailerNotConfiguredError(
        f"{RESEND_API_KEY_VAR} is not set. It delivers every mail this product sends, and so every "
        f"route by which an organizer account is reached (docs/RELEASING.md lists them). Without "
        f"it, registration fails and rolls the account back, an unverified organizer can never "
        f"log in, and reset and OTP answer 500: not a degraded deployment, one that cannot onboard "
        f"anybody. Set {RESEND_API_KEY_VAR} (https://resend.com/api-keys), or "
        f"set {INSECURE_LOCAL_DEV_VAR}=true if this really is a local development machine."
    )


def _email_disabled() -> bool:
    if not insecure_local_dev():
        return False
    return switch_on("DISABLE_EMAIL")


def send_mail(kind: str, email: str, subject: str, html: str, text: str) -> bool:
    if _email_disabled():
        logger.info("DISABLE_EMAIL is enabled - skipping %s email", kind)
        return True

    if not ready_mailer():
        logger.error("Cannot send %s email: RESEND_API_KEY not set", kind)
        return False

    try:
        response = resend.Emails.send({
            "from": from_email(),
            "to": [email],
            "subject": subject,
            "html": html,
            "text": text,
        })
    except ResendError as e:
        logger.error("Error sending %s email: %s, status %s", kind, type(e).__name__, e.code)
        return False
    except Exception as e:
        logger.error("Error sending %s email: %s", kind, type(e).__name__)
        return False

    if response and hasattr(response, "id"):
        logger.info("Sent the %s email, Resend ID: %s", kind, response.id)
        return True
    logger.error("The %s email send returned no message id (%s)", kind, type(response).__name__)
    return False


def send_verification_email(email: str, token: str) -> bool:
    verification_url = f"{frontend_url()}/verify-email?token={token}"

    html_content = f"""
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Verify your email address</title>
    </head>
    <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h1 style="color: #36826f;">Verify your email address</h1>
        <p>Thank you for registering. Please verify your email address by clicking the link below:</p>
        <p style="text-align: center; margin: 30px 0;">
            <a href="{verification_url}" style="background-color: #36826f; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; display: inline-block;">Verify email address</a>
        </p>
        <p>Or copy and paste this link into your browser:</p>
        <p style="word-break: break-all; color: #666;">{verification_url}</p>
        <p style="color: #777474; font-size: 12px; margin-top: 30px;">This link will expire in 1 hour.</p>
        <p style="color: #777474; font-size: 12px;">If you didn't create an account, please ignore this email.</p>
    </body>
    </html>
    """

    text_content = f"""
    Verify your email address

    Thank you for registering. Please verify your email address by visiting the following link:

    {verification_url}

    This link will expire in 1 hour.

    If you didn't create an account, please ignore this email.
    """

    return send_mail("verification", email, "Verify your email address", html_content, text_content)


def send_account_exists_email(email: str) -> bool:
    sign_in_url = f"{frontend_url()}/login"
    reset_url = f"{frontend_url()}/reset-password-request"
    subject = "You already have a Conventioner account"

    html_content = f"""
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>{subject}</title>
    </head>
    <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h1 style="color: #36826f;">{subject}</h1>
        <p>Someone, maybe you, tried to create a Conventioner account with this email address. You already have one.</p>
        <p>Sign in: <a href="{sign_in_url}" style="color: #36826f; word-break: break-all;">{sign_in_url}</a></p>
        <p>Forgot your password? Reset it: <a href="{reset_url}" style="color: #36826f; word-break: break-all;">{reset_url}</a></p>
        <p style="color: #777474; font-size: 12px; margin-top: 30px;">If this wasn't you, you can ignore this email: nothing about your account has changed.</p>
    </body>
    </html>
    """

    text_content = f"""
    {subject}

    Someone, maybe you, tried to create a Conventioner account with this email address. You already have one.

    Sign in: {sign_in_url}

    Forgot your password? Reset it: {reset_url}

    If this wasn't you, you can ignore this email: nothing about your account has changed.
    """

    return send_mail("existing account", email, subject, html_content, text_content)


_INVITED_AS = {
    "market": {"admin": "as an Admin", "editor": "as an Editor", "viewer": "as a Viewer"},
    "organization": {"admin": "as an admin", "member": "as a member"},
}


def send_invitation_email(
    email: str, inviter_email: str, target_name: str, kind: str, role: str, ends_at: datetime,
) -> bool:
    inviter = one_line(inviter_email)
    name = one_line(target_name)
    joining = name if kind == "market" else f"the organization {name}"
    invited = f"{inviter} invited you to join {joining} {_INVITED_AS[kind][role]} on Conventioner."
    invitations_url = f"{frontend_url()}/invitations"
    ends_utc = ends_at.astimezone(timezone.utc)
    ends = f"It ends on {ends_utc.day} {ends_utc:%B %Y} at {ends_utc:%H:%M} UTC."
    subject = f"{inviter} invited you to {name}"

    html_content = f"""
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>{html.escape(subject)}</title>
    </head>
    <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h1 style="color: #36826f;">{html.escape(subject)}</h1>
        <p>{html.escape(invited)}</p>
        <p>To accept or decline, sign in with this email address: <a href="{invitations_url}" style="color: #36826f; word-break: break-all;">{invitations_url}</a></p>
        <p>No account yet? Create one with this email address first, and the invitation will be waiting.</p>
        <p>{ends}</p>
        <p style="color: #777474; font-size: 12px; margin-top: 30px;">If you weren't expecting it, you can ignore this email: nothing happens unless you accept.</p>
    </body>
    </html>
    """

    text_content = f"""
    {subject}

    {invited}

    To accept or decline, sign in with this email address: {invitations_url}

    No account yet? Create one with this email address first, and the invitation will be waiting.

    {ends}

    If you weren't expecting it, you can ignore this email: nothing happens unless you accept.
    """

    return send_mail("invitation", email, subject, html_content, text_content)


def send_password_reset_email(email: str, token: str) -> bool:
    reset_url = f"{frontend_url()}/reset-password?token={token}"

    html_content = f"""
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Reset your password</title>
    </head>
    <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h1 style="color: #36826f;">Reset your password</h1>
        <p>You requested to reset your password. Click the link below to create a new password:</p>
        <p style="text-align: center; margin: 30px 0;">
            <a href="{reset_url}" style="background-color: #36826f; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; display: inline-block;">Reset password</a>
        </p>
        <p>Or copy and paste this link into your browser:</p>
        <p style="word-break: break-all; color: #666;">{reset_url}</p>
        <p style="color: #777474; font-size: 12px; margin-top: 30px;">This link will expire in 1 hour.</p>
        <p style="color: #777474; font-size: 12px;">If you didn't request a password reset, please ignore this email.</p>
    </body>
    </html>
    """

    text_content = f"""
    Reset your password

    You requested to reset your password. Visit the following link to create a new password:

    {reset_url}

    This link will expire in 1 hour.

    If you didn't request a password reset, please ignore this email.
    """

    return send_mail("password reset", email, "Reset your password", html_content, text_content)


def send_otp_email(email: str, otp: str) -> bool:
    html_content = f"""
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Your Login Code</title>
    </head>
    <body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
        <h1 style="color: #36826f;">Your sign-in code</h1>
        <p>You asked to sign in with a code. Here it is:</p>
        <div style="background-color: #f5f5f5; border: 2px dashed #36826f; padding: 20px; text-align: center; margin: 30px 0;">
            <p style="font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #36826f; margin: 0;">{otp}</p>
        </div>
        <p style="color: #777474; font-size: 12px; margin-top: 30px;">This code will expire in 5 minutes.</p>
        <p style="color: #777474; font-size: 12px;">If you didn't request this code, please ignore this email.</p>
    </body>
    </html>
    """

    text_content = f"""
    Your sign-in code

    You asked to sign in with a code. Here it is:

    {otp}

    This code will expire in 5 minutes.

    If you didn't request this code, please ignore this email.
    """

    return send_mail("sign-in code", email, "Your sign-in code", html_content, text_content)
