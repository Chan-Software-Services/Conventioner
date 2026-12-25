<script setup lang="ts">
defineProps<{
  at: { xMm: number; yMm: number };
  mmPerPx: number;
}>();

const ARM_PX = 12;
const STROKES = [
  ['white', 4],
  ['var(--mm-black)', 1.5],
] as const;
</script>

<template>
  <g>
    <template v-for="[stroke, width] in STROKES" :key="stroke">
      <line
        :x1="at.xMm - ARM_PX * mmPerPx"
        :y1="at.yMm"
        :x2="at.xMm + ARM_PX * mmPerPx"
        :y2="at.yMm"
        :stroke="stroke"
        :stroke-width="width"
        vector-effect="non-scaling-stroke"
      />
      <line
        :x1="at.xMm"
        :y1="at.yMm - ARM_PX * mmPerPx"
        :x2="at.xMm"
        :y2="at.yMm + ARM_PX * mmPerPx"
        :stroke="stroke"
        :stroke-width="width"
        vector-effect="non-scaling-stroke"
      />
    </template>
  </g>
</template>
