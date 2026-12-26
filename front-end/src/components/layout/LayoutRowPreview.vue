<script setup lang="ts">
import { computed } from 'vue';
import { plural } from '@/utils/utils';
import LayoutCrosshair from './LayoutCrosshair.vue';
import { textWidthPx, type Paint } from './layoutDrawing';
import type { PathPose, PointMm, Run, SizeMm } from './layoutGeometry';

const props = defineProps<{
  runs: readonly Run[];
  poses: readonly PathPose[];
  ghosts?: readonly PathPose[];
  withAPoint?: number;
  size: SizeMm;
  points: readonly PointMm[];
  countAt: PointMm | null;
  crosshair: PointMm | null;
  closeAt?: PointMm | null;
  finished?: boolean;
  paint: Paint;
  mmPerPx: number;
}>();

const COUNT_TEXT_PX = 12;
const COUNT_PAD_PX = 8;
const COUNT_HEIGHT_PX = 22;
const COUNT_CLEAR_OF_ARROW_PX = 14;

const px = (value: number) => value * props.mmPerPx;
const lines = computed(() =>
  props.runs.map((run) => run.map((point) => `${point.xMm},${point.yMm}`).join(' ')),
);

const countText = computed(() => {
  const laid = plural(props.poses.length, 'table', 'tables');
  return props.ghosts?.length ? `${laid} (${props.withAPoint} with a point here)` : laid;
});
const count = computed(() => {
  const at = props.countAt;
  if (!at) return null;
  const width = px(textWidthPx(countText.value, COUNT_TEXT_PX) + COUNT_PAD_PX * 2);
  const height = px(COUNT_HEIGHT_PX);
  const x = at.xMm + px(COUNT_CLEAR_OF_ARROW_PX);
  const y = at.yMm + px(COUNT_CLEAR_OF_ARROW_PX);
  return { x, y, width, height, textX: x + width / 2, textY: y + height / 2 };
});

const lead = computed(() => {
  const from = props.points.at(-1);
  const to = props.crosshair;
  if (props.finished || !from || !to || (from.xMm === to.xMm && from.yMm === to.yMm)) return null;
  return { from, to };
});
</script>

<template>
  <g class="layout-row" aria-hidden="true" data-testid="layout-row-preview">
    <rect
      v-for="(pose, index) in poses"
      :key="index"
      :transform="`translate(${pose.xMm} ${pose.yMm}) rotate(${pose.rotation})`"
      :x="-size.widthMm / 2"
      :y="-size.depthMm / 2"
      :width="size.widthMm"
      :height="size.depthMm"
      rx="40"
      :fill="`var(${paint.fill})`"
      fill-opacity="0.75"
      :stroke="`var(${paint.edge})`"
      stroke-width="1.5"
      stroke-dasharray="5 3"
      vector-effect="non-scaling-stroke"
      data-testid="layout-row-table"
    />
    <rect
      v-for="(pose, index) in ghosts ?? []"
      :key="`ghost-${index}`"
      :transform="`translate(${pose.xMm} ${pose.yMm}) rotate(${pose.rotation})`"
      :x="-size.widthMm / 2"
      :y="-size.depthMm / 2"
      :width="size.widthMm"
      :height="size.depthMm"
      rx="40"
      fill="none"
      :stroke="`var(${paint.edge})`"
      stroke-opacity="0.6"
      stroke-width="1"
      stroke-dasharray="3 3"
      vector-effect="non-scaling-stroke"
      data-testid="layout-row-ghost"
    />
    <polyline
      v-for="(line, index) in lines"
      :key="`line-${index}`"
      :points="line"
      fill="none"
      stroke="var(--mm-blue)"
      stroke-width="2"
      stroke-linejoin="round"
      vector-effect="non-scaling-stroke"
      data-testid="layout-row-line"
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
    <circle
      v-if="closeAt"
      :cx="closeAt.xMm"
      :cy="closeAt.yMm"
      :r="px(11)"
      fill="none"
      stroke="var(--mm-blue)"
      stroke-width="2"
      vector-effect="non-scaling-stroke"
      data-testid="layout-row-close"
    />
    <circle
      v-for="(point, index) in points"
      :key="`point-${index}`"
      :cx="point.xMm"
      :cy="point.yMm"
      :r="px(5)"
      fill="white"
      stroke="var(--mm-blue)"
      stroke-width="2"
      vector-effect="non-scaling-stroke"
      data-testid="layout-row-point"
    />
    <LayoutCrosshair
      v-if="crosshair"
      :at="crosshair"
      :mmPerPx="mmPerPx"
      data-testid="layout-row-crosshair"
    />
    <g v-if="count" data-testid="layout-row-count">
      <rect
        :x="count.x"
        :y="count.y"
        :width="count.width"
        :height="count.height"
        :rx="px(4)"
        fill="var(--mm-black)"
      />
      <text
        :x="count.textX"
        :y="count.textY"
        :font-size="px(COUNT_TEXT_PX)"
        font-family="Outfit, sans-serif"
        font-weight="600"
        text-anchor="middle"
        dy="0.36em"
        fill="white"
      >
        {{ countText }}
      </text>
    </g>
  </g>
</template>

<style scoped>
.layout-row {
  pointer-events: none;
  user-select: none;
}
</style>
