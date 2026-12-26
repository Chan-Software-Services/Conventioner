import os
import sys
from datetime import date
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from assignment.utils import convert_keys_to_snake_case  # noqa: E402
from client_errors import BadRequestError, ForbiddenError  # noqa: E402
from datatypes import ApplicationForm, IntakeMode, MarketPhase, SetupObject  # noqa: E402
from guards import evaluate_transition  # noqa: E402
import pytest  # noqa: E402
import seed_test_markets as seeder  # noqa: E402
from conftest import client_market  # noqa: E402

TODAY = date(2026, 10, 19)


def test_there_is_one_test_market_of_each_intake_path():
    assert sorted(m.intake_mode for m in seeder.TEST_MARKETS) == sorted(IntakeMode)
    assert len({m.name for m in seeder.TEST_MARKETS}) == len(seeder.TEST_MARKETS)


def test_its_dates_are_saturdays_a_year_out_so_a_market_stays_open_long_after_it_is_seeded():
    dates = [d["date"] for d in seeder.test_plan(TODAY)["marketDates"]]

    assert dates and all(date.fromisoformat(d).weekday() == 5 for d in dates)
    assert all(date.fromisoformat(d) > date(2027, 10, 1) for d in dates)


def test_each_market_may_leave_draft_as_seeded():
    for test_market in seeder.TEST_MARKETS:
        market = client_market(
            name=test_market.name,
            intake_mode=test_market.intake_mode,
            phase=MarketPhase.DRAFT,
            setup_object=SetupObject(**convert_keys_to_snake_case(seeder.test_plan(TODAY))),
            application_form=ApplicationForm(fields=seeder.TEST_FORM_FIELDS),
            nothing_leads_the_card=True, no_automatic_rejections=True,
        )

        assert evaluate_transition(
            market, MarketPhase.APPLICATIONS.value, db=None, leaving_out=("responses_imported",),
        ) == []


@pytest.mark.parametrize("test_market", seeder.TEST_MARKETS, ids=lambda m: m.intake_mode.value)
def test_each_market_decides_its_review_setup_before_it_may_enter_review(monkeypatch, test_market):
    writes = []
    draft = SimpleNamespace(
        document={"id": "m1"}, market=client_market(phase=MarketPhase.DRAFT), organization=None)
    monkeypatch.setattr(seeder, "_seeded_market", lambda *_a: draft)
    monkeypatch.setattr(seeder.Actions, "may", lambda *_a: True)
    monkeypatch.setattr(seeder.MarketsApi, "load_market_context", lambda _id: draft)
    for name in ("save_plan", "save_application_form", "save_review_highlights",
                 "save_rejection_rules", "take_move"):
        monkeypatch.setattr(seeder.MarketsApi, name,
                            lambda *a, name=name, **kw: writes.append((name, a[1:-1], kw)) or [])

    seeder.seed_test_market(test_market, "org-1", SimpleNamespace(email="o@example.test"), TODAY)

    assert ("save_review_highlights", ([],), {"nothing_leads_the_card": True}) in writes
    assert ("save_rejection_rules", ([],), {"no_automatic_rejections": True}) in writes
    moves = [i for i, (name, *_rest) in enumerate(writes) if name == "take_move"]
    assert moves == ([] if test_market.intake_mode is IntakeMode.CSV else [len(writes) - 1])


def test_its_form_asks_no_business_name_of_its_own():
    assert [(field["key"], field["order"]) for field in seeder.TEST_FORM_FIELDS] == [
        ("product_type", 0)]


def test_nothing_it_writes_names_a_person():
    written = repr((seeder.TEST_ORGANIZATION, seeder.TEST_MARKETS, seeder.test_plan(TODAY),
                    seeder.TEST_FORM_FIELDS))

    assert "@" not in written


@pytest.mark.parametrize("refusal", [
    BadRequestError("Invalid plan: sections: Field required"),
    ForbiddenError("User does not have permission to edit this market"),
    seeder.SeedError("No account for someone. Make one with create_account.py first."),
])
def test_a_refused_write_is_said_as_not_done(monkeypatch, capsys, refusal):
    def refuse(_owner):
        raise refusal

    monkeypatch.setattr(seeder, "seed_test_markets", refuse)

    assert seeder.main(["--owner", "owner@example.test"]) == 1
    assert capsys.readouterr().err == f"Not done: {refusal}\n"


def test_anything_else_is_a_bug_and_escapes(monkeypatch):
    def fail(_owner):
        raise ValueError("a library's own words")

    monkeypatch.setattr(seeder, "seed_test_markets", fail)

    with pytest.raises(ValueError):
        seeder.main(["--owner", "owner@example.test"])


def test_a_database_the_environment_does_not_name_gets_no_market(monkeypatch):
    seeded = []
    monkeypatch.setattr(seeder, "seed_test_markets", seeded.append)
    for name in ("MONGODB_URI", "MONGODB_HOST", "MONGODB_PORT", "ALLOW_PRIMARY_STACK"):
        monkeypatch.delenv(name, raising=False)

    with pytest.raises(SystemExit) as refused:
        seeder.main(["--owner", "owner@example.test"])
    assert "MONGODB_HOST" in str(refused.value)
    assert seeded == []


class _StoredOrganizations:
    def __init__(self, document):
        self.document = document

    def find_one(self, query):
        assert query == {"name": seeder.TEST_ORGANIZATION}
        return self.document


SEEDER = SimpleNamespace(id="seeder-id", email="seeder@example.test")


def test_a_test_organization_another_account_owns_is_refused(monkeypatch):
    monkeypatch.setattr(seeder.OrgsApi, "organizations_collection", _StoredOrganizations({
        "id": "org-1", "name": seeder.TEST_ORGANIZATION,
        "people": {"someone-else": "owner", "seeder-id": "admin"},
        "owner": "seeder-id", "admins": [], "members": [],
    }))

    with pytest.raises(seeder.SeedError, match="belongs to another account"):
        seeder._test_organization(SEEDER)


def test_a_test_organization_the_seeding_account_owns_is_reused_and_approved(monkeypatch):
    from conftest import FakeOrganizations, install_organizations

    organizations = install_organizations(monkeypatch, FakeOrganizations({
        "_id": "m-1", "id": "org-1", "name": seeder.TEST_ORGANIZATION,
        "people": {"seeder-id": "owner", "someone-else": "admin"},
    }, approved=False))

    assert seeder._test_organization(SEEDER) == "org-1"
    approval = dict(organizations.docs[0]["approval"])
    assert (approval["via"], approval["by"]) == ("operator", SEEDER.email)

    assert seeder._test_organization(SEEDER) == "org-1"
    assert organizations.docs[0]["approval"] == approval
