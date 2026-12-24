<script setup lang="ts">
import { computed, ref } from 'vue';
import PagedList from '@/components/PagedList.vue';
import { type PermissionTableRow } from '@/assets/types/datatypes';
import { changeLines, type PermissionHistoryEntry } from '@/utils/permissionTable';
import { getFormattedTimestamp } from '@/utils/utils';

const props = defineProps<{
  entries: PermissionHistoryEntry[];
  table: PermissionTableRow[];
  error: string;
  testid: string;
}>();

const PAGE = 25;
const shown = ref(PAGE);

const changes = computed(() =>
  props.entries
    .slice(0, shown.value)
    .map((entry) => ({ entry, ...changeLines(entry, props.table) })),
);
</script>

<template>
  <h3 class="subheading">Changes</h3>
  <p v-if="error" class="error">{{ error }}</p>
  <p v-else-if="!changes.length" class="hint">No changes yet.</p>
  <PagedList
    v-else
    :has-more="entries.length > shown"
    label="Changes"
    :testid="`${testid}-changes`"
    @more="shown += PAGE"
  >
    <ol class="rows" :data-testid="`${testid}-changes`">
      <li
        v-for="{ entry, title, rows } in changes"
        :key="entry.id"
        class="change"
        :data-testid="`${testid}-change`"
      >
        <span class="label change-title">{{ title }}</span>
        <span v-for="line in rows" :key="line" class="change-line">{{ line }}</span>
        <span class="caption">{{ entry.actor }}, {{ getFormattedTimestamp(entry.at) }}</span>
      </li>
    </ol>
  </PagedList>
</template>

<style scoped>
.subheading {
  margin: var(--space-4) 0 var(--space-2);
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--mm-black);
}

.hint {
  margin: 0;
  color: var(--mm-text-muted);
  font-size: var(--text-xs);
}

.error {
  margin: 0;
  color: var(--mm-red);
  font-size: var(--text-xs);
}

.rows {
  list-style: none;
  margin: 0;
  padding: 0;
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

.change {
  display: flex;
  flex-direction: column;
  gap: var(--space-hairline);
  padding: var(--space-2) 0;
  border-bottom: 1px solid var(--mm-border);
}

.change:last-child {
  border-bottom: 0;
}

.change-title {
  font-weight: 600;
}

.change-line {
  font-size: var(--text-sm);
  color: var(--mm-black);
}
</style>
