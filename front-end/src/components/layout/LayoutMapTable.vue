<script setup lang="ts">
import { computed } from 'vue';
import { OUTLINE_OUT_PX, OUTLINE_WIDTH_PX, grownTable, readsUpsideDown } from './layoutGeometry';
import { paintValue } from './layoutDrawing';

export interface DrawnHalf {
  side: 'left' | 'right';
  seatKey: string | null;
  name: string;
  d: string;
  focusD: string;
  fill: string;
  edge: string;
  dashes?: string;
  ink: string;
  label: string;
  labelSizeMm: number;
  xMm: number;
  yMm: number;
  tabStop: boolean;
}

const props = defineProps<{
  id: string;
  name: string;
  xMm: number;
  yMm: number;
  rotation: number;
  widthMm: number;
  depthMm: number;
  fill: string;
  edge: string;
  dashes?: string;
  ink?: string;
  seatKey?: string | null;
  halves?: readonly DrawnHalf[] | null;
  number: string;
  numberSizeMm: number;
  selected: boolean;
  carried?: boolean;
  pressed?: boolean;
  interactive: boolean;
  tabStop: boolean;
  mmPerPx: number;
}>();

const emit = defineEmits<{
  focused: [id: string, target: string];
}>();

const oneButton = computed(() => props.interactive && !props.halves);
const halfButton = (half: DrawnHalf) => props.interactive && half.seatKey !== null;

const grown = (px: number) => grownTable(props, px * props.mmPerPx);

const top = computed(() => grown(0));
const outline = computed(() => grown(OUTLINE_OUT_PX));
const focusBorder = computed(() => grown(-0.25));

const LIFT_PX = 3;
const shadow = computed(() => {
  const turn = (-props.rotation * Math.PI) / 180;
  const by = LIFT_PX * props.mmPerPx;
  return { ...top.value, transform: `translate(${-by * Math.sin(turn)} ${by * Math.cos(turn)})` };
});
</script>

<template>
  <g
    class="layout-table"
    :class="{ 'layout-table--button': oneButton }"
    :transform="`translate(${xMm} ${yMm}) rotate(${rotation})`"
    :role="oneButton ? 'button' : undefined"
    :tabindex="oneButton ? (tabStop ? 0 : -1) : undefined"
    :aria-label="oneButton ? name : undefined"
    :aria-pressed="oneButton ? pressed : undefined"
    :data-table-id="id"
    :data-target="oneButton ? id : undefined"
    :data-seat-key="seatKey ?? undefined"
    :data-selected="selected ? '' : undefined"
    :data-carried="carried ? '' : undefined"
    data-testid="layout-table"
    v-on="oneButton ? { focus: () => emit('focused', id, id) } : {}"
  >
    <template v-if="halves">
      <g
        v-for="half in halves"
        :key="half.side"
        class="layout-table__half"
        :class="{ 'layout-table--button': halfButton(half) }"
        :role="halfButton(half) ? 'button' : undefined"
        :tabindex="halfButton(half) ? (half.tabStop ? 0 : -1) : undefined"
        :aria-label="halfButton(half) ? half.name : undefined"
        :data-half="half.side"
        :data-target="halfButton(half) ? `${id}#${half.side}` : undefined"
        :data-seat-key="half.seatKey ?? undefined"
        data-testid="layout-table-half"
        v-on="halfButton(half) ? { focus: () => emit('focused', id, `${id}#${half.side}`) } : {}"
      >
        <path
          :d="half.d"
          :fill="paintValue(half.fill)"
          :stroke="paintValue(half.edge)"
          stroke-width="1.5"
          :stroke-dasharray="half.dashes"
          vector-effect="non-scaling-stroke"
        />
        <path
          v-if="halfButton(half) && half.tabStop"
          class="layout-table__focus"
          :d="half.focusD"
          fill="none"
          stroke="var(--focus-border-on-fill)"
          stroke-width="2"
          vector-effect="non-scaling-stroke"
          data-focus-border
        />
      </g>
      <template v-for="half in halves" :key="`label-${half.side}`">
        <text
          v-if="half.label && half.labelSizeMm > 0"
          class="layout-table__number"
          data-testid="layout-table-number"
          :data-label-of="half.side"
          :x="half.xMm"
          :y="half.yMm"
          :transform="readsUpsideDown(rotation) ? `rotate(180 ${half.xMm} ${half.yMm})` : undefined"
          :font-size="half.labelSizeMm"
          font-family="Outfit, sans-serif"
          font-weight="600"
          text-anchor="middle"
          dy="0.36em"
          :fill="paintValue(half.ink)"
          aria-hidden="true"
        >
          {{ half.label }}
        </text>
      </template>
    </template>
    <template v-else>
      <rect
        v-if="carried"
        class="layout-table__shadow"
        data-testid="layout-table-shadow"
        v-bind="shadow"
        fill="var(--mm-black)"
        fill-opacity="0.3"
        aria-hidden="true"
      />
      <rect
        class="layout-table__top"
        data-testid="layout-table-top"
        v-bind="top"
        :fill="paintValue(fill)"
        :stroke="paintValue(edge)"
        stroke-width="1.5"
        :stroke-dasharray="dashes"
        vector-effect="non-scaling-stroke"
      />
      <rect
        v-if="oneButton && tabStop"
        class="layout-table__focus"
        v-bind="focusBorder"
        fill="none"
        stroke="var(--focus-border-on-fill)"
        stroke-width="2"
        vector-effect="non-scaling-stroke"
        data-focus-border
      />
      <rect
        v-if="selected"
        class="layout-table__selected"
        data-testid="layout-table-selected"
        v-bind="outline"
        fill="none"
        stroke="var(--mm-black)"
        :stroke-width="OUTLINE_WIDTH_PX"
        :stroke-dasharray="carried ? '6 4' : undefined"
        vector-effect="non-scaling-stroke"
      />
      <text
        v-if="number && numberSizeMm > 0"
        class="layout-table__number"
        data-testid="layout-table-number"
        :transform="readsUpsideDown(rotation) ? 'rotate(180)' : undefined"
        :font-size="numberSizeMm"
        font-family="Outfit, sans-serif"
        font-weight="600"
        text-anchor="middle"
        dy="0.36em"
        :fill="paintValue(ink ?? '--mm-black')"
        aria-hidden="true"
      >
        {{ number }}
      </text>
    </template>
  </g>
</template>

<style scoped>
.layout-table {
  outline: none;
}

.layout-table--button {
  cursor: pointer;
}

.layout-table__focus {
  display: none;
}

.layout-table:focus-visible > .layout-table__focus,
.layout-table__half:focus-visible > .layout-table__focus {
  display: inline;
}

.layout-table__half {
  outline: none;
}

.layout-table__number {
  pointer-events: none;
  user-select: none;
}
</style>
