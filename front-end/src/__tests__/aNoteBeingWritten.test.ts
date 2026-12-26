import { describe, expect, it } from 'vitest';

import { isUnsaved, noteStep, type NoteDraft } from '@/utils/noteDraft';
import type { VendorNoteEntry } from '@/utils/vendorNotes';

const entry = (
  note: string,
  noteEditedBy: string | null = 'alex@market.test',
): VendorNoteEntry => ({
  request: '',
  note,
  noteEditedBy,
  noteEditedAt: '2026-09-16T10:00:00+00:00',
  fromSheet: null,
  requestHandledAt: null,
  requestHandledBy: null,
});

const draft = (held: Partial<NoteDraft> = {}): NoteDraft => ({
  words: 'mine',
  editedFrom: 'first',
  newer: null,
  refusal: '',
  ...held,
});

const newer = (note: string, again = false) => ({
  note,
  editedBy: 'alex@market.test',
  editedAt: '2026-09-16T10:00:00+00:00',
  again,
});

const read = (from: NoteDraft, served: VendorNoteEntry | undefined) =>
  noteStep(from, { kind: 'read', entry: served });

describe('noteStep', () => {
  it('starts a draft on the note as served when words are typed', () => {
    expect(noteStep(null, { kind: 'type', words: 'mine', stored: 'first' })).toEqual(draft());
  });

  it('replaces the words of a draft, leaving what they were edited from', () => {
    expect(noteStep(draft(), { kind: 'type', words: 'more', stored: 'second' })).toEqual(
      draft({ words: 'more' }),
    );
  });

  it('gives the box back to the note when a read brings the words to the letter', () => {
    expect(read(draft({ words: 'second' }), entry('second'))).toBeNull();
  });

  it('keeps the words, a new line at their end included, on a read of the note edited from', () => {
    const held = draft({ words: 'first\n', newer: newer('second') });

    expect(read(held, entry('first'))).toEqual(draft({ words: 'first\n' }));
  });

  it('takes a note that reads the words once trimmed as the one they are edited from', () => {
    const held = draft({ words: 'second \n', newer: newer('other'), refusal: 'no' });

    expect(read(held, entry('second'))).toEqual(
      draft({ words: 'second \n', editedFrom: 'second' }),
    );
  });

  it('gives the box back to another note when nothing is unsaved', () => {
    expect(read(draft({ words: 'first ' }), entry('second'))).toBeNull();
  });

  it('keeps the words under any other note, shown as the newer one', () => {
    expect(read(draft({ refusal: 'no' }), entry('second'))).toEqual(
      draft({ newer: newer('second') }),
    );
  });

  it('marks the newer note "again" when it takes the place of another text', () => {
    const held = draft({ newer: newer('second') });

    expect(read(held, entry('third'))).toEqual(draft({ newer: newer('third', true) }));
  });

  it('leaves a newer note read once more as it was', () => {
    const held = draft({ newer: newer('second') });

    expect(read(held, entry('second'))).toEqual(held);
  });

  it('reads a vendor with no entry as one whose note is empty', () => {
    expect(read(draft(), undefined)).toEqual(
      draft({ newer: { note: '', editedBy: null, editedAt: null, again: false } }),
    );
  });

  it('edits from the words saved, trimmed, and forgets the refusal', () => {
    const held = draft({ words: ' saved\n', refusal: 'no' });

    expect(noteStep(held, { kind: 'saved', words: ' saved\n' })).toEqual(
      draft({ words: ' saved\n', editedFrom: 'saved' }),
    );
  });

  it('gives the box back once saved, when a newer note stands and the words are those', () => {
    const held = draft({ newer: newer('second') });

    expect(noteStep(held, { kind: 'saved', words: 'mine' })).toBeNull();
  });

  it('keeps words changed since they were sent, under a newer note', () => {
    const held = draft({ words: 'mine and more', newer: newer('second') });

    expect(noteStep(held, { kind: 'saved', words: 'mine' })).toEqual(
      draft({ words: 'mine and more', editedFrom: 'mine', newer: newer('second') }),
    );
  });

  it('holds the sentence of a refused save', () => {
    expect(noteStep(draft(), { kind: 'refused', sentence: 'no' })).toEqual(
      draft({ refusal: 'no' }),
    );
  });

  it('edits from the newer note once the words are kept', () => {
    const held = draft({ newer: newer('second') });

    expect(noteStep(held, { kind: 'keep' })).toEqual(draft({ editedFrom: 'second' }));
  });

  it.each(['take', 'drop'] as const)('gives the box back on "%s"', (kind) => {
    expect(noteStep(draft({ newer: newer('second') }), { kind })).toBeNull();
  });

  it.each([
    { kind: 'read', entry: entry('second') },
    { kind: 'saved', words: 'mine' },
    { kind: 'refused', sentence: 'no' },
    { kind: 'keep' },
    { kind: 'take' },
    { kind: 'drop' },
  ] as const)('starts nothing on "$kind" where nobody is writing', (event) => {
    expect(noteStep(null, event)).toBeNull();
  });
});

describe('isUnsaved', () => {
  it('is the words differing from what they were edited from, both trimmed', () => {
    expect(isUnsaved(draft())).toBe(true);
    expect(isUnsaved(draft({ words: 'first \n' }))).toBe(false);
    expect(isUnsaved(null)).toBe(false);
  });
});
