import logging
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, FrozenSet, List, NamedTuple, Optional, Tuple

import api.applications as ApplicationsApi
import api.market_actions as Actions
import api.organizations as OrgsApi
import api.permissions as PermissionsApi
import application_status as ReviewState
import history as History
from assignment.utils import convert_keys_to_camel_case, convert_keys_to_snake_case
from client_errors import ConflictError
from datatypes import (
    ApplicationStatus, IntakeMode, Market, MarketPerson, MarketPhase, Organization, ReviewTeam,
)
from db_config import get_database
from market_documents import market_doc_field, market_doc_key, market_from_document
from tombstone import live
from utils.email_address import normalized_email

logger = logging.getLogger(__name__)

db = get_database()
markets_collection = db["markets"]

REVIEWERS_CHANGED = "reviewers_changed"
ARRIVED = "arrived"

_TURN = f"{market_doc_key('review_team')}.turn"
_REVIEWERS = f"{market_doc_key('review_team')}.reviewers"
_DEALING = f"{market_doc_key('review_team')}.dealing"
_DEALING_BY = f"{_DEALING}.by"
_DEALING_UNTIL = f"{_DEALING}.until"
_UNFINISHED = f"{market_doc_key('review_team')}.unfinishedChoice"
_UNFINISHED_FIELD = "unfinishedChoice"

DEALING_LEASE = timedelta(seconds=30)
CHOICE_WAITS = 100
HOLD_PAUSE_SECONDS = 0.05

DEALING_BUSY = (
    "The reviewers are being dealt applications right now. Try again in a moment."
)


class Chosen(NamedTuple):
    team: ReviewTeam
    dealt: int


def team_of(market: Market) -> ReviewTeam:
    return market.review_team or ReviewTeam()


def in_deal_order(people: List[MarketPerson]) -> List[MarketPerson]:
    by_address = {normalized_email(person.email): person for person in people}
    return [by_address[address] for address in sorted(by_address)]


def _addresses(people: List[MarketPerson]) -> List[str]:
    return [normalized_email(person.email) for person in people]


def eligible(market: Market, organization: Optional[Organization]) -> List[MarketPerson]:
    return [person for person in team_of(market).reviewers
            if Actions.may_be_chosen(person.user_id, market, organization)]


def served(
    team: ReviewTeam, market: Market, organization: Optional[Organization],
) -> Dict[str, Any]:
    able = {person.user_id for person in eligible(market.model_copy(update={"review_team": team}),
                                                   organization)}
    return {"reviewers": [
        {"email": person.email, "able": person.user_id in able} for person in team.reviewers
    ]}


@dataclass(frozen=True)
class ReviewView:
    chosen: FrozenSet[str]
    may_own: FrozenSet[str]
    intake: Optional[IntakeMode]


def review_view(market: Market, organization: Optional[Organization]) -> ReviewView:
    chosen = frozenset(_addresses(team_of(market).reviewers))
    may_own = (frozenset(PermissionsApi.people_with_market_role(market, organization))
               if chosen else frozenset())
    return ReviewView(chosen=chosen, may_own=may_own, intake=market.intake_mode)


def _normalized(person: Optional[Dict[str, Any]]) -> str:
    return normalized_email((person or {}).get("email") or "")


def share_of(doc: Dict[str, Any], view: ReviewView) -> List[str]:
    if not view.chosen:
        return []
    state = ReviewState.state_of(doc)
    reviewer = _normalized(doc.get("reviewer"))
    if not state.undecided:
        return [reviewer] if reviewer else []
    share = [reviewer] if reviewer in view.chosen else []
    if state is ReviewState.State.FOLLOW_UP:
        owner = doc.get("follow_up_owner") or {}
        address = _normalized(owner)
        if address and owner.get("user_id") in view.may_own and address not in share:
            share.append(address)
    return share


def is_waiting(doc: Dict[str, Any], view: ReviewView) -> bool:
    if not view.chosen:
        return False
    state = ReviewState.state_of(doc)
    if state is ReviewState.State.OPEN:
        return _normalized(doc.get("reviewer")) not in view.chosen
    if state is ReviewState.State.FOLLOW_UP:
        return (doc.get("follow_up_owner") or {}).get("user_id") not in view.may_own
    return False


def review_of(doc: Dict[str, Any], view: ReviewView) -> Dict[str, Any]:
    state = ReviewState.state_of(doc)
    return {"state": state.served.value, "undecided": state.undecided,
            "share": share_of(doc, view), "waiting": is_waiting(doc, view)}


def choose(
    market: Market, organization: Optional[Organization], reviewers: List[MarketPerson],
    asked: Actions.Asked,
) -> Chosen:
    if (_addresses(in_deal_order(reviewers)) == _addresses(team_of(market).reviewers)
            and (market.review_team is None
                 or _unfinished_choice(markets_collection.find_one(live({"id": market.id}))) is None)):
        return Chosen(team_of(market), 0)
    deal = str(uuid.uuid4())
    if not _hold(market.id, deal, waits=CHOICE_WAITS):
        raise ConflictError(DEALING_BUSY)
    try:
        return _choose_holding(market, organization, reviewers, asked, deal)
    finally:
        _let_go(market.id, deal)
        _settle(market, organization)


