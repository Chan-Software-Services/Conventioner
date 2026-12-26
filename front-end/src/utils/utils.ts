import { MONTH_NAMES } from './calendarMonth';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const MONTHS = MONTH_NAMES;

function calendarDay(dateString: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateString ?? '').trim());
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function getFormattedDate(dateString: string): string | null {
  if (!dateString) return null;
  const date = calendarDay(dateString);
  if (!date) return dateString;
  const month = MONTHS[date.getUTCMonth()];
  return `${DAYS[date.getUTCDay()]}, ${month} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

export function getShortDate(dateString: string): string {
  const date = calendarDay(dateString);
  if (!date) return String(dateString ?? '');
  return `${shortMonth(date)} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

export function getDateRange(dates: readonly string[] | undefined | null): string {
  const days = (dates ?? [])
    .map((date) => calendarDay(date))
    .filter((day): day is Date => day !== null)
    .sort((a, b) => a.getTime() - b.getTime());

  if (days.length === 0) return 'Not set';

  const first = days[0];
  const last = days[days.length - 1];
  if (first.getTime() === last.getTime()) {
    return `${shortMonth(first)} ${first.getUTCDate()}, ${first.getUTCFullYear()}`;
  }
  if (days.length === 2 && !consecutive(first, last)) return pair(first, last, ' and ', ' and ');
  const extra = days.length > 2 ? ` (${days.length} days)` : '';
  return pair(first, last, '-', ' - ') + extra;
}

export function getDatesInWords(dates: readonly string[] | undefined | null): string {
  const days = [
    ...new Set((dates ?? []).map((date) => calendarDay(date)?.getTime()).filter(isDefined)),
  ]
    .sort((a, b) => a - b)
    .map((time) => new Date(time));
  if (days.length === 0) return '';
  const first = days[0];
  const last = days[days.length - 1];
  if (days.length === 1) return `${DAYS[first.getUTCDay()]} ${dayAndMonth(first)}`;
  const years = first.getUTCFullYear() !== last.getUTCFullYear();
  const said = (day: Date) =>
    years ? `${dayAndMonth(day)} ${day.getUTCFullYear()}` : dayAndMonth(day);
  const runs = days.every((day, i) => i === 0 || consecutive(days[i - 1], day));
  if (runs) {
    if (!years && first.getUTCMonth() === last.getUTCMonth())
      return `${first.getUTCDate()} to ${dayAndMonth(last)}`;
    return `${said(first)} to ${said(last)}`;
  }
  const named = days.map((day, i) => {
    const next = days[i + 1];
    const sameMonth =
      next &&
      next.getUTCMonth() === day.getUTCMonth() &&
      next.getUTCFullYear() === day.getUTCFullYear();
    return sameMonth ? String(day.getUTCDate()) : said(day);
  });
  return `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`;
}

function dayAndMonth(day: Date): string {
  return `${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}`;
}

function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

function consecutive(day: Date, next: Date): boolean {
  return next.getTime() - day.getTime() === DAY_MS;
}

function shortMonth(day: Date): string {
  return MONTHS[day.getUTCMonth()].slice(0, 3);
}

function pair(first: Date, last: Date, tight: string, spaced: string): string {
  const a = `${shortMonth(first)} ${first.getUTCDate()}`;
  const b = `${shortMonth(last)} ${last.getUTCDate()}`;
  if (first.getUTCFullYear() !== last.getUTCFullYear()) {
    return `${a}, ${first.getUTCFullYear()}${spaced}${b}, ${last.getUTCFullYear()}`;
  }
  if (first.getUTCMonth() !== last.getUTCMonth()) {
    return `${a}${spaced}${b}, ${last.getUTCFullYear()}`;
  }
  return `${a}${tight}${last.getUTCDate()}, ${last.getUTCFullYear()}`;
}

export function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function instant(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? null : at;
}

export function getTimestampDate(iso: string | null | undefined): string {
  const at = instant(iso);
  if (!at) return iso ? String(iso) : '';
  return at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function getTimestampTime(iso: string | null | undefined): string {
  const at = instant(iso);
  if (!at) return iso ? String(iso) : '';
  return at
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    .replace(/\s+(?=[AP]M$)/, '\u00a0');
}

export function getFormattedTimestamp(iso: string | null | undefined): string {
  const at = instant(iso);
  if (!at) return iso ? String(iso) : '';
  return `${getTimestampDate(iso)} at ${getTimestampTime(iso)}`;
}
