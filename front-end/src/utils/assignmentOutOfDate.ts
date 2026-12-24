import type { Allocation, AssignmentInputGroup } from '@/assets/types/datatypes';

const REVIEW_REOPENED = 'The review was reopened after tables were allocated.';

const WORDS: Record<Exclude<AssignmentInputGroup, 'review'>, string> = {
  rules: 'your rules',
  plan: 'the market plan',
  applications: 'the approved applications',
};

export function outOfDateLine(
  groups: string[] | undefined,
  allocation: Allocation | undefined | null,
): string | null {
  if (allocation !== 'stale') return null;
  const sentences = [
    ...((groups ?? []).includes('review') ? [REVIEW_REOPENED] : []),
    ...changedLine(groups ?? []),
  ];
  return sentences.length ? sentences.join(' ') : null;
}

function changedLine(groups: string[]): string[] {
  const named = groups
    .filter((group): group is keyof typeof WORDS => group in WORDS)
    .map((group) => WORDS[group]);
  if (!named.length) return [];
  const list =
    named.length === 1
      ? named[0]
      : `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`;
  return [`${list.charAt(0).toUpperCase()}${list.slice(1)} changed since tables were allocated.`];
}
