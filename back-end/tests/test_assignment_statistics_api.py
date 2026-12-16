from types import SimpleNamespace

import pytest

import api.market_actions as Actions
import api.markets as MarketsApi


def _sample_market_doc():
    return {
        "id": "market-123",
        "name": "Test Market",
        "creationDate": "2026-01-01T00:00:00Z",
        "roles": {"user-123": "owner"},
        "modificationList": [],
        "assignmentObject": {
            "assignmentDate": "",
            "vendorAssignments": [],
            "assignmentStatistics": None,
        },
    }


def _sample_market_doc_with_setup():
    market = _sample_market_doc()
    market["setupObject"] = {
        "priority": [],
        "marketDates": [{"date": "2026-01-01"}],
        "tiers": [{"id": 1, "name": "Gold"}],
        "locations": [{"name": "Main Hall"}],
        "sections": [
            {
                "name": "A",
                "count": 2,
                "location": {"name": "Main Hall"},
                "tier": {"id": 1, "name": "Gold"},
            }
        ],
        "assignmentOptions": {
            "emailColNameIdx": 0,
            "tableChoiceColNameIdx": 1,
            "tableShareEmailColNameIdx": 2,
            "maxDaysColNameIdx": None,
            "maxAssignmentsPerVendor": None,
            "maxHalfTableProportionPerSection": None,
        },
    }
    return market


def test_get_assignment_statistics_returns_404_when_market_missing(monkeypatch):
    monkeypatch.setattr(MarketsApi.markets_collection, "find_one", lambda query: None)

    result, status = MarketsApi.get_assignment_statistics("missing-market", "viewer@example.com")

    assert status == 404
    assert result["error"] == "Market not found"


def test_get_assignment_statistics_returns_403_when_user_cannot_view(monkeypatch):
    monkeypatch.setattr(MarketsApi.markets_collection, "find_one", lambda query: _sample_market_doc())
    monkeypatch.setattr(MarketsApi.PermissionsApi, "user_has_permission", lambda *args, **kwargs: False)

    result, status = MarketsApi.get_assignment_statistics("market-123", "viewer@example.com")

    assert status == 403
    assert result["error"] == Actions.refusal_sentence(Actions.READ)


def test_get_assignment_statistics_returns_derived_statistics(monkeypatch):
    monkeypatch.setattr(
        MarketsApi.markets_collection, "find_one", lambda query: _sample_market_doc_with_setup())
    monkeypatch.setattr(MarketsApi.PermissionsApi, "user_has_permission", lambda *args, **kwargs: True)

    class DummyStats:
        def __init__(self):
            self.unassigned_tables = {}

        def model_dump(self):
            return {
                "total_vendors": 4,
                "total_tables": 2,
                "total_assignments": 3,
                "total_assigned_vendors": 3,
                "total_assigned_tables": 2,
                "unassigned_vendors": ["v4@example.com"],
                "unassigned_tables": {
                    date: [entry.model_dump() for entry in entries]
                    for date, entries in self.unassigned_tables.items()
                },
                "assignments_per_date": {"2026-01-01": 3},
                "assignments_per_tier": {"Gold": 2, "Silver": 1},
                "assignments_per_section": {"A": 2, "B": 1},
                "assignments_per_table_choice": {"Full table": 2, "Half table - Left": 1},
                "satisfaction_score": 75.0,
            }

    assigned_market = SimpleNamespace(
        setup_object=None,
        assignment_object=SimpleNamespace(
            assignment_statistics=DummyStats(), vendor_assignments=[]
        ),
    )
    # The vendors are read once and handed to both the solver and the reason derivation
    # (E12/F01/S01), so the two can never disagree about who applied.
    monkeypatch.setattr(MarketsApi, "vendors_to_show", lambda market: [])
    monkeypatch.setattr(MarketsApi, "describe_stored_assignment", lambda market, vendors: assigned_market)
    monkeypatch.setattr(
        MarketsApi,
        "derive_market_table_rows",
        lambda assigned_market: [
            MarketsApi.MarketTableRow(
                date="2026-01-01",
                assignment=["a@example.com", "a@example.com"],
                location="Main Hall",
                section="A",
                table_choice="Full Table",
                table_code="A1",
                tier="Gold",
            ),
            MarketsApi.MarketTableRow(
                date="2026-01-01",
                assignment=[],
                location="Main Hall",
                section="A",
                table_choice="Full Table",
                table_code="A2",
                tier="Gold",
            ),
            MarketsApi.MarketTableRow(
                date="2026-01-01",
                assignment=["partial@example.com"],
                location="Main Hall",
                section="A",
                table_choice="Half Table",
                table_code="A3",
                tier="Gold",
            ),
        ],
    )

    result, status = MarketsApi.get_assignment_statistics("market-123", "viewer@example.com")

    assert status == 200
    assert result["totalVendors"] == 4
    assert result["totalTables"] == 2
    assert result["assignmentsPerDate"]["2026-01-01"] == 3
    assert result["assignmentsPerTier"]["Gold"] == 2
    assert result["unassignedTables"] == {
        "2026-01-01": [
            {"tableCode": "A2", "tableChoice": "Full Table"},
            {"tableCode": "A3", "tableChoice": "Half Table"},
        ]
    }


