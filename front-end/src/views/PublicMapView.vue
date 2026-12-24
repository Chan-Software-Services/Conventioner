<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import DayMap from '@/components/daymap/DayMap.vue';
import PageNotFound from '@/components/PageNotFound.vue';
import ReadFailed from '@/components/ReadFailed.vue';
import ScrollBox from '@/components/ScrollBox.vue';
import PublicMapBubble from '@/components/publicmap/PublicMapBubble.vue';
import PublicMapLegend from '@/components/publicmap/PublicMapLegend.vue';
import PublicMapTableCard from '@/components/publicmap/PublicMapTableCard.vue';
import PublicMapVendors from '@/components/publicmap/PublicMapVendors.vue';
import { edgesIn, inView } from '@/components/publicmap/bubblePlacement';
import { hallLegend, tablePaints } from '@/components/publicmap/publicMapPaint';
import { useWideSheet } from '@/components/publicmap/useWideSheet';
import {
  publicDayLocations,
  publicSeatKey,
  publicSeats,
  type DayMapLegendItem,
  type PublicMapAnswer,
} from '@/components/daymap/dayMap';
import { useFloorplanImages, type FloorplanImageSource } from '@/components/layout/floorplanImages';
import type { SeatHalf } from '@/components/layout/layoutDrawing';
import { vendorPageAnswered } from '@/utils/currentPlace';
import { calendarToday } from '@/utils/marketGuide';
import {
  MAP_COULD_NOT_LOAD,
  dayInWords,
  fetchPublicMap,
  fetchPublicMapImage,
  mapPlace,
  shortDay,
  shownParts,
  tableCard,
  type ListedVendor,
  type MapPlace,
  type PickedHalf,
} from '@/utils/publicMap';
import { useFillsTheWindow } from '@/utils/useFillsTheWindow';

const route = useRoute();
const router = useRouter();

useFillsTheWindow();

const marketSlug = computed(() => String(route.params.marketSlug ?? ''));

let gone = false;

type State = 'loading' | 'not-found' | 'failed' | 'ready';
const state = ref<State>('loading');
const map = ref<PublicMapAnswer | null>(null);

let answeredFor = marketSlug.value;
watch(state, (now) => {
  answeredFor = marketSlug.value;
  vendorPageAnswered(answeredFor, now === 'not-found');
});

const titleBefore = document.title;
watch(map, (now) => {
  document.title = now ? `${now.marketName} map` : titleBefore;
});

let reads = 0;

async function load() {
  const read = ++reads;
  state.value = 'loading';
  const answer = await fetchPublicMap(marketSlug.value);
  if (read !== reads || gone) return;
  map.value = answer.map;
  state.value = answer.notFound ? 'not-found' : answer.failed ? 'failed' : 'ready';
}
void load();

const today = calendarToday();

const place = computed<MapPlace>(() =>
  map.value
    ? mapPlace(map.value, route.query, today)
    : { date: '', locationId: '', tableId: null, half: null },
);

async function goTo(next: MapPlace) {
  const rest = Object.fromEntries(
    Object.entries(route.query).filter(
      ([key]) => !['date', 'location', 'table', 'half'].includes(key),
    ),
  );
  await router.replace({
    query: {
      ...rest,
      date: next.date,
      location: next.locationId,
      ...(next.tableId ? { table: next.tableId } : {}),
      ...(next.tableId && next.half ? { half: next.half } : {}),
    },
  });
}

function chooseDay(date: string) {
  void goTo({ ...place.value, date });
}

function chooseLocation(locationId: string) {
  const location = map.value?.locations.find((l) => l.id === locationId);
  const keeps = location?.layout.tables.some((t) => t.id === place.value.tableId);
  void goTo({ ...place.value, locationId, tableId: keeps ? place.value.tableId : null });
}

function halfOfSeat(seatKey: string | null): PickedHalf | null {
  const half = seatKey ? seats.value.find((seat) => seat.key === seatKey)?.half : undefined;
  return half === 'left' || half === 'right' ? half : null;
}

