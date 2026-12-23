import pytest

from conftest import FakeMarketsCollection, stored_market

import api.markets as MarketsApi
import api.permissions as PermissionsApi
from client_errors import BadRequestError, ForbiddenError
from datatypes import IntakeMode, MarketPhase, MarketRole
import market_write as MarketWrite

PLAN = {
    "priority": [],
    "marketDates": [{"date": "2026-08-01"}],
    "tiers": [{"id": 0, "name": "Gold"}],
    "locations": [{"name": "Main Hall"}],
    "sections": [],
    "assignmentOptions": {"maxAssignmentsPerVendor": 2, "maxHalfTableProportionPerSection": 50},
}


@pytest.fixture
def market(monkeypatch):
    checked = {}

    def permission(_user, _market, role, *_args, **_kwargs):
        checked["role"] = role
        return True

    def at(phase=MarketPhase.DRAFT, **stored):
        fake = FakeMarketsCollection(stored_market(phase=phase, **stored))
        monkeypatch.setattr(MarketsApi, "markets_collection", fake)
        monkeypatch.setattr(MarketWrite, "markets_collection", fake)
        return fake

    monkeypatch.setattr(PermissionsApi, "user_has_permission", permission)
    at.checked = checked
    return at


def test_it_writes_the_plan_and_nothing_else(market):
    collection = market()

    MarketsApi.save_plan("market-123", {"planRevision": 0, "setupObject": PLAN}, "user-1")

    written = collection.last_update["$set"]
    assert set(written) == {"setupObject"}
    assert written["setupObject"]["marketDates"] == [{"date": "2026-08-01"}]
    assert written["setupObject"]["assignmentOptions"]["maxAssignmentsPerVendor"] == 2


def test_it_writes_the_intake_mode_of_a_draft(market):
    collection = market()

    MarketsApi.save_plan(
        "market-123", {"planRevision": 0, "setupObject": PLAN, "intakeMode": IntakeMode.FORM.value}, "user-1"
    )

    assert collection.last_update["$set"]["intakeMode"] == IntakeMode.FORM.value


def test_it_requires_the_same_role_every_market_write_does(market):
    market()

    MarketsApi.save_plan("market-123", {"planRevision": 0, "setupObject": PLAN}, "user-1")

    assert market.checked["role"] == MarketRole.EDITOR


@pytest.mark.parametrize("field", ["name", "phase", "assignmentObject", "applicationForm", "slug"])
def test_a_body_naming_anything_else_is_refused(market, field):
    collection = market()

    with pytest.raises(BadRequestError, match=field):
        MarketsApi.save_plan("market-123", {"planRevision": 0, "setupObject": PLAN, field: "anything"}, "user-1")

    assert collection.last_update is None


def test_a_body_without_the_plan_is_refused(market):
    market()

    with pytest.raises(BadRequestError, match="setupObject"):
        MarketsApi.save_plan("market-123", {"intakeMode": "csv"}, "user-1")


@pytest.mark.parametrize(
    "phase", [p for p in MarketPhase if p not in (MarketPhase.DRAFT, MarketPhase.ARCHIVED)]
)
def test_the_intake_mode_cannot_change_after_draft(market, phase):
    collection = market(phase=phase)

    with pytest.raises(BadRequestError, match="draft"):
        MarketsApi.save_plan(
            "market-123", {"planRevision": 0, "setupObject": PLAN, "intakeMode": IntakeMode.FORM.value}, "user-1"
        )

    assert collection.last_update is None


def test_restating_the_intake_mode_after_draft_is_not_a_change(market):
    collection = market(phase=MarketPhase.APPLICATIONS, intakeMode=IntakeMode.CSV.value, setupObject=PLAN)

    MarketsApi.save_plan(
        "market-123", {"planRevision": 0, "setupObject": PLAN, "intakeMode": IntakeMode.CSV.value}, "user-1"
    )

    assert collection.last_update["$set"]["setupObject"]["tiers"] == [{"id": 0, "name": "Gold"}]


def test_a_malformed_plan_is_refused(market):
    collection = market()

    with pytest.raises(BadRequestError):
        MarketsApi.save_plan("market-123", {"planRevision": 0, "setupObject": {"tiers": "not a list"}}, "user-1")

    assert collection.last_update is None


@pytest.mark.parametrize("share", [-1, 101])
def test_a_half_table_proportion_out_of_range_is_refused(market, share):
    collection = market()

    plan = {
        **PLAN,
        "assignmentOptions": {"maxHalfTableProportionPerSection": share},
    }
    with pytest.raises(BadRequestError, match="0 and 100"):
        MarketsApi.save_plan("market-123", {"planRevision": 0, "setupObject": plan}, "user-1")

    assert collection.last_update is None


