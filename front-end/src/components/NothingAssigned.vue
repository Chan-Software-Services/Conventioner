<script setup lang="ts">
import { computed } from 'vue';
import type { Market } from '@/assets/types/datatypes';
import { marketPath } from '@/utils/market';

const props = defineProps<{ market: Market; testid: string }>();

const refusal = computed(() => props.market.assignRefusalReason ?? null);
</script>

<template>
  <p class="note" :data-testid="testid">
    Nothing assigned yet.
    <template v-if="refusal">{{ `${refusal} ` }}</template>
    <RouterLink :to="marketPath(market.id, 'settings')">
      {{ refusal ? 'Set the rules' : 'Set the rules and allocate tables' }}</RouterLink>.
    <slot />
  </p>
</template>
