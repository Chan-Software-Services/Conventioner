from typing import Any, Callable, List, Mapping, NamedTuple, Optional
from datatypes import Market, MarketRole, Organization, OrganizationRole
from db_config import get_database
import api.users as UsersApi
import organization_people as OrganizationPeople
from tombstone import live

db = get_database()
organizations_collection = db["organizations"]


ROLE_RANK = {
    MarketRole.OWNER: 4,
    MarketRole.ADMIN: 3,
    MarketRole.EDITOR: 2,
    MarketRole.VIEWER: 1,
}


def organization_market_role(
    user_id: str, people: Mapping[str, OrganizationRole],
) -> Optional[MarketRole]:
    place = people.get(user_id)
    if place in (OrganizationRole.OWNER, OrganizationRole.ADMIN):
        return MarketRole.ADMIN
    if place == OrganizationRole.MEMBER:
        return MarketRole.VIEWER
    return None


_PLACES_IN_ORDER = (OrganizationRole.OWNER, OrganizationRole.ADMIN, OrganizationRole.MEMBER)


def organization_people_in_order(organization: Organization) -> List[str]:
    return [
        user_id for place in _PLACES_IN_ORDER
        for user_id, held in organization.people.items() if held == place
    ]


def higher_role(*roles: Optional[MarketRole]) -> Optional[MarketRole]:
    held = [role for role in roles if role is not None]
    return max(held, key=ROLE_RANK.__getitem__) if held else None


def get_user_market_role(
    user_email: str, market: Market, organization: Optional[Organization] = None, user: Any = None,
) -> Optional[MarketRole]:
    if user is None:
        user = UsersApi.get_user(user_email)
    if not user:
        return None
    user_id = user.id

    if market.organization_id:
        if organization is None:
            org_dict = organizations_collection.find_one(live({"id": market.organization_id}))
            if org_dict:
                org_dict.pop('_id', None)
                try:
                    organization = Organization(**org_dict)
                except Exception:
                    organization = None

    return market_role_of(user_id, market, organization)


def market_role_of(
    user_id: Optional[str], market: Market, organization: Optional[Organization],
) -> Optional[MarketRole]:
    if not user_id:
        return None
    through_organization = None
    if organization is not None and organization.id == market.organization_id:
        through_organization = organization_market_role(user_id, organization.people)
    return higher_role((market.roles or {}).get(user_id), through_organization)


def people_with_market_role(market: Market, organization: Optional[Organization]) -> List[str]:
    roles = market.roles or {}
    if organization is None or organization.id != market.organization_id:
        return list(roles)
    candidates = [*roles, *organization_people_in_order(organization)]
    return [
        user_id for user_id in dict.fromkeys(candidates)
        if market_role_of(user_id, market, organization)
    ]


_PLACE_BY_ROLE = {MarketRole.ADMIN: "admin", MarketRole.VIEWER: "member"}


class Access(NamedTuple):
    user_id: str
    email: str
    role: MarketRole
    market_role: Optional[MarketRole]
    organization_role: Optional[str]
    from_organization: bool


def people_with_access(
    market: Market, organization: Optional[Organization], with_organization: bool,
    email_of: Callable[[str], Optional[str]],
) -> List[Access]:
    roles = market.roles or {}
    of_the_organization = (
        with_organization and organization is not None
        and organization.id == market.organization_id)
    people = []
    for user_id in (
            people_with_market_role(market, organization) if of_the_organization else roles):
        email = email_of(user_id)
        market_role = roles.get(user_id)
        if not email:
            continue
        if not of_the_organization:
            people.append(Access(user_id, email, market_role, market_role, None, False))
            continue
        given = organization_market_role(user_id, organization.people)
        place = _PLACE_BY_ROLE.get(given)
        from_organization = given is not None and (
            market_role is None or ROLE_RANK[given] >= ROLE_RANK[market_role])
        people.append(Access(
            user_id, email, higher_role(market_role, given), market_role, place,
            from_organization))
    return sorted(people, key=lambda person: (-ROLE_RANK[person.role], person.email))


def in_market_organization(
    market: Market, organization: Optional[Organization], user_id: Optional[str],
) -> bool:
    return bool(
        user_id and organization is not None and organization.id == market.organization_id
        and organization_market_role(user_id, organization.people)
    )


def follow_up_owners_for(
    market: Market, organization: Optional[Organization], requester_id: Optional[str],
) -> List[str]:
    if in_market_organization(market, organization, requester_id):
        return people_with_market_role(market, organization)
    return list(market.roles or {})


def user_has_permission(user_email: str, market: Market, required_role: MarketRole, organization: Optional[Organization] = None) -> bool:
    return role_reaches(get_user_market_role(user_email, market, organization), required_role)


def role_reaches(role: Optional[MarketRole], required_role: MarketRole) -> bool:
    if role is None:
        return False
    return ROLE_RANK[role] >= ROLE_RANK[required_role]


def get_user_organizations(user_email: str) -> List[Organization]:
    user = UsersApi.get_user(user_email)
    if not user:
        return []
    user_id = user.id
    org_dicts = organizations_collection.find(live(OrganizationPeople.of_person(user_id)))

    organizations = []
    for org_dict in org_dicts:
        org_dict.pop('_id', None)
        try:
            organizations.append(Organization(**org_dict))
        except Exception:
            continue

    return organizations
