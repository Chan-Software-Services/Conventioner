<script setup lang="ts" generic="T">
import draggable from 'vuedraggable';
import IconClickDrag from '@/components/icons/IconClickDrag.vue';
import MoveButtons from '@/components/MoveButtons.vue';

const props = defineProps<{
  modelValue: T[];
  itemKey: (item: T) => string;
  itemLabel: (item: T) => string;
  label: string;
  testid: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [value: T[]] }>();

defineSlots<{ row?: (scope: { item: T; index: number }) => unknown }>();

function move(index: number, by: -1 | 1): void {
  const next = props.modelValue.slice();
  const [item] = next.splice(index, 1);
  next.splice(index + by, 0, item!);
  emit('update:modelValue', next);
}
</script>

<template>
  <div class="ordered-list-box">
    <draggable
      :model-value="modelValue"
      :item-key="itemKey"
      tag="ol"
      class="ordered-list"
      handle=".drag-handle"
      :animation="150"
      :aria-label="label"
      :data-testid="testid"
      @update:model-value="emit('update:modelValue', $event)"
    >
      <template #item="{ element, index }">
        <li class="ordered-list__row" :data-testid="`${testid}-row`">
          <span
            class="drag-handle ordered-list__handle"
            aria-hidden="true"
            :data-testid="`${testid}-handle`"
            ><IconClickDrag class="drag-handle__icon"
          /></span>
          <span class="ordered-list__words">
            <slot name="row" :item="element" :index="index">{{ itemLabel(element) }}</slot>
          </span>
          <MoveButtons
            :item-label="itemLabel(element)"
            :first="index === 0"
            :last="index === modelValue.length - 1"
            :up-testid="`${testid}-up-${itemKey(element)}`"
            :down-testid="`${testid}-down-${itemKey(element)}`"
            @move="(by) => move(index, by)"
          />
        </li>
      </template>
    </draggable>
  </div>
</template>

<style scoped>
.ordered-list-box {
  width: 100%;
  min-width: 0;
}

.ordered-list {
  display: flex;
  flex-direction: column;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
}

.ordered-list:empty {
  display: none;
}

.ordered-list__row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  padding: var(--space-1) var(--space-2);
  background: var(--mm-white);
}

.ordered-list__row + .ordered-list__row {
  border-top: 1px solid var(--mm-border);
}

.ordered-list__row:first-child {
  border-top-left-radius: inherit;
  border-top-right-radius: inherit;
}

.ordered-list__row:last-child {
  border-bottom-left-radius: inherit;
  border-bottom-right-radius: inherit;
}

.ordered-list__handle {
  flex: none;
  align-self: stretch;
}

.ordered-list__words {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: var(--text-sm);
  color: var(--mm-black);
}
</style>
