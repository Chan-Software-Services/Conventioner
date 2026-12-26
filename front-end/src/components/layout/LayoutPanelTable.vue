<script setup lang="ts">
import { computed } from 'vue';
import type { FloorplanTable, TableTypeObject } from '@/assets/types/datatypes';
import { tableCode, type LayoutSection } from './layoutDrawing';
import { sizeInWords } from './layoutTypes';

const props = defineProps<{
  table: FloorplanTable | null;
  sections: readonly LayoutSection[];
  tableTypes: readonly TableTypeObject[];
  phone: boolean;
}>();

const section = computed(() => {
  const id = props.table?.id;
  return props.sections.find(({ tables }) => tables.some((one) => one.id === id))?.section ?? null;
});

const title = computed(() =>
  props.table ? (tableCode(props.table, section.value) ?? 'Table in no section') : '',
);

const tier = computed(() =>
  section.value ? (section.value.tier ? `${section.value.tier.name} tier` : 'No tier') : null,
);

const type = computed(
  () => props.tableTypes.find((one) => one.id === props.table?.tableTypeId) ?? null,
);
</script>

<template>
  <section class="layout-table-read" data-testid="layout-panel-table">
    <template v-if="table">
      <h2 class="layout-table-read-title" data-testid="layout-table-read-title">{{ title }}</h2>
      <p v-if="tier || type" class="layout-table-read-facts" data-testid="layout-table-read-facts">
        <template v-if="tier">{{ tier }}</template>
        <template v-if="tier && type"> · </template>
        <template v-if="type">
          {{ type.name }} <span class="layout-table-read-size">({{ sizeInWords(type) }})</span>
        </template>
      </p>
    </template>
    <p v-else class="layout-table-read-facts" data-testid="layout-table-read-empty">
      <template v-if="phone">Tap a table to read it.</template>
      <template v-else>Press a table, or move to it with the arrow keys, to read it.</template>
    </p>
  </section>
</template>

<style scoped>
.layout-table-read-title {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 600;
}

.layout-table-read-size {
  white-space: nowrap;
}

.layout-table-read-facts {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}
</style>
