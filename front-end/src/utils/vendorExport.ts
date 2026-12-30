import { ApplicationStatus } from '@/assets/types/datatypes';
import { api } from '@/utils/api';
import type { DiscordShown } from '@/utils/discordCheck';
import { downloadErrorMessage, saveCsv } from '@/utils/download';
import { hasPlaceFilter, type ResultFilters, type VendorsShown } from '@/utils/resultFilters';
import type { AllViewFilter } from '@/utils/reviewQueue';
import { getFormattedDate } from '@/utils/utils';

export type ExportStatus = 'open' | 'follow_up' | 'approved' | 'rejected' | 'added';

export type ExportPaymentState = 'owes' | 'paid' | 'over';

export interface ExportFilters {
  statuses: ExportStatus[];
  placed: '' | 'placed' | 'unplaced';
  date: string;
  section: string;
  tier: string;
  size: '' | 'full' | 'half';
  search: string;
  searchBusinessName: boolean;
  answers: Record<string, string[]>;
  mine: boolean;
  payment: '' | ExportPaymentState;
  discord: DiscordShown[];
}

export const NO_FILTERS: ExportFilters = Object.freeze({
  statuses: [],
  placed: '',
  date: '',
  section: '',
  tier: '',
  size: '',
  search: '',
  searchBusinessName: false,
  answers: {},
  mine: false,
  payment: '',
  discord: [],
}) as ExportFilters;

export function vendorsPageSeed(page: {
  shown: VendorsShown;
  filters: ResultFilters;
  search: string;
  discord?: DiscordShown | null;
}): ExportFilters {
  const seed: ExportFilters = {
    ...NO_FILTERS,
    search: page.search.trim(),
    discord: page.discord ? [page.discord] : [],
  };
  if (page.shown === 'unassigned') {
    return {
      ...seed,
      statuses: ['approved', 'added'],
      placed: 'unplaced',
      date: page.filters.date,
    };
  }
  if (page.shown === 'rejected') seed.statuses = ['rejected'];
  if (!hasPlaceFilter(page.filters)) return seed;
  return {
    ...seed,
    placed: 'placed',
    date: page.filters.date,
    section: page.filters.section,
    tier: page.filters.tier,
    size: page.filters.choice,
  };
}

const ALL_VIEW_STATUSES: Record<AllViewFilter, ExportStatus[]> = {
  all: [],
  undecided: ['open'],
  [ApplicationStatus.NeedsFollowUp]: ['follow_up'],
  [ApplicationStatus.ReviewerApproved]: ['approved', 'added'],
  [ApplicationStatus.ReviewerRejected]: ['rejected'],
};

export function applicationsAllSeed(view: {
  filter: AllViewFilter;
  mine: boolean;
  search?: string;
}): ExportFilters {
  return {
    ...NO_FILTERS,
    statuses: [...ALL_VIEW_STATUSES[view.filter]],
    mine: view.mine,
    search: (view.search ?? '').trim(),
    searchBusinessName: true,
  };
}

export type ExportGroupId = 'vendor' | 'answers' | 'assignment' | 'payment' | 'discord';

export interface ExportColumn {
  id: string;
  label: string;
  group: ExportGroupId;
}

export interface ExportOffered {
  columns: ExportColumn[];
  groups: { id: ExportGroupId; label: string }[];
  defaultColumns: string[];
  statuses: { id: ExportStatus; label: string }[];
  dates: string[];
  sections: string[];
  tiers: string[];
  questions: { key: string; label: string; options: string[] }[];
  paymentStates: { id: ExportPaymentState; label: string }[];
  discordStates: { id: DiscordShown; label: string }[];
}

export interface ExportPreview {
  count: number;
  header: string[];
  rows: string[][];
  offered: ExportOffered;
}

export interface ColumnGroup {
  id: ExportGroupId;
  label: string;
  columns: ExportColumn[];
}

export function columnGroups(offered: Pick<ExportOffered, 'columns' | 'groups'>): ColumnGroup[] {
  return offered.groups
    .map((group) => ({
      ...group,
      columns: offered.columns.filter((column) => column.group === group.id),
    }))
    .filter((group) => group.columns.length);
}

