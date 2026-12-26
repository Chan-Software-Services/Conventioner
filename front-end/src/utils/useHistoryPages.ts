import { ref } from 'vue';
import { getApiErrorMessage } from '@/utils/api';
import type { MarketHistoryEntry } from '@/utils/marketHistory';

export interface HistoryPage {
  entries?: MarketHistoryEntry[];
  next?: string | null;
}

export function useHistoryPages<Page extends HistoryPage>(options: {
  read: (before: string | null) => Promise<Page>;
  firstPage?: (page: Page) => void;
  nextPage?: (page: Page) => void;
}) {
  const entries = ref<MarketHistoryEntry[]>([]);
  const next = ref<string | null>(null);
  const loading = ref(false);
  const loadingMore = ref(false);
  const loadError = ref('');
  const firstPages = ref(0);

  let asking = 0;

  function clear(): void {
    asking++;
    loadError.value = '';
    entries.value = [];
    next.value = null;
    loading.value = false;
    loadingMore.value = false;
  }

  async function load(): Promise<void> {
    const mine = ++asking;
    loadError.value = '';
    loading.value = true;
    loadingMore.value = false;
    try {
      const page = await options.read(null);
      options.firstPage?.(page);
      if (mine !== asking) return;
      entries.value = page.entries ?? [];
      next.value = page.next ?? null;
      firstPages.value++;
    } catch (err) {
      if (mine !== asking) return;
      loadError.value = getApiErrorMessage(err, 'The history could not be loaded.');
      entries.value = [];
      next.value = null;
    } finally {
      if (mine === asking) loading.value = false;
    }
  }

  async function more(): Promise<void> {
    if (!next.value || loading.value || loadingMore.value) return;
    const mine = asking;
    loadingMore.value = true;
    loadError.value = '';
    try {
      const page = await options.read(next.value);
      if (mine !== asking) return;
      entries.value = [...entries.value, ...(page.entries ?? [])];
      next.value = page.next ?? null;
      options.nextPage?.(page);
    } catch (err) {
      if (mine !== asking) return;
      loadError.value = getApiErrorMessage(err, 'Older changes could not be loaded.');
    } finally {
      if (mine === asking) loadingMore.value = false;
    }
  }

  return { entries, next, loading, loadingMore, loadError, firstPages, load, more, clear };
}
