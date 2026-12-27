import { describe, expect, it } from 'vitest';
import { satisfactionPercent } from '@/utils/satisfactionPercent';

describe('satisfactionPercent', () => {
  it('never shows a missed date as 100%', () => {
    expect(satisfactionPercent(209 / 210)).toBe('99%');
  });

  it('shows every date given as 100%', () => {
    expect(satisfactionPercent(1)).toBe('100%');
  });

  it('rounds down rather than to the nearest', () => {
    expect(satisfactionPercent(0.6066)).toBe('60%');
  });

  it('does not lose a whole percent to floating point', () => {
    expect(satisfactionPercent(0.29)).toBe('29%');
  });

  it('says when there is nothing to be satisfied', () => {
    expect(satisfactionPercent(null)).toBe('Not applicable');
    expect(satisfactionPercent(undefined)).toBe('Not applicable');
  });
});
