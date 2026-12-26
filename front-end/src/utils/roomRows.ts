import { getFormattedDate } from '@/utils/utils';

export interface RoomDay {
  date: string;
  asked: number;
  tables: number;
}

export interface RoomTier {
  tier: string;
  asked: number;
  tables: number;
}

export interface RoomCounts {
  dates: RoomDay[];
  tiers: RoomTier[];
}

export interface RoomRow {
  key: string;
  label: string;
  words: string;
  asked: number | null;
  tables: number;
  over: boolean;
}

export interface RoomCard {
  id: 'days' | 'tiers';
  title: string;
  rows: RoomRow[];
  scale: number;
  note: string;
}

export function roomCards(room: RoomCounts | null, anyoneApplied: boolean): RoomCard[] {
  if (!room) return [];
  const cards = [
    card(
      'days',
      'Tables asked each day',
      room.dates.map((day) => ({
        key: day.date,
        label: getFormattedDate(day.date) ?? day.date,
        ...day,
      })),
      'table',
      'A ceiling: someone available three days who wants at most two counts on all three.',
      anyoneApplied,
    ),
  ];
  if (room.tiers.length) {
    cards.push(
      card(
        'tiers',
        'Table-days asked each tier',
        room.tiers.map((tier) => ({ key: tier.tier, label: tier.tier, ...tier })),
        'table-day',
        'A vendor who accepts two tiers on a day counts in both.',
        anyoneApplied,
      ),
    );
  }
  return cards;
}

interface Counted {
  key: string;
  label: string;
  asked: number;
  tables: number;
}

function card(
  id: RoomCard['id'],
  title: string,
  counted: Counted[],
  unit: string,
  note: string,
  anyoneApplied: boolean,
): RoomCard {
  const units = (n: number) => `${figure(n)} ${n === 1 ? unit : `${unit}s`}`;
  return {
    id,
    title,
    rows: counted.map(({ key, label, asked, tables }) => ({
      key,
      label,
      words: anyoneApplied ? `${figure(asked)} asking, ${units(tables)}` : units(tables),
      asked: anyoneApplied ? asked : null,
      tables,
      over: anyoneApplied && asked > tables,
    })),
    scale: Math.max(
      0,
      ...counted.map((row) => Math.max(row.tables, anyoneApplied ? row.asked : 0)),
    ),
    note: anyoneApplied ? note : '',
  };
}

export function figure(n: number): string {
  return n.toLocaleString('en-US');
}
