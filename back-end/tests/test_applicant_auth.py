import json
import threading
from datetime import datetime, timedelta, timezone

import pytest
import time
from types import SimpleNamespace

import sign_in_limits
from conftest import mongo_matches, mongo_project, reject_malformed_update
from market_documents import market_name_slug


class FakeMarketsCollection:
    def __init__(self, docs=None):
        self.docs = list(docs) if docs else []

    def find(self, query=None, projection=None):
        return iter([mongo_project(dict(doc), projection)
                     for doc in self.docs if mongo_matches(doc, query or {})])


class FakeApplicationsCollection:
    def __init__(self, apps=None):
        self.apps = list(apps) if apps else []

    def find_one(self, query=None):
        for doc in self.apps:
            if all(doc.get(k) == v for k, v in (query or {}).items()):
                return dict(doc)
        return None

    def count_documents(self, query=None):
        return sum(1 for doc in self.apps
                   if all(doc.get(k) == v for k, v in (query or {}).items()))

    def find_one_and_update(self, query=None, update=None, upsert=False,
                            return_document=None):
        raise NotImplementedError("Not needed for applicant auth tests")

    def create_index(self, *_args, **_kwargs):
        return "fake-index"


class FakeChallengesCollection:
    def __init__(self):
        self.docs = {}
        self.indexes = []
        self._lock = threading.Lock()

    def create_index(self, keys, **kwargs):
        self.indexes.append((keys, kwargs))
        return "fake-index"

    def _write(self, query, update, upsert):
        reject_malformed_update(update)
        key = next((k for k, doc in self.docs.items() if mongo_matches(doc, query)), None)
        inserting = key is None
        if inserting:
            if not upsert:
                return None
            key = (query.get("market_id"), query.get("email"))
            self.docs[key] = {"market_id": key[0], "email": key[1]}
        doc = self.docs[key]
        before = dict(doc)
        doc.update(update.get("$set", {}))
        if inserting:
            doc.update(update.get("$setOnInsert", {}))
        for field, amount in update.get("$inc", {}).items():
            doc[field] = doc.get(field, 0) + amount
        return before, dict(doc)

    def update_one(self, query, update, upsert=False):
        with self._lock:
            written = self._write(query, update, upsert)
        matched = 0 if written is None else 1
        return SimpleNamespace(matched_count=matched, modified_count=matched, upserted_id=None)

    def find_one_and_update(self, query, update, upsert=False, return_document=False):
        with self._lock:
            written = self._write(query, update, upsert)
        if written is None:
            return None
        before, after = written
        return after if return_document else before

    def find_one(self, query=None):
        for doc in self.docs.values():
            if mongo_matches(doc, query or {}):
                return dict(doc)
        return None


class FakeDatabase:
    def __init__(self, markets=None, applications=None):
        self._markets = FakeMarketsCollection(markets)
        self._applications = FakeApplicationsCollection(applications)
        self._challenges = FakeChallengesCollection()

    def __getitem__(self, name):
        if name == "markets":
            return self._markets
        if name == "applications":
            return self._applications
        if name == "applicant_login_challenges":
            return self._challenges
        raise KeyError(f"Unexpected collection: {name}")

    @property
    def markets(self):
        return self._markets

    @property
    def applications(self):
        return self._applications

    @property
    def challenges(self):
        return self._challenges


def _published_market_doc(market_id="test-market-1", name="Test Market",
                          phase="applications", intake_mode="form"):
    slug = market_name_slug(name)
    return {
        "id": market_id,
        "name": name,
        "phase": phase,
        "isDraft": phase == "draft",
        "slug": slug,
        "intakeMode": intake_mode,
    }


def _application_doc(market_id="test-market-1",
                     email="applicant@example.com"):
    return {
        "id": "app-test-1",
        "market_id": market_id,
        "applicant_email": email,
        "application_type": "main",
    }


@pytest.fixture
def test_db():
    return FakeDatabase(
        markets=[_published_market_doc()],
        applications=[_application_doc()],
    )


@pytest.fixture
def applicant_auth_module(test_db, monkeypatch):
    import api.applicant_auth as mod
    import api.applications as ApplicationsApi
    monkeypatch.setattr(mod, "db", test_db)
    monkeypatch.setattr(mod, "challenges_collection", test_db["applicant_login_challenges"])
    monkeypatch.setattr(ApplicationsApi, "applications_collection", test_db["applications"])
    monkeypatch.setattr(mod, "_send_code_email", lambda *a, **kw: True)
    return mod


