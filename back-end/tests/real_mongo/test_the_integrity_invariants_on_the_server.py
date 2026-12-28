import copy
from datetime import datetime
from typing import Any, Dict, Iterator, List, get_args

import pytest

from datatypes import (ApplicationOrigin, ApplicationStatus, ApplicationType, IntakeMode,
                       LEGACY_STAGE_PHASES, MarketPhase, MarketRole, OrganizationRole, PaymentEntry,
                       PRICING_CURRENCIES)
from integrity_invariants import stored_invariants

INVARIANTS = {invariant["name"]: invariant for invariant in stored_invariants()}
WHAT_THE_CHECK_ADDS = [{"$project": {"_id": 1, "id": 1}}, {"$limit": 10001}]

OWNER, ADMIN = "user-owner", "user-admin"
ORG, MARKET = "org-1", "market-1"
NAMED_BY_OTHERS = {"users", "organizations", "markets"}
NO_ONE, NOWHERE = "user-gone", "market-gone"
VENDOR = "fixture-vendor@example.com"
LED_BY_A_SPACE = " fixture-vendor@example.com"
IN_CAPITALS = "Fixture-Vendor@Example.com"
ORGANIZER = "fixture-organizer@example.com"
THEN, LATER = "2099-08-01T16:00:00+00:00", "2099-08-01T23:00:00+00:00"
DAY = "2099-08-01"
SEAT = {"table_code": "A1", "tier": 0, "table_choice": "full", "cents": 5000, "group": None}
BY_THE_ORGANIZER = {"by": ORGANIZER, "at": THEN}

KEPT = {
    "users": {"id": OWNER, "email": ORGANIZER},
    "organizations": {
        "id": ORG, "name": "Example College", "people": {OWNER: "owner", ADMIN: "admin"}},
    "markets": {
        "id": MARKET,
        "slug": "example-makers-fair",
        "organizationId": ORG,
        "roles": {OWNER: "owner", ADMIN: "admin", "user-gone-since": "viewer"},
        "phase": "applications",
        "isDraft": False,
        "intakeMode": "form",
        "reviewHighlights": [{"key": "booth"}],
        "nothingLeadsTheCard": False,
        "rejectionRules": [{"key": "booth", "answers": ["None"]}],
        "noAutomaticRejections": False,
        "applicationForm": {
            "publishedAt": THEN,
            "fields": [{"key": "booth", "label": "Booth"}, {"key": "table_2", "label": "Table"}],
        },
        "setupObject": {
            "assignmentOptions": {"maxHalfTableProportionPerSection": 40},
            "pricing": {
                "currency": "CAD",
                "halfTablePercent": 50,
                "groups": [
                    {"name": "Local", "conditions": [], "prices": [{"tier": 0, "cents": 4000}]}],
                "everyoneElse": [{"tier": 0, "cents": 5000}, {"tier": 1, "cents": 0}],
            },
        },
    },
    "applications": {
        "id": "application-1",
        "market_id": MARKET,
        "applicant_email": VENDOR,
        "application_type": "main",
        "status": "needs_follow_up",
        "follow_up_owner": {"user_id": OWNER, "email": ORGANIZER},
        "verdict_by": {"kind": "person", "user_id": OWNER, "email": ORGANIZER},
        "origin": "applied",
    },
    "payments": {
        "id": "payment-1",
        "market_id": MARKET,
        "vendor_email": VENDOR,
        "kind": "payment",
        "cents": 5000,
        "method": "e-transfer",
        "paid_on": DAY,
        "request_key": "press-1",
        "removed_by": None,
        "removed_at": None,
    },
    "amounts_owed": {
        "market_id": MARKET,
        "vendor_email": VENDOR,
        "date": DAY,
        "state": {"kind": "set", "amount": {"cents": 5000, **BY_THE_ORGANIZER}},
    },
    "attendance": {
        "market_id": MARKET,
        "vendor_email": VENDOR,
        "date": DAY,
        "checked_in_at": THEN,
        "checked_in_by": ORGANIZER,
        "checked_out_at": LATER,
        "checked_out_by": None,
        "checked_out_via": "door_code",
    },
    "invitations": {
        "id": "invitation-1",
        "target_kind": "market",
        "target_id": MARKET,
        "email": VENDOR,
        "role": "editor",
    },
    "approval_links": {"id": "link-1", "token_hash": "hash-1"},
    "history": {"id": "entry-1", "market_id": MARKET, "action": "assign"},
}

