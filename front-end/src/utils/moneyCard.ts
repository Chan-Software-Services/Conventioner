import type { RouteLocationRaw } from 'vue-router';
import { marketPath } from '@/utils/market';
import { money } from '@/utils/payments';
import type { MoneyHeadlines } from '@/utils/statsHeadlines';

export interface MoneyFigure {
  id: 'owed' | 'paid' | 'stillOwed';
  label: string;
  amount: string;
  to: RouteLocationRaw | null;
}

export interface MoneyCard {
  figures: MoneyFigure[];
  bar: { words: string; value: number; mark: number | undefined; scale: number };
}

export function moneyCard(counted: MoneyHeadlines | null, marketId: string): MoneyCard | null {
  if (!counted) return null;
  const amount = (cents: number) => money(cents, { currency: counted.currency });
  const { owedCents, paidCents, stillOwedCents } = counted;
  const paid = Math.max(0, paidCents);
  return {
    figures: [
      { id: 'owed', label: 'Owed', amount: amount(owedCents), to: null },
      { id: 'paid', label: 'Paid', amount: amount(paidCents), to: null },
      {
        id: 'stillOwed',
        label: 'Still owed',
        amount: amount(stillOwedCents),
        to: stillOwedCents
          ? { path: marketPath(marketId, 'payments'), query: { show: 'owes' } }
          : null,
      },
    ],
    bar: {
      words: `${amount(paidCents)} of ${amount(owedCents)} paid`,
      value: paid,
      mark: paid > owedCents ? owedCents : undefined,
      scale: Math.max(paid, owedCents),
    },
  };
}