class TestRequestCodeIndistinguishable:
    def test_known_and_unknown_email_produce_identical_responses(
        self, applicant_auth_module, monkeypatch
    ):
        from flask import Flask
        app = Flask(__name__)

        with app.test_request_context(
            "/public/markets/test-market/request-code",
            method="POST",
            json={"email": "applicant@example.com", "captcha_token": "test-human-check"},
        ):
            result_known = applicant_auth_module.request_login_code("test-market")
        body_known, status_known = result_known

        with app.test_request_context(
            "/public/markets/test-market/request-code",
            method="POST",
            json={"email": "unknown@example.com", "captcha_token": "test-human-check"},
        ):
            result_unknown = applicant_auth_module.request_login_code("test-market")
        body_unknown, status_unknown = result_unknown

        assert status_known == status_unknown == 200
        assert body_known.get_json() == body_unknown.get_json(), (
            f"Responses differ:\n  known:   {body_known.get_json()}\n  unknown: {body_unknown.get_json()}"
        )

    def test_nonexistent_market_produces_same_response(
        self, applicant_auth_module, monkeypatch
    ):
        from flask import Flask
        app = Flask(__name__)

        with app.test_request_context(
            "/public/markets/no-such-market/request-code",
            method="POST",
            json={"email": "someone@example.com", "captcha_token": "test-human-check"},
        ):
            result = applicant_auth_module.request_login_code("no-such-market")
        body, status = result

        assert status == 200
        assert body.get_json() == {
            "message": "We've sent a code to this address."
        }

    def test_missing_email_produces_same_response(
        self, applicant_auth_module, monkeypatch
    ):
        from flask import Flask
        app = Flask(__name__)

        with app.test_request_context(
            "/public/markets/test-market/request-code",
            method="POST",
            json={"captcha_token": "test-human-check"},
        ):
            result = applicant_auth_module.request_login_code("test-market")
        body, status = result

        assert status == 200
        assert body.get_json() == {
            "message": "We've sent a code to this address."
        }

    def test_invalid_email_produces_same_response(
        self, applicant_auth_module, monkeypatch
    ):
        from flask import Flask
        app = Flask(__name__)

        with app.test_request_context(
            "/public/markets/test-market/request-code",
            method="POST",
            json={"email": "not-an-email", "captcha_token": "test-human-check"},
        ):
            result = applicant_auth_module.request_login_code("test-market")
        body, status = result

        assert status == 200
        assert body.get_json() == {
            "message": "We've sent a code to this address."
        }


RETRY_BODY = {
    "message": "That code isn't right. Check you typed the newest code and try again.",
    "codeState": "retry",
}
SPENT_BODY = {
    "message": "That code no longer works. Send yourself a new code.",
    "codeState": "spent",
}
APPLICANT = "applicant@example.com"
KNOWN_CODE = "246810"


def _post(handler, path, payload):
    from flask import Flask

    with Flask(__name__).test_request_context(path, method="POST", json=payload):
        return handler()


def _request_code(mod, email=APPLICANT, slug="test-market"):
    return _post(lambda: mod.request_login_code(slug),
                 f"/public/markets/{slug}/applicant-login/request-code",
                 {"email": email, "captcha_token": "test-human-check"})


def _verify(mod, code, email=APPLICANT, slug="test-market"):
    payload = {"email": email, "code": code}
    return _post(lambda: mod.verify_login_code(slug),
                 f"/public/markets/{slug}/applicant-login/verify-code", payload)


def _answer(result):
    body, status = result
    return status, body.get_data()


@pytest.fixture
def known_code(applicant_auth_module, monkeypatch):
    monkeypatch.setattr(applicant_auth_module, "_generate_code", lambda: KNOWN_CODE)
    return KNOWN_CODE


