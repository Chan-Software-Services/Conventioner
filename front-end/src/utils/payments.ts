import type { InjectionKey } from 'vue';
import { api, getApiErrorStatus } from '@/utils/api';
import { formatPrice } from '@/utils/pricing';
import { getTimestampDate } from '@/utils/utils';

export const PAYMENT_WRITTEN: InjectionKey<() => void> = Symbol('paymentWritten');

export const PAYMENT_METHODS: readonly { id: PaymentMethod; label: string }[] = [
  { id: 'e-transfer', label: 'E-transfer' },
  { id: 'cash', label: 'Cash' },
];

export type PaymentMethod = 'e-transfer' | 'cash';

export interface PaymentLine {
  date: string;
  tableCode: string;
  tier: string;
  tableChoice: string;
  group?: string | null;
  priceCents: number | null;
  owedCents: number | null;
  owedSetBy: string | null;
  owedSetAt: string | null;
  owedByFree?: boolean;
  freed: boolean;
  freedAt: string | null;
  freedBy: string | null;
}

export interface Payment {
  id: string;
  kind: 'payment' | 'refund';
  cents: number;
  method: PaymentMethod;
  paidOn: string;
  note: string;
  recordedBy: string;
  recordedAt: string;
  editedBy: string | null;
  editedAt: string | null;
  removedBy: string | null;
  removedAt: string | null;
}

export type BalanceState = 'owes' | 'paid' | 'over';

export interface VendorAccount {
  currency: string | null;
  lines: PaymentLine[];
  payments: Payment[];
  owedCents: number;
  paidCents: number;
  balanceState: BalanceState | null;
  compares: boolean;
}

export interface NewPayment {
  cents: number;
  method: PaymentMethod;
  paidOn: string;
  note: string;
}

const DEFAULT_CURRENCY = 'CAD';

export function currencyOf(account: Pick<VendorAccount, 'currency'>): string {
  return account.currency ?? DEFAULT_CURRENCY;
}

export function money(cents: number, account: Pick<VendorAccount, 'currency'>): string {
  const amount = formatPrice(Math.abs(cents), currencyOf(account));
  return cents < 0 ? `-${amount}` : amount;
}

type Served = Pick<VendorAccount, 'currency' | 'owedCents' | 'paidCents' | 'balanceState'>;

export function balanceText(account: Served): string {
  switch (account.balanceState) {
    case 'owes':
      return `Owes ${money(account.owedCents - account.paidCents, account)}`;
    case 'paid':
      return 'Paid in full';
    case 'over':
      return `Paid ${money(account.paidCents - account.owedCents, account)} more than owed`;
    default:
      return account.paidCents ? `Paid ${money(account.paidCents, account)}` : 'Nothing owed';
  }
}

const BALANCE_CHIP: Record<BalanceState, string> = {
  owes: 'chip--attention',
  paid: 'chip--positive',
  over: 'chip--informational',
};

export function balanceChip(state: BalanceState | null): string {
  return state ? BALANCE_CHIP[state] : 'chip--neutral';
}

export function seatText(line: PaymentLine): string {
  const size = /half/i.test(line.tableChoice) ? 'half table' : 'full table';
  return [line.tableCode, line.tier.trim(), size, line.group ?? ''].filter(Boolean).join(', ');
}

export function lineSource(line: PaymentLine): { text: string; freedOn: string | null } {
  if (!line.freed) return { text: seatText(line), freedOn: null };
  return {
    text: `${seatText(line)} - table freed`,
    freedOn: line.freedAt ? getTimestampDate(line.freedAt) : null,
  };
}

export function entryText(payment: Payment): string {
  if (payment.kind === 'refund') {
    return `Refund by ${methodLabel(payment.method).toLowerCase()}, given`;
  }
  return `${methodLabel(payment.method)}, paid`;
}

export function entryChange(payment: Payment): { verb: string; by: string; at: string } | null {
  if (payment.removedAt) {
    return { verb: 'Removed', by: payment.removedBy ?? '', at: payment.removedAt };
  }
  if (payment.editedAt) return { verb: 'Edited', by: payment.editedBy ?? '', at: payment.editedAt };
  return null;
}

export function methodLabel(method: PaymentMethod): string {
  return PAYMENT_METHODS.find((m) => m.id === method)?.label ?? method;
}

export function today(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function accountPath(marketId: string, email: string): string {
  return `/markets/${encodeURIComponent(marketId)}/payments/${encodeURIComponent(email)}`;
}

export async function loadAccount(marketId: string, email: string): Promise<VendorAccount> {
  return (await api.get<VendorAccount>(accountPath(marketId, email))).data;
}

export async function recordPayment(
  marketId: string,
  email: string,
  payment: NewPayment,
  requestKey: string,
): Promise<VendorAccount> {
  return (await api.post<VendorAccount>(accountPath(marketId, email), { ...payment, requestKey }))
    .data;
}

export async function recordRefund(
  marketId: string,
  email: string,
  refund: NewPayment,
  requestKey: string,
): Promise<VendorAccount> {
  return (
    await api.post<VendorAccount>(`${accountPath(marketId, email)}/refunds`, {
      ...refund,
      requestKey,
    })
  ).data;
}

export function accountAsItStands(err: unknown): VendorAccount | null {
  if (getApiErrorStatus(err) !== 409) return null;
  const answer = (err as { response?: { data?: { account?: unknown } } }).response?.data;
  const account = answer?.account;
  return account && typeof account === 'object' ? (account as VendorAccount) : null;
}

function entryPath(marketId: string, paymentId: string): string {
  return `/markets/${encodeURIComponent(marketId)}/payment-entries/${encodeURIComponent(paymentId)}`;
}

export async function editPayment(
  marketId: string,
  paymentId: string,
  payment: NewPayment,
): Promise<VendorAccount> {
  return (await api.put<VendorAccount>(entryPath(marketId, paymentId), payment)).data;
}

export async function removePayment(marketId: string, paymentId: string): Promise<VendorAccount> {
  return (await api.delete<VendorAccount>(entryPath(marketId, paymentId))).data;
}

function owedPath(marketId: string, email: string, date: string): string {
  return `${accountPath(marketId, email)}/owed/${encodeURIComponent(date)}`;
}

export async function setAmountOwed(
  marketId: string,
  email: string,
  date: string,
  cents: number,
): Promise<VendorAccount> {
  return (await api.put<VendorAccount>(owedPath(marketId, email, date), { cents })).data;
}

export async function useCalculatedPrice(
  marketId: string,
  email: string,
  date: string,
): Promise<VendorAccount> {
  return (await api.delete<VendorAccount>(owedPath(marketId, email, date))).data;
}
