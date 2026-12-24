import {
  IntakeMode,
  MarketPhase,
  type Allocation,
  type Market,
  type PreconditionResult,
} from '@/assets/types/datatypes';
import { MarketAction, mayTake } from '@/utils/marketActions';
import { phaseLabel, phaseSpine, transitionDirection, VALID_TRANSITIONS } from '@/utils/phase';
import {
  TAB_PAGES,
  resultsAreOut,
  type MarketFlow,
  type MarketPage,
  type MarketTab,
} from '@/utils/marketPage';

export function intakeModeOf(market: Pick<Market, 'intakeMode'> | null | undefined): IntakeMode {
  return market?.intakeMode === IntakeMode.Form ? IntakeMode.Form : IntakeMode.Csv;
}

const CSV_PHASE_LABELS: Partial<Record<string, string>> = {
  [MarketPhase.Applications]: 'Review',
};

export function pathPhaseLabel(phase: string | null | undefined, path: IntakeMode): string {
  if (path === IntakeMode.Csv && phase && CSV_PHASE_LABELS[phase]) return CSV_PHASE_LABELS[phase]!;
  return phaseLabel(phase);
}

export function pathTransitionLabel(from: string, to: string, path: IntakeMode): string {
  const csv = path === IntakeMode.Csv;
  switch (to) {
    case MarketPhase.Archived:
      return 'Archive market';
    case MarketPhase.Draft:
      return 'Reopen for editing';
    case MarketPhase.Applications:
      if (from === MarketPhase.Assignment) return 'Back to review';
      return csv ? 'Begin review' : 'Open applications';
    case MarketPhase.Assignment:
      return 'Begin assignment';
    case MarketPhase.Offers:
      return 'Send offers';
    case MarketPhase.MarketDays:
      return 'Publish market';
    default:
      return `Move to ${pathPhaseLabel(to, path)}`;
  }
}

