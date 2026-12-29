<script setup lang="ts">
import { computed } from 'vue';
import IconExpandDown from '@/components/icons/IconExpandDown.vue';

export interface Column {
  key: string;
  label: string;
  name: string;
  count: number;
}

const props = defineProps<{
  title: string;
  columns: Column[];
  summary: string;
  numbers: string;
  keyHead: string;
  countHead: string;
  testid: string;
}>();

const most = computed(() => Math.max(0, ...props.columns.map((column) => column.count)));

function height(count: number): string {
  return `${most.value ? Math.round((count / most.value) * 10000) / 100 : 0}%`;
}

const ends = computed(() => {
  const { columns } = props;
  if (!columns.length) return [];
  return columns.length === 1 ? [columns[0]] : [columns[0], columns[columns.length - 1]];
});
</script>

<template>
  <div class="column-chart">
    <h3>{{ title }}</h3>
    <div class="column-chart-plot" role="img" :aria-label="summary" :data-testid="`${testid}-plot`">
      <div class="column-chart-area">
        <span class="column-chart-most" :data-testid="`${testid}-most`">{{ most }}</span>
        <div class="column-chart-columns">
          <span
            v-for="column in columns"
            :key="column.key"
            class="column-chart-column"
            :class="{ 'column-chart-column--empty': !column.count }"
            :style="{ height: height(column.count) }"
            :data-count="column.count"
            :data-testid="`${testid}-column`"
          />
        </div>
      </div>
      <div class="column-chart-axis" :data-testid="`${testid}-axis`">
        <span v-for="end in ends" :key="end.key">{{ end.label }}</span>
      </div>
    </div>
    <details class="column-chart-numbers" :data-testid="`${testid}-numbers`">
      <summary>
        <IconExpandDown class="disclosure-caret" aria-hidden="true" />
        {{ numbers }}
      </summary>
      <table class="data-table">
        <thead>
          <tr>
            <th scope="col">{{ keyHead }}</th>
            <th scope="col" class="column-chart-count">{{ countHead }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="column in columns" :key="column.key" :data-testid="`${testid}-row`">
            <th scope="row">{{ column.name }}</th>
            <td class="column-chart-count">{{ column.count }}</td>
          </tr>
        </tbody>
      </table>
    </details>
  </div>
</template>

<style scoped>
.column-chart {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
}

.column-chart h3 {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--mm-text-muted);
}

.column-chart-plot {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.column-chart-area {
  position: relative;
  padding-top: var(--space-6);
}

.column-chart-most {
  position: absolute;
  top: 0;
  left: 0;
  font-size: var(--text-xs);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  line-height: var(--space-6);
}

.column-chart-columns {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--space-hairline);
  height: 8rem;
  border-top: 1px dashed var(--mm-border);
  border-bottom: 1px solid var(--mm-black);
}

.column-chart-column {
  flex: 1 1 0;
  min-width: 0;
  max-width: 3rem;
  min-height: 2px;
  background: var(--mm-green);
}

.column-chart-column:only-child {
  margin-inline: auto;
}

.column-chart-column--empty {
  min-height: 0;
}

.column-chart-axis {
  display: flex;
  justify-content: space-between;
  gap: var(--space-2);
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.column-chart-axis span:only-child {
  margin-inline: auto;
}

.column-chart-numbers summary {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-min);
  cursor: pointer;
  color: var(--mm-text-link);
  font-size: var(--text-sm);
  font-weight: 600;
}

.column-chart-numbers .data-table {
  margin-top: var(--space-2);
}

.column-chart-count {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
</style>
