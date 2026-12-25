<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import type { Market, PreconditionResult } from '@/assets/types/datatypes';
import { blockerLink } from '@/utils/blockerLink';
import { isHere } from '@/utils/market';

const props = withDefaults(
  defineProps<{
    blockers: PreconditionResult[];
    market: Pick<Market, 'id' | 'actionRefusals'>;
    heading?: string;
  }>(),
  { heading: 'Cannot proceed:' },
);

const route = useRoute();

const rows = computed(() =>
  props.blockers.map((blocker) => {
    const link = blockerLink(props.market, blocker);
    return {
      blocker,
      fixLink: link && !isHere(link, route) ? link : null,
    };
  }),
);
</script>

<template>
  <div v-if="blockers.length" class="blocker-panel">
    <p class="blocker-heading" data-testid="blocker-heading">{{ heading }}</p>
    <ul class="blocker-list">
      <li v-for="row in rows" :key="row.blocker.id" class="blocker-item" data-testid="blocker-item">
        <span class="blocker-message">{{ row.blocker.message }}</span>
        <router-link
          v-if="row.fixLink"
          :to="row.fixLink"
          class="blocker-link"
          data-testid="blocker-resolution-link"
        >
          {{ row.blocker.resolutionLabel }}
        </router-link>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.blocker-panel {
  padding: var(--space-4);
  border-radius: var(--radius-control);
  background: var(--mm-chip-destructive);
  border: 1px solid color-mix(in srgb, var(--mm-red) 14%, transparent);
}

.blocker-heading {
  margin: 0 0 var(--space-2) 0;
  font-weight: 600;
  color: var(--mm-text-red-on-tint);
}

.blocker-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.blocker-item {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  padding: var(--space-1) 0;
  color: var(--mm-text-red-on-tint);
}

.blocker-item + .blocker-item {
  border-top: 1px solid color-mix(in srgb, var(--mm-red) 14%, transparent);
}

.blocker-message {
  flex: 1;
}

.blocker-link {
  flex-shrink: 0;
  font-weight: 400;
  color: var(--mm-text-red-on-tint);
  text-decoration: underline;
}
</style>
