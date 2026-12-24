<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import type { LedgerRow } from '@/utils/barLedger';
import { useFold } from '@/utils/useFold';

const props = defineProps<{
  title: string;
  rows: LedgerRow[];
  testid: string;
  whole: string;
  action?: string;
  fold?: number;
}>();

const ordered = computed(() =>
  props.fold === undefined ? props.rows : [...props.rows].sort((a, b) => b.count - a.count),
);

const { button, list, rest, rowTabindex, shown, toggle, unfolded } = useFold(
  () => ordered.value,
  () => props.fold,
);

function tail(row: LedgerRow): string {
  return ` of ${props.whole}${row.to && props.action ? `. ${props.action}` : ''}`;
}
</script>

<template>
  <div class="bar-ledger">
    <h3>{{ title }}</h3>
    <p v-if="!rows.length" class="bar-ledger-none">None.</p>
    <ul v-else ref="list">
      <li v-for="(row, index) in shown" :key="row.value" :tabindex="rowTabindex(index)">
        <component
          :is="row.to ? RouterLink : 'div'"
          :to="row.to"
          class="bar-ledger-row"
          :class="{ 'bar-ledger-row--link': row.to }"
          :data-testid="testid"
          :data-value="row.value"
        >
          <span class="bar-ledger-label" :data-testid="`${testid}-label`"
            >{{ row.label }}<span class="visually-hidden">: </span></span
          >
          <span class="bar-ledger-count"
            ><span class="bar-ledger-number" :data-testid="`${testid}-count`">{{ row.count }}</span
            ><span class="visually-hidden">, </span
            ><span class="bar-ledger-share">{{ row.share }}%</span
            ><span class="visually-hidden">{{ tail(row) }}</span></span
          >
          <span class="bar-ledger-bar" aria-hidden="true" :data-testid="`${testid}-bar`">
            <span :style="{ width: `${row.bar}%` }" />
          </span>
        </component>
      </li>
    </ul>
    <button
      v-if="rest"
      ref="button"
      type="button"
      class="btn btn--secondary bar-ledger-fold"
      :data-testid="`${testid}-fold`"
      @click="toggle"
    >
      <template v-if="unfolded"
        >Show fewer<span class="visually-hidden"> answers to {{ title }}</span></template
      >
      <template v-else
        >{{ rest }} more {{ rest === 1 ? 'answer' : 'answers'
        }}<span class="visually-hidden"> to {{ title }}</span></template
      >
    </button>
  </div>
</template>

<style scoped>
.bar-ledger {
  container: bar-ledger / inline-size;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
}

.bar-ledger h3 {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--mm-text-muted);
}

.bar-ledger ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.bar-ledger-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  gap: var(--space-1) var(--space-2);
  padding: var(--space-1) var(--space-2);
  border: 1px solid transparent;
  border-radius: var(--radius-control);
  font-size: var(--text-sm);
  color: var(--mm-black);
  text-decoration: none;
  transition: none;
}

.bar-ledger-row--link:hover {
  border-color: var(--mm-border);
  background: var(--mm-beige);
}

.bar-ledger-label {
  overflow-wrap: anywhere;
}

.bar-ledger-number {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.bar-ledger-share {
  margin-left: var(--space-2);
  font-size: var(--text-xs);
  font-weight: 400;
  color: var(--mm-text-muted);
}

.bar-ledger-row--link:hover .bar-ledger-share {
  color: var(--mm-text-muted-on-beige);
}

.bar-ledger-bar {
  grid-column: 1 / -1;
  height: var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--mm-beige);
  overflow: hidden;
}

.bar-ledger-row--link:hover .bar-ledger-bar {
  background: var(--mm-border);
}

.bar-ledger-bar > span {
  display: block;
  height: 100%;
  border-radius: var(--radius-pill);
  background: var(--mm-green);
}

.bar-ledger-fold {
  align-self: flex-start;
}

@container bar-ledger (width > 32rem) {
  .bar-ledger ul {
    display: grid;
    grid-template-columns: fit-content(40%) minmax(0, 1fr) auto;
    gap: var(--space-1) var(--space-3);
  }

  .bar-ledger li,
  .bar-ledger-row {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    column-gap: var(--space-3);
  }

  .bar-ledger-row {
    align-items: center;
  }

  .bar-ledger-bar {
    grid-row: 1;
    grid-column: 2;
  }

  .bar-ledger-count {
    grid-row: 1;
    grid-column: 3;
    white-space: nowrap;
    text-align: right;
  }
}

.bar-ledger-none {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}
</style>
