import { computed, type Ref } from 'vue';
import { api } from '@/utils/api';
import { useServerRead } from '@/utils/useServerRead';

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

export function useVendorNotes(marketId: Ref<string>) {
  const read = useServerRead<string, Record<string, VendorNoteEntry>>(
    () => marketId.value || null,
    async (id) => {
      const { data } = await api.get(`/markets/${encodeURIComponent(id)}/vendor-notes`);
      return (data?.notes ?? {}) as Record<string, VendorNoteEntry>;
    },
    { failure: 'The notes could not be read.' },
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

  function entryFor(email: string): VendorNoteEntry | undefined {
    return notes.value[email.trim().toLowerCase()];
  }

  return { notes, unread, load, entryFor };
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
