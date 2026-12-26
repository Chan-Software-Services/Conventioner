<script setup lang="ts">
import ScrollBox from '@/components/ScrollBox.vue';
import type { FillGridModel } from '@/utils/fillGrid';

defineProps<{
  title: string;
  grid: FillGridModel;
  testid: string;
}>();
</script>

<template>
  <div class="fill-grid" :data-testid="`${testid}-card`">
    <p class="fill-grid-title" aria-hidden="true">{{ title }}</p>
    <ScrollBox axis="x" :label="title" :testid="`${testid}-scroller`">
      <table class="fill-grid-table">
        <caption class="visually-hidden">
          {{
            title
          }}
        </caption>
        <thead>
          <tr>
            <th scope="col" class="fill-grid-section">Section</th>
            <th v-for="column in grid.columns" :key="column.key" scope="col" class="fill-grid-day">
              {{ column.label }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in grid.rows"
            :key="row.key"
            :data-testid="`${testid}-row`"
            :data-key="row.key"
          >
            <th scope="row" class="fill-grid-section">
              <span class="fill-grid-name">{{ row.label }}</span><template v-if="row.tier"
                ><span class="visually-hidden">, </span
                ><span class="fill-grid-tier">{{ row.tier }}</span></template
              >
            </th>
            <td
              v-for="cell in row.cells"
              :key="cell.key"
              class="fill-grid-cell"
              :class="`fill-grid-cell--${cell.step}`"
              :data-step="cell.step"
              :data-testid="`${testid}-cell`"
            >
              <span aria-hidden="true" :data-testid="`${testid}-figures`">{{
                cell.figures
              }}</span><span class="visually-hidden">{{ cell.words }}</span>
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr :data-testid="`${testid}-total`">
            <th scope="row" class="fill-grid-section">{{ grid.total.label }}</th>
            <td
              v-for="cell in grid.total.cells"
              :key="cell.key"
              class="fill-grid-cell"
              :class="`fill-grid-cell--${cell.step}`"
              :data-step="cell.step"
            >
              <span aria-hidden="true" :data-testid="`${testid}-figures`">{{
                cell.figures
              }}</span><span class="visually-hidden">{{ cell.words }}</span>
            </td>
          </tr>
        </tfoot>
      </table>
    </ScrollBox>
  </div>
</template>

<style scoped>
.fill-grid {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  width: fit-content;
  min-width: 0;
  max-width: 100%;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-white);
}

.fill-grid-title {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--mm-text-muted);
}

.fill-grid-table {
  min-width: 100%;
  border-collapse: separate;
  border-spacing: var(--space-hairline);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.fill-grid-table th {
  font-weight: 600;
}

.fill-grid-day {
  padding: 0 var(--space-2) var(--space-1);
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  text-align: center;
}

.fill-grid-section {
  position: sticky;
  left: var(--space-hairline);
  z-index: 1;
  min-width: 7rem;
  text-align: left;
  padding: var(--space-1) var(--space-3) var(--space-1) 0;
  background: var(--mm-white);
  /* stylelint-disable declaration-property-value-allowed-list -- a ground over the border spacing at each side, not elevation: the cells scroll under it unseen; a block, as the rule reports on the value's own lines, which Prettier puts one shadow to a line */
  box-shadow:
    calc(-1 * var(--space-hairline)) 0 0 var(--mm-white),
    var(--space-hairline) 0 0 var(--mm-white);
  /* stylelint-enable declaration-property-value-allowed-list */
}

thead .fill-grid-section {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  vertical-align: bottom;
}

.fill-grid-name {
  display: block;
}

.fill-grid-tier {
  display: block;
  font-size: var(--text-xs);
  font-weight: 400;
  color: var(--mm-text-muted);
}

.fill-grid-cell {
  min-width: 4rem;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-control);
  text-align: center;
  white-space: nowrap;
}

.fill-grid-cell--none {
  outline: 1px solid var(--mm-border);
  outline-offset: -1px;
}

.fill-grid-cell--third {
  background: var(--mm-fill-third);
}

.fill-grid-cell--two-thirds {
  background: var(--mm-fill-two-thirds);
}

.fill-grid-cell--nearly {
  background: var(--mm-fill-nearly);
}

.fill-grid-cell--full {
  background: var(--mm-fill-full);
}

tfoot th,
tfoot td {
  font-weight: 600;
}
</style>
