import type { Market } from '@/assets/types/datatypes';
import { api, getApiErrorStatus } from '@/utils/api';

/**
 * Deleting the signed-in account, from Your account (T874): `POST /delete-user` takes the address
 * and deletes only the account the session belongs to. It answers 200 with the account gone, or 409
 * with what stands in the way, and deletes nothing.
 */
export async function deleteAccount(email: string): Promise<void> {
  await api.post('/delete-user', { email });
}

/** What the server named when it refused to delete an account: who stands in the way, by name. */
export interface OwnershipRefusal {
  organizations: string[];
  markets: string[];
}

function names(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((name): name is string => typeof name === 'string')
    : [];
}

/**
 * The organizations and markets a 409 from `deleteAccount` names, or null for any other failure,
 * which is not the account's ownership. The server's `ownedOrganizations` and `ownedMarkets` are
 * lists of names, since the refusal is a sentence first; an answer naming neither is read as
 * naming none, and the sentence is the server's own to say.
 */
export function ownershipRefusal(error: unknown): OwnershipRefusal | null {
  if (getApiErrorStatus(error) !== 409) return null;
  const data = (error as { response?: { data?: Record<string, unknown> } }).response?.data;
  return { organizations: names(data?.ownedOrganizations), markets: names(data?.ownedMarkets) };
}

/** An owned market as the refusal lists it: its name, and its address when the name settles which. */
export interface OwnedMarket {
  name: string;
  /** The market's id, null when no market of the reader's, or more than one, has that name. */
  id: string | null;
}

/**
 * Each name the refusal gave, with the market's id from the list the reader can reach. The refusal
 * carries names alone, so a name that two markets share cannot be told apart, and is shown with no
 * link rather than a link that may lead to the wrong market.
 */
export function ownedMarkets(
  named: readonly string[],
  reachable: readonly Market[],
): OwnedMarket[] {
  return named.map((name) => {
    const same = reachable.filter((market) => market.name === name);
    return { name, id: same.length === 1 ? (same[0]?.id ?? null) : null };
  });
}
