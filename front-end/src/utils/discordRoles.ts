import { api } from '@/utils/api';
import { mayCheckDiscord } from '@/utils/discordCheck';
import { formTextQuestions } from '@/utils/discordQuestion';
import { hasAssignment } from '@/utils/marketPage';
import type { DiscordRoleRun, Market } from '@/assets/types/datatypes';

export type RoleOutcome =
  'given' | 'already_had' | 'not_found' | 'no_username' | 'not_yet' | 'failed';

export const ROLE_OUTCOMES: readonly RoleOutcome[] = [
  'given',
  'already_had',
  'not_found',
  'no_username',
  'not_yet',
  'failed',
];

const REASONED: readonly RoleOutcome[] = ['not_yet', 'failed'];

const LABELS: Record<RoleOutcome, string> = {
  given: 'Given',
  already_had: 'Already had it',
  not_found: 'Not found',
  no_username: 'No username',
  not_yet: 'Not given yet',
  failed: 'Failed',
};

const CHIPS: Record<RoleOutcome, string> = {
  given: 'chip chip--positive',
  already_had: 'chip chip--positive',
  not_found: 'chip chip--attention',
  no_username: 'chip chip--neutral',
  not_yet: 'chip chip--attention',
  failed: 'chip chip--destructive',
};

export function isRoleOutcome(value: unknown): value is RoleOutcome {
  return typeof value === 'string' && (ROLE_OUTCOMES as readonly string[]).includes(value);
}

export function roleOutcomeLabel(outcome: RoleOutcome): string {
  return LABELS[outcome];
}

export function roleOutcomeChip(outcome: RoleOutcome): string {
  return CHIPS[outcome];
}

export function mayGiveRoles(market: Market | null | undefined): boolean {
  return mayCheckDiscord(market) && !!market?.discord?.roleId;
}

export type RolesNeed = 'role' | 'question' | 'assignment';

export function rolesStillNeed(market: Market | null | undefined): RolesNeed[] {
  const needs: RolesNeed[] = [];
  if (!market?.discord?.roleId) needs.push('role');
  const question = market?.discord?.usernameQuestion;
  if (!formTextQuestions(market).some((field) => field.key === question)) needs.push('question');
  if (!hasAssignment(market)) needs.push('assignment');
  return needs;
}

export function giveRolesQuestion(roleName: string, assigned: number | null): string {
  const role = roleName || 'the role';
  if (assigned === null) return `Give ${role} to every assigned vendor?`;
  return `Give ${role} to ${assigned} assigned ${assigned === 1 ? 'vendor' : 'vendors'}?`;
}

export async function giveRoles(marketId: string): Promise<void> {
  await api.post(`/markets/${encodeURIComponent(marketId)}/discord/role-run`);
}

export interface RoleRunGroup {
  outcome: RoleOutcome;
  reason: string;
  applicationIds: string[];
}

export function roleRunGroups(run: DiscordRoleRun | null | undefined): RoleRunGroup[] {
  const groups: RoleRunGroup[] = [];
  for (const outcome of ROLE_OUTCOMES) {
    for (const each of run?.outcomes ?? []) {
      if (each.outcome !== outcome) continue;
      const reason = REASONED.includes(outcome) ? (each.reason ?? '') : '';
      let group = groups.find((g) => g.outcome === outcome && g.reason === reason);
      if (!group) {
        group = { outcome, reason, applicationIds: [] };
        groups.push(group);
      }
      group.applicationIds.push(each.applicationId);
    }
  }
  return groups;
}

export function roleRunGroupKey(group: RoleRunGroup): string {
  return `${group.outcome}:${group.reason}`;
}

export interface RoleRunRow {
  key: string;
  group: RoleRunGroup;
  applicationId: string;
  email: string | undefined;
}

export function roleRunRows(
  groups: readonly RoleRunGroup[],
  addresses: ReadonlyMap<string, string>,
): RoleRunRow[] {
  return groups.flatMap((group) =>
    group.applicationIds.map((applicationId) => ({
      key: `${roleRunGroupKey(group)}\n${applicationId}`,
      group,
      applicationId,
      email: addresses.get(applicationId),
    })),
  );
}

export function roleRunGroupsDrawn(
  rows: readonly RoleRunRow[],
): { group: RoleRunGroup; rows: RoleRunRow[] }[] {
  const drawn: { group: RoleRunGroup; rows: RoleRunRow[] }[] = [];
  for (const row of rows) {
    const last = drawn.at(-1);
    if (last?.group === row.group) last.rows.push(row);
    else drawn.push({ group: row.group, rows: [row] });
  }
  return drawn;
}

export function roleRunCounts(run: DiscordRoleRun | null | undefined): Map<RoleOutcome, number> {
  const counts = new Map(ROLE_OUTCOMES.map((outcome) => [outcome, 0]));
  for (const each of run?.outcomes ?? []) {
    if (isRoleOutcome(each.outcome)) counts.set(each.outcome, (counts.get(each.outcome) ?? 0) + 1);
  }
  return counts;
}

export function roleRunPossibleMatches(
  run: DiscordRoleRun | null | undefined,
  offered: ReadonlySet<string>,
): number {
  return (run?.outcomes ?? []).filter(
    (each) => each.outcome === 'not_found' && offered.has(each.applicationId),
  ).length;
}

export function roleRunSummary(counts: Map<RoleOutcome, number>, possibleMatches = 0): string {
  const said = ROLE_OUTCOMES.filter((outcome) => (counts.get(outcome) ?? 0) > 0).map((outcome) => {
    const words = `${counts.get(outcome)} ${roleOutcomeLabel(outcome).toLowerCase()}`;
    if (outcome !== 'not_found' || possibleMatches <= 0) return words;
    return `${words} (${possibleMatches} possible ${possibleMatches === 1 ? 'match' : 'matches'})`;
  });
  return said.length ? said.join(', ') : 'no assigned vendors';
}

export function possibleMatchesLine(possibleMatches: number): string {
  const have = possibleMatches === 1 ? 'has' : 'have';
  return `${possibleMatches} ${have} a possible match to confirm or decline.`;
}