class TestACodeTakesFiveTries:
    def test_a_wrong_code_says_so_and_the_right_one_then_signs_in(
        self, applicant_auth_module, known_code
    ):
        _request_code(applicant_auth_module)

        body, status = _verify(applicant_auth_module, "000000")
        assert (status, body.get_json()) == (401, RETRY_BODY)

        body, status = _verify(applicant_auth_module, known_code)
        assert status == 200
        assert body.get_json()["success"] is True

    def test_four_wrong_tries_answer_retry_and_the_fifth_spent(
        self, applicant_auth_module, known_code
    ):
        _request_code(applicant_auth_module)

        for wrong in ("000001", "000002", "000003", "000004"):
            body, status = _verify(applicant_auth_module, wrong)
            assert (status, body.get_json()) == (401, RETRY_BODY)
        body, status = _verify(applicant_auth_module, "000005")
        assert (status, body.get_json()) == (401, SPENT_BODY)

    def test_the_right_code_after_the_fifth_wrong_try_is_refused(
        self, applicant_auth_module, test_db, known_code
    ):
        _request_code(applicant_auth_module)
        for wrong in ("000001", "000002", "000003", "000004", "000005"):
            _verify(applicant_auth_module, wrong)

        body, status = _verify(applicant_auth_module, known_code)

        assert (status, body.get_json()) == (401, SPENT_BODY)
        challenge = test_db.challenges.find_one({"email": APPLICANT})
        assert challenge["consumed"] is True
        assert challenge["attempts"] == 5

    def test_the_right_code_on_the_fifth_try_signs_in(self, applicant_auth_module, known_code):
        _request_code(applicant_auth_module)
        for wrong in ("000001", "000002", "000003", "000004"):
            _verify(applicant_auth_module, wrong)

        assert _verify(applicant_auth_module, known_code)[1] == 200

    def test_a_right_code_signs_in_once(self, applicant_auth_module, known_code):
        _request_code(applicant_auth_module)
        assert _verify(applicant_auth_module, known_code)[1] == 200

        body, status = _verify(applicant_auth_module, known_code)

        assert (status, body.get_json()) == (401, SPENT_BODY)

    def test_a_right_code_sent_twice_at_once_signs_in_once(
        self, applicant_auth_module, known_code, monkeypatch
    ):
        _request_code(applicant_auth_module)
        both_compared = threading.Barrier(2, timeout=5)
        verify_code = applicant_auth_module._verify_code

        def compare_then_wait(stored, candidate):
            matched = verify_code(stored, candidate)
            both_compared.wait()
            return matched

        monkeypatch.setattr(applicant_auth_module, "_verify_code", compare_then_wait)
        statuses = []

        def sign_in():
            statuses.append(_verify(applicant_auth_module, known_code)[1])

        threads = [threading.Thread(target=sign_in) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        assert sorted(statuses) == [200, 401]

    def test_an_expired_code_is_spent(self, applicant_auth_module, test_db, known_code):
        _request_code(applicant_auth_module)
        test_db.challenges.update_one(
            {"email": APPLICANT},
            {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(seconds=1)}},
        )

        body, status = _verify(applicant_auth_module, known_code)

        assert (status, body.get_json()) == (401, SPENT_BODY)

    def test_a_code_lasts_ten_minutes(self, applicant_auth_module, test_db):
        before = datetime.now(timezone.utc)
        _request_code(applicant_auth_module)

        expires_at = test_db.challenges.find_one({"email": APPLICANT})["expires_at"]

        assert expires_at - before >= timedelta(minutes=10)
        assert expires_at - before < timedelta(minutes=10, seconds=5)

    def test_the_challenge_counts_its_tries_and_numbers_its_codes(
        self, applicant_auth_module, test_db
    ):
        _request_code(applicant_auth_module)
        first = test_db.challenges.find_one({"email": APPLICANT})
        _verify(applicant_auth_module, "000000")
        _verify(applicant_auth_module, "000001")
        tried = test_db.challenges.find_one({"email": APPLICANT})
        _request_code(applicant_auth_module)
        second = test_db.challenges.find_one({"email": APPLICANT})

        assert (first["attempts"], first["sequence"]) == (0, 1)
        assert tried["attempts"] == 2
        assert (second["attempts"], second["sequence"], second["consumed"]) == (0, 2, False)

    def test_a_new_code_ends_the_old_one(self, applicant_auth_module, monkeypatch):
        codes = iter(["111111", "222222"])
        monkeypatch.setattr(applicant_auth_module, "_generate_code", lambda: next(codes))
        _request_code(applicant_auth_module)
        _request_code(applicant_auth_module)

        body, status = _verify(applicant_auth_module, "111111")
        assert (status, body.get_json()) == (401, RETRY_BODY)
        assert _verify(applicant_auth_module, "222222")[1] == 200

    def test_a_used_up_code_is_followed_by_a_new_one_that_signs_in(
        self, applicant_auth_module, monkeypatch
    ):
        codes = iter(["111111", "222222"])
        monkeypatch.setattr(applicant_auth_module, "_generate_code", lambda: next(codes))
        _request_code(applicant_auth_module)
        for wrong in ("000001", "000002", "000003", "000004", "000005"):
            _verify(applicant_auth_module, wrong)

        _request_code(applicant_auth_module)

        assert _verify(applicant_auth_module, "222222")[1] == 200


