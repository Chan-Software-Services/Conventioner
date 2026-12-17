<script setup lang="ts">
import { toRef } from 'vue';
import { useUpdatedWords } from '@/utils/useUpdatedWords';

const props = withDefaults(
  defineProps<{
    /** When the list was last read from the server, in milliseconds, or null before the first. */
    readAt: number | null;
    refreshing: boolean;
    /** Why the last refresh failed, in one line; empty when it did not. */
    failed: string;
    testid: string;
    /** `false` draws no time, only Refresh and a failed refresh, for a screen that says it elsewhere. */
    showTime?: boolean;
  }>(),
  { showTime: true },
);
const emit = defineEmits<{ refresh: [] }>();

const words = useUpdatedWords(toRef(props, 'readAt'));
</script>

<template>
  <div class="freshness">
    <span v-if="showTime && words" class="freshness-time" :data-testid="`${testid}-updated`">{{
      words
    }}</span>
    <span
      v-if="failed"
      class="freshness-error"
      role="alert"
      :data-testid="`${testid}-refresh-error`"
    >
      {{ failed }}
    </span>
    <button
      type="button"
      class="btn btn--secondary btn--compact"
      :disabled="refreshing"
      :data-testid="`${testid}-refresh`"
      @click="emit('refresh')"
    >
      Refresh
    </button>
  </div>
</template>

<style scoped>
.freshness {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.freshness-time {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.freshness-error {
  font-size: var(--text-xs);
  color: var(--mm-red);
}
</style>
