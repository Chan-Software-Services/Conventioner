import type { RouteLocationRaw } from 'vue-router';

export interface Counted {
  label: string;
  value: string;
  count: number;
  to?: RouteLocationRaw;
}

export interface LedgerRow extends Counted {
  share: number;
  bar: number;
}

export function ledgerRows(entries: Counted[], total: number): LedgerRow[] {
  const largest = Math.max(0, ...entries.map((entry) => entry.count));
  return entries.map((entry) => ({
    ...entry,
    share: total ? Math.round((entry.count / total) * 100) : 0,
    bar: largest ? (entry.count / largest) * 100 : 0,
  }));
}
