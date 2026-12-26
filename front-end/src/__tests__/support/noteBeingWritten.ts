import { reactive } from 'vue';
import { vi } from 'vitest';
import type { NoteWriting } from '@/utils/vendorNotes';

export function noteBeingWritten(words: string) {
  const writing = reactive({
    words,
    newer: null,
    refusal: '',
    unsaved: false,
    saving: false,
    type: (typed: string) => {
      writing.words = typed;
    },
    save: vi.fn(async () => true),
    keep: () => {},
    take: () => {},
    drop: () => {},
    holdBox: () => () => {},
  });
  return writing satisfies NoteWriting;
}
