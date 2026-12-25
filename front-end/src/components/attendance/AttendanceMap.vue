<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { Market } from '@/assets/types/datatypes';
import { laidOutLocations, openLocationId } from '@/components/attendance/laidOutLocations';
import DayMap from '@/components/daymap/DayMap.vue';
import {
  rosterSeats,
  type DayMapLegendItem,
  type DayMapLocation,
  type RosterSeatRow,
} from '@/components/daymap/dayMap';
import { drawsAFreePart } from '@/components/daymap/freeParts';
import { tableCode, type SeatTone } from '@/components/layout/layoutDrawing';
import { useFloorplanImages, type FloorplanImageSource } from '@/components/layout/floorplanImages';
import { rememberedChoice } from '@/components/layout/layoutViewChoices';
import { api } from '@/utils/api';
import { layoutPath } from '@/utils/market';
import { MarketAction, mayTake } from '@/utils/marketActions';
import { getShortDate } from '@/utils/utils';

const props = defineProps<{
  market: Market | null;
  rows: readonly RosterSeatRow[];
  date: string;
  openVendor: string | null;
  hereWithoutSeat: number;
  updated?: string;
}>();

const emit = defineEmits<{
  open: [email: string];
  showList: [];
}>();

const route = useRoute();

const laidOut = computed(() => laidOutLocations(props.market?.setupObject));

const openId = computed(() => openLocationId(laidOut.value, String(route.query.location ?? '')));

const imageSources = computed<FloorplanImageSource[]>(() =>
  laidOut.value.flatMap(({ layout }) => {
    const id = layout.imageGridfsId;
    return id ? [{ key: id, fetch: () => fetchFloorplanImage(id) }] : [];
  }),
);

async function fetchFloorplanImage(id: string): Promise<Blob> {
  const { data } = await api.get<Blob>(`/floorplans/${encodeURIComponent(id)}`, {
    responseType: 'blob',
  });
  return data;
}

const { open: image } = useFloorplanImages(
  imageSources,
  computed(() => laidOut.value.find((each) => each.id === openId.value)?.layout.imageGridfsId),
);

const locations = computed<DayMapLocation[]>(() =>
  laidOut.value.map((each) => ({
    ...each,
    imageUrl: each.id === openId.value ? image.value.url : '',
  })),
);

const showImage = rememberedChoice('showImage', true);
const imageInGrey = rememberedChoice('imageInGrey', true);
const imageFaded = rememberedChoice('imageFaded', true);

const tableTypes = computed(() => props.market?.setupObject?.tableTypes ?? []);

const STATE: Record<SeatTone, string> = {
  filled: 'Checked in',
  checkedOut: 'Checked out',
  outlined: 'Not checked in',
};

const drawn = computed(() =>
  rosterSeats(
    props.rows.map((row) => ({ ...row, vendorName: row.vendorName || row.vendorEmail })),
    props.date,
    laidOut.value,
  ),
);
const seats = computed(() =>
  drawn.value.seats.map((seat) => ({
    ...seat,
    name: `${seat.name}, ${STATE[seat.tone].toLowerCase()}`,
  })),
);
const offLayout = computed(() => drawn.value.notOnALayout.length);

const openLocation = computed(() => laidOut.value.find((each) => each.id === openId.value));

const hasImage = computed(() => Boolean(openLocation.value?.layout.imageGridfsId));

const legend = computed<DayMapLegendItem[]>(() => [
  ...(['filled', 'checkedOut', 'outlined'] as const).map((tone) => ({ tone, label: STATE[tone] })),
  ...(openLocation.value && drawsAFreePart(openLocation.value, seats.value)
    ? [{ tone: 'free' as const, label: 'No vendor' }]
    : []),
]);

const freeTable = ref<string | null>(null);
watch(
  () => [props.date, openId.value, props.openVendor],
  () => (freeTable.value = null),
);

const seatKeyOf = (email: string) =>
  seats.value.find((seat) => seat.key.toLowerCase() === email.toLowerCase())?.key ?? null;

const picked = computed(
  () => (props.openVendor ? seatKeyOf(props.openVendor) : null) ?? freeTable.value,
);

const freeNote = computed(() => {
  if (!freeTable.value) return '';
  for (const { layout, sections } of laidOut.value) {
    const table = layout.tables.find((each) => each.id === freeTable.value);
    if (!table) continue;
    const code = tableCode(
      table,
      sections.find((section) => section.id === table.sectionId),
    );
    return code ? `Table ${code}: no vendor on ${getShortDate(props.date)}.` : '';
  }
  return '';
});

