import type { MarketHistoryEntry, MarketHistoryPart } from '@/utils/marketHistory';
import { plural } from '@/utils/utils';
import { asDetail, day, sentence, str, type HistoryReaders, type ReaderContext } from './shared';

function table(value: unknown): string {
  const at = asDetail(value);
  const code = str(at.table_code);
  return at.table_choice ? `${code} (${str(at.table_choice)})` : code;
}

const PLACEMENT_WORDS: Readonly<
  Record<string, (entry: MarketHistoryEntry, context: ReaderContext) => MarketHistoryPart[]>
> = {
  placed(entry, context) {
    const { before, detail, text, vendor } = sentence(entry, context);
    return before.table_code
      ? [text('moved '), vendor, text(` from ${str(before.table_code)} to ${table(detail)}`)]
      : [text('assigned '), vendor, text(` at ${table(detail)}`)];
  },
  freed(entry, context) {
    const { detail, text, vendor } = sentence(entry, context);
    return [text(`freed ${str(detail.table_code)}, leaving `), vendor, text(' with no table')];
  },
  swapped(entry, context) {
    const { detail, text, who } = sentence(entry, context);
    const [first, second] = Array.isArray(detail.seats) ? detail.seats.map(asDetail) : [];
    if (!first || !second) {
      const [a, b] = entry.vendors;
      return b ? [text('swapped '), who(a), text(' and '), who(b)] : [text('swapped '), who(a)];
    }
    return [
      text('swapped '),
      who(first.email),
      text(' and '),
      who(second.email),
      text(` - now at ${str(first.table_code)} and ${str(second.table_code)}`),
    ];
  },
  assigned(entry, context) {
    const { detail, text } = sentence(entry, context);
    const written = Number(detail.placements_written) || 0;
    const pins = Number(detail.pins_preserved) || 0;
    return [
      text(
        `allocated tables: ${plural(written, 'assignment', 'assignments')} written` +
          (pins ? `, ${plural(pins, 'pin', 'pins')} preserved` : ''),
      ),
    ];
  },
};

export const PLACEMENT_KINDS: readonly string[] = Object.keys(PLACEMENT_WORDS);

export function isPlacementKind(kind: string | null): boolean {
  return kind !== null && PLACEMENT_KINDS.includes(kind);
}

function afterResults(entry: MarketHistoryEntry): string {
  const detail = asDetail(entry.detail);
  if (detail.after_results !== true) return '';
  const shown =
    entry.kind === 'freed'
      ? str(detail.table_code)
      : entry.kind === 'placed'
        ? str(asDetail(detail.before).table_code)
        : '';
  return shown
    ? `, after results were published: their vendor page had shown ${shown}`
    : ', after results were published';
}

function whileHere(entry: MarketHistoryEntry): string {
  return asDetail(entry.detail).while_here === true ? ', while they were checked in' : '';
}

function placement(entry: MarketHistoryEntry, context: ReaderContext): MarketHistoryPart[] {
  const { actor, detail, onDay, text } = sentence(entry, context);
  const after = [onDay(detail.date), whileHere(entry), afterResults(entry)].join('');
  return [
    actor,
    ...PLACEMENT_WORDS[entry.kind as string](entry, context),
    ...(after ? [text(after)] : []),
  ];
}

export const readers: HistoryReaders = {
  ...Object.fromEntries(PLACEMENT_KINDS.map((kind) => [`assign/${kind}`, { parts: placement }])),
  'assign/placed': {
    parts: placement,
    changes(entry) {
      const detail = asDetail(entry.detail);
      const left = 'before' in detail ? (detail.before ? table(detail.before) : 'none') : 'unknown';
      return {
        changed: [{ field: 'Table', before: left, after: table(detail) }],
        recorded: detail.date ? [{ field: 'Date', value: day(detail.date) }] : [],
      };
    },
  },
  'assign/rules': {
    parts(entry, context) {
      const { actor, text } = sentence(entry, context);
      return [actor, text('changed the assignment rules')];
    },
  },
};
