import { computed, ref } from 'vue';
import type { SentInvitation } from '@/assets/types/datatypes';
import { getApiErrorStatus } from '@/utils/api';
import type { InvitationSend } from '@/utils/invitations';
import { useServerRead } from '@/utils/useServerRead';

export interface InvitationsWaitingOptions<Role extends string> {
  key: () => string | null;
  fetch: (key: string) => Promise<SentInvitation<Role>[]>;
  withdraw: (key: string, send: InvitationSend) => Promise<void>;
  ended?: (isCurrent: () => boolean) => Promise<void>;
}

export const INVITATIONS_READ_FAILED = 'Could not read the invitations.';

export function useInvitationsWaiting<Role extends string>(
  options: InvitationsWaitingOptions<Role>,
) {
  const read = useServerRead<string, SentInvitation<Role>[]>(options.key, options.fetch, {
    failure: INVITATIONS_READ_FAILED,
  });
  const rows = computed(() => read.data.value ?? []);
  const failed = computed(
    () => read.phase.value === 'failed' || read.phase.value === 'refresh_failed',
  );
  const words = ref('');

  async function reread(isCurrent: () => boolean) {
    if (isCurrent()) await read.reread();
  }

  function retry() {
    void read.reread();
  }

  function reset() {
    words.value = '';
  }

  async function withdraw(key: string, send: InvitationSend, isCurrent: () => boolean) {
    try {
      await options.withdraw(key, send);
    } catch (err) {
      if (getApiErrorStatus(err) !== 404) {
        if (getApiErrorStatus(err) === 409) await reread(isCurrent);
        throw err;
      }
      await reread(isCurrent);
      await options.ended?.(isCurrent);
      return;
    }
    await reread(isCurrent);
  }

  return { key: read.key, rows, failed, words, reread, retry, reset, withdraw };
}

export type InvitationsWaiting<Role extends string> = ReturnType<
  typeof useInvitationsWaiting<Role>
>;