class TestVerifyCodeIndistinguishable:
    def test_every_way_a_code_cannot_pass_answers_the_same_bytes(
        self, applicant_auth_module, test_db, known_code, monkeypatch
    ):
        answers = {}

        _request_code(applicant_auth_module, email="tried@example.com")
        for wrong in ("000001", "000002", "000003", "000004"):
            _verify(applicant_auth_module, wrong, email="tried@example.com")
        answers["fifth wrong try"] = _answer(
            _verify(applicant_auth_module, "000005", email="tried@example.com"))

        _request_code(applicant_auth_module, email="late@example.com")
        test_db.challenges.update_one(
            {"email": "late@example.com"},
            {"$set": {"expires_at": datetime.now(timezone.utc) - timedelta(seconds=1)}},
        )
        answers["expired"] = _answer(
            _verify(applicant_auth_module, known_code, email="late@example.com"))

        _request_code(applicant_auth_module, email="used@example.com")
        _verify(applicant_auth_module, known_code, email="used@example.com")
        answers["consumed"] = _answer(
            _verify(applicant_auth_module, known_code, email="used@example.com"))

        answers["never asked"] = _answer(
            _verify(applicant_auth_module, known_code, email="stranger@example.com"))
        answers["no address"] = _answer(_post(
            lambda: applicant_auth_module.verify_login_code("test-market"),
            "/public/markets/test-market/applicant-login/verify-code", {"code": known_code}))
        answers["no code"] = _answer(_post(
            lambda: applicant_auth_module.verify_login_code("test-market"),
            "/public/markets/test-market/applicant-login/verify-code", {"email": APPLICANT}))
        answers["a code that is not a string"] = _answer(_post(
            lambda: applicant_auth_module.verify_login_code("test-market"),
            "/public/markets/test-market/applicant-login/verify-code",
            {"email": APPLICANT, "code": {"$ne": ""}}))
        answers["unknown market"] = _answer(
            _verify(applicant_auth_module, known_code, slug="no-such-market"))

        draft = _published_market_doc("draft-market", "Draft Market", phase="draft")
        test_db.markets.docs.append(draft)
        answers["draft market"] = _answer(
            _verify(applicant_auth_module, known_code, slug=draft["slug"]))
        imported = _published_market_doc("csv-market", "Imported Market", intake_mode="csv")
        test_db.markets.docs.append(imported)
        answers["market that imports its vendors, before its results"] = _answer(
            _verify(applicant_auth_module, known_code, slug=imported["slug"]))

        for case, (status, body) in answers.items():
            assert (status, json.loads(body)) == (401, SPENT_BODY), case
        assert len(set(answers.values())) == 1, answers

    def test_a_retry_reads_alike_for_an_applicant_and_a_stranger(self, applicant_auth_module):
        _request_code(applicant_auth_module, email=APPLICANT)
        _request_code(applicant_auth_module, email="stranger@example.com")

        applicant = _answer(_verify(applicant_auth_module, "000000", email=APPLICANT))
        stranger = _answer(_verify(applicant_auth_module, "000000", email="stranger@example.com"))

        assert applicant == stranger
        assert json.loads(applicant[1]) == RETRY_BODY

    def test_the_answer_to_asking_for_a_code_never_carries_its_number(
        self, applicant_auth_module
    ):
        first = _answer(_request_code(applicant_auth_module))
        second = _answer(_request_code(applicant_auth_module))
        stranger = _answer(_request_code(applicant_auth_module, email="stranger@example.com"))

        assert first == second == stranger


class TestCrossMarketIsolation:
    def test_code_for_market_a_fails_on_market_b(
        self, applicant_auth_module, monkeypatch
    ):
        from flask import Flask
        app = Flask(__name__)

        db = FakeDatabase(
            markets=[
                _published_market_doc("market-a", "Market A"),
                _published_market_doc("market-b", "Market B"),
            ],
            applications=[
                _application_doc("market-a", "applicant@example.com"),
                _application_doc("market-b", "applicant@example.com"),
            ],
        )

        import api.applicant_auth as mod
        monkeypatch.setattr(mod, "db", db)
        monkeypatch.setattr(mod, "challenges_collection", db["applicant_login_challenges"])
        monkeypatch.setattr(mod, "_send_code_email", lambda *a, **kw: True)

        slug_a = market_name_slug("Market A")
        with app.test_request_context(
            f"/public/markets/{slug_a}/request-code",
            method="POST",
            json={"email": "applicant@example.com", "captcha_token": "test-human-check"},
        ):
            mod.request_login_code(slug_a)

        challenge_a = db.challenges.find_one(
            {"market_id": "market-a", "email": "applicant@example.com"}
        )
        assert challenge_a is not None

        challenge_b_before = db.challenges.find_one(
            {"market_id": "market-b", "email": "applicant@example.com"}
        )
        assert challenge_b_before is None, (
            "Challenge for Market B should not exist - only Market A was requested"
        )

        slug_b = market_name_slug("Market B")
        with app.test_request_context(
            f"/public/markets/{slug_b}/verify-code",
            method="POST",
            json={"email": "applicant@example.com", "code": "123456"},
        ):
            r = mod.verify_login_code(slug_b)
        assert r[1] == 401, (
            f"Code for Market A should not authenticate against Market B, got {r}"
        )


class TestD9LockPreservation:
    def test_requesting_code_does_not_create_application(
        self, applicant_auth_module, test_db, monkeypatch
    ):
        from flask import Flask
        app = Flask(__name__)

        assert test_db.applications.count_documents({}) == 1, (
            "Test setup should have exactly one application"
        )

        with app.test_request_context(
            "/public/markets/test-market/request-code",
            method="POST",
            json={"email": "complete-stranger@example.com", "captcha_token": "test-human-check"},
        ):
            applicant_auth_module.request_login_code("test-market")

        assert test_db.applications.count_documents({}) == 1, (
            "Requesting a code for a non-applicant must not create an Application document"
        )

    def test_requesting_code_does_not_create_application_for_unknown_market(
        self, applicant_auth_module, test_db, monkeypatch
    ):
        from flask import Flask
        app = Flask(__name__)

        initial_count = test_db.applications.count_documents({})

        with app.test_request_context(
            "/public/markets/no-such-market/request-code",
            method="POST",
            json={"email": "someone@example.com", "captcha_token": "test-human-check"},
        ):
            applicant_auth_module.request_login_code("no-such-market")

        assert test_db.applications.count_documents({}) == initial_count


