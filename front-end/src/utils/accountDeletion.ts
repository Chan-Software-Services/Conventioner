import type { Market } from '@/assets/types/datatypes';

/** What `POST /delete-user` names when it refuses a person who still owns something. */
export interface DeleteRefusal {
  organizations: string[];
  markets: string[];
}

/** An owned market: its name as the refusal gives it, and its id when the list says which it is. */
export interface OwnedMarket {
  name: string;
  id: string | null;
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/** The names a 409's body holds, whatever else it holds: nothing from a body that is not an object. */
export function readDeleteRefusal(body: unknown): DeleteRefusal {
  const named = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  return { organizations: strings(named.ownedOrganizations), markets: strings(named.ownedMarkets) };
}

/**
 * The refusal names a market by its name alone, so each name is looked up in the markets the person
 * can read. A name held by one market is that market. A name held by several is told apart by who
 * owns them: the owner's id on any market of a unique name that the refusal names is the person's
 * own, and the market of the same name they own is the one meant. A name that still cannot be told
 * apart, or that no listed market holds, has no id, and is named without a link.
 */
export function linkOwnedMarkets(
  names: readonly string[],
  markets: readonly Market[],
): OwnedMarket[] {
  const owner = (market: Market) =>
    Object.entries(market.roles ?? {}).find(([, role]) => role === 'owner')?.[0];
  const heldBy = (name: string) => markets.filter((market) => market.name === name);

  const me = names
    .map((name) => heldBy(name))
    .find((held) => held.length === 1 && owner(held[0]!) !== undefined)
    ?.map(owner)[0];

  return names.map((name) => {
    const held = heldBy(name);
    if (held.length === 1) return { name, id: held[0]!.id };
    const mine = me === undefined ? [] : held.filter((market) => market.roles?.[me] === 'owner');
    return { name, id: mine.length === 1 ? mine[0]!.id : null };
  });
}
