#!/usr/bin/env python3
import argparse
import sys
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, NamedTuple, Optional

import api.market_actions as Actions
import api.markets as MarketsApi
import api.organizations as OrgsApi
import api.users as UsersApi
import history as History
import organization_approval as OrganizationApproval
from client_errors import ClientError
from datatypes import IntakeMode, MarketPhase, User, market_name_slug, organization_people_of
from db_config import require_named_database
from market_documents import market_doc_field, market_doc_filter

DESCRIPTION = (
    "Make production's test markets: one of each intake path, in a test organization. "
    "For operators."
)
TEST_ORGANIZATION = "Conventioner Test Organization"


class TestMarket(NamedTuple):
    name: str
    intake_mode: IntakeMode


SEEDER_MOVES_UNASKED = (
    "the operator's seeder runs on the machine, not on a request: it checks the owner may move the "
    "market before it seeds it, and moves it as that owner once its plan and questions are written")

TEST_MARKETS = (
    TestMarket("Conventioner Test - Online Applications", IntakeMode.FORM),
    TestMarket("Conventioner Test - Google Form", IntakeMode.CSV),
)

TEST_FORM_FIELDS: List[Dict[str, Any]] = [
    {"key": "product_type", "label": "What do you sell?", "type": "text", "required": True,
     "options": [], "order": 0},
]

_SATURDAY = 5


class SeedError(Exception):
    pass


def test_plan(today: date) -> Dict[str, Any]:
    first = today + timedelta(days=365)
    first += timedelta(days=(_SATURDAY - first.weekday()) % 7)
    dates = [first, first + timedelta(days=7)]
    tiers = [{"id": 0, "name": "Gold"}, {"id": 1, "name": "Silver"}]
    location = {"id": str(uuid.uuid4()), "name": "Test Hall"}
    return {
        "priority": [],
        "marketDates": [{"date": day.isoformat()} for day in dates],
        "tiers": tiers,
        "locations": [location],
        "sections": [
            {"id": str(uuid.uuid4()), "name": "Hall A", "count": 6, "location": dict(location),
             "tier": tiers[0]},
            {"id": str(uuid.uuid4()), "name": "Hall B", "count": 6, "location": dict(location),
             "tier": tiers[1]},
        ],
        "assignmentOptions": {
            "maxAssignmentsPerVendor": None,
            "maxHalfTableProportionPerSection": None,
        },
    }


def _test_organization(owner: User) -> str:
    existing = OrgsApi.organizations_collection.find_one({"name": TEST_ORGANIZATION})
    if existing is None:
        organization_id = OrgsApi.create_organization(owner.email, TEST_ORGANIZATION)
    elif organization_people_of(existing).get(owner.id) != "owner":
        raise SeedError(
            f"{TEST_ORGANIZATION!r} exists and belongs to another account. Seed as its owner."
        )
    else:
        organization_id = existing["id"]
    OrganizationApproval.approve(organization_id, OrganizationApproval.OPERATOR, by=owner.email)
    return organization_id


def _seeded_market(
    test_market: TestMarket, organization_id: str, owner: User,
) -> MarketsApi.MarketContext:
    slug = market_name_slug(test_market.name)
    found = MarketsApi.markets_collection.find_one(market_doc_filter("slug", slug), {"id": 1})
    if found is None:
        market_id = MarketsApi.create_owned_market(owner, {
            "name": test_market.name,
            "creation_date": datetime.now(timezone.utc).isoformat(),
            "organization_id": organization_id,
        })
    else:
        market_id = found["id"]
    context = MarketsApi.load_market_context(market_id)
    if market_doc_field(context.document, "organization_id") != organization_id:
        raise SeedError(
            f"The address /{slug} belongs to a market outside {TEST_ORGANIZATION!r}; "
            "nothing was changed."
        )
    return context


def seed_test_market(test_market: TestMarket, organization_id: str, owner: User,
                     today: date) -> str:
    context = _seeded_market(test_market, organization_id, owner)
    market, market_id = context.market, context.document["id"]
    if market.phase != MarketPhase.DRAFT:
        return market.phase.value
    if not Actions.may(Actions.MOVE_PHASE, owner.email, market, context.organization):
        raise SeedError(f"{owner.email} may not move {test_market.name!r}.")

    if market.setup_object is None:
        MarketsApi.save_plan(market_id, {
            "setupObject": test_plan(today),
            "intakeMode": test_market.intake_mode.value,
            "planRevision": market.plan_revision,
        }, owner.email)
    if market.application_form is None:
        MarketsApi.save_application_form(market_id, {
            "fields": TEST_FORM_FIELDS, "form_revision": market.form_revision,
        }, owner.email)
    if market.review_highlights is None:
        MarketsApi.save_review_highlights(market_id, [], owner.email, nothing_leads_the_card=True)
    if market.rejection_rules is None:
        MarketsApi.save_rejection_rules(market_id, [], owner.email, no_automatic_rejections=True)
    if test_market.intake_mode is IntakeMode.CSV:
        return MarketPhase.DRAFT.value
    blockers = MarketsApi.take_move(
        MarketsApi.load_market_context(market_id), MarketPhase.APPLICATIONS.value,
        History.unasked(market_id, owner.email, Actions.MOVE_PHASE, because=SEEDER_MOVES_UNASKED),
    )
    if blockers:
        raise SeedError(
            f"{test_market.name!r} could not open: " + " ".join(b.message for b in blockers)
        )
    return MarketPhase.APPLICATIONS.value


def seed_test_markets(owner_email: str, today: Optional[date] = None) -> List[str]:
    owner = UsersApi.get_user(owner_email)
    if owner is None:
        raise SeedError(f"No account for {owner_email}. Make one with create_account.py first.")
    organization_id = _test_organization(owner)
    lines = []
    for test_market in TEST_MARKETS:
        phase = seed_test_market(test_market, organization_id, owner, today or date.today())
        path = f"/{market_name_slug(test_market.name)}"
        lines.append(f"{test_market.name} ({test_market.intake_mode.value}): {phase}, {path}")
    return lines


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=DESCRIPTION)
    parser.add_argument("--owner", required=True, help="the existing account that owns them")
    args = parser.parse_args(argv)
    require_named_database()
    try:
        for line in seed_test_markets(args.owner):
            print(line)
    except (SeedError, ClientError) as e:
        print(f"Not done: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
