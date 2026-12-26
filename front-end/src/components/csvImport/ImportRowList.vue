<script setup lang="ts">
import type { AnswerRow } from '@/utils/essentialFields';
import ApplicationAnswers from '@/components/application/ApplicationAnswers.vue';
import IconExpandDown from '@/components/icons/IconExpandDown.vue';

export interface ImportRow {
  row: number;
  email: string;
  name: string;
  leading: AnswerRow[];
  rest: AnswerRow[];
  reason?: string;
}

defineProps<{
  rows: ImportRow[];
  openFirst?: boolean;
  rowTestid: string;
}>();
</script>

<template>
  <div class="import-rows">
    <details
      v-for="(item, index) in rows"
      :key="item.row"
      class="import-row"
      data-list-row
      tabindex="-1"
      :open="openFirst && index === 0"
      :data-testid="rowTestid"
    >
      <summary class="import-row-heading">
        <IconExpandDown class="import-row-caret" aria-hidden="true" />
        <span class="import-row-who">
          <span class="import-row-name" data-testid="import-row-name">{{
            item.name || item.email
          }}</span>
          <span v-if="item.name" class="import-row-email" data-testid="import-row-email">{{
            item.email
          }}</span>
        </span>
        <span class="import-row-meta">
          <span v-if="item.reason" class="chip chip--destructive">Rejected</span>
          <span class="import-row-number" data-testid="import-row-number">Row {{ item.row }}</span>
        </span>
      </summary>
      <div class="import-row-body">
        <p v-if="item.reason" class="import-row-reason" data-testid="import-row-reason">
          <strong>Rejected automatically:</strong>{{ ' ' }}<span>{{ item.reason }}</span>
        </p>
        <ApplicationAnswers :leading="item.leading" :rest="item.rest" :testid="rowTestid" />
      </div>
    </details>
  </div>
</template>

<style scoped>
.import-rows {
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--mm-white);
}

.import-row + .import-row {
  border-top: 1px solid var(--mm-border);
}

.import-row-heading {
  list-style: none;
  display: grid;
  grid-template-columns: var(--space-4) minmax(0, 1fr) auto;
  gap: var(--space-3);
  align-items: center;
  padding: var(--space-3) var(--space-4);
  cursor: pointer;
}

.import-row:first-child > .import-row-heading {
  border-start-start-radius: var(--radius-card);
  border-start-end-radius: var(--radius-card);
}

.import-row:last-child:not([open]) > .import-row-heading {
  border-end-start-radius: var(--radius-card);
  border-end-end-radius: var(--radius-card);
}

.import-row-heading::-webkit-details-marker {
  display: none;
}

.import-row-heading:hover {
  background: var(--mm-beige);
}

.import-row-caret {
  width: var(--space-4);
  height: var(--space-4);
  color: var(--mm-text-muted-on-beige);
  transform: rotate(-90deg);
  transition: transform 0.12s ease;
}

.import-row[open] > .import-row-heading .import-row-caret {
  transform: none;
}

.import-row-who {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.import-row-name {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--mm-black);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.import-row-email {
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.import-row-meta {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.import-row-number {
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  color: var(--mm-text-muted-on-beige);
  white-space: nowrap;
}

.import-row-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-4) var(--space-4)
    calc(var(--space-4) + var(--space-4) + var(--space-3));
}

.import-row-reason {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-1) var(--space-2);
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-control);
  background: var(--mm-chip-destructive);
  color: var(--mm-text-red-on-tint);
  font-size: var(--text-xs);
}

@media (width <= 640px) {
  .import-row-body {
    padding-left: var(--space-4);
  }
}
</style>
