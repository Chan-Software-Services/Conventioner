<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { SeatHalf } from '@/components/layout/layoutDrawing';
import { edgesIn, placeBubble, type BubblePlace } from './bubblePlacement';

const props = defineProps<{
  anchor: { tableId: string; half: SeatHalf } | null;
  locate: (tableId: string, half: SeatHalf) => DOMRect | null;
  clearOf: () => readonly DOMRect[];
  moved: number;
}>();

const layer = ref<HTMLElement | null>(null);
const bubble = ref<HTMLElement | null>(null);
const placed = ref<BubblePlace | null>(null);

function place() {
  const anchor = props.anchor;
  if (!anchor || !layer.value || !bubble.value) {
    placed.value = null;
    return;
  }
  const target = props.locate(anchor.tableId, anchor.half);
  if (!target) {
    placed.value = null;
    return;
  }
  const area = layer.value.getBoundingClientRect();
  const own = bubble.value.getBoundingClientRect();
  placed.value = placeBubble(
    { width: area.width, height: area.height },
    edgesIn(area, target),
    { width: own.width, height: own.height },
    props.clearOf().map((box) => edgesIn(area, box)),
  );
}

watch(() => [props.anchor?.tableId, props.anchor?.half, props.moved], place, { flush: 'post' });

const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);

onMounted(() => {
  if (layer.value) resized?.observe(layer.value);
  place();
});

watch(
  bubble,
  (now, before) => {
    if (before) resized?.unobserve(before);
    if (now) resized?.observe(now);
  },
  { flush: 'post' },
);

onBeforeUnmount(() => resized?.disconnect());
</script>

<template>
  <div
    ref="layer"
    class="public-map-bubble-layer"
    aria-live="polite"
    data-testid="public-map-bubble-layer"
  >
    <div
      v-if="anchor"
      ref="bubble"
      class="public-map-bubble"
      :class="{ 'public-map-bubble--hidden': !placed?.shown }"
      :style="
        placed
          ? { left: `${placed.left}px`, top: `${placed.top}px`, '--tail-x': `${placed.tailX}px` }
          : undefined
      "
      :data-side="placed?.side"
      :data-vert="placed?.vert"
      data-testid="public-map-bubble"
      @pointerdown.stop
      @wheel.stop
    >
      <slot />
    </div>
  </div>
</template>

<style scoped>
.public-map-bubble-layer {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}

.public-map-bubble {
  position: absolute;
  top: 0;
  left: 0;
  width: min(18rem, calc(100% - 2 * var(--space-3)));
  padding: var(--space-4);
  border: 1px solid var(--mm-border-soft);
  border-radius: var(--radius-bubble);
  background: var(--mm-white);
  box-shadow: var(--shadow-float);
  pointer-events: auto;
  animation: public-map-bubble-in 160ms ease-out;
}

.public-map-bubble--hidden {
  visibility: hidden;
}

.public-map-bubble::after {
  content: '';
  position: absolute;
  /* stylelint-disable-next-line csstools/value-no-unknown-custom-properties -- set inline by the template, from where the bubble opened */
  left: calc(var(--tail-x) - 7px);
  width: 14px;
  height: 14px;
  border: 1px solid var(--mm-border-soft);
  border-top-color: transparent;
  border-left-color: transparent;
  background: var(--mm-white);
}

.public-map-bubble[data-vert='up']::after {
  bottom: -8px;
  transform: rotate(45deg);
}

.public-map-bubble[data-vert='down']::after {
  top: -8px;
  transform: rotate(-135deg);
}

@keyframes public-map-bubble-in {
  from {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .public-map-bubble {
    animation: none;
  }
}
</style>
