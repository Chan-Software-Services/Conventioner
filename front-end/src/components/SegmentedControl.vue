<script setup lang="ts">
export interface SegmentedOption {
  id: string;
  label: string;
}

const props = defineProps<{
  options: readonly SegmentedOption[];
  modelValue: string;
  label: string;
  testid: string;
  describedBy?: string;
  wrapsOnAPhone?: boolean;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

function press(id: string): void {
  if (id !== props.modelValue) emit('update:modelValue', id);
}
</script>

<template>
  <div
    class="segmented"
    :class="{ 'segmented--wraps': wrapsOnAPhone }"
    role="group"
    :aria-label="label"
    :aria-describedby="describedBy"
    :data-testid="testid"
  >
    <button
      v-for="option in options"
      :key="option.id"
      type="button"
      class="btn btn--secondary btn--compact segmented__option"
      :aria-pressed="option.id === modelValue"
      :data-words="option.label"
      :data-testid="`${testid}-${option.id}`"
      @click="press(option.id)"
    >
      {{ option.label }}
    </button>
  </div>
</template>

<style scoped>
.segmented {
  display: flex;
  min-width: 0;
}

.segmented__option {
  min-width: var(--target-min);
  border-radius: 0;
  white-space: nowrap;
}

.segmented__option + .segmented__option {
  border-inline-start-width: 0;
}

.segmented__option:first-child {
  border-start-start-radius: var(--radius-control);
  border-end-start-radius: var(--radius-control);
}

.segmented__option:last-child {
  border-start-end-radius: var(--radius-control);
  border-end-end-radius: var(--radius-control);
}

.segmented__option:has(+ [aria-pressed='true']) {
  border-inline-end-color: var(--mark);
}

@media (width <= 640px) {
  .segmented--wraps {
    flex-wrap: wrap;
    gap: var(--space-1);
  }

  .segmented--wraps .segmented__option {
    border-width: 1px;
    border-radius: var(--radius-control);
  }

  .segmented--wraps .segmented__option:has(+ [aria-pressed='true']) {
    border-inline-end-color: var(--mm-border);
  }
}
</style>
