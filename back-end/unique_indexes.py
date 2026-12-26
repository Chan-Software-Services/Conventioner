from typing import Any, Dict, List, Optional, Sequence

from pymongo.errors import PyMongoError

VENDOR_DAY_FIELDS = ("market_id", "vendor_email", "date")
VENDOR_DAY_SHOWN = ("market_id", "date")
VENDOR_DAY_INDEXES: Dict[str, str] = {
    "attendance": "attendance_vendor_day_unique",
    "amounts_owed": "amounts_owed_vendor_day_unique",
}


class UniqueIndexError(RuntimeError):
    pass


def duplicate_groups(
    collection: Any, fields: Sequence[str], shown: Sequence[str],
    partial: Optional[Dict[str, Any]] = None,
) -> List[Dict[str, Any]]:
    hidden = [field for field in shown if field not in fields]
    if hidden:
        raise ValueError(f"A shown field must be one of the key's fields: {', '.join(hidden)}")
    covered = [{"$match": partial}] if partial is not None else []
    return list(collection.aggregate([
        *covered,
        {"$group": {
            "_id": {field: {"$ifNull": [f"${field}", None]} for field in fields},
            "n": {"$sum": 1},
            "ids": {"$push": "$_id"},
        }},
        {"$match": {"n": {"$gt": 1}}},
        {"$project": {"_id": 0, "ids": 1, **{field: f"$_id.{field}" for field in shown}}},
    ]))


def describe_groups(groups: List[Dict[str, Any]], shown: Sequence[str]) -> str:
    return "; ".join(
        ", ".join(f"{field} {group.get(field)}" for field in shown)
        + ": " + ", ".join(str(record_id) for record_id in group.get("ids", []))
        for group in groups
    ) or "none found"


def ensure_unique_index(
    collection: Any, fields: Sequence[str], name: str, *, shown: Sequence[str], one: str,
    partial: Optional[Dict[str, Any]] = None,
) -> None:
    if collection.index_information().get(name, {}).get("unique"):
        return
    options: Dict[str, Any] = {"unique": True, "name": name}
    if partial is not None:
        options["partialFilterExpression"] = partial
    try:
        collection.create_index([(field, 1) for field in fields], **options)
    except PyMongoError as exc:
        try:
            groups = describe_groups(
                duplicate_groups(collection, fields, shown, partial), shown)
        except PyMongoError as read_failure:
            groups = f"not read ({type(read_failure).__name__})"
        raise UniqueIndexError(
            f"The unique index {name} on {collection.name} ({', '.join(fields)}) could not be "
            f"built ({type(exc).__name__}, code {getattr(exc, 'code', None)}), so nothing stops "
            f"two records for {one}. Records sharing {one}, by {', '.join(shown)} and record id: "
            f"{groups}. Keep one of each (docs/OPERATIONS.md, When the back end refuses to boot), "
            f"then restart."
        ) from None


def ensure_vendor_day_index(collection: Any, collection_name: str) -> None:
    ensure_unique_index(
        collection, VENDOR_DAY_FIELDS, VENDOR_DAY_INDEXES[collection_name],
        shown=VENDOR_DAY_SHOWN, one="one vendor's day",
    )
