<script setup lang="ts">
import { nextTick, ref } from 'vue';
import IconExpandDown from '@/components/icons/IconExpandDown.vue';
import IconExpandUp from '@/components/icons/IconExpandUp.vue';

defineProps<{
  itemLabel: string;
  first: boolean;
  last: boolean;
  upTestid: string;
  downTestid: string;
}>();

const emit = defineEmits<{ move: [by: -1 | 1] }>();

const up = ref<HTMLButtonElement | null>(null);
const down = ref<HTMLButtonElement | null>(null);

async function move(by: -1 | 1): Promise<void> {
  emit('move', by);
  await nextTick();
  const [same, other] = by < 0 ? [up.value, down.value] : [down.value, up.value];
  (same && !same.disabled ? same : other)?.focus();
}
</script>

<template>
  <button
    ref="up"
    type="button"
    class="move-button"
    :aria-label="`Move ${itemLabel} up`"
    :disabled="first"
    :data-testid="upTestid"
    @click="move(-1)"
  >
    <IconExpandUp aria-hidden="true" />
  </button>
  <button
    ref="down"
    type="button"
    class="move-button"
    :aria-label="`Move ${itemLabel} down`"
    :disabled="last"
    :data-testid="downTestid"
    @click="move(1)"
  >
    <IconExpandDown aria-hidden="true" />
  </button>
</template>

<style scoped>
.move-button {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-width: var(--target-min);
  min-height: var(--target-min);
  padding: var(--space-hairline);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
  color: var(--mm-black);
  cursor: pointer;
}

.move-button svg {
  width: var(--space-4);
  height: var(--space-4);
}

.move-button:hover:not(:disabled) {
  border-color: var(--mark);
  color: var(--mark);
}

.move-button:disabled {
  background: var(--mm-beige);
  color: var(--mm-text-muted-on-beige);
  cursor: not-allowed;
}
</style>
