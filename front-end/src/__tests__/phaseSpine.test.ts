import { describe, expect, it } from 'vitest';
import { phaseSpine, transitionDirection, VALID_TRANSITIONS } from '@/utils/phase';

describe('the spine', () => {
  it('is the lifecycle in order, ending at archived', () => {
    expect(phaseSpine()).toEqual([
      'draft',
      'applications',
      'assignment',
      'market_days',
      'archived',
    ]);
  });

  it('leaves offers off it', () => {
    expect(phaseSpine()).not.toContain('offers');
  });

  it('follows the table rather than a copy of it', () => {
    const shortened = VALID_TRANSITIONS.filter(
      ([from, to]) => !(from === 'applications' && to === 'assignment'),
    );

    expect(phaseSpine(shortened)).toEqual(['draft', 'applications', 'archived']);
  });

  it('stops rather than guessing when the table forks', () => {
    const forked: Array<[string, string]> = [...VALID_TRANSITIONS, ['draft', 'assignment']];

    expect(phaseSpine(forked)).toEqual(['draft', 'archived']);
  });
});

describe('which way a transition goes', () => {
  it('calls the next stage forward', () => {
    expect(transitionDirection('applications', 'assignment')).toBe('forward');
    expect(transitionDirection('assignment', 'market_days')).toBe('forward');
  });

  it('calls reopening for editing backwards, which the old special cases did not', () => {
    expect(transitionDirection('applications', 'draft')).toBe('back');
  });

  it('calls Back to review backwards, and leaves the spine as it was (T207)', () => {
    expect(VALID_TRANSITIONS).toContainEqual(['assignment', 'applications']);
    expect(transitionDirection('assignment', 'applications')).toBe('back');
  });

  it('calls archiving the end, from every phase', () => {
    for (const from of phaseSpine()) {
      expect(transitionDirection(from, 'archived')).toBe('end');
    }
  });

  it('calls a phase off the spine aside, neither forward nor back', () => {
    expect(transitionDirection('assignment', 'offers')).toBe('aside');
  });
});