export function calendarToday(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function lastDateHasPassed(market: Market, today: string = calendarToday()): boolean {
  const dates = (market.setupObject?.marketDates ?? []).map((d) => d.date).sort();
  return dates.length > 0 && dates[dates.length - 1] < today;
}

export function spineFor(phase: string): string[] {
  const lifecycle = phaseSpine();
  if (lifecycle.includes(phase)) return lifecycle;
  const arrivedFrom = VALID_TRANSITIONS.find(
    ([from, to]) => to === phase && lifecycle.includes(from),
  );
  const at = arrivedFrom ? lifecycle.indexOf(arrivedFrom[0]) + 1 : lifecycle.length - 1;
  return [...lifecycle.slice(0, at), phase, ...lifecycle.slice(at)];
}

export function forwardFrom(market: Market, today: string = calendarToday()): string | null {
  const phase = String(market.phase ?? MarketPhase.Draft);
  if (phase === MarketPhase.MarketDays) {
    return lastDateHasPassed(market, today) ? MarketPhase.Archived : null;
  }
  const spine = spineFor(phase);
  return movesOf(market).find((to) => transitionDirection(phase, to, spine) === 'forward') ?? null;
}

export function movesOf(market: Pick<Market, 'transitionBlockers'> | null | undefined): string[] {
  return Object.keys(market?.transitionBlockers ?? {});
}

export interface StageAction {
  id: 'redo-import' | 'stop-applications' | 'take-applications';
  label: string;
}

export function stageActions(market: Market | null | undefined): StageAction[] {
  if (!market || market.phase !== MarketPhase.Applications) return [];
  if (intakeModeOf(market) === IntakeMode.Csv) {
    return mayTake(market, MarketAction.ImportApplications)
      ? [{ id: 'redo-import', label: 'Redo import' }]
      : [];
  }
  if (!mayTake(market, MarketAction.StopApplications) || market.applicationsStopReason) return [];
  return market.applicationsStopped
    ? [{ id: 'take-applications', label: 'Take applications again' }]
    : [{ id: 'stop-applications', label: 'Stop taking applications' }];
}

export function blockersFor(market: Market, toPhase: string | null): PreconditionResult[] {
  if (!toPhase) return [];
  return market.transitionBlockers?.[toPhase] ?? [];
}

const REVIEW_SETUP: ReadonlySet<string> = new Set([
  'review_highlights_decided',
  'rejection_rules_decided',
]);

function theFormIsDrafted(market: Market): boolean {
  return (market.applicationForm?.fields?.length ?? 0) > 0 || Array.isArray(market.exampleColumns);
}

function staleRunToPublish(market: Market, blocker: PreconditionResult): boolean {
  return (
    blocker.resolutionAction === MarketAction.PublishResults &&
    Boolean(market.publishWaitsReason) &&
    market.allocation === 'stale' &&
    !market.assignRefusalReason
  );
}

export function serverTakesRemedy(
  market: Pick<Market, 'assignRefusalReason' | 'publishWaitsReason'> | null | undefined,
  blocker: Pick<PreconditionResult, 'resolutionAction' | 'resolutionLink'> | null | undefined,
): boolean {
  if (blocker?.resolutionAction === MarketAction.PublishResults) return !market?.publishWaitsReason;
  if (blocker?.resolutionAction === MarketAction.Assign && blocker.resolutionLink === 'settings') {
    return !market?.assignRefusalReason;
  }
  return true;
}

export function firstInTheWay(market: Market, toPhase: string | null): PreconditionResult | null {
  const [blocker] = blockersFor(market, toPhase);
  if (blocker && staleRunToPublish(market, blocker)) {
    return {
      ...blocker,
      message: market.publishWaitsReason!,
      resolutionLink: 'settings',
      resolutionLabel: 'Allocate tables',
      resolutionAction: MarketAction.Assign,
    };
  }
  if (!blocker || !REVIEW_SETUP.has(blocker.id)) return blocker ?? null;
  if (theFormIsDrafted(market)) return blocker;
  const label = blocker.resolutionLabel ?? 'Decide Review setup';
  const then = `then ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
  const fromTheirGoogleForm =
    intakeModeOf(market) === IntakeMode.Csv &&
    !market.csvStartRefusal &&
    mayTake(market, MarketAction.ImportApplications);
  return fromTheirGoogleForm
    ? {
        id: 'form_first',
        passed: false,
        message: `Your form asks only the essential questions so far. Draft the rest from your Google Form's responses, ${then} on Review setup.`,
        resolutionLink: 'start-from-csv',
        resolutionLabel: 'Draft from your Google Form',
        resolutionAction: MarketAction.ImportApplications,
      }
    : {
        id: 'form_first',
        passed: false,
        message: `Your form asks only the essential questions so far. Add any of your own on Your questions, ${then} on Review setup.`,
        resolutionLink: 'form?step=questions',
        resolutionLabel: 'Add your questions',
        resolutionAction: MarketAction.ChangeForm,
      };
}

export interface NextStep {
  text: string;
  page: MarketPage | string | null;
  blocker: PreconditionResult | null;
  action: MarketAction | null;
}

interface Standing {
  path: IntakeMode;
  allocation: Allocation;
  ended: boolean;
  ran: boolean;
  stopped?: boolean;
}

interface GuideRow {
  page: MarketPage;
  lands?: MarketFlow;
  statement: string;
  action: MarketAction | null;
  onlooker?: string;
  helper?: string;
}

function stageLead({ path, stopped }: Pick<Standing, 'path' | 'stopped'>): string {
  if (path === IntakeMode.Csv) return 'Every imported response is here.';
  return stopped
    ? 'Your vendor page is not taking applications.'
    : 'Applications are open on your vendor page: review them as they arrive.';
}

function watchedStageLead({ path, stopped }: Pick<Standing, 'path' | 'stopped'>): string {
  if (path === IntakeMode.Csv) return 'Every imported response is here.';
  return stopped
    ? 'The vendor page is not taking applications.'
    : 'Applications are open on the vendor page.';
}

function watchedStage(standing: Pick<Standing, 'path' | 'stopped'>): string {
  const each = standing.path === IntakeMode.Csv ? 'response' : 'application';
  return `${watchedStageLead(standing)} Read where each ${each} stands.`;
}