def _choose_holding(
    market: Market, organization: Optional[Organization], reviewers: List[MarketPerson],
    asked: Actions.Asked, deal: str,
) -> Chosen:
    stored = markets_collection.find_one(live({"id": market.id})) or {}
    before = _team_of_document(stored)
    unfinished = _unfinished_choice(stored)
    chosen = in_deal_order(reviewers)
    kept = set(_addresses(chosen))
    removed = ((set(_addresses(before.reviewers)) | set(unfinished or ())) - kept
               if chosen else set())
    if _addresses(chosen) == _addresses(before.reviewers):
        if unfinished is None:
            return Chosen(before, 0)
    else:
        _write_holding(market.id, deal, {"$set": {
            _REVIEWERS: [convert_keys_to_camel_case(person.model_dump()) for person in chosen],
            _TURN: 0,
            _UNFINISHED: {"removed": sorted(removed)},
        }})
        asked.record(
            kind=History.REVIEWERS,
            detail=lambda: History.changes(
                {"reviewers": _addresses(before.reviewers)}, {"reviewers": _addresses(chosen)}))

    team = ReviewTeam(reviewers=chosen, turn=0)
    able = eligible(market.model_copy(update={"review_team": team}), organization)
    pool = ApplicationsApi.undecided_in_arrival_order(market.id, follow_ups_of=removed)
    if chosen and not able:
        _finish(market.id, deal, 0)
        return Chosen(team, 0)

    moved = []
    for index, doc in enumerate(pool):
        to = able[index % len(able)] if able else None
        was = doc.get("reviewer") or None
        if doc.get("status") == ApplicationStatus.NEEDS_FOLLOW_UP.value:
            owner = doc.get("follow_up_owner")
            if ReviewState.deal_follow_up(doc["id"], to, owner):
                moved.append((doc, was, to, owner))
            continue
        if was == (to.model_dump() if to else None):
            continue
        if ReviewState.deal(doc["id"], to, was):
            moved.append((doc, was, to, None))
    turn = len(pool) if able else 0

    if moved:
        asked.record(
            kind=History.DEALT,
            vendors=[doc.get("applicant_email") for doc, *_rest in moved],
            subject={"application_ids": [doc["id"] for doc, *_rest in moved]},
            detail=lambda: {
                "cause": REVIEWERS_CHANGED,
                "before": {doc["id"]: _share(was, owner) for doc, was, _to, owner in moved},
                "after": {doc["id"]: _share(to.model_dump() if to else None,
                                            to.model_dump() if owner else None)
                          for doc, _was, to, owner in moved},
            })
    _finish(market.id, deal, turn)
    return Chosen(team.model_copy(update={"turn": turn}), len(moved))


def _finish(market_id: str, deal: str, turn: int) -> None:
    _write_holding(market_id, deal, {"$set": {_TURN: turn}, "$unset": {_UNFINISHED: ""}})


def _write_holding(market_id: str, deal: str, update: Dict[str, Any]) -> None:
    written = markets_collection.update_one(live({"id": market_id, _DEALING_BY: deal}), update)
    if written.matched_count == 0:
        raise ConflictError(DEALING_BUSY)


def _unfinished_choice(stored: Optional[Dict[str, Any]]) -> Optional[List[str]]:
    team = market_doc_field(stored or {}, "review_team") or {}
    if _UNFINISHED_FIELD not in team:
        return None
    return list((team[_UNFINISHED_FIELD] or {}).get("removed") or [])


