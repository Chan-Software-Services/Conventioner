<script setup lang="ts">
import { computed, ref } from 'vue';
import type { TableTypeObject } from '@/assets/types/datatypes';
import FilterToggles from '@/components/FilterToggles.vue';
import LayoutMap from '@/components/layout/LayoutMap.vue';
import {
  layoutSections,
  paintValue,
  sectionPaint,
  seatPaint,
  type MapSeat,
  type SeatHalf,
} from '@/components/layout/layoutDrawing';
import { hallOf } from '@/components/layout/layoutGeometry';
import type { DayMapLegendItem, DayMapLocation } from './dayMap';

const props = withDefaults(
  defineProps<{
    locations: readonly DayMapLocation[];
    tableTypes: readonly TableTypeObject[];
    seats: readonly MapSeat[];
    fills?: boolean;
    picked: string | null;
    marked?: readonly string[];
    legend: readonly DayMapLegendItem[];
    note?: string;
    locationSwitch?: boolean;
    imagePending?: boolean;
    showImage?: boolean;
    imageInGrey?: boolean;
    imageFaded?: boolean;
  }>(),
  {
    marked: () => [],
    note: '',
    locationSwitch: true,
    showImage: undefined,
    imageInGrey: true,
    imageFaded: true,
  },
);

const locationId = defineModel<string>('locationId', { required: true });

const emit = defineEmits<{
  pick: [tableId: string, seatKey: string | null];
  viewed: [];
}>();

const open = computed(
  () => props.locations.find((location) => location.id === locationId.value) ?? props.locations[0],
);

const switches = computed(() =>
  props.locations.map((location) => ({ id: location.id, label: location.name })),
);

const map = ref<InstanceType<typeof LayoutMap> | null>(null);

let pressedSeat: string | null = null;

function onActivate(tableId: string) {
  emit('pick', tableId, pressedSeat);
  pressedSeat = null;
}

const zoom = ref<HTMLElement | null>(null);
const legendSlot = ref<HTMLElement | null>(null);

function floatingRects(): DOMRect[] {
  return [zoom.value, legendSlot.value].flatMap((el) => (el ? [el.getBoundingClientRect()] : []));
}

defineExpose({
  targetRect: (tableId: string, half: SeatHalf) => map.value?.targetRect(tableId, half) ?? null,
  focusTarget: (tableId: string, half: SeatHalf) => map.value?.focusTarget(tableId, half) ?? false,
  fit: () => map.value?.fit(),
  floatingRects,
});

const marks = computed(() => [...(props.picked ? [props.picked] : []), ...props.marked]);

const shape = computed(() => {
  const hall = open.value ? hallOf(open.value.layout) : null;
  return hall ? `${hall.widthMm} / ${hall.heightMm}` : '3 / 2';
});

const swatches = computed(() => {
  const first = open.value
    ? layoutSections(open.value.layout, open.value.sections).find(({ tables }) => tables.length)
    : undefined;
  const section = first?.paint ?? sectionPaint(1);
  return props.legend.map((item) => ({ ...item, paint: seatPaint(item.tone, section) }));
});
</script>

<template>
  <div class="day-map" :class="{ 'day-map--fills': fills }" data-testid="day-map">
    <FilterToggles
      v-if="locationSwitch && locations.length > 1 && open && !fills"
      class="day-map__locations"
      :options="switches"
      label="Location"
      testid="day-map-locations"
      :modelValue="open.id"
      :rest="open.id"
      @update:modelValue="locationId = $event as string"
    />
    <div class="day-map__grid">
      <div
        v-if="open"
        class="day-map__frame"
        data-testid="day-map-frame"
        :style="fills ? undefined : { aspectRatio: shape }"
      >
        <LayoutMap
          ref="map"
          :layout="open.layout"
          :locationName="open.name"
          :sections="open.sections"
          :tableTypes="tableTypes"
          :imageUrl="open.imageUrl"
          :imagePending="imagePending"
          :showImage="showImage"
          :imageInGrey="imageInGrey"
          :imageFaded="imageFaded"
          :seats="seats"
          :marked="marks"
          mode="read"
          @activateSeat="pressedSeat = $event"
          @activate="onActivate"
          @viewed="emit('viewed')"
        />
      </div>
      <div
        v-if="open"
        ref="zoom"
        class="day-map__zoom"
        role="group"
        aria-label="Zoom"
        data-testid="day-map-zoom"
      >
        <button
          type="button"
          class="btn btn--secondary btn--compact day-map__zoom-button"
          data-testid="day-map-zoom-out"
          @click="map?.zoomOut()"
        >
          <span aria-hidden="true">-</span><span class="visually-hidden">Zoom out</span>
        </button>
        <button
          type="button"
          class="btn btn--secondary btn--compact day-map__zoom-button"
          data-testid="day-map-zoom-in"
          @click="map?.zoomIn()"
        >
          <span aria-hidden="true">+</span><span class="visually-hidden">Zoom in</span>
        </button>
        <button
          type="button"
          class="btn btn--secondary btn--compact day-map__zoom-button"
          data-testid="day-map-fit"
          @click="map?.fit()"
        >
          Fit
        </button>
      </div>

      <div
        v-if="fills"
        ref="legendSlot"
        class="day-map__legend-slot"
        data-testid="day-map-legend-slot"
      >
        <slot name="legend" />
      </div>
      <ul v-else class="day-map__legend" aria-label="Legend" data-testid="day-map-legend">
        <li
          v-for="item in swatches"
          :key="item.tone"
          class="day-map__legend-item"
          :data-tone="item.tone"
          data-testid="day-map-legend-item"
        >
          <svg class="day-map__swatch" viewBox="0 0 24 14" aria-hidden="true">
            <rect
              x="0.75"
              y="0.75"
              width="22.5"
              height="12.5"
              rx="2"
              :fill="paintValue(item.paint.fill)"
              :stroke="paintValue(item.paint.edge)"
              stroke-width="1.5"
              :stroke-dasharray="item.paint.dashes"
            />
          </svg>
          <span>{{ item.label }}</span>
        </li>
      </ul>
      <p v-if="note" class="day-map__note" data-testid="day-map-note">{{ note }}</p>
    </div>
  </div>
