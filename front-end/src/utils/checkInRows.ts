import type { RouteLocationRaw } from 'vue-router';
import { marketPath } from '@/utils/market';
import { getFormattedDate } from '@/utils/utils';

export interface CheckInDay {
  date: string;
  expected: number;
  checkedIn: number;
}

export interface CheckInCounts {
  dates: CheckInDay[];
  came: number;
}

export interface CheckInRow {
  key: string;
  label: string;
  words: string;
  checkedIn: number | null;
  expected: number;
  mark: number | undefined;
  missing: { words: string; to: RouteLocationRaw | null } | null;
}

export interface CheckInCard {
  rows: CheckInRow[];
  scale: number;
}

export function checkInRows(checkIn: CheckInCounts | null, marketId: string): CheckInCard | null {
  if (!checkIn?.dates.length) return null;
  const attendance = marketPath(marketId, 'attendance');
  const scale = Math.max(0, ...checkIn.dates.map((day) => day.expected));
  return {
    rows: checkIn.dates.map(({ date, expected, checkedIn }) => {
      const label = getFormattedDate(date) ?? date;
      if (!expected) {
        return {
          key: date,
          label,
          words: 'Nobody is assigned',
          checkedIn: null,
          expected,
          mark: undefined,
          missing: null,
        };
      }
      const left = expected - checkedIn;
      return {
        key: date,
        label,
        words: `${checkedIn} of ${expected} checked in`,
        checkedIn,
        expected,
        mark: expected < scale ? expected : undefined,
        missing: left
          ? {
              words: `${left} not checked in`,
              to: { path: attendance, query: { date } },
            }
          : { words: 'Everyone is in', to: null },
      };
    }),
    scale,
  };
}
