import { ledgerRows, type LedgerRow } from '@/utils/barLedger';

export type AnswerGroup = 'all' | 'approved' | 'assigned';

export const ANSWER_GROUPS: { id: AnswerGroup; label: string; whole: string }[] = [
  { id: 'all', label: 'All', whole: 'applicants' },
  { id: 'approved', label: 'Approved', whole: 'approved applicants' },
  { id: 'assigned', label: 'Assigned', whole: 'assigned applicants' },
];

export function answerGroup(asked: unknown): AnswerGroup {
  return ANSWER_GROUPS.find((group) => group.id === asked)?.id ?? 'all';
}

export interface CountedAnswer {
  kind: 'option' | 'other' | 'none';
  answer?: string;
  count: number;
}

export interface QuestionCounts {
  key: string;
  label: string;
  type: 'select' | 'multi_select' | 'checkbox';
  answers: Record<AnswerGroup, CountedAnswer[]>;
}

export interface AnswerCounts {
  groups: Record<AnswerGroup, number>;
  questions: QuestionCounts[];
}

export interface QuestionLedger {
  key: string;
  title: string;
  rows: LedgerRow[];
}

const OTHER_LABEL = 'Other';
const NONE_LABEL = 'No answer';

export function questionLedgers(counts: AnswerCounts, group: AnswerGroup): QuestionLedger[] {
  return counts.questions.map((question) => ({
    key: question.key,
    title: question.label,
    rows: ledgerRows(
      question.answers[group].map((row) => ({
        label:
          row.kind === 'option'
            ? (row.answer ?? '')
            : row.kind === 'other'
              ? OTHER_LABEL
              : NONE_LABEL,
        value: row.kind === 'option' ? `option:${row.answer}` : row.kind,
        count: row.count,
      })),
      counts.groups[group],
    ),
  }));
}
