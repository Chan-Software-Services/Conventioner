import type { LocationQuery } from 'vue-router';

export function withoutQueryKey(query: LocationQuery, key: string): LocationQuery {
  const next = { ...query };
  delete next[key];
  return next;
}
