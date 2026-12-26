import os
import sys
from types import SimpleNamespace

import pytest
from conftest import COMPLETE_PLAN, REVIEW_SETUP_DECIDED, sessions_load_through_get_user
from conftest import FakeMarketsCollection as SharedFakeMarketsCollection

from conftest import skip_without_real_dependencies

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

skip_without_real_dependencies()

import app as app_module
import api.markets as MarketsApi
import api.users as UsersApi
import guards
import market_write as MarketWrite


OWNER_EMAIL = "owner@example.com"
OWNER_ID = "user-1"


def response_ok(response):
    assert response.status_code == 200, response.get_json()
    return True


def _market_doc(phase="draft", fields=None, is_draft=True, plan=COMPLETE_PLAN, intake="form"):
    doc = {
        "id": "market-1",
        "name": "Test Market",
        "creationDate": "2026-01-01",
        "roles": {OWNER_ID: "owner"},
        "modificationList": [],
        "assignmentObject": {},
        "isDraft": is_draft,
        "applicationForm": {"fields": fields if fields is not None else []},
        "setupObject": plan,
        "intakeMode": intake,
        **REVIEW_SETUP_DECIDED,
    }
    if phase is not None:
        doc["phase"] = phase
    return doc


class FakeMarketsCollection(SharedFakeMarketsCollection):
    def __init__(self, doc):
        super().__init__(doc)
        self.updates = []

    def find_one_and_update(self, query, update, **kwargs):
        self.updates.append((query, update))
        return super().find_one_and_update(query, update, **kwargs)


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(app_module.login_manager, "session_protection", None)
    sessions_load_through_get_user(monkeypatch)
    monkeypatch.setattr(
        UsersApi, "get_user",
        lambda email: SimpleNamespace(
            id=OWNER_ID, email=email, is_active=True, is_authenticated=True,
            is_anonymous=False, get_id=lambda e=email: e,
        ) if email == OWNER_EMAIL else None,
    )
    client = app_module.app.test_client()
    with client.session_transaction() as session:
        session["_user_id"] = OWNER_EMAIL
        session["_fresh"] = True
    return client


@pytest.fixture
def markets(monkeypatch):
    def _install(doc):
        collection = FakeMarketsCollection(doc)
        monkeypatch.setattr(MarketsApi, "markets_collection", collection)
        monkeypatch.setattr(MarketWrite, "markets_collection", collection)
        return collection
    return _install


def _post(client, body, email=OWNER_EMAIL):
    if email != OWNER_EMAIL:
        with client.session_transaction() as session:
            session["_user_id"] = email
            session["_fresh"] = True
    return client.post("/markets/market-1/transition", json=body)


def _spy_on_the_conflict(monkeypatch):
    raised = []
    take_move = MarketsApi.take_move

    def spying(*args, **kwargs):
        try:
            return take_move(*args, **kwargs)
        except MarketsApi.PhaseChangedUnderRequest as changed:
            raised.append(changed)
            raise
    monkeypatch.setattr(MarketsApi, "take_move", spying)
    return raised


