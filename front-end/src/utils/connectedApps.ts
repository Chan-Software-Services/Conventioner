import { api } from '@/utils/api';
import { MONTH_NAMES } from '@/utils/calendarMonth';

export interface ConnectionRequest {
  clientName: string;
  clientHost: string;
  redirectHost: string;
  asksToChange: boolean;
  organizations: string[];
}

export async function fetchConnectionRequest(requestId: string): Promise<ConnectionRequest> {
  const { data } = await api.get(`/oauth/requests/${encodeURIComponent(requestId)}`);
  return {
    clientName: String(data.clientName ?? ''),
    clientHost: String(data.clientHost ?? ''),
    redirectHost: String(data.redirectHost ?? ''),
    asksToChange: data.asksToChange === true,
    organizations: Array.isArray(data.organizations) ? data.organizations.map(String) : [],
  };
}

export async function allowConnection(requestId: string, changes: boolean): Promise<string> {
  const { data } = await api.post(`/oauth/requests/${encodeURIComponent(requestId)}/allow`, {
    changes,
  });
  return String(data.redirect ?? '');
}

export async function denyConnection(requestId: string): Promise<string> {
  const { data } = await api.post(`/oauth/requests/${encodeURIComponent(requestId)}/deny`);
  return String(data.redirect ?? '');
}

export function leaveFor(address: string): boolean {
  if (!/^https?:\/\//i.test(address)) return false;
  window.location.assign(address);
  return true;
}

export const ENDED_SENTENCE = 'This connection request has ended. Start again from the app.';

export const READ_LINE = 'Read your markets: their setup, application form and where each stands';
export const CHANGE_LINE =
  'Make changes to your markets: create a market, set it up, write its form and open applications';
export const ACTS_AS_YOU = 'It acts as you, wherever you have access:';
export const ACTS_AS_YOU_IN_NONE =
  'It acts as you, and you are in no organization yet, so there is nothing for it to reach.';
export const NEVER_READS = "It never reads applicants' names, addresses or answers.";

export const NOT_ANSWERED = 'Your answer was not sent.';
export const NOT_READ = 'Could not read this connection request.';

export function connectHeading(clientName: string): string {
  return `Connect ${clientName} to Conventioner`;
}

const REFUSED: Record<string, string> = {
  client:
    "This app's details could not be read, so Conventioner cannot connect it. Try again from the app later.",
  redirect:
    'This app asked to send you somewhere it did not register, so Conventioner stopped here.',
};

export const REFUSED_OTHER = 'This connection could not be started. Try again from the app.';

export function refusedSentence(reason: unknown): string {
  return typeof reason === 'string' && Object.hasOwn(REFUSED, reason)
    ? REFUSED[reason]!
    : REFUSED_OTHER;
}

export interface ConnectedApp {
  id: string;
  clientName: string;
  clientHost: string;
  scopes: string[];
  connectedAt: string;
  lastUsedAt: string | null;
}

export async function fetchConnectedApps(): Promise<ConnectedApp[]> {
  const { data } = await api.get('/connected-apps');
  return (Array.isArray(data) ? data : []).map((app) => ({
    id: String(app.id),
    clientName: String(app.clientName ?? ''),
    clientHost: String(app.clientHost ?? ''),
    scopes: Array.isArray(app.scopes) ? app.scopes.map(String) : [],
    connectedAt: String(app.connectedAt ?? ''),
    lastUsedAt: typeof app.lastUsedAt === 'string' ? app.lastUsedAt : null,
  }));
}

export async function disconnectApp(id: string): Promise<void> {
  await api.delete(`/connected-apps/${encodeURIComponent(id)}`);
}

export const OFF_SENTENCE = 'Connected apps are not set up on this Conventioner.';
export const NOT_READ_APPS = 'Could not read your connected apps.';
export const DISCONNECT_FAILED = 'Could not disconnect this app. Try again.';
export const NONE_SENTENCE = 'No apps are connected.';

export function mayWords(app: Pick<ConnectedApp, 'scopes'>): string {
  return app.scopes.includes('markets:write')
    ? 'Reads and changes your markets'
    : 'Reads your markets';
}

function dayOn(time: string): string {
  const at = new Date(time);
  if (Number.isNaN(at.getTime())) return '';
  return `${at.getDate()} ${MONTH_NAMES[at.getMonth()]} ${at.getFullYear()}`;
}

export function connectedWords(app: Pick<ConnectedApp, 'connectedAt'>): string {
  return `Connected ${dayOn(app.connectedAt)}`.trim();
}

export function lastUsedWords(app: Pick<ConnectedApp, 'lastUsedAt'>): string {
  return app.lastUsedAt ? `Last used ${dayOn(app.lastUsedAt)}`.trim() : 'Not used yet';
}

export function disconnectTitle(clientName: string): string {
  return `Disconnect ${clientName}?`;
}

export const DISCONNECT_SENTENCE = 'It loses access at once; connect it again from the app.';