def test_derive_unassigned_tables_from_rows_includes_partial_half_table():
    rows = [
        MarketsApi.MarketTableRow(
            date="2026-01-01",
            assignment=["full@example.com", "full@example.com"],
            location="Main Hall",
            section="A",
            table_choice="Full Table",
            table_code="A1",
            tier="Gold",
        ),
        MarketsApi.MarketTableRow(
            date="2026-01-01",
            assignment=[],
            location="Main Hall",
            section="A",
            table_choice="Full Table",
            table_code="A2",
            tier="Gold",
        ),
        MarketsApi.MarketTableRow(
            date="2026-01-01",
            assignment=["left@example.com"],
            location="Main Hall",
            section="A",
            table_choice="Half Table",
            table_code="A3",
            tier="Gold",
        ),
        MarketsApi.MarketTableRow(
            date="2026-01-01",
            assignment=["left@example.com", "right@example.com"],
            location="Main Hall",
            section="A",
            table_choice="Half Table",
            table_code="A4",
            tier="Gold",
        ),
    ]

    unassigned_tables = MarketsApi.derive_unassigned_tables_from_rows(rows)

    assert {
        date: [entry.model_dump() for entry in entries]
        for date, entries in unassigned_tables.items()
    } == {
        "2026-01-01": [
            {"table_code": "A2", "table_choice": "Full Table"},
            {"table_code": "A3", "table_choice": "Half Table"},
        ]
    }


def test_get_market_tables_returns_404_when_market_missing(monkeypatch):
    monkeypatch.setattr(MarketsApi.markets_collection, "find_one", lambda query: None)

    result, status = MarketsApi.get_market_tables("missing-market", "viewer@example.com")

    assert status == 404
    assert result["error"] == "Market not found"


def test_get_market_tables_returns_403_when_user_cannot_view(monkeypatch):
    monkeypatch.setattr(
        MarketsApi.markets_collection,
        "find_one",
        lambda query: _sample_market_doc_with_setup(),
    )
    monkeypatch.setattr(MarketsApi.PermissionsApi, "user_has_permission", lambda *args, **kwargs: False)

    result, status = MarketsApi.get_market_tables("market-123", "viewer@example.com")

    assert status == 403
    assert result["error"] == Actions.refusal_sentence(Actions.READ)


def test_get_market_tables_returns_camel_case_rows(monkeypatch):
    monkeypatch.setattr(
        MarketsApi.markets_collection,
        "find_one",
        lambda query: _sample_market_doc_with_setup(),
    )
    monkeypatch.setattr(MarketsApi.PermissionsApi, "user_has_permission", lambda *args, **kwargs: True)
    monkeypatch.setattr(MarketsApi, "assign_market", lambda market, vendors=None: SimpleNamespace())
    monkeypatch.setattr(MarketsApi, "vendors_to_show", lambda _market: [])
    monkeypatch.setattr(
        MarketsApi,
        "derive_market_table_rows",
        lambda assigned_market: [
            MarketsApi.MarketTableRow(
                date="2026-01-01",
                assignment=["a@example.com", "a@example.com"],
                location="Main Hall",
                section="A",
                table_choice="Full Table",
                table_code="A1",
                tier="Gold",
            ),
            MarketsApi.MarketTableRow(
                date="2026-01-01",
                assignment=[],
                location="Main Hall",
                section="A",
                table_choice="Full Table",
                table_code="A2",
                tier="Gold",
            ),
        ],
    )

    monkeypatch.setattr(
        MarketsApi.ApplicationsApi, "vendor_names_for_market",
        lambda _id: {"a@example.com": "Ana Rivera"},
    )

    result, status = MarketsApi.get_market_tables("market-123", "viewer@example.com")

    assert status == 200
    rows = result["rows"]
    assert rows[0]["assignment"] == ["a@example.com", "a@example.com"]
    assert rows[0]["tableChoice"] == "Full Table"
    assert rows[0]["tableCode"] == "A1"
    assert rows[1]["assignment"] == []
    assert rows[1]["tableCode"] == "A2"
    # The grid and its occupants' names arrive together, so they can never be a request apart.
    assert result["vendorNames"] == {"a@example.com": "Ana Rivera"}


