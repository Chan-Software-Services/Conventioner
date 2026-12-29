export function upcomingSaturday(weeksAfterTheFirst = 0, monthsAhead = 2): string {
  const now = new Date();
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthsAhead, 1));
  const toSaturday = (6 - first.getUTCDay() + 7) % 7;
  first.setUTCDate(first.getUTCDate() + toSaturday + 7 * weeksAfterTheFirst);
  return first.toISOString().slice(0, 10);
}