class TestTransitionSuccess:
    def test_draft_to_applications_when_form_has_fields(self, client, markets):
        collection = markets(_market_doc(fields=[{"key": "name", "label": "Name", "type": "text"}]))

        response = _post(client, {"toPhase": "applications"})

        assert response.status_code == 200
        assert response.get_json() == {"phase": "applications"}
        assert collection.doc["phase"] == "applications"

    def test_the_move_is_recorded_with_who_made_it_in_the_same_update(self, client, markets):
        collection = markets(_market_doc(fields=[{"key": "name", "label": "Name", "type": "text"}]))

        assert response_ok(_post(client, {"toPhase": "applications"}))

        [(_, update)] = collection.updates
        entered = update["$push"]["phaseHistory"]["$each"][-1]
        assert entered["phase"] == "applications"
        assert entered["by"] == OWNER_EMAIL
        assert update["$set"]["phase"] == "applications"

    def test_opening_applications_stamps_the_form_in_the_same_update(self, client, markets):
        collection = markets(_market_doc(fields=[{"key": "name", "label": "Name", "type": "text"}]))

        assert response_ok(_post(client, {"toPhase": "applications"}))
        assert collection.doc["phase"] == "applications"
        assert collection.doc["applicationForm"]["publishedAt"]
        assert collection.doc["applicationForm"]["fields"][0]["key"] == "name"

    def test_returning_to_draft_clears_the_stamp(self, client, markets):
        collection = markets(
            _market_doc(phase="applications", is_draft=False, fields=[])
        )
        collection.doc["applicationForm"]["publishedAt"] = "2026-09-01T00:00:00+00:00"

        assert response_ok(_post(client, {"toPhase": "draft"}))
        assert collection.doc["applicationForm"]["publishedAt"] is None

    def test_publishing_straight_from_draft_does_not_stamp(self, client, markets):
        collection = markets(_market_doc())

        assert response_ok(_post(client, {"toPhase": "archived"}))
        assert collection.doc["phase"] == "archived"
        assert collection.doc["applicationForm"].get("publishedAt") is None

    def test_accepts_snake_case_body(self, client, markets):
        markets(_market_doc(phase="applications"))

        response = _post(client, {"to_phase": "archived"})

        assert response.status_code == 200

    def test_unguarded_transition_needs_no_preconditions(self, client, markets):
        markets(_market_doc(phase="applications"))

        response = _post(client, {"toPhase": "archived"})

        assert response.status_code == 200
        assert response.get_json() == {"phase": "archived"}

    def test_guards_receive_the_database_handle(self, client, markets, monkeypatch):
        markets(_market_doc(fields=[{"key": "name", "label": "Name", "type": "text"}]))
        seen = []

        class RecordingGuard:
            id = "recording"
            description = "Records the db handle it was evaluated with"

            def evaluate(self, market, db):
                seen.append(db)
                return guards.PreconditionResult(id=self.id, passed=True, message="")

        monkeypatch.setitem(
            guards.TRANSITION_GUARDS, ("draft", "applications"), [RecordingGuard()]
        )

        response = _post(client, {"toPhase": "applications"})

        assert response.status_code == 200
        assert seen == [MarketsApi.db]

    def test_market_predating_the_phase_migration_can_still_publish(self, client, markets):
        collection = markets(_market_doc(
            phase=None,
            is_draft=True,
            fields=[{"key": "name", "label": "Name", "type": "text"}],
        ))

        response = _post(client, {"toPhase": "applications"})

        assert response.status_code == 200
        assert response.get_json() == {"phase": "applications"}
        assert collection.doc["phase"] == "applications"
        assert collection.updates[0][0] == {"id": "market-1", "deleting": {"$exists": False},
                                            "phase": {"$exists": False},
                                            "formRevision": {"$exists": False},
                                            "planRevision": {"$exists": False}}

    def test_draft_to_archived_publishes_without_form(self, client, markets):
        collection = markets(_market_doc(fields=[]))

        response = _post(client, {"toPhase": "archived"})

        assert response.status_code == 200
        assert response.get_json() == {"phase": "archived"}
        assert collection.doc["phase"] == "archived"
        assert collection.doc["isDraft"] is False

    def test_draft_to_archived_sets_is_draft_to_false(self, client, markets):
        collection = markets(_market_doc())

        response = _post(client, {"toPhase": "archived"})

        assert response.status_code == 200
        assert collection.doc["isDraft"] is False


class TestTransitionBlocked:
    def test_empty_form_blocks_publish_with_camel_case_payload(self, client, markets):
        collection = markets(_market_doc(fields=[], plan=None))

        response = _post(client, {"toPhase": "applications"})

        assert response.status_code == 409
        body = response.get_json()
        assert body["error"] == "preconditions_not_met"
        assert body["currentPhase"] == "draft"
        assert body["targetPhase"] == "applications"

        blocker = next(b for b in body["blockers"] if b["id"] == "form_has_fields")
        assert blocker["passed"] is False
        assert blocker["message"]
        assert "resolutionLink" in blocker
        assert "resolution_link" not in blocker
        assert blocker["resolutionLink"] is None
        assert blocker["resolutionLabel"] is None
        assert blocker["resolutionAction"] is None

        dates = next(b for b in body["blockers"] if b["id"] == "setup_has_dates")
        assert dates["resolutionLink"] == "setup"
        assert dates["resolutionAction"] == "change-setup"

        assert collection.doc["phase"] == "draft"

    def test_phase_changed_underneath_returns_conflict(self, client, markets):
        collection = markets(_market_doc(fields=[{"key": "name", "label": "Name", "type": "text"}]))

        original_write = collection.find_one_and_update

        def racing_write(filter_query, update, **kwargs):
            collection.doc["phase"] = "archived"
            return original_write(filter_query, update, **kwargs)

        collection.find_one_and_update = racing_write

        response = _post(client, {"toPhase": "applications"})

        assert response.status_code == 409
        body = response.get_json()
        assert body["error"] == "phase_changed"
        assert body["currentPhase"] == "archived"
        assert body["blockers"][0]["id"] == "phase_changed"
        assert body["blockers"][0]["passed"] is False

    def test_the_conflict_raised_carries_the_answer_the_route_gives(
        self, client, markets, monkeypatch,
    ):
        raised = _spy_on_the_conflict(monkeypatch)
        collection = markets(_market_doc(fields=[{"key": "name", "label": "Name", "type": "text"}]))
        original_write = collection.find_one_and_update

        def racing_write(filter_query, update, **kwargs):
            collection.doc["phase"] = "archived"
            return original_write(filter_query, update, **kwargs)
        collection.find_one_and_update = racing_write

        response = _post(client, {"toPhase": "applications"})

        assert response.status_code == raised[0].status == 409
        assert response.get_json() == raised[0].body()

    def test_market_deleted_underneath_returns_not_found(self, client, markets):
        collection = markets(_market_doc(fields=[{"key": "name", "label": "Name", "type": "text"}]))

        original_write = collection.find_one_and_update

        def deleting_write(filter_query, update, **kwargs):
            collection.doc = {}
            return original_write(filter_query, update, **kwargs)

        collection.find_one_and_update = deleting_write

        response = _post(client, {"toPhase": "applications"})

        assert response.status_code == 404
        assert response.get_json()["error"] == "Market not found"


