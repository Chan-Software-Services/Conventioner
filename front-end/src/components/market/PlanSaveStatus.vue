<script setup lang="ts">
import type { AutosaveStatus } from '@/utils/useAutosave';

defineProps<{ status: AutosaveStatus; message: string }>();
defineEmits<{ retry: [] }>();

const SAVING = 'Saving…';
const SAVED = 'Plan saved';
const SAID_POLITELY: Partial<Record<AutosaveStatus, string>> = { saving: SAVING, saved: SAVED };
</script>

<template>
  <span class="visually-hidden" aria-live="polite" data-testid="market-setup-plan-said">{{
    SAID_POLITELY[status] ?? ''
  }}</span>
  <span v-if="status === 'saving'" class="plan-save-status" data-testid="market-setup-plan-saving">
    {{ SAVING }}
  </span>
  <span
    v-else-if="status === 'saved'"
    class="plan-save-status plan-save-status--saved"
    data-testid="market-setup-plan-saved"
  >
    {{ SAVED }}
  </span>
  <span v-else-if="status === 'failed'" class="plan-save-failed" role="alert">
    <span
      class="plan-save-status plan-save-status--failed"
      data-testid="market-setup-plan-save-error"
      >{{ message }}</span
    >
    <button
      type="button"
      class="btn btn--secondary btn--compact"
      data-testid="market-setup-plan-retry-button"
      @click="$emit('retry')"
    >
      Retry
    </button>
  </span>
  <span
    v-else-if="status === 'refused'"
    class="plan-save-status plan-save-status--refused"
    role="alert"
    data-testid="market-setup-plan-refused"
  >
    {{ message }}
  </span>
</template>

<style scoped>
.plan-save-status {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.plan-save-status--saved {
  color: var(--mm-green);
}

.plan-save-status--failed {
  color: var(--mm-red);
}

.plan-save-status--refused {
  color: var(--mm-red);
  text-align: right;
  max-width: 60ch;
  text-wrap: pretty;
}

.plan-save-failed {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: var(--space-3);
}
</style>