function pick(tableId: string, seatKey: string | null) {
  void goTo({ ...place.value, tableId, half: halfOfSeat(seatKey) });
}

const imageSources = computed<FloorplanImageSource[]>(() => {
  const slug = marketSlug.value;
  return (map.value?.locations ?? [])
    .filter((location) => location.layout.hasImage)
    .map((location) => ({
      key: location.id,
      fetch: () => fetchPublicMapImage(slug, location.id),
    }));
});
const { open: image } = useFloorplanImages(
  imageSources,
  computed(() => place.value.locationId),
);

onUnmounted(() => {
  gone = true;
  vendorPageAnswered(answeredFor, false);
  document.title = titleBefore;
});

const locations = computed(() =>
  map.value
    ? publicDayLocations(map.value, (id) => (id === place.value.locationId ? image.value.url : ''))
    : [],
);
const seats = computed(() => (map.value ? publicSeats(map.value.seats, place.value.date) : []));
const NO_LEGEND: readonly DayMapLegendItem[] = [];
const openLocation = computed(
  () => locations.value.find((l) => l.id === place.value.locationId) ?? locations.value[0],
);
const legendItems = computed(() => hallLegend(openLocation.value, seats.value));
const paints = computed(() => tablePaints(locations.value));

const day = computed(() => dayInWords(place.value.date));
const card = computed(() => {
  const whole =
    map.value && place.value.tableId
      ? tableCard(map.value, place.value.date, place.value.tableId)
      : null;
  return whole ? shownParts(whole, place.value.half) : null;
});
const shownHalf = computed<PickedHalf | null>(() => {
  const parts = card.value?.halves ?? [];
  const side = parts.length === 1 ? parts[0]!.side : 'whole';
  return side === 'whole' ? null : side;
});
const pickedSeatKey = computed(() =>
  place.value.tableId && shownHalf.value && card.value?.halves[0]?.seat
    ? publicSeatKey({ tableId: place.value.tableId, half: shownHalf.value })
    : null,
);
const hallName = computed(() => openLocation.value?.name ?? '');
const cardPaint = computed(() =>
  place.value.tableId ? (paints.value.get(place.value.tableId) ?? null) : null,
);

const wide = useWideSheet();
const dayMap = ref<InstanceType<typeof DayMap> | null>(null);
const hall = ref<HTMLElement | null>(null);
const cardPart = ref<InstanceType<typeof PublicMapTableCard> | null>(null);
const moved = ref(0);
watch(
  () => image.value.pending,
  (now) => {
    if (!now) moved.value++;
  },
  { flush: 'post' },
);

const anchor = computed(() =>
  card.value && place.value.tableId
    ? { tableId: place.value.tableId, half: shownHalf.value ?? ('whole' as const) }
    : null,
);
const locate = (tableId: string, half: SeatHalf) => dayMap.value?.targetRect(tableId, half) ?? null;
const floating = () => dayMap.value?.floatingRects() ?? [];

async function closeCard() {
  const picked = anchor.value;
  if (!picked) return;
  const el = (cardPart.value?.$el as Element | undefined) ?? null;
  const focusWasIn = Boolean(el?.contains(document.activeElement));
  await goTo({ ...place.value, tableId: null });
  if (!focusWasIn) return;
  await nextTick();
  dayMap.value?.focusTarget(picked.tableId, picked.half);
}

function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || !card.value) return;
  const focused = document.activeElement;
  if (
    focused?.getAttribute('role') === 'combobox' &&
    focused.getAttribute('aria-expanded') === 'true'
  )
    return;
  event.preventDefault();
  void closeCard();
}
onMounted(() => window.addEventListener('keydown', onKeydown));
onUnmounted(() => window.removeEventListener('keydown', onKeydown));

