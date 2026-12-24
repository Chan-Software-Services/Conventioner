import { api } from '@/utils/api';
import { MarketAction, mayTake } from '@/utils/marketActions';
import type { DiscordPossibleMatch, Market } from '@/assets/types/datatypes';

export type DiscordState = 'has_role' | 'in_server' | 'not_found' | 'no_username';

export const DISCORD_STATES: readonly DiscordState[] = [
  'has_role',
  'in_server',
  'not_found',
  'no_username',
];

const LABELS: Record<DiscordState, string> = {
  has_role: 'Has the role',
  in_server: 'In the server',
  not_found: 'Not found',
  no_username: 'No username',
};

const CHIPS: Record<DiscordState, string> = {
  has_role: 'chip chip--positive',
  in_server: 'chip chip--informational',
  not_found: 'chip chip--attention',
  no_username: 'chip chip--neutral',
};

export function isDiscordState(value: unknown): value is DiscordState {
  return typeof value === 'string' && (DISCORD_STATES as readonly string[]).includes(value);
}

export function discordStateLabel(state: DiscordState): string {
  return LABELS[state];
}

export function discordStateFrom(value: unknown): DiscordState | null {
  return isDiscordState(value) ? value : null;
}

export function agoWords(at: string, now: number): string {
  const minutes = Math.floor(Math.max(now - Date.parse(at), 0) / 60_000);
  const ago = (count: number, unit: string) => `${count} ${unit}${count === 1 ? '' : 's'} ago`;
  if (!(minutes >= 1)) return 'just now';
  if (minutes < 60) return ago(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return ago(hours, 'hour');
  return ago(Math.floor(hours / 24), 'day');
}

export function checkedAgo(checkedAt: string, now: number): string {
  return `Checked ${agoWords(checkedAt, now)}`;
}

export function mayCheckDiscord(market: Market | null | undefined): boolean {
  return (
    !!market?.discordSetUp &&
    !!market.discord?.guildId &&
    !!market.discord.usernameQuestion &&
    mayTake(market, MarketAction.ConnectDiscord)
  );
}

export type DiscordShown = DiscordState | 'possible_match' | 'check_again';

export const DISCORD_SHOWN: readonly DiscordShown[] = [
  'has_role',
  'in_server',
  'possible_match',
  'not_found',
  'no_username',
  'check_again',
];

const SHOWN_LABELS: Record<DiscordShown, string> = {
  ...LABELS,
  possible_match: 'Possible match',
  check_again: 'Check again',
};

const SHOWN_CHIPS: Record<DiscordShown, string> = {
  ...CHIPS,
  possible_match: 'chip chip--attention',
  check_again: 'chip chip--neutral',
};

export function discordShownLabel(shown: DiscordShown): string {
  return SHOWN_LABELS[shown];
}

export function discordShownChip(shown: DiscordShown): string {
  return SHOWN_CHIPS[shown];
}

export function discordShownFrom(value: unknown): DiscordShown | null {
  return typeof value === 'string' && (DISCORD_SHOWN as readonly string[]).includes(value)
    ? (value as DiscordShown)
    : null;
}

export interface DiscordVendor {
  state: DiscordState;
  shown: DiscordShown;
  matches: DiscordPossibleMatch[];
  moreMatches: number;
}

export function discordVendors(market: Market | null | undefined): Map<string, DiscordVendor> {
  const shown = new Map<string, DiscordVendor>();
  for (const vendor of market?.discordVendors ?? []) {
    const what = discordShownFrom(vendor.shown);
    if (!what || !isDiscordState(vendor.state)) continue;
    shown.set(vendor.applicationId, {
      state: vendor.state,
      shown: what,
      matches: vendor.possibleMatches ?? [],
      moreMatches: vendor.moreMatches ?? 0,
    });
  }
  return shown;
}

export function discordAsks(vendor: DiscordVendor | null | undefined): boolean {
  return vendor?.shown === 'possible_match' || vendor?.shown === 'check_again';
}

export function matchNames(match: DiscordPossibleMatch): string[] {
  return [...new Set([match.nick, match.displayName].filter((name): name is string => !!name))];
}

export async function declineMatch(
  marketId: string,
  applicationId: string,
  username: string,
): Promise<void> {
  await api.post(
    `/markets/${encodeURIComponent(marketId)}/discord/possible-matches/${encodeURIComponent(
      applicationId,
    )}/declined`,
    { username },
  );
}

export async function checkDiscord(marketId: string): Promise<void> {
  await api.post(`/markets/${encodeURIComponent(marketId)}/discord/check`);
}
