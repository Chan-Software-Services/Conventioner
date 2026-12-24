import type { RouteLocationRaw } from 'vue-router';
import { MarketPhase } from '@/assets/types/datatypes';
import { applicantStats } from '@/utils/applicantStats';
import { marketPath } from '@/utils/market';
import { calendarToday } from '@/utils/marketGuide';
import type { MarketStats } from '@/utils/marketStats';
import { money } from '@/utils/payments';
import { getShortDate, plural } from '@/utils/utils';

export interface PlacementHeadlines {
  tableDaysUsed: number;
  tableDays: number;
  tableDaysFree: number;
  unassigned: number;
}

export interface MoneyHeadlines {
  currency: string;
  owedCents: number;
  paidCents: number;
  stillOwedCents: number;
}

export interface Headlines {
  placements: PlacementHeadlines | null;
  money: MoneyHeadlines | null;
}

export type TileLink = { route: RouteLocationRaw } | { section: string };

export interface Tile {
  id:
    | 'applied'
    | 'open'
    | 'asked'
    | 'used'
    | 'unassigned'
    | 'stillOwed'
    | 'checkedIn'
    | 'notCheckedIn'
    | 'came'
    | 'paid';
  figure: string;
  words: string;
  link: TileLink | null;
}

function unlessZero(count: number, route: RouteLocationRaw): TileLink | null {
  return count ? { route } : null;
}

function whole(words: string): string {
  return words.replace(/ /g, '\u00a0');
}

function dayCounted<T extends { date: string }>(dates: T[], today: string): T | null {
  const sorted = [...dates].sort((a, b) => a.date.localeCompare(b.date));
  return sorted.find((day) => day.date >= today) ?? sorted.at(-1) ?? null;
}

export function statsHeadlines(
  phase: string,
  stats: MarketStats,
  marketId: string,
  today: string = calendarToday(),
): Tile[] {
  const { placements, money: owing } = stats.headlines;
  const amount = (cents: number) => money(cents, { currency: owing!.currency });
  const payments = marketPath(marketId, 'payments');
  const attendance = marketPath(marketId, 'attendance');

  const used = (): Tile[] =>
    placements
      ? [
          {
            id: 'used',
            figure: String(placements.tableDaysUsed),
            words: `of ${plural(placements.tableDays, 'table-day', 'table-days')} used`,
            link: { route: marketPath(marketId, 'assignments') },
          },
        ]
      : [];
  const stillOwed = (): Tile[] =>
    owing
      ? [
          {
            id: 'stillOwed',
            figure: amount(owing.stillOwedCents),
            words: 'still owed',
            link: unlessZero(owing.stillOwedCents, { path: payments, query: { show: 'owes' } }),
          },
        ]
      : [];

  switch (phase) {
    case MarketPhase.Applications: {
      const { total, byStatus } = applicantStats(stats.applicants, marketId);
      const open = byStatus.find((part) => part.value === 'undecided')!;
      const tiles: Tile[] = [
        {
          id: 'applied',
          figure: String(total),
          words: 'applied',
          link: unlessZero(total, {
            path: marketPath(marketId, 'applications'),
            query: { view: 'all' },
          }),
        },
        {
          id: 'open',
          figure: String(open.count),
          words: 'open to review',
          link: open.to ? unlessZero(open.count, open.to) : null,
        },
      ];
      if (stats.room?.dates.length) {
        const asked = stats.room.dates.reduce((sum, day) => sum + day.asked, 0);
        const tables = stats.room.dates.reduce((sum, day) => sum + day.tables, 0);
        tiles.push({
          id: 'asked',
          figure: String(asked),
          words: `of ${plural(tables, 'table-day', 'table-days')} asked`,
          link: { section: 'stats-room' },
        });
      }
      return tiles;
    }
    case MarketPhase.Assignment:
    case MarketPhase.Offers:
      return [
        ...used(),
        ...(placements
          ? [
              {
                id: 'unassigned' as const,
                figure: String(placements.unassigned),
                words: 'unassigned',
                link: unlessZero(placements.unassigned, {
                  path: marketPath(marketId, 'vendors'),
                  query: { show: 'unassigned' },
                }),
              },
            ]
          : []),
        ...stillOwed(),
      ];
    case MarketPhase.MarketDays: {
      const day = stats.checkIn ? dayCounted(stats.checkIn.dates, today) : null;
      if (!day) return stillOwed();
      const there = { path: attendance, query: { date: day.date } };
      const left = day.expected - day.checkedIn;
      return [
        {
          id: 'checkedIn',
          figure: String(day.checkedIn),
          words: `of ${day.expected} checked in, ${whole(getShortDate(day.date))}`,
          link: unlessZero(day.expected, there),
        },
        {
          id: 'notCheckedIn',
          figure: String(left),
          words: 'not checked in',
          link: unlessZero(left, there),
        },
        ...stillOwed(),
      ];
    }
    case MarketPhase.Archived:
      return [
        ...(stats.checkIn
          ? [
              {
                id: 'came' as const,
                figure: String(stats.checkIn.came),
                words: stats.checkIn.came === 1 ? 'vendor came' : 'vendors came',
                link: { route: attendance },
              },
            ]
          : []),
        ...used(),
        ...(owing
          ? [
              {
                id: 'paid' as const,
                figure: amount(owing.paidCents),
                words: 'paid',
                link: { route: payments },
              },
            ]
          : []),
      ];
    default:
      return [];
  }
}
