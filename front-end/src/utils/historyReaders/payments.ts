import type { MarketHistoryEntry } from '@/utils/marketHistory';
import { formatPrice } from '@/utils/pricing';
import { getShortDate } from '@/utils/utils';
import {
  asDetail,
  day,
  sentence,
  str,
  valueText,
  type EntryChanges,
  type HistoryReaders,
} from './shared';

function entryMoney(entry: MarketHistoryEntry, cents: unknown): string {
  const amount = Number(cents);
  const money = formatPrice(Math.abs(amount), str(entry.subject.currency) || 'CAD');
  return amount < 0 ? `-${money}` : money;
}

const PAYMENT_FIELDS: Record<string, string> = {
  cents: 'Amount',
  owed_cents: 'Amount owed',
  method: 'Paid by',
  paid_on: 'Paid on',
  note: 'Note',
};

function paymentValue(entry: MarketHistoryEntry, key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return 'none';
  if (key === 'cents' || key === 'owed_cents') return entryMoney(entry, value);
  if (key === 'method') return value === 'cash' ? 'Cash' : 'E-transfer';
  if (key === 'paid_on') return getShortDate(str(value));
  return valueText(value);
}

function isRefund(entry: MarketHistoryEntry): boolean {
  return entry.subject.payment_kind === 'refund';
}

function paymentChanges(entry: MarketHistoryEntry): EntryChanges {
  const detail = asDetail(entry.detail);
  const before = asDetail(detail.before);
  const after = asDetail(detail.after);
  const keys = Object.keys(PAYMENT_FIELDS).filter((key) => key in before || key in after);
  return {
    changed: keys.map((key) => ({
      field: PAYMENT_FIELDS[key],
      before: paymentValue(entry, key, before[key]),
      after: paymentValue(entry, key, after[key]),
    })),
    recorded: entry.subject.date ? [{ field: 'Date', value: day(entry.subject.date) }] : [],
  };
}

export const readers: HistoryReaders = {
  'record-payment/': {
    parts(entry, context) {
      const { actor, text, vendor, after } = sentence(entry, context);
      return [actor, text(`recorded a payment of ${entryMoney(entry, after.cents)} from `), vendor];
    },
  },
  'record-payment/*': { changes: paymentChanges },
  'adjust-paid/refund_recorded': {
    parts(entry, context) {
      const { actor, text, vendor, after } = sentence(entry, context);
      return [
        actor,
        text(`recorded a refund of ${entryMoney(entry, Math.abs(Number(after.cents)))} to `),
        vendor,
      ];
    },
  },
  'adjust-paid/payment_edited': {
    parts(entry, context) {
      const { actor, text, vendor } = sentence(entry, context);
      return [
        actor,
        text(isRefund(entry) ? 'changed a refund to ' : 'changed a payment from '),
        vendor,
      ];
    },
  },
  'adjust-paid/payment_removed': {
    parts(entry, context) {
      const { actor, text, vendor } = sentence(entry, context);
      return [
        actor,
        text(isRefund(entry) ? 'removed a refund to ' : 'removed a payment from '),
        vendor,
      ];
    },
  },
  'adjust-paid/*': { changes: paymentChanges },
  'change-owed/owed_set': {
    parts(entry, context) {
      const { actor, text, vendor, after, onDay } = sentence(entry, context);
      return [
        actor,
        text('set what '),
        vendor,
        text(` owes${onDay(entry.subject.date)} to ${entryMoney(entry, after.owed_cents)}`),
      ];
    },
  },
  'change-owed/owed_calculated': {
    parts(entry, context) {
      const { actor, text, vendor, onDay } = sentence(entry, context);
      return [
        actor,
        text('set what '),
        vendor,
        text(` owes${onDay(entry.subject.date)} back to the calculated price`),
      ];
    },
  },
  'change-owed/*': { changes: paymentChanges },
  'assign/owed_taken_back': {
    parts(entry, context) {
      const { actor, text, vendor, before, onDay } = sentence(entry, context);
      return [
        actor,
        text('seated '),
        vendor,
        text(
          ` again${onDay(entry.subject.date)}, taking back the ${entryMoney(entry, before.owed_cents)}` +
            ' set when the table was freed',
        ),
      ];
    },
    changes: paymentChanges,
  },
  'assign/owed_dropped': {
    parts(entry, context) {
      const { actor, text, vendor, before, onDay } = sentence(entry, context);
      const setBy = str(entry.subject.set_by);
      const dropped =
        `, so the ${entryMoney(entry, before.owed_cents)}${setBy ? ` ${setBy}` : ''} ` +
        'set for that day was dropped';
      if (entry.subject.by_migration || entry.subject.held_no_table) {
        return [vendor, text(` held no table${onDay(entry.subject.date)}${dropped}`)];
      }
      return [
        actor,
        text('allocated tables, leaving '),
        vendor,
        text(` without a table${onDay(entry.subject.date)}${dropped}`),
      ];
    },
    changes: paymentChanges,
  },
};
