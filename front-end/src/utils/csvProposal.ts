import { FIELD_TYPES } from '@/utils/applicationForm';
import {
  AVAILABLE_DATES_KEY,
  ESSENTIAL_KEYS,
  MAX_DATES_KEY,
  TIER_PREFERENCE_KEY,
  essentialLabel,
} from '@/utils/essentialFields';

export type Fate = 'submitted_at' | 'applicant_email' | 'essential' | 'custom' | 'left_out';

export type FieldType = (typeof FIELD_TYPES)[number]['value'];

export interface ProposedOption {
  value: string;
  count: number;
  rare: boolean;
  namesSomeone: boolean;
  keep: boolean;
}

export interface ProposedChoices {
  options: ProposedOption[];
  answers: number[][];
  check: string[];
}

export interface ProposedField {
  key: string;
  label: string;
  helpText: string | null;
  type: FieldType;
  required: boolean;
  options: ProposedOption[];
  dropped?: number;
  upload: boolean;
  optionsByType: Partial<Record<'select' | 'multi_select', ProposedChoices>>;
}

export interface ProposedColumn {
  index: number;
  header: string;
  group: string | null;
  answered: number;
  firstAnswers: string[];
  fate: Fate;
  essential: string | null;
  leftOut: 'organizer' | 'duplicate' | 'empty' | null;
  why: string;
  check: string[];
  field: ProposedField | null;
}

export interface ProposedDate {
  text: string;
  month: number;
  day: number;
  weekday: number | null;
  from: 'header' | 'answers';
  matches: string | null;
}

export type DisagreementKind = 'date' | 'tier';

export interface Proposal {
  rowCount: number;
  responses: number;
  columns: ProposedColumn[];
  plan: {
    dates: ProposedDate[];
    year: number | null;
    tiers: Array<{ name: string; matches: string | null }>;
    ceiling: { days: number; sentence: string; column: number; from: 'rules' | 'typesafe' } | null;
    disagreements: Array<{ kind: DisagreementKind; value: string }>;
    check: string[];
  };
  notAsked: Array<{ key: string; label: string; why: string }>;
  typesafe: { asked: boolean; dailyUsed?: boolean; retryAfter?: number };
}

export function waitInWords(seconds: number): string {
  if (seconds > 2 * 3600) {
    return `${Math.ceil(seconds / 3600)} hours`;
  }
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

type ChoiceType = 'select' | 'multi_select';

export interface RowChoice {
  fate: Fate;
  essential: string | null;
  type: FieldType;
  required: boolean;
  kept: Partial<Record<ChoiceType, string[]>>;
  corrected: boolean;
  newReading: boolean;
}

export interface ProposalDraft {
  rows: Record<number, RowChoice>;
  settled: Partial<Record<DisagreementKind, Record<string, string>>>;
  ceiling: { days: number | null; corrected: boolean; fromPlan?: boolean };
}

export function draftFrom(proposal: Proposal, planCeiling: number | null = null): ProposalDraft {
  const rows: Record<number, RowChoice> = {};
  for (const row of ledgerRows(proposal)) {
    const kept: RowChoice['kept'] = {};
    for (const type of ['select', 'multi_select'] as ChoiceType[]) {
      const read = row.field?.optionsByType[type]?.options;
      if (read) kept[type] = read.filter((o) => o.keep).map((o) => o.value);
    }
    rows[row.indexes[0]] = {
      fate: row.fate,
      essential: row.essential,
      type: row.field?.type ?? 'text',
      required: row.field?.required ?? false,
      kept,
      corrected: false,
      newReading: false,
    };
  }
  return {
    rows,
    settled: {},
    ceiling: planCeiling
      ? { days: planCeiling, corrected: false, fromPlan: true }
      : { days: proposal.plan.ceiling?.days ?? null, corrected: false },
  };
}

export function correct(draft: ProposalDraft, row: number, change: Partial<RowChoice>): void {
  const current = draft.rows[row];
  if (!current) return;
  const newReading = change.type !== undefined && change.type !== current.type;
  const next = { ...current, ...change, corrected: true, newReading };
  if (change.fate && change.fate !== 'essential') next.essential = null;
  draft.rows[row] = next;
}

export function toggleOption(draft: ProposalDraft, row: number, value: string): void {
  const current = draft.rows[row];
  if (!current || !isChoice(current.type)) return;
  const kept = current.kept[current.type] ?? [];
  const next = kept.includes(value) ? kept.filter((v) => v !== value) : [...kept, value];
  correct(draft, row, { kept: { ...current.kept, [current.type]: next } });
}

export function setCeiling(draft: ProposalDraft, days: number | null): void {
  draft.ceiling = { days, corrected: true };
}

export function keepsNoOption(field: ProposedField): boolean {
  return isChoice(field.type) && !field.options.some((o) => o.keep);
}

function isChoice(type: FieldType): type is ChoiceType {
  return type === 'select' || type === 'multi_select';
}

export function settle(
  draft: ProposalDraft,
  kind: DisagreementKind,
  value: string,
  choice: string,
): void {
  draft.settled = { ...draft.settled, [kind]: { ...(draft.settled[kind] ?? {}), [value]: choice } };
}

export function targetOf(choice: Pick<RowChoice, 'fate' | 'essential'>): string {
  return choice.fate === 'essential' ? `essential:${choice.essential}` : choice.fate;
}

export function choiceOfTarget(target: string): Pick<RowChoice, 'fate' | 'essential'> {
  if (target.startsWith('essential:'))
    return { fate: 'essential', essential: target.slice('essential:'.length) };
  return { fate: target as Fate, essential: null };
}

const SINGLE_TARGET = (target: string) =>
  target === 'submitted_at' || target === 'applicant_email' || target.startsWith('essential:');

export function takenBy(draft: ProposalDraft, target: string, row: number): number | null {
  if (!SINGLE_TARGET(target)) return null;
  const found = Object.entries(draft.rows).find(
    ([first, choice]) => Number(first) !== row && targetOf(choice) === target,
  );
  return found ? Number(found[0]) : null;
}

export function confirmChoices(draft: ProposalDraft) {
  return {
    rows: Object.entries(draft.rows).map(([first, choice]) => ({
      column: Number(first),
      fate: choice.fate,
      essential: choice.essential,
      type: choice.type,
      required: choice.required,
      kept: isChoice(choice.type) ? (choice.kept[choice.type] ?? []) : [],
    })),
    settled: draft.settled,
    ceiling: draft.ceiling.days,
  };
}

export interface LedgerRow {
  indexes: number[];
  header: string;
  members: string[];
  answered: number;
  firstAnswers: string[];
  fate: Fate;
  essential: string | null;
  why: string;
  check: string[];
  field: ProposedField | null;
}

const GRID_OPTION = /\[([^\]]+)\]\s*$/;

