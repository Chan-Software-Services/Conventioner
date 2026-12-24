import type { AnswerUpdate, Application, EssentialFormOptions } from '@/assets/types/datatypes';
import { api } from '@/utils/api';
import {
  AVAILABLE_DATES_KEY,
  MAX_DATES_KEY,
  SECTION_RANKING_KEY,
  TABLE_CHOICE_KEY,
  TABLE_SHARE_ANSWER_KEY,
  TABLE_SHARE_EMAIL_KEY,
  TABLE_TYPE_RANKING_KEY,
  TIER_PREFERENCE_KEY,
} from '@/utils/essentialFields';
import { getFormattedTimestamp } from '@/utils/utils';

export const CHANGED_SINCE = 'Their answer changed since your update.';

export const KEEPS_ON_SAVE = 'Save keeps your update.';

export const NOW_MATCHES = 'Their answer now matches your update.';

export const MATCHES_ON_SAVE = `${NOW_MATCHES} Save takes the update away.`;

export function updatedByLine(update: AnswerUpdate): string {
  const when = update.at ? `, ${getFormattedTimestamp(update.at)}` : '';
  return `Updated by ${update.by.email}${when}`;
}

export function updatedLine(update: AnswerUpdate, theyWrote: string): string {
  const wrote = theyWrote.trim() ? `they wrote ${theyWrote.trim()}` : 'they left it blank';
  return `${updatedByLine(update)}; ${wrote}`;
}

export function updateOf(
  application: Pick<Application, 'answerUpdates'> | null | undefined,
  key: string,
): AnswerUpdate | undefined {
  const updates = application?.answerUpdates;
  if (key === TABLE_SHARE_EMAIL_KEY) return updates?.[TABLE_SHARE_ANSWER_KEY] ?? updates?.[key];
  return updates?.[key];
}

export function theirAnswer(application: Application, key: string): unknown {
  const update = updateOf(application, key);
  return update ? update.theyWrote : application.formData?.[key];
}

export const ASSIGNMENT_READS: readonly string[] = [
  AVAILABLE_DATES_KEY,
  MAX_DATES_KEY,
  TIER_PREFERENCE_KEY,
  TABLE_CHOICE_KEY,
  TABLE_SHARE_EMAIL_KEY,
  SECTION_RANKING_KEY,
  TABLE_TYPE_RANKING_KEY,
];

export function questionKeys(question: string): string[] {
  return question === TIER_PREFERENCE_KEY ? [AVAILABLE_DATES_KEY, TIER_PREFERENCE_KEY] : [question];
}

export function asAsked(answers: Record<string, unknown>): Record<string, unknown> {
  const words = answers[TABLE_SHARE_ANSWER_KEY];
  return typeof words === 'string' ? { ...answers, [TABLE_SHARE_EMAIL_KEY]: words } : answers;
}

export function theirAnswers(application: Application): Record<string, unknown> {
  const answers = { ...(application.formData ?? {}) };
  for (const [key, update] of Object.entries(application.answerUpdates ?? {})) {
    answers[key] = update.theyWrote;
  }
  return asAsked(answers);
}

export function inPlanOrder(
  answers: Record<string, unknown>,
  options: EssentialFormOptions,
): Record<string, unknown> {
  const ordered = (value: unknown, offered: string[]) =>
    Array.isArray(value) ? offered.filter((item) => value.includes(item)) : value;
  const dates = ordered(answers[AVAILABLE_DATES_KEY], options.dates);
  const tiers = answers[TIER_PREFERENCE_KEY];
  return {
    ...answers,
    [AVAILABLE_DATES_KEY]: dates,
    [TIER_PREFERENCE_KEY]:
      !options.tiers.length && Array.isArray(dates)
        ? Object.fromEntries(dates.map((date) => [date, []]))
        : tiers && typeof tiers === 'object' && !Array.isArray(tiers)
          ? Object.fromEntries(
              Object.entries(tiers as Record<string, unknown>).map(([date, names]) => [
                date,
                ordered(names, options.tiers),
              ]),
            )
          : tiers,
  };
}

export function sameAnswer(a: unknown, b: unknown): boolean {
  return answerKey(a) === answerKey(b);
}

function answerKey(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value))
    return value.length ? JSON.stringify(value.map((item) => String(item).trim())) : '';
  if (typeof value === 'boolean') return value ? 'true' : '';
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, inner]) => [key, answerKey(inner)])
      .filter(([, inner]) => inner)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return entries.length ? JSON.stringify(entries) : '';
  }
  return String(value).trim();
}

export async function updateVendorInfo(
  marketId: string,
  applicationId: string,
  answers: Record<string, unknown>,
): Promise<Application> {
  const { data } = await api.put<{ application: Application }>(
    `/markets/${encodeURIComponent(marketId)}/applications/${encodeURIComponent(applicationId)}/answers`,
    { answers },
  );
  return data.application;
}
