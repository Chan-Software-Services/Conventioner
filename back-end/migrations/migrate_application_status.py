#!/usr/bin/env python3
import os
import sys
from collections import Counter
from dataclasses import dataclass
from typing import Any, Dict, List, Mapping, Optional

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import api.markets as MarketsApi  # noqa: E402
import application_status as ReviewState  # noqa: E402
import history as History  # noqa: E402
import review_team as ReviewTeam  # noqa: E402
from api.applications import APPLICATIONS_COLLECTION, ARRIVING_FIELD, MARKET_ID_FIELD  # noqa: E402
from datatypes import ApplicationStatus  # noqa: E402
from market_documents import MARKETS_COLLECTION  # noqa: E402
from tombstone import live  # noqa: E402

TRIES = 3

MIGRATED = History.REVIEW_STATE_MIGRATED

HELD_FIELDS = ("status", "verdict_by", "added_by", "origin", ARRIVING_FIELD, "reviewer",
               "follow_up_owner")

_STORED: Dict[ReviewState.State, str] = {
    ReviewState.State.OPEN: ApplicationStatus.OPEN.value,
    ReviewState.State.FOLLOW_UP: ApplicationStatus.NEEDS_FOLLOW_UP.value,
    ReviewState.State.APPROVED_BY_A_PERSON: ApplicationStatus.REVIEWER_APPROVED.value,
    ReviewState.State.APPROVED_ADDED: ApplicationStatus.REVIEWER_APPROVED.value,
    ReviewState.State.REJECTED_BY_A_PERSON: ApplicationStatus.REVIEWER_REJECTED.value,
    ReviewState.State.REJECTED_BY_A_RULE: ApplicationStatus.REVIEWER_REJECTED.value,
}

_ABSENT = object()


class Unreadable(Exception):
    pass


class ReadsOtherwise(Exception):
    pass


class MarketUnreadable(Exception):
    pass


class ChangedOnEveryTry(Exception):
    pass


@dataclass(frozen=True)
class Judgment:
    fields: Dict[str, Any]
    described: List[str]


def _status_named(doc: Mapping[str, Any]) -> str:
    status = doc.get("status", _ABSENT)
    if status is _ABSENT:
        return "missing"
    if status is None:
        return "null"
    return status if status else '""'


def judged(doc: Mapping[str, Any], view: ReviewTeam.ReviewView) -> Optional[Judgment]:
    try:
        state = ReviewState.state_of(dict(doc))
    except ValueError as error:
        raise Unreadable(str(error)) from error
    fields: Dict[str, Any] = {}
    described: List[str] = []
    spelling = _STORED[state]
    if doc.get("status") != spelling:
        if ReviewState.state_of({**doc, "status": spelling}) is not state:
            raise ReadsOtherwise(state.value)
        fields["status"] = spelling
        described.append(f"status {_status_named(doc)} to {spelling}")
    migrated = {**doc, **fields}
    origin = ReviewState.origin_of(migrated, view.intake).value
    if doc.get("origin") != origin:
        fields["origin"] = origin
        described.append(f"origin {origin}")
    if (not isinstance(doc.get(ARRIVING_FIELD), dict)
            and ReviewTeam.is_waiting(migrated, view)):
        fields[ARRIVING_FIELD] = ReviewState.Arrival(None, MIGRATED).stored()
        described.append("marked for the deal")
    return Judgment(fields, described) if fields else None


def _view_of(market_id: str) -> Optional[ReviewTeam.ReviewView]:
    context = MarketsApi.load_market_context(market_id)
    if context is None:
        return None
    if context.market is None:
        raise MarketUnreadable()
    return ReviewTeam.review_view(context.market, context.organization)


def count_statuses(markets, applications) -> Counter:
    market_ids = [market["id"] for market in markets.find(live({}), {"_id": 0, "id": 1})]
    return Counter(_status_named(doc) for doc in applications.find(
        {MARKET_ID_FIELD: {"$in": market_ids}}, {"_id": 0, "status": 1}))


def _print_counts(counts: Counter) -> None:
    print("Applications in each stored status across live markets:")
    named = {"missing": "(no status)", "null": "(null status)", '""': "(empty status)"}
    for status in sorted(status for status in counts if status not in named):
        print(f"  {status}: {counts[status]}")
    for status, words in named.items():
        if counts[status]:
            print(f"  {words}: {counts[status]}")


def migrate(db=None, dry_run: bool = False) -> int:
    if db is None:
        from db_config import get_database
        db = get_database()
    markets = db[MARKETS_COLLECTION]
    if markets != MarketsApi.markets_collection:
        raise RuntimeError(
            "migrate_application_status reads each market and its organization as a route loads "
            "them, through the markets module: pass the configured database, or none")
    applications = db[APPLICATIONS_COLLECTION]

    _print_counts(count_statuses(markets, applications))
    print()

    changed = 0
    skipped: List[str] = []
    unreadable: List[str] = []
    otherwise: List[str] = []
    for market in markets.find(live({}), {"_id": 0, "id": 1}):
        market_id = market["id"]
        try:
            view = _view_of(market_id)
        except MarketUnreadable:
            print(f"  - market {market_id}: left, it cannot be read")
            continue
        if view is None:
            continue
        for doc in list(applications.find({MARKET_ID_FIELD: market_id})):
            app_id = doc.get("id")
            try:
                judgment = set_one(applications, market_id, doc, view, dry_run)
            except MarketUnreadable:
                print(f"  - market {market_id}: left from application {app_id} on, "
                      "it cannot be read")
                break
            except Unreadable:
                unreadable.append(str(app_id))
                continue
            except ReadsOtherwise:
                otherwise.append(str(app_id))
                continue
            except ChangedOnEveryTry:
                skipped.append(str(app_id))
                continue
            if judgment is not None:
                changed += 1
                print(f"  - market {market_id}, application {app_id}: "
                      f"{'; '.join(judgment.described)}")

    verb = "would change" if dry_run else "changed"
    print(f"\n{verb} {changed} application(s).")
    if skipped:
        print(f"skipped {len(skipped)} application(s) that changed on every try: "
              f"{', '.join(skipped)}. Run it again.")
    if otherwise:
        print(f"left {len(otherwise)} application(s) whose status would read as another state: "
              f"{', '.join(otherwise)}.")
    if unreadable:
        print(f"left {len(unreadable)} application(s) that could not be read: "
              f"{', '.join(unreadable)}.")
    return changed


def set_one(
    applications, market_id: str, doc: Mapping[str, Any],
    view: ReviewTeam.ReviewView, dry_run: bool,
) -> Optional[Judgment]:
    for attempt in range(TRIES):
        if attempt:
            view = _view_of(market_id)
            if view is None:
                return None
        judgment = judged(doc, view)
        if judgment is None or dry_run:
            return judgment
        if written(applications, doc, judgment.fields):
            return judgment
        doc = applications.find_one({"id": doc["id"]})
        if doc is None:
            return None
    raise ChangedOnEveryTry()


def written(applications, doc: Mapping[str, Any], fields: Dict[str, Any]) -> bool:
    holding = {"id": doc["id"], **ReviewState.held_as_read(doc, *HELD_FIELDS)}
    return bool(applications.update_one(holding, {"$set": fields}).matched_count)


if __name__ == "__main__":
    migrate(dry_run="--dry-run" in sys.argv)