export function ledgerRows(proposal: Proposal): LedgerRow[] {
  const rows: LedgerRow[] = [];
  let grid: string | null = null;
  for (const column of proposal.columns) {
    const last = rows[rows.length - 1];
    const member = column.header.match(GRID_OPTION)?.[1]?.trim() ?? column.header;
    if (column.group && last && grid === column.group) {
      last.indexes.push(column.index);
      last.members.push(member);
      last.answered = Math.max(last.answered, column.answered);
      for (const reason of column.check) if (!last.check.includes(reason)) last.check.push(reason);
      continue;
    }
    grid = column.group;
    rows.push({
      indexes: [column.index],
      header: column.group ?? column.header,
      members: column.group ? [member] : [],
      answered: column.answered,
      firstAnswers: column.firstAnswers,
      fate: column.fate,
      essential: column.essential,
      why: column.why,
      check: [...column.check],
      field: column.field,
    });
  }
  return rows;
}

export function draftRows(proposal: Proposal, draft: ProposalDraft): LedgerRow[] {
  return ledgerRows(proposal).map((row) => {
    const choice = draft.rows[row.indexes[0]];
    if (!choice) return row;
    const field = row.field && {
      ...row.field,
      type: choice.type,
      required: choice.required,
      ...optionsFor(row.field, choice),
    };
    const proposed = choice.fate === row.fate && choice.essential === row.essential;
    return {
      ...row,
      fate: choice.fate,
      essential: choice.essential,
      why: proposed ? row.why : '',
      check: checksOf(row, choice),
      field,
    };
  });
}

function checksOf(row: LedgerRow, choice: RowChoice): string[] {
  if (!choice.corrected) return row.check;
  if (!choice.newReading || !isChoice(choice.type)) return [];
  return row.field?.optionsByType[choice.type]?.check ?? [];
}

function optionsFor(
  field: ProposedField,
  choice: RowChoice,
): Pick<ProposedField, 'options' | 'dropped'> {
  if (!isChoice(choice.type)) return { options: [], dropped: 0 };
  const read = field.optionsByType[choice.type];
  if (!read) return { options: [], dropped: 0 };
  const kept = new Set(choice.kept[choice.type] ?? []);
  return {
    options: read.options.map((o) => ({ ...o, keep: kept.has(o.value) })),
    dropped: droppedBy(read, kept),
  };
}

export function droppedBy(read: ProposedChoices, kept: Set<string>): number {
  if (kept.size === 0) return 0;
  return read.answers.filter(
    (answer) => answer.length > 0 && !answer.some((i) => kept.has(read.options[i]?.value ?? '')),
  ).length;
}

