<script setup lang="ts">
import { computed } from 'vue';
import type { Market } from '@/assets/types/datatypes';
import { MarketAction, mayTake } from '@/utils/marketActions';
import type { SummaryFact } from '@/utils/summary';
import { getDateRange } from '@/utils/utils';
import SummaryCard from '@/components/SummaryCard.vue';
import PhaseBadge from '@/components/PhaseBadge.vue';

const props = defineProps<{ market: Market }>();

defineEmits<{ open: []; manage: [] }>();

const canManage = computed(() => mayTake(props.market, MarketAction.Read));

const facts = computed<SummaryFact[]>(() => [
  {
    label: 'Dates',
    value: getDateRange(props.market.setupObject?.marketDates?.map((d) => d.date)),
  },
  props.market.organizationName
    ? { label: 'Organization', value: props.market.organizationName }
    : { label: 'Organization', value: 'No longer available', missing: true },
]);
</script>

<template>
  <SummaryCard :facts="facts" selectable data-testid="market-card" @select="$emit('open')">
    <template #name>
      <h2 data-testid="market-card-name" :title="market.name">
        <button type="button" class="summary-card-open">{{ market.name }}</button>
      </h2>
    </template>
    <template #badge>
      <PhaseBadge :phase="market.phase" :intake-mode="market.intakeMode" />
    </template>
    <template #actions>
      <button
        v-if="canManage"
        type="button"
        class="btn btn--secondary"
        data-testid="market-card-manage-button"
        @click="$emit('manage')"
      >
        Manage
      </button>
    </template>
  </SummaryCard>
</template>