const GUIDE: Record<string, (standing: Standing) => GuideRow> = {
  [MarketPhase.Draft]: ({ path }) => ({
    page: 'setup',
    action: MarketAction.ChangeSetup,
    statement:
      path === IntakeMode.Form
        ? 'Plan the market and its application form, then open applications.'
        : "Plan the market, from your Google Form's responses or by hand, then import the responses.",
    onlooker: 'The market is being planned. Read its plan on Market Setup.',
  }),
  [MarketPhase.Applications]: (standing) => ({
    page: 'applications',
    action: MarketAction.GiveVerdicts,
    statement: `${stageLead(standing)} Every application is decided: Begin assignment.`,
    onlooker: watchedStage(standing),
  }),
  [MarketPhase.Assignment]: ({ allocation }) =>
    resultsAreOut(allocation)
      ? {
          page: 'assignments',
          action: MarketAction.MovePhase,
          statement:
            'Results are published, so the assignments are settled. Publish the market to open check-in on Attendance; that cannot be undone.',
          onlooker:
            'Results are published, so the assignments are settled. Check-in opens on Attendance when the market is published.',
        }
      : allocation === 'current' || allocation === 'stale'
        ? {
            page: 'assignments',
            action: MarketAction.Assign,
            statement:
              'Check the assignments, then publish the market: that opens check-in on Attendance, and cannot be undone.',
            onlooker:
              'Tables are allocated, and the market is not published yet. Read the assignments.',
            helper: 'Check the assignments; the results are published by whoever may publish them.',
          }
        : {
            page: 'settings',
            action: MarketAction.Assign,
            statement:
              allocation === 'pinned'
                ? 'Set the rules and allocate tables. The tables you assigned by hand are kept.'
                : 'Set the rules and allocate tables.',
            onlooker: 'Tables are not allocated yet. Read the rules they will follow on Settings.',
          },
  [MarketPhase.Offers]: ({ allocation, path }) => ({
    page: allocation === 'none' ? 'settings' : 'assignments',
    action: MarketAction.Assign,
    statement: `This market is in ${pathPhaseLabel(MarketPhase.Offers, path)}.`,
    onlooker: `This market is in ${pathPhaseLabel(MarketPhase.Offers, path)}. ${
      allocation === 'none' ? 'Read the rules on Settings.' : 'Read the assignments.'
    }`,
  }),
  [MarketPhase.MarketDays]: ({ ended }) =>
    ended
      ? {
          page: 'attendance',
          action: MarketAction.MovePhase,
          statement: 'The market has run. Archive it to keep it as the record of what happened.',
          onlooker: 'The market has run. Who came is on Attendance.',
        }
      : {
          page: 'attendance',
          action: MarketAction.CheckIn,
          statement: "Print each day's roster, then check vendors in at the door.",
          onlooker: 'Follow who has checked in at the door.',
        },
  [MarketPhase.Archived]: ({ allocation, ran }) => ({
    page: allocation === 'none' ? 'setup' : 'assignments',
    statement: ran
      ? 'Archived: the record of what happened stays on its vendor page.'
      : 'Archived: this market is the record of what happened.',
    action: null,
  }),
};

function landingOf(row: GuideRow): MarketPage | MarketFlow {
  return row.lands ?? row.page;
}

function rowFor(phase: string, standing: Standing): GuideRow {
  return (
    GUIDE[phase]?.(standing) ?? {
      page: 'setup',
      action: MarketAction.ChangeSetup,
      statement: `This market is in ${pathPhaseLabel(phase, standing.path)}.`,
    }
  );
}

function allocationOf(allocation: Allocation | null | undefined): Allocation {
  return allocation ?? 'none';
}

export function currentPage(
  phase: string | undefined | null,
  allocation: Allocation | null | undefined,
): MarketPage {
  return rowFor(String(phase ?? MarketPhase.Draft), {
    path: IntakeMode.Csv,
    allocation: allocationOf(allocation),
    ended: false,
    ran: false,
  }).page;
}

export function landingPage(
  phase: string,
  allocation: Allocation | null | undefined,
  path: IntakeMode,
): MarketPage | MarketFlow {
  return landingOf(
    rowFor(phase, { path, allocation: allocationOf(allocation), ended: false, ran: false }),
  );
}

export function pageForTab(
  tab: MarketTab,
  phase: string | undefined | null,
  allocation: Allocation | null | undefined,
): MarketPage {
  const current = currentPage(phase, allocation);
  return TAB_PAGES[tab].includes(current) ? current : TAB_PAGES[tab][0];
}

