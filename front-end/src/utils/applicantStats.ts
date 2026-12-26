import type { ReviewState } from '@/assets/types/datatypes';
import { marketPath } from '@/utils/market';
import type { IntakeTimes } from '@/utils/appliedOverTime';
import { ALL_VIEW_FILTERS, allViewLists, type AllViewFilter } from '@/utils/reviewQueue';
import type { SplitPart } from '@/utils/splitBar';

export interface ApplicantCounts extends IntakeTimes {
  total: number;
  addedByHand: number;
  states: Record<ReviewState, number>;
}

export interface ApplicantStats {
  total: number;
  applied: number;
  addedByHand: number;
  byStatus: SplitPart[];
}

const FILLS: Record<Exclude<AllViewFilter, 'all'>, string> = {
  undecided: '--mm-blue',
  needs_follow_up: '--mm-chart-yellow',
  reviewer_approved: '--mm-green',
  reviewer_rejected: '--mm-red',
};
export function applicantStats(counts: ApplicantCounts, marketId: string): ApplicantStats {
  const { total, addedByHand } = counts;
  const states = Object.entries(counts.states) as [ReviewState, number][];
  const filters = ALL_VIEW_FILTERS.filter((filter) => filter.id !== 'all');
  const byStatus: SplitPart[] = filters.map((filter) => ({
    label: filter.label,
    value: filter.id,
    fill: FILLS[filter.id],
    count: states
      .filter(([state]) => allViewLists(filter.id, state))
      .reduce((sum, [, count]) => sum + count, 0),
    to: {
      path: marketPath(marketId, 'applications'),
      query: { view: 'all', status: filter.id, reviewer: 'anyone' },
    },
  }));

  return { total, applied: total - addedByHand, addedByHand, byStatus };
}
