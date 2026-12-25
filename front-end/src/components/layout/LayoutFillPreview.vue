<script setup lang="ts">
import { computed } from 'vue';
import LayoutCrosshair from './LayoutCrosshair.vue';
import { cornersOf, type Bounds, type PointMm } from './layoutGeometry';
import type { FillArea } from './layoutFill';

const props = defineProps<{
  outline: readonly PointMm[];
  points: readonly PointMm[];
  box: Bounds | null;
  area: FillArea | null;
  closes?: boolean;
  crosses?: boolean;
  crosshair: PointMm | null;
  mmPerPx: number;
}>();

const px = (value: number) => value * props.mmPerPx;
const spelled = (points: readonly PointMm[]) =>
  points.map((point) => `${point.xMm},${point.yMm}`).join(' ');

const shaded = computed(() => {
  if (props.box) return spelled(cornersOf(props.box));
  if (props.area) {
    return spelled(props.area.kind === 'box' ? cornersOf(props.area.box) : props.area.corners);
  }
  return props.closes ? spelled(props.points) : null;
});
const line = computed(() => (props.outline.length > 1 ? spelled(props.outline) : null));
const colour = computed(() => (props.crosses ? 'var(--mm-text-red-on-tint)' : 'var(--mm-blue)'));

const lead = computed(() => {
  const from = props.points.at(-1);
  const to = props.crosshair;
  if (!from || !to || (from.xMm === to.xMm && from.yMm === to.yMm)) return null;
  return { from, to };
});
</script>

<template>
  <g class="layout-fill" aria-hidden="true" data-testid="layout-fill-preview">
    <polygon
      v-if="shaded"
      :points="shaded"
      fill="var(--mm-blue)"
      fill-opacity="0.1"
      stroke="var(--mm-blue)"
      stroke-width="1.5"
      stroke-dasharray="5 3"
      stroke-linejoin="round"
      vector-effect="non-scaling-stroke"
      data-testid="layout-fill-area"
    />
    <polyline
      v-if="line && !area"
      :points="line"
      fill="none"
      :stroke="colour"
      stroke-width="2"
      stroke-linejoin="round"
      vector-effect="non-scaling-stroke"
      :data-crosses="crosses ? '' : undefined"
      data-testid="layout-fill-line"
    />
    <line
      v-if="lead"
      :x1="lead.from.xMm"
      :y1="lead.from.yMm"
      :x2="lead.to.xMm"
      :y2="lead.to.yMm"
      stroke="var(--mm-blue)"
      stroke-width="1"
      stroke-dasharray="4 4"
      vector-effect="non-scaling-stroke"
    />
    <template v-if="!area">
      <circle
        v-if="closes && points.length"
        :cx="points[0].xMm"
        :cy="points[0].yMm"
        :r="px(11)"
        fill="none"
        stroke="var(--mm-blue)"
        stroke-width="2"
        vector-effect="non-scaling-stroke"
        data-testid="layout-fill-close"
      />
      <circle
        v-for="(point, index) in points"
        :key="index"
        :cx="point.xMm"
        :cy="point.yMm"
        :r="px(5)"
        fill="white"
        :stroke="colour"
        stroke-width="2"
        vector-effect="non-scaling-stroke"
        data-testid="layout-fill-point"
      />
    </template>
    <LayoutCrosshair
      v-if="crosshair"
      :at="crosshair"
      :mmPerPx="mmPerPx"
      data-testid="layout-fill-crosshair"
    />
  </g>
</template>

<style scoped>
.layout-fill {
  pointer-events: none;
  user-select: none;
}
</style>
