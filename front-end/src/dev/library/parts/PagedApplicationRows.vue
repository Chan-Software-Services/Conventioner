<script setup lang="ts">
import IconExpandDown from '@/components/icons/IconExpandDown.vue';
import type { LibraryFixture } from '../fixture';

defineProps<{ applications: readonly LibraryFixture['applications'][number][] }>();
</script>

<template>
  <ul class="paged-rows">
    <li v-for="application in applications" :key="application.id">
      <details class="paged-row" data-testid="library-paged-row">
        <summary class="paged-row__heading">
          <IconExpandDown class="disclosure-caret paged-row__caret" aria-hidden="true" />
          <span class="paged-row__who">
            <span class="paged-row__name">{{ application.name }}</span>
            <span class="paged-row__email">{{ application.email }}</span>
          </span>
        </summary>
        <p class="paged-row__body">{{ application.business }} · {{ application.sells }}</p>
      </details>
    </li>
  </ul>
</template>

<style scoped>
.paged-rows {
  margin: 0;
  padding: 0;
  list-style: none;
}

.paged-rows li + li {
  border-top: 1px solid var(--mm-border);
}

.paged-row__heading {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-min);
  padding: var(--space-1) 0;
  cursor: pointer;
}

.paged-row__heading:hover {
  background: var(--mm-beige);
}

.paged-row__caret {
  color: var(--mm-text-muted-on-beige);
}

.paged-row__who {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.paged-row__name {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.paged-row__email {
  font-size: var(--text-xs);
  color: var(--mm-text-muted-on-beige);
  overflow-wrap: anywhere;
}

.paged-row__body {
  margin: 0;
  padding: 0 0 var(--space-2) calc(var(--space-4) + var(--space-2));
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}
</style>