def test_get_market_tables_sends_every_answer_a_hand_change_can_override(monkeypatch):
    """The place and swap dialogs warn before a change, so they need the answers it would cross:
    the tiers accepted on each date and the vendor's own limit, beside availability and table
    choice (bugs 18 and 32, E26/F05/S03)."""
    from assignment.vendor_input import SolverVendor

    monkeypatch.setattr(
        MarketsApi.markets_collection,
        "find_one",
        lambda query: _sample_market_doc_with_setup(),
    )
    monkeypatch.setattr(MarketsApi.PermissionsApi, "user_has_permission", lambda *args, **kwargs: True)
    monkeypatch.setattr(MarketsApi, "assign_market", lambda market, vendors=None: SimpleNamespace())
    monkeypatch.setattr(MarketsApi, "derive_market_table_rows", lambda assigned_market: [])
    monkeypatch.setattr(MarketsApi.ApplicationsApi, "vendor_names_for_market", lambda _id: {})
    vendor = SolverVendor(
        application_id="app-1",
        email="carol@example.com",
        available_dates=frozenset({"2026-01-02", "2026-01-01"}),
        max_dates=1,
        accepted_tiers_by_date={"2026-01-01": frozenset({"Silver", "Gold"})},
        table_choice="half",
        table_share_email=None,
        section_ranking=(),
        table_type_ranking=(),
    )
    monkeypatch.setattr(MarketsApi, "vendors_to_show", lambda _market: [vendor])
    monkeypatch.setattr(MarketsApi, "outside_solver_vendors", lambda *_args: [])

    result, status = MarketsApi.get_market_tables("market-123", "viewer@example.com")

    assert status == 200
    assert result["vendors"] == [
        {
            "email": "carol@example.com",
            "tableChoice": "half",
            "availableDates": ["2026-01-01", "2026-01-02"],
            "acceptedTiersByDate": {"2026-01-01": ["Gold", "Silver"]},
            "maxDates": 1,
            "notApproved": None,
            "inTheRun": True,
            "needsATable": True,
            "addedByHand": False,
        }
    ]


def test_get_market_tables_offers_every_applicant_saying_who_is_not_approved(monkeypatch):
    """The place dialog lists every applicant (E36/F02/S02): one outside the run comes with why,
    so the warning can say who rejected them, or the rule's reason."""
    from assignment.vendor_input import SolverVendor
    from datatypes import Application, ApplicationStatus

    monkeypatch.setattr(
        MarketsApi.markets_collection, "find_one", lambda query: _sample_market_doc_with_setup())
    monkeypatch.setattr(MarketsApi.PermissionsApi, "user_has_permission", lambda *a, **k: True)
    monkeypatch.setattr(MarketsApi, "derive_market_table_rows", lambda assigned_market: [])
    monkeypatch.setattr(MarketsApi.ApplicationsApi, "vendor_names_for_market", lambda _id: {})
    monkeypatch.setattr(MarketsApi, "vendors_to_show", lambda _market: [])
    rejected = SolverVendor(
        application_id="app-2", email="dev@example.com", available_dates=frozenset({"2026-01-01"}),
        max_dates=None, accepted_tiers_by_date={}, table_choice=None, table_share_email=None,
        section_ranking=(), table_type_ranking=(),
    )
    application = Application(
        id="app-2", market_id="market-123", applicant_email="dev@example.com",
        status=ApplicationStatus.REVIEWER_REJECTED, form_data={},
        verdict_by={"kind": "rule", "rule": "Affiliation"},
        verdict_at="2026-01-01T10:00:00", verdict_reason="Not an Example College student",
    )
    monkeypatch.setattr(
        MarketsApi, "outside_solver_vendors", lambda *_args: [(rejected, application)])

    result, _status = MarketsApi.get_market_tables("market-123", "viewer@example.com")

    assert result["vendors"] == [{
        "email": "dev@example.com",
        "tableChoice": None,
        "availableDates": ["2026-01-01"],
        "acceptedTiersByDate": {},
        "maxDates": None,
        "notApproved": {
            "status": "reviewer_rejected",
            "verdictBy": {"kind": "rule", "userId": None, "email": None, "rule": "Affiliation"},
            "verdictAt": "2026-01-01T10:00:00",
            "verdictReason": "Not an Example College student",
            "undecided": False,
        },
        "inTheRun": False,
        "needsATable": False,
        "addedByHand": False,
    }]


