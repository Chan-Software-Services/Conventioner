import copy
from types import SimpleNamespace

import pytest

from conftest import FakeMarketsCollection, mongo_matches, mongo_project, stored_market
import api.markets as MarketsApi
import api.organizations as OrgsApi
import api.permissions as PermissionsApi
import api.users as UsersApi
import invitations as Invitations
import market_write as MarketWrite
import utils.email as Email
from client_errors import BadRequestError, ForbiddenError
from datatypes import MarketPhase, MarketRole, Organization

ORG_ID = "org-1"
MARKET_OWNER = "user-1"
ORG_OWNER = "org-owner"
ORG_ADMIN = "org-admin"
ORG_MEMBER = "org-member"
OUTSIDER = "outsider"


ORG_PEOPLE = {ORG_OWNER: "owner", ORG_ADMIN: "admin", ORG_MEMBER: "member"}


def organization(org_id=ORG_ID, people=ORG_PEOPLE):
    return Organization(id=org_id, name="Test Org", people=people, markets=["market-123"])


def market(roles=None, phase=MarketPhase.MARKET_DAYS):
    return MarketsApi.market_from_document(stored_market(
        phase, organizationId=ORG_ID, roles={MARKET_OWNER: "owner", **(roles or {})},
    ))


@pytest.fixture(autouse=True)
def users(monkeypatch):
    monkeypatch.setattr(UsersApi, "get_user", lambda email: SimpleNamespace(id=email, email=email))


@pytest.mark.parametrize("who,held", [
    (ORG_OWNER, MarketRole.ADMIN),
    (ORG_ADMIN, MarketRole.ADMIN),
    (ORG_MEMBER, MarketRole.VIEWER),
    (OUTSIDER, None),
])
def test_what_an_organization_role_gives_on_its_markets(who, held):
    assert PermissionsApi.get_user_market_role(who, market(), organization()) == held


@pytest.mark.parametrize("who,on_the_market,held", [
    (ORG_ADMIN, "viewer", MarketRole.ADMIN),
    (ORG_MEMBER, "editor", MarketRole.EDITOR),
    (OUTSIDER, "editor", MarketRole.EDITOR),
])
def test_the_higher_of_the_two_roles_is_the_one_held(who, on_the_market, held):
    roles = {who: on_the_market}

    assert PermissionsApi.get_user_market_role(who, market(roles), organization()) == held


def test_the_market_owner_is_still_its_owner_when_also_an_organization_admin():
    org = organization(people={**ORG_PEOPLE, MARKET_OWNER: "admin"})

    assert PermissionsApi.get_user_market_role(MARKET_OWNER, market(), org) == MarketRole.OWNER


def test_an_admin_of_another_organization_gets_nothing_here():
    other = organization("org-2")

    assert PermissionsApi.get_user_market_role(ORG_ADMIN, market(), other) is None


OUT_OF_ORDER_PEOPLE = {
    ORG_MEMBER: "member", ORG_ADMIN: "admin", "org-admin-2": "admin", ORG_OWNER: "owner",
}


def test_an_organizations_people_are_named_owner_then_admins_then_members():
    org = organization(people=OUT_OF_ORDER_PEOPLE)

    assert PermissionsApi.organization_people_in_order(org) == [
        ORG_OWNER, ORG_ADMIN, "org-admin-2", ORG_MEMBER,
    ]


def test_everyone_with_a_role_is_named_the_markets_roles_first_then_the_organizations_in_order():
    org = organization(people=OUT_OF_ORDER_PEOPLE)

    assert PermissionsApi.people_with_market_role(market({"market-editor": "editor"}), org) == [
        MARKET_OWNER, "market-editor", ORG_OWNER, ORG_ADMIN, "org-admin-2", ORG_MEMBER,
    ]


def served(who):
    role = PermissionsApi.get_user_market_role(who, market(), organization())
    return MarketsApi.role_action_refusals(role, market().phase, {})


@pytest.mark.parametrize("who", [ORG_OWNER, ORG_ADMIN])
def test_an_organization_admin_may_change_the_market_and_take_its_admin_actions(who):
    refusals = served(who)

    assert MarketsApi.read_only_reason(market(), refusals) is None
    assert refusals["move-phase"] is None
    assert refusals["manage-editors-and-viewers"] is None


def test_an_organization_member_still_only_reads():
    refusals = served(ORG_MEMBER)

    assert MarketsApi.read_only_reason(market(), refusals) == MarketsApi.VIEWER_REFUSAL


@pytest.mark.parametrize("who", [ORG_OWNER, ORG_ADMIN])
def test_an_organization_admin_is_not_the_market_owner(who):
    assert not PermissionsApi.user_has_permission(
        who, market(), MarketRole.OWNER, organization()
    )


class FakeMarkets:
    def __init__(self, docs):
        self.docs = docs
        self.reads = 0

    def find(self, query, projection=None):
        self.reads += 1
        return [mongo_project(copy.deepcopy(doc), projection)
                for doc in self.docs if mongo_matches(doc, query)]


@pytest.fixture
def listing(monkeypatch):
    org = {**organization().model_dump(), "_id": "mongo-org-1"}
    docs = []
    markets = FakeMarkets(docs)
    organization_reads = []
    monkeypatch.setattr(MarketsApi, "markets_collection", markets)
    monkeypatch.setattr(UsersApi, "get_user_by_id", lambda uid: SimpleNamespace(id=uid, email=uid))
    monkeypatch.setattr(
        OrgsApi, "organization_documents_of",
        lambda user_id: [org] if user_id in (ORG_OWNER, ORG_ADMIN, ORG_MEMBER) else [],
    )
    monkeypatch.setattr(
        OrgsApi, "get_organization",
        lambda oid: organization_reads.append(oid) or (org if oid == ORG_ID else None),
    )

    def listed(who, roles=None):
        roles = {MARKET_OWNER: "owner", **(roles or {})}
        docs[:] = [{**stored_market(organizationId=ORG_ID, roles=roles), "_id": "mongo-market-123"}]
        (entry,) = MarketsApi.get_markets_for_user(who)
        return entry["actionRefusals"]

    listed.markets = markets
    listed.organization_reads = organization_reads
    return listed


