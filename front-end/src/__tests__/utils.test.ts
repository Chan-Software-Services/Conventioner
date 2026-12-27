import { describe, it, expect } from 'vitest';
import {
  getDateRange,
  getDatesInWords,
  getFormattedDate,
  getFormattedTimestamp,
  getShortDate,
  getTimestampDate,
  getTimestampTime,
} from '@/utils/utils';

const ZONES = [
  'Pacific/Honolulu',
  'America/Anchorage',
  'America/Los_Angeles',
  'UTC',
  'Asia/Tokyo',
  'Pacific/Kiritimati',
];

function inEveryTimezone(check: (tz: string) => void) {
  const originalTz = process.env.TZ;
  try {
    for (const tz of ZONES) {
      process.env.TZ = tz;
      check(tz);
    }
  } finally {
    if (originalTz === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = originalTz;
    }
  }
}

describe('getFormattedDate', () => {
  it('returns null for an empty string', () => {
    expect(getFormattedDate('')).toBeNull();
  });

  it('formats an ISO calendar date as weekday, month, day and year', () => {
    expect(getFormattedDate('2026-07-31')).toBe('Friday, July 31, 2026');
    expect(getFormattedDate('2026-01-01')).toBe('Thursday, January 1, 2026');
    expect(getFormattedDate('2024-02-29')).toBe('Thursday, February 29, 2024');
    expect(getFormattedDate('2026-12-31')).toBe('Thursday, December 31, 2026');
  });

  it('always carries the year, so two markets a year apart are told apart where they are typed', () => {
    expect(getFormattedDate('2025-11-21')).toContain('2025');
    expect(getFormattedDate('2026-11-21')).toContain('2026');
  });

  it('gives back anything that is not a calendar day, rather than "Invalid Date"', () => {
    expect(getFormattedDate('next Saturday')).toBe('next Saturday');
  });

  it('renders the same calendar day regardless of the viewer timezone', () => {
    inEveryTimezone((tz) => {
      expect(getFormattedDate('2026-07-31'), `in ${tz}`).toBe('Friday, July 31, 2026');
    });
  });
});

describe('getShortDate', () => {
  it('is the same day, abbreviated, and still carries the year', () => {
    expect(getShortDate('2026-07-31')).toBe('Jul 31, 2026');
    expect(getShortDate('2026-01-01')).toBe('Jan 1, 2026');
  });

  it('is a calendar day too, so it does not move with the viewer', () => {
    inEveryTimezone((tz) => {
      expect(getShortDate('2026-07-31'), `in ${tz}`).toBe('Jul 31, 2026');
    });
  });

  it('gives back anything that is not a calendar day', () => {
    expect(getShortDate('')).toBe('');
    expect(getShortDate('sometime')).toBe('sometime');
  });
});

describe('timestamps', () => {
  const SUBMITTED = '2026-09-15T14:20:18.000Z';

  function inUtc<T>(read: () => T): T {
    const originalTz = process.env.TZ;
    process.env.TZ = 'UTC';
    try {
      return read();
    } finally {
      if (originalTz === undefined) delete process.env.TZ;
      else process.env.TZ = originalTz;
    }
  }

  it('names the day an instant fell on', () => {
    expect(inUtc(() => getTimestampDate(SUBMITTED))).toBe('Sep 15, 2026');
  });

  it('drops the seconds, which nobody says out loud', () => {
    expect(inUtc(() => getTimestampTime(SUBMITTED))).toMatch(/^2:20\sPM$/);
  });

  it('keeps the time of day on one line: a wrap never leaves "PM" alone', () => {
    expect(inUtc(() => getTimestampTime(SUBMITTED))).toBe('2:20\u00a0PM');
  });

  it('reads the two together as a sentence', () => {
    expect(inUtc(() => getFormattedTimestamp(SUBMITTED)).replace(/\s/g, ' ')).toBe(
      'Sep 15, 2026 at 2:20 PM',
    );
  });

  it('says nothing when there is no timestamp', () => {
    expect(getTimestampDate(null)).toBe('');
    expect(getTimestampTime(undefined)).toBe('');
    expect(getFormattedTimestamp('')).toBe('');
  });
});

