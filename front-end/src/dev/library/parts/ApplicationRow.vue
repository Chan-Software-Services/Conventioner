<script setup lang="ts">
import EmailAddress from '@/components/EmailAddress.vue';
import type { AddressPart } from '@/utils/addressParts';
import { statusChip, statusLabel } from '@/utils/verdicts';
import type { LibraryFixture } from '../fixture';

defineProps<{
  application: LibraryFixture['applications'][number];
  reviewer: AddressPart[];
  ticked: boolean;
}>();

defineEmits<{ open: []; tick: [on: boolean] }>();
</script>

<template>
  <div class="application-row">
    <label class="application-row__tick">
      <input
        type="checkbox"
        :checked="ticked"
        :aria-label="`Select ${application.email}`"
        data-testid="library-application-tick"
        @change="$emit('tick', ($event.target as HTMLInputElement).checked)"
      />
    </label>
    <button
      type="button"
      class="application-row__open"
      data-testid="library-application-row"
      @click="$emit('open')"
    >
      <span class="application-row__who">
        <span class="application-row__name" data-testid="library-application-name">{{
          application.name
        }}</span>
        <span class="application-row__meta">{{ application.email }}</span>
      </span>
      <span class="application-row__leading"
        >{{ application.business }} · {{ application.sells }}</span
      >
      <span class="application-row__state">
        <span :class="statusChip(application.status)" data-testid="library-application-status">
          {{ statusLabel(application.status) }}
        </span>
        <span class="application-row__meta"><EmailAddress :words="reviewer" /></span>
      </span>
    </button>
  </div>
</template>

<style scoped>
.application-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.application-row__tick {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: var(--target-min);
}

.application-row__open {
  display: grid;
  grid-template-columns: minmax(0, max(14rem, 33%)) minmax(8rem, 1fr) minmax(min(22rem, 40%), 1fr);
  align-items: center;
  gap: var(--space-3);
  width: 100%;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
  text-align: left;
  cursor: pointer;
}

.application-row__open:hover {
  border-color: var(--mark);
}

.application-row__who {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.application-row__name {
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.application-row__meta {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  overflow-wrap: anywhere;
}

.application-row__leading {
  overflow: hidden;
  font-size: var(--text-sm);
  color: var(--mm-black);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.application-row__state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
}

@media (width <= 640px) {
  .application-row__open {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-1);
  }

  .application-row__tick {
    min-width: var(--target-min);
  }
}
</style>
