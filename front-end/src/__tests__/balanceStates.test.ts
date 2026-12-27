import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { balanceChip, balanceText, type BalanceState } from '@/utils/payments';

type BalanceCase = {
  name: string;
  currency: string | null;
  owedCents: number;
  paidCents: number;
  compares: boolean;
  balanceState: BalanceState | null;
  text: string;
  chip: string;
};

const BALANCE_STATES: BalanceCase[] = JSON.parse(
  readFileSync(
    resolvePath(process.cwd(), '../back-end/tests/fixtures/balance_states.json'),
    'utf8',
  ),
);

describe('a vendor’s balance, as it is served', () => {
  it.each(BALANCE_STATES.map((c) => [c.name, c] as const))('%s', (_name, served) => {
    expect(balanceText(served)).toBe(served.text);
    expect(balanceChip(served.balanceState)).toBe(served.chip);
  });

  it('the table reads every state, on a market with prices and on one without', () => {
    const read = new Set(BALANCE_STATES.map((c) => `${c.currency != null} ${c.balanceState}`));
    const states = ['owes', 'paid', 'over', 'null'];
    const missing = [true, false].flatMap((priced) =>
      states.map((state) => `${priced} ${state}`).filter((pair) => !read.has(pair)),
    );
    expect(missing).toEqual([]);
  });
});
