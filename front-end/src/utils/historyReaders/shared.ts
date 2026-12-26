import { IntakeMode, type FormField, type RejectionQuestion } from '@/assets/types/datatypes';
import {
  ESSENTIAL_KEY_PREFIX,
  TABLE_SHARE_ALSO_KEY,
  TABLE_SHARE_ANSWER_KEY,
  TABLE_SHARE_EMAIL_KEY,
  answerLabel,
  essentialAnswerText,
  essentialLabel,
  inFormOrder,
} from '@/utils/essentialFields';
import { NAMED_VALUES, WORDED_VALUES } from './index';
import type {
  ChangedField,
  MarketHistoryEntry,
  MarketHistoryPart,
  RecordedField,
} from '@/utils/marketHistory';
import { pathPhaseLabel } from '@/utils/marketGuide';
import { getRoleDisplayName } from '@/utils/permissions';
import { getShortDate } from '@/utils/utils';
import { vendorName, type VendorNames } from '@/utils/vendorIdentity';

export type Detail = Record<string, unknown>;

export interface HistoryContext {
  names?: VendorNames;
  labels?: Readonly<Record<string, string>>;
  path?: IntakeMode;
  own?: string;
  questions?: readonly RejectionQuestion[];
  fields?: readonly FormField[];
  dayLeads?: boolean;
}

export type ReaderContext = Required<HistoryContext>;

export const CONTEXT_DEFAULTS: Readonly<ReaderContext> = {
  names: {},
  labels: {},
  path: IntakeMode.Csv,
  own: '',
  questions: [],
  fields: [],
  dayLeads: false,
};

export function readerContext(context: HistoryContext): ReaderContext {
  const given = Object.entries(context).filter(([, value]) => value !== undefined);
  return { ...CONTEXT_DEFAULTS, ...Object.fromEntries(given) };
}

export interface EntryChanges {
  changed: ChangedField[];
  recorded: RecordedField[];
}

export interface HistoryReader {
  parts?(entry: MarketHistoryEntry, context: ReaderContext): MarketHistoryPart[];
  changes?(entry: MarketHistoryEntry, context: ReaderContext): EntryChanges | undefined;
}

export type HistoryReaders = Readonly<Record<string, HistoryReader>>;

export interface HistoryArea {
  readers: HistoryReaders;
  namedValues?: Readonly<Partial<Record<string, (value: string) => string>>>;
  wordedValues?: Readonly<Partial<Record<string, (value: unknown) => string>>>;
}

export function asDetail(value: unknown): Detail {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Detail) : {};
}

