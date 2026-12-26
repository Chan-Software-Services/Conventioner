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

RENAME_RECORDS_UNASKED = (
    "an operator's script, run from a shell and never a request: it changes the plan's locations "
    "and sections past draft, and records it as a plan write records its change, with no actor")

RECORDED_FIELDS = ("locations", "sections")

NEEDS_IDS = "Run migrations/migrate_layouts.py first, which stores the ids every read gives."


class Refused(Exception):
    pass


class Rename(NamedTuple):
    setting: Dict[str, Any]
    location: Tuple[str, str, str]
    sections: List[str]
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


def record_renamed(market_id: str, detail: Mapping[str, Any]) -> None:
    History.unasked(market_id, None, Actions.CHANGE_SETUP, because=RENAME_RECORDS_UNASKED).record(
        kind=History.PLAN, detail=dict(detail))


def _renames_one(entry: Mapping[str, Any]) -> bool:
    detail = entry.get("detail") or {}
    before = (detail.get("before") or {}).get("locations")
    after = (detail.get("after") or {}).get("locations")
    if not isinstance(before, list) or not isinstance(after, list) or len(before) != len(after):
        return False
    pairs = list(zip(before, after))
    if not all(isinstance(one, dict) and isinstance(other, dict) and one.get("id") == other.get("id")
               for one, other in pairs):
        return False
    return sum(1 for one, other in pairs if one.get("name") != other.get("name")) == 1


def _runs_recorded(history, market_id: str) -> Tuple[int, int]:
    unasked = [
        entry for entry in history.find({MARKET_ID_FIELD: market_id, "kind": History.PLAN})
        if entry.get("actor") is None and entry.get("action") == Actions.CHANGE_SETUP.id]
    return sum(1 for entry in unasked if _renames_one(entry)), len(unasked)


def _new_name_refusal(new_name: str, place: Mapping[str, Any],
                      locations: List[Dict[str, Any]]) -> str:
    if not new_name.strip():
        return "The new name is empty."
    if new_name != new_name.strip():
        return f"The new name {new_name!r} starts or ends with a space."
    if new_name == place["name"]:
        return f"The location is already named {new_name!r}."
    if any(each.get("name") == new_name for each in locations):
        return f"Another of the plan's locations is already named {new_name!r}."
    return ""


def judged(document: Mapping[str, Any], wanted: str, new_name: str) -> Rename:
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

    place = _named(locations, wanted)
    if not _has_id(place):
        raise Refused(f"The location {place.get('name')!r} has no stored id. {NEEDS_IDS}")
    old_name, place_id = place["name"], place["id"]
    if sum(1 for each in locations if each.get("name") == old_name) > 1:
        raise Refused(
            f"More than one location is named {old_name!r}, so a copy of the name does not say "
            "which it means.")
    refused = _new_name_refusal(new_name, place, locations)
    if refused:
        raise Refused(refused)

    new_locations = [{**each, "name": new_name} if each is place else each for each in locations]

    new_sections, section_names = [], []
    elsewhere: Dict[Any, set] = {}
    for section in sections:
        held = section.get("location")
        if not isinstance(held, dict):
            new_sections.append(section)
            continue
        held_id, held_name, label = held.get("id"), held.get("name"), section.get("name")
        if held_id != place_id:
            if held_name == old_name:
                raise Refused(
                    f"The section {label!r} names the location {held_name!r} with "
                    + ("another location's id." if _has_id(held) else f"no stored id. {NEEDS_IDS}"))
            if held_name == new_name:
                raise Refused(
                    f"The section {label!r} already names a location {new_name!r}, which is none "
                    "of the plan's.")
            elsewhere.setdefault(held_name, set()).add(label)
            new_sections.append(section)
            continue
        if held_name != old_name:
            raise Refused(
                f"The section {label!r} holds the id of the location {old_name!r} under another "
                "name.")
        if not _has_id(section):
            raise Refused(f"The section {label!r} has no stored id. {NEEDS_IDS}")
        section_names.append(label)
        new_sections.append({**section, "location": {**held, "name": new_name}})

    new_rows, rows_changed = [], 0
    for row in rows:
        held_name, section_name = row.get("location"), row.get("section")
        if held_name == old_name:
            if section_name not in section_names:
                raise Refused(
                    f"A stored seat names the location {held_name!r} in the section "
                    f"{section_name!r}, which the plan does not put there.")
            new_rows.append({**row, "location": new_name})
            rows_changed += 1
            continue
        if held_name == new_name:
            raise Refused(
                f"A stored seat already names a location {new_name!r}, which is none of the "
                "plan's.")
        if section_name in section_names and section_name not in elsewhere.get(held_name, set()):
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
        record = "carried over to the plan as renamed, so the allocation stands as it stood"
    else:
        record = "left as it is, since it already differs from the plan as read"

    layouts = sum(
        1 for layout in setup.get("floorplans") or []
        if isinstance(layout, dict) and layout.get("locationId") == place_id)
    return Rename(
        setting=setting, location=(place_id, old_name, new_name), sections=section_names,
        rows_changed=rows_changed, rows_stored=len(rows), layouts=layouts, record=record,
        detail=History.changes(_recorded_plan(document), _recorded_plan(after)))