const side = ref<HTMLElement | null>(null);
const cardBox = ref<InstanceType<typeof ScrollBox> | null>(null);
const cardBoxEl = () => (cardBox.value?.$el as Element | undefined) ?? null;
const vendorList = () =>
  side.value?.querySelector<HTMLElement>('[data-testid="public-map-vendors-list"]') ?? null;

function overlap(box: DOMRect, at: DOMRect): boolean {
  return at.top < box.bottom && at.bottom > box.top && at.left < box.right && at.right > box.left;
}

function underTheCard(el: Element): boolean {
  const box = cardBoxEl()?.getBoundingClientRect();
  return Boolean(box && overlap(box, el.getBoundingClientRect()));
}

function measureReach() {
  const box = cardBoxEl()?.getBoundingClientRect();
  const list = vendorList()?.getBoundingClientRect();
  const reach = box && list ? Math.max(0, box.bottom - list.top) : 0;
  side.value?.style.setProperty('--public-map-card-reach', `${reach}px`);
}

let reachObserver: ResizeObserver | null = null;
watch(
  cardBox,
  (box) => {
    reachObserver?.disconnect();
    reachObserver = null;
    if (box && typeof ResizeObserver !== 'undefined') {
      reachObserver = new ResizeObserver(measureReach);
      reachObserver.observe(box.$el as Element);
    }
    measureReach();
  },
  { flush: 'post' },
);
onUnmounted(() => reachObserver?.disconnect());

function onPanelFocus(event: FocusEvent) {
  const target = event.target as Element;
  const box = cardBoxEl();
  if (wide.value || !card.value || !box || box.contains(target)) return;
  if (!vendorList()?.contains(target)) {
    void closeCard();
    return;
  }
  const shown = card.value;
  requestAnimationFrame(() => {
    if (card.value === shown && document.activeElement === target && underTheCard(target))
      void closeCard();
  });
}

function keepTheFocusInSight() {
  const focused = document.activeElement;
  const box = cardBoxEl();
  if (!focused || !box || box.contains(focused) || !side.value?.contains(focused)) return;
  if (!underTheCard(focused)) return;
  measureReach();
  if (vendorList()?.contains(focused)) focused.scrollIntoView?.({ block: 'nearest' });
  if (!underTheCard(focused)) return;
  box.querySelector<HTMLElement>('[data-testid="public-map-card-close"]')?.focus();
}
watch(
  card,
  (now) => {
    if (now && !wide.value) requestAnimationFrame(keepTheFocusInSight);
  },
  { flush: 'post' },
);

const cardControls = (el: Element | undefined) =>
  el ? [...el.querySelectorAll<HTMLElement>('a[href], button')] : [];

watch(wide, async (nowWide) => {
  if (!card.value) return;
  const focused = document.activeElement;
  const at = cardControls(cardPart.value?.$el as Element | undefined).findIndex(
    (control) => control === focused,
  );
  await nextTick();
  if (at >= 0) {
    const controls = cardControls(cardPart.value?.$el as Element | undefined);
    (controls[at] ?? controls[0])?.focus();
  } else if (!nowWide) requestAnimationFrame(keepTheFocusInSight);
});

function onHallFocus(event: FocusEvent) {
  const target = event.target as Element;
  const bubble = () =>
    hall.value?.querySelector<HTMLElement>(
      '[data-testid="public-map-bubble"]:not(.public-map-bubble--hidden)',
    ) ?? null;
  if (!target.matches(':focus-visible')) return;
  if (!wide.value || !card.value || !bubble() || bubble()!.contains(target)) return;
  const shown = card.value;
  requestAnimationFrame(() => {
    const over = bubble();
    if (
      card.value === shown &&
      over &&
      document.activeElement === target &&
      overlap(over.getBoundingClientRect(), target.getBoundingClientRect())
    )
      void closeCard();
  });
}

