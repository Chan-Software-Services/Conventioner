#!/usr/bin/env python3
import os
import sys
from dataclasses import dataclass
from typing import Any, Dict, List, Mapping, Optional, Set, Tuple

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import api.market_actions as Actions  # noqa: E402
import api.markets as MarketsApi  # noqa: E402
import history as History  # noqa: E402
import payments as Payments  # noqa: E402
import pricing as Pricing  # noqa: E402
from market_documents import MARKETS_COLLECTION, market_from_document  # noqa: E402
from payments import AMOUNTS_OWED_COLLECTION, FollowsSeat, OwedState, SetByHand  # noqa: E402
from tombstone import live  # noqa: E402
from utils.email_address import normalized_email  # noqa: E402

TRIES = 3

MIGRATION_DROPS_UNASKED = (
    "an operator's migration, run from a shell and never a request: it drops the amount a run "
    "would have dropped with its day, and records it as a run records the drop, with no actor")


class Unreadable(Exception):
    pass


class ChangedOnEveryTry(Exception):
    pass


@dataclass(frozen=True)
class Judgment:
    state: OwedState
    dropped: Optional[Payments.HandAmount] = None

    def described(self) -> str:
        if self.dropped is not None:
            return "removed, an amount set by hand on a day not held, dropped and recorded"
        if isinstance(self.state, FollowsSeat):
            return "removed, it follows the seat"
        return f"state {self.state.kind}"


def judged(doc: Mapping[str, Any], held: bool) -> Optional[Judgment]:
    stored, trusted = Payments.read_record(doc)
    if not trusted:
        try:
            stored = Payments.derive_from_legacy(doc)
        except Payments.UNREADABLE as error:
            raise Unreadable(type(error).__name__) from error
    if not held and isinstance(stored, SetByHand):
        return Judgment(FollowsSeat(), stored.amount)
    if trusted:
        return None
    return Judgment(Payments.on_day(stored, held))


def held_days(market_doc: Mapping[str, Any]) -> Set[Tuple[str, str]]:
    market = market_from_document(dict(market_doc))
    return {(normalized_email(email), row.date)
            for row in MarketsApi.derive_market_table_rows(market)
            for email in row.assignment if email}


def migrate(db=None, dry_run: bool = False) -> int:
    if db is None:
        from db_config import get_database
        db = get_database()
    markets = db[MARKETS_COLLECTION]
    owed = db[AMOUNTS_OWED_COLLECTION]
    if not History.records_in(db):
        raise RuntimeError(
            "migrate_owed_day_state records in the history the history module writes: pass the "
            "configured database, or none")

    changed = 0
    skipped: List[str] = []
    unreadable: List[str] = []
    for market in markets.find(live({}), {"_id": 0, "id": 1}):
        market_id = market["id"]
        for doc in list(owed.find({Payments.MARKET_ID_FIELD: market_id})):
            named = (f"market {market_id}, date {doc.get('date')}, record {doc['_id']}")
            try:
                judgment = set_one(markets, owed, market_id, doc, dry_run)
            except Unreadable as error:
                unreadable.append(str(doc["_id"]))
                print(f"  - {named}: left, it cannot be read ({error})")
                continue
            except ChangedOnEveryTry:
                skipped.append(str(doc["_id"]))
                continue
            if judgment is not None:
                changed += 1
                print(f"  - {named}: {judgment.described()}")

    verb = "would set" if dry_run else "set"
    print(f"\n{verb} {changed} record(s).")
    if skipped:
        print(f"skipped {len(skipped)} record(s) that changed on every try: {', '.join(skipped)}."
              " Run it again.")
    if unreadable:
        print(f"left {len(unreadable)} record(s) that could not be read: "
              f"{', '.join(unreadable)}.")
    return changed


def set_one(
    markets, owed, market_id: str, doc: Mapping[str, Any], dry_run: bool,
) -> Optional[Judgment]:
    for _ in range(TRIES):
        market_doc = markets.find_one(live({"id": market_id}))
        if market_doc is None:
            return None
        address = normalized_email(doc.get(Payments.VENDOR_EMAIL_FIELD) or "")
        judgment = judged(doc, (address, doc.get("date")) in held_days(market_doc))
        if judgment is None or dry_run:
            return judgment
        if written(owed, doc, judgment):
            if judgment.dropped is not None:
                record_dropped(market_doc, doc, judgment.dropped)
            return judgment
        doc = owed.find_one({"_id": doc["_id"]})
        if doc is None:
            return None
    raise ChangedOnEveryTry()


def written(owed, doc: Mapping[str, Any], judgment: Judgment) -> bool:
    holding: Dict[str, Any] = {"_id": doc["_id"]}
    for field in Payments.OWNED_FIELDS:
        holding[field] = doc[field] if field in doc else {"$exists": False}
    if isinstance(judgment.state, FollowsSeat):
        return bool(owed.delete_one(holding).deleted_count)
    return bool(owed.update_one(holding, {"$set": {
        "state": judgment.state.to_stored(), **Payments.legacy_fields(judgment.state),
        "revision": (doc.get("revision") or 0) + 1,
    }}).matched_count)


def record_dropped(market_doc: Mapping[str, Any], doc: Mapping[str, Any],
                   amount: Payments.HandAmount) -> None:
    market = market_from_document(dict(market_doc))
    History.unasked(market.id, None, Actions.ASSIGN, because=MIGRATION_DROPS_UNASKED).record(
        kind=History.OWED_DROPPED, vendors=[doc.get(Payments.VENDOR_EMAIL_FIELD)],
        subject={"date": doc.get("date"), **Pricing.pricing_subject(market.setup_object),
                 "set_by": amount.by, "by_migration": True},
        detail=History.changes({"owed_cents": amount.cents}, {"owed_cents": None}))


if __name__ == "__main__":
    migrate(dry_run="--dry-run" in sys.argv)
