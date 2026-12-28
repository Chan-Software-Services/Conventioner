import { expect, request as apiRequest, type APIRequestContext } from '@playwright/test';
import { BACKEND_URL } from '../fixtures';
import { loginViaApi } from './seeds';

export type MarketInvitationRole = 'admin' | 'editor' | 'viewer';
export type OrganizationPlace = 'admin' | 'member';

export interface SentInvitation {
  id: string;
  email: string;
  role: string;
  invitedBy: string;
  sentAt: string;
  endsAt: string;
}

async function sent(response: Awaited<ReturnType<APIRequestContext['post']>>) {
  expect(response.ok(), await response.text()).toBe(true);
  const body = (await response.json()) as { invitation: SentInvitation; emailed: boolean };
  return body.invitation;
}

export async function inviteToMarket(
  request: APIRequestContext,
  marketId: string,
  email: string,
  role: MarketInvitationRole,
): Promise<SentInvitation> {
  return sent(
    await request.post(`${BACKEND_URL}/markets/${marketId}/invitations`, {
      data: { email, role },
    }),
  );
}

export async function inviteToOrganization(
  request: APIRequestContext,
  orgId: string,
  email: string,
  place: OrganizationPlace,
): Promise<SentInvitation> {
  return sent(
    await request.post(`${BACKEND_URL}/organizations/${orgId}/invitations`, {
      data: { email, place },
    }),
  );
}

export function withdrawInvitation(
  request: APIRequestContext,
  target: `markets/${string}` | `organizations/${string}`,
  invitation: Pick<SentInvitation, 'id' | 'sentAt'>,
) {
  return request.delete(`${BACKEND_URL}/${target}/invitations/${invitation.id}`, {
    params: { sentAt: invitation.sentAt },
  });
}

export interface WaitingInvitation {
  id: string;
  kind: 'market' | 'organization';
  targetId: string;
  targetName: string;
  role: string;
}

type Person = { email: string; password: string };

async function asThem<T>(person: Person, body: (invitee: APIRequestContext) => Promise<T>) {
  const invitee = await apiRequest.newContext({ ignoreHTTPSErrors: true });
  try {
    await loginViaApi(invitee, BACKEND_URL, person.email, person.password);
    return await body(invitee);
  } finally {
    await invitee.dispose();
  }
}

async function waiting(invitee: APIRequestContext): Promise<WaitingInvitation[]> {
  const listed = await invitee.get(`${BACKEND_URL}/invitations`);
  expect(listed.ok(), await listed.text()).toBe(true);
  return ((await listed.json()) as { invitations: WaitingInvitation[] }).invitations;
}

export async function invitationsWaitingFor(person: Person): Promise<WaitingInvitation[]> {
  return asThem(person, waiting);
}

export async function acceptInvitation(person: Person, targetId: string): Promise<void> {
  await asThem(person, async (invitee) => {
    const invitation = (await waiting(invitee)).find((one) => one.targetId === targetId);
    expect(invitation, `${person.email} has an invitation to ${targetId} waiting`).toBeDefined();
    const accepted = await invitee.post(`${BACKEND_URL}/invitations/${invitation!.id}/accept`);
    expect(accepted.ok(), await accepted.text()).toBe(true);
  });
}
