export function isoDay(year: number, month: number, day: number): string {
  const mm = String(month + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

export function dayParts(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]) };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

export function firstWeekday(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 1)).getUTCDay();
}

export function addMonths(
  year: number,
  month: number,
  delta: number,
): { year: number; month: number } {
  const total = year * 12 + month + delta;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 };
}

export function monthGrid(year: number, month: number): Array<Array<string | null>> {
  const cells: Array<string | null> = Array(firstWeekday(year, month)).fill(null);
  for (let day = 1; day <= daysInMonth(year, month); day += 1) {
    cells.push(isoDay(year, month, day));
  }
  while (cells.length < 42) cells.push(null);

  const weeks: Array<Array<string | null>> = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function monthOf(days: string[]): { year: number; month: number } {
  const first = days.map(dayParts).find(Boolean);
  if (first) return { year: first.year, month: first.month };
  const now = new Date();
  return { year: now.getUTCFullYear(), month: now.getUTCMonth() };
}

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface DatesMonth {
  year: number;
  month: number;
  label: string;
  days: Array<{ day: string; label: string }>;
}

export function datesByMonth(days: string[]): DatesMonth[] {
  const unique = [...new Set(days)].filter((day) => dayParts(day)).sort();
  const months: DatesMonth[] = [];
  for (const day of unique) {
    const { year, month, day: date } = dayParts(day)!;
    let group = months[months.length - 1];
    if (!group || group.year !== year || group.month !== month) {
      group = { year, month, label: `${MONTH_NAMES[month]} ${year}`, days: [] };
      months.push(group);
    }
    const weekday = new Date(Date.UTC(year, month, date)).getUTCDay();
    group.days.push({ day, label: `${WEEKDAY_SHORT[weekday]} ${date}` });
  }
  return months;
}

export type DatesLine =
  | { kind: 'month'; year: number; month: number; label: string }
  | { kind: 'day'; year: number; month: number; label: string; day: string };

export function dateColumns(
  months: DatesMonth[],
  room: { lines: number; columns: number },
): DatesLine[][] {
  const flow: DatesLine[] = months.flatMap(({ year, month, label, days }) => [
    { kind: 'month' as const, year, month, label },
    ...days.map((d) => ({ kind: 'day' as const, year, month, label: d.label, day: d.day })),
  ]);
  if (!flow.length) return [];

  const across = Math.max(1, Math.floor(room.columns));
  for (let tall = Math.max(2, Math.floor(room.lines)); ; tall += 1) {
    const columns = flowInto(flow, tall);
    if (columns.length <= across) return columns;
  }
}

function flowInto(flow: DatesLine[], tall: number): DatesLine[][] {
  const columns: DatesLine[][] = [[]];
  for (const line of flow) {
    const column = columns[columns.length - 1];
    const room = tall - column.length;
    if (column.length && (room === 0 || (line.kind === 'month' && room === 1))) {
      columns.push([line]);
    } else {
      column.push(line);
    }
  }
  return columns;
}
