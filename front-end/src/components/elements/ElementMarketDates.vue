<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, toRef, watch } from 'vue';
import { type SetupObject, type MarketDateObject } from '@/assets/types/datatypes';
import {
  MONTH_NAMES,
  addMonths,
  dateColumns,
  datesByMonth,
  monthGrid,
  monthOf,
} from '@/utils/calendarMonth';
import { getFormattedDate } from '@/utils/utils';

const props = defineProps<{ setupObject: SetupObject }>();
const emit = defineEmits(['update:setupObject']);

const setupObject = toRef(props, 'setupObject');
const marketDates = toRef(setupObject.value, 'marketDates');

watch(
  () => setupObject.value.marketDates,
  () => emit('update:setupObject', setupObject.value),
  { deep: true },
);

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const chosen = computed(() =>
  (marketDates.value ?? []).map((entry: MarketDateObject) => entry.date).filter(Boolean),
);

const viewing = ref(monthOf(chosen.value));
const steered = ref(false);

watch(
  chosen,
  (days) => {
    if (steered.value || !days.length) return;
    viewing.value = monthOf(days);
  },
  { immediate: true },
);
const weeks = computed(() => monthGrid(viewing.value.year, viewing.value.month));
const heading = computed(() => `${MONTH_NAMES[viewing.value.month]} ${viewing.value.year}`);

function step(delta: number) {
  steered.value = true;
  viewing.value = addMonths(viewing.value.year, viewing.value.month, delta);
}

function show(year: number, month: number) {
  steered.value = true;
  viewing.value = { year, month };
}

const isViewed = (year: number, month: number) =>
  viewing.value.year === year && viewing.value.month === month;

function isChosen(day: string): boolean {
  return chosen.value.includes(day);
}

function toggle(day: string) {
  const at = marketDates.value.findIndex((entry: MarketDateObject) => entry.date === day);
  if (at >= 0) marketDates.value.splice(at, 1);
  else marketDates.value.push({ date: day } as MarketDateObject);
}

const months = computed(() => datesByMonth(chosen.value));
const count = computed(() => months.value.reduce((n, m) => n + m.days.length, 0));

const LINE_PX = 28;
const COLUMN_PX = 144;
const linePx = `${LINE_PX}px`;
const columnPx = `${COLUMN_PX}px`;

const calendarEl = ref<HTMLElement | null>(null);
const flowEl = ref<HTMLElement | null>(null);
const room = ref({ lines: 11, columns: 4 });

function measure() {
  const calendar = calendarEl.value?.getBoundingClientRect();
  const flow = flowEl.value?.getBoundingClientRect();
  if (!calendar || !flow || !calendar.height) return;
  const beside = calendar.bottom - flow.top;
  const tall = beside >= LINE_PX * 2 ? beside : calendar.height;
  const gap = parseFloat(getComputedStyle(flowEl.value!).columnGap) || 0;
  room.value = {
    lines: Math.floor(tall / LINE_PX),
    columns: Math.floor((flow.width + gap) / (COLUMN_PX + gap)),
  };
}

let observer: ResizeObserver | null = null;
onMounted(() => {
  measure();
  if (typeof ResizeObserver === 'undefined') return;
  observer = new ResizeObserver(measure);
  if (calendarEl.value) observer.observe(calendarEl.value);
});
watch(flowEl, (el, was) => {
  if (was) observer?.unobserve(was);
  if (el) observer?.observe(el);
  measure();
});
onBeforeUnmount(() => observer?.disconnect());

const columns = computed(() => dateColumns(months.value, room.value));

const indexOf = computed(() => {
  const at: Record<string, number> = {};
  months.value.flatMap((m) => m.days).forEach(({ day }, i) => (at[day] = i));
  return at;
});
</script>