class TestSuccessfulVerification:
    def test_known_applicant_can_verify_code(self, applicant_auth_module, known_code):
        _request_code(applicant_auth_module)

        body, status = _verify(applicant_auth_module, known_code)

        assert status == 200
        body_json = body.get_json()
        assert body_json["success"] is True
        assert body_json["marketId"] == "test-market-1"
        assert body_json["applicantEmail"] == "applicant@example.com"
        assert "token" in body_json


class TestEdgeCases:
    def test_request_code_overwrites_previous_challenge(
        self, applicant_auth_module, test_db, monkeypatch
    ):
        from flask import Flask
        app = Flask(__name__)

        with app.test_request_context(
            "/public/markets/test-market/request-code",
            method="POST",
            json={"email": "applicant@example.com", "captcha_token": "test-human-check"},
        ):
            applicant_auth_module.request_login_code("test-market")

        first = test_db.challenges.find_one(
            {"market_id": "test-market-1", "email": "applicant@example.com"}
        )
        first_hash = first["code_hash"]
        assert first["consumed"] is False

        with app.test_request_context(
            "/public/markets/test-market/request-code",
            method="POST",
            json={"email": "applicant@example.com", "captcha_token": "test-human-check"},
        ):
            applicant_auth_module.request_login_code("test-market")

        second = test_db.challenges.find_one(
            {"market_id": "test-market-1", "email": "applicant@example.com"}
        )
        assert second["code_hash"] != first_hash, (
            "New request should generate a new code"
        )
        assert second["consumed"] is False, (
            "New challenge should reset consumed flag"
        )

    def test_draft_market_unreachable_by_slug(
        self, applicant_auth_module, monkeypatch
    ):
        from flask import Flask
        app = Flask(__name__)

        db = FakeDatabase(
            markets=[_published_market_doc("draft-market", "Draft Market",
                                            phase="draft")],
        )

        import api.applicant_auth as mod
        monkeypatch.setattr(mod, "db", db)
        monkeypatch.setattr(mod, "challenges_collection",
                            db["applicant_login_challenges"])

        slug = market_name_slug("Draft Market")
        with app.test_request_context(
            f"/public/markets/{slug}/request-code",
            method="POST",
            json={"email": "someone@example.com", "captcha_token": "test-human-check"},
        ):
            result = mod.request_login_code(slug)
        body, status = result

        assert status == 200
        assert body.get_json() == {
            "message": "We've sent a code to this address."
        }

        challenge = db.challenges.find_one(
            {"market_id": "draft-market", "email": "someone@example.com"}
        )
        assert challenge is None


class TestTheCodeIsSentWithinTheRequest:
    def _request(self, applicant_auth_module, email="applicant@example.com"):
        from flask import Flask

        app = Flask(__name__)
        with app.test_request_context(
            "/public/markets/test-market/request-code",
            method="POST",
            json={"email": email, "captcha_token": "test-human-check"},
        ):
            return applicant_auth_module.request_login_code("test-market")

    def test_the_send_is_finished_when_the_response_returns(
        self, applicant_auth_module, test_db, monkeypatch
    ):
        sent = []
        monkeypatch.setattr(
            applicant_auth_module, "_send_code_email", lambda *args: sent.append(args) or True,
        )

        body, status = self._request(applicant_auth_module)

        assert status == 200
        assert len(sent) == 1, "the code was not sent before the response returned"

    def test_a_failed_send_answers_as_a_sent_one_and_is_logged(
        self, applicant_auth_module, test_db, monkeypatch, caplog
    ):
        monkeypatch.setattr(applicant_auth_module, "_send_code_email", lambda *args: True)
        sent_body, sent_status = self._request(applicant_auth_module)

        monkeypatch.setattr(applicant_auth_module, "_send_code_email", lambda *args: False)
        with caplog.at_level("ERROR"):
            failed_body, failed_status = self._request(applicant_auth_module)

        assert (failed_body.get_json(), failed_status) == (sent_body.get_json(), sent_status)
        assert "sign-in code" in caplog.text and "test-market" in caplog.text

    def test_a_send_that_raises_still_answers_alike(
        self, applicant_auth_module, test_db, monkeypatch, caplog
    ):
        def boom(*_args):
            raise RuntimeError("provider down")
        monkeypatch.setattr(applicant_auth_module, "_send_code_email", boom)

        with caplog.at_level("ERROR"):
            body, status = self._request(applicant_auth_module)

        assert status == 200
        assert "provider down" in caplog.text

    def test_an_address_that_has_not_applied_is_sent_its_code(
        self, applicant_auth_module, test_db, monkeypatch
    ):
        from flask import Flask

        call_recorded = []

        def record_send(email, code, market_name, market_id, sequence):
            call_recorded.append(True)

        monkeypatch.setattr(applicant_auth_module, "_send_code_email", record_send)

        app = Flask(__name__)
        with app.test_request_context(
            "/public/markets/test-market/request-code",
            method="POST",
            json={"email": "stranger@example.com", "captcha_token": "test-human-check"},
        ):
            applicant_auth_module.request_login_code("test-market")

        deadline = time.time() + 2
        while not call_recorded and time.time() < deadline:
            time.sleep(0.01)
        assert len(call_recorded) == 1, "the code was not sent to an address with no application"


