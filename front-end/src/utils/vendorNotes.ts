import { computed, reactive, watch, type Ref } from 'vue';
import { api, getApiErrorMessage, isNoteChanged } from '@/utils/api';
import {
  isUnsaved,
  noteStep,
  type NewerEntry,
  type NoteDraft,
  type NoteEvent,
} from '@/utils/noteDraft';
import { useServerRead } from '@/utils/useServerRead';

const NOTE_SAVE_TIMEOUT_MS = 15_000;

export interface VendorNoteEntry {
  request: string;
  note: string;
  noteEditedBy: string | null;
  noteEditedAt: string | null;
  fromSheet: string | null;
  requestHandledAt: string | null;
  requestHandledBy: string | null;
}

export type NotesUnread = { why: 'waiting' } | { why: 'failed'; message: string };

export function hasNotes(entry: VendorNoteEntry | undefined): boolean {
  return !!entry && !!(entry.request || entry.note || entry.fromSheet);
}

export function requestOutstanding(entry: VendorNoteEntry | undefined): boolean {
  return !!entry?.request && !entry.requestHandledAt;
}

export interface NoteWriting {
  readonly words: string;
  readonly newer: NewerEntry | null;
  readonly refusal: string;
  readonly unsaved: boolean;
  readonly saving: boolean;
  type(words: string): void;
  save(): Promise<boolean>;
  keep(): void;
  take(): void;
  drop(): void;
}

export function useVendorNotes(marketId: Ref<string>, options: { changed?: () => void } = {}) {
  const drafts = reactive(new Map<string, NoteDraft>());
  const saves = reactive(new Map<string, Promise<boolean>>());
  let visit = 0;

  function act(key: string, event: NoteEvent): void {
    const next = noteStep(drafts.get(key) ?? null, event);
    if (next) drafts.set(key, next);
    else drafts.delete(key);
  }

  const read = useServerRead<string, Record<string, VendorNoteEntry>>(
    () => marketId.value || null,
    async (id) => {
      const { data } = await api.get(`/markets/${encodeURIComponent(id)}/vendor-notes`);
      return (data?.notes ?? {}) as Record<string, VendorNoteEntry>;
    },
    {
      failure: 'The notes could not be read.',
      landed: (served) => {
        for (const key of [...drafts.keys()]) act(key, { kind: 'read', entry: served[key] });
      },
    },
  );

  watch(
    read.key,
    () => {
      visit += 1;
      drafts.clear();
      saves.clear();
    },
    { flush: 'sync' },
  );

  const notes = computed<Record<string, VendorNoteEntry>>(() => read.data.value ?? {});

  const unread = computed<NotesUnread | null>(() => {
    if (read.data.value !== null) return null;
    if (read.phase.value === 'failed') return { why: 'failed', message: read.sentence.value };
    return { why: 'waiting' };
  });

  function load(): Promise<void> {
    return read.reread();
  }

  function keyFor(email: string): string {
    return email.trim().toLowerCase();
  }

  function entryFor(email: string): VendorNoteEntry | undefined {
    return notes.value[keyFor(email)];
  }

  function readAfterASave(): void {
    void load();
    options.changed?.();
  }

  async function send(key: string, email: string, draft: NoteDraft): Promise<boolean> {
    const { words, editedFrom } = draft;
    const sentOn = visit;
    try {
      await saveVendorNote(marketId.value, email, words, editedFrom);
    } catch (err) {
      if (sentOn !== visit) return false;
      saves.delete(key);
      act(key, { kind: 'refused', sentence: getApiErrorMessage(err, 'The note did not save.') });
      if (isNoteChanged(err)) readAfterASave();
      return false;
    }
    if (sentOn !== visit) return true;
    saves.delete(key);
    act(key, { kind: 'saved', words });
    readAfterASave();
    return true;
  }

  function save(key: string, email: string): Promise<boolean> {
    const out = saves.get(key);
    if (out) return out;
    const draft = drafts.get(key);
    if (!draft || !isUnsaved(draft)) return Promise.resolve(true);
    if (draft.newer) return Promise.resolve(false);
    const sent = send(key, email, draft);
    saves.set(key, sent);
    return sent;
  }

  function writing(email: string): NoteWriting {
    const key = keyFor(email);
    return {
      get words() {
        return drafts.get(key)?.words ?? notes.value[key]?.note ?? '';
      },
      get newer() {
        return drafts.get(key)?.newer ?? null;
      },
      get refusal() {
        return drafts.get(key)?.refusal ?? '';
      },
      get unsaved() {
        return isUnsaved(drafts.get(key) ?? null);
      },
      get saving() {
        return saves.has(key);
      },
      type: (words) => act(key, { kind: 'type', words, stored: notes.value[key]?.note ?? '' }),
      save: () => save(key, email),
      keep: () => act(key, { kind: 'keep' }),
      take: () => act(key, { kind: 'take' }),
      drop: () => act(key, { kind: 'drop' }),
    };
  }

  return { notes, unread, load, entryFor, writing };
}

export async function saveVendorNote(
  marketId: string,
  email: string,
  note: string,
  editedFrom: string,
): Promise<void> {
  await api.put(
    `/markets/${encodeURIComponent(marketId)}/vendor-notes/${encodeURIComponent(email)}`,
    { note, editedFrom },
    { timeout: NOTE_SAVE_TIMEOUT_MS },
  );
}

export async function markRequestHandled(
  marketId: string,
  email: string,
  handled: boolean,
): Promise<void> {
  await api.put(
    `/markets/${encodeURIComponent(marketId)}/vendor-notes/${encodeURIComponent(email)}/request-handled`,
    { handled },
  );
}
