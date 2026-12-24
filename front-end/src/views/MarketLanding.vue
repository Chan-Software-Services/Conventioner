<script setup lang="ts">
import { computed, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import MarketFrame from '@/components/MarketFrame.vue';
import { marketPath } from '@/utils/market';
import { currentPage } from '@/utils/marketGuide';
import { useOpenMarket } from '@/utils/openMarket';

const route = useRoute();
const router = useRouter();
const marketId = computed(() => String(route.params.marketId ?? ''));
const { market } = useOpenMarket(marketId);

watch(
  market,
  (arrived) => {
    if (!arrived || arrived.id !== marketId.value) return;
    void router.replace(marketPath(arrived.id, currentPage(arrived.phase, arrived.allocation)));
  },
  { immediate: true },
);
</script>

<template>
  <MarketFrame :market="market" />
</template>
