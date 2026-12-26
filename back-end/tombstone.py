from datetime import datetime, timezone
import uuid
from typing import Any, Dict, Mapping, Optional

DELETING = "deleting"

LIVE: Mapping[str, Any] = {DELETING: {"$exists": False}}


def live(query: Mapping[str, Any]) -> Dict[str, Any]:
    if DELETING in query:
        raise RuntimeError(f"live() was given a query that already names {DELETING}")
    return {**query, **LIVE}


def tombstone_of(document: Optional[Mapping[str, Any]]) -> Optional[Dict[str, Any]]:
    found = (document or {}).get(DELETING)
    return dict(found) if isinstance(found, Mapping) else None


def new_tombstone(by: Optional[str]) -> Dict[str, Any]:
    return {"at": datetime.now(timezone.utc).isoformat(), "by": by, "trail_id": str(uuid.uuid4())}
