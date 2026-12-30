<script setup lang="ts">
import type { SummaryFact } from '@/utils/summary';
import EmailAddress from './EmailAddress.vue';

defineProps<{
  facts: SummaryFact[];
  selectable?: boolean;
}>();

defineEmits<{ select: [] }>();
</script>

<template>
  <div
    class="summary-card"
    :class="{ 'summary-card--selectable': selectable }"
    @click="selectable && $emit('select')"
  >
    <div class="summary-card-body">
      <div class="summary-card-name">
        <slot name="name" />
        <slot name="badge" />
      </div>

      <dl class="summary-card-facts">
        <template v-for="fact in facts" :key="fact.label">
          <dt>{{ fact.label }}</dt>
          <dd :class="{ 'fact-missing': fact.missing }">
            <EmailAddress :words="fact.value" />
          </dd>
        </template>
      </dl>

      <div class="summary-card-actions" @click.stop>
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.summary-card {
  width: 100%;
  padding: var(--space-4) var(--space-6);
  border: 1.5px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-white);
  box-shadow: var(--shadow-card);
  container-type: inline-size;
}

.summary-card-body {
  display: grid;
  grid-template-columns: minmax(200px, 28rem) minmax(22rem, 1fr) auto;
  align-items: center;
  gap: var(--space-6);
}

@container (width < 45rem) {
  .summary-card-body {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-3);
  }

  .summary-card-actions:empty {
    display: none;
  }
}

.summary-card--selectable {
  cursor: pointer;
  transition:
    border-color 0.15s ease-in-out,
    box-shadow 0.15s ease-in-out;
}

.summary-card--selectable:hover {
  border-color: var(--mark);
  box-shadow: var(--shadow-card);
}

.summary-card--selectable:has(.summary-card-name :focus-visible) {
  outline: var(--focus-border-width) solid var(--focus-border);
  outline-offset: var(--focus-border-offset);
}

.summary-card-name {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  min-width: 0;
}

.summary-card-name :slotted(h2) {
  margin: 0;
  min-width: 0;
  color: var(--mm-black);
  font-size: var(--text-lg);
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.summary-card-name :slotted(.summary-card-open) {
  display: block;
  max-width: 100%;
  min-height: var(--target-min);
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  outline: none;
}

.summary-card-name :slotted(.summary-card-open:focus-visible) {
  outline: none;
}

.summary-card-facts {
  margin: 0;
  display: grid;
  grid-template-columns: 7.5rem minmax(0, 1fr);
  gap: var(--space-2) var(--space-3);
  align-items: baseline;
}

.summary-card-facts dt {
  font-weight: 400;
  color: var(--mm-text-muted);
  font-size: var(--text-xs);
}

.summary-card-facts dd {
  font-variant-numeric: tabular-nums;
  margin: 0;
  color: var(--mm-black);
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}

.fact-missing {
  color: var(--mm-text-yellow);
}

.summary-card-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
</style>