A_REFUND = {"kind": "refund", "cents": -5000, "request_key": "press-2"}
FREED = {"kind": "freed", "seat": SEAT, "freed": BY_THE_ORGANIZER}
FREED_WAIVED = {**FREED, "kind": "freed_waived", "waiver": BY_THE_ORGANIZER}

ALSO_KEPT = {
    "users": [{"id": ADMIN, "email": "fixture-admin@example.com"}],
    "organizations": [{"id": "org-2", "people": {ADMIN: "owner", OWNER: "member"}}],
    "markets": [
        {"id": "market-draft", "slug": "a-draft", "phase": "draft", "isDraft": True,
         "intakeMode": "csv",
         "applicationForm": {"publishedAt": None, "fields": []},
         "reviewHighlights": [], "nothingLeadsTheCard": True,
         "rejectionRules": [], "noAutomaticRejections": True},
        {"id": "market-retired-phase", "slug": "a-retired-phase", "phase": "applications_open",
         "setupObject": {
             "assignmentOptions": {"maxHalfTableProportionPerSection": None}, "pricing": None}},
        {"id": "market-owner-deleted-their-account", "slug": "no-account",
         "roles": {NO_ONE: "owner"}},
        {"id": "market-prices-at-the-ends", "slug": "at-the-ends", "phase": "archived",
         "isDraft": False,
         "setupObject": {"assignmentOptions": {"maxHalfTableProportionPerSection": 100},
                         "pricing": {
                             "halfTablePercent": 0, "everyoneElse": [{"cents": 10_000_000}]}}},
    ],
    "applications": [
        {"application_type": "waitlist", "status": "open", "follow_up_owner": None},
        {"applicant_email": "fixture-second@example.com", "status": "reviewer_rejected",
         "follow_up_owner": None, "verdict_by": {"kind": "rule", "rule": "rule-1"}},
        {"applicant_email": "fixture-third@example.com", "status": "reviewer_approved",
         "origin": "added", "follow_up_owner": None, "added_by": ORGANIZER, "added_at": THEN},
        {"applicant_email": "fixture-fourth@example.com", "status": "under_review",
         "follow_up_owner": None, "origin": "imported"},
        {"applicant_email": "fixture-fifth@example.com", "status": "cancelled",
         "follow_up_owner": None, "verdict_by": {"kind": "rule", "rule": "rule-1"}},
    ],
    "payments": [
        A_REFUND,
        {"request_key": None, "method": "cash"},
        {"request_key": None, "removed_by": ORGANIZER, "removed_at": THEN},
    ],
    "amounts_owed": [
        {"date": "2099-08-02", "state": FREED},
        {"date": "2099-08-03", "state": FREED_WAIVED},
        {"date": "2099-08-04", "state": None},
    ],
    "attendance": [
        {"date": "2099-08-02", "checked_out_at": None, "checked_out_via": None},
        {"date": "2099-08-03", "checked_out_by": ORGANIZER, "checked_out_via": None},
    ],
    "invitations": [
        {"target_kind": "organization", "target_id": ORG, "role": "member"},
        {"email": "fixture-second@example.com", "role": "viewer"},
    ],
    "approval_links": [{"token_hash": "hash-2"}],
    "history": [{"market_id": None, "organization_id": ORG}],
}

ON_THE_MARKET = {"market_id": MARKET}
OLDER_THAN_ITS_FIELDS = {
    "users": {},
    "organizations": {"id": "org-older"},
    "markets": {"id": "market-older"},
    "applications": ON_THE_MARKET,
    "payments": ON_THE_MARKET,
    "amounts_owed": ON_THE_MARKET,
    "attendance": ON_THE_MARKET,
    "invitations": {"target_kind": "market", "target_id": MARKET, "role": "viewer"},
    "approval_links": {},
    "history": ON_THE_MARKET,
}

