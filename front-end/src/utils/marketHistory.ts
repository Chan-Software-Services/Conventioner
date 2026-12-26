import { readersOf } from '@/utils/historyReaders';
import {
  asDetail,
  changedFields,
  day,
  fieldName,
  fieldValue,
  readerContext,
  recordedFields,
  sentence,
  valueText,
  type Detail,
  type EntryChanges,
  type HistoryContext,
} from '@/utils/historyReaders/shared';
import { getFormattedTimestamp } from '@/utils/utils';

export interface MarketHistoryEntry {
  id: string;
  actor: string | null;
  at: string;
  action: string;
  kind: string | null;
  vendors: string[];
  subject: Detail;
  detail: Detail | null;
  via?: { app: string; connection: string } | null;
  applicationCount?: number;
}

export const ASSIGNMENT_GROUP = 'Assignment';

export interface MarketHistoryGroup {
  group: string;
  actions: Array<{ id: string; label: string }>;
}

export type MarketHistoryPart =
  { kind: 'text'; text: string } | { kind: 'vendor'; name: string; email: string };

export type { HistoryContext };

export function entryParts(
  entry: MarketHistoryEntry,
  given: HistoryContext = {},
): MarketHistoryPart[] {
  const context = readerContext(given);
  for (const reader of readersOf(entry)) {
    if (reader.parts) return reader.parts(entry, context);
  }
  const { labels } = context;
  const { actor, text, vendor } = sentence(entry, context);
  const parts: MarketHistoryPart[] = [
    actor,
    text(labels[entry.action] ? `made a change: ${labels[entry.action]}` : 'made a change'),
  ];
  if (entry.vendors.length) parts.push(text(', about '), vendor);
  return parts;
}

export function entryWhen(entry: MarketHistoryEntry): string {
  return getFormattedTimestamp(entry.at) || entry.at;
}

export function entryDay(entry: MarketHistoryEntry): string {
  return day(entry.subject.date) || 'Every market day';
}

export { fieldName, fieldValue, valueText };

export interface ChangedField {
  field: string;
  before: string;
  after: string;
  hanging?: boolean;
}

export interface RecordedField {
  field: string;
  value: string;
}

export function entryChanges(entry: MarketHistoryEntry, given: HistoryContext = {}): EntryChanges {
  const context = readerContext(given);
  for (const reader of readersOf(entry)) {
    const changes = reader.changes?.(entry, context);
    if (changes) return changes;
  }
  const { path } = context;
  const detail = asDetail(entry.detail);
  const changes =
    detail.before && detail.after && typeof detail.after === 'object'
      ? { before: asDetail(detail.before), after: asDetail(detail.after) }
      : null;
  const changed = changes ? changedFields(changes.before, changes.after, path) : [];
  return { changed, recorded: recordedFields(entry, detail, context, !!changes) };
}

export function soleColumn(
  entry: MarketHistoryEntry,
  changed: readonly ChangedField[],
): string | null {
  if (!changed.length || changed.some((row) => row.before !== 'none')) return null;
  return entry.action === 'apply' && (entry.kind === 'submitted' || entry.kind === 'edited')
    ? 'Answer'
    : 'After';
}

export function dayStarts(isoDay: string): string {
  return new Date(`${isoDay}T00:00:00`).toISOString();
}

export function dayEnds(isoDay: string): string {
  const next = new Date(`${isoDay}T00:00:00`);
  next.setDate(next.getDate() + 1);
  return next.toISOString();
}