class TestTransitionRejected:
    def test_body_that_is_not_json_is_400(self, client, markets):
        markets(_market_doc())

        response = client.post(
            "/markets/market-1/transition",
            data="toPhase=applications",
            content_type="text/plain",
        )

        assert response.status_code == 400
        assert response.get_json()["error"] == "No data provided"

    def test_transition_not_in_registry_is_400(self, client, markets):
        markets(_market_doc(phase="draft"))

        response = _post(client, {"toPhase": "assignment"})

        assert response.status_code == 400
        assert "not available" in response.get_json()["error"]

    def test_published_market_predating_the_migration_is_archived(self, client, markets):
        collection = markets(_market_doc(
            phase=None,
            is_draft=False,
            fields=[{"key": "name", "label": "Name", "type": "text"}],
        ))

        response = _post(client, {"toPhase": "applications"})

        assert response.status_code == 400
        assert "'archived'" in response.get_json()["error"]
        assert collection.updates == []

    def test_unknown_phase_is_400(self, client, markets):
        markets(_market_doc())

        response = _post(client, {"toPhase": "not_a_phase"})

        assert response.status_code == 400
        assert "Unknown phase" in response.get_json()["error"]

    def test_missing_to_phase_is_400(self, client, markets):
        markets(_market_doc())

        response = _post(client, {"foo": "bar"})

        assert response.status_code == 400

    def test_market_not_found_is_404(self, client, markets):
        collection = markets(_market_doc())
        collection.doc["id"] = "other-market"

        response = _post(client, {"toPhase": "applications"})

        assert response.status_code == 404

    def test_non_member_is_403(self, client, markets, monkeypatch):
        markets(_market_doc(fields=[{"key": "name", "label": "Name", "type": "text"}]))
        monkeypatch.setattr(
            UsersApi, "get_user",
            lambda email: SimpleNamespace(
                id="stranger", email=email, is_active=True, is_authenticated=True,
                is_anonymous=False, get_id=lambda e=email: e,
            ),
        )

        response = _post(client, {"toPhase": "applications"}, email="stranger@example.com")

        assert response.status_code == 403


class TestTheGoogleFormPath:
    @pytest.fixture
    def imported(self, monkeypatch):
        import api.applications as ApplicationsApi

        def _set(n):
            monkeypatch.setattr(ApplicationsApi, "count_applications_for_market", lambda _id: n)
        return _set

    def test_nothing_moves_while_nothing_has_been_imported(self, client, markets, imported):
        imported(0)
        collection = markets(_market_doc(
            fields=[{"key": "name", "label": "Name", "type": "text"}], intake="csv",
        ))

        response = _post(client, {"toPhase": "applications"})

        assert response.status_code == 409
        [blocker] = response.get_json()["blockers"]
        assert blocker["id"] == "responses_imported"
        assert blocker["resolutionLink"] == "import"
        assert collection.doc["phase"] == "draft"
        assert collection.updates == []

    def test_a_draft_holding_imported_responses_may_enter_review(self, client, markets, imported):
        imported(2)
        collection = markets(_market_doc(
            fields=[{"key": "name", "label": "Name", "type": "text"}], intake="csv",
        ))

        assert response_ok(_post(client, {"toPhase": "applications"}))
        assert collection.doc["phase"] == "applications"