</template>

<style scoped>
.day-map {
  container-type: inline-size;
  min-width: 0;
}

.day-map__grid {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas:
    'map map'
    'legend legend';
  gap: var(--space-3);
}

.day-map__grid:has(> .day-map__note) {
  grid-template-areas:
    'map map'
    'legend note';
}

.day-map__locations {
  margin-block-end: var(--space-3);
}

.day-map__frame {
  grid-area: map;
  width: 100%;
  max-height: 70dvh;
  overflow: hidden;
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  background: var(--layout-floor);
}

.day-map__zoom {
  position: absolute;
  right: var(--space-3);
  bottom: var(--space-3);
  grid-area: map;
  display: flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1);
  background: var(--mm-white);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.day-map__zoom-button {
  min-width: var(--target-min);
  justify-content: center;
}

.day-map--fills,
.day-map--fills .day-map__grid {
  height: 100%;
}

.day-map--fills .day-map__grid {
  grid-template-rows: minmax(0, 1fr);
  grid-template-areas: 'map map';
  gap: 0;
}

.day-map--fills .day-map__frame {
  height: 100%;
  max-height: none;
  border: none;
  border-radius: 0;
  background: transparent;
}

.day-map--fills .day-map__zoom {
  z-index: 1;
  border: 1px solid var(--mm-border-soft);
  border-radius: var(--radius-pill);
  box-shadow: var(--shadow-float);
}

.day-map--fills .day-map__zoom-button {
  border: none;
  border-radius: var(--radius-pill);
  background: transparent;
}

.day-map--fills .day-map__zoom-button:hover {
  background: var(--layout-floor);
}

.day-map__legend-slot {
  position: absolute;
  bottom: var(--space-3);
  left: var(--space-3);
  z-index: 1;
  grid-area: map;
  max-width: calc(100% - 10rem);
}

@container (width < 30rem) {
  .day-map--fills .day-map__grid {
    grid-template-rows: minmax(0, 1fr) auto;
    grid-template-areas:
      'map map'
      'legend zoom';
    column-gap: var(--space-2);
    padding-bottom: var(--space-3);
  }

  .day-map--fills .day-map__legend-slot,
  .day-map--fills .day-map__zoom {
    position: static;
    align-self: end;
    margin-top: var(--space-3);
  }

  .day-map--fills .day-map__legend-slot {
    grid-area: legend;
    max-width: none;
    margin-inline-start: var(--space-3);
  }

  .day-map--fills .day-map__zoom {
    grid-area: zoom;
    margin-inline-end: var(--space-3);
    padding: var(--space-1);
    box-shadow: var(--shadow-float);
  }
}

.day-map__legend {
  grid-area: legend;
  align-self: center;
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.day-map__legend-item {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.day-map__swatch {
  flex: none;
  width: 24px;
  height: 14px;
}

.day-map__note {
  grid-area: note;
  align-self: start;
  margin: calc(-1 * var(--space-2)) 0 0;
  text-align: end;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

@container (width < 30rem) {
  .day-map__grid {
    grid-template-areas:
      'map map'
      'legend zoom';
  }

  .day-map__grid:has(> .day-map__note) {
    grid-template-areas:
      'map map'
      'legend zoom'
      'note note';
  }

  .day-map__zoom {
    position: static;
    grid-area: zoom;
    align-self: start;
    padding: 0;
    box-shadow: none;
  }
}
</style>