async function openVendor(vendor: ListedVendor) {
  await goTo({
    ...place.value,
    locationId: vendor.locationId,
    tableId: vendor.tableId,
    half: halfOfSeat(vendor.key),
  });
  await nextTick();
  const area = hall.value?.getBoundingClientRect();
  const table = dayMap.value?.targetRect(vendor.tableId, 'whole');
  if (!area || !table) return;
  const seen = inView({ width: area.width, height: area.height }, edgesIn(area, table));
  if (!seen) dayMap.value?.fit();
}
</script>

<template>
  <div v-if="state === 'not-found'" data-testid="public-map-not-found">
    <PageNotFound />
  </div>
  <div v-else class="public-map" data-testid="public-map">
    <p v-if="state === 'loading'" class="public-map__loading" data-testid="public-map-loading">
      Loading…
    </p>

    <template v-else-if="state === 'failed'">
      <h1 class="public-map__title">Map</h1>
      <ReadFailed name="public-map" :message="MAP_COULD_NOT_LOAD" @retry="load" />
    </template>

    <template v-else-if="map">
      <div class="public-map__sheet">
        <div class="public-map__map" data-testid="public-map-map">
          <div class="public-map__bar">
            <div class="public-map__words">
              <h1 class="public-map__title" data-testid="public-map-heading">
                {{ map.marketName }}
              </h1>
              <p class="public-map__subtitle" data-testid="public-map-subtitle">Vendor map</p>
            </div>
            <div class="public-map__pickers">
              <label for="public-map-day" class="visually-hidden">Market day</label>
              <select
                id="public-map-day"
                class="field field--select public-map__select"
                name="public-map-day"
                :value="place.date"
                data-testid="public-map-day-select"
                @change="chooseDay(($event.target as HTMLSelectElement).value)"
              >
                <option v-for="date in map.dates" :key="date" :value="date">
                  {{ shortDay(date) }}
                </option>
              </select>
              <template v-if="locations.length > 1">
                <label for="public-map-location" class="visually-hidden">Location</label>
                <select
                  id="public-map-location"
                  class="field field--select public-map__select"
                  name="public-map-location"
                  :value="openLocation?.id"
                  data-testid="public-map-location-select"
                  @change="chooseLocation(($event.target as HTMLSelectElement).value)"
                >
                  <option v-for="location in locations" :key="location.id" :value="location.id">
                    {{ location.name }}
                  </option>
                </select>
              </template>
            </div>
          </div>

          <div
            ref="hall"
            class="public-map__hall"
            data-testid="public-map-hall"
            @focusin="onHallFocus"
          >
            <DayMap
              ref="dayMap"
              fills
              :locations="locations"
              :tableTypes="map.tableTypes"
              :locationId="place.locationId"
              :seats="seats"
              :picked="pickedSeatKey ?? place.tableId"
              :legend="NO_LEGEND"
              :imagePending="image.pending"
              :showImage="true"
              :imageInGrey="false"
              :imageFaded="false"
              @update:locationId="chooseLocation"
              @pick="pick"
              @viewed="moved++"
            >
              <template #legend>
                <PublicMapLegend :items="legendItems" />
              </template>
            </DayMap>
            <PublicMapBubble
              v-if="wide"
              :anchor="anchor"
              :locate="locate"
              :clearOf="floating"
              :moved="moved"
            >
              <PublicMapTableCard
                v-if="card"
                ref="cardPart"
                :card="card"
                :day="day"
                :hallName="hallName"
                :paint="cardPaint"
                @close="closeCard"
              />
            </PublicMapBubble>
          </div>
        </div>

        <div ref="side" class="public-map__side" @focusin="onPanelFocus">
          <div v-if="!wide" class="public-map__live" aria-live="polite">
            <ScrollBox
              v-if="card"
              ref="cardBox"
              class="public-map__card-box"
              testid="public-map-card-scroller"
            >
              <PublicMapTableCard
                ref="cardPart"
                class="public-map__card"
                :card="card"
                :day="day"
                :hallName="hallName"
                :paint="cardPaint"
                @close="closeCard"
              />
            </ScrollBox>
          </div>

          <PublicMapVendors
            class="public-map__vendors"
            :map="map"
            :date="place.date"
            :pickedTableId="shownHalf && !pickedSeatKey ? null : place.tableId"
            :pickedSeatKey="pickedSeatKey"
            :paints="paints"
            @open="openVendor"
          />
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.public-map {
  display: flex;
  flex: none;
  flex-direction: column;
  width: 100%;
  max-width: var(--workspace-max);
  height: calc(100dvh - var(--banner-h));
  margin: 0 auto;
  padding: var(--space-4) var(--space-4) var(--space-6);
  overflow: hidden;
  color: var(--mm-black);
}

