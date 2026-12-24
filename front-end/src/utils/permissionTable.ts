import { MarketRole, type PermissionTableRow } from '@/assets/types/datatypes';
import { getRoleDisplayName } from '@/utils/permissions';
import { getFormattedTimestamp } from '@/utils/utils';
import { MarketAction } from '@/utils/marketActions';

export interface PermissionState {
  role: string;
  source: string;
}

interface EntryBase {
  id: string;
  actor: string;
  at: string;
  action: string;
}

interface RowChange extends EntryBase {
  kind: 'permission_set' | 'permission_reset';
  subject: { action: string };
  detail: { before: PermissionState; after: PermissionState };
}

interface TableChange extends EntryBase {
  kind: 'permission_table_reset' | 'permission_table_copied';
  subject: Record<string, never>;
  detail: { before: Record<string, PermissionState>; after: Record<string, PermissionState> };
}

export type PermissionHistoryEntry = RowChange | TableChange;

export const WHO_MAY_CHOICES: MarketRole[] = [
  MarketRole.Viewer,
  MarketRole.Editor,
  MarketRole.Admin,
  MarketRole.Owner,
];

const ROLE_WORDS: Record<MarketRole, { choice: string; whoMay: string; plural: string }> = {
  [MarketRole.Viewer]: {
    choice: 'Viewer and above',
    whoMay: 'anyone with a role',
    plural: 'Viewers',
  },
  [MarketRole.Editor]: {
    choice: 'Editor and above',
    whoMay: 'only Editors, Admins and the owner',
    plural: 'Editors',
  },
  [MarketRole.Admin]: {
    choice: 'Admin and above',
    whoMay: 'only Admins and the owner',
    plural: 'Admins',
  },
  [MarketRole.Owner]: { choice: 'Owner only', whoMay: 'only the owner', plural: 'the owner' },
};

export function whoMayTake(
  table: PermissionTableRow[] | undefined,
  action: MarketAction,
): string | null {
  return table?.find((r) => r.id === action)?.whoMay ?? null;
}

export function whoMayLabel(role: MarketRole): string {
  return ROLE_WORDS[role].choice;
}

export function groupedRows(
  table: PermissionTableRow[],
): Array<{ group: string; rows: PermissionTableRow[] }> {
  const groups: Array<{ group: string; rows: PermissionTableRow[] }> = [];
  for (const row of table) {
    const last = groups[groups.length - 1];
    if (last && last.group === row.group) last.rows.push(row);
    else groups.push({ group: row.group, rows: [row] });
  }
  return groups;
}

export function heldRows(table: PermissionTableRow[]): PermissionTableRow[] {
  return table.filter((row) => row.source !== 'built-in');
}

export function sourceLine(row: PermissionTableRow, entries: PermissionHistoryEntry[]): string {
  if (row.source === 'built-in') return 'Built-in default';
  if (row.source === 'organization') return 'Copied from the organization';
  const change = entries.find(
    (entry) => entry.kind === 'permission_set' && entry.subject?.action === row.id,
  );
  if (!change) return 'Changed on this market';
  return `Changed on this market by ${change.actor}, ${getFormattedTimestamp(change.at)}`;
}

export function defaultSourceLine(
  row: PermissionTableRow,
  entries: PermissionHistoryEntry[],
): string {
  if (row.source === 'built-in') return 'Built-in default';
  const change = entries.find(
    (entry) => entry.kind === 'permission_set' && entry.subject?.action === row.id,
  );
  if (!change) return 'Set for this organization';
  return `Set for this organization by ${change.actor}, ${getFormattedTimestamp(change.at)}`;
}

export const DEFAULT_REACHES =
  'Markets created from now on start with this. The markets it already holds keep their own.';

export function defaultChangeQuestion(row: PermissionTableRow): string {
  return `Change “${row.label}” for new markets?`;
}

export function changeQuestion(row: PermissionTableRow, role: MarketRole): string {
  return `Let ${ROLE_WORDS[role].whoMay} ${row.mayWhat}?`;
}

function listed(words: string[]): string {
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0]!;
}

export function changeConsequence(from: MarketRole, to: MarketRole): string {
  const rank = (role: MarketRole) => WHO_MAY_CHOICES.indexOf(role);
  const [low, high] = rank(from) < rank(to) ? [from, to] : [to, from];
  const between = WHO_MAY_CHOICES.slice(rank(low), rank(high)).map(
    (role) => ROLE_WORDS[role].plural,
  );
  return `${listed(between)} ${rank(from) < rank(to) ? 'lose' : 'gain'} this.`;
}

const SELF_PROMOTION: Partial<
  Record<string, { note: string; at: Partial<Record<MarketRole, string>> }>
> = {
  [MarketAction.ManageEditorsAndViewers]: {
    note: 'At “Viewer and above”, any Viewer can make themself an Editor.',
    at: { [MarketRole.Viewer]: 'A Viewer could then make themself an Editor.' },
  },
};

export function selfPromotionNote(rowId: string): string | null {
  return SELF_PROMOTION[rowId]?.note ?? null;
}

export function selfPromotionWarning(rowId: string, role: MarketRole): string | null {
  return SELF_PROMOTION[rowId]?.at[role] ?? null;
}

function roleName(state: PermissionState | undefined): string {
  return state?.role ? getRoleDisplayName(state.role) : 'unknown';
}

function isTableChange(entry: PermissionHistoryEntry): entry is TableChange {
  return entry.kind === 'permission_table_reset' || entry.kind === 'permission_table_copied';
}

export function changeLines(
  entry: PermissionHistoryEntry,
  table: PermissionTableRow[],
): { title: string; rows: string[] } {
  const label = (id: string) => table.find((row) => row.id === id)?.label ?? id;
  if (isTableChange(entry)) {
    const before = entry.detail?.before ?? {};
    const after = entry.detail?.after ?? {};
    const order = (id: string) => {
      const at = table.findIndex((row) => row.id === id);
      return at === -1 ? table.length : at;
    };
    const ids = Object.keys(before).sort((a, b) => order(a) - order(b));
    return {
      title:
        entry.kind === 'permission_table_copied'
          ? "Copied the organization's defaults"
          : 'Reset to built-in defaults',
      rows: ids.map((id) => `${label(id)}: ${roleName(before[id])} to ${roleName(after[id])}`),
    };
  }
  const change = `${roleName(entry.detail?.before)} to ${roleName(entry.detail?.after)}`;
  return {
    title: label(entry.subject?.action ?? ''),
    rows: [entry.kind === 'permission_reset' ? `${change}, its built-in default` : change],
  };
}
