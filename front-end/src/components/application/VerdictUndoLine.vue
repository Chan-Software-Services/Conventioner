<script setup lang="ts">
defineProps<{
  line: string;
  refusal: string;
  busy: boolean;
  shortcut?: string;
  testid: string;
}>();

defineEmits<{ undo: [] }>();
</script>

<template>
  <p class="undo-line" role="status" :data-testid="testid">
    <span class="undo-words">{{ line }}</span>
    <span v-if="refusal" class="undo-refusal" :data-testid="`${testid}-refusal`">{{
      refusal
    }}</span>
    <button
      v-else
      type="button"
      class="btn btn--secondary btn--compact"
      :disabled="busy"
      :data-testid="`${testid}-button`"
      @click="$emit('undo')"
    >
      Undo<kbd v-if="shortcut">{{ shortcut }}</kbd>
    </button>
  </p>
</template>

<style scoped>
.undo-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-3);
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-blue);
  border-radius: var(--radius-control);
  background: var(--mm-chip-informational);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.undo-words {
  flex: 1 1 12rem;
  overflow-wrap: anywhere;
}

.undo-refusal {
  flex: 1 1 100%;
}

kbd {
  font-family: var(--font-code);
  font-size: var(--text-xs);
  border: 1px solid color-mix(in srgb, currentColor 60%, transparent);
  border-radius: var(--radius-control);
  padding: 0 var(--space-1);
  margin-left: var(--space-1);
}
</style>
