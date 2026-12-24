import { MarketPhase, type Allocation, type Market } from '@/assets/types/datatypes';

export type MarketPage =
  | 'setup'
  | 'form'
  | 'applications'
  | 'settings'
  | 'assignments'
  | 'vendors'
  | 'payments'
  | 'attendance'
  | 'tools'
  | 'stats';

export type MarketFlow = 'import' | 'layout' | 'start-from-csv';

export type MarketTab =
  'setup' | 'form' | 'applications' | 'assignment' | 'attendance' | 'tools' | 'stats';

export const MARKET_PAGES: MarketPage[] = [
  'setup',
  'form',
  'applications',
  'settings',
  'assignments',
  'vendors',
  'payments',
  'attendance',
  'tools',
  'stats',
];

export const SETUP_VIEW_PAGES = ['setup', 'form', 'applications', 'settings'] as const;
export type SetupViewPage = (typeof SETUP_VIEW_PAGES)[number];

export function hasAssignment(
  market: Pick<Market, 'assignmentObject'> | null | undefined,
): boolean {
  return (market?.assignmentObject?.vendorAssignments?.length ?? 0) > 0;
}

export function resultsAreOut(allocation: Allocation | null | undefined): boolean {
  return allocation === 'published' || allocation === 'changed_since_published';
}

export function settledBy(
  market: Pick<Market, 'allocation' | 'transitionBlockers'>,
): 'results' | 'settled' | null {
  if (resultsAreOut(market.allocation)) return 'results';
  const unallocated = market.transitionBlockers?.[MarketPhase.MarketDays]?.find(
    (blocker) => blocker.id === 'assignment_computed',
  );
  return unallocated?.resolutionLink === 'assignments' ? 'settled' : null;
}

export const TAB_PAGES: Record<MarketTab, MarketPage[]> = {
  setup: ['setup'],
  form: ['form'],
  applications: ['applications'],
  assignment: ['settings', 'assignments', 'vendors', 'payments'],
  attendance: ['attendance'],
  tools: ['tools'],
  stats: ['stats'],
};

export const TAB_LABELS: Record<MarketTab, string> = {
  setup: 'Market Setup',
  form: 'Application Form',
  applications: 'Applications',
  assignment: 'Assignment',
  attendance: 'Attendance',
  tools: 'Tools',
  stats: 'Stats',
};

export const PAGE_LABELS: Record<MarketPage, string> = {
  setup: 'Market Setup',
  form: 'Application Form',
  applications: 'Applications',
  settings: 'Settings',
  assignments: 'Assignments',
  vendors: 'Vendors',
  payments: 'Payments',
  attendance: 'Attendance',
  tools: 'Tools',
  stats: 'Stats',
};

const FLOW_TAB: Record<MarketFlow, MarketTab> = {
  import: 'applications',
  layout: 'setup',
  'start-from-csv': 'setup',
};

export function tabsFor(): MarketTab[] {
  return ['setup', 'form', 'applications', 'assignment', 'attendance', 'tools', 'stats'];
}

export function tabOf(where: MarketPage | MarketFlow): MarketTab {
  if (where in FLOW_TAB) return FLOW_TAB[where as MarketFlow];
  const tab = (Object.keys(TAB_PAGES) as MarketTab[]).find((t) =>
    TAB_PAGES[t].includes(where as MarketPage),
  );
  return tab ?? 'setup';
}

export function pageOfRoute(
  name: string | symbol | null | undefined,
  params: Record<string, unknown>,
): MarketPage | MarketFlow | null {
  switch (name) {
    case 'market-setup': {
      const page = String(params.page ?? '');
      return (MARKET_PAGES as string[]).includes(page) ? (page as MarketPage) : 'setup';
    }
    case 'market-assignments':
      return 'assignments';
    case 'vendors':
      return 'vendors';
    case 'market-payments':
      return 'payments';
    case 'attendance-status':
      return 'attendance';
    case 'market-tools':
      return 'tools';
    case 'market-stats':
      return 'stats';
    case 'import-applications':
      return 'import';
    case 'market-layout':
      return 'layout';
    case 'start-from-csv':
      return 'start-from-csv';
    default:
      return null;
  }
}
