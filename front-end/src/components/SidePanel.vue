<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { useEscapeToClose } from '@/utils/useEscapeToClose';
import { useFocusGoesBack } from '@/utils/useFocusGoesBack';
import { useModalRoot } from '@/utils/useModalRoot';
import ScrollBox from '@/components/ScrollBox.vue';

const props = withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    testid: string;
    side?: 'right' | 'left';
    width?: 'narrow' | 'wide';
  }>(),
  { side: 'right', width: 'narrow' },
);

const emit = defineEmits<{ close: [] }>();

useEscapeToClose(
  () => props.open,
  () => emit('close'),
);

const modalRoot = useModalRoot(() => props.open);

useFocusGoesBack(() => props.open);

const body = ref<InstanceType<typeof ScrollBox> | null>(null);

watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    await nextTick();
    body.value?.scroller?.focus();
  },
  { immediate: true },
);
</script>

<template>
  <div ref="modalRoot" class="side-panel" :class="{ 'side-panel--open': open }">
    <div
      class="side-panel__scrim"
      :data-testid="`${testid}-background`"
      @click="emit('close')"
    ></div>

    <div
      class="side-panel__window"
      :class="[`side-panel__window--${side}`, `side-panel__window--${width}`]"
      role="dialog"
      aria-modal="true"
      :aria-label="title"
      :aria-hidden="open ? undefined : 'true'"
      :data-testid="`${testid}-window`"
      tabindex="-1"
    >
      <template v-if="open">
        <header class="side-panel__head">
          <h2 class="side-panel__title" :data-testid="`${testid}-title`">{{ title }}</h2>
          <button
            type="button"
            class="side-panel__close"
            aria-label="Close"
            :data-testid="`${testid}-close-button`"
            @click="emit('close')"
          >
            &times;
          </button>
        </header>
        <ScrollBox
          ref="body"
          class="side-panel__body"
          :testid="`${testid}-body`"
          :shade-testid="testid"
          focusable
        >
          <div class="side-panel__content">
            <slot />
          </div>
        </ScrollBox>
      </template>
    </div>
  </div>
</template>

<style scoped>
.side-panel {
  position: fixed;
  inset: 0;
  z-index: 60;
  overflow: hidden;
  visibility: hidden;
  pointer-events: none;
  transition: visibility 0s linear 0.25s;
}

.side-panel--open {
  visibility: visible;
  pointer-events: auto;
  transition-delay: 0s;
}

.side-panel__scrim {
  position: absolute;
  inset: 0;
  background: var(--mm-scrim);
  opacity: 0;
  transition: opacity 0.25s ease-in-out;
}

.side-panel--open .side-panel__scrim {
  opacity: 1;
}

.side-panel__window {
  position: absolute;
  top: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--mm-white);
  box-shadow: var(--shadow-card);
  transition: transform 0.25s ease-in-out;
}

.side-panel__window--narrow {
  width: min(100% - var(--space-8), 20rem);
}

.side-panel__window--wide {
  width: min(100% - var(--space-8), 30rem);
}

.side-panel__window--right {
  right: 0;
  border-radius: var(--radius-card) 0 0 var(--radius-card);
  transform: translateX(100%);
}

.side-panel__window--left {
  left: 0;
  border-radius: 0 var(--radius-card) var(--radius-card) 0;
  transform: translateX(-100%);
}

.side-panel--open .side-panel__window {
  transform: none;
}

@media (prefers-reduced-motion: reduce) {
  .side-panel,
  .side-panel__scrim,
  .side-panel__window {
    transition: none;
  }
}

.side-panel__head {
  flex: none;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3) var(--space-2) var(--space-6);
  border-bottom: 1px solid var(--mm-border);
}

.side-panel__title {
  min-width: 0;
  margin: 0;
  padding-top: var(--space-2);
  font-size: var(--text-lg);
  color: var(--mm-black);
  overflow-wrap: anywhere;
}

.side-panel__close {
  flex: none;
  min-width: var(--target-min);
  min-height: var(--target-min);
  padding: var(--space-hairline) var(--space-2);
  background: none;
  border: none;
  font-size: var(--text-xl);
  line-height: 1;
  color: var(--mm-text-muted);
  cursor: pointer;
}

.side-panel__close:hover {
  color: var(--mm-black);
}

.side-panel__body {
  flex: 1 1 auto;
}

.side-panel__content {
  padding: var(--space-4) var(--space-6) var(--space-6);
}
</style>