@pytest.mark.parametrize("status, undecided", [
    ("needs_follow_up", True), ("under_review", True), ("cancelled", False),
])
def test_a_not_approved_applicant_says_whether_the_review_left_them_undecided(
        monkeypatch, status, undecided):
    """The place dialog's warning names a verdict's giver only for a decided applicant, and reads
    whether one is decided off the server's review state, never off the stored status: a follow-up
    carries who marked it, which is no verdict."""
    from assignment.vendor_input import SolverVendor
    from datatypes import Application

    monkeypatch.setattr(
        MarketsApi.markets_collection, "find_one", lambda query: _sample_market_doc_with_setup())
    monkeypatch.setattr(MarketsApi.PermissionsApi, "user_has_permission", lambda *a, **k: True)
    monkeypatch.setattr(MarketsApi, "derive_market_table_rows", lambda assigned_market: [])
    monkeypatch.setattr(MarketsApi.ApplicationsApi, "vendor_names_for_market", lambda _id: {})
    monkeypatch.setattr(MarketsApi, "vendors_to_show", lambda _market: [])
    outside = SolverVendor(
        application_id="app-2", email="dev@example.com", available_dates=frozenset({"2026-01-01"}),
        max_dates=None, accepted_tiers_by_date={}, table_choice=None, table_share_email=None,
        section_ranking=(), table_type_ranking=(),
    )
    application = Application(
        id="app-2", market_id="market-123", applicant_email="dev@example.com",
        status=status, form_data={},
        verdict_by={"kind": "person", "email": "owner@example.com"},
        verdict_at="2026-01-01T10:00:00",
    )
    monkeypatch.setattr(
        MarketsApi, "outside_solver_vendors", lambda *_args: [(outside, application)])

    result, _status = MarketsApi.get_market_tables("market-123", "viewer@example.com")

    assert result["vendors"][0]["notApproved"]["status"] == status
    assert result["vendors"][0]["notApproved"]["undecided"] is undecided


def test_derive_market_table_rows_includes_unassigned_tables():
    assigned_market = SimpleNamespace(
        setup_object=SimpleNamespace(
            market_dates=[SimpleNamespace(date="2026-01-01")],
            sections=[
                SimpleNamespace(
                    name="A",
                    count=2,
                    location=SimpleNamespace(name="Main Hall"),
                    tier=SimpleNamespace(name="Gold"),
                )
            ],
        ),
        assignment_object=SimpleNamespace(
            vendor_assignments=[
                SimpleNamespace(
                    email="full@example.com",
                    date="2026-01-01",
                    table_code="A 1",
                    table_choice="Full Table",
                    section="A",
                    tier="Gold",
                    location="Main Hall",
                )
            ]
        ),
    )

    rows = MarketsApi.derive_market_table_rows(assigned_market)

    assert len(rows) == 2
    rows_by_code = {row.table_code: row for row in rows}
    assert rows_by_code["A 1"].date == "2026-01-01"
    assert rows_by_code["A 1"].assignment == ["full@example.com", "full@example.com"]
    assert rows_by_code["A 1"].table_choice == "Full Table"
    assert rows_by_code["A 2"].assignment == []
    assert rows_by_code["A 2"].table_choice == "Full Table"


def test_get_assignment_csv_returns_404_when_market_missing(monkeypatch):
    monkeypatch.setattr(MarketsApi.markets_collection, "find_one", lambda query: None)

    result, status = MarketsApi.get_assignment_csv("missing-market", "viewer@example.com")

    assert status == 404
    assert result["error"] == "Market not found"


def test_get_assignment_csv_returns_403_when_user_cannot_view(monkeypatch):
    monkeypatch.setattr(
        MarketsApi.markets_collection,
        "find_one",
        lambda query: _sample_market_doc_with_setup(),
    )
    monkeypatch.setattr(MarketsApi.PermissionsApi, "user_has_permission", lambda *args, **kwargs: False)

    result, status = MarketsApi.get_assignment_csv("market-123", "viewer@example.com")

    assert status == 403
    assert result["error"] == Actions.refusal_sentence(Actions.EXPORT_CSV)


