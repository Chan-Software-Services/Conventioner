import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { readResultFilters, type ResultFilterName } from '@/utils/resultFilters';

const FILTER_NAMES: ResultFilterName[] = ['date', 'section', 'tier', 'choice', 'status', 'search'];

export function useResultFilters() {
  const route = useRoute();
  const router = useRouter();

  const filters = computed(() => readResultFilters(route.query));

  function setFilter(name: ResultFilterName, value: string): void {
    const next = { ...route.query };
    if (value) next[name] = value;
    else delete next[name];
    void router.replace({ query: next });
  }

  function clearFilters(kept: readonly ResultFilterName[] = []): void {
    const next = { ...route.query };
    for (const name of FILTER_NAMES) if (!kept.includes(name)) delete next[name];
    void router.replace({ query: next });
  }

  return { filters, setFilter, clearFilters };
}