export function notAsked(
  proposal: Proposal,
  draft: ProposalDraft,
): Array<{ key: string; label: string; status: string; why: string }> {
  const answered = new Set(Object.values(draft.rows).map((r) => r.essential));
  if (
    draftRows(proposal, draft).some(
      (row) => row.essential === TIER_PREFERENCE_KEY && row.indexes.length > 1,
    )
  ) {
    answered.add(AVAILABLE_DATES_KEY);
  }
  return ESSENTIAL_KEYS.filter((key) => !answered.has(key)).map((key) => ({
    key,
    label: essentialLabel(key),
    status: key === MAX_DATES_KEY ? 'No personal limit' : 'Not asked',
    why:
      proposal.notAsked.find((q) => q.key === key)?.why ??
      'You gave the column that answered it another use',
  }));
}

export function planRowsToCheck(
  proposal: Proposal,
  draft: ProposalDraft,
): Record<'dates' | 'tiers' | 'ceiling', boolean> {
  const unsettled = (kind: DisagreementKind) =>
    proposal.plan.disagreements.some((d) => d.kind === kind && !draft.settled[kind]?.[d.value]);
  return {
    dates: unsettled('date'),
    tiers: unsettled('tier'),
    ceiling: proposal.plan.check.length > 0 && !draft.ceiling.corrected && !draft.ceiling.fromPlan,
  };
}

export interface ProposalCounts {
  toCheck: number;
  applicant: number;
  submittedAt: number;
  essential: number;
  custom: number;
  leftOut: number;
}

export function proposalCounts(proposal: Proposal, draft?: ProposalDraft): ProposalCounts {
  const rows = draft ? draftRows(proposal, draft) : ledgerRows(proposal);
  const plan = planRowsToCheck(proposal, draft ?? draftFrom(proposal));
  const counted = (fate: Fate) => rows.filter((r) => r.fate === fate).length;
  return {
    toCheck: rows.filter((r) => r.check.length).length + Object.values(plan).filter(Boolean).length,
    applicant: counted('applicant_email'),
    submittedAt: counted('submitted_at'),
    essential: counted('essential'),
    custom: counted('custom'),
    leftOut: counted('left_out'),
  };
}

export interface RailLine {
  key: 'who-and-when' | 'essential' | 'custom' | 'left-out';
  count: number;
  words: string;
}

export function railLines(counts: ProposalCounts): RailLine[] {
  const whoAndWhen = counts.applicant + counts.submittedAt;
  const what =
    counts.applicant && !counts.submittedAt
      ? 'who applied'
      : counts.submittedAt && !counts.applicant
        ? 'when each applied'
        : 'who applied and when';
  const one = (count: number, single: string, many: string) => (count === 1 ? single : many);
  return [
    { key: 'who-and-when', count: whoAndWhen, words: `${one(whoAndWhen, 'says', 'say')} ${what}` },
    {
      key: 'essential',
      count: counts.essential,
      words: one(counts.essential, 'answers an essential question', 'answer essential questions'),
    },
    {
      key: 'custom',
      count: counts.custom,
      words: one(counts.custom, 'becomes your question', 'become your questions'),
    },
    { key: 'left-out', count: counts.leftOut, words: 'left out' },
  ];
}

export function initialYear(plan: Proposal['plan'], today: Date = new Date()): number {
  return plan.year ?? today.getFullYear();
}

const WEEKDAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

function weekdayIn(date: Pick<ProposedDate, 'month' | 'day'>, year: number): number {
  return (new Date(Date.UTC(year, date.month - 1, date.day)).getUTCDay() + 6) % 7;
}

type Weekdayed = Pick<ProposedDate, 'text' | 'month' | 'day' | 'weekday'>;

export function weekdaysFit(dates: Weekdayed[], year: number): boolean | null {
  const stated = dates.filter((d) => d.weekday !== null);
  if (!stated.length) return null;
  return stated.every((d) => weekdayIn(d, year) === d.weekday);
}

export function weekdayNote(dates: Weekdayed[], year: number): string {
  const stated = dates.find((d) => d.weekday !== null);
  if (!stated) return '';
  const actual = weekdayIn(stated, year);
  return actual === stated.weekday
    ? `${stated.text} is a ${WEEKDAY_NAMES[actual]} in ${year}`
    : `${stated.text} is a ${WEEKDAY_NAMES[actual]} in ${year}, not a ${WEEKDAY_NAMES[stated.weekday ?? actual]}`;
}

export function dateInYear(date: Pick<ProposedDate, 'month' | 'day'>, year: number): string {
  return `${year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
}