def test_get_assignment_csv_returns_400_when_setup_missing(monkeypatch):
    monkeypatch.setattr(MarketsApi.markets_collection, "find_one", lambda query: _sample_market_doc())
    monkeypatch.setattr(MarketsApi.PermissionsApi, "user_has_permission", lambda *args, **kwargs: True)

    result, status = MarketsApi.get_assignment_csv("market-123", "viewer@example.com")

    assert status == 400
    assert result["error"] == "Market has no setup configured"


def test_get_assignment_csv_returns_csv_string(monkeypatch):
    monkeypatch.setattr(
        MarketsApi.markets_collection,
        "find_one",
        lambda query: _sample_market_doc_with_setup(),
    )
    monkeypatch.setattr(MarketsApi.PermissionsApi, "user_has_permission", lambda *args, **kwargs: True)
    monkeypatch.setattr(
        MarketsApi,
        "assign_market",
        lambda market, vendors=None: SimpleNamespace(model_dump=lambda: {}),
    )
    monkeypatch.setattr(
        MarketsApi,
        "market_csv_to_string",
        lambda market_dict, vendor_names, full_names, not_approved: (
            "Name,Full name,Email,Day 1\nAna,Ana Rivera,vendor@example.com,A1 - Full Table\n"
        ),
    )
    monkeypatch.setattr(MarketsApi, "not_approved_vendors", lambda *_args: [])

    result, status = MarketsApi.get_assignment_csv("market-123", "viewer@example.com")

    assert status == 200
    assert result["filename"] == "Test_Market_assigned.csv"
    assert result["csv_content"].startswith("Name,Full name,Email,Day 1")
    assert "vendor@example.com" in result["csv_content"]
    assert result["market_id"] == "market-123"


def test_market_csv_filename_sanitizes_unsafe_characters():
    assert MarketsApi._market_csv_filename("My / Weird * Market", "market-id") == "My_Weird_Market_assigned.csv"
    assert MarketsApi._market_csv_filename(None, "market-id") == "market-id_assigned.csv"
    assert MarketsApi._market_csv_filename("", "market-id") == "market-id_assigned.csv"
    assert MarketsApi._market_csv_filename("Fall 2025", "abc") == "Fall_2025_assigned.csv"


def test_derive_market_table_rows_builds_half_table_assignments():
    assigned_market = SimpleNamespace(
        setup_object=SimpleNamespace(
            market_dates=[SimpleNamespace(date="2026-01-01")],
            sections=[
                SimpleNamespace(
                    name="A",
                    count=1,
                    location=SimpleNamespace(name="Main Hall"),
                    tier=SimpleNamespace(name="Gold"),
                )
            ],
        ),
        assignment_object=SimpleNamespace(
            vendor_assignments=[
                SimpleNamespace(
                    email="left@example.com",
                    date="2026-01-01",
                    table_code="A 1",
                    table_choice="Half Table (Left)",
                    section="A",
                    tier="Gold",
                    location="Main Hall",
                ),
                SimpleNamespace(
                    email="right@example.com",
                    date="2026-01-01",
                    table_code="A 1",
                    table_choice="Half Table (Right)",
                    section="A",
                    tier="Gold",
                    location="Main Hall",
                ),
            ]
        ),
    )

    rows = MarketsApi.derive_market_table_rows(assigned_market)

    assert len(rows) == 1
    assert rows[0].assignment == ["left@example.com", "right@example.com"]
    assert rows[0].table_choice == "Half Table"


def _a_fresh_draft(monkeypatch):
    """A market as the create dialog leaves it: a name and an organization, no plan (E30/F01/S01)."""
    monkeypatch.setattr(MarketsApi.markets_collection, "find_one", lambda query: _sample_market_doc())
    monkeypatch.setattr(MarketsApi.PermissionsApi, "user_has_permission", lambda *args, **kwargs: True)
    monkeypatch.setattr(MarketsApi, "vendors_to_show", lambda _market: [])
    monkeypatch.setattr(MarketsApi.ApplicationsApi, "vendor_names_for_market", lambda _id: {})


def test_a_market_with_no_plan_has_no_tables_rather_than_an_error(monkeypatch):
    _a_fresh_draft(monkeypatch)

    result, status = MarketsApi.get_market_tables("market-123", "viewer@example.com")

    assert status == 200
    assert result["rows"] == []


def test_a_market_with_no_plan_has_empty_statistics_rather_than_an_error(monkeypatch):
    _a_fresh_draft(monkeypatch)

    result, status = MarketsApi.get_assignment_statistics("market-123", "viewer@example.com")

    assert status == 200
    assert result["totalVendors"] == 0
    assert result["totalTables"] == 0
    assert result["unassignedTables"] == {}
    assert result["satisfactionScore"] is None