ANOTHER = "fixture-another@example.com"
NOT_PRICES = [
    {"halfTablePercent": 101}, {"halfTablePercent": 12.5}, {"currency": "XXX"},
    {"everyoneElse": [{"cents": 5000}, {"cents": -1}]}, {"everyoneElse": [{"cents": "5000"}]},
    {"groups": [{"prices": [{"cents": 4000}]}, {"prices": [{"cents": 40.5}]}]},
    {"everyoneElse": [{"cents": 10_000_001}]}, {"halfTablePercent": -1}, {"halfTablePercent": "50"},
]

BROKEN: Dict[str, List[Dict[str, Any]]] = {
    "user-email-unique": [{"id": "user-2", "email": ANOTHER}, {"id": "user-3", "email": ANOTHER}],
    "user-email-normalized": [
        {"id": "user-2", "email": LED_BY_A_SPACE}, {"id": "user-3", "email": IN_CAPITALS}],
    "market-slug-unique": [{"slug": "twice"}, {"slug": "twice"}],
    "market-organization-exists": [{"organizationId": "org-gone"}],
    "market-one-owner": [{"roles": {OWNER: "admin"}}, {"roles": {OWNER: "owner", ADMIN: "owner"}}],
    "market-roles-known": [{"roles": {OWNER: "owner", ADMIN: "helper"}}],
    "market-phase-known": [{"phase": "paused"}],
    "market-is-draft-agrees-with-phase": [
        {"phase": "draft", "isDraft": False}, {"phase": "offers", "isDraft": True}],
    "market-intake-mode-known": [{"intakeMode": "email"}],
    "market-nothing-leads-the-card-has-no-highlights": [{"nothingLeadsTheCard": True}],
    "market-no-automatic-rejections-has-no-rules": [{"noAutomaticRejections": True}],
    "market-draft-form-unpublished": [{"phase": "draft"}],
    "market-form-field-keys": [
        {"applicationForm": {"fields": [{"key": "booth"}, {"key": "booth"}]}},
        {"applicationForm": {"fields": [{"key": "Booth size"}]}},
        {"applicationForm": {"fields": [{"key": "booth\n"}]}}],
    "market-prices-in-form": [{"setupObject": {"pricing": pricing}} for pricing in NOT_PRICES],
    "market-half-table-share-whole-percent": [
        {"setupObject": {"assignmentOptions": {"maxHalfTableProportionPerSection": share}}}
        for share in (0.4, 101, -1, "40")],
    "organization-one-owner": [
        {"people": {OWNER: "admin"}}, {"people": {OWNER: "owner", ADMIN: "owner"}}, {"people": {}}],
    "organization-roles-known": [{"people": {OWNER: "owner", ADMIN: "editor"}}],
    "organization-people-have-accounts": [{"people": {OWNER: "owner", NO_ONE: "member"}}],
    "application-unique": [{"applicant_email": ANOTHER}, {"applicant_email": ANOTHER}],
    "application-market-exists": [{"market_id": NOWHERE}],
    "application-email-normalized": [
        {"applicant_email": LED_BY_A_SPACE}, {"applicant_email": IN_CAPITALS}],
    "application-status-known": [{"status": "shortlisted"}],
    "application-type-known": [{"application_type": "backup"}],
    "application-origin-known": [{"origin": "guessed"}],
    "application-follow-up-owner-only-in-follow-up": [{"status": "open"}],
    "application-rule-verdict-is-a-rejection": [
        {"status": "reviewer_approved", "verdict_by": {"kind": "rule", "rule": "rule-1"}}],
    "application-added-says-who-and-when": [
        {"origin": "added"}, {"origin": "added", "added_by": ORGANIZER},
        {"origin": "added", "added_at": THEN}],
    "payment-request-key-unique": [{"request_key": "press-3"}, {"request_key": "press-3"}],
    "payment-market-exists": [{"market_id": NOWHERE}],
    "payment-email-normalized": [{"vendor_email": LED_BY_A_SPACE}, {"vendor_email": IN_CAPITALS}],
    "payment-cents-follow-kind": [
        {"cents": -5000}, {"cents": 0}, {"cents": 50.5}, {"cents": 10_000_001},
        {"kind": None, "cents": -5000}, {"kind": "refund"}, {"kind": "gift"},
        *({"kind": "refund", "cents": cents} for cents in (-10_000_001, 0, -50.5))],
    "payment-method-known": [{"method": "cheque"}],
    "payment-paid-on-is-a-day": [
        {"paid_on": "2099-8-1"}, {"paid_on": "2099-13-01"}, {"paid_on": THEN},
        {"paid_on": datetime(2099, 8, 1)}],
    "payment-removal-says-who-and-when": [{"removed_by": ORGANIZER}, {"removed_at": THEN}],
    "amount-owed-unique": [{"vendor_email": ANOTHER}, {"vendor_email": ANOTHER}],
    "amount-owed-market-exists": [{"market_id": NOWHERE}],
    "amount-owed-email-normalized": [
        {"vendor_email": LED_BY_A_SPACE}, {"vendor_email": IN_CAPITALS}],
    "amount-owed-state-holds-its-parts": [
        {"state": {"kind": "set"}}, {"state": {"kind": "freed", "seat": SEAT}},
        {"state": {"kind": "freed", "freed": BY_THE_ORGANIZER}},
        {"state": {**FREED, "kind": "freed_waived"}}, {"state": {"kind": "kept"}},
        *({"state": {part: held for part, held in FREED_WAIVED.items() if part != lacking}}
          for lacking in ("seat", "freed"))],
    "attendance-unique": [{"vendor_email": ANOTHER}, {"vendor_email": ANOTHER}],
    "attendance-market-exists": [{"market_id": NOWHERE}],
    "attendance-email-normalized": [
        {"vendor_email": LED_BY_A_SPACE}, {"vendor_email": IN_CAPITALS}],
    "attendance-check-out-follows-check-in": [
        {"checked_in_at": None}, {"checked_out_at": None},
        {"checked_out_at": None, "checked_out_via": None, "checked_out_by": ORGANIZER}],
    "invitation-unique": [{"email": ANOTHER}, {"email": ANOTHER}],
    "invitation-target-exists": [
        {"target_id": NOWHERE}, {"target_kind": "organization", "role": "member"},
        {"target_id": ORG}],
    "invitation-role-can-be-given": [
        {"role": "owner"}, {"role": "member"},
        {"target_kind": "organization", "target_id": ORG, "role": "editor"}],
    "approval-link-token-unique": [{"token_hash": "hash-3"}, {"token_hash": "hash-3"}],
    "history-subject-exists": [
        {"market_id": NOWHERE}, {"market_id": None, "organization_id": "org-gone"},
        {"market_id": None}],
}