describe('getDateRange', () => {
  it('collapses the day when both ends share a month and a year', () => {
    expect(getDateRange(['2026-11-21', '2026-11-22'])).toBe('Nov 21-22, 2026');
  });

  it('names both months when the market crosses one', () => {
    expect(getDateRange(['2026-11-30', '2026-12-01'])).toBe('Nov 30 - Dec 1, 2026');
  });

  it('names both years when the market crosses one', () => {
    expect(getDateRange(['2026-12-31', '2027-01-01'])).toBe('Dec 31, 2026 - Jan 1, 2027');
  });

  it('is one day when there is one day', () => {
    expect(getDateRange(['2026-11-21'])).toBe('Nov 21, 2026');
  });

  it('counts the days when a range would hide how many there are', () => {
    expect(getDateRange(['2026-11-21', '2026-11-22', '2026-11-23'])).toBe(
      'Nov 21-23, 2026 (3 days)',
    );
  });

  it('names both days when two are not consecutive, rather than spanning them', () => {
    expect(getDateRange(['2026-10-03', '2026-10-10'])).toBe('Oct 3 and 10, 2026');
    expect(getDateRange(['2026-10-31', '2026-11-07'])).toBe('Oct 31 and Nov 7, 2026');
    expect(getDateRange(['2026-12-26', '2027-01-02'])).toBe('Dec 26, 2026 and Jan 2, 2027');
  });

  it('counts the days of a span that has gaps in it', () => {
    expect(getDateRange(['2026-10-03', '2026-10-10', '2026-10-17'])).toBe(
      'Oct 3-17, 2026 (3 days)',
    );
  });

  it('reads the ends off the dates rather than trusting their order', () => {
    expect(getDateRange(['2026-11-22', '2026-11-21'])).toBe('Nov 21-22, 2026');
  });

  it('says a market has no dates rather than rendering an empty range', () => {
    expect(getDateRange([])).toBe('Not set');
    expect(getDateRange(undefined)).toBe('Not set');
  });

  it('is a calendar range, so it does not move with the viewer', () => {
    inEveryTimezone((tz) => {
      expect(getDateRange(['2026-11-21', '2026-11-22']), `in ${tz}`).toBe('Nov 21-22, 2026');
    });
  });
});

function everyDay(from: string, to: string): string[] {
  const days: string[] = [];
  for (let at = Date.parse(`${from}T00:00:00Z`); at <= Date.parse(`${to}T00:00:00Z`); at += 864e5)
    days.push(new Date(at).toISOString().slice(0, 10));
  return days;
}

describe('getDatesInWords', () => {
  it('names one day with its weekday', () => {
    expect(getDatesInWords(['2026-03-07'])).toBe('Saturday 7 March');
  });

  it('says two consecutive days of a month once', () => {
    expect(getDatesInWords(['2026-03-08', '2026-03-07'])).toBe('7 to 8 March');
  });

  it('names both months of days across months', () => {
    expect(getDatesInWords(everyDay('2026-03-07', '2026-04-04'))).toBe('7 March to 4 April');
  });

  it('names each day of days with gaps between them, a month said once', () => {
    expect(getDatesInWords(['2026-03-07', '2026-03-14'])).toBe('7 and 14 March');
    expect(getDatesInWords(['2026-03-07', '2026-03-14', '2026-03-21'])).toBe('7, 14 and 21 March');
    expect(getDatesInWords(['2026-03-28', '2026-04-04'])).toBe('28 March and 4 April');
  });

  it('names the years only of days across a year', () => {
    expect(getDatesInWords(['2026-12-31', '2027-01-01'])).toBe(
      '31 December 2026 to 1 January 2027',
    );
  });

  it('says nothing of a market with no date', () => {
    expect(getDatesInWords([])).toBe('');
    expect(getDatesInWords(undefined)).toBe('');
    expect(getDatesInWords(['next Saturday'])).toBe('');
  });

  it('is calendar days, the same in every time zone', () => {
    inEveryTimezone((tz) => {
      expect(getDatesInWords(['2026-03-07']), `in ${tz}`).toBe('Saturday 7 March');
      expect(getDatesInWords(['2026-03-07', '2026-03-08']), `in ${tz}`).toBe('7 to 8 March');
      expect(getDatesInWords(['2026-03-31', '2026-04-01']), `in ${tz}`).toBe('31 March to 1 April');
    });
  });
});
