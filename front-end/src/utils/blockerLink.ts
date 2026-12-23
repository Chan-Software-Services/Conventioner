import type { Market, PreconditionResult } from '@/assets/types/datatypes';
import { resolutionPath } from '@/utils/market';
import { mayTake } from '@/utils/marketActions';

export function blockerLink(
  market: Pick<Market, 'id' | 'actionRefusals'>,
  blocker: PreconditionResult,
): string | null {
  if (!blocker.resolutionLink || !mayTake(market, blocker.resolutionAction)) return null;
  return resolutionPath(market.id, blocker.resolutionLink);
}