.public-map__loading {
  margin: 0;
  padding: var(--space-12);
  text-align: center;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.public-map__sheet {
  position: relative;
  z-index: 1;
  display: grid;
  flex: 1 1 auto;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 3fr) minmax(0, 2fr);
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--mm-border-soft);
  border-radius: var(--radius-sheet);
  background: var(--mm-white);
  box-shadow: var(--shadow-float);
}

.public-map__map {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--layout-floor);
}

.public-map__bar {
  display: grid;
  flex: none;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-areas: 'title pickers';
  gap: var(--space-3) var(--space-4);
  padding: var(--space-6) var(--space-3) var(--space-4) var(--space-6);
}

.public-map__words {
  display: flex;
  grid-area: title;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}

.public-map__title {
  margin: 0;
  font-family: var(--font-ui);
  font-size: var(--text-2xl);
  font-weight: 600;
  line-height: 1.15;
  color: var(--mm-black);
  overflow-wrap: anywhere;
  text-decoration: underline;
  text-decoration-color: var(--layout-section-1-fill);
  text-decoration-thickness: 0.4em;
  text-underline-offset: -0.22em;
  text-decoration-skip-ink: none;
}

.public-map__subtitle {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-lg);
  line-height: 1.3;
  text-transform: lowercase;
  color: var(--mm-text-muted-on-beige);
}

.public-map__pickers {
  display: flex;
  grid-area: pickers;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
  margin-top: calc(-1 * var(--space-3));
}

.public-map__select {
  width: auto;
  min-width: 7.5rem;
  height: var(--control-height);
  border: 1px solid var(--mm-border-soft);
  border-radius: var(--radius-pill);
  box-shadow: var(--shadow-float);
  font-size: var(--text-sm);
}

.public-map__select:hover {
  border-color: var(--layout-section-1-edge);
}

.public-map__hall {
  display: grid;
  flex: 1 1 auto;
  grid-template-rows: minmax(0, 1fr);
  position: relative;
  min-height: 0;
}

.public-map__side {
  --public-map-card-reach: 0px;

  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border-block-start: 1px solid var(--mm-border-soft);
}

.public-map__live {
  position: absolute;
  inset: 0 0 auto;
  z-index: 3;
  display: flex;
  flex-direction: column;
  max-height: 100%;
}

.public-map__card-box {
  flex: 0 1 auto;
  border-block-end: 1px solid var(--mm-border-soft);
  background: var(--mm-white);
}

.public-map__card {
  padding: var(--space-4);
}

.public-map__vendors {
  flex: 1 1 auto;
  min-height: 0;
}

@media (width >= 1000px) {
  .public-map__sheet {
    grid-template-columns: minmax(0, 1fr) 21rem;
    grid-template-rows: minmax(0, 1fr);
  }

  .public-map__side {
    border-block-start: none;
    border-inline-start: 1px solid var(--mm-border-soft);
  }
}

@media (width <= 640px) {
  .public-map {
    padding: var(--space-3) var(--space-3) var(--space-6);
  }

  .public-map__bar {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      'pickers'
      'title';
  }

  .public-map__title {
    font-size: var(--text-xl);
  }
}
</style>
