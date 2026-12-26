import copy
import threading
from types import SimpleNamespace

import pytest

from conftest import (
    _find_one_and_update_first, _update_first, mongo_matches, mongo_project,
    skip_without_real_dependencies,
)

skip_without_real_dependencies()

import account_secrets
import app as app_module
import api.users as UsersApi
from test_a_failed_mail_leaves_no_wait_armed import outbox  # noqa: F401
from test_the_organizer_sign_in_is_bounded import (  # noqa: F401
    ACCOUNT_EMAIL, CALLER, PASSWORD, UNVERIFIED_EMAIL, _account, client, clock,
)

NEW_PASSWORD = "fixture-new-password-1"
OTHER_NEW_PASSWORD = "fixture-new-password-2"

WRONG_CODE_SAYS = UsersApi.SIGN_IN_WRONG_CODE
INVALID_RESET = {"msg": "Invalid reset token"}


class Users:
    def __init__(self, *docs):
        self.docs = [copy.deepcopy(doc) for doc in docs]
        self._lock = threading.Lock()

    def find_one(self, query, projection=None):
        with self._lock:
            for doc in self.docs:
                if mongo_matches(doc, query):
                    return mongo_project(copy.deepcopy(doc), projection)
        return None

    def find_one_and_update(self, query, update, projection=None, return_document=False,
                            **_options):
        with self._lock:
            return _find_one_and_update_first(self.docs, query, update, projection,
                                              return_document)

    def update_one(self, query, update, **_options):
        with self._lock:
            return _update_first(self.docs, query, update)

    def insert_one(self, doc):
        stored = {"_id": f"oid-{doc.get('id')}", **copy.deepcopy(doc)}
        with self._lock:
            self.docs.append(stored)
        return SimpleNamespace(inserted_id=stored["_id"])

    def delete_one(self, query):
        with self._lock:
            for index, doc in enumerate(self.docs):
                if mongo_matches(doc, query):
                    del self.docs[index]
                    return SimpleNamespace(deleted_count=1)
        return SimpleNamespace(deleted_count=0)


@pytest.fixture
def users(monkeypatch):
    fake = Users(_account(ACCOUNT_EMAIL), _account(UNVERIFIED_EMAIL, verified=False))
    monkeypatch.setattr(UsersApi, "users_collection", fake)
    return fake


def _post(client, path, body):
    return client.post(path, json=body, environ_base={"REMOTE_ADDR": CALLER})


def _ask_for_a_code(client, email=ACCOUNT_EMAIL):
    return _post(client, "/request-otp", {"email": email})


def _enter_code(client, code, email=ACCOUNT_EMAIL):
    return _post(client, "/login-otp", {"email": email, "otp": code})


def _ask_for_a_reset_link(client, email):
    return _post(client, "/request-password-reset", {"email": email})


def _reset(client, link, password):
    return _post(client, "/reset-password", {"token": link, "new_password": password})


def _sign_in(client, email, password):
    return _post(client, "/login", {"email": email, "password": password})


def _mailed(outbox, to):
    return [secret for address, secret in outbox.sent if address == to][-1]


def _inside(first_call, second_request):
    ran = []

    def wrapped(*args, **kwargs):
        if not ran:
            ran.append(None)
            thread = threading.Thread(target=lambda: ran.__setitem__(0, second_request()))
            thread.start()
            thread.join()
        return first_call(*args, **kwargs)

    return wrapped, ran


def test_a_code_asked_for_before_a_password_reset_is_refused_after_it(
    client, users, outbox, clock,
):
    assert _ask_for_a_code(client).status_code == 200
    code = _mailed(outbox, ACCOUNT_EMAIL)
    assert _ask_for_a_reset_link(client, ACCOUNT_EMAIL).status_code == 200
    assert _reset(client, _mailed(outbox, ACCOUNT_EMAIL), NEW_PASSWORD).status_code == 200

    entered = _enter_code(client, code)

    assert (entered.status_code, entered.get_json()) == (401, {"msg": WRONG_CODE_SAYS})


def test_the_owner_of_an_unverified_address_resets_the_password_and_signs_in(
    client, users, outbox, clock,
):
    assert _ask_for_a_reset_link(client, UNVERIFIED_EMAIL).status_code == 200
    assert _reset(client, _mailed(outbox, UNVERIFIED_EMAIL), NEW_PASSWORD).status_code == 200

    signed_in = _sign_in(client, UNVERIFIED_EMAIL, NEW_PASSWORD)

    assert signed_in.status_code == 200


def test_two_code_requests_at_once_mail_one_code_and_it_signs_in(
    monkeypatch, client, users, outbox, clock,
):
    second_client = app_module.app.test_client()
    wrapped, second = _inside(account_secrets.generate_otp,
                              lambda: _ask_for_a_code(second_client))
    monkeypatch.setattr(account_secrets, "generate_otp", wrapped)

    first = _ask_for_a_code(client)

    assert second, "the second request never ran inside the first's window"
    answers = sorted([first, second[0]], key=lambda answer: answer.status_code)
    assert [answer.status_code for answer in answers] == [200, 429]
    assert answers[1].get_json()["msg"].startswith("You can ask for a new code in")
    assert len(outbox.sent) == 1
    assert _enter_code(client, _mailed(outbox, ACCOUNT_EMAIL)).status_code == 200


def test_one_reset_link_used_twice_at_once_resets_once(monkeypatch, client, users, outbox, clock):
    assert _ask_for_a_reset_link(client, ACCOUNT_EMAIL).status_code == 200
    link = _mailed(outbox, ACCOUNT_EMAIL)
    second_client = app_module.app.test_client()
    wrapped, second = _inside(app_module.bcrypt.generate_password_hash,
                              lambda: _reset(second_client, link, OTHER_NEW_PASSWORD))
    monkeypatch.setattr(app_module.bcrypt, "generate_password_hash", wrapped)

    first = _reset(client, link, NEW_PASSWORD)

    assert second, "the second request never ran inside the first's window"
    answers = {NEW_PASSWORD: first, OTHER_NEW_PASSWORD: second[0]}
    assert sorted((answer.status_code, answer.get_json()) for answer in answers.values()) == [
        (200, {"msg": "Password changed."}), (400, INVALID_RESET)]
    reset_to = next(password for password, answer in answers.items() if answer.status_code == 200)
    refused = next(password for password in answers if password != reset_to)
    assert _sign_in(client, ACCOUNT_EMAIL, reset_to).status_code == 200
    assert _sign_in(client, ACCOUNT_EMAIL, refused).status_code == 401