@pytest.mark.parametrize("who,roles,held", [
    (ORG_ADMIN, None, "admin"),
    (ORG_OWNER, None, "admin"),
    (ORG_MEMBER, None, "viewer"),
    (ORG_ADMIN, {ORG_ADMIN: "viewer"}, "admin"),
    (ORG_MEMBER, {ORG_MEMBER: "editor"}, "editor"),
    (MARKET_OWNER, None, "owner"),
    (OUTSIDER, {OUTSIDER: "editor"}, "editor"),
])
def test_the_markets_list_answers_as_the_role_the_market_itself_serves(listing, who, roles, held):
    listed = market(roles)

    assert listing(who, roles) == MarketsApi.role_action_refusals(
        MarketRole(held), listed.phase, listed.permissions)


@pytest.mark.parametrize("who,roles", [
    (ORG_ADMIN, None),
    (ORG_ADMIN, {ORG_ADMIN: "viewer"}),
])
def test_naming_the_role_costs_the_list_no_extra_read(listing, who, roles):
    listing(who, roles)

    assert listing.organization_reads == []
    assert listing.markets.reads == 2


MARKET_ADMIN = "market-admin"
EDITOR = "market-editor"
VIEWER = "market-viewer"


@pytest.fixture
def roles_on_the_market(monkeypatch):
    doc = stored_market(
        MarketPhase.MARKET_DAYS, organizationId=ORG_ID,
        roles={MARKET_OWNER: "owner", MARKET_ADMIN: "admin", EDITOR: "editor", VIEWER: "viewer"},
    )

    markets = FakeMarketsCollection(doc)

    def load(_market_id):
        stored = markets.find_one({"id": doc["id"]})
        return MarketsApi.MarketContext(
            stored, MarketsApi.market_from_document(stored), organization(),
            organization().model_dump(),
        )

    monkeypatch.setattr(MarketsApi, "load_market_context", load)
    monkeypatch.setattr(MarketsApi, "markets_collection", markets)
    monkeypatch.setattr(MarketWrite, "markets_collection", markets)
    return lambda: dict(markets.doc["roles"])


@pytest.fixture
def mail(monkeypatch):
    monkeypatch.setattr(Email, "send_mail", lambda *_a: True)


def invited_and_accepted(role, who, person="newcomer"):
    invitation, _emailed = MarketsApi.invite_to_market("market-123", person, role, who)
    MarketsApi.give_role_by_invitation(
        Invitations.addressed(invitation["id"], person), SimpleNamespace(id=person, email=person))


@pytest.mark.parametrize("who", [ORG_OWNER, ORG_ADMIN, MARKET_ADMIN])
@pytest.mark.parametrize("target", [MARKET_OWNER, MARKET_ADMIN, EDITOR, VIEWER])
def test_inviting_someone_already_on_the_market_changes_nothing(
    roles_on_the_market, market_records, mail, who, target,
):
    before = roles_on_the_market()

    with pytest.raises(BadRequestError, match="already has a role on this market"):
        MarketsApi.invite_to_market("market-123", target, MarketRole.VIEWER, who)

    assert roles_on_the_market() == before
    assert market_records.invitations.documents == []


@pytest.mark.parametrize("who", [ORG_OWNER, ORG_ADMIN])
@pytest.mark.parametrize("role", [MarketRole.EDITOR, MarketRole.VIEWER])
def test_an_organization_admin_gives_an_editor_or_a_viewer_by_invitation(
    roles_on_the_market, mail, who, role,
):
    invited_and_accepted(role, who)

    assert roles_on_the_market()["newcomer"] == role.value


@pytest.mark.parametrize("who", [ORG_OWNER, ORG_ADMIN])
def test_an_organization_admin_does_not_invite_a_market_admin(
    roles_on_the_market, market_records, mail, who,
):
    with pytest.raises(ForbiddenError):
        MarketsApi.invite_to_market("market-123", "newcomer", MarketRole.ADMIN, who)

    assert "newcomer" not in roles_on_the_market()
    assert market_records.invitations.documents == []


@pytest.mark.parametrize("who", [ORG_OWNER, ORG_ADMIN])
@pytest.mark.parametrize("target,new_role", [(EDITOR, MarketRole.VIEWER), (VIEWER, MarketRole.EDITOR)])
def test_an_organization_admin_changes_an_editor_or_a_viewer(roles_on_the_market, who, target, new_role):
    MarketsApi.update_market_role("market-123", target, new_role, who)

    assert roles_on_the_market()[target] == new_role.value


@pytest.mark.parametrize("who", [ORG_OWNER, ORG_ADMIN, MARKET_ADMIN])
@pytest.mark.parametrize("target", [MARKET_OWNER, MARKET_ADMIN])
def test_only_the_owner_changes_the_owner_or_an_admin(roles_on_the_market, who, target):
    with pytest.raises(ForbiddenError):
        MarketsApi.update_market_role("market-123", target, MarketRole.VIEWER, who)

    assert roles_on_the_market()[target] == ("owner" if target == MARKET_OWNER else "admin")
