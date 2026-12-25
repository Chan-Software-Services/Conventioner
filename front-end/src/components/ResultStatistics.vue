<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import type { AssignmentStatistics } from '@/assets/types/datatypes';
import { statisticsLedger } from '@/utils/resultStatistics';
import BarLedger from '@/components/BarLedger.vue';

const props = defineProps<{ statistics: AssignmentStatistics }>();
const route = useRoute();

const groups = computed(() =>
  statisticsLedger(props.statistics).map((group) => ({
    ...group,
    rows: group.rows.map((row) => ({
      ...row,
      to: { query: { ...route.query, [group.filter]: row.value } },
    })),
  })),
);
</script>

<template>
  <section class="result-statistics" data-testid="result-statistics" aria-label="Statistics">
    <p class="result-statistics-total" data-testid="result-statistics-total">
      <strong>{{ statistics.totalAssignments }}</strong>
      {{ statistics.totalAssignments === 1 ? 'assignment' : 'assignments' }} in all, one per vendor
      per date
    </p>
    <div class="result-statistics-groups">
      <BarLedger
        v-for="group in groups"
        :key="group.filter"
        :title="group.title"
        :rows="group.rows"
        :testid="`result-statistics-${group.filter}`"
        whole="assignments"
        action="Show these tables"
      />
    </div>
  </section>
</template>

<style scoped>
.result-statistics {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.result-statistics-total {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.result-statistics-total strong {
  font-size: var(--text-lg);
  font-variant-numeric: tabular-nums;
}

.result-statistics-groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: var(--space-4);
}
</style>
