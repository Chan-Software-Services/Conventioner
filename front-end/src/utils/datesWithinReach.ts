import { AVAILABLE_DATES_KEY, MAX_DATES_KEY } from '@/utils/essentialFields';

export function datesWithinReach(
  answers: Record<string, unknown>,
  marketDates: readonly string[],
  ceiling: number | null | undefined,
): number {
  const offered = new Set(marketDates);
  const available = answers[AVAILABLE_DATES_KEY];
  let reach = Array.isArray(available)
    ? new Set(available.filter((date) => offered.has(String(date)))).size
    : 0;
  const own = Number(answers[MAX_DATES_KEY]);
  if (Number.isFinite(own) && own > 0) reach = Math.min(reach, own);
  if (ceiling != null && ceiling > 0) reach = Math.min(reach, ceiling);
  return reach;
}

export function datesTheyNeed(
  vendor: { answers: Record<string, unknown>; added: boolean },
  marketDates: readonly string[],
  ceiling: number | null | undefined,
): number {
  return vendor.added ? marketDates.length : datesWithinReach(vendor.answers, marketDates, ceiling);
}
