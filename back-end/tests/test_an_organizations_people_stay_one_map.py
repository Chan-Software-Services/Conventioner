import copy
import random
from types import SimpleNamespace

import pytest

from conftest import (
    FakeOrganizations,
    WriteCut,
    install_organizations,
    skip_without_real_dependencies,
)

skip_without_real_dependencies()

import api.markets as MarketsApi
import api.organizations as OrgsApi
import api.users as UsersApi
import history as History
import invitations as Invitations
import organization_people as OrganizationPeople
from client_errors import ClientError, ForbiddenError
from datatypes import organization_people_of
from organization_people import PLACE_CHANGES, Event, next_people

ORG = "org-1"
OWNER = SimpleNamespace(id="user-owner", email="owner@example.com")
ADMIN = SimpleNamespace(id="user-admin", email="admin@example.com")
MEMBER = SimpleNamespace(id="user-member", email="member@example.com")
SECOND_ADMIN = SimpleNamespace(id="user-admin-2", email="admin-2@example.com")
SECOND_MEMBER = SimpleNamespace(id="user-member-2", email="member-2@example.com")
OUTSIDER = SimpleNamespace(id="user-out", email="outsider@example.com")
PEOPLE = (OWNER, ADMIN, MEMBER, SECOND_ADMIN, SECOND_MEMBER, OUTSIDER)

FOLDED = {
    "id": ORG, "name": "Ember Markets",
    "people": {OWNER.id: "owner", ADMIN.id: "admin", MEMBER.id: "member"},
    "markets": [], "theme": None,
}


@pytest.fixture
def recorded(monkeypatch):
    entries = []
    monkeypatch.setattr(History, "record_for_organization",
                        lambda *args, **kwargs: entries.append((args, kwargs)))
    return entries


@pytest.fixture
def accounts(monkeypatch):
    by_email = {person.email: person for person in PEOPLE}
    by_id = {person.id: person for person in PEOPLE}
    monkeypatch.setattr(UsersApi, "get_user", by_email.get)
    monkeypatch.setattr(UsersApi, "get_user_by_id", by_id.get)


def assert_one_map(doc):
    people = organization_people_of(doc)
    assert set(people.values()) <= {"owner", "admin", "member"}, people
    owners = [user_id for user_id, place in people.items() if place == "owner"]
    assert len(owners) == 1, people
    assert not {"owner", "admins", "members"} & set(doc), doc
    parsed = MarketsApi._organization_from_document(copy.deepcopy(doc))
    assert parsed is not None, doc
    assert parsed.people == people


HANDED_ON = {OWNER.id: "admin", ADMIN.id: "admin", MEMBER.id: "owner"}


def _as_it_was_or_handed_on(doc):
    people = organization_people_of(doc)
    assert people in (FOLDED["people"], HANDED_ON), people
    assert_one_map(doc)


def test_a_transfer_cut_before_its_owner_write_leaves_an_organization_that_parses(
        monkeypatch, accounts, recorded):
    stored = install_organizations(monkeypatch, FakeOrganizations(FOLDED, approved=False))
    stored.cut_at = 3

    try:
        OrgsApi.transfer_org_ownership(ORG, OWNER.email, MEMBER.email)
    except WriteCut:
        pass

    _as_it_was_or_handed_on(stored.doc)


def test_a_transfer_cut_after_the_pull_leaves_the_new_owner_a_place(
        monkeypatch, accounts, recorded):
    stored = install_organizations(monkeypatch, FakeOrganizations(FOLDED, approved=False))
    stored.cut_at = 2

    try:
        OrgsApi.transfer_org_ownership(ORG, OWNER.email, MEMBER.email)
    except WriteCut:
        pass

    _as_it_was_or_handed_on(stored.doc)
    assert organization_people_of(stored.doc).get(MEMBER.id) is not None


def _cut_history(*_args, **_kwargs):
    raise WriteCut("the connection was lost at the history's write")


