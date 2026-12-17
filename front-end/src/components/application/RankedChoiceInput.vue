<script setup lang="ts">
/**
 * An ordered preference list the applicant ranks with explicit up/down controls.
 *
 * Buttons rather than drag on purpose: drag-to-reorder is invisible affordance on a phone and
 * undrivable in tests, while "1 is your first choice" plus arrows is self-explaining. The list
 * always contains every offered option (rankings are total - see essentialFields.ts), so the
 * applicant's only job is ordering, never remembering what exists.
 *
 * `disabled` takes the arrows away, as the organizer's preview does, and keeps the applicant's
 * look; `locked` draws the list in the locked look too, for an answer Update info shows read-only.
 */
const props = withDefaults(
  defineProps<{
    modelValue: string[];
    testid: string;
    disabled?: boolean;
    /** Drawn in the `.field` primitive's one disabled state, as a locked answer in Update info. */
    locked?: boolean;
  }>(),
  { disabled: false, locked: false },
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string[]): void;
}>();

function move(index: number, delta: number) {
  if (props.disabled) return;
  const target = index + delta;
  if (target < 0 || target >= props.modelValue.length) return;
  const next = [...props.modelValue];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  emit('update:modelValue', next);
}
</script>

<template>
  <ol class="ranked-list" :data-testid="testid">
    <li
      v-for="(option, index) in modelValue"
      :key="option"
      class="ranked-item"
      :class="{ locked }"
      :data-testid="`${testid}-item-${index}`"
    >
      <span class="ranked-position" aria-hidden="true">{{ index + 1 }}</span>
      <span class="ranked-name" :data-testid="`${testid}-name-${index}`">{{ option }}</span>
      <span v-if="index === 0" class="ranked-first-badge">1st choice</span>
      <span v-if="!disabled" class="ranked-controls">
        <button
          type="button"
          class="ranked-btn"
          :disabled="index === 0"
          :aria-label="`Move ${option} up to rank ${Math.max(index, 1)}`"
          :data-testid="`${testid}-up-${index}`"
          @click="move(index, -1)"
        >
          &#9650;
        </button>
        <button
          type="button"
          class="ranked-btn"
          :disabled="index === modelValue.length - 1"
          :aria-label="`Move ${option} down to rank ${Math.min(index + 2, modelValue.length)}`"
          :data-testid="`${testid}-down-${index}`"
          @click="move(index, 1)"
        >
          &#9660;
        </button>
      </span>
    </li>
  </ol>
</template>

<style scoped>
.ranked-list {
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
}

.ranked-item {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
}

.ranked-position {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--mm-green);
  color: var(--mm-white);
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--font-display);
  font-size: var(--text-xs);
}

.ranked-name {
  flex: 1;
  min-width: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.ranked-first-badge {
  font-size: var(--text-xs);
  color: var(--mm-green);
  border: 1px solid var(--mm-green);
  border-radius: var(--radius-card);
  padding: var(--space-hairline) var(--space-2);
  white-space: nowrap;
}

/*
 * A locked ranking reads as the `.field` primitive's one disabled state, as every locked answer in
 * Update info does: beige, muted, not taken, its rank and first choice in a line, not the green.
 */
.ranked-item.locked {
  background: var(--mm-beige);
  cursor: not-allowed;
}

.ranked-item.locked .ranked-name {
  color: var(--mm-text-muted-on-beige);
}

.ranked-item.locked .ranked-position,
.ranked-item.locked .ranked-first-badge {
  background: none;
  border: 1px solid var(--mm-border);
  color: var(--mm-text-muted-on-beige);
}

.ranked-controls {
  display: flex;
  flex-direction: row;
  gap: var(--space-1);
}

.ranked-btn {
  width: 30px;
  height: 30px;
  min-width: var(--target-min);
  min-height: var(--target-min);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
  color: var(--mm-black);
  font-size: var(--text-xs);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.ranked-btn:hover:not(:disabled) {
  border-color: var(--mm-green);
  color: var(--mm-green);
}

.ranked-btn:disabled {
  /* The primitives' one disabled state (`.btn:disabled`): readable, never dimmed by opacity. */
  background: var(--mm-beige);
  color: var(--mm-text-muted-on-beige);
  border-color: var(--mm-border);
  cursor: not-allowed;
}
</style>
