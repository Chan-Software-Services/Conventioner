import type { VendorNoteEntry } from '@/utils/vendorNotes';

export interface NewerEntry {
  note: string;
  editedBy: string | null;
  editedAt: string | null;
  again: boolean;
}

export interface NoteDraft {
  words: string;
  editedFrom: string;
  newer: NewerEntry | null;
  refusal: string;
}

export type NoteEvent =
  | { kind: 'type'; words: string; stored: string }
  | { kind: 'read'; entry: VendorNoteEntry | undefined }
  | { kind: 'saved'; words: string }
  | { kind: 'refused'; sentence: string }
  | { kind: 'keep' }
  | { kind: 'take' }
  | { kind: 'drop' };

export function changedSentence(newer: NewerEntry, me: string | null): string {
  const again = newer.again ? ' again' : '';
  if (!newer.editedBy) return `This note changed${again} while you were writing.`;
  if (newer.editedBy.toLowerCase() === me?.toLowerCase()) {
    return `You changed this note${again} somewhere else while you were writing.`;
  }
  return `${newer.editedBy} changed this note${again} while you were writing.`;
}

export function isUnsaved(draft: NoteDraft | null): boolean {
  return !!draft && draft.words.trim() !== draft.editedFrom.trim();
}

function readOver(draft: NoteDraft, entry: VendorNoteEntry | undefined): NoteDraft | null {
  const note = entry?.note ?? '';
  if (draft.words === note) return null;
  if (note === draft.editedFrom) return { ...draft, newer: null };
  if (draft.words.trim() === note.trim()) {
    return { ...draft, editedFrom: note, newer: null, refusal: '' };
  }
  if (!isUnsaved(draft)) return null;
  const shown = draft.newer;
  return {
    ...draft,
    refusal: '',
    newer: {
      note,
      editedBy: entry?.noteEditedBy ?? null,
      editedAt: entry?.noteEditedAt ?? null,
      again: !!shown && (shown.again || shown.note !== note),
    },
  };
}

export function noteStep(draft: NoteDraft | null, event: NoteEvent): NoteDraft | null {
  if (event.kind === 'type') {
    return draft
      ? { ...draft, words: event.words }
      : { words: event.words, editedFrom: event.stored, newer: null, refusal: '' };
  }
  if (!draft) return null;
  switch (event.kind) {
    case 'read':
      return readOver(draft, event.entry);
    case 'saved': {
      if (draft.newer && draft.words === event.words) return null;
      return { ...draft, editedFrom: event.words.trim(), refusal: '' };
    }
    case 'refused':
      return { ...draft, refusal: event.sentence };
    case 'keep':
      return draft.newer ? { ...draft, editedFrom: draft.newer.note, newer: null } : draft;
    case 'take':
    case 'drop':
      return null;
  }
}
