<script setup lang="ts">
defineProps<{ testid: string }>();
</script>

<template>
  <div class="tool-row" :data-testid="testid">
    <div class="tool-row__start"><slot /></div>
    <div v-if="$slots.end" class="tool-row__end"><slot name="end" /></div>
  </div>
</template>

<style scoped>
.tool-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  padding: var(--space-3) var(--space-6);
  border-block-end: 1px solid var(--mm-border);
  background: var(--mm-white);
}

.tool-row__start {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  min-width: 0;
}

.tool-row__end {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: var(--space-3);
  margin-inline-start: auto;
}

@media (width <= 640px) {
  .tool-row {
    padding-inline: var(--space-4);
  }

  .tool-row__end {
    flex-basis: 100%;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin-inline-start: 0;
  }
}
</style>
