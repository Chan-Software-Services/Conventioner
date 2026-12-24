export type PlacementReason =
  | 'not_available'
  | 'at_their_limit'
  | 'at_market_ceiling'
  | 'no_table_at_their_tier'
  | 'taken'
  | 'free';

export interface UnplacedDate {
  email: string;
  date: string;
  reason: PlacementReason;
}

const WORDING: Record<PlacementReason, string> = {
  not_available: 'Not available on this date',
  at_their_limit: 'Already has as many dates as they asked for',
  at_market_ceiling: 'Already has as many dates as the market allows per vendor',
  no_table_at_their_tier: 'No table at a tier they accept',
  taken: 'Every table they accept is taken',
  free: 'A table is free - they could be assigned',
};

export function placementReasonText(reason: PlacementReason | undefined): string {
  if (!reason) return 'Not assigned';
  return WORDING[reason] ?? 'Not assigned';
}

export function reasonIsActionable(reason: PlacementReason | undefined): boolean {
  return reason === 'free';
}

export function reasonIndex(unplaced: readonly UnplacedDate[]): Map<string, PlacementReason> {
  const index = new Map<string, PlacementReason>();
  for (const entry of unplaced) {
    index.set(`${entry.email.trim().toLowerCase()}|${entry.date}`, entry.reason);
  }
  return index;
}

export type PlacementOverride = 'not_approved' | 'tier' | 'date' | 'table_choice' | 'max_dates';

export interface OverriddenPlacement {
  email: string;
  date: string;
  tableCode: string;
  overrides: PlacementOverride[];
}

const OVERRIDE_WORDING: Record<Exclude<PlacementOverride, 'not_approved'>, string> = {
  tier: 'a tier they did not accept, which sets their price',
  date: 'a date they did not offer',
  table_choice: 'a table size they did not ask for',
  max_dates: 'more dates than they asked for',
};

const OVERRIDE_ORDER = ['tier', 'date', 'table_choice', 'max_dates'] as const;

export function overrideText(overrides: readonly PlacementOverride[] | undefined): string {
  const named = OVERRIDE_ORDER.filter((o) => overrides?.includes(o)).map(
    (o) => OVERRIDE_WORDING[o],
  );
  if (overrides?.includes('not_approved')) {
    const crossed = named.length ? `, and against their answer: ${named.join('; ')}` : '';
    return `Assigned by hand, though not approved${crossed}`;
  }
  if (named.length === 0) return '';
  return `Assigned by hand against their answer: ${named.join('; ')}`;
}

export function overrideIndex(
  overridden: readonly OverriddenPlacement[],
): Map<string, PlacementOverride[]> {
  const index = new Map<string, PlacementOverride[]>();
  for (const entry of overridden) {
    index.set(`${entry.email.trim().toLowerCase()}|${entry.date}`, entry.overrides ?? []);
  }
  return index;
}
