import * as applications from './applications';
import * as applying from './applying';
import * as assignment from './assignment';
import * as discord from './discord';
import * as door from './door';
import * as lifecycle from './lifecycle';
import * as organization from './organization';
import * as payments from './payments';
import * as people from './people';
import * as publicMap from './publicMap';
import * as setup from './setup';
import * as vendors from './vendors';
import type { MarketHistoryEntry } from '@/utils/marketHistory';
import type { HistoryArea, HistoryReader } from './shared';

const AREAS: Readonly<Record<string, HistoryArea>> = {
  applications,
  applying,
  assignment,
  discord,
  door,
  lifecycle,
  organization,
  payments,
  people,
  publicMap,
  setup,
  vendors,
};

export function merged<T>(
  what: string,
  tables: Readonly<Record<string, Readonly<Partial<Record<string, T>>> | undefined>>,
): Readonly<Partial<Record<string, T>>> {
  const table: Partial<Record<string, T>> = {};
  const owner: Record<string, string> = {};
  for (const [area, own] of Object.entries(tables)) {
    for (const [key, value] of Object.entries(own ?? {})) {
      if (key in owner) {
        throw new Error(
          `The history's ${what} "${key}" is defined by both ${owner[key]} and ${area}`,
        );
      }
      owner[key] = area;
      table[key] = value;
    }
  }
  return table;
}

function each<K extends keyof HistoryArea>(part: K) {
  return Object.fromEntries(Object.entries(AREAS).map(([area, exports]) => [area, exports[part]]));
}

export const HISTORY_READERS: Readonly<Partial<Record<string, HistoryReader>>> = merged(
  'reader',
  each('readers'),
);

export const NAMED_VALUES = merged('named value', each('namedValues'));

export const WORDED_VALUES = merged('worded value', each('wordedValues'));

export function readerKeys(entry: Pick<MarketHistoryEntry, 'action' | 'kind'>): string[] {
  const kind = entry.kind ?? '';
  return [
    ...new Set([
      ...(entry.action === 'assign' && assignment.isPlacementKind(entry.kind)
        ? [`assign/${kind}`]
        : []),
      `*/${kind}`,
      `${entry.action}/${kind}`,
      `${entry.action}/*`,
    ]),
  ];
}

export function readersOf(entry: Pick<MarketHistoryEntry, 'action' | 'kind'>): HistoryReader[] {
  return readerKeys(entry).flatMap((key) => HISTORY_READERS[key] ?? []);
}