def _share(reviewer: Optional[Dict[str, Any]], owner: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    return {"reviewer": _address(reviewer),
            **({"follow_up_owner": _address(owner)} if owner else {})}


def _address(person: Optional[Dict[str, Any]]) -> Optional[str]:
    return (person or {}).get("email") or None


def deal_arrivals(market: Market) -> int:
    return deal_waiting(market, _organization(market))


def deal_waiting(market: Market, organization: Optional[Organization]) -> int:
    if not team_of(market).reviewers or market.phase is MarketPhase.ARCHIVED:
        return 0
    return _settle(market, organization)


def _settle(market: Market, organization: Optional[Organization], again: bool = True) -> int:
    dealt = 0
    while ApplicationsApi.any_arriving(market.id):
        deal = str(uuid.uuid4())
        if not _hold(market.id, deal):
            return dealt
        try:
            round_ = _deal_arriving(market, organization, deal)
        except Exception:
            _let_go(market.id, deal)
            if again:
                _settle(market, organization, again=False)
            raise
        _let_go(market.id, deal)
        dealt += round_.dealt
        if not round_.dealt and not round_.settled:
            return dealt
    return dealt


ARRIVALS_DEAL_UNASKED = (
    "an arriving application is dealt by whichever deal next holds the market, under the row and "
    "the person the write it arrived by stored")


class _Dealt(NamedTuple):
    doc: Dict[str, Any]
    was: Optional[Dict[str, Any]]
    to: MarketPerson
    follow_up: bool = False
    owner_was: Optional[Dict[str, Any]] = None

    def before(self) -> Dict[str, Any]:
        return {"reviewer": _address(self.was),
                **({"follow_up_owner": _address(self.owner_was)} if self.follow_up else {})}

    def after(self) -> Dict[str, Any]:
        return {"reviewer": self.to.email,
                **({"follow_up_owner": self.to.email} if self.follow_up else {})}


class _Round(NamedTuple):
    dealt: int
    settled: int


def _deal_arriving(market: Market, organization: Optional[Organization], deal: str) -> _Round:
    stored = markets_collection.find_one(live({"id": market.id})) or {}
    team = _team_of_document(stored)
    if not team.reviewers:
        return _Round(0, 0)
    now = (market_from_document(stored) if stored else market).model_copy(
        update={"review_team": team})
    able = eligible(now, organization)
    able_ids = {person.user_id for person in able}
    may_own = set(PermissionsApi.people_with_market_role(now, organization))
    turn = team.turn
    settled = 0
    dealt: List[_Dealt] = []
    for doc in ApplicationsApi.arriving_in_arrival_order(market.id):
        state = ReviewState.state_of(doc)
        was = doc.get("reviewer") or None
        owner = doc.get("follow_up_owner") or None
        if not state.undecided:
            keep = True
        elif state is ReviewState.State.OPEN:
            keep = bool(was) and was.get("user_id") in able_ids
        else:
            keep = bool(owner) and owner.get("user_id") in may_own
        if keep:
            settled += ReviewState.settle_waiting(doc)
            continue
        if not able:
            continue
        to = able[turn % len(able)]
        if state is ReviewState.State.OPEN:
            if ReviewState.deal(doc["id"], to, was):
                dealt.append(_Dealt(doc, was, to))
                turn += 1
        elif ReviewState.deal_follow_up(doc["id"], to, owner):
            dealt.append(_Dealt(doc, was, to, follow_up=True, owner_was=owner))
            turn += 1
    if dealt and markets_collection.update_one(
            live({"id": market.id, _DEALING_BY: deal}), {"$set": {_TURN: turn}}).matched_count == 0:
        logger.warning(
            "A deal of waiting applications on market %s lost its hold before writing the turn; it "
            "dealt %d application(s), and the turn did not move on.", market.id, len(dealt))
    by_write: Dict[Tuple[Optional[str], str], List[_Dealt]] = {}
    for one in dealt:
        marked = one.doc.get(ApplicationsApi.ARRIVING_FIELD) or {}
        by_write.setdefault((marked.get("actor"), marked.get("action")), []).append(one)
    for (actor, action), deals in by_write.items():
        History.unasked(
            market.id, actor, action or History.APPLY, because=ARRIVALS_DEAL_UNASKED,
        ).record(
            kind=History.DEALT,
            vendors=[one.doc.get("applicant_email") for one in deals],
            subject={"application_ids": [one.doc["id"] for one in deals]},
            detail=lambda deals=deals: {
                "cause": ARRIVED,
                "before": {one.doc["id"]: one.before() for one in deals},
                "after": {one.doc["id"]: one.after() for one in deals},
            })
    return _Round(len(dealt), settled)


def _team_of_document(stored: Dict[str, Any]) -> ReviewTeam:
    return ReviewTeam(**convert_keys_to_snake_case(market_doc_field(stored, "review_team") or {}))


def _hold(market_id: str, deal: str, waits: int = 0) -> bool:
    markets_collection.update_one(
        live({"id": market_id, market_doc_key("review_team"): {"$in": [None]}}),
        {"$set": {market_doc_key("review_team"): {"reviewers": [], "turn": 0}}})
    for attempt in range(waits + 1):
        now = datetime.now(timezone.utc)
        held = markets_collection.update_one(
            live({"id": market_id, "$nor": [{_DEALING_UNTIL: {"$gt": now.isoformat()}}]}),
            {"$set": {_DEALING: {"by": deal, "until": (now + DEALING_LEASE).isoformat()}}})
        if held.matched_count > 0:
            return True
        if attempt < waits:
            time.sleep(HOLD_PAUSE_SECONDS)
    return False


def _let_go(market_id: str, deal: str) -> None:
    markets_collection.update_one({"id": market_id, _DEALING_BY: deal}, {"$unset": {_DEALING: ""}})


def _organization(market: Market) -> Optional[Organization]:
    if not market.organization_id:
        return None
    found = OrgsApi.get_organization(market.organization_id)
    if not found:
        return None
    try:
        return Organization(**{key: value for key, value in found.items() if key != "_id"})
    except Exception:
        logger.warning("Stored organization %s failed validation", market.organization_id)
        return None