<template>
  <div class="dates" data-testid="setup-dates">
    <div ref="calendarEl" class="calendar" data-testid="setup-dates-calendar">
      <div class="calendar-head">
        <button
          type="button"
          class="calendar-step"
          aria-label="Previous month"
          data-testid="setup-dates-prev-month"
          @click="step(-1)"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M10.5 3 5.5 8l5 5" />
          </svg>
        </button>
        <span class="calendar-month" data-testid="setup-dates-month">{{ heading }}</span>
        <button
          type="button"
          class="calendar-step"
          aria-label="Next month"
          data-testid="setup-dates-next-month"
          @click="step(1)"
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M5.5 3l5 5-5 5" />
          </svg>
        </button>
      </div>

      <div class="calendar-grid" role="group" :aria-label="heading">
        <span v-for="name in WEEKDAYS" :key="name" class="calendar-weekday">{{ name }}</span>
        <template v-for="(week, w) in weeks" :key="w">
          <span v-for="(day, d) in week" :key="`${w}-${d}`" class="calendar-cell">
            <button
              v-if="day"
              type="button"
              class="calendar-day"
              :class="{ chosen: isChosen(day) }"
              :aria-pressed="isChosen(day)"
              :aria-label="getFormattedDate(day) ?? day"
              :data-testid="`setup-dates-day-${day}`"
              @click="toggle(day)"
            >
              {{ Number(day.slice(8)) }}
            </button>
          </span>
        </template>
      </div>
    </div>

    <div class="dates-list" data-testid="setup-dates-summary">
      <p class="dates-count" data-testid="setup-dates-count">
        <template v-if="count"
          >{{ count }} {{ count === 1 ? 'market day' : 'market days' }}</template
        >
        <template v-else>No market days yet</template>
      </p>
      <p v-if="!count" class="dates-empty" data-testid="setup-dates-empty">
        Pick them on the calendar.
      </p>
      <div v-else ref="flowEl" class="dates-columns">
        <ul
          v-for="(column, c) in columns"
          :key="c"
          class="dates-column"
          data-testid="setup-dates-column"
        >
          <template
            v-for="line in column"
            :key="line.kind === 'day' ? line.day : `${line.year}-${line.month}`"
          >
            <li
              v-if="line.kind === 'month'"
              class="dates-line dates-month"
              :class="{ viewed: isViewed(line.year, line.month) }"
            >
              <button
                type="button"
                class="dates-month-name"
                data-testid="setup-dates-month-name"
                :aria-current="isViewed(line.year, line.month) ? 'date' : undefined"
                @click="show(line.year, line.month)"
              >
                {{ line.label }}
              </button>
            </li>
            <li
              v-else
              class="dates-line dates-day"
              :class="{ viewed: isViewed(line.year, line.month) }"
              :title="getFormattedDate(line.day) ?? line.day"
              :data-testid="`setup-dates-date-display-${indexOf[line.day]}`"
            >
              {{ line.label }}
              <button
                type="button"
                class="dates-remove"
                :aria-label="`Remove ${getFormattedDate(line.day)}`"
                :data-testid="`setup-dates-remove-${line.day}`"
                @click="toggle(line.day)"
              >
                ×
              </button>
            </li>
          </template>
        </ul>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dates {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--space-8);
}

.calendar {
  flex: 0 0 360px;
  max-width: 100%;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.calendar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
}

.calendar-month {
  font-size: var(--text-md);
  color: var(--mm-black);
  min-width: 12ch;
  text-align: center;
}

.calendar-step {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-control);
  background: var(--mm-white);
  color: var(--mm-black);
  cursor: pointer;
}

.calendar-step svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.calendar-step:hover {
  border-color: var(--mark);
}

.calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: var(--space-1);
  width: 100%;
}

.calendar-weekday {
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
  text-align: center;
  padding-bottom: var(--space-1);
}

.calendar-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  aspect-ratio: 1;
}

.calendar-day {
  width: 100%;
  height: 100%;
  border: 1px solid transparent;
  border-radius: var(--radius-control);
  background: none;
  color: var(--mm-black);
  font-size: var(--text-sm);
  cursor: pointer;
}

.calendar-day:hover {
  border-color: var(--mm-border);
}

.calendar-day.chosen {
  --focus-border: var(--brand-focus);
  background: var(--brand-fill);
  border-color: var(--brand-line);
  color: var(--brand-ink);
  font-weight: 600;
}

.dates-list {
  flex: 1 1 360px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.dates-count {
  margin: 0;
  padding-bottom: var(--space-2);
  border-bottom: 1px solid var(--mm-border);
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.dates-empty {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.dates-columns {
  display: flex;
  align-items: flex-start;
  gap: var(--space-6);
}

.dates-column {
  flex: 0 0 v-bind(columnPx);
  list-style: none;
  margin: 0;
  padding: 0;
}

.dates-line {
  display: flex;
  align-items: center;
  height: v-bind(linePx);
  padding: 0 var(--space-2);
  border-radius: var(--radius-control);
}

.dates-line.viewed {
  background: var(--mm-beige);
  border-radius: 0;
}

.dates-month-name {
  --focus-border-offset: var(--focus-border-width);
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--mm-black);
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}

.dates-month-name:hover {
  text-decoration: underline;
}

.dates-day {
  justify-content: space-between;
  font-size: var(--text-sm);
  color: var(--mm-black);
  white-space: nowrap;
}

.dates-day:hover:not(:focus-visible) {
  outline: 1px solid var(--mm-border);
  outline-offset: -1px;
}

.dates-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: var(--radius-control);
  background: none;
  font-size: var(--text-md);
  line-height: 1;
  color: var(--mm-text-muted-on-beige);
  cursor: pointer;
}

.dates-remove:hover {
  color: var(--mm-black);
}
</style>
