import type { LocationQuery, LocationQueryRaw } from 'vue-router';
import { type Market, MarketPhase } from '@/assets/types/datatypes';
import { effectivePhase, phaseSpine } from '@/utils/phase';

export type MarketSort = 'date' | 'name' | 'created';

export const MARKET_SORTS: ReadonlyArray<{ value: MarketSort; label: string }> = [
  { value: 'date', label: 'Market date' },
  { value: 'name', label: 'Name' },
  { value: 'created', label: 'Created' },
];

export interface MarketListQuery {
  search: string;
  organizationId: string | null;
  phases: MarketPhase[];
  sort: MarketSort;
}

export const DEFAULT_MARKET_LIST_QUERY: Readonly<MarketListQuery> = Object.freeze({
  search: '',
  organizationId: null,
  phases: [],
  sort: 'date',
});

const KNOWN_PHASES = new Set<string>(Object.values(MarketPhase));

export const FILTERABLE_PHASES: readonly MarketPhase[] = phaseSpine().filter(
  (phase): phase is MarketPhase => KNOWN_PHASES.has(phase),
);

function folded(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

export function nameHolds(name: string, words: string): boolean {
  return folded(name).includes(folded(words));
}

function byName(a: Market, b: Market): number {
  return folded(a.name ?? '').localeCompare(folded(b.name ?? ''));
}

function datePlace(market: Market, today: string): [number, string] {
  const dates = (market.setupObject?.marketDates ?? [])
    .map((d) => d.date)
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(String(date ?? '')))
    .sort();
  if (dates.length === 0) return [2, ''];
  const next = dates.find((date) => date >= today);
  return next ? [0, next] : [1, dates[dates.length - 1]];
}

function byDate(today: string) {
  return (a: Market, b: Market): number => {
    const [groupA, keyA] = datePlace(a, today);
    const [groupB, keyB] = datePlace(b, today);
    if (groupA !== groupB) return groupA - groupB;
    const order = groupA === 1 ? keyB.localeCompare(keyA) : keyA.localeCompare(keyB);
    return order || byName(a, b);
  };
}

function createdTime(market: Market): number {
  const time = Date.parse(market.creationDate ?? '');
  return Number.isNaN(time) ? -Infinity : time;
}

function byCreated(a: Market, b: Market): number {
  return createdTime(b) - createdTime(a) || byName(a, b);
}

export function viewMarkets(markets: Market[], query: MarketListQuery, today: string): Market[] {
  const search = folded(query.search);
  const matching = markets.filter(
    (market) =>
      (!search || nameHolds(market.name ?? '', search)) &&
      (!query.organizationId || market.organizationId === query.organizationId) &&
      (query.phases.length === 0 ||
        (query.phases as string[]).includes(effectivePhase(market.phase))),
  );
  const compare =
    query.sort === 'name' ? byName : query.sort === 'created' ? byCreated : byDate(today);
  return matching.sort(compare);
}

export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function first(value: LocationQuery[string] | undefined): string {
  const one = Array.isArray(value) ? value[0] : value;
  return one ?? '';
}

export function marketListQueryFromRoute(
  route: LocationQuery,
  organizationIds: readonly string[] | null,
): MarketListQuery {
  const org = first(route.org);
  const phases = new Set(first(route.phase).split(','));
  const sort = first(route.sort);
  return {
    search: first(route.q),
    organizationId: org && (!organizationIds || organizationIds.includes(org)) ? org : null,
    phases: FILTERABLE_PHASES.filter((phase) => phases.has(phase)),
    sort: MARKET_SORTS.some((s) => s.value === sort)
      ? (sort as MarketSort)
      : DEFAULT_MARKET_LIST_QUERY.sort,
  };
}

export function marketListQueryToRoute(query: MarketListQuery): LocationQueryRaw {
  const route: LocationQueryRaw = {};
  if (query.search) route.q = query.search;
  if (query.organizationId) route.org = query.organizationId;
  if (query.phases.length) {
    route.phase = FILTERABLE_PHASES.filter((phase) => query.phases.includes(phase)).join(',');
  }
  if (query.sort !== DEFAULT_MARKET_LIST_QUERY.sort) route.sort = query.sort;
  return route;
}
