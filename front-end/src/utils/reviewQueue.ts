import {
  ApplicationStatus,
  type Application,
  type ApplicationForm,
  type ReviewState,
} from '@/assets/types/datatypes';
import {
  applicationAnswerRows,
  businessName,
  FULL_NAME_KEY,
  PREFERRED_NAME_KEY,
  type AnswerRow,
} from '@/utils/essentialFields';
import { inShareOf } from '@/utils/reviewers';
import { isDecided } from '@/utils/verdicts';

export function reviewAnswers(
  application: Pick<Application, 'formData'>,
  form?: ApplicationForm | null,
  highlights: string[] = [],
): { leading: AnswerRow[]; rest: AnswerRow[] } {
  const { essential, custom } = applicationAnswerRows(
    (application.formData ?? {}) as Record<string, unknown>,
    form?.fields ?? [],
  );
  const all = [...custom, ...essential];
  if (!highlights.length) return { leading: [], rest: all };

  const marked = new Set(highlights);
  return {
    leading: highlights.flatMap((key) => all.filter((row) => row.key === key)),
    rest: all.filter((row) => !marked.has(row.key)),
  };
}

export function asksNothingDistinguishing(form?: ApplicationForm | null): boolean {
  return (form?.fields ?? []).length === 0;
}

export function inArrivalOrder<T extends Pick<Application, 'submittedAt'>>(apps: T[]): T[] {
  const time = (app: T) => (app.submittedAt ? Date.parse(app.submittedAt) : NaN);
  return apps
    .map((app, index) => ({ app, index, at: time(app) }))
    .sort((x, y) => {
      const xKnown = !Number.isNaN(x.at);
      const yKnown = !Number.isNaN(y.at);
      if (xKnown !== yKnown) return xKnown ? -1 : 1;
      return (xKnown && x.at !== y.at ? x.at - y.at : 0) || x.index - y.index;
    })
    .map(({ app }) => app);
}

export function followUps(applications: Application[]): Application[] {
  return inArrivalOrder(applications.filter((a) => a.review.state === 'follow_up'));
}

export function reviewQueue(applications: Application[], includeFollowUps: boolean): Application[] {
  const open = inArrivalOrder(applications.filter((a) => a.review.state === 'open'));
  return includeFollowUps ? [...open, ...followUps(applications)] : open;
}

export function queueCountWord(queue: Pick<Application, 'review'>[]): string {
  const following = queue.some((a) => a.review.state === 'follow_up');
  const open = queue.some((a) => a.review.state !== 'follow_up');
  if (!following) return 'open';
  return open ? 'open or needing a follow-up' : 'needing a follow-up';
}

export function reviewed<T extends Pick<Application, 'review' | 'verdictAt' | 'submittedAt'>>(
  applications: T[],
): T[] {
  return newestVerdictFirst(applications.filter((a) => !a.review.undecided));
}

export function newestVerdictFirst<T extends Pick<Application, 'verdictAt' | 'submittedAt'>>(
  apps: T[],
): T[] {
  const time = (app: T) => (app.verdictAt ? Date.parse(app.verdictAt) : NaN);
  const timed = apps.filter((app) => !Number.isNaN(time(app)));
  const untimed = apps.filter((app) => Number.isNaN(time(app)));
  return [...timed.sort((x, y) => time(y) - time(x)), ...inArrivalOrder(untimed)];
}

export type ReviewView = 'all' | 'one';

export function reviewView(query: Record<string, unknown>): ReviewView {
  if (query.view === 'one') return 'one';
  return !query.view && query.application ? 'one' : 'all';
}

export const ALL_VIEW_FILTERS = [
  { id: 'all', label: 'Any status' },
  { id: 'undecided', label: 'Open' },
  { id: ApplicationStatus.NeedsFollowUp, label: 'Needs follow-up' },
  { id: ApplicationStatus.ReviewerApproved, label: 'Approved' },
  { id: ApplicationStatus.ReviewerRejected, label: 'Rejected' },
] as const;

export type AllViewFilter = (typeof ALL_VIEW_FILTERS)[number]['id'];

export function allViewFilter(asked: unknown): AllViewFilter {
  return ALL_VIEW_FILTERS.some((f) => f.id === asked) ? (asked as AllViewFilter) : 'all';
}

const LISTS: Record<Exclude<AllViewFilter, 'all'>, ReviewState> = {
  undecided: 'open',
  [ApplicationStatus.NeedsFollowUp]: 'follow_up',
  [ApplicationStatus.ReviewerApproved]: 'approved',
  [ApplicationStatus.ReviewerRejected]: 'rejected',
};

export function allViewLists(filter: AllViewFilter, state: ReviewState): boolean {
  return filter === 'all' || LISTS[filter] === state;
}

export function allViewApplications(
  applications: Application[],
  filter: AllViewFilter,
  mine: boolean,
  me: string,
  reviewer: string | null = null,
): Application[] {
  const viewer = me.trim().toLowerCase();
  return inArrivalOrder(
    applications.filter(
      (a) =>
        allViewLists(filter, a.review.state) &&
        (!mine ||
          (a.review.state === 'follow_up' &&
            (a.followUpOwner?.email ?? '').toLowerCase() === viewer)) &&
        (!reviewer || inShareOf(a, reviewer)),
    ),
  );
}

export function findsApplication(
  application: Pick<Application, 'applicantEmail' | 'formData'>,
  words: string,
): boolean {
  const needle = words.toLowerCase();
  const answers = (application.formData ?? {}) as Record<string, unknown>;
  return [
    application.applicantEmail,
    answers[FULL_NAME_KEY],
    answers[PREFERRED_NAME_KEY],
    businessName(answers),
  ].some((text) =>
    String(text ?? '')
      .toLowerCase()
      .includes(needle),
  );
}

export function heldElsewhere(application: Application, me: string): string | null {
  const holder = application.heldBy?.email;
  return holder && holder.toLowerCase() !== me.trim().toLowerCase() ? holder : null;
}

export function selectAll(
  shown: Application[],
  me: string,
  changes = true,
): { ids: string[]; held: number; decided: number } {
  const free = shown.filter((a) => !heldElsewhere(a, me));
  const ticked = changes ? free : free.filter((a) => !isDecided(a));
  return {
    ids: ticked.map((a) => a.id),
    held: shown.length - free.length,
    decided: free.length - ticked.length,
  };
}

const applicationsWord = (n: number) => `${n} application${n === 1 ? '' : 's'}`;

export function notSelectedLine(
  held: number,
  decided: number,
  whoMay: string | null,
): string | null {
  if (!held && !decided) return null;
  const mayChange = whoMay ? `which only ${whoMay} may change` : 'which you may not change';
  const lead = `${applicationsWord(held + decided)} not selected`;
  if (!decided) return `${lead}: another reviewer has ${held === 1 ? 'it' : 'them'} open.`;
  if (!held) {
    const have = decided === 1 ? 'it already has' : 'they already have';
    return `${lead}: ${have} a verdict, ${mayChange}.`;
  }
  const have = decided === 1 ? 'already has' : 'already have';
  return `${lead}: another reviewer has ${held} open, and ${decided} ${have} a verdict, ${mayChange}.`;
}