class TestTheCodeEmail:
    def test_it_links_to_the_markets_vendor_page(self, monkeypatch):
        import resend
        import utils.email as email_mod
        from api import applicant_auth as applicant_auth_module

        sent = []
        monkeypatch.setattr(email_mod, "_email_disabled", lambda: False)
        monkeypatch.setattr(email_mod, "ready_mailer", lambda: True)
        monkeypatch.setattr(applicant_auth_module, "frontend_url", lambda: "https://app.test")
        monkeypatch.setattr(
            resend.Emails, "send", lambda payload: sent.append(payload) or SimpleNamespace(id="m1")
        )

        assert applicant_auth_module._send_code_email(
            "vendor@example.com", "123456", "Harbour Night Market", "harbour-night-market", 1
        )

        for body in (sent[0]["html"], sent[0]["text"]):
            assert "https://app.test/harbour-night-market/vendor\"" in body or (
                "https://app.test/harbour-night-market/vendor\n" in body)
            assert "your page for" in body
            assert "your application" not in body.lower()
            assert "/markets/" not in body

    def test_each_codes_subject_carries_its_own_number_and_never_the_code(self, monkeypatch):
        import resend
        import utils.email as email_mod
        from api import applicant_auth as applicant_auth_module

        sent = []
        monkeypatch.setattr(email_mod, "_email_disabled", lambda: False)
        monkeypatch.setattr(email_mod, "ready_mailer", lambda: True)
        monkeypatch.setattr(applicant_auth_module, "frontend_url", lambda: "https://app.test")
        monkeypatch.setattr(
            resend.Emails, "send", lambda payload: sent.append(payload) or SimpleNamespace(id="m1")
        )

        applicant_auth_module._send_code_email(
            "vendor@example.com", "583920", "Harbour Night Market", "harbour-night-market", 3
        )

        assert sent[0]["subject"] == "Your sign-in code for Harbour Night Market (#3)"
        for body in (sent[0]["html"], sent[0]["text"]):
            assert "Only the newest code works." in body
            assert "10 minutes" in body
            assert "only be used once" not in body

    def test_asking_again_numbers_the_next_email(self, applicant_auth_module, monkeypatch):
        numbers = []
        monkeypatch.setattr(
            applicant_auth_module, "_send_code_email",
            lambda email, code, name, slug, sequence: numbers.append(sequence) or True,
        )

        _request_code(applicant_auth_module)
        _request_code(applicant_auth_module)
        _request_code(applicant_auth_module, email="someone-else@example.com")

        assert numbers == [1, 2, 1]


