#!/usr/bin/env python3
import copy
import os
import sys
from typing import Any, Dict, List, Mapping, NamedTuple, Tuple

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from pydantic import ValidationError  # noqa: E402

import api.market_actions as Actions  # noqa: E402
import history as History  # noqa: E402
import market_write as MarketWrite  # noqa: E402
from assignment.made_from import fingerprint  # noqa: E402
from datatypes import MarketPhase  # noqa: E402
from history import (  # noqa: E402
    FLOORPLAN, FLOORPLAN_REMOVED, HISTORY_COLLECTION, MARKET_ID_FIELD,
)
from market_documents import MARKETS_COLLECTION, market_doc_key, market_from_document  # noqa: E402
from market_write import MarketChanged, MarketNotFoundError, write_market  # noqa: E402
from tombstone import live  # noqa: E402

SETUP = market_doc_key("setup_object")
ASSIGNMENT = market_doc_key("assignment_object")
PLAN_REVISION = market_doc_key("plan_revision")
LOCATIONS = f"{SETUP}.locations"
SECTIONS = f"{SETUP}.sections"
ROWS = f"{ASSIGNMENT}.vendorAssignments"
MADE_FROM = f"{ASSIGNMENT}.madeFrom"
REVISION = f"{ASSIGNMENT}.revision"

SWAP_RECORDS_UNASKED = (
    "an operator's script, run from a shell and never a request: it changes the plan's locations "
    "and sections past draft, and records it as a plan write records its change, with no actor")

RECORDED_FIELDS = ("locations", "sections")

NEEDS_IDS = "Run migrations/migrate_layouts.py first, which stores the ids every read gives."


class Refused(Exception):
    pass


class Swap(NamedTuple):
    setting: Dict[str, Any]
    locations: List[Tuple[str, str, str]]
    sections: List[Tuple[str, str, str]]
    rows_changed: int
    rows_stored: int
    layouts: int
    record: str
    detail: Dict[str, Any]


def _has_id(row: Mapping[str, Any]) -> bool:
    return isinstance(row.get("id"), str) and bool(row["id"].strip())


def _named(locations: List[Dict[str, Any]], wanted: str) -> Dict[str, Any]:
    found = ([place for place in locations if place.get("id") == wanted]
             or [place for place in locations if place.get("name") == wanted])
    if not found:
        raise Refused(f"The market's plan has no location with the id or name {wanted!r}.")
    if len(found) > 1:
        raise Refused(f"{len(found)} of the plan's locations are named {wanted!r}: name one by id.")
    return found[0]


def _plan_fingerprint(document: Mapping[str, Any]) -> str:
    return fingerprint(market_from_document(dict(document)).setup_object, [], [])["plan"]


def _recorded_plan(document: Mapping[str, Any]) -> Dict[str, Any]:
    plan = market_from_document(dict(document)).setup_object.model_dump()
    return {field: plan.get(field) for field in RECORDED_FIELDS}


def record_swapped(market_id: str, detail: Mapping[str, Any]) -> None:
    History.unasked(market_id, None, Actions.CHANGE_SETUP, because=SWAP_RECORDS_UNASKED).record(
        kind=History.PLAN, detail=dict(detail))


def _runs_recorded(history, market_id: str) -> int:
    return sum(
        1 for entry in history.find({MARKET_ID_FIELD: market_id, "kind": History.PLAN})
        if entry.get("actor") is None and entry.get("action") == Actions.CHANGE_SETUP.id)


