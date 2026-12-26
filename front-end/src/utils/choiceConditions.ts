import type { AnswerCondition, RejectionQuestion } from '@/assets/types/datatypes';

export function goneAnswers(
  questions: readonly RejectionQuestion[],
  condition: AnswerCondition,
): string[] {
  const offered = questions.find((q) => q.key === condition.key)?.answers ?? [];
  return condition.answers.filter((value) => !offered.some((answer) => answer.value === value));
}

export function brokenCondition(
  questions: readonly RejectionQuestion[],
  condition: AnswerCondition,
): boolean {
  if (!questions.some((q) => q.key === condition.key)) return true;
  return goneAnswers(questions, condition).length > 0;
}
