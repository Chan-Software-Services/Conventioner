import { onMounted, onUnmounted, watch, type Ref } from 'vue';
import { storeToRefs } from 'pinia';
import { useMarketStore } from '@/stores/market';

export function useOpenMarket(marketId: Ref<string>) {
  const store = useMarketStore();
  const { market, status } = storeToRefs(store);

  watch(
    marketId,
    (id) => {
      if (id) void store.open(id);
    },
    { immediate: true },
  );

  const onVisible = () => {
    if (document.visibilityState === 'visible' && marketId.value) void store.refresh();
  };
  onMounted(() => document.addEventListener('visibilitychange', onVisible));
  onUnmounted(() => document.removeEventListener('visibilitychange', onVisible));

  return { market, status, refresh: store.refresh };
}