def judged(document: Mapping[str, Any], first: str, second: str) -> Swap:
    try:
        market = market_from_document(dict(document))
    except ValidationError as error:
        raise Refused(
            f"The market does not parse ({error.error_count()} field(s)); the app cannot read it "
            "either.") from error
    if market.phase is MarketPhase.DRAFT:
        raise Refused("The market is a draft: rename its locations on Market Setup.")
    setup = document.get(SETUP)
    if not isinstance(setup, dict):
        raise Refused("The market has no plan.")
    locations: List[Dict[str, Any]] = setup["locations"]
    sections: List[Dict[str, Any]] = setup["sections"]
    rows: List[Dict[str, Any]] = (document.get(ASSIGNMENT) or {}).get("vendorAssignments") or []

    one, other = _named(locations, first), _named(locations, second)
    if one is other:
        raise Refused("Both arguments name the same location.")
    for place in (one, other):
        if not _has_id(place):
            raise Refused(f"The location {place.get('name')!r} has no stored id. {NEEDS_IDS}")
        if sum(1 for each in locations if each.get("name") == place["name"]) > 1:
            raise Refused(
                f"More than one location is named {place['name']!r}, so a copy of the name does "
                "not say which it means.")
    name_after = {one["id"]: other["name"], other["id"]: one["name"]}
    name_before = {one["id"]: one["name"], other["id"]: other["name"]}
    id_of = {name: place_id for place_id, name in name_before.items()}

    new_locations = [
        {**place, "name": name_after[place["id"]]} if place is one or place is other else place
        for place in locations
    ]

    new_sections, shown, section_names = [], [], {one["id"]: set(), other["id"]: set()}
    elsewhere: Dict[Any, set] = {}
    for section in sections:
        held = section.get("location")
        if not isinstance(held, dict):
            new_sections.append(section)
            continue
        held_id, held_name, label = held.get("id"), held.get("name"), section.get("name")
        if held_id not in name_before:
            if held_name in id_of:
                raise Refused(
                    f"The section {label!r} names the location {held_name!r} with "
                    + ("another location's id." if _has_id(held) else f"no stored id. {NEEDS_IDS}"))
            elsewhere.setdefault(held_name, set()).add(label)
            new_sections.append(section)
            continue
        if held_name != name_before[held_id]:
            raise Refused(
                f"The section {label!r} holds the id of the location {name_before[held_id]!r} "
                "under another name.")
        if not _has_id(section):
            raise Refused(f"The section {label!r} has no stored id. {NEEDS_IDS}")
        section_names[held_id].add(label)
        shown.append((label, held_name, name_after[held_id]))
        new_sections.append({**section, "location": {**held, "name": name_after[held_id]}})
    both = section_names[one["id"]] & section_names[other["id"]]
    if both:
        raise Refused(f"Both locations hold a section named {sorted(map(str, both))[0]!r}.")

    new_rows, rows_changed = [], 0
    for row in rows:
        held_name, section_name = row.get("location"), row.get("section")
        if held_name in id_of:
            if section_name not in section_names[id_of[held_name]]:
                raise Refused(
                    f"A stored seat names the location {held_name!r} in the section "
                    f"{section_name!r}, which the plan does not put there.")
            new_rows.append({**row, "location": name_after[id_of[held_name]]})
            rows_changed += 1
            continue
        if (any(section_name in names for names in section_names.values())
                and section_name not in elsewhere.get(held_name, set())):
            raise Refused(
                f"A stored seat in the section {section_name!r} names a location that is not "
                "that section's.")
        new_rows.append(row)

    setting: Dict[str, Any] = {LOCATIONS: new_locations, SECTIONS: new_sections}
    if rows_changed:
        setting[ROWS] = new_rows

    after = copy.deepcopy(dict(document))
    after[SETUP] = {**setup, "locations": new_locations, "sections": new_sections}
    made_from = (document.get(ASSIGNMENT) or {}).get("madeFrom")
    if not isinstance(made_from, dict) or "plan" not in made_from:
        record = "none is stored, so none is written"
    elif made_from["plan"] == _plan_fingerprint(document):
        setting[f"{MADE_FROM}.plan"] = _plan_fingerprint(after)
        record = "carried over to the plan as swapped, so the allocation stands as it stood"
    else:
        record = "left as it is, since it already differs from the plan as read"

    layouts = sum(
        1 for layout in setup.get("floorplans") or []
        if isinstance(layout, dict) and layout.get("locationId") in name_before)
    return Swap(
        setting=setting,
        locations=[(place["id"], place["name"], name_after[place["id"]]) for place in (one, other)],
        sections=shown, rows_changed=rows_changed, rows_stored=len(rows), layouts=layouts,
        record=record, detail=History.changes(_recorded_plan(document), _recorded_plan(after)))


def _history_entries_naming(history, market_id: str, names: set) -> Tuple[int, int]:
    counts = {FLOORPLAN: 0, FLOORPLAN_REMOVED: 0}
    for entry in history.find({MARKET_ID_FIELD: market_id, "kind": {"$in": list(counts)}}):
        if (entry.get("subject") or {}).get("location") in names:
            counts[entry["kind"]] += 1
    return counts[FLOORPLAN], counts[FLOORPLAN_REMOVED]


def swap(market_id: str, first: str, second: str, db=None, dry_run: bool = False) -> Swap:
    if db is None:
        from db_config import get_database
        db = get_database()
    markets = db[MARKETS_COLLECTION]
    if markets != MarketWrite.markets_collection:
        raise RuntimeError(
            "swap_location_names reads the markets write_market writes: pass the configured "
            "database, or none")
    if not History.records_in(db):
        raise RuntimeError(
            "swap_location_names records in the history the history module writes: pass the "
            "configured database, or none")

    document = markets.find_one(live({"id": market_id}))
    if document is None:
        raise Refused(f"No market has the id {market_id!r}.")
    judgment = judged(document, first, second)

    print(f"market {market_id}:" + (" (dry run: nothing is written)" if dry_run else ""))
    for place_id, before, after in judgment.locations:
        print(f"  - location {place_id}: {before!r} -> {after!r}")
    for name, before, after in judgment.sections:
        print(f"  - section {name!r}: under {before!r} -> under {after!r}")
    print(f"  - {len(judgment.sections)} section(s); {judgment.rows_changed} of "
          f"{judgment.rows_stored} stored seat(s); {judgment.layouts} layout(s), each kept on "
          "its location's id")
    print(f"  - the allocation's record of the plan: {judgment.record}")
    saved, removed = _history_entries_naming(
        db[HISTORY_COLLECTION], market_id, {before for _id, before, _after in judgment.locations})
    print(f"  - the market's history: {saved} layout save(s) and {removed} layout removal(s) name "
          "either location as it was called then: history_follows_location_swap.py renames the "
          "saves after a run")
    print(f"  - the market's history: {_runs_recorded(db[HISTORY_COLLECTION], market_id)} run(s) "
          "of this script recorded so far")

    if not dry_run:
        try:
            write_market(document, {"$set": judgment.setting}, holds=(REVISION, MADE_FROM),
                         revisions={PLAN_REVISION: document.get(PLAN_REVISION)})
        except MarketNotFoundError as error:
            raise Refused("The market is gone, or being deleted.") from error
        except MarketChanged as error:
            raise Refused(
                "The market changed between the read and the write, so nothing was written. "
                "Run it again.") from error
        record_swapped(market_id, judgment.detail)
    print("\nwould swap the two names." if dry_run else "\nswapped the two names.")
    return judgment


def main(argv: List[str]) -> int:
    dry_run = "--dry-run" in argv
    arguments = [argument for argument in argv if argument != "--dry-run"]
    if len(arguments) != 3 or any(argument.startswith("--") for argument in arguments):
        print("usage: swap_location_names.py <market-id> <location> <location> [--dry-run]",
              file=sys.stderr)
        return 2
    try:
        swap(*arguments, dry_run=dry_run)
    except Refused as refusal:
        print(f"refused, nothing written: {refusal}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
