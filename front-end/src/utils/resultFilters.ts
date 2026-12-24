export interface MarketTableRow {
  date: string;
  assignment: string[];
  assignmentSlots: (string | null)[];
  location: string;
  section: string;
  tableChoice: string;
  tableCode: string;
  tier: string;
}

export const TABLE_STATUSES = ['assigned', 'partial', 'empty'] as const;
export type TableStatus = (typeof TABLE_STATUSES)[number];

export type ChoiceFilter = 'full' | 'half' | '';

export interface ResultFilters {
  date: string;
  section: string;
  tier: string;
  choice: ChoiceFilter;
  status: TableStatus | '';
  search: string;
}

export type VendorSearch = Readonly<Record<string, readonly string[]>>;

export type ResultFilterName = keyof ResultFilters;

function firstValue(raw: unknown): string {
  if (Array.isArray(raw)) {
    const first = raw.find((v) => typeof v === 'string' && v.length > 0);
    return typeof first === 'string' ? first : '';
  }
  return typeof raw === 'string' ? raw : '';
}

export function readResultFilters(query: Record<string, unknown>): ResultFilters {
  const choice = firstValue(query.choice).toLowerCase();
  const status = firstValue(query.status).toLowerCase();
  return {
    date: firstValue(query.date),
    section: firstValue(query.section),
    tier: firstValue(query.tier),
    choice: choice === 'full' || choice === 'half' ? choice : '',
    status: (TABLE_STATUSES as readonly string[]).includes(status) ? (status as TableStatus) : '',
    search: firstValue(query.search),
  };
}

export interface RowStatus {
  label: TableStatus;
  leftEmail: string | null;
  rightEmail: string | null;
  isFull: boolean;
}

export function rowStatus(row: MarketTableRow): RowStatus {
  const isFull = row.tableChoice.toLowerCase().includes('full');
  const left = row.assignmentSlots?.[0] ?? null;
  const right = row.assignmentSlots?.[1] ?? null;

  if (!left && !right) {
    return { label: 'empty', leftEmail: null, rightEmail: null, isFull };
  }

  if (isFull) {
    const email = left ?? right;
    return { label: 'assigned', leftEmail: email, rightEmail: email, isFull };
  }

  const filled = (left ? 1 : 0) + (right ? 1 : 0);
  return {
    label: filled === 2 ? 'assigned' : 'partial',
    leftEmail: left,
    rightEmail: right,
    isFull,
  };
}

function matchesChoice(tableChoice: string, filter: ChoiceFilter): boolean {
  if (!filter) return true;
  return tableChoice.toLowerCase().includes(filter);
}

export interface VendorPlacement {
  section: string;
  tier: string;
  tableChoice: string;
}

function placeMatches(place: VendorPlacement, filters: ResultFilters): boolean {
  return (
    (!filters.section || place.section === filters.section) &&
    (!filters.tier || place.tier === filters.tier) &&
    matchesChoice(place.tableChoice, filters.choice)
  );
}

const WHOLE_ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function vendorFound(
  words: string,
  address: string,
  search: VendorSearch,
  where: readonly string[] = [],
): boolean {
  const needle = words.trim().toLowerCase();
  if (!needle) return true;
  const vendor = address.trim().toLowerCase();
  if (WHOLE_ADDRESS.test(needle)) return vendor === needle;
  const found = (text: string) => text.toLowerCase().includes(needle);
  return found(vendor) || (search[vendor] ?? []).some(found) || where.some(found);
}

function matchesSearch(row: MarketTableRow, needle: string, search: VendorSearch): boolean {
  if (!needle) return true;
  if (!WHOLE_ADDRESS.test(needle) && row.tableCode.toLowerCase().includes(needle)) return true;
  return (row.assignmentSlots ?? []).some((email) => !!email && vendorFound(needle, email, search));
}

function placeMatcher(filters: ResultFilters, search: VendorSearch) {
  const needle = filters.search.trim().toLowerCase();
  return (row: MarketTableRow) =>
    (!filters.date || row.date === filters.date) &&
    placeMatches(row, filters) &&
    matchesSearch(row, needle, search);
}

export function tablesMatching(
  rows: MarketTableRow[],
  filters: ResultFilters,
  search: VendorSearch = {},
): MarketTableRow[] {
  const matchesPlace = placeMatcher(filters, search);
  return rows.filter(
    (row) => matchesPlace(row) && (!filters.status || rowStatus(row).label === filters.status),
  );
}

