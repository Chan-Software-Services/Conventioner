<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  label: string;
  words: string;
  value: number | null;
  mark?: number;
  scale: number;
  testid: string;
}>();

function percent(n: number): string {
  return `${props.scale > 0 ? (Math.min(n, props.scale) / props.scale) * 100 : 0}%`;
}

const value = computed(() => props.value ?? 0);
const within = computed(() =>
  props.mark === undefined ? value.value : Math.min(value.value, props.mark),
);
const past = computed(() => value.value - within.value);
</script>

<template>
  <div class="meter-bar">
    <span class="meter-bar-label" :data-testid="`${testid}-label`">{{ label }}</span><span
      class="visually-hidden"
      >: </span
    ><span class="meter-bar-figures"
      ><span class="meter-bar-words" :data-testid="`${testid}-words`">{{ words }}</span
      ><span v-if="$slots.default" class="meter-bar-after" :data-testid="`${testid}-after`"
        ><span class="visually-hidden">, </span><slot /></span
    ></span>
    <div
      v-if="props.value !== null"
      class="meter-bar-bar"
      aria-hidden="true"
      :data-testid="`${testid}-bar`"
    >
      <div class="meter-bar-track">
        <span
          class="meter-bar-within"
          :style="{ width: percent(within) }"
          :data-testid="`${testid}-within`"
        />
        <span
          v-if="past > 0"
          class="meter-bar-past"
          :style="{ left: percent(within), width: percent(past) }"
          :data-testid="`${testid}-past`"
        />
      </div>
      <div v-if="mark !== undefined" class="meter-bar-marks">
        <span
          class="meter-bar-mark"
          :style="{ left: percent(mark) }"
          :data-testid="`${testid}-mark`"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.meter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-1) var(--space-3);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.meter-bar-label {
  min-width: 0;
  overflow-wrap: anywhere;
}

.meter-bar-figures {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: flex-end;
  gap: 0 var(--space-3);
  margin-left: auto;
  text-align: end;
  font-variant-numeric: tabular-nums;
}

.meter-bar-words {
  font-weight: 600;
}

.meter-bar-bar {
  position: relative;
  flex-basis: 100%;
  padding: var(--space-hairline) 0;
}

.meter-bar-track {
  position: relative;
  height: var(--space-3);
  border-radius: var(--radius-pill);
  background: var(--mm-beige);
  overflow: hidden;
}

.meter-bar-within,
.meter-bar-past {
  position: absolute;
  top: 0;
  bottom: 0;
}

.meter-bar-within {
  left: 0;
  background: var(--mm-green);
}

.meter-bar-past {
  background: var(--mm-chart-yellow);
}

.meter-bar-marks {
  position: absolute;
  inset: 0 calc(var(--space-hairline) / 2);
}

.meter-bar-mark {
  position: absolute;
  top: 0;
  bottom: 0;
  width: var(--space-hairline);
  transform: translateX(-50%);
  background: var(--mm-black);
}
</style>