@pytest.mark.parametrize("share", [0, 100, None])
def test_a_half_table_proportion_in_range_or_blank_saves(market, share):
    collection = market()

    plan = {
        **PLAN,
        "assignmentOptions": {"maxHalfTableProportionPerSection": share},
    }
    MarketsApi.save_plan("market-123", {"planRevision": 0, "setupObject": plan}, "user-1")

    written = collection.last_update["$set"]["setupObject"]["assignmentOptions"]
    assert written["maxHalfTableProportionPerSection"] == share


SETTLED = [MarketPhase.OFFERS, MarketPhase.MARKET_DAYS, MarketPhase.ARCHIVED]
OPEN = [phase for phase in MarketPhase if phase not in SETTLED]
WRITABLE_SETTLED = [phase for phase in SETTLED if phase is not MarketPhase.ARCHIVED]

STORED_RULES = {
    **PLAN,
    "priority": [{"id": 0, "target": "application.submitted_at", "direction": "ascending"}],
    "assignmentOptions": {"maxAssignmentsPerVendor": 2, "maxHalfTableProportionPerSection": 50},
}


@pytest.mark.parametrize("phase", WRITABLE_SETTLED)
@pytest.mark.parametrize(
    "change",
    [
        {"priority": []},
        {"priority": [{"id": 0, "target": "application.submitted_at", "direction": "descending"}]},
        {"assignmentOptions": {"maxAssignmentsPerVendor": 1, "maxHalfTableProportionPerSection": 50}},
        {"assignmentOptions": {"maxAssignmentsPerVendor": 2, "maxHalfTableProportionPerSection": 10}},
    ],
)
def test_after_the_assignment_a_rule_cannot_change(market, phase, change):
    collection = market(phase=phase, setupObject=STORED_RULES)

    with pytest.raises(BadRequestError, match="settled"):
        MarketsApi.save_plan("market-123", {"planRevision": 0, "setupObject": {**STORED_RULES, **change}}, "user-1")

    assert collection.last_update is None


@pytest.mark.parametrize("phase", WRITABLE_SETTLED)
def test_after_the_assignment_restating_the_rules_is_not_a_change(market, phase):
    collection = market(phase=phase, setupObject=STORED_RULES)

    MarketsApi.save_plan("market-123", {"planRevision": 0, "setupObject": STORED_RULES}, "user-1")

    assert collection.last_update is not None


@pytest.mark.parametrize("phase", OPEN)
def test_up_to_and_including_the_assignment_the_rules_save(market, phase):
    collection = market(phase=phase, setupObject=STORED_RULES)

    changed = {**STORED_RULES, "priority": []}
    MarketsApi.save_plan("market-123", {"planRevision": 0, "setupObject": changed}, "user-1")

    assert collection.last_update["$set"]["setupObject"]["priority"] == []


class TestTheAssignmentRowIsAskedOnlyOfAChange:
    DEFAULT_RULES = {
        "priority": [],
        "assignmentOptions": {"maxAssignmentsPerVendor": None, "maxHalfTableProportionPerSection": None},
    }

    @pytest.fixture
    def an_editor_the_assignment_row_refuses(self, monkeypatch):
        reads = []

        def organization(org_id):
            reads.append(org_id)
            return None

        monkeypatch.setattr(
            PermissionsApi, "get_user_market_role", lambda *_a, **_k: MarketRole.EDITOR)
        monkeypatch.setattr(MarketsApi.OrgsApi, "get_organization", organization)

        def at(**stored):
            fake = FakeMarketsCollection(stored_market(
                organizationId="org-1",
                permissions={"assign": {"role": "admin", "source": "market"}}, **stored))
            monkeypatch.setattr(MarketsApi, "markets_collection", fake)
            monkeypatch.setattr(MarketWrite, "markets_collection", fake)
            return fake

        at.organization_reads = reads
        return at

    def test_a_first_plan_keeping_the_default_rules_saves(self, an_editor_the_assignment_row_refuses):
        collection = an_editor_the_assignment_row_refuses()

        MarketsApi.save_plan("market-123", {"planRevision": 0, "setupObject": {**PLAN, **self.DEFAULT_RULES}}, "user-1")

        assert collection.last_update["$set"]["setupObject"]["marketDates"] == [{"date": "2026-08-01"}]

    def test_a_first_plan_changing_the_default_rules_is_refused(
            self, an_editor_the_assignment_row_refuses):
        collection = an_editor_the_assignment_row_refuses()

        with pytest.raises(ForbiddenError, match="allocate this market's tables"):
            MarketsApi.save_plan("market-123", {"planRevision": 0, "setupObject": PLAN}, "user-1")

        assert collection.last_update is None

    def test_a_plan_changing_the_rules_reads_the_organization_once(
            self, an_editor_the_assignment_row_refuses):
        an_editor_the_assignment_row_refuses(setupObject=STORED_RULES)

        with pytest.raises(ForbiddenError):
            MarketsApi.save_plan(
                "market-123", {"planRevision": 0, "setupObject": {**STORED_RULES, "priority": []}}, "user-1")

        assert an_editor_the_assignment_row_refuses.organization_reads == ["org-1"]
