<script setup lang="ts">
export interface FilterToggle {
  id: string;
  label: string;
  count?: number;
}

const props = defineProps<
  {
    options: FilterToggle[];
    label: string;
    testid: string;
  } & (
    | {
        multiple?: false;
        modelValue: string;
        rest?: string;
      }
    | { multiple: true; modelValue: string[]; rest?: never }
  )
>();

const emit = defineEmits<{ 'update:modelValue': [value: string | string[]] }>();

function isPressed(id: string): boolean {
  return props.multiple ? props.modelValue.includes(id) : props.modelValue === id;
}

function wordsOf({ label, count }: FilterToggle): string {
  return count === undefined ? label : `${label} ${count}`;
}

function press(id: string): void {
  if (props.multiple) {
    const chosen = new Set(props.modelValue);
    if (!chosen.delete(id)) chosen.add(id);
    emit(
      'update:modelValue',
      props.options.map((option) => option.id).filter((optionId) => chosen.has(optionId)),
    );
  } else {
    const next = props.modelValue === id ? (props.rest ?? '') : id;
    if (next !== props.modelValue) emit('update:modelValue', next);
  }
}
</script>

<template>
  <div class="filter-toggles" role="group" :aria-label="label" :data-testid="testid">
    <button
      v-for="option in options"
      :key="option.id"
      type="button"
      class="btn btn--secondary btn--compact filter-toggles__toggle"
      :aria-pressed="isPressed(option.id)"
      :data-words="wordsOf(option)"
      :data-testid="`${testid}-${option.id}`"
      @click="press(option.id)"
    >
      <span class="filter-toggles__words" :data-testid="`${testid}-words`"
        >{{ option.label }}
        <span v-if="option.count !== undefined" class="filter-toggles__count">{{
          option.count
        }}</span></span
      >
    </button>
  </div>
</template>

<style scoped>
.filter-toggles {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  min-width: 0;
}

.filter-toggles__toggle {
  height: auto;
  min-height: var(--control-height-compact);
  min-width: var(--target-min);
  max-width: 100%;
  padding-block: var(--space-1);
  white-space: normal;
  overflow-wrap: anywhere;
}

.filter-toggles__words,
.filter-toggles__count {
  font-weight: inherit;
}

.filter-toggles__count {
  font-variant-numeric: tabular-nums;
  color: var(--mm-text-muted);
}

.filter-toggles__toggle[aria-pressed='true'] .filter-toggles__count {
  color: inherit;
}
</style>