def _history_entries_naming(history, market_id: str, name: str) -> Tuple[int, int]:
    counts = {FLOORPLAN: 0, FLOORPLAN_REMOVED: 0}
    for entry in history.find({MARKET_ID_FIELD: market_id, "kind": {"$in": list(counts)}}):
        if (entry.get("subject") or {}).get("location") == name:
            counts[entry["kind"]] += 1
    return counts[FLOORPLAN], counts[FLOORPLAN_REMOVED]


def rename(market_id: str, location: str, new_name: str, db=None, dry_run: bool = False) -> Rename:
    if db is None:
        from db_config import get_database
        db = get_database()
    markets = db[MARKETS_COLLECTION]
    if markets != MarketWrite.markets_collection:
        raise RuntimeError(
            "rename_location reads the markets write_market writes: pass the configured "
            "database, or none")
    if not History.records_in(db):
        raise RuntimeError(
            "rename_location records in the history the history module writes: pass the "
            "configured database, or none")

    document = markets.find_one(live({"id": market_id}))
    if document is None:
        raise Refused(f"No market has the id {market_id!r}.")
    judgment = judged(document, location, new_name)

    place_id, before, after = judgment.location
    print(f"market {market_id}:" + (" (dry run: nothing is written)" if dry_run else ""))
    print(f"  - location {place_id}: {before!r} -> {after!r}")
    for name in judgment.sections:
        print(f"  - section {name!r}: under {before!r} -> under {after!r}")
    print(f"  - {len(judgment.sections)} section(s); {judgment.rows_changed} of "
          f"{judgment.rows_stored} stored seat(s); {judgment.layouts} layout(s), each kept on "
          "its location's id")
    print(f"  - the allocation's record of the plan: {judgment.record}")
    saved, removed = _history_entries_naming(db[HISTORY_COLLECTION], market_id, before)
    print(f"  - the market's history: {saved} layout save(s) and {removed} layout removal(s) name "
          "the location as it was called then, and stay as written")
    renames, unasked = _runs_recorded(db[HISTORY_COLLECTION], market_id)
    print(f"  - the market's history: {renames} rename(s) by this script recorded so far, of "
          f"{unasked} Market Setup change(s) with no actor, which swap_location_names.py counts "
          "as its own runs")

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
        record_renamed(market_id, judgment.detail)
    print("\nwould rename the location." if dry_run else "\nrenamed the location.")
    return judgment


def main(argv: List[str]) -> int:
    dry_run = "--dry-run" in argv
    arguments = [argument for argument in argv if argument != "--dry-run"]
    if len(arguments) != 3 or any(argument.startswith("--") for argument in arguments):
        print("usage: rename_location.py <market-id> <location> <new-name> [--dry-run]",
              file=sys.stderr)
        return 2
    try:
        rename(*arguments, dry_run=dry_run)
    except Refused as refusal:
        print(f"refused, nothing written: {refusal}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
