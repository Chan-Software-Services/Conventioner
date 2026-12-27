import { describe, expect, it } from 'vitest';
import {
  filterOptions,
  filtersBeside,
  hasPlaceFilter,
  offeredFilters,
  placeFilterQuery,
  readResultFilters,
  sectionsInPlanOrder,
  sectionsOnTheGrid,
  vendorShown,
  rowStatus,
  statusCounts,
  tablesMatching,
  vendorFound,
  type MarketTableRow,
} from '@/utils/resultFilters';

function row(overrides: Partial<MarketTableRow>): MarketTableRow {
  return {
    date: '2026-11-18',
    assignment: [],
    assignmentSlots: [null, null],
    location: 'Hall',
    section: 'A',
    tableChoice: 'Half Table',
    tableCode: 'A1',
    tier: 'Gold',
    ...overrides,
  };
}

const full = row({ tableCode: 'A1', tableChoice: 'Full Table', assignmentSlots: ['a@x', 'a@x'] });
const pair = row({ tableCode: 'A2', assignmentSlots: ['b@x', 'c@x'] });
const half = row({ tableCode: 'A3', assignmentSlots: [null, 'd@x'] });
const empty = row({ tableCode: 'B1', section: 'B', tier: 'Silver' });
const otherDay = row({ tableCode: 'A1', date: '2026-11-19' });
const ROWS = [full, pair, half, empty, otherDay];

describe('a table’s status', () => {
  it('is assigned when every seat it offers is taken', () => {
    expect(rowStatus(full).label).toBe('assigned');
    expect(rowStatus(pair).label).toBe('assigned');
  });

  it('is partial when a half table has one side free, and says which', () => {
    expect(rowStatus(half)).toMatchObject({ label: 'partial', leftEmail: null, rightEmail: 'd@x' });
  });

  it('is empty with nobody in it', () => {
    expect(rowStatus(empty).label).toBe('empty');
  });
});

describe('the result filters', () => {
  it('reads every filter from the address, and nothing it does not recognise', () => {
    expect(
      readResultFilters({
        date: '2026-11-18',
        section: ['B', 'C'],
        choice: 'FULL',
        status: 'empty',
      }),
    ).toEqual({
      date: '2026-11-18',
      section: 'B',
      tier: '',
      choice: 'full',
      status: 'empty',
      search: '',
    });
    expect(readResultFilters({ choice: 'large', status: 'occupied' })).toMatchObject({
      choice: '',
      status: '',
    });
  });

  it('narrows the tables to one status', () => {
    const shown = tablesMatching(ROWS, readResultFilters({ status: 'partial' }));
    expect(shown.map((r) => r.tableCode)).toEqual(['A3']);
  });

  it('combines a status with the other filters', () => {
    const shown = tablesMatching(
      ROWS,
      readResultFilters({ status: 'empty', date: '2026-11-18', section: 'B' }),
    );
    expect(shown).toEqual([empty]);
  });

  it('counts each status under the other filters, ignoring its own', () => {
    const filters = readResultFilters({ date: '2026-11-18', status: 'empty' });
    expect(statusCounts(ROWS, filters)).toEqual({ assigned: 2, partial: 1, empty: 1 });
  });

  it('counts every table when nothing is chosen', () => {
    expect(statusCounts(ROWS, readResultFilters({}))).toEqual({
      assigned: 2,
      partial: 1,
      empty: 2,
    });
  });
});

describe('the vendor filters', () => {
  const placements = new Map([
    ['2026-11-18', { section: 'A', tier: 'Gold', tableChoice: 'Full Table' }],
    ['2026-11-19', { section: 'B', tier: 'Silver', tableChoice: 'Half Table' }],
  ]);
  const unplaced = new Map();
  const shown = (query: Record<string, string>, onlyUnassigned = false, isAssigned = true) =>
    vendorShown(placements, readResultFilters(query), { onlyUnassigned, isAssigned });

  it('shows everyone with no filter', () => {
    expect(shown({})).toBe(true);
    expect(
      vendorShown(unplaced, readResultFilters({}), { onlyUnassigned: false, isAssigned: false }),
    ).toBe(true);
  });

  it('a date is the vendors placed that day', () => {
    expect(shown({ date: '2026-11-18' })).toBe(true);
    expect(shown({ date: '2026-11-20' })).toBe(false);
  });

  it('a section or tier is where they are placed on any of their dates', () => {
    expect(shown({ section: 'B' })).toBe(true);
    expect(shown({ tier: 'Gold' })).toBe(true);
    expect(shown({ section: 'C' })).toBe(false);
  });

  it('with a date, a section or tier is where they are placed that day', () => {
    expect(shown({ date: '2026-11-18', section: 'A' })).toBe(true);
    expect(shown({ date: '2026-11-18', section: 'B' })).toBe(false);
    expect(shown({ section: 'A', tier: 'Silver' })).toBe(false);
  });

  it('the table filter is how they are placed', () => {
    expect(shown({ choice: 'half' })).toBe(true);
    expect(shown({ date: '2026-11-18', choice: 'half' })).toBe(false);
  });

  it('a vendor with no placement drops out under any of them', () => {
    const none = (query: Record<string, string>) =>
      vendorShown(unplaced, readResultFilters(query), { onlyUnassigned: false, isAssigned: false });
    expect(none({ date: '2026-11-18' })).toBe(false);
    expect(none({ tier: 'Gold' })).toBe(false);
  });

  it('ignores the table status, which is a fact about tables', () => {
    expect(shown({ status: 'empty' })).toBe(true);
  });

  it('"unassigned only" is the vendors without a table, and with a date, not placed that day', () => {
    expect(shown({}, true, true)).toBe(false);
    expect(
      vendorShown(unplaced, readResultFilters({}), { onlyUnassigned: true, isAssigned: false }),
    ).toBe(true);
    expect(shown({ date: '2026-11-20' }, true, true)).toBe(true);
    expect(shown({ date: '2026-11-18' }, true, true)).toBe(false);
  });
});

