import type { Market, PreconditionResult } from '@/assets/types/datatypes';
import { IntakeMode, MarketPhase } from '@/assets/types/datatypes';
import { blockersFor, intakeModeOf } from '@/utils/marketGuide';

export const IMPORT_PHASES: readonly string[] = [MarketPhase.Draft, MarketPhase.Applications];

const RESPONSES_IMPORTED = 'responses_imported';

const FORM_MARKET_REFUSAL =
  'This market takes applications on its own page, so nothing is imported into it.';

export function takesNoImport(market: Market | null | undefined): boolean {
  return Boolean(market) && intakeModeOf(market) === IntakeMode.Form;
}

export function canImportInto(phase: string | undefined | null): boolean {
  return IMPORT_PHASES.includes(String(phase ?? MarketPhase.Draft));
}

export function firstImportBlockers(market: Market | null | undefined): PreconditionResult[] {
  if (
    !market ||
    takesNoImport(market) ||
    String(market.phase ?? MarketPhase.Draft) !== MarketPhase.Draft
  )
    return [];
  return blockersFor(market, MarketPhase.Applications).filter(
    (blocker) => blocker.id !== RESPONSES_IMPORTED,
  );
}

export function importRefusal(market: Market | null | undefined): string | null {
  if (takesNoImport(market)) return FORM_MARKET_REFUSAL;
  const phase = String(market?.phase ?? MarketPhase.Draft);
  if (!canImportInto(phase)) {
    return `This market is in the ${phase.replace(/_/g, ' ')} phase, past review, so it takes no more applications and nothing more can be imported.`;
  }
  const blockers = firstImportBlockers(market);
  return blockers.length ? blockers.map((blocker) => blocker.message).join(' ') : null;
}