def roles_beside_the_owner(roles) -> List[Dict[str, str]]:
    return [{OWNER: "owner"}] + [
        {OWNER: "owner", ADMIN: role.value} for role in roles if role.value != "owner"]


def invited_to(kind: str, target: str, roles) -> List[Dict[str, str]]:
    return [{"target_kind": kind, "target_id": target, "role": role.value}
            for role in roles if role.value != "owner"]


EVERY_VALUE_THE_APP_KNOWS: Dict[str, List[Dict[str, Any]]] = {
    "market-slug-unique": [{"slug": ""}, {"slug": ""}],
    "market-roles-known": [{"roles": roles} for roles in roles_beside_the_owner(MarketRole)],
    "market-phase-known": [
        {"phase": phase} for phase in [*(one.value for one in MarketPhase), *LEGACY_STAGE_PHASES]],
    "market-is-draft-agrees-with-phase": [
        {"phase": phase, "isDraft": phase == "draft"}
        for phase in [*(one.value for one in MarketPhase), *LEGACY_STAGE_PHASES]],
    "market-intake-mode-known": [
        {"intakeMode": mode} for mode in ["", *(one.value for one in IntakeMode)]],
    "market-prices-in-form": [
        {"setupObject": {"pricing": {"currency": currency}}} for currency in PRICING_CURRENCIES],
    "organization-roles-known": [
        {"people": people} for people in roles_beside_the_owner(OrganizationRole)],
    "application-status-known": [
        {"status": status} for status in ["", *(one.value for one in ApplicationStatus)]],
    "application-type-known": [{"application_type": one.value} for one in ApplicationType],
    "application-origin-known": [{"origin": one.value} for one in ApplicationOrigin],
    "payment-method-known": [
        {"method": method} for method in get_args(PaymentEntry.model_fields["method"].annotation)],
    "invitation-role-can-be-given": [
        *invited_to("market", MARKET, MarketRole),
        *invited_to("organization", ORG, OrganizationRole)],
}
UNIQUE_AMONG_THE_KEPT = {
    "markets": "slug", "applications": "applicant_email", "payments": "request_key",
    "amounts_owed": "vendor_email", "attendance": "vendor_email", "invitations": "email",
    "users": "email", "approval_links": "token_hash",
}
WRONG_VALUES = [7, 0.5, float("nan"), True, "text", "", [], ["text"], [["text"]], [None], {},
                {"text": 7}, [{"text": 7}], datetime(2099, 8, 1), None]


