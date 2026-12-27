import type { ApplicationOrigin, ApplicationReview, ReviewState } from '@/assets/types/datatypes';

export function servedReview(
  state: ReviewState,
  {
    share = [],
    waiting = false,
    origin = 'applied',
  }: { share?: string[]; waiting?: boolean; origin?: ApplicationOrigin } = {},
): { origin: ApplicationOrigin; review: ApplicationReview } {
  const undecided = state === 'open' || state === 'follow_up';
  return { origin, review: { state, undecided, share, waiting } };
}

const WRITTEN: Record<string, ReviewState> = {
  open: 'open',
  reviewer_approved: 'approved',
  reviewer_rejected: 'rejected',
  needs_follow_up: 'follow_up',
};

export function answeredWith<T extends { status: string; review: ApplicationReview }>(
  held: T,
  status: string,
): T {
  const state = WRITTEN[status];
  if (!state) throw new Error(`No verdict writes the status ${status}`);
  const { review } = servedReview(state, { share: held.review.share });
  return { ...held, status, review };
}
