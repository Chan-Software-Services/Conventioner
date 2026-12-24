import { toRaw } from 'vue';
import type { Market } from '@/assets/types/datatypes';
import { useMarketStore } from '@/stores/market';
import { api } from '@/utils/api';

export const NONE_CHOSEN = 'No reviewers chosen. Everyone reviews first come, first served.';
export const CAN_NO_LONGER_REVIEW = 'Can no longer review here';
export const PICKER_HINT =
  'Choose no one and everyone reviews first come, first served. You can choose reviewers later from the Applications tab.';
export const RESHUFFLE =
  'Saving deals every open application again among the reviewers you choose. Decided applications stay where they are, and so do follow-ups, unless their owner is no longer a reviewer.';

export function reviewerAddresses(market: Pick<Market, 'reviewTeam'> | null | undefined): string[] {
  return (market?.reviewTeam?.reviewers ?? []).map((reviewer) => reviewer.email);
}

export function unableReviewers(market: Pick<Market, 'reviewTeam'> | null | undefined): string[] {
  return (market?.reviewTeam?.reviewers ?? [])
    .filter((reviewer) => !reviewer.able)
    .map((reviewer) => reviewer.email);
}

const writtenOver = new WeakMap<object, readonly string[]>();

interface TeamWrite {
  team: readonly string[];
  answer: Promise<number>;
}
const unanswered = new Map<string, TeamWrite>();

export function unansweredWrite(marketId: string): TeamWrite | undefined {
  return unanswered.get(marketId);
}

export function teamToChange(market: Market | null | undefined): string[] {
  if (!market) return [];
  const known = unanswered.get(market.id)?.team ?? writtenOver.get(toRaw(market));
  return known ? [...known] : reviewerAddresses(market);
}

export function pickerChoices(candidates: readonly string[], current: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const address of [...candidates, ...current]) {
    const key = address.trim().toLowerCase();
    if (key && !seen.has(key)) seen.set(key, address.trim());
  }
  return [...seen.keys()].sort().map((key) => seen.get(key) as string);
}

export function sameTeam(chosen: readonly string[], team: readonly string[]): boolean {
  const key = (addresses: readonly string[]) =>
    [...new Set(addresses.map((address) => address.trim().toLowerCase()))].sort().join('\n');
  return key(chosen) === key(team);
}

async function writeTeam(marketId: string, team: readonly string[]): Promise<number> {
  const response = await api.put<{ dealt: number }>(
    `/markets/${encodeURIComponent(marketId)}/reviewers`,
    { reviewers: team },
  );
  const held = useMarketStore().market;
  if (held?.id === marketId) writtenOver.set(toRaw(held), team);
  return response.data?.dealt ?? 0;
}

export function chooseReviewers(marketId: string, reviewers: readonly string[]): Promise<number> {
  const team = [...reviewers];
  const write: TeamWrite = {
    team,
    answer: writeTeam(marketId, team).finally(() => {
      if (unanswered.get(marketId) === write) unanswered.delete(marketId);
    }),
  };
  unanswered.set(marketId, write);
  return write.answer;
}