def seed_what_keeps_every_rule(db, collections=tuple(KEPT)) -> None:
    for collection in collections:
        first = KEPT[collection]
        kept = [first] + [{**first, **change} for change in ALSO_KEPT[collection]]
        db[collection].insert_many(copy.deepcopy(kept))


def named(db, name: str) -> List[Dict[str, Any]]:
    invariant = INVARIANTS[name]
    pipeline = invariant["pipeline"] + WHAT_THE_CHECK_ADDS
    return list(db[invariant["collection"]].aggregate(pipeline))


def changed_documents(collection: str, changes: List[Dict[str, Any]]) -> Iterator[Dict[str, Any]]:
    key = UNIQUE_AMONG_THE_KEPT.get(collection)
    for place, change in enumerate(changes):
        document = {**copy.deepcopy(KEPT[collection]), "id": f"changed-{place}"}
        if key:
            document[key] = f"changed-{place}"
        yield {"_id": f"stored-{place}", **document, **copy.deepcopy(change)}


def places_in(value: Any) -> List[Any]:
    if isinstance(value, dict):
        return list(value.items())
    return list(enumerate(value)) if isinstance(value, list) else []


def with_one_wrong_value(value: Any, wrong: Any) -> Iterator[Any]:
    yield wrong
    for key, inner in places_in(value):
        for changed in with_one_wrong_value(inner, wrong):
            document = copy.copy(value)
            document[key] = changed
            yield document


def test_each_invariant_has_a_document_that_breaks_it():
    assert set(BROKEN) == set(INVARIANTS)


def test_what_keeps_every_rule_is_not_named(real_db):
    seed_what_keeps_every_rule(real_db)

    assert {name: found for name in INVARIANTS if (found := named(real_db, name))} == {}


def test_a_document_older_than_its_fields_is_not_named(real_db):
    seed_what_keeps_every_rule(real_db)
    for collection, older in OLDER_THAN_ITS_FIELDS.items():
        real_db[collection].insert_many([dict(older), dict(older)])

    assert {name: found for name in INVARIANTS if (found := named(real_db, name))} == {}


@pytest.mark.parametrize("name", sorted(BROKEN))
def test_a_document_that_breaks_the_rule_is_named_by_its_own_id(real_db, name):
    collection = INVARIANTS[name]["collection"]
    seed_what_keeps_every_rule(real_db, NAMED_BY_OTHERS | {collection})
    broken = list(changed_documents(collection, BROKEN[name]))
    real_db[collection].insert_many(broken)

    assert sorted(named(real_db, name), key=lambda found: found["_id"]) == [
        {"_id": document["_id"], "id": document["id"]} for document in broken]


@pytest.mark.parametrize("name", sorted(EVERY_VALUE_THE_APP_KNOWS))
def test_a_value_the_app_knows_is_not_named(real_db, name):
    collection = INVARIANTS[name]["collection"]
    seed_what_keeps_every_rule(real_db, NAMED_BY_OTHERS | {collection})
    changes = EVERY_VALUE_THE_APP_KNOWS[name]
    real_db[collection].insert_many(list(changed_documents(collection, changes)))

    assert named(real_db, name) == []


@pytest.mark.parametrize("collection", sorted(KEPT))
def test_a_value_of_a_wrong_type_stops_no_pipeline(real_db, collection):
    seed_what_keeps_every_rule(real_db, NAMED_BY_OTHERS | {collection})
    real_db[collection].insert_many([
        copy.deepcopy(changed) for wrong in WRONG_VALUES
        for changed in with_one_wrong_value(KEPT[collection], wrong) if isinstance(changed, dict)])

    for name, invariant in INVARIANTS.items():
        if invariant["collection"] == collection:
            named(real_db, name)