@pytest.mark.parametrize("new_owner", [MEMBER, ADMIN], ids=["from a member", "from an admin"])
@pytest.mark.parametrize("cut", ["the organization's", "the history's"])
def test_a_cut_at_each_write_of_a_transfer_leaves_one_owner(
        monkeypatch, accounts, new_owner, cut):
    stored = install_organizations(monkeypatch, FakeOrganizations(FOLDED, approved=False))
    if cut == "the organization's":
        stored.cut_at = 1
    monkeypatch.setattr(
        History, "record_for_organization",
        _cut_history if cut == "the history's" else lambda *_a, **_k: None)

    with pytest.raises(WriteCut):
        OrgsApi.transfer_org_ownership(ORG, OWNER.email, new_owner.email)

    assert_one_map(stored.doc)
    people = organization_people_of(stored.doc)
    if cut == "the organization's":
        assert stored.doc == FOLDED, "a cut write stored something"
    else:
        assert people[new_owner.id] == "owner" and people[OWNER.id] == "admin"


SEEDS = range(50)
EVENTS_PER_SEED = 40
DRAWN = (Event.ADD_ADMIN, Event.ADD_MEMBER, "change place", Event.REMOVE, Event.TRANSFER)


def _draw(rng):
    event = rng.choice(DRAWN)
    if event == "change place":
        event = PLACE_CHANGES[rng.choice(sorted(PLACE_CHANGES))]
    return event, rng.choice(PEOPLE), rng.choice(PEOPLE)


INVITED_AS = {event: place for place, event in OrganizationPeople.INVITED_TO.items()}


def _accepted(requester, target, place):
    sent = Invitations.invite(Invitations.ORGANIZATION, ORG, target.email, place, requester.id,
                              requester.email, Invitations.now())
    OrganizationPeople.place_by_invitation(Invitations.addressed(sent["id"], target.email), target)


def _run(event, requester, target):
    if event in INVITED_AS:
        _accepted(requester, target, INVITED_AS[event])
    elif event in (Event.CHANGE_TO_ADMIN, Event.CHANGE_TO_MEMBER):
        place = next(place for place, change in PLACE_CHANGES.items() if change is event)
        OrganizationPeople.change_place(ORG, target.id, place, requester.email)
    elif event is Event.REMOVE:
        OrganizationPeople.remove(ORG, target.id, requester.email)
    elif event is Event.TRANSFER:
        OrganizationPeople.transfer(ORG, requester.email, target.email)
    else:
        raise AssertionError(f"not drawn: {event}")


def _refused_as(event, refusal):
    if event in INVITED_AS and isinstance(refusal, ForbiddenError):
        return Invitations.InvitationEnded()
    return refusal


def _answer(run):
    try:
        run()
    except ClientError as refused:
        return refused
    return None


@pytest.mark.parametrize("seed", SEEDS)
def test_no_sequence_of_changes_breaks_the_map(monkeypatch, accounts, recorded, seed):
    rng = random.Random(seed)
    stored = install_organizations(monkeypatch, FakeOrganizations(FOLDED, approved=False))
    interleaved = 0

    for step in range(EVENTS_PER_SEED):
        event, requester, target = _draw(rng)
        before = organization_people_of(stored.doc)
        meets = rng.random() < 1 / 3
        if meets:
            interleaved += 1
            second = _draw(rng)
            stored.before_write = lambda second=second: _answer(lambda: _run(*second))

        answered = _answer(lambda: _run(event, requester, target))
        stored.before_write = None

        where = f"seed {seed}, step {step}: {event.value} by {requester.id} of {target.id}"
        try:
            assert_one_map(stored.doc)
        except AssertionError as broken:
            raise AssertionError(f"{where}: {broken}") from broken
        if meets:
            continue
        try:
            expected, refusal = next_people(before, event, requester.id, target.id), None
        except ClientError as refused:
            expected, refusal = before, _refused_as(event, refused)
        after = organization_people_of(stored.doc)
        assert list(after.items()) == list(expected.items()), where
        if refusal is None:
            assert answered is None, (where, answered)
        else:
            assert (type(answered), getattr(answered, "message", None)) == (
                type(refusal), refusal.message), where

    assert interleaved, f"seed {seed} met no change"
