<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useOpenMarket } from '@/utils/openMarket';
import MarketFrame from '@/components/MarketFrame.vue';
import MarketDiscordCard from '@/components/market/MarketDiscordCard.vue';
import MarketPublicMapCard from '@/components/market/MarketPublicMapCard.vue';

const route = useRoute();
const marketId = computed(() => String(route.params.marketId ?? ''));
const { market, refresh } = useOpenMarket(marketId);
</script>

<template>
  <MarketFrame :market="market">
    <div v-if="market" class="tools card-grid" data-testid="market-tools">
      <MarketDiscordCard :market="market" @changed="refresh" />
      <MarketPublicMapCard :market="market" @changed="refresh" />
    </div>
  </MarketFrame>
</template>

<style scoped>
.tools {
  align-self: stretch;
  padding: var(--space-6);
}

@media (width <= 640px) {
  .tools {
    padding: var(--space-4);
  }
}
</style>