export function statusCounts(
  rows: MarketTableRow[],
  filters: ResultFilters,
  search: VendorSearch = {},
): Record<TableStatus, number> {
  const counts: Record<TableStatus, number> = { assigned: 0, partial: 0, empty: 0 };
  const matchesPlace = placeMatcher(filters, search);
  for (const row of rows) {
    if (matchesPlace(row)) counts[rowStatus(row).label] += 1;
  }
  return counts;
}

export const PLACE_FILTERS = [
  'date',
  'section',
  'tier',
  'choice',
] as const satisfies readonly ResultFilterName[];

export function hasPlaceFilter(filters: ResultFilters): boolean {
  return PLACE_FILTERS.some((name) => Boolean(filters[name]));
}

export function placeFilterQuery(query: Record<string, unknown>): Record<string, string> {
  const filters = readResultFilters(query);
  const carried: Record<string, string> = {};
  for (const name of PLACE_FILTERS) {
    if (filters[name]) carried[name] = filters[name];
  }
  return carried;
}

export interface FilterOptions {
  dates: string[];
  sections: string[];
  tiers: string[];
}

export function filterOptions(
  rows: Pick<MarketTableRow, 'date' | 'section' | 'tier'>[],
): FilterOptions {
  const distinct = (pick: (row: (typeof rows)[number]) => string) =>
    Array.from(new Set(rows.map(pick).filter(Boolean))).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );
  return {
    dates: distinct((row) => row.date),
    sections: distinct((row) => row.section),
    tiers: distinct((row) => row.tier),
  };
}

export function vendorShown(
  placements: Map<string, VendorPlacement>,
  filters: ResultFilters,
  vendor: { onlyUnassigned: boolean; isAssigned: boolean },
): boolean {
  if (vendor.onlyUnassigned) {
    return filters.date ? !placements.has(filters.date) : !vendor.isAssigned;
  }
  if (!hasPlaceFilter(filters)) return true;

  const candidates = filters.date
    ? [placements.get(filters.date)].filter((p): p is VendorPlacement => Boolean(p))
    : [...placements.values()];
  return candidates.some((place) => placeMatches(place, filters));
}

export type VendorsShown = 'unassigned' | 'rejected' | null;

export function vendorsShownFrom(query: unknown): VendorsShown {
  return query === 'unassigned' || query === 'rejected' ? query : null;
}

export function inVendorsShown(
  vendor: { needsATable: boolean; rejected: boolean },
  shown: VendorsShown,
): boolean {
  if (shown === 'unassigned') return vendor.needsATable;
  if (shown === 'rejected') return vendor.rejected;
  return true;
}

export function filtersBeside(
  page: 'tables' | 'vendors',
  onlyUnassigned = false,
): ResultFilterName[] {
  if (page === 'tables') return [...PLACE_FILTERS, 'status', 'search'];
  return onlyUnassigned ? ['date'] : [...PLACE_FILTERS];
}

export function offeredFilters(filters: ResultFilters, offered: ResultFilterName[]): ResultFilters {
  const kept = { ...filters };
  for (const name of Object.keys(kept) as ResultFilterName[]) {
    if (!offered.includes(name)) (kept[name] as string) = '';
  }
  return kept;
}

export function sectionsInPlanOrder<T extends { section: string; tier?: string }>(
  groups: T[],
  plan: { tiers?: { name: string }[]; sections?: { name: string }[] } | null | undefined,
): T[] {
  const rank = (names: string[], name: string | undefined) => {
    const at = name === undefined ? -1 : names.indexOf(name);
    return at === -1 ? names.length : at;
  };
  const tiers = (plan?.tiers ?? []).map((tier) => tier.name);
  const sections = (plan?.sections ?? []).map((section) => section.name);
  return [...groups].sort(
    (a, b) =>
      rank(tiers, a.tier) - rank(tiers, b.tier) ||
      rank(sections, a.section) - rank(sections, b.section) ||
      a.section.localeCompare(b.section),
  );
}

export interface GridSection {
  section: string;
  location: string;
  tier: string;
  rows: MarketTableRow[];
}

export function sectionsOnTheGrid(
  rows: readonly MarketTableRow[],
  plan: Parameters<typeof sectionsInPlanOrder>[1],
): GridSection[] {
  const sections = new Map<string, GridSection>();
  for (const row of rows) {
    let group = sections.get(row.section);
    if (!group) {
      group = { section: row.section, location: row.location, tier: row.tier, rows: [] };
      sections.set(row.section, group);
    }
    group.rows.push(row);
  }
  const ordered = sectionsInPlanOrder([...sections.values()], plan);
  for (const group of ordered) {
    group.rows.sort((a, b) => a.tableCode.localeCompare(b.tableCode, undefined, { numeric: true }));
  }
  return ordered;
}
