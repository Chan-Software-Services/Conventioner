import { describe, expect, it } from 'vitest';
import {
  FULL_NAME_KEY,
  FULL_NAME_LABEL,
  UNASKABLE_ESSENTIAL_KEYS,
  applicationAnswerRows,
  essentialValidationErrors,
  planDerivedAskedKeys,
} from '@/utils/essentialFields';
import type { EssentialFormOptions } from '@/assets/types/datatypes';

const NO_PLAN: EssentialFormOptions = {
  dates: [],
  sections: [],
  tableTypes: [],
  tiers: [],
  unasked: [],
};

const A_PLAN: EssentialFormOptions = {
  dates: ['2026-08-01'],
  sections: ['Main Hall', 'Garden'],
  tableTypes: ['Standard'],
  tiers: ['Gold'],
  unasked: [],
};

describe('the mirror agrees with the back end', () => {
  it('uses the key the server stores the answer under', () => {
    expect(FULL_NAME_KEY).toBe('essential_full_name');
  });

  it('uses the label the server names the question by when it refuses a save', () => {
    expect(FULL_NAME_LABEL).toBe('Full name');
  });

  it('does not admit the name to the questions a market may declare unasked', () => {
    expect(UNASKABLE_ESSENTIAL_KEYS).not.toContain(FULL_NAME_KEY);
  });
});

describe('the applicant is asked for a name whatever the plan offers', () => {
  it('requires one on a market with no dates, no tiers and no sections', () => {
    const errors = essentialValidationErrors(NO_PLAN, {});

    expect(errors[FULL_NAME_KEY]).toBe("'Full name' is required.");
  });

  it('requires one on a market with a full plan too', () => {
    const errors = essentialValidationErrors(A_PLAN, {});

    expect(errors[FULL_NAME_KEY]).toBe("'Full name' is required.");
  });

  it('refuses whitespace, the way the server does', () => {
    expect(essentialValidationErrors(NO_PLAN, { [FULL_NAME_KEY]: '   ' })[FULL_NAME_KEY]).toBe(
      "'Full name' is required.",
    );
  });

  it('accepts a name, and says nothing else about a market that offers nothing', () => {
    const errors = essentialValidationErrors(NO_PLAN, { [FULL_NAME_KEY]: 'Ana Rivera' });

    expect(errors).toEqual({});
  });

  it('takes a whole name whole, however it is written', () => {
    for (const name of ['Jan van der Berg', 'Maria del Carmen Ruiz', 'Prince']) {
      expect(essentialValidationErrors(NO_PLAN, { [FULL_NAME_KEY]: name })).toEqual({});
    }
  });
});

describe('an answer reads back as a named question', () => {
  it('names the answer and puts it first, where the form asks it', () => {
    const { essential } = applicationAnswerRows({ [FULL_NAME_KEY]: 'Ana Rivera' }, []);

    expect(essential[0]).toMatchObject({
      key: FULL_NAME_KEY,
      label: FULL_NAME_LABEL,
      value: 'Ana Rivera',
      custom: false,
    });
  });
});

describe('what an applicant applies for', () => {
  it('is nothing on a plan that offers nothing, the name asked or not', () => {
    expect(planDerivedAskedKeys(NO_PLAN)).toEqual([]);
  });

  it('is the questions a plan offers, so a market asking only those has a form', () => {
    expect(planDerivedAskedKeys(A_PLAN)).toContain('essential_tier_preference');
    expect(planDerivedAskedKeys(A_PLAN)).not.toContain(FULL_NAME_KEY);
  });
});
