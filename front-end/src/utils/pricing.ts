import type { PriceGroup, PricingObject, TierPrice } from '@/assets/types/datatypes';

export const CURRENCIES: readonly { code: string; name: string }[] = [
  { code: 'CAD', name: 'Canadian dollars' },
  { code: 'USD', name: 'US dollars' },
  { code: 'EUR', name: 'Euros' },
  { code: 'GBP', name: 'Pounds sterling' },
  { code: 'AUD', name: 'Australian dollars' },
  { code: 'NZD', name: 'New Zealand dollars' },
];

export const UNPRICED: PricingObject = {
  currency: 'CAD',
  halfTablePercent: 50,
  groups: [],
  everyoneElse: [],
};

export const EVERYONE_ELSE = 'Everyone else';

export function groupsOf(pricing: PricingObject | null | undefined): PriceGroup[] {
  return pricing?.groups ?? [];
}

export function groupNameProblem(
  name: string,
  names: readonly string[],
  index: number,
): string | null {
  const key = name.trim().toLowerCase();
  if (!key) return 'Name this group.';
  if (key === EVERYONE_ELSE.toLowerCase()) return `"${EVERYONE_ELSE}" is the last row.`;
  const taken = names.some((other, i) => i !== index && other.trim().toLowerCase() === key);
  return taken ? 'Another group is called this.' : null;
}

const MOST_CENTS = 10_000_000;

export function formatPrice(cents: number, currency: string): string {
  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function priceLine(
  assignment: {
    tier: string;
    tableChoice: string;
    priceCents?: number | null;
    priceGroup?: string | null;
  },
  currency: string,
): string | null {
  if (assignment.priceCents == null) return null;
  const size = /half/i.test(assignment.tableChoice) ? 'half table' : 'full table';
  const parts = [
    assignment.tier.trim(),
    size,
    assignment.priceGroup ?? '',
    formatPrice(assignment.priceCents, currency),
  ].filter(Boolean);
  const line = parts.join(', ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

const CURRENCY_SIGNS: readonly string[] = [
  ...new Set(CURRENCIES.map(({ code }) => formatPrice(0, code).replace(/[\d.,\s]+$/, ''))),
];

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const AMOUNT = new RegExp(
  `^(?:(?:${CURRENCY_SIGNS.map(escaped).join('|')})\\s*)?(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d{1,2}))?$`,
);

export function centsFromText(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const match = AMOUNT.exec(trimmed);
  if (!match) return undefined;
  const cents =
    Number(match[1].replaceAll(',', '')) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return cents <= MOST_CENTS ? cents : undefined;
}

export function focusedAmountText(text: string): string {
  const cents = centsFromText(text);
  return cents === undefined ? text : priceText(cents);
}

export function leftAmountText(text: string, currency: string): string {
  const cents = centsFromText(text);
  if (cents === undefined) return text;
  return cents === null ? '' : formatPrice(cents, currency);
}

export function percentFromText(text: string): number | undefined {
  const trimmed = text.trim();
  if (!/^\d{1,3}$/.test(trimmed)) return undefined;
  const percent = Number(trimmed);
  return percent <= 100 ? percent : undefined;
}

export function priceText(cents: number | null | undefined): string {
  if (cents == null) return '';
  return (cents / 100).toFixed(2);
}

export function tierRenamed(
  before: readonly string[],
  after: readonly string[],
): readonly [string, string] | null {
  if (before.length !== after.length) return null;
  const changed = before.flatMap((name, i) => (name !== after[i] ? [i] : []));
  if (changed.length !== 1) return null;
  const [from, to] = [before[changed[0]], after[changed[0]]];
  return after.includes(from) ? null : [from, to];
}

function pricesAfterTierChange(
  prices: TierPrice[],
  before: readonly string[],
  after: readonly string[],
): TierPrice[] {
  let moved = prices;
  const renamed = tierRenamed(before, after);
  if (renamed) {
    const [from, to] = renamed;
    if (!moved.some((price) => price.tier === to)) {
      moved = moved.map((price) => (price.tier === from ? { ...price, tier: to } : price));
    }
  }
  const tiers = new Set(after);
  const kept = moved.filter(
    (price, i) => tiers.has(price.tier) && moved.findIndex((p) => p.tier === price.tier) === i,
  );
  const same = kept.length === prices.length && kept.every((price, i) => price === prices[i]);
  return same ? prices : kept;
}

export function pricingAfterTierChange<P extends PricingObject | null | undefined>(
  pricing: P,
  before: readonly string[],
  after: readonly string[],
): P {
  if (!pricing) return pricing;
  const everyoneElse = pricesAfterTierChange(pricing.everyoneElse, before, after);
  const groups = groupsOf(pricing).map((group) => {
    const prices = pricesAfterTierChange(group.prices, before, after);
    return prices === group.prices ? group : { ...group, prices };
  });
  const same =
    everyoneElse === pricing.everyoneElse &&
    groups.every((group, i) => group === groupsOf(pricing)[i]);
  if (same) return pricing;
  return { ...pricing, everyoneElse, ...(pricing.groups ? { groups } : {}) } as P;
}
