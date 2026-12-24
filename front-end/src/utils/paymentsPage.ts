import type { LocationQuery, LocationQueryValue } from 'vue-router';
import { api } from '@/utils/api';
import type { BalanceState } from '@/utils/payments';
import { vendorHeadline, vendorMatches, type VendorNames } from '@/utils/vendorIdentity';

export interface PaymentsVendor {
  email: string;
  owedCents: number;
  paidCents: number;
  balanceState: BalanceState | null;
  compares: boolean;
}

export interface PaymentsFigures {
  owedCents: number;
  paidCents: number;
  stillOwedCents: number;
  paidMoreCents: number;
}

export interface MarketPayments {
  currency: string | null;
  offersPaymentStates: boolean;
  vendors: PaymentsVendor[];
  totals: PaymentsFigures;
  byTier: (PaymentsFigures & { tier: string | null })[];
  byDate: (PaymentsFigures & { date: string | null })[];
}

export async function loadMarketPayments(marketId: string): Promise<MarketPayments> {
  return (await api.get<MarketPayments>(`/markets/${encodeURIComponent(marketId)}/payments`)).data;
}

export type PaymentsShown = BalanceState;

export const PAYMENTS_SHOWN: readonly { id: PaymentsShown; label: string }[] = [
  { id: 'owes', label: 'Owes' },
  { id: 'paid', label: 'Paid in full' },
  { id: 'over', label: 'Paid more than owed' },
];

type QueryValue = LocationQueryValue | LocationQueryValue[] | undefined;

type Owing = Pick<MarketPayments, 'offersPaymentStates' | 'vendors'> | null | undefined;

export function owingCounted(payments: Owing): boolean {
  return !!payments?.offersPaymentStates;
}

export function paidOwingNothing(payments: Owing): boolean {
  return !!payments?.vendors.some((v) => v.paidCents > 0 && !v.compares);
}

export function paymentsFilters(payments: Owing): readonly { id: PaymentsShown; label: string }[] {
  return owingCounted(payments) ? PAYMENTS_SHOWN : [];
}

export function paymentsShownFrom(value: QueryValue, payments: Owing): PaymentsShown | null {
  return paymentsFilters(payments).find((f) => f.id === value)?.id ?? null;
}

export function vendorShownIn(vendor: PaymentsVendor, shown: PaymentsShown | null): boolean {
  return !shown || vendor.balanceState === shown;
}

export type PaymentsSortKey = 'vendor' | 'owed' | 'paid' | 'difference';
export interface PaymentsSort {
  key: PaymentsSortKey;
  descending: boolean;
}

const SORT_KEYS: readonly PaymentsSortKey[] = ['vendor', 'owed', 'paid', 'difference'];
const DEFAULT_SORT: PaymentsSort = { key: 'vendor', descending: false };

export function paymentsSortFrom(query: LocationQuery): PaymentsSort {
  const key = SORT_KEYS.find((k) => k === query.sort);
  return key ? { key, descending: query.order === 'desc' } : DEFAULT_SORT;
}

export function paymentsSortQuery(
  sort: PaymentsSort,
  key: PaymentsSortKey,
): { sort?: PaymentsSortKey; order?: 'desc' } {
  const descending = sort.key === key ? !sort.descending : key !== 'vendor';
  if (key === DEFAULT_SORT.key && descending === DEFAULT_SORT.descending) return {};
  return descending ? { sort: key, order: 'desc' } : { sort: key };
}

function amount(vendor: PaymentsVendor, key: Exclude<PaymentsSortKey, 'vendor'>): number {
  if (key === 'owed') return vendor.owedCents;
  if (key === 'paid') return vendor.paidCents;
  return vendor.owedCents - vendor.paidCents;
}

export function shownVendors(
  vendors: readonly PaymentsVendor[],
  {
    shown,
    search,
    names,
    legalNames = {},
  }: {
    shown: PaymentsShown | null;
    search: string;
    names: VendorNames;
    legalNames?: VendorNames;
  },
  sort: PaymentsSort,
): PaymentsVendor[] {
  const label = (v: PaymentsVendor) => vendorHeadline(v.email, names).toLowerCase();
  const byVendor = (a: PaymentsVendor, b: PaymentsVendor) => label(a).localeCompare(label(b));
  const order = sort.descending ? -1 : 1;
  return vendors
    .filter((v) => vendorShownIn(v, shown) && vendorMatches(search, v.email, names, legalNames))
    .sort((a, b) => {
      if (sort.key === 'vendor') return order * byVendor(a, b);
      return order * (amount(a, sort.key) - amount(b, sort.key)) || byVendor(a, b);
    });
}
