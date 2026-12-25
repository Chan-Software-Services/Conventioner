<script setup lang="ts" generic="T">
import { useFold } from '@/utils/useFold';

const props = withDefaults(
  defineProps<{
    heading: string;
    items: readonly T[];
    itemKey: (item: T) => string;
    fold?: number;
    level?: 2 | 3 | 4 | 5 | 6;
    testid: string;
  }>(),
  { fold: 20, level: 3 },
);

const unfolded = defineModel<boolean>('unfolded', { default: false });

defineSlots<{ heading?(): unknown; row(scope: { item: T; index: number }): unknown }>();

const { button, list, rest, rowTabindex, shown, toggle } = useFold(
  () => props.items,
  () => props.fold,
  unfolded,
);
</script>

<template>
  <div class="row-group" :data-testid="testid">
    <component :is="`h${level}`" class="row-group__heading" :data-testid="`${testid}-heading`">
      <slot name="heading">{{ heading }}</slot>
    </component>
    <ul ref="list" class="row-group__rows">
      <li
        v-for="(item, index) in shown"
        :key="itemKey(item)"
        :tabindex="rowTabindex(index)"
        :data-testid="`${testid}-row`"
      >
        <slot name="row" :item="item" :index="index" />
      </li>
    </ul>
    <button
      v-if="rest"
      ref="button"
      type="button"
      class="btn btn--secondary row-group__fold"
      :data-testid="`${testid}-fold`"
      @click="toggle"
    >
      <template v-if="unfolded"
        >Show fewer<span class="visually-hidden"> in {{ heading }}</span></template
      >
      <template v-else>Show all {{ items.length }} in {{ heading }}</template>
    </button>
  </div>
</template>

<style scoped>
.row-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}

.row-group__heading {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-md);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.row-group__rows {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.row-group__fold {
  align-self: flex-start;
  height: auto;
  min-height: var(--control-height);
  max-width: 100%;
  padding-block: var(--space-1);
  overflow-wrap: anywhere;
  white-space: normal;
}
</style>
