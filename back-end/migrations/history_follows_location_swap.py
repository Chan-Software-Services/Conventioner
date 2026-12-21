#!/usr/bin/env python3
import os
import sys
from typing import Any, Dict, List, Mapping, NamedTuple, Optional, Tuple

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from history import FLOORPLAN, HISTORY_COLLECTION, MARKET_ID_FIELD, PLAN  # noqa: E402
from market_documents import MARKETS_COLLECTION, market_doc_key  # noqa: E402
from tombstone import live  # noqa: E402

SETUP = market_doc_key("setup_object")

AS_RECORDED = "location_as_recorded"

NEEDS_IDS = "Run migrations/migrate_layouts.py first, which stores the ids every read gives."


class Refused(Exception):
    pass


class Incomplete(Exception):
    pass


class Rename(NamedTuple):
    key: Any
    read_as: Optional[str]
    recorded: Optional[str]
    name: str


class Following(NamedTuple):
    ids: Tuple[str, str]
    trades: int
    renames: List[Rename]
    renamed_before: int


def _has_id(row: Mapping[str, Any]) -> bool:
    return isinstance(row.get("id"), str) and bool(row["id"].strip())


def _named(locations: List[Dict[str, Any]], wanted: str) -> Dict[str, Any]:
    found = ([place for place in locations if place.get("id") == wanted]
             or [place for place in locations if place.get("name") == wanted])
    if not found:
        raise Refused(f"The market's plan has no location with the id or name {wanted!r}.")
    if len(found) > 1:
        raise Refused(f"{len(found)} of the plan's locations are named {wanted!r}: name one by id.")
    if not _has_id(found[0]):
        raise Refused(f"The location {wanted!r} has no stored id. {NEEDS_IDS}")
    return found[0]


def _names_by_id(side: Any, ids: Tuple[str, str]) -> Optional[Dict[str, Optional[str]]]:
    locations = side.get("locations") if isinstance(side, dict) else None
    if not isinstance(locations, list):
        return None
    names = {place.get("id"): place.get("name") for place in locations if isinstance(place, dict)}
    return {place_id: names.get(place_id) for place_id in ids}


def _trades(history, market_id: str, ids: Tuple[str, str]) -> int:
    one, other = ids
    count = 0
    for entry in history.find({MARKET_ID_FIELD: market_id, "kind": PLAN}):
        detail = entry.get("detail") if isinstance(entry.get("detail"), dict) else {}
        before = _names_by_id(detail.get("before"), ids)
        after = _names_by_id(detail.get("after"), ids)
        if (before is not None and after is not None
                and None not in (before[one], before[other]) and before[one] != before[other]
                and (after[one], after[other]) == (before[other], before[one])):
            count += 1
    return count


def judged(document: Mapping[str, Any], history, first: str, second: str) -> Following:
    setup = document.get(SETUP)
    if not isinstance(setup, dict) or not isinstance(setup.get("locations"), list):
        raise Refused("The market has no plan.")
    locations: List[Dict[str, Any]] = setup["locations"]
    one, other = _named(locations, first), _named(locations, second)
    if one is other:
        raise Refused("Both arguments name the same location.")
    ids = (one["id"], other["id"])
    market_id = document["id"]

    trades = _trades(history, market_id, ids)
    if not trades:
        raise Refused(f"The market's history records no trade of the two names of {ids[0]} and "
                      f"{ids[1]}, so no line names the other place.")

    name_now = {one["id"]: one["name"], other["id"]: other["name"]}
    place_of = {
        layout["id"]: layout.get("locationId")
        for layout in setup.get("floorplans") or []
        if isinstance(layout, dict) and isinstance(layout.get("id"), str)
    }
    renames, renamed_before = [], 0
    for entry in history.find({MARKET_ID_FIELD: market_id, "kind": FLOORPLAN}):
        subject = entry.get("subject") if isinstance(entry.get("subject"), dict) else {}
        place = place_of.get(subject.get("floorplan_id"))
        if place not in name_now:
            continue
        read_as = subject.get("location")
        if name_now[place] != read_as:
            recorded = subject[AS_RECORDED] if AS_RECORDED in subject else read_as
            renames.append(Rename(entry["_id"], read_as, recorded, name_now[place]))
        elif AS_RECORDED in subject:
            renamed_before += 1
    return Following(ids=ids, trades=trades, renames=renames, renamed_before=renamed_before)


def follow(market_id: str, first: str, second: str, db=None, dry_run: bool = False) -> Following:
    if db is None:
        from db_config import get_database
        db = get_database()
    history = db[HISTORY_COLLECTION]
    document = db[MARKETS_COLLECTION].find_one(live({"id": market_id}))
    if document is None:
        raise Refused(f"No market has the id {market_id!r}.")
    judgment = judged(document, history, first, second)

    print(f"market {market_id}:" + (" (dry run: nothing is written)" if dry_run else ""))
    print(f"  - locations {judgment.ids[0]} and {judgment.ids[1]}: {judgment.trades} trade(s) of "
          "their names recorded")
    print(f"  - their layouts' save(s): {len(judgment.renames)} to rename, "
          f"{judgment.renamed_before} renamed before")
    print("  - layouts removed with their location, and changes on Market Setup: left as written")
    if dry_run:
        print(f"\nwould rename {len(judgment.renames)} line(s).")
        return judgment

    renamed = 0
    for rename in judgment.renames:
        written = history.update_one(
            {"_id": rename.key, MARKET_ID_FIELD: market_id, "kind": FLOORPLAN,
             "subject.location": rename.read_as},
            {"$set": {"subject.location": rename.name, f"subject.{AS_RECORDED}": rename.recorded}})
        renamed += written.matched_count
    if renamed != len(judgment.renames):
        raise Incomplete(
            f"renamed {renamed} of {len(judgment.renames)} line(s): the others changed between the "
            "read and the write. Run it again.")
    print(f"\nrenamed {renamed} line(s).")
    return judgment


def main(argv: List[str]) -> int:
    dry_run = "--dry-run" in argv
    arguments = [argument for argument in argv if argument != "--dry-run"]
    if len(arguments) != 3 or any(argument.startswith("--") for argument in arguments):
        print("usage: history_follows_location_swap.py <market-id> <location> <location> "
              "[--dry-run]", file=sys.stderr)
        return 2
    try:
        follow(*arguments, dry_run=dry_run)
    except Refused as refusal:
        print(f"refused, nothing written: {refusal}", file=sys.stderr)
        return 1
    except Incomplete as incomplete:
        print(incomplete, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
