import { describe, expect, it } from 'vitest';
import type { Market } from '@/assets/types/datatypes';
import { linkOwnedMarkets, readDeleteRefusal } from '@/utils/accountDeletion';

/** A market as the list serves it: its name, and who holds which role on it. */
function listed(id: string, name: string, roles: Record<string, string>): Market {
  return { id, name, roles } as unknown as Market;
}

describe('readDeleteRefusal', () => {
  it('reads the organizations and the markets the refusal names', () => {
    expect(
      readDeleteRefusal({
        msg: 'Transfer ownership of Harbour before deleting this account.',
        ownedOrganizations: ['Harbour'],
        ownedMarkets: ['Spring', 'Autumn'],
      }),
    ).toEqual({ organizations: ['Harbour'], markets: ['Spring', 'Autumn'] });
  });

  it('reads a refusal that names only one kind', () => {
    expect(readDeleteRefusal({ msg: 'x', ownedMarkets: ['Spring'] })).toEqual({
      organizations: [],
      markets: ['Spring'],
    });
  });

  it('keeps only strings, and reads nothing from a body that is not an object', () => {
    expect(
      readDeleteRefusal({ ownedOrganizations: ['A', 3, null], ownedMarkets: 'Spring' }),
    ).toEqual({
      organizations: ['A'],
      markets: [],
    });
    expect(readDeleteRefusal(null)).toEqual({ organizations: [], markets: [] });
    expect(readDeleteRefusal('nope')).toEqual({ organizations: [], markets: [] });
  });
});

describe('linkOwnedMarkets', () => {
  it('gives each name the id of the market of that name', () => {
    const markets = [
      listed('m1', 'Spring', { me: 'owner' }),
      listed('m2', 'Autumn', { me: 'owner' }),
      listed('m3', 'Winter', { other: 'owner', me: 'viewer' }),
    ];
    expect(linkOwnedMarkets(['Autumn', 'Spring'], markets)).toEqual([
      { name: 'Autumn', id: 'm2' },
      { name: 'Spring', id: 'm1' },
    ]);
  });

  it('tells two markets of one name apart by who owns them, once one owned market names the person', () => {
    const markets = [
      listed('m1', 'Spring', { other: 'owner', me: 'viewer' }),
      listed('m2', 'Spring', { me: 'owner' }),
      listed('m3', 'Autumn', { me: 'owner' }),
    ];
    expect(linkOwnedMarkets(['Spring', 'Autumn'], markets)).toEqual([
      { name: 'Spring', id: 'm2' },
      { name: 'Autumn', id: 'm3' },
    ]);
  });

  it('leaves a name unlinked when it cannot say which market is meant, or none is listed', () => {
    const markets = [
      listed('m1', 'Spring', { a: 'owner' }),
      listed('m2', 'Spring', { b: 'owner' }),
    ];
    expect(linkOwnedMarkets(['Spring', 'Gone'], markets)).toEqual([
      { name: 'Spring', id: null },
      { name: 'Gone', id: null },
    ]);
  });
});