describe('the filters across the two pages', () => {
  it('carries where, and nothing that belongs to one page', () => {
    expect(
      placeFilterQuery({
        date: '2026-11-18',
        section: 'A',
        tier: 'Gold',
        choice: 'half',
        status: 'empty',
        vendor: 'a@x',
        show: 'unassigned',
        search: 'Nadia',
      }),
    ).toEqual({ date: '2026-11-18', section: 'A', tier: 'Gold', choice: 'half' });
    expect(placeFilterQuery({ choice: 'large' })).toEqual({});
  });

  it('offers only the values the tables have, in order', () => {
    expect(filterOptions(ROWS)).toEqual({
      dates: ['2026-11-18', '2026-11-19'],
      sections: ['A', 'B'],
      tiers: ['Gold', 'Silver'],
    });
  });
});

describe('the filters each page offers', () => {
  it('offers the tables every filter, and the vendors the where-filters', () => {
    expect(filtersBeside('tables')).toEqual([
      'date',
      'section',
      'tier',
      'choice',
      'status',
      'search',
    ]);
    expect(filtersBeside('vendors')).toEqual(['date', 'section', 'tier', 'choice']);
  });

  it('offers only the date beside "Unassigned only", since the rest describe a placement', () => {
    expect(filtersBeside('vendors', true)).toEqual(['date']);
  });

  it('lets go of a filter the page does not offer, so it narrows nothing and claims nothing', () => {
    const all = readResultFilters({ date: '2026-11-18', section: 'A', status: 'empty' });
    expect(offeredFilters(all, filtersBeside('vendors'))).toEqual({
      date: '2026-11-18',
      section: 'A',
      tier: '',
      choice: '',
      status: '',
      search: '',
    });
    expect(offeredFilters(all, ['date'])).toMatchObject({ section: '', status: '' });
  });

  it('knows whether any where-filter is set, and that the status is not one', () => {
    expect(hasPlaceFilter(readResultFilters({ status: 'empty' }))).toBe(false);
    expect(hasPlaceFilter(readResultFilters({ tier: 'Gold' }))).toBe(true);
  });
});

describe('the order a date lists its sections in (E30/F01/S05)', () => {
  const plan = {
    tiers: [{ name: 'Gold' }, { name: 'Silver' }, { name: 'Bronze' }],
    sections: [{ name: 'South Wing' }, { name: 'North Wing' }, { name: 'Courtyard' }],
  };

  it('lists them by tier, as the plan ranks its tiers, not by name', () => {
    const groups = [
      { section: 'Courtyard', tier: 'Bronze' },
      { section: 'North Wing', tier: 'Silver' },
      { section: 'South Wing', tier: 'Gold' },
    ];
    expect(sectionsInPlanOrder(groups, plan).map((g) => g.section)).toEqual([
      'South Wing',
      'North Wing',
      'Courtyard',
    ]);
  });

  it('within a tier, follows the plan, and puts what the plan does not know last, by name', () => {
    const groups = [
      { section: 'Zed', tier: 'Gold' },
      { section: 'North Wing', tier: 'Gold' },
      { section: 'Alpha', tier: 'Gold' },
      { section: 'South Wing', tier: 'Gold' },
    ];
    expect(sectionsInPlanOrder(groups, plan).map((g) => g.section)).toEqual([
      'South Wing',
      'North Wing',
      'Alpha',
      'Zed',
    ]);
  });
});

