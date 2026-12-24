import type {
  EssentialFormOptions,
  FormField,
  Market,
  SetupObject,
} from '@/assets/types/datatypes';
import { getFormattedDate } from '@/utils/utils';

export const ESSENTIAL_KEY_PREFIX = 'essential_';

export const FULL_NAME_KEY = 'essential_full_name';
export const PREFERRED_NAME_KEY = 'essential_preferred_name';
export const BUSINESS_NAME_KEY = 'essential_business_name';

export const AVAILABLE_DATES_KEY = 'essential_available_dates';
export const MAX_DATES_KEY = 'essential_max_dates';
export const TIER_PREFERENCE_KEY = 'essential_tier_preference';
export const TABLE_CHOICE_KEY = 'essential_table_choice';
export const TABLE_SHARE_EMAIL_KEY = 'essential_table_share_email';
export const TABLE_SHARE_ANSWER_KEY = 'essential_table_share_answer';
export const TABLE_SHARE_ALSO_KEY = 'essential_table_share_also';
export const SECTION_RANKING_KEY = 'essential_section_ranking';
export const TABLE_TYPE_RANKING_KEY = 'essential_table_type_ranking';
export const REQUEST_KEY = 'essential_request';

export const FULL_NAME_LABEL = 'Full name';
export const PREFERRED_NAME_LABEL = 'Preferred name';
export const BUSINESS_NAME_LABEL = 'Business name';
export const AVAILABLE_DATES_LABEL = 'Available dates';
export const MAX_DATES_LABEL = 'Number of dates you want';
export const TIER_PREFERENCE_LABEL = 'Tier preference';
export const TABLE_CHOICE_LABEL = 'Table choice';
export const TABLE_SHARE_EMAIL_LABEL = 'Table-share partner';
export const REQUEST_LABEL = 'Anything else you need from us?';

export const STUB_TABLE_TYPE = 'Standard';

export const TABLE_CHOICES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'full', label: 'A whole table to myself' },
  { value: 'half', label: 'Half a table, shared' },
  { value: 'either', label: 'Either is fine' },
];
export const SECTION_RANKING_LABEL = 'Section preference';
export const TABLE_TYPE_RANKING_LABEL = 'Table type preference';

export const EMPTY_ESSENTIAL_OPTIONS: EssentialFormOptions = {
  dates: [],
  sections: [],
  tableTypes: [],
  tiers: [],
  unasked: [],
};

export const UNASKABLE_ESSENTIAL_KEYS: readonly string[] = [
  SECTION_RANKING_KEY,
  TABLE_TYPE_RANKING_KEY,
  REQUEST_KEY,
];

export function reconciledDatesAndTiers(
  tierAnswer: unknown,
  availableDates: unknown,
): { tiers: unknown; dates: unknown } {
  if (Array.isArray(tierAnswer)) {
    const dates = Array.isArray(availableDates) ? [...availableDates] : [];
    const tiers: Record<string, unknown[]> = {};
    for (const date of dates) tiers[String(date)] = [...tierAnswer];
    return { tiers, dates };
  }

  const availabilityAnswered = Array.isArray(availableDates) && availableDates.length > 0;
  if (tierAnswer && typeof tierAnswer === 'object' && !availabilityAnswered) {
    const grid = tierAnswer as Record<string, unknown[]>;
    return { tiers: grid, dates: Object.keys(grid).filter((date) => grid[date]?.length) };
  }

  return { tiers: tierAnswer, dates: availableDates };
}

export function askedEssentialAnswers(
  options: EssentialFormOptions,
): Array<{ key: string; label: string }> {
  return ESSENTIAL_ORDER.filter(([key]) => isEssentialAsked(key, options))
    .filter(([key]) => {
      if (key === AVAILABLE_DATES_KEY || key === MAX_DATES_KEY || key === TABLE_CHOICE_KEY)
        return options.dates.length > 0;
      if (key === TIER_PREFERENCE_KEY) return options.tiers.length > 0;
      if (key === SECTION_RANKING_KEY) return options.sections.length >= 2;
      if (key === TABLE_TYPE_RANKING_KEY) return options.tableTypes.length >= 2;
      return true;
    })
    .map(([key, label]) => ({ key, label }));
}

export function planDerivedAskedKeys(options: EssentialFormOptions): string[] {
  const asked: string[] = [];
  if (options.dates.length > 0) {
    asked.push(AVAILABLE_DATES_KEY, MAX_DATES_KEY, TABLE_CHOICE_KEY, TABLE_SHARE_EMAIL_KEY);
  }
  if (options.tiers.length > 0) asked.push(TIER_PREFERENCE_KEY);
  if (options.sections.length >= 2) asked.push(SECTION_RANKING_KEY);
  if (options.tableTypes.length >= 2) asked.push(TABLE_TYPE_RANKING_KEY);
  return asked.filter((key) => isEssentialAsked(key, options));
}

export function isEssentialAsked(key: string, options: EssentialFormOptions): boolean {
  return !(options.unasked ?? []).includes(key);
}

