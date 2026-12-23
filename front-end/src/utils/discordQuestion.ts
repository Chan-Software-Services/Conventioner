import type { FormField, Market } from '@/assets/types/datatypes';

export const DISCORD_USERNAME_LABEL = 'Discord username';
const DISCORD_USERNAME_KEY = 'discord_username';

export function formTextQuestions(
  market: Pick<Market, 'applicationForm'> | null | undefined,
): FormField[] {
  return (market?.applicationForm?.fields ?? []).filter((field) => field.type === 'text');
}

export function asksForDiscord(field: Pick<FormField, 'type' | 'label'>): boolean {
  return field.type === 'text' && (field.label ?? '').toLowerCase().includes('discord');
}

export function discordUsernameQuestion(fields: FormField[]): FormField {
  const taken = new Set(fields.map((field) => field.key));
  let key = DISCORD_USERNAME_KEY;
  for (let n = 2; taken.has(key); n += 1) key = `${DISCORD_USERNAME_KEY}_${n}`;
  return {
    key,
    label: DISCORD_USERNAME_LABEL,
    type: 'text',
    required: false,
    options: [],
    helpText: undefined,
    order: fields.length,
  };
}
