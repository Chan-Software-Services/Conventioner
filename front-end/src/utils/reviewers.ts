import type { Application, Market } from '@/assets/types/datatypes';
import type { PickerGroup, PickerOption } from '@/components/SearchPicker.vue';
import { addressParts, type AddressPart } from '@/utils/addressParts';
import { findsPerson } from '@/utils/personChoice';
import { reviewerAddresses } from '@/utils/reviewTeam';

type Team = Pick<Market, 'reviewTeam'> | null | undefined;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function inShareOf(application: Pick<Application, 'review'>, address: string): boolean {
  return application.review.share.some((holder) => same(holder, address));
}

export function isChosen(reader: string, market: Team): boolean {
  return reviewerAddresses(market).some((address) => same(address, reader));
}

export function reviewerLine(
  application: Pick<Application, 'review'>,
  reader: string,
  market: Team,
): AddressPart[] | null {
  const { waiting, share } = application.review;
  if (!reviewerAddresses(market).length) return null;
  if (waiting && !share.length) return [{ kind: 'text', text: 'Reviewer: not dealt yet' }];
  const reviewer = share[0];
  if (!reviewer) return null;
  if (same(reviewer, reader)) return [{ kind: 'text', text: 'Reviewer: you' }];
  return [{ kind: 'text', text: 'Reviewer: ' }, ...addressParts(reviewer)];
}

export function dealtElsewhere(
  application: Pick<Application, 'review'>,
  reader: string,
  market: Team,
): string | null {
  const { undecided, share } = application.review;
  if (!undecided || !reviewerAddresses(market).length || !share.length) return null;
  return inShareOf(application, reader) ? null : share[0];
}

export function dealtWarning(reviewer: string): AddressPart[] {
  return [
    { kind: 'text', text: 'This application is dealt to ' },
    ...addressParts(reviewer),
    {
      kind: 'text',
      text: '. If you decide it, its history will say you decided it for them.',
    },
  ];
}

export function selectionDealtLine(count: number): string | null {
  if (count <= 0) return null;
  return count === 1
    ? '1 of them is dealt to another reviewer; its history will say you decided it.'
    : `${count} of them are dealt to other reviewers; their history will say you decided them.`;
}

export type AssignedTo = 'me' | 'anyone' | (string & {});

export function assignedToOptions(
  reader: string,
  market: Team,
): Array<{ value: AssignedTo; label: string; address?: boolean }> {
  const reviewers = reviewerAddresses(market);
  if (!reviewers.length) return [];
  return [
    ...(isChosen(reader, market) ? [{ value: 'me', label: 'Me' }] : []),
    { value: 'anyone', label: 'Anyone' },
    ...reviewers
      .filter((address) => !same(address, reader))
      .map((address) => ({ value: address, label: address, address: true })),
  ];
}

export function assignedToGroups(reader: string, market: Team): PickerGroup[] {
  const options = assignedToOptions(reader, market);
  const isReviewer = ({ value }: PickerOption) => value !== 'me' && value !== 'anyone';
  return [
    { options: options.filter((option) => !isReviewer(option)) },
    { label: 'Reviewers', options: options.filter(isReviewer) },
  ];
}

export function findsAssignedTo(reader: string): (option: PickerOption, words: string) => boolean {
  return (option, words) =>
    findsPerson(option, words) ||
    (option.value === 'me' && reader.toLowerCase().includes(words.toLowerCase()));
}

export function assignedTo(asked: unknown, reader: string, market: Team): AssignedTo | null {
  const options = assignedToOptions(reader, market);
  if (!options.length) return null;
  const value = typeof asked === 'string' ? asked : '';
  if (value && same(value, reader) && options[0].value === 'me') return 'me';
  return (options.find((option) => same(option.value, value)) ?? options[0]).value;
}

export function assignedAddress(choice: AssignedTo | null, reader: string): string | null {
  if (!choice || choice === 'anyone') return null;
  return choice === 'me' ? reader : choice;
}

export function myShare<T extends Pick<Application, 'review'>>(
  queue: T[],
  reader: string,
  market: Team,
): T[] {
  if (!isChosen(reader, market)) return [];
  return queue.filter((app) => inShareOf(app, reader));
}

export function othersLeftLine(count: number): string {
  return count === 1
    ? '1 application is left outside your share. You can help with it; its history will say you decided it.'
    : `${count} applications are left outside your share. You can help with them; each one's history will say you decided it.`;
}
