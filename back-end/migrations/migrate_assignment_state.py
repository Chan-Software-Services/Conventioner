#!/usr/bin/env python3
import os
import sys
from typing import Any, Dict, List, Mapping, Optional

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from pydantic import ValidationError  # noqa: E402

import market_write as MarketWrite  # noqa: E402
from assignment.lifecycle import derived_state, stored_state_agrees  # noqa: E402
from assignment.utils import convert_keys_to_snake_case  # noqa: E402
from datatypes import AssignmentObject  # noqa: E402
from market_documents import MARKETS_COLLECTION, market_doc_key  # noqa: E402
from market_write import MarketChanged, MarketNotFoundError, write_market  # noqa: E402
from tombstone import live  # noqa: E402

TRIES = 3

ASSIGNMENT = market_doc_key("assignment_object")
RESULTS_PUBLISHED = market_doc_key("results_published")
STATE = f"{ASSIGNMENT}.state"
MADE_FROM = f"{ASSIGNMENT}.madeFrom"
REVISION = f"{ASSIGNMENT}.revision"
PUBLISHED_REVISION = f"{ASSIGNMENT}.publishedRevision"

PROJECTION = {"_id": 0, "id": 1, market_doc_key("phase"): 1, ASSIGNMENT: 1, RESULTS_PUBLISHED: 1}


class Unreadable(Exception):
    pass


def assignment_of(document: Mapping[str, Any]) -> AssignmentObject:
    stored = dict(document.get(ASSIGNMENT) or {})
    made_from = stored.pop("madeFrom", None)
    try:
        model = AssignmentObject(**convert_keys_to_snake_case(stored))
    except ValidationError as error:
        raise Unreadable(f"{error.error_count()} field(s) do not parse") from error
    return model.model_copy(update={"made_from": made_from})


def what_to_set(document: Mapping[str, Any]) -> Dict[str, Any]:
    assignment = assignment_of(document)
    setting: Dict[str, Any] = {}
    if not stored_state_agrees(assignment):
        derived = derived_state(assignment)
        setting[STATE] = derived.state.value
        if not assignment.made_from and derived.made_from:
            setting[MADE_FROM] = derived.made_from
    if document.get(RESULTS_PUBLISHED) and assignment.published_revision is None:
        setting[PUBLISHED_REVISION] = assignment.revision
    return setting


def described(setting: Mapping[str, Any]) -> str:
    words = []
    if STATE in setting:
        words.append(f"state {setting[STATE]}")
    if MADE_FROM in setting:
        words.append("madeFrom legacy")
    if PUBLISHED_REVISION in setting:
        words.append(f"publishedRevision {setting[PUBLISHED_REVISION]}")
    return ", ".join(words)


def migrate(db=None, dry_run: bool = False) -> int:
    if db is None:
        from db_config import get_database
        db = get_database()
    markets = db[MARKETS_COLLECTION]
    if markets != MarketWrite.markets_collection:
        raise RuntimeError(
            "migrate_assignment_state reads the markets write_market writes: pass the configured "
            "database, or none")

    changed = 0
    skipped: List[str] = []
    unreadable: List[str] = []
    for document in markets.find(live({}), PROJECTION):
        market_id = document["id"]
        try:
            setting = set_one(markets, document, dry_run)
        except Unreadable as error:
            unreadable.append(market_id)
            print(f"  - market {market_id}: left, its assignment is unreadable ({error})")
            continue
        if setting is None:
            skipped.append(market_id)
        elif setting:
            changed += 1
            print(f"  - market {market_id}: {described(setting)}")

    verb = "would set" if dry_run else "set"
    print(f"\n{verb} {changed} market(s).")
    if skipped:
        print(f"skipped {len(skipped)} market(s) that changed on every try: {', '.join(skipped)}."
              " Run it again.")
    if unreadable:
        print(f"left {len(unreadable)} market(s) whose assignment is unreadable: "
              f"{', '.join(unreadable)}.")
    return changed


def set_one(markets, document: Mapping[str, Any], dry_run: bool) -> Optional[Dict[str, Any]]:
    for _ in range(TRIES):
        setting = what_to_set(document)
        if not setting or dry_run:
            return setting
        try:
            write_market(document, {"$set": setting},
                         holds=(STATE, MADE_FROM, REVISION, PUBLISHED_REVISION, RESULTS_PUBLISHED))
            return setting
        except MarketNotFoundError:
            return {}
        except MarketChanged:
            document = markets.find_one(live({"id": document["id"]}), PROJECTION)
            if document is None:
                return {}
    return None


if __name__ == "__main__":
    migrate(dry_run="--dry-run" in sys.argv)
