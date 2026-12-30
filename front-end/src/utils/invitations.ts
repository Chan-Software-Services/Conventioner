import type { Invitation, MarketInvitationRole, SentInvitation } from '@/assets/types/datatypes';
import { api } from '@/utils/api';
import { marketPath } from '@/utils/market';
import { MONTH_NAMES } from '@/utils/calendarMonth';
import type { OrganizationPlace } from '@/utils/organizations';

export interface Accepted {
  kind: Invitation['kind'];
  targetId: string;
  targetName: string;
  role: string;
}

export async function fetchInvitations(): Promise<Invitation[]> {
  const response = await api.get('/invitations');
  return (response.data.invitations ?? []) as Invitation[];
}

export async function acceptInvitation(id: string): Promise<Accepted> {
  const response = await api.post(`/invitations/${encodeURIComponent(id)}/accept`);
  return response.data.accepted as Accepted;
}

export async function declineInvitation({ id, sentAt }: InvitationSend): Promise<void> {
  await api.post(`/invitations/${encodeURIComponent(id)}/decline`, undefined, {
    params: { sentAt },
  });
}

export const INVITATION_ENDED_CODE = 'invitation_ended';

export function asA(kind: Invitation['kind'], role: string): string {
  const name = kind === 'market' ? role.charAt(0).toUpperCase() + role.slice(1) : role;
  return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
}

export function invitationSentence(invitation: Invitation): string {
  const to =
    invitation.kind === 'market'
      ? invitation.targetName
      : `the organization ${invitation.targetName}`;
  return `${invitation.invitedBy} invited you to ${to} as ${asA(invitation.kind, invitation.role)}.`;
}

export function endsOn(invitation: Pick<Invitation, 'endsAt'>): string {
  const at = new Date(invitation.endsAt);
  if (Number.isNaN(at.getTime())) return '';
  const time = [at.getHours(), at.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
  return `${at.getDate()} ${MONTH_NAMES[at.getMonth()]}, ${time}`;
}

export function acceptedSentence(accepted: Accepted): string {
  const on = accepted.kind === 'market' ? 'on' : 'of';
  return `You are now ${asA(accepted.kind, accepted.role)} ${on} ${accepted.targetName}.`;
}

export function acceptedLink(accepted: Accepted): { to: string; words: string } {
  return accepted.kind === 'market'
    ? { to: marketPath(accepted.targetId), words: `Open ${accepted.targetName}` }
    : { to: '/organizations', words: 'Open Organizations' };
}

export function declinedSentence(invitation: Pick<Invitation, 'targetName'>): string {
  return `You declined the invitation to ${invitation.targetName}.`;
}

export function waitingLine(count: number): string {
  return count === 1 ? 'You have an invitation waiting.' : `You have ${count} invitations waiting.`;
}

export interface Sent<Role extends string = string> {
  invitation: SentInvitation<Role>;
  emailed: boolean;
}

export interface InviteSaid {
  address: string;
  emailed: boolean;
}

export function saidOf(sent: Sent, typed: string): InviteSaid {
  return { address: sent.invitation?.email ?? typed, emailed: sent.emailed !== false };
}

export async function inviteToMarket(
  marketId: string,
  email: string,
  role: string,
): Promise<Sent<MarketInvitationRole>> {
  const response = await api.post(`/markets/${encodeURIComponent(marketId)}/invitations`, {
    email,
    role,
  });
  return response.data as Sent<MarketInvitationRole>;
}

export async function fetchMarketInvitations(
  marketId: string,
): Promise<SentInvitation<MarketInvitationRole>[]> {
  const response = await api.get(`/markets/${encodeURIComponent(marketId)}/invitations`);
  return (response.data.invitations ?? []) as SentInvitation<MarketInvitationRole>[];
}

export type InvitationSend = Pick<SentInvitation, 'id' | 'sentAt'>;

export async function withdrawMarketInvitation(
  marketId: string,
  { id, sentAt }: InvitationSend,
): Promise<void> {
  await api.delete(
    `/markets/${encodeURIComponent(marketId)}/invitations/${encodeURIComponent(id)}`,
    { params: { sentAt } },
  );
}

export async function inviteToOrganization(
  orgId: string,
  email: string,
  place: OrganizationPlace,
): Promise<Sent<OrganizationPlace>> {
  const response = await api.post(`/organizations/${encodeURIComponent(orgId)}/invitations`, {
    email,
    place,
  });
  return response.data as Sent<OrganizationPlace>;
}

export async function fetchOrganizationInvitations(
  orgId: string,
): Promise<SentInvitation<OrganizationPlace>[]> {
  const response = await api.get(`/organizations/${encodeURIComponent(orgId)}/invitations`);
  return (response.data.invitations ?? []) as SentInvitation<OrganizationPlace>[];
}

export async function withdrawOrganizationInvitation(
  orgId: string,
  { id, sentAt }: InvitationSend,
): Promise<void> {
  await api.delete(
    `/organizations/${encodeURIComponent(orgId)}/invitations/${encodeURIComponent(id)}`,
    { params: { sentAt } },
  );
}

export function sentLine(address: string): string {
  return `Invitation sent to ${address}.`;
}

export function notEmailedLine(address: string): string {
  return `${address} is invited, but the email could not be sent. Invite them again to send it.`;
}

export function invitedAs(
  kind: Invitation['kind'],
  invitation: Pick<SentInvitation, 'role' | 'endsAt'>,
): string {
  const role =
    kind === 'market'
      ? invitation.role.charAt(0).toUpperCase() + invitation.role.slice(1)
      : invitation.role;
  const until = endsOn(invitation);
  return until ? `Invited as ${role}, until ${until}` : `Invited as ${role}`;
}
