import { MarketPhase } from '@/assets/types/datatypes';

export const PHASE_LABELS: Record<string, string> = {
  [MarketPhase.Draft]: 'Draft',
  [MarketPhase.Applications]: 'Applications',
  [MarketPhase.Assignment]: 'Assignment',
  [MarketPhase.Offers]: 'Offers',
  [MarketPhase.MarketDays]: 'Market Days',
  [MarketPhase.Archived]: 'Archived',
};

export function effectivePhase(phase: string | undefined | null): string {
  return String(phase ?? MarketPhase.Draft);
}

export function phaseLabel(phase: string | undefined | null): string {
  const stored = effectivePhase(phase);
  return PHASE_LABELS[stored] ?? stored;
}

export const VALID_TRANSITIONS: Array<[string, string]> = [
  ['draft', 'applications'],
  ['draft', 'archived'],
  ['applications', 'draft'],
  ['applications', 'assignment'],
  ['applications', 'archived'],
  ['assignment', 'applications'],
  ['assignment', 'market_days'],
  ['assignment', 'offers'],
  ['assignment', 'archived'],
  ['offers', 'market_days'],
  ['offers', 'archived'],
  ['market_days', 'archived'],
];

export function isReversible(phase: string, table = VALID_TRANSITIONS): boolean {
  return table.some(([from, to]) => from === phase && to !== MarketPhase.Archived);
}

export function transitionNeedsConfirmation(toPhase: string, table = VALID_TRANSITIONS): boolean {
  return !isReversible(toPhase, table);
}

export const OFF_SPINE_PHASES: readonly string[] = [MarketPhase.Offers];

export function phaseSpine(table = VALID_TRANSITIONS): string[] {
  const spine: string[] = [MarketPhase.Draft];
  const seen = new Set<string>(spine);

  for (;;) {
    const from = spine[spine.length - 1];
    const onward = table
      .filter(
        ([a, b]) =>
          a === from && b !== MarketPhase.Archived && !OFF_SPINE_PHASES.includes(b) && !seen.has(b),
      )
      .map(([, b]) => b);
    if (onward.length !== 1) break;
    spine.push(onward[0]);
    seen.add(onward[0]);
  }

  spine.push(MarketPhase.Archived);
  return spine;
}

export type TransitionDirection = 'forward' | 'back' | 'end' | 'aside';

export function transitionDirection(
  fromPhase: string,
  toPhase: string,
  spine = phaseSpine(),
): TransitionDirection {
  if (toPhase === MarketPhase.Archived) return 'end';
  const from = spine.indexOf(fromPhase);
  const to = spine.indexOf(toPhase);
  if (to === -1 || from === -1) return 'aside';
  return to > from ? 'forward' : 'back';
}
