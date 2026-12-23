import time
from typing import Optional, Dict, Any

import jwt

from utils.secret_key import vendor_token_key

APPLICATION_TOKEN_EXPIRY_SECONDS = 30 * 60


def generate_application_token(market_id: str, email: str) -> str:
    now = int(time.time())
    payload: Dict[str, Any] = {
        "market_id": market_id,
        "email": email,
        "iat": now,
        "exp": now + APPLICATION_TOKEN_EXPIRY_SECONDS,
    }
    return jwt.encode(payload, vendor_token_key(), algorithm="HS256")


def verify_application_token(token: str) -> Optional[Dict[str, Any]]:
    try:
        payload = jwt.decode(token, vendor_token_key(), algorithms=["HS256"])
    except jwt.InvalidTokenError:
        return None
    if not payload.get("market_id") or not payload.get("email"):
        return None
    return payload
