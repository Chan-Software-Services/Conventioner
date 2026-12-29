<script setup lang="ts">
import { nextTick, onUnmounted, ref, useId, watch } from 'vue';
import IconCheck from '@/components/icons/IconCheck.vue';
import { useEscapeToClose } from '@/utils/useEscapeToClose';

const props = defineProps<{
  label: string;
  items: readonly {
    id: string;
    label: string;
    checked?: boolean;
    disabled?: boolean;
  }[];
  testid: string;
  disabled?: boolean;
  held?: boolean;
  opens?: 'below' | 'above';
  buttonClass?: string;
}>();
const emit = defineEmits<{ select: [id: string] }>();

const open = ref(false);
const button = ref<HTMLButtonElement | null>(null);
const list = ref<HTMLElement | null>(null);

function close(returnFocus: boolean) {
  open.value = false;
  if (returnFocus) void nextTick(() => button.value?.focus());
}
useEscapeToClose(open, () => close(true));

function toggle() {
  if (!props.held) open.value = !open.value;
}
watch(
  () => props.held,
  (held) => {
    if (held && open.value) close(true);
  },
);

function menuItems(): HTMLButtonElement[] {
  return Array.from(
    list.value?.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"], [role="menuitemcheckbox"]',
    ) ?? [],
  );
}

watch(open, (opened) => {
  if (opened) void nextTick(() => menuItems()[0]?.focus());
});

function onKey(event: KeyboardEvent) {
  if (event.key === 'Escape') event.preventDefault();
  if (event.key === 'Tab') {
    close(false);
    return;
  }
  const all = menuItems();
  const at = all.indexOf(document.activeElement as HTMLButtonElement);
  const last = all.length - 1;
  const to =
    event.key === 'ArrowDown'
      ? (at + 1) % all.length
      : event.key === 'ArrowUp'
        ? (at + last) % all.length
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? last
            : null;
  if (to === null) return;
  event.preventDefault();
  all[to]?.focus();
}

function onPointerDown(event: PointerEvent) {
  const menu = button.value?.parentElement;
  if (!menu || menu.contains(event.target as Node)) return;
  close(false);
  const pressEnded = new AbortController();
  document.addEventListener(
    'pointerup',
    () => {
      pressEnded.abort();
      if (document.activeElement === document.body) button.value?.focus({ preventScroll: true });
    },
    { signal: pressEnded.signal },
  );
  document.addEventListener('pointercancel', () => pressEnded.abort(), {
    signal: pressEnded.signal,
  });
}
watch(open, (opened) => {
  if (opened) document.addEventListener('pointerdown', onPointerDown);
  else document.removeEventListener('pointerdown', onPointerDown);
});
onUnmounted(() => document.removeEventListener('pointerdown', onPointerDown));

function choose(item: (typeof props.items)[number]) {
  if (item.disabled) return;
  if (item.checked !== undefined) {
    emit('select', item.id);
    return;
  }
  const id = item.id;
  button.value?.focus();
  open.value = false;
  emit('select', id);
}

const menuId = `${props.testid}-${useId()}-menu`;
</script>

<template>
  <div class="row-menu">
    <button
      ref="button"
      type="button"
      :class="buttonClass ?? ['row-menu-button', { 'row-menu-button--words': $slots.trigger }]"
      :aria-label="$slots.trigger ? undefined : label"
      aria-haspopup="menu"
      :aria-controls="menuId"
      :aria-expanded="open"
      :disabled="disabled"
      :aria-disabled="held || undefined"
      :data-testid="`${testid}-button`"
      @click="toggle"
    >
      <slot name="trigger">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <circle cx="3" cy="8" r="1.5" />
          <circle cx="8" cy="8" r="1.5" />
          <circle cx="13" cy="8" r="1.5" />
        </svg>
      </slot>
    </button>
    <div
      v-if="open"
      :id="menuId"
      ref="list"
      class="row-menu-list"
      :class="{
        'row-menu-list--above': opens === 'above',
        'row-menu-list--ticks': items.some((item) => item.checked !== undefined),
      }"
      role="menu"
      :aria-label="label"
      :data-testid="testid"
      @keydown="onKey"
    >
      <button
        v-for="item in items"
        :key="item.id"
        type="button"
        :role="item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'"
        :aria-checked="item.checked === undefined ? undefined : item.checked"
        :aria-disabled="item.disabled || undefined"
        tabindex="-1"
        class="row-menu-item"
        :class="{ 'row-menu-item--tick': item.checked !== undefined }"
        :data-testid="`${testid}-${item.id}`"
        @click="choose(item)"
      >
        <span
          v-if="item.checked !== undefined"
          class="row-menu-tick"
          :class="{ 'row-menu-tick--on': item.checked }"
          aria-hidden="true"
        >
          <IconCheck v-if="item.checked" />
        </span>
        {{ item.label }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.row-menu {
  position: relative;
  flex-shrink: 0;
}

.row-menu-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: var(--target-min);
  min-height: var(--target-min);
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius-control);
  background: none;
  color: var(--mm-text-muted);
  cursor: pointer;
}

.row-menu-button svg {
  fill: currentColor;
}

.row-menu-button--words {
  display: flex;
  gap: var(--space-1);
  max-width: 100%;
  height: 32px;
  padding: 0 var(--space-2);
  border: none;
  color: var(--mm-black);
  font-size: var(--text-sm);
}

.row-menu-button:hover:not(:disabled, [aria-disabled='true']),
.row-menu-button[aria-expanded='true'] {
  background: var(--mm-beige);
  color: var(--mm-black);
}

.row-menu-button:disabled,
.row-menu-button[aria-disabled='true'] {
  background: var(--mm-beige);
  color: var(--mm-text-muted-on-beige);
  border-color: var(--mm-border);
  cursor: not-allowed;
}

.row-menu-list {
  position: absolute;
  top: calc(100% + var(--space-1));
  right: 0;
  z-index: 20;
  min-width: 220px;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
  box-shadow: var(--shadow-card);
  overflow: hidden;
}

.row-menu-item {
  min-height: var(--target-min);
  border: none;
  background: var(--mm-white);
  padding: var(--space-2) var(--space-3);
  text-align: left;
  font-size: var(--text-sm);
  color: var(--mm-black);
  cursor: pointer;
  white-space: nowrap;
}

.row-menu-item:hover,
.row-menu-item:focus-visible {
  background: var(--mm-beige);
}

.row-menu-list--above {
  top: auto;
  bottom: calc(100% + var(--space-1));
}

.row-menu-list--ticks {
  min-width: 0;
  gap: var(--space-1);
  padding: var(--space-2);
  border: none;
  border-radius: var(--radius-card);
}

.row-menu-item--tick {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-min);
  padding: var(--space-1);
  border-radius: var(--radius-control);
}

.row-menu-item[aria-disabled='true'] {
  color: var(--mm-text-muted);
  cursor: not-allowed;
}

.row-menu-item[aria-disabled='true']:hover {
  background: var(--mm-white);
}

.row-menu-tick {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 13px;
  height: 13px;
  border: 1px solid var(--mm-text-muted);
  border-radius: calc(var(--radius-control) / 3);
  background: var(--mm-white);
  color: var(--mm-white);
  font-size: var(--text-xs);
}

.row-menu-tick--on {
  border-color: var(--mark);
  background: var(--mark);
}

.row-menu-item[aria-disabled='true'] .row-menu-tick {
  border-color: var(--mm-border);
}

.row-menu-item[aria-disabled='true'] .row-menu-tick--on {
  background: var(--mm-border);
}
</style>
