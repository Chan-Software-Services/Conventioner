import { computed, getCurrentScope, onScopeDispose, ref, type ComputedRef, type Ref } from 'vue';
import { updatedAgo } from '@/utils/updatedAgo';

const AGEING_MS = 10_000;

export function useUpdatedWords(readAt: Ref<number | null>): ComputedRef<string> {
  const now = ref(Date.now());
  if (getCurrentScope()) {
    const ageing = setInterval(() => (now.value = Date.now()), AGEING_MS);
    onScopeDispose(() => clearInterval(ageing));
  }

  return computed(() =>
    readAt.value === null ? '' : updatedAgo(readAt.value, Math.max(now.value, readAt.value)),
  );
}
