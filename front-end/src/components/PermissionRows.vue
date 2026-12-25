<script setup lang="ts">
import { computed } from 'vue';
import { MarketRole, type PermissionTableRow } from '@/assets/types/datatypes';
import { openInsteadOfStepping } from '@/utils/openInsteadOfStepping';
import {
  WHO_MAY_CHOICES,
  groupedRows,
  selfPromotionNote,
  whoMayLabel,
} from '@/utils/permissionTable';

const props = defineProps<{
  table: PermissionTableRow[];
  editable: boolean;
  sourceOf: (row: PermissionTableRow) => string;
  testid: string;
}>();

const emit = defineEmits<{
  ask: [row: PermissionTableRow, role: MarketRole, select: HTMLSelectElement];
}>();

const groups = computed(() => groupedRows(props.table));

function chose(row: PermissionTableRow, select: HTMLSelectElement) {
  const role = select.value as MarketRole;
  if (role !== row.role) emit('ask', row, role, select);
}
</script>

<template>
  <div
    v-for="{ group, rows } in groups"
    :key="group"
    class="group"
    :data-testid="`${testid}-group`"
  >
    <h3 class="subheading" :data-testid="`${testid}-group-title`">{{ group }}</h3>
    <ul class="rows">
      <li v-for="row in rows" :key="row.id" class="row" :data-testid="`${testid}-row-${row.id}`">
        <div class="text">
          <span :id="`${testid}-${row.id}`" class="label" :data-testid="`${testid}-label`">
            {{ row.label }}
          </span>
          <span class="caption" :data-testid="`${testid}-source`">
            {{ row.fixed ? 'Always' : sourceOf(row) }}
          </span>
          <span v-if="selfPromotionNote(row.id)" class="caption">
            {{ selfPromotionNote(row.id) }}
          </span>
        </div>
        <select
          v-if="editable && !row.fixed"
          :id="`${testid}-select-${row.id}`"
          :value="row.role"
          :name="row.id"
          :aria-labelledby="`${testid}-${row.id}`"
          class="field field--select select"
          :data-testid="`${testid}-select`"
          @keydown="openInsteadOfStepping"
          @change="chose(row, $event.target as HTMLSelectElement)"
        >
          <option v-for="role in WHO_MAY_CHOICES" :key="role" :value="role">
            {{ whoMayLabel(role) }}
          </option>
        </select>
        <span v-else class="chip chip--neutral" :data-testid="`${testid}-role`">
          {{ whoMayLabel(row.role) }}
        </span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.subheading {
  margin: var(--space-4) 0 var(--space-1);
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--mm-black);
}

.group:first-child .subheading {
  margin-top: 0;
}

.group + .group .subheading {
  margin-top: var(--space-6);
}

.rows {
  list-style: none;
  margin: 0;
  padding: 0;
}

.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  padding: var(--space-2) 0;
  border-bottom: 1px solid var(--mm-border);
}

.text {
  flex: 1 1 16rem;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-hairline);
}

.label {
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.caption {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  overflow-wrap: anywhere;
}

.select {
  width: auto;
  flex: 0 0 auto;
}
</style>