describe('a date’s tables in the grid’s order', () => {
  const plan = { tiers: [{ name: 'Gold' }, { name: 'Silver' }], sections: [] };

  it('groups the tables by section, sections as the plan ranks them, tables by number', () => {
    const rows = [
      row({ tableCode: 'B 1', section: 'B', tier: 'Silver', location: 'Annex' }),
      row({ tableCode: 'A 10' }),
      row({ tableCode: 'A 2' }),
    ];
    expect(
      sectionsOnTheGrid(rows, plan).map((group) => [
        group.section,
        group.tier,
        group.location,
        group.rows.map((r) => r.tableCode),
      ]),
    ).toEqual([
      ['A', 'Gold', 'Hall', ['A 2', 'A 10']],
      ['B', 'Silver', 'Annex', ['B 1']],
    ]);
  });

  it('leaves the rows it is given in their order', () => {
    const rows = [row({ tableCode: 'A 2' }), row({ tableCode: 'A 1' })];
    sectionsOnTheGrid(rows, plan);
    expect(rows.map((r) => r.tableCode)).toEqual(['A 2', 'A 1']);
  });
});

describe('the search on the results', () => {
  const SEARCH = {
    'b@x': ['Nadia O', 'Nadia Okafor', 'Ember & Ash Ceramics'],
    'd@x': ['Theo'],
  };

  it('is read from the address as typed, and matched without its surrounding spaces', () => {
    expect(readResultFilters({ search: 'Nadia ' }).search).toBe('Nadia ');
    const shown = tablesMatching(ROWS, readResultFilters({ search: '  ember ' }), SEARCH);
    expect(shown.map((r) => r.tableCode)).toEqual(['A2']);
  });

  it('keeps the tables of a vendor whose name, business or address matches', () => {
    const by = (search: string) =>
      tablesMatching(ROWS, readResultFilters({ search }), SEARCH).map((r) => r.tableCode);
    expect(by('okafor')).toEqual(['A2']);
    expect(by('ASH CERAM')).toEqual(['A2']);
    expect(by('d@')).toEqual(['A3']);
  });

  it('keeps a table whose label matches, on every date it is on', () => {
    expect(
      tablesMatching(ROWS, readResultFilters({ search: 'b1' }), SEARCH).map((r) => r.tableCode),
    ).toEqual(['B1']);
    expect(tablesMatching(ROWS, readResultFilters({ search: 'a1' }), SEARCH)).toEqual([
      full,
      otherDay,
    ]);
  });

  it('combines with the date, and the counts follow it', () => {
    const filters = readResultFilters({ search: 'a1', date: '2026-11-19' });
    expect(tablesMatching(ROWS, filters, SEARCH)).toEqual([otherDay]);
    expect(statusCounts(ROWS, filters, SEARCH)).toEqual({ assigned: 0, partial: 0, empty: 1 });
  });

  it('matches a complete address exactly, so it shows that vendor and nobody whose address holds it', () => {
    const rows = [
      row({ tableCode: 'C1', assignmentSlots: ['al@x.test', null] }),
      row({ tableCode: 'C2', assignmentSlots: ['sal@x.test', null] }),
    ];
    const search = { 'sal@x.test': ['Friend of al@x.test'] };
    const by = (words: string) =>
      tablesMatching(rows, readResultFilters({ search: words }), search).map((r) => r.tableCode);
    expect(by('al@x.test')).toEqual(['C1']);
    expect(by('AL@X.TEST ')).toEqual(['C1']);
    expect(by('al@x')).toEqual(['C1', 'C2']);
  });

  it('is not a where-filter, so it does not travel to the vendors', () => {
    expect(hasPlaceFilter(readResultFilters({ search: 'nadia' }))).toBe(false);
  });
});

describe('vendorFound', () => {
  const SEARCH = { 'ana@example.com': ['Ana Ruiz', 'Ana Ceramics'] };

  it('finds a vendor by part of their address, a name or a short answer', () => {
    expect(vendorFound('ANA@', 'ana@example.com', SEARCH)).toBe(true);
    expect(vendorFound('ruiz', 'ana@example.com', SEARCH)).toBe(true);
    expect(vendorFound('ceramics', 'ana@example.com', SEARCH)).toBe(true);
    expect(vendorFound('prints', 'ana@example.com', SEARCH)).toBe(false);
  });

  it('finds them by where they are too, when that is given', () => {
    expect(vendorFound('hall a 3', 'ana@example.com', SEARCH, ['Hall A 3', 'Hall A'])).toBe(true);
    expect(vendorFound('hall b', 'ana@example.com', SEARCH, ['Hall A 3', 'Hall A'])).toBe(false);
  });

  it('finds by a whole address that vendor alone', () => {
    expect(vendorFound('ana@example.com', 'ana@example.com', SEARCH)).toBe(true);
    expect(vendorFound('na@example.com', 'ana@example.com', SEARCH)).toBe(false);
  });

  it('finds everyone with no words', () => {
    expect(vendorFound('  ', 'ana@example.com', SEARCH)).toBe(true);
  });
});
