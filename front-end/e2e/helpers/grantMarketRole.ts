import type { APIRequestContext } from '@playwright/test';
import {
  acceptInvitation,
  inviteToMarket,
  inviteToOrganization,
  type MarketInvitationRole,
  type OrganizationPlace,
} from './invitations';

type Person = { email: string; password: string };

export async function grantMarketRole(
  request: APIRequestContext,
  marketId: string,
  person: Person,
  role: MarketInvitationRole,
): Promise<void> {
  await inviteToMarket(request, marketId, person.email, role);
  await acceptInvitation(person, marketId);
}

export async function placeInOrganization(
  request: APIRequestContext,
  orgId: string,
  person: Person,
  place: OrganizationPlace,
): Promise<void> {
  await inviteToOrganization(request, orgId, person.email, place);
  await acceptInvitation(person, orgId);
}

export async function ensureOrganizationAdmin(
  request: APIRequestContext,
  baseURL: string,
  orgId: string,
  person: Person,
): Promise<void> {
  const orgs = await request.get(`${baseURL}/organizations`);
  if (!orgs.ok()) {
    throw new Error(`Organization list failed: ${orgs.status()} ${await orgs.text()}`);
  }
  type Placed = { userId: string; email: string };
  const { organizations = [] } = (await orgs.json()) as {
    organizations?: { id: string; adminPeople?: Placed[]; memberPeople?: Placed[] }[];
  };
  const org = organizations.find((o) => o.id === orgId);
  if (org?.adminPeople?.some((admin) => admin.email === person.email)) return;
  const member = org?.memberPeople?.find((one) => one.email === person.email);
  if (!member) {
    await placeInOrganization(request, orgId, person, 'admin');
    return;
  }
  const changed = await request.put(`${baseURL}/organizations/${orgId}/users/${member.userId}`, {
    data: { place: 'admin' },
  });
  if (!changed.ok()) {
    throw new Error(`Making ${person.email} an organization admin failed: ${await changed.text()}`);
  }
}
