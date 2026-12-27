import { describe, expect, it } from 'vitest';
import { applicationAnswerRows } from '@/utils/essentialFields';

const POWER = {
  key: 'power_required',
  label: 'Do you need access to mains power at your table?',
  type: 'checkbox',
  required: false,
  options: [],
  order: 0,
};
const YEARS = { ...POWER, key: 'years_trading', label: 'Years trading', type: 'number', order: 1 };

function customRow(formData: Record<string, unknown>, fields = [POWER, YEARS]) {
  return applicationAnswerRows(formData, fields).custom;
}

describe('a yes/no answer reads as Yes or No', () => {
  it('renders a ticked checkbox as Yes', () => {
    expect(customRow({ power_required: true })).toEqual([
      { key: POWER.key, label: POWER.label, value: 'Yes', custom: true },
    ]);
  });

  it('renders an unticked checkbox as No rather than dropping it', () => {
    expect(customRow({ power_required: false })).toEqual([
      { key: POWER.key, label: POWER.label, value: 'No', custom: true },
    ]);
  });

  it('never shows the stored value itself', () => {
    const values = customRow({ power_required: true }).concat(customRow({ power_required: false }));
    for (const row of values) {
      expect(row.value).not.toMatch(/^(true|false)$/i);
    }
  });
});

describe('the answers next to it are not collateral', () => {
  it('keeps a numeric answer of zero', () => {
    expect(customRow({ years_trading: 0 })).toEqual([
      { key: YEARS.key, label: YEARS.label, value: '0', custom: true },
    ]);
  });

  it('still drops an unanswered optional question', () => {
    expect(customRow({ power_required: '', years_trading: null })).toEqual([]);
  });
});

describe('an imported applicant with no limit on how many dates', () => {
  const limitRow = (formData: Record<string, unknown>) =>
    applicationAnswerRows(formData).essential.find((row) => row.key === 'essential_max_dates');

  it('reads as no personal limit', () => {
    expect(
      limitRow({ essential_available_dates: ['2026-08-01'], essential_max_dates: null })?.value,
    ).toBe('No personal limit');
    expect(limitRow({ essential_available_dates: ['2026-08-01'] })?.value).toBe(
      'No personal limit',
    );
  });

  it('still reads a number given as that number', () => {
    expect(
      limitRow({ essential_available_dates: ['2026-08-01'], essential_max_dates: 2 })?.value,
    ).toBe('2');
  });

  it('says nothing for a market with no dates, where the question is not asked', () => {
    expect(limitRow({ essential_max_dates: null })).toBeUndefined();
  });
});