class TestSignInIsBounded:
    CALLER = "203.0.113.7"

    @pytest.fixture(autouse=True)
    def _clock_in_the_middle_of_a_window(self, monkeypatch):
        import api.applicant_auth as mod

        now = datetime.now(timezone.utc)
        next_hour = (now.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1))
        middle = next_hour + timedelta(minutes=7, seconds=30)
        monkeypatch.setattr(mod, "_limit_clock", lambda: middle)

    def _post(self, handler, path, payload, caller=CALLER):
        from flask import Flask

        app = Flask(__name__)
        with app.test_request_context(
            path, method="POST", json=payload, environ_base={"REMOTE_ADDR": caller},
        ):
            return handler()

    def _request(self, mod, email="applicant@example.com", slug="test-market", caller=CALLER):
        return self._post(
            lambda: mod.request_login_code(slug),
            f"/public/markets/{slug}/applicant-login/request-code",
            {"email": email, "captcha_token": "test-human-check"},
            caller,
        )

    def _verify(self, mod, email="applicant@example.com", code="000000", slug="test-market",
                caller=CALLER):
        return self._post(
            lambda: mod.verify_login_code(slug),
            f"/public/markets/{slug}/applicant-login/verify-code",
            {"email": email, "code": code},
            caller,
        )

    @staticmethod
    def _refused(result):
        body, status = result
        assert status == 429
        assert int(body.headers["Retry-After"]) >= 1
        return body.get_json()

    def test_asking_for_codes_past_the_limit_for_a_caller_and_address_is_refused_and_sends_nothing(
        self, applicant_auth_module, test_db, monkeypatch
    ):
        sent = []
        monkeypatch.setattr(applicant_auth_module, "_send_code_email",
                            lambda *args: sent.append(args) or True)
        allowed = sign_in_limits.REQUEST_CODE_PER_CALLER_AND_ADDRESS.attempts
        for _ in range(allowed):
            assert self._request(applicant_auth_module)[1] == 200
        stored = test_db.challenges.find_one({"email": "applicant@example.com"})

        body = self._refused(self._request(applicant_auth_module))

        assert "Too many sign-in attempts" in body["message"]
        assert len(sent) == allowed
        assert test_db.challenges.find_one({"email": "applicant@example.com"}) == stored
        assert self._request(applicant_auth_module, caller="198.51.100.99")[1] == 200

    def test_asking_for_codes_past_the_hours_limit_for_an_address_is_refused_whoever_asks(
        self, applicant_auth_module, test_db, monkeypatch
    ):
        monkeypatch.setattr(applicant_auth_module, "_limit_clock",
                            lambda: datetime(2026, 11, 9, 12, 0, 0, tzinfo=timezone.utc))
        sent = []
        monkeypatch.setattr(applicant_auth_module, "_send_code_email",
                            lambda *args: sent.append(args) or True)
        allowed = sign_in_limits.REQUEST_CODE_PER_ADDRESS_HOUR.attempts
        for i in range(allowed):
            assert self._request(applicant_auth_module, caller=f"198.51.100.{i}")[1] == 200

        result = self._request(applicant_auth_module, caller="198.51.100.99")
        body = self._refused(result)

        assert body["message"] == "Too many sign-in attempts. Please try again in 60 minutes."
        assert result[0].headers["Retry-After"] == "3600"
        assert len(sent) == allowed

    def test_the_address_is_counted_as_typed_or_not(self, applicant_auth_module):
        allowed = sign_in_limits.REQUEST_CODE_PER_CALLER_AND_ADDRESS.attempts
        for _ in range(allowed):
            self._request(applicant_auth_module, email="Applicant@Example.com ")
        self._refused(self._request(applicant_auth_module))

    def test_a_venues_shared_address_may_ask_for_300_codes_in_15_minutes(self):
        assert sign_in_limits.REQUEST_CODE_PER_CALLER == sign_in_limits.SignInLimit(
            "request-code:caller", attempts=300, window=timedelta(minutes=15),
        )
        assert sign_in_limits.REQUEST_CODE_PER_CALLER_AND_ADDRESS.attempts == 5
        assert sign_in_limits.REQUEST_CODE_PER_ADDRESS_HOUR.attempts == 20

    def test_asking_for_codes_for_many_addresses_from_one_caller_is_refused(
        self, applicant_auth_module, monkeypatch
    ):
        sent = []
        monkeypatch.setattr(applicant_auth_module, "_send_code_email",
                            lambda *args: sent.append(args) or True)
        allowed = sign_in_limits.REQUEST_CODE_PER_CALLER.attempts
        for i in range(allowed):
            assert self._request(applicant_auth_module, email=f"v{i}@example.com")[1] == 200

        self._refused(self._request(applicant_auth_module, email="one-more@example.com"))
        assert len(sent) == allowed

    def test_another_caller_is_not_held_back_by_one_that_was_refused(self, applicant_auth_module):
        for i in range(sign_in_limits.REQUEST_CODE_PER_CALLER.attempts + 1):
            self._request(applicant_auth_module, email=f"v{i}@example.com")
        assert self._request(applicant_auth_module, email="someone@example.com",
                             caller="192.0.2.1")[1] == 200

    def test_a_caller_past_its_limit_is_refused_alike_for_every_address_and_every_slug(
        self, applicant_auth_module
    ):
        for i in range(sign_in_limits.REQUEST_CODE_PER_CALLER.attempts):
            self._request(applicant_auth_module, email=f"v{i}@example.com")

        refusals = [
            self._request(applicant_auth_module, email="applicant@example.com"),
            self._request(applicant_auth_module, email="stranger@example.com"),
            self._request(applicant_auth_module, slug="no-such-market"),
            self._post(lambda: applicant_auth_module.request_login_code("test-market"),
                       "/public/markets/test-market/applicant-login/request-code", {}),
        ]
        bodies = {repr(self._refused(result)) for result in refusals}
        assert len(bodies) == 1

    @pytest.mark.parametrize("endpoint", ["request_login_code", "verify_login_code"])
    def test_the_caller_is_counted_before_the_body_is_read(
        self, applicant_auth_module, monkeypatch, endpoint
    ):
        events = []
        count_attempt = sign_in_limits.count_attempt
        monkeypatch.setattr(sign_in_limits, "count_attempt", lambda limit, subject, *rest: (
            events.append(f"count {limit.name}") or count_attempt(limit, subject, *rest)
        ))
        email_from = applicant_auth_module._email_from
        monkeypatch.setattr(applicant_auth_module, "_email_from", lambda data: (
            events.append("read body") or email_from(data)
        ))

        if endpoint == "request_login_code":
            self._request(applicant_auth_module)
        else:
            self._verify(applicant_auth_module)

        caller_count = next(e for e in events if e.startswith("count") and e.endswith(":caller"))
        assert events.index(caller_count) < events.index("read body")

    def test_verifying_past_the_limit_for_a_caller_and_address_is_refused_and_consumes_nothing(
        self, applicant_auth_module, test_db, monkeypatch
    ):
        monkeypatch.setattr(applicant_auth_module, "_generate_code", lambda: "135790")
        allowed = sign_in_limits.VERIFY_CODE_PER_CALLER_AND_ADDRESS.attempts
        for _ in range(allowed):
            assert self._verify(applicant_auth_module)[1] == 401
        self._request(applicant_auth_module)

        body = self._refused(self._verify(applicant_auth_module, code="135790"))

        assert "Too many sign-in attempts" in body["message"]
        challenge = test_db.challenges.find_one({"email": "applicant@example.com"})
        assert challenge["consumed"] is False
        assert self._verify(applicant_auth_module, code="135790", caller="198.51.100.99")[1] == 200

    def test_a_right_code_takes_its_try_back(self, applicant_auth_module, monkeypatch):
        monkeypatch.setattr(applicant_auth_module, "_generate_code", lambda: "135790")
        for i in range(sign_in_limits.VERIFY_CODE_PER_CALLER_AND_ADDRESS.attempts + 1):
            assert self._request(applicant_auth_module, caller=f"198.51.100.{i}")[1] == 200
            assert self._verify(applicant_auth_module, code="135790")[1] == 200

    def test_a_venues_shared_address_may_enter_300_codes_in_15_minutes(self):
        assert sign_in_limits.VERIFY_CODE_PER_CALLER == sign_in_limits.SignInLimit(
            "verify-code:caller", attempts=300, window=timedelta(minutes=15),
        )
        assert sign_in_limits.VERIFY_CODE_PER_CALLER_AND_ADDRESS == sign_in_limits.SignInLimit(
            "verify-code:caller-address", attempts=10, window=timedelta(minutes=15),
        )
        assert sign_in_limits.VERIFY_CODE_PER_ADDRESS_CEILING == sign_in_limits.SignInLimit(
            "verify-code:address-ceiling", attempts=50, window=timedelta(minutes=15),
        )
        assert not hasattr(sign_in_limits, "VERIFY_CODE_PER_ADDRESS")

    def test_guessing_codes_for_many_addresses_from_one_caller_is_refused(
        self, applicant_auth_module
    ):
        for i in range(sign_in_limits.VERIFY_CODE_PER_CALLER.attempts):
            assert self._verify(applicant_auth_module, email=f"v{i}@example.com")[1] == 401
        self._refused(self._verify(applicant_auth_module, email="one-more@example.com"))

    def test_a_verify_refusal_is_alike_for_every_address_and_every_slug(
        self, applicant_auth_module
    ):
        for i in range(sign_in_limits.VERIFY_CODE_PER_CALLER.attempts):
            self._verify(applicant_auth_module, email=f"v{i}@example.com")

        refusals = [
            self._verify(applicant_auth_module, email="applicant@example.com"),
            self._verify(applicant_auth_module, email="stranger@example.com"),
            self._verify(applicant_auth_module, slug="no-such-market"),
        ]
        assert len({repr(self._refused(result)) for result in refusals}) == 1

    def test_the_boot_check_builds_the_index_that_expires_the_counters(
        self, applicant_auth_module, sign_in_attempts, monkeypatch
    ):
        monkeypatch.setattr(applicant_auth_module, "_indexes_ready", False)
        applicant_auth_module.ensure_applicant_login_indexes()
        assert [kwargs["name"] for _keys, kwargs in sign_in_attempts.indexes] == [
            "sign_in_attempt_ttl",
        ]

    def test_a_vendor_who_asks_again_and_mistypes_signs_in(
        self, applicant_auth_module, monkeypatch
    ):
        codes = iter(["111111", "222222", "333333"])
        monkeypatch.setattr(applicant_auth_module, "_generate_code", lambda: next(codes))
        self._request(applicant_auth_module)
        self._request(applicant_auth_module)
        assert self._verify(applicant_auth_module, code="999999")[1] == 401
        self._request(applicant_auth_module)
        body, status = self._verify(applicant_auth_module, code="333333")
        assert status == 200
        assert body.get_json()["success"] is True


