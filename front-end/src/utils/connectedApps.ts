/**
 * Connected apps (T847): an AI app, such as Claude or ChatGPT, asking to act as the signed-in
 * organizer. The consent screen reads the request the app made and answers it, and the refused
 * page says why a request was stopped before the organizer saw it. One module, so a screen's tests
 * mock one import, and so every sentence the screens say is in one place.
 */
import { api } from '@/utils/api';
import { MONTH_NAMES } from '@/utils/calendarMonth';

/** The request an app made, as `GET /oauth/requests/<id>` answers it, for the consent screen. */
export interface ConnectionRequest {
  clientName: string;
  /** The address the app's own document came from, host and port. */
  clientHost: string;
  /** The address the answer returns the organizer to, host and port. */
  redirectHost: string;
  /** Whether the app asked to make changes, not only to read. */
  asksToChange: boolean;
  /** The organizations the signed-in organizer belongs to, by name. */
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

/**
 * Allow the request, with or without the changes the app asked for. Answers the address to send
 * the organizer to: the app's own, carrying the code.
 */
export async function allowConnection(requestId: string, changes: boolean): Promise<string> {
  const { data } = await api.post(`/oauth/requests/${encodeURIComponent(requestId)}/allow`, {
    changes,
  });
  return String(data.redirect ?? '');
}

/** Cancel the request. Answers the address to send the organizer to: the app's own, told so. */
export async function denyConnection(requestId: string): Promise<string> {
  const { data } = await api.post(`/oauth/requests/${encodeURIComponent(requestId)}/deny`);
  return String(data.redirect ?? '');
}

/**
 * Leave for the app's address with a navigation, never a form post: the page's content security
 * policy lets a form go only to this site. Only a web address is followed; anything else the
 * server might ever answer is not left for.
 */
export function leaveFor(address: string): boolean {
  if (!/^https?:\/\//i.test(address)) return false;
  window.location.assign(address);
  return true;
}

/** Where the organizer goes from a request that has ended. */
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

/** The consent screen's heading. */
export function connectHeading(clientName: string): string {
  return `Connect ${clientName} to Conventioner`;
}

/** Why a request was stopped before the organizer saw it, as `/connect/refused?reason=` says. */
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

/** One connected app, as `GET /connected-apps` lists it. */
export interface ConnectedApp {
  id: string;
  clientName: string;
  /** The address the app's own document came from, host and port. */
  clientHost: string;
  scopes: string[];
  connectedAt: string;
  /** Null until the app is first used. */
  lastUsedAt: string | null;
}

/** The organizer's connected apps, newest connection first as the server lists them. */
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

/** Ends the connection at once: the app loses access, and connects again only from the app. */
export async function disconnectApp(id: string): Promise<void> {
  await api.delete(`/connected-apps/${encodeURIComponent(id)}`);
}

/**
 * The address an organizer adds to Claude or ChatGPT: the connector's own, the API's issuer
 * (`GET /.well-known/oauth-authorization-server`) and `/mcp`.
 */
export async function fetchConnectorAddress(): Promise<string> {
  const { data } = await api.get('/.well-known/oauth-authorization-server');
  const issuer = typeof data?.issuer === 'string' ? data.issuer.replace(/\/+$/, '') : '';
  if (!issuer) throw new Error('The connector names no issuer.');
  return `${issuer}/mcp`;
}

export const OFF_SENTENCE = 'Connected apps are not set up on this Conventioner.';
export const NOT_READ_APPS = 'Could not read your connected apps.';
export const DISCONNECT_FAILED = 'Could not disconnect this app. Try again.';

/** The list's sentence when no app is connected, with the address to add when it was read. */
export function noneSentence(address: string | null): string {
  return address
    ? `No apps are connected. Add Conventioner to Claude or ChatGPT with the address ${address}.`
    : 'No apps are connected.';
}

/** What an app may do: a connection with `markets:write` may change, any other only reads. */
export function mayWords(app: Pick<ConnectedApp, 'scopes'>): string {
  return app.scopes.includes('markets:write')
    ? 'Reads and changes your markets'
    : 'Reads your markets';
}

/** A day in the reader's own timezone, "8 December 2026", or nothing for a time that is not one. */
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
