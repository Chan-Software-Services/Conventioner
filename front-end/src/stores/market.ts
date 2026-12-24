import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { Market } from '@/assets/types/datatypes';
import { api, getApiErrorStatus, onMarketChanged } from '@/utils/api';
import { parseMarketFromApi } from '@/utils/market';
import { forgetLastMarket, lastMarketId, rememberLastMarket } from '@/utils/lastMarket';
import { useServerRead, type ReadPhase } from '@/utils/useServerRead';

export type MarketStatus = ReadPhase;

function isMissing(err: unknown): boolean {
  const code = getApiErrorStatus(err);
  return code === 404 || code === 403;
}

export const useMarketStore = defineStore('market', () => {
  const marketId = ref<string | null>(null);

  const read = useServerRead<string, Market>(
    () => marketId.value,
    async (id) => {
      const response = await api.get(`/markets/${encodeURIComponent(id)}`);
      return parseMarketFromApi(response.data.market);
    },
    {
      failure: 'This market could not be loaded.',
      missing: isMissing,
      landed: (_market, id) => rememberLastMarket(id),
      gone: (id) => {
        if (lastMarketId() === id) forgetLastMarket();
      },
    },
  );

  const market = read.data;
  const status = read.phase;
  const rereadFailed = computed(
    () =>
      status.value === 'refresh_failed' ||
      (status.value === 'refreshing' && read.sentence.value !== ''),
  );

  function refresh(): Promise<void> {
    return read.reread();
  }

  function open(id: string): Promise<void> {
    if (id === marketId.value) void read.reread();
    else marketId.value = id;
    return read.settled();
  }

  function clear(): void {
    marketId.value = null;
  }

  return { marketId, market, status, rereadFailed, open, refresh, clear };
});

export function installMarketChanged(): () => void {
  return onMarketChanged(() => void useMarketStore().refresh());
}
