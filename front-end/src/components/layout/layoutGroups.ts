import { reactive } from 'vue';
import { lengthMmOf, saidNoLength } from './layoutLength';

export const MAX_GROUP_SIZE = 50;

export const groupChoices = reactive({
  grouped: false,
  size: '2',
  spacerCm: '120',
});

export const GROUP_CHOICES_AT_FIRST = { ...groupChoices } as const;

export interface Grouping {
  size: number;
  spacerMm: number;
}

function sizeOf(typed: string): number | null {
  const text = String(typed).trim();
  if (!/^\d+$/.test(text)) return null;
  const size = Number(text);
  return size >= 1 && size <= MAX_GROUP_SIZE ? size : null;
}

export const SAID_NO_GROUP_SIZE = `Type how many tables to a group, 1 to ${MAX_GROUP_SIZE}.`;

export function groupFieldErrors(choices: typeof groupChoices = groupChoices) {
  if (!choices.grouped) return { size: '', spacer: '' };
  return {
    size: sizeOf(choices.size) === null ? SAID_NO_GROUP_SIZE : '',
    spacer: lengthMmOf(choices.spacerCm) === null ? saidNoLength('spacer') : '',
  };
}

export function groupRefusal(choices: typeof groupChoices = groupChoices): string {
  const errors = groupFieldErrors(choices);
  return errors.size || errors.spacer;
}

export function groupingOf(choices: typeof groupChoices = groupChoices): Grouping | null {
  if (!choices.grouped) return null;
  const size = sizeOf(choices.size);
  const spacerMm = lengthMmOf(choices.spacerCm);
  return size === null || spacerMm === null ? null : { size, spacerMm };
}