function pick(tableId: string, seatKey: string | null) {
  if (seatKey) {
    emit('open', seatKey);
    return;
  }
  if (seats.value.some((seat) => seat.tableId === tableId)) return;
  freeTable.value = tableId;
}

const offLayoutWords = computed(() =>
  offLayout.value === 1
    ? '1 vendor is at a table not on a layout.'
    : `${offLayout.value} vendors are at tables not on a layout.`,
);

const mayChangeSetup = computed(() => mayTake(props.market, MarketAction.ChangeSetup));
</script>

<template>
  <section class="door-map" aria-label="Map" data-testid="attendance-map">
    <p v-if="!locations.length" class="door-map__note" data-testid="attendance-map-none">
      No location has a layout yet.
      <RouterLink
        v-if="market && mayChangeSetup"
        :to="layoutPath(market.id)"
        class="door-map__link"
        data-testid="attendance-map-layout-link"
        >Open the layout</RouterLink
      >
    </p>
    <template v-else>
      <DayMap
        :locations="locations"
        :tableTypes="tableTypes"
        :locationId="openId"
        :seats="seats"
        :picked="picked"
        :legend="legend"
        :note="updated"
        :locationSwitch="false"
        :imagePending="image.pending && showImage"
        :showImage="showImage"
        :imageInGrey="imageInGrey"
        :imageFaded="imageFaded"
        @pick="pick"
      />
      <div
        v-if="hasImage"
        class="door-map__ticks"
        role="group"
        aria-label="Floorplan"
        data-testid="attendance-map-floorplan"
      >
        <label class="door-map__tick">
          <input v-model="showImage" type="checkbox" data-testid="attendance-map-show-image" />
          <span>Show the floorplan</span>
        </label>
        <label class="door-map__tick">
          <input
            v-model="imageInGrey"
            type="checkbox"
            :disabled="!showImage"
            data-testid="attendance-map-image-grey"
          />
          <span>Greyscale</span>
        </label>
        <label class="door-map__tick">
          <input
            v-model="imageFaded"
            type="checkbox"
            :disabled="!showImage"
            data-testid="attendance-map-image-faded"
          />
          <span>Faded</span>
        </label>
      </div>
      <p
        v-if="showImage && image.slow"
        class="door-map__note"
        aria-live="polite"
        data-testid="attendance-map-image-loading"
      >
        Loading the floorplan…
      </p>
      <p
        v-else-if="showImage && image.failed"
        class="door-map__note"
        aria-live="polite"
        data-testid="attendance-map-image-failed"
      >
        The floorplan could not be loaded. The tables are drawn without it.
      </p>
      <p
        v-if="freeNote"
        class="door-map__note"
        aria-live="polite"
        data-testid="attendance-map-note"
      >
        {{ freeNote }}
      </p>
    </template>
    <p v-if="hereWithoutSeat > 0" class="door-map__count" data-testid="attendance-map-unseated">
      {{ hereWithoutSeat }} checked in with no table
      <button
        type="button"
        class="btn btn--secondary btn--compact"
        data-testid="attendance-map-unseated-show-list"
        @click="emit('showList')"
      >
        Show in the list
      </button>
    </p>
    <p
      v-if="locations.length && offLayout > 0"
      class="door-map__count"
      data-testid="attendance-map-off-layout"
    >
      {{ offLayoutWords }}
      <button
        type="button"
        class="btn btn--secondary btn--compact"
        data-testid="attendance-map-off-layout-show-list"
        @click="emit('showList')"
      >
        Show in the list
      </button>
    </p>
  </section>
</template>

<style scoped>
.door-map {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
}

@media (width > 640px) {
  .door-map :deep(.day-map__frame) {
    max-height: max(20rem, calc(100dvh - 30rem));
  }
}

.door-map__note,
.door-map__count {
  margin: 0;
  font-size: var(--text-sm);
}

.door-map__note {
  color: var(--mm-black);
}

.door-map__count {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 var(--space-2);
}

.door-map__ticks {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--space-4);
  margin-block-start: calc(-1 * var(--space-2));
}

.door-map__tick {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-min);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.door-map__link {
  color: var(--mm-text-link);
}
</style>
