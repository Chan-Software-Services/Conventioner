<script setup lang="ts">
import { computed } from 'vue';
import AppDialog from '@/components/AppDialog.vue';
import MarketHistory from '@/components/MarketHistory.vue';
import type { Market } from '@/assets/types/datatypes';
import { intakeModeOf } from '@/utils/marketGuide';

const props = defineProps<{
  open: boolean;
  market: Market;
  date?: string;
}>();
const emit = defineEmits<{ close: [] }>();

const rowLabels = computed(() =>
  Object.fromEntries((props.market.permissionTable ?? []).map((row) => [row.id, row.label])),
);
const assignment = computed(() => ({
  days: (props.market.setupObject?.marketDates ?? []).map((day) => day.date),
  day: props.date,
}));
</script>

<template>
  <AppDialog
    :open="open"
    title="Assignment history"
    testid="assignment-history-dialog"
    size="wide"
    scroll="body"
    @close="emit('close')"
  >
    <MarketHistory
      v-if="open"
      :market-id="market.id"
      box="parent"
      :assignment="assignment"
      :row-labels="rowLabels"
      :path="intakeModeOf(market)"
      :questions="market.rejectionQuestions ?? []"
      :fields="market.applicationForm?.fields ?? []"
    />
  </AppDialog>
</template>
