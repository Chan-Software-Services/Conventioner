import { MarketPhase } from '@/assets/types/datatypes';
import { MONTH_NAMES, WEEKDAY_SHORT, dayParts, isoDay } from '@/utils/calendarMonth';
import { DAY_MS } from '@/utils/utils';
import { calendarToday } from '@/utils/marketGuide';

export interface IntakeTimes {
  submittedAt: string[];
  openedAt: string | null;
  closedAt: string | null;
}

export interface Bucket {
  start: string;
  end: string;
  label: string;
  name: string;
  count: number;
}

export interface AppliedOverTime {
  unit: 'day' | 'week';
  buckets: Bucket[];
  total: number;
  summary: string;
}

const MOST_DAYS = 42;

function readersDay(time: string | null | undefined): string | null {
  if (!time) return null;
  const at = new Date(time);
  return Number.isNaN(at.getTime()) ? null : calendarToday(at);
}

function utc(day: string): number {
  const { year, month, day: date } = dayParts(day)!;
  return Date.UTC(year, month, date);
}

function fromUtc(ms: number): string {
  const at = new Date(ms);
  return isoDay(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
}

function addDays(day: string, days: number): string {
  return fromUtc(utc(day) + days * DAY_MS);
}

function monday(day: string): string {
  const weekday = new Date(utc(day)).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

function monthDay(day: string): string {
  const { month, day: date } = dayParts(day)!;
  return `${MONTH_NAMES[month].slice(0, 3)} ${date}`;
}

function year(day: string): number {
  return dayParts(day)!.year;
}

function span(start: string, end: string, withYear: boolean): string {
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  if (year(start) !== year(end)) {
    return `${monthDay(start)}, ${year(start)} to ${monthDay(end)}, ${year(end)}`;
  }
  const tail = sameMonth ? String(dayParts(end)!.day) : monthDay(end);
  return `${monthDay(start)} to ${tail}${withYear ? `, ${year(end)}` : ''}`;
}

function dayName(day: string): string {
  return `${WEEKDAY_SHORT[new Date(utc(day)).getUTCDay()]}, ${monthDay(day)}, ${year(day)}`;
}

function lastDay(times: IntakeTimes, phase: string, today: string, lastResponse: string): string {
  const end =
    phase === MarketPhase.Applications ? today : (readersDay(times.closedAt) ?? lastResponse);
  return end < lastResponse ? lastResponse : end;
}

export function appliedOverTime(
  times: IntakeTimes,
  phase: string,
  today: string = calendarToday(),
): AppliedOverTime | null {
  const days = times.submittedAt.map(readersDay).filter((day): day is string => day !== null);
  if (!days.length) return null;
  days.sort();

  const opened = readersDay(times.openedAt);
  const first = opened && opened < days[0] ? opened : days[0];
  const last = lastDay(times, phase, today, days[days.length - 1]);
  const unit = (utc(last) - utc(first)) / DAY_MS + 1 > MOST_DAYS ? 'week' : 'day';

  const perDay = new Map<string, number>();
  for (const day of days) perDay.set(day, (perDay.get(day) ?? 0) + 1);

  const buckets: Bucket[] = [];
  if (unit === 'day') {
    for (let day = first; day <= last; day = addDays(day, 1)) {
      buckets.push({
        start: day,
        end: day,
        label: monthDay(day),
        name: dayName(day),
        count: perDay.get(day) ?? 0,
      });
    }
  } else {
    for (let start = monday(first); start <= last; start = addDays(start, 7)) {
      const end = addDays(start, 6);
      let count = 0;
      for (let day = start; day <= end; day = addDays(day, 1)) count += perDay.get(day) ?? 0;
      buckets.push({ start, end, label: monthDay(start), name: span(start, end, true), count });
    }
  }

  return { unit, buckets, total: days.length, summary: summary(buckets, unit, days.length) };
}

function summary(buckets: Bucket[], unit: 'day' | 'week', total: number): string {
  const counted = `${total} ${total === 1 ? 'application' : 'applications'}`;
  const from = buckets[0].start;
  const to = buckets[buckets.length - 1].end;
  if (from === to) return `${counted} on ${monthDay(from)}, ${year(from)}`;

  const most = buckets.reduce((best, bucket) => (bucket.count > best.count ? bucket : best));
  const when =
    unit === 'day'
      ? `on ${monthDay(most.start)}`
      : `in the week of ${span(most.start, most.end, false)}`;
  return `${counted} from ${span(from, to, true)}, most ${when}: ${most.count}`;
}
