import os

from flask import Flask
from werkzeug.middleware.proxy_fix import ProxyFix

from utils.deployment import (
    INSECURE_LOCAL_DEV_VAR,
    insecure_local_dev,
    warn_insecure_local_dev,
)

TRUSTED_PROXY_HOPS_VAR = "TRUSTED_PROXY_HOPS"


class TrustedProxyConfigError(RuntimeError):
    pass


def trusted_proxy_hops() -> int:
    raw = os.getenv(TRUSTED_PROXY_HOPS_VAR, "").strip()

    if not raw:
        if not insecure_local_dev():
            raise TrustedProxyConfigError(
                f"{TRUSTED_PROXY_HOPS_VAR} is not set. It is the number of proxies of this "
                f"deployment's own that a request passes through before it reaches Flask (a reverse "
                f"proxy, a load balancer, or a serverless ingress each count as one). Without it, "
                f"the address this app takes for the caller's is the proxy's - the same address for "
                f"every caller in the world - and that address is what the sign-in limits count "
                f"each caller by, and what the human check reports to Cloudflare. Set it to 0 only "
                f"if Flask is exposed directly, or set {INSECURE_LOCAL_DEV_VAR}=true if this really is a local development machine."
            )
        warn_insecure_local_dev(f"the trusted-proxy hop count ({TRUSTED_PROXY_HOPS_VAR})")
        return 0

    try:
        hops = int(raw)
    except ValueError as exc:
        raise TrustedProxyConfigError(
            f"{TRUSTED_PROXY_HOPS_VAR} must be a whole number of proxies, not {raw!r}."
        ) from exc

    if hops < 0:
        raise TrustedProxyConfigError(
            f"{TRUSTED_PROXY_HOPS_VAR} must be zero or more, not {hops}."
        )

    return hops


def install_trusted_proxy_fix(app: Flask, hops: int) -> None:
    if not hops:
        return

    app.wsgi_app = ProxyFix(
        app.wsgi_app, x_for=hops, x_proto=hops, x_host=0, x_port=0, x_prefix=0,
    )