const ALL_REVIEWED = 'all_applications_reviewed';

const FACTS: ReadonlySet<string> = new Set([ALL_REVIEWED]);

export function nextStep(market: Market, today: string = calendarToday()): NextStep {
  const phase = String(market.phase ?? MarketPhase.Draft);
  const path = intakeModeOf(market);
  const allocation = allocationOf(market.allocation);
  const forward = forwardFrom(market, today);
  const blocker = firstInTheWay(market, forward);
  const stopped = Boolean(market.applicationsStopped);
  const row = rowFor(phase, {
    path,
    allocation,
    ended: lastDateHasPassed(market, today),
    ran: (market.phasesReached ?? []).includes(MarketPhase.MarketDays),
    stopped,
  });
  const runFirst =
    phase === MarketPhase.Assignment && (allocation === 'none' || allocation === 'pinned');
  const standing = forward && blocker && !runFirst ? blocker : null;
  const remedy = standing?.resolutionAction ?? null;
  const theirs = mayTake(market, row.action);
  const onlooking = Boolean(row.onlooker) && !mayTake(market, remedy ?? row.action);
  const helping =
    Boolean(row.helper) &&
    theirs &&
    (standing
      ? remedy !== null && !mayTake(market, remedy)
      : !mayTake(market, MarketAction.MovePhase));
  const blockerReads =
    standing !== null && !helping && (!onlooking || (!remedy && FACTS.has(standing.id)));
  if (forward && standing && blockerReads) {
    const stage = phase === MarketPhase.Applications;
    const lead = onlooking ? watchedStageLead({ path, stopped }) : stageLead({ path, stopped });
    const ask =
      stage && standing.id === ALL_REVIEWED && standing.resolutionLink
        ? 'Finish deciding'
        : `To ${pathTransitionLabel(phase, forward, path).toLowerCase()}`;
    return {
      text: `${stage ? `${lead} ` : ''}${ask}: ${standing.message}`,
      page: serverTakesRemedy(market, standing) ? (standing.resolutionLink ?? null) : null,
      blocker: standing,
      action: remedy,
    };
  }
  const said = helping
    ? { statement: row.helper!, action: row.action }
    : onlooking
      ? { statement: row.onlooker!, action: MarketAction.Read }
      : { statement: row.statement, action: row.action };
  return {
    text: said.statement,
    page: said.action ? landingOf(row) : null,
    blocker: null,
    action: said.action,
  };
}

export type FormStepId = 'essentials' | 'questions' | 'preview' | 'review';
export interface FormStep {
  id: FormStepId;
  label: string;
}

const FORM_STEPS: readonly FormStep[] = [
  { id: 'essentials', label: 'Essential questions' },
  { id: 'questions', label: 'Your questions' },
  { id: 'preview', label: 'Preview' },
  { id: 'review', label: 'Review setup' },
];

export function formSteps(path: IntakeMode): readonly FormStep[] {
  return path === IntakeMode.Form ? FORM_STEPS : FORM_STEPS.filter((step) => step.id !== 'preview');
}

export function formStepNamed(named: unknown, path: IntakeMode): FormStepId | null {
  return formSteps(path).find((step) => step.id === named)?.id ?? null;
}

export function pathTabLabel(
  tab: MarketTab,
  path: IntakeMode,
  labels: Record<MarketTab, string>,
): string {
  return tab === 'form' && path === IntakeMode.Csv ? 'Questions' : labels[tab];
}

export function tabNote(market: Market, tab: MarketTab): string | null {
  const phase = String(market.phase ?? MarketPhase.Draft);
  const csv = intakeModeOf(market) === IntakeMode.Csv;
  switch (tab) {
    case 'applications':
      return phase === MarketPhase.Draft
        ? csv
          ? 'Responses arrive here with your first import, which begins review.'
          : 'Applications arrive here once they open.'
        : null;
    case 'attendance': {
      const published =
        phase === MarketPhase.MarketDays ||
        (phase === MarketPhase.Archived &&
          (market.phasesReached ?? []).includes(MarketPhase.MarketDays));
      if (published) return null;
      return phase === MarketPhase.Archived
        ? 'This market was archived without being published, so nobody checked in.'
        : 'Opens when the market is published.';
    }
    default:
      return null;
  }
}
