import { computed, onScopeDispose, ref, watch } from 'vue';
import { api } from '@/utils/api';
import { useServerRead } from '@/utils/useServerRead';

export function useOrganizationLogo(source: () => string | Blob) {
  const read = useServerRead(
    source,
    async (from) =>
      typeof from === 'string' ? (await api.get<Blob>(from, { responseType: 'blob' })).data : from,
    { failure: 'This logo could not be read.' },
  );

  const url = ref('');
  const undrawable = ref(false);
  const letGo = () => {
    if (url.value) URL.revokeObjectURL(url.value);
    url.value = '';
  };

  watch(
    read.data,
    (bytes) => {
      letGo();
      undrawable.value = false;
      if (bytes) url.value = URL.createObjectURL(bytes);
    },
    { flush: 'sync', immediate: true },
  );
  onScopeDispose(letGo);

  return {
    url,
    unreadable: computed(() => read.phase.value === 'failed' || undrawable.value),
    refuse: () => {
      undrawable.value = true;
    },
  };
}