export function defaultOrder(
  offered: Pick<ExportOffered, 'columns' | 'defaultColumns'>,
): ExportColumn[] {
  return offered.defaultColumns
    .map((id) => offered.columns.find((column) => column.id === id))
    .filter((column): column is ExportColumn => Boolean(column));
}

export function tickedColumn(
  order: ExportColumn[],
  column: ExportColumn,
  ticked: boolean,
): ExportColumn[] {
  const rest = order.filter((each) => each.id !== column.id);
  return ticked ? [...rest, column] : rest;
}

export function chosenColumns(order: ExportColumn[]): string[] {
  return order.map((column) => column.id);
}

const counted = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function exportSummary(vendors: number, columns: number): string {
  return `${counted(vendors, 'vendor')}, ${counted(columns, 'column')}`;
}

const SIZE_WORDS: Record<Exclude<ExportFilters['size'], ''>, string> = {
  full: 'Full table',
  half: 'Half table',
};

function placeWords(filters: ExportFilters): string[] {
  if (!filters.placed) return [];
  const assigned = filters.placed === 'placed' ? 'Assigned' : 'Not assigned';
  const on = filters.date ? ` on ${getFormattedDate(filters.date)}` : '';
  if (filters.placed === 'unplaced') return [`${assigned}${on}`];
  return [
    `${assigned}${on}`,
    ...(filters.section ? [`Section: ${filters.section}`] : []),
    ...(filters.tier ? [`Tier: ${filters.tier}`] : []),
    ...(filters.size ? [SIZE_WORDS[filters.size]] : []),
  ];
}

export function exportSearchLabel(filters: Pick<ExportFilters, 'searchBusinessName'>): string {
  return filters.searchBusinessName ? 'Name, business name or email' : 'Name or email';
}

export function exportFiltersSummary(
  filters: ExportFilters,
  offered: Pick<ExportOffered, 'statuses' | 'questions' | 'paymentStates' | 'discordStates'>,
): string {
  const labels = (ids: string[], options: { id: string; label: string }[]) =>
    ids.map((id) => options.find((option) => option.id === id)?.label ?? id).join(', ');
  const search = filters.search.trim();
  const payment = offered.paymentStates.find((state) => state.id === filters.payment);
  const parts = [
    ...(search ? [`${exportSearchLabel(filters)}: “${search}”`] : []),
    ...(payment ? [`Payment: ${payment.label}`] : []),
    ...placeWords(filters),
    ...(filters.statuses.length ? [`Status: ${labels(filters.statuses, offered.statuses)}`] : []),
    ...(filters.mine ? ['Mine'] : []),
    ...(filters.discord.length
      ? [`Discord: ${labels(filters.discord, offered.discordStates)}`]
      : []),
    ...offered.questions.flatMap((question) => {
      const answers = filters.answers[question.key];
      return answers?.length ? [`${question.label}: ${answers.join(', ')}`] : [];
    }),
  ];
  return parts.join(' · ') || 'All vendors';
}

export function localDay(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const exportUrl = (marketId: string) => `/markets/${encodeURIComponent(marketId)}/vendor-export`;

export async function fetchExportPreview(
  marketId: string,
  filters: ExportFilters,
  columns?: string[],
): Promise<ExportPreview> {
  const { data } = await api.post<ExportPreview>(`${exportUrl(marketId)}/preview`, {
    filters,
    ...(columns ? { columns } : {}),
  });
  return data;
}

export async function downloadExport(
  marketId: string,
  filters: ExportFilters,
  columns: string[],
): Promise<string | null> {
  try {
    const response = await api.post(
      exportUrl(marketId),
      { filters, columns, day: localDay() },
      { responseType: 'blob' },
    );
    saveCsv(response, `vendors_${localDay()}.csv`);
    return null;
  } catch (err: unknown) {
    return downloadErrorMessage(err, 'The export could not be downloaded.');
  }
}