class TestTheBootRefusal:
    def test_the_refusal_names_the_driver_error_by_type_and_never_the_address(
        self, applicant_auth_module, monkeypatch, caplog
    ):
        import logging
        import traceback

        from pymongo.errors import OperationFailure

        from conftest import skip_without_real_dependencies

        skip_without_real_dependencies()
        import app as app_module

        monkeypatch.setattr(applicant_auth_module, "_indexes_ready", False)

        def duplicate_key(*_args, **_kwargs):
            raise OperationFailure(
                "E11000 duplicate key error collection: test.applicant_login_challenges index: "
                'market_email_unique dup key: { market_id: "market-123", email: "dup-vendor@example.com" }',
                code=11000,
            )

        monkeypatch.setattr(applicant_auth_module.challenges_collection, "create_index", duplicate_key)

        with pytest.raises(applicant_auth_module.ApplicantLoginIndexError) as refused:
            app_module.verify_applicant_login_indexes()

        message = str(refused.value)
        printed = "".join(traceback.format_exception(refused.value))
        assert "applicant_login_challenges" in message
        assert "OperationFailure, code 11000" in message
        refusals = [r for r in caplog.records if r.levelno == logging.CRITICAL]
        assert len(refusals) == 2, "the module's refusal and the boot's"
        assert "dup-vendor@example.com" not in caplog.text
        assert "dup-vendor@example.com" not in printed