function uniqueNames(values: Array<string | null | undefined>): string[] {
  const seen: string[] = [];
  for (const value of values) {
    const text = (value ?? '').trim();
    if (text && !seen.includes(text)) seen.push(text);
  }
  return seen;
}

export function essentialOptionsFromSetup(
  setup: SetupObject | null | undefined,
): EssentialFormOptions {
  if (!setup) return EMPTY_ESSENTIAL_OPTIONS;
  return {
    dates: uniqueNames((setup.marketDates ?? []).map((d) => d.date)),
    sections: uniqueNames((setup.sections ?? []).map((s) => s.name)),
    tableTypes: [STUB_TABLE_TYPE],
    tiers: uniqueNames((setup.tiers ?? []).map((t) => t.name)),
  };
}

export function marketEssentialOptions(
  market: Pick<Market, 'applicationForm' | 'setupObject'> | null | undefined,
): EssentialFormOptions {
  const form = market?.applicationForm;
  const offered = form?.essentialOptions ?? essentialOptionsFromSetup(market?.setupObject);
  return { ...offered, unasked: [...(form?.unaskedEssentials ?? [])] };
}

export function formattedEssentialDate(date: string): string {
  return getFormattedDate(date) ?? '';
}

export interface AnswerRow {
  key: string;
  label: string;
  value: string;
  custom: boolean;
}

const ESSENTIAL_ORDER: ReadonlyArray<[string, string, (value: unknown) => unknown]> = [
  [FULL_NAME_KEY, FULL_NAME_LABEL, (v) => v],
  [PREFERRED_NAME_KEY, PREFERRED_NAME_LABEL, (v) => v],
  [BUSINESS_NAME_KEY, BUSINESS_NAME_LABEL, (v) => v],
  [
    AVAILABLE_DATES_KEY,
    AVAILABLE_DATES_LABEL,
    (v) => (Array.isArray(v) ? v.map((d) => formattedEssentialDate(String(d))) : v),
  ],
  [MAX_DATES_KEY, MAX_DATES_LABEL, (v) => v],
  [TIER_PREFERENCE_KEY, TIER_PREFERENCE_LABEL, (v) => v],
  [
    TABLE_CHOICE_KEY,
    TABLE_CHOICE_LABEL,
    (v) => TABLE_CHOICES.find((c) => c.value === v)?.label ?? v,
  ],
  [TABLE_SHARE_EMAIL_KEY, TABLE_SHARE_EMAIL_LABEL, (v) => v],
  [
    SECTION_RANKING_KEY,
    SECTION_RANKING_LABEL,
    (v) => (Array.isArray(v) ? v.map((s, i) => `${i + 1}. ${s}`) : v),
  ],
  [
    TABLE_TYPE_RANKING_KEY,
    TABLE_TYPE_RANKING_LABEL,
    (v) => (Array.isArray(v) ? v.map((t, i) => `${i + 1}. ${t}`) : v),
  ],
  [REQUEST_KEY, REQUEST_LABEL, (v) => v],
];

export function essentialLabel(key: string): string {
  return ESSENTIAL_ORDER.find(([k]) => k === key)?.[1] ?? key;
}