export function str(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

export function day(value: unknown): string {
  return value ? getShortDate(String(value)) : '';
}

export function listed(words: string[]): string {
  const unique = [...new Set(words)];
  if (unique.length <= 1) return unique.join('');
  return `${unique.slice(0, -1).join(', ')} and ${unique[unique.length - 1]}`;
}

export function sentence(entry: MarketHistoryEntry, context: ReaderContext) {
  const text = (words: string): MarketHistoryPart => ({ kind: 'text', text: words });
  const who = (email: unknown): MarketHistoryPart => ({
    kind: 'vendor',
    name: vendorName(str(email), context.names),
    email: str(email).trim(),
  });
  const detail = asDetail(entry.detail);
  const before = asDetail(detail.before);
  const after = asDetail(detail.after);
  const vendor = who(entry.vendors[0]);
  const person = entry.actor || 'Someone';
  const actor = text(entry.via ? `${person}, through ${entry.via.app}, ` : `${person} `);
  const onDay = (value: unknown) => (value && !context.dayLeads ? ` on ${day(value)}` : '');
  return { text, who, detail, before, after, vendor, actor, onDay };
}

export function rowLabel(
  entry: MarketHistoryEntry,
  labels: Readonly<Record<string, string>>,
): string {
  const id = str(entry.subject.action);
  return labels[id] ?? id;
}

function accepted(detail: Detail): string {
  return detail.by_invitation === true ? ', which they accepted' : '';
}

export function roleGiven(entry: MarketHistoryEntry, context: ReaderContext): MarketHistoryPart[] {
  const { actor, text, after, detail } = sentence(entry, context);
  return [
    actor,
    text(
      `gave ${str(entry.subject.email)} the ${getRoleDisplayName(str(after.role))} role` +
        accepted(detail),
    ),
  ];
}

export function roleChanged(
  entry: MarketHistoryEntry,
  context: ReaderContext,
): MarketHistoryPart[] {
  const { actor, text, before, after, detail } = sentence(entry, context);
  return [
    actor,
    text(
      `changed ${str(entry.subject.email)} from ${getRoleDisplayName(str(before.role))} to ` +
        getRoleDisplayName(str(after.role)) +
        accepted(detail),
    ),
  ];
}

function asARole(role: unknown): string {
  const name = getRoleDisplayName(str(role));
  return `${/^[AEIOU]/.test(name) ? 'an' : 'a'} ${name}`;
}

export function invited(entry: MarketHistoryEntry, context: ReaderContext): MarketHistoryPart[] {
  const { actor, text, detail } = sentence(entry, context);
  return [actor, text(`invited ${str(entry.subject.email)} as ${asARole(detail.role)}`)];
}

export function invitationWithdrawn(
  entry: MarketHistoryEntry,
  context: ReaderContext,
): MarketHistoryPart[] {
  const { actor, text } = sentence(entry, context);
  return [actor, text(`withdrew the invitation to ${str(entry.subject.email)}`)];
}

export function invitationDeclined(
  entry: MarketHistoryEntry,
  context: ReaderContext,
): MarketHistoryPart[] {
  const { actor, text, detail } = sentence(entry, context);
  return [actor, text(`declined the ${getRoleDisplayName(str(detail.role))} role`)];
}

export function roleTaken(entry: MarketHistoryEntry, context: ReaderContext): MarketHistoryPart[] {
  const { actor, text, before } = sentence(entry, context);
  return [
    actor,
    text(`took the ${getRoleDisplayName(str(before.role))} role from ${str(entry.subject.email)}`),
  ];
}

function permissionState(value: unknown): string {
  const state = asDetail(value);
  return `${fieldValue('role', state.role)}, ${fieldValue('source', state.source)}`;
}

export function permissionRows(entry: MarketHistoryEntry, context: ReaderContext): EntryChanges {
  const { labels } = context;
  const detail = asDetail(entry.detail);
  const before = asDetail(detail.before);
  const after = asDetail(detail.after);
  return {
    changed: Object.keys(after).map((id) => ({
      field: labels[id] ?? id,
      before: permissionState(before[id]),
      after: permissionState(after[id]),
    })),
    recorded: [],
  };
}

export function fieldName(key: string): string {
  if (key === 'follow_up_owner') return 'Follow-up owner';
  const label = essentialLabel(key);
  if (label !== key) return label;
  const words = key.replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const LONGEST_VALUE = 240;

export function valueText(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'none';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  const words = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return words.length > LONGEST_VALUE ? `${words.slice(0, LONGEST_VALUE)}…` : words;
}

export function fieldValue(key: string, value: unknown, path: IntakeMode = IntakeMode.Csv): string {
  if (key.startsWith(ESSENTIAL_KEY_PREFIX) && essentialLabel(key) !== key) {
    return essentialAnswerText(key, value).trim() || 'none';
  }
  const worded = WORDED_VALUES[key];
  if (worded) return worded(value);
  const name = key === 'phase' ? (phase: string) => pathPhaseLabel(phase, path) : NAMED_VALUES[key];
  return name && typeof value === 'string' && value ? name(value) : valueText(value);
}

const TABLE_SHARE_KEYS = [TABLE_SHARE_EMAIL_KEY, TABLE_SHARE_ALSO_KEY, TABLE_SHARE_ANSWER_KEY];

function tableShareAnswer(snapshot: Detail): unknown {
  const words = snapshot[TABLE_SHARE_ANSWER_KEY];
  return typeof words === 'string' && words.trim() ? words : snapshot[TABLE_SHARE_EMAIL_KEY];
}

function keptFields(
  kept: Detail,
  over: Detail | null,
  fields: readonly FormField[],
  said: string,
): RecordedField[] {
  const rows: RecordedField[] = [];
  let wroteTableShare = false;
  for (const key of inFormOrder(Object.keys(kept), fields)) {
    const share = TABLE_SHARE_KEYS.includes(key);
    if (share && wroteTableShare) continue;
    wroteTableShare ||= share;
    const asked = share ? TABLE_SHARE_EMAIL_KEY : key;
    const reading = (snapshot: Detail) =>
      essentialAnswerText(asked, share ? tableShareAnswer(snapshot) : snapshot[key]).trim();
    const label = answerLabel(asked, fields);
    rows.push({ field: `${said}: ${label}`, value: reading(kept) || 'none' });
    if (over) rows.push({ field: `They wrote: ${label}`, value: reading(over) || 'left it blank' });
  }
  return rows;
}

export function changedFields(before: Detail, after: Detail, path: IntakeMode): ChangedField[] {
  const rows: ChangedField[] = [];
  let wroteTableShare = false;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (TABLE_SHARE_KEYS.includes(key)) {
      if (wroteTableShare) continue;
      wroteTableShare = true;
      const row = {
        field: fieldName(TABLE_SHARE_EMAIL_KEY),
        before: fieldValue(TABLE_SHARE_EMAIL_KEY, tableShareAnswer(before), path),
        after: fieldValue(TABLE_SHARE_EMAIL_KEY, tableShareAnswer(after), path),
      };
      if (row.before !== row.after) rows.push(row);
      continue;
    }
    rows.push({
      field: fieldName(key),
      before: fieldValue(key, before[key], path),
      after: fieldValue(key, after[key], path),
    });
  }
  return rows;
}

const AS_IT_LANDED = ['rejected_by_rules', 'returned_by_rules'];

function recordedField(
  entry: MarketHistoryEntry,
  detail: Detail,
  key: string,
  value: unknown,
  context: ReaderContext,
): RecordedField[] {
  if ((key === 'kept' || key === 'matched') && value && typeof value === 'object') {
    const over = key === 'kept' && detail.kept_over ? asDetail(detail.kept_over) : null;
    const said = key === 'kept' ? 'Kept' : 'Their answer now matches';
    return keptFields(value as Detail, over, context.fields, said);
  }
  if (key === 'kept_over') return [];
  if (AS_IT_LANDED.includes(key) && (value === false || value === 0)) return [];
  if (key === 'dealt_to' && value && typeof value === 'object')
    return [{ field: fieldName(key), value: eachDealtTo(entry, asDetail(value)) }];
  return [{ field: fieldName(key), value: key === 'date' ? day(value) : valueText(value) }];
}

export function recordedFields(
  entry: MarketHistoryEntry,
  detail: Detail,
  context: ReaderContext,
  beside: boolean,
): RecordedField[] {
  return Object.entries(detail)
    .filter(([key]) => !beside || (key !== 'before' && key !== 'after'))
    .flatMap(([key, value]) => recordedField(entry, detail, key, value, context));
}

function eachDealtTo(entry: MarketHistoryEntry, dealt: Detail): string {
  const ids = Array.isArray(entry.subject.application_ids) ? entry.subject.application_ids : [];
  return ids
    .map((id, index) => [str(entry.vendors[index]), str(dealt[str(id)])])
    .filter(([, reviewer]) => reviewer)
    .map(([vendor, reviewer]) => `${vendor}: ${reviewer}`)
    .join(', ');
}

export function vendorAnswers(entry: MarketHistoryEntry, context: ReaderContext): EntryChanges {
  const { fields } = context;
  const detail = asDetail(entry.detail);
  const before = asDetail(detail.before);
  const after = asDetail(detail.after);
  const reading = (key: string, value: unknown) => essentialAnswerText(key, value).trim() || 'none';
  const changed: ChangedField[] = [];
  let wroteTableShare = false;
  for (const key of inFormOrder(
    [...new Set([...Object.keys(before), ...Object.keys(after)])],
    fields,
  )) {
    const share = TABLE_SHARE_KEYS.includes(key);
    if (share && wroteTableShare) continue;
    wroteTableShare ||= share;
    const row = share
      ? {
          field: answerLabel(TABLE_SHARE_EMAIL_KEY, fields),
          before: reading(TABLE_SHARE_EMAIL_KEY, tableShareAnswer(before)),
          after: reading(TABLE_SHARE_EMAIL_KEY, tableShareAnswer(after)),
        }
      : {
          field: answerLabel(key, fields),
          before: reading(key, before[key]),
          after: reading(key, after[key]),
        };
    if (row.before !== row.after) changed.push(row);
  }
  return { changed, recorded: recordedFields(entry, detail, context, true) };
}
