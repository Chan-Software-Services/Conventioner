import logging
import os
from typing import Optional

logger = logging.getLogger(__name__)

INSECURE_LOCAL_DEV_VAR = "ALLOW_INSECURE_LOCAL_DEV"

LOCAL_SWITCHES = (
    INSECURE_LOCAL_DEV_VAR, "DISABLE_CAPTCHA", "DISABLE_EMAIL", "DISCORD_FAKE", "CLIENT_DOCUMENT_FAKE",
    "DISABLE_USAGE_LIMITS",
)

PLATFORM_SIGNALS = ("VERCEL", "VERCEL_ENV", "VERCEL_REGION", "AWS_LAMBDA_FUNCTION_NAME")

_TRUTHY = ("true", "1")


def switch_on(name: str) -> bool:
    return os.getenv(name, "").strip().lower() in _TRUTHY


def insecure_local_dev() -> bool:
    return switch_on(INSECURE_LOCAL_DEV_VAR)


def deployed_host() -> Optional[str]:
    for signal in PLATFORM_SIGNALS:
        if os.getenv(signal, "").strip():
            return signal
    return None


class LocalSwitchOnDeployedHostError(RuntimeError):
    pass


def _listed(names: list) -> str:
    if len(names) == 1:
        return names[0]
    return f"{', '.join(names[:-1])} and {names[-1]}"


def assert_no_local_switch_on_deployed_host() -> None:
    signal = deployed_host()
    if signal is None:
        return
    on = [switch for switch in LOCAL_SWITCHES if switch_on(switch)]
    if not on:
        return
    raise LocalSwitchOnDeployedHostError(
        f"This process runs on a deployed host ({signal} is set, and only the platform sets it), "
        f"and {_listed(on)} {'is' if len(on) == 1 else 'are'} on. Each is a local-development or "
        f"test switch: {INSECURE_LOCAL_DEV_VAR} turns off the defenses this check requires, "
        f"DISABLE_CAPTCHA lets every caller sign up, DISABLE_EMAIL sends no mail and reports it "
        f"sent, DISCORD_FAKE answers for Discord from the database, "
        f"CLIENT_DOCUMENT_FAKE answers for a connected app's client document from the database, "
        f"and DISABLE_USAGE_LIMITS turns off the usage limits. "
        f"Remove them from the deployment's environment "
        f"(Vercel, the back-end project, Settings, Environment Variables), "
        f"and make sure no back-end/.env file is deployed, then deploy again."
    )


def warn_insecure_local_dev(defense: str) -> None:
    logger.warning(
        "%s is off because %s is set. That is a local-development escape hatch: the public signup, "
        "verification, password-reset and OTP endpoints are unauthenticated, they write to the "
        "database, and they send mail from this domain. Never set %s on a deployed environment.",
        defense, INSECURE_LOCAL_DEV_VAR, INSECURE_LOCAL_DEV_VAR,
    )