export function answerLabel(key: string, fields: readonly FormField[] = []): string {
  const essential = essentialLabel(key);
  if (essential !== key) return essential;
  const field = fields.find((f) => f.key === key);
  if (field?.label) return field.label;
  const words = key.replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function inFormOrder(keys: readonly string[], fields: readonly FormField[] = []): string[] {
  const essential = ESSENTIAL_KEYS.flatMap((key) =>
    key === TABLE_SHARE_EMAIL_KEY ? [key, TABLE_SHARE_ANSWER_KEY, TABLE_SHARE_ALSO_KEY] : [key],
  );
  const custom = [...fields].sort((a, b) => a.order - b.order).map((field) => field.key);
  const rank = (key: string) => {
    const at = [...essential, ...custom].indexOf(key);
    return at < 0 ? Number.MAX_SAFE_INTEGER : at;
  };
  return [...keys].sort((a, b) => rank(a) - rank(b));
}

export function essentialAnswerText(key: string, value: unknown): string {
  const present = ESSENTIAL_ORDER.find(([k]) => k === key)?.[2] ?? ((v: unknown) => v);
  return answerText(present(value));
}

export const ESSENTIAL_KEYS: readonly string[] = ESSENTIAL_ORDER.map(([key]) => key);

export function answerText(value: unknown): string {
  if (Array.isArray(value)) return value.join(' · ');
  if (value && typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([date, inner]) => {
        const listed = Array.isArray(inner) ? inner.join(', ') : String(inner);
        return `${formattedEssentialDate(date)}: ${listed}`;
      })
      .join(' · ');
  }
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

export function applicantName(formData: Record<string, unknown> | null | undefined): string {
  const answers = formData ?? {};
  return String(answers[PREFERRED_NAME_KEY] || answers[FULL_NAME_KEY] || '').trim();
}

export function businessName(formData: Record<string, unknown> | null | undefined): string {
  const given = formData?.[BUSINESS_NAME_KEY];
  return typeof given === 'string' ? given.trim() : '';
}

export function applicationAnswerRows(
  formData: Record<string, unknown>,
  fields: readonly FormField[] = [],
): { essential: AnswerRow[]; custom: AnswerRow[] } {
  const essential: AnswerRow[] = [];
  const custom: AnswerRow[] = [];
  const seen = new Set<string>();

  const push = (
    rows: AnswerRow[],
    key: string,
    label: string,
    value: unknown,
    isCustom: boolean,
  ) => {
    seen.add(key);
    const text = answerText(value).trim();
    if (text) rows.push({ key, label, value: text, custom: isCustom });
  };

  const available = formData[AVAILABLE_DATES_KEY];
  const noLimit =
    formData[MAX_DATES_KEY] == null && Array.isArray(available) && available.length > 0;

  seen.add(TABLE_SHARE_ANSWER_KEY);
  seen.add(TABLE_SHARE_ALSO_KEY);
  const shareWords = formData[TABLE_SHARE_ANSWER_KEY];

  for (const [key, label, present] of ESSENTIAL_ORDER) {
    if (key === MAX_DATES_KEY && noLimit) push(essential, key, label, 'No personal limit', false);
    else if (key === TABLE_SHARE_EMAIL_KEY && typeof shareWords === 'string' && shareWords.trim())
      push(essential, key, label, shareWords, false);
    else if (key in formData) push(essential, key, label, present(formData[key]), false);
  }

  for (const field of [...fields].sort((a, b) => a.order - b.order)) {
    if (field.key in formData && !seen.has(field.key)) {
      push(custom, field.key, field.label || field.key, formData[field.key], true);
    }
  }

  for (const [key, value] of Object.entries(formData)) {
    if (seen.has(key)) continue;
    const isEssential = key.startsWith(ESSENTIAL_KEY_PREFIX);
    push(isEssential ? essential : custom, key, key.replace(/_/g, ' '), value, !isEssential);
  }

  return { essential, custom };
}

export function essentialValidationErrors(
  options: EssentialFormOptions,
  formData: Record<string, unknown>,
): Record<string, string> {
  const errors: Record<string, string> = {};

  const name = formData[FULL_NAME_KEY];
  if (typeof name !== 'string' || !name.trim()) {
    errors[FULL_NAME_KEY] = `'${FULL_NAME_LABEL}' is required.`;
  }

  if (options.dates.length > 0) {
    const dates = formData[AVAILABLE_DATES_KEY];
    if (!Array.isArray(dates) || dates.length === 0) {
      errors[AVAILABLE_DATES_KEY] =
        `'${AVAILABLE_DATES_LABEL}' is required. Select at least one date.`;
    }

    const max = formData[MAX_DATES_KEY];
    const maxNumber = typeof max === 'string' ? Number(max.trim()) : max;
    if (max === null || max === undefined || max === '') {
      errors[MAX_DATES_KEY] = `'${MAX_DATES_LABEL}' is required.`;
    } else if (typeof maxNumber !== 'number' || !Number.isInteger(maxNumber) || maxNumber < 1) {
      errors[MAX_DATES_KEY] = `'${MAX_DATES_LABEL}' must be a whole number of at least 1.`;
    } else if (maxNumber > options.dates.length) {
      errors[MAX_DATES_KEY] =
        `'${MAX_DATES_LABEL}' cannot exceed the ${options.dates.length} date(s) this market offers.`;
    }
  }

  if (options.tiers.length > 0) {
    const byDate = formData[TIER_PREFERENCE_KEY];
    const answered = (date: string) => {
      const on = (byDate as Record<string, unknown> | undefined)?.[date];
      return Array.isArray(on) && on.length > 0;
    };
    const dates = Array.isArray(formData[AVAILABLE_DATES_KEY])
      ? (formData[AVAILABLE_DATES_KEY] as string[])
      : [];
    const unanswered = dates.filter((date) => !answered(date));
    if (!dates.length || unanswered.length) {
      errors[TIER_PREFERENCE_KEY] = dates.length
        ? `'${TIER_PREFERENCE_LABEL}' is missing for ${unanswered.join(', ')}. Choose at least one tier for each, or mark it as a day you cannot attend.`
        : `'${TIER_PREFERENCE_LABEL}' is required. Select at least one tier.`;
    }
  }

  if (options.dates.length > 0) {
    const choice = formData[TABLE_CHOICE_KEY];
    if (typeof choice !== 'string' || !TABLE_CHOICES.some((c) => c.value === choice)) {
      errors[TABLE_CHOICE_KEY] = `'${TABLE_CHOICE_LABEL}' is required.`;
    }
  }

  const rankingError = (key: string, label: string, offered: string[]) => {
    if (offered.length < 2 || !isEssentialAsked(key, options)) return;
    const ranked = formData[key];
    if (!Array.isArray(ranked) || ranked.length !== offered.length) {
      errors[key] = `'${label}' is required. Rank every option, best first.`;
    }
  };
  rankingError(SECTION_RANKING_KEY, SECTION_RANKING_LABEL, options.sections);
  rankingError(TABLE_TYPE_RANKING_KEY, TABLE_TYPE_RANKING_LABEL, options.tableTypes);

  return errors;
}
