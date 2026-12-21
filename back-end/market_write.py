from typing import Any, Dict, Mapping, NamedTuple, Optional, Sequence

from pymongo import ReturnDocument

from client_errors import ConflictError, NotFoundError
from datatypes import Market
from db_config import get_database
from market_documents import MARKETS_COLLECTION, market_doc_key
from tombstone import live, tombstone_of

markets_collection = get_database()[MARKETS_COLLECTION]

MARKET_CHANGED = (
    "This market changed while you were working on it, so your change was not saved. "
    "Reload to see the latest, then make your change again."
)


class MarketNotFoundError(NotFoundError):
    pass


class MarketChanged(ConflictError):
    def __init__(self, latest: Dict[str, Any]):
        super().__init__(MARKET_CHANGED)
        self.latest = latest

    def body(self) -> Dict[str, Any]:
        return {"error": MARKET_CHANGED, "code": "market_changed"}


class Written(NamedTuple):
    revisions: Dict[str, int]


_MISSING = object()


def write_market(
    as_read: Market | Mapping[str, Any],
    update: Mapping[str, Any],
    *,
    holds: Sequence[str] = (),
    revisions: Optional[Mapping[str, Optional[int]]] = None,
    counts: Sequence[str] = (),
) -> Written:
    document = document_as_read(as_read)
    revisions = dict(revisions or {})
    market_id = document["id"]

    condition: Dict[str, Any] = live({"id": market_id})
    for key in (market_doc_key("phase"), *holds):
        condition[key] = _held_at(document, key)
    for key, revision in revisions.items():
        condition[key] = {"$in": [None, 0]} if not revision else revision

    counted = [*revisions, *counts]
    written = dict(update)
    if counted:
        increments = dict(written.get("$inc", {}))
        for key in counted:
            if key in increments:
                raise RuntimeError(f"write_market counts {key} itself; the update must not")
            increments[key] = 1
        written["$inc"] = increments

    after = markets_collection.find_one_and_update(
        condition, written, projection={"_id": 1, **{key: 1 for key in counted}},
        return_document=ReturnDocument.AFTER,
    )
    if after is None:
        latest = markets_collection.find_one({"id": market_id})
        if latest is None or tombstone_of(latest) is not None:
            raise MarketNotFoundError("Market not found")
        raise MarketChanged(latest)
    return Written({key: _value_at(after, key) for key in counted})


def document_as_read(as_read: Market | Mapping[str, Any]) -> Mapping[str, Any]:
    if not isinstance(as_read, Market):
        return as_read
    stored = as_read._stored_document
    if stored is None:
        raise RuntimeError(
            "write_market was given a Market with no stored document: hand it the market a loader "
            "read (market_from_document), not one built in code")
    return stored


def _held_at(document: Mapping[str, Any], key: str) -> Any:
    value = _value_at(document, key)
    if value is _MISSING:
        return {"$exists": False}
    if isinstance(value, Mapping) and value and next(iter(value)).startswith("$"):
        return {"$eq": value}
    return value


def _value_at(document: Mapping[str, Any], key: str) -> Any:
    value: Any = document
    for part in key.split("."):
        if isinstance(value, list):
            raise RuntimeError(f"write_market cannot hold {key}: it runs through a list")
        if not isinstance(value, Mapping) or part not in value:
            return _MISSING
        value = value[part]
    return value
