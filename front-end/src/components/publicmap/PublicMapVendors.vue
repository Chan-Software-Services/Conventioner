<script setup lang="ts">
import { computed, ref } from 'vue';
import ScrollBox from '@/components/ScrollBox.vue';
import SearchPicker, { type PickerGroup, type PickerOption } from '@/components/SearchPicker.vue';
import type { PublicMapAnswer } from '@/components/daymap/dayMap';
import { NO_VENDORS_LISTED, mapListing, type ListedVendor } from '@/utils/publicMap';
import type { TablePaint } from './publicMapPaint';
import { findsVendor, publicVendorEntries } from './publicMapSearch';

const props = defineProps<{
  map: PublicMapAnswer;
  date: string;
  pickedTableId: string | null;
  pickedSeatKey: string | null;
  paints: ReadonlyMap<string, TablePaint>;
}>();

const emit = defineEmits<{ open: [vendor: ListedVendor] }>();

const listed = computed(() => mapListing(props.map, props.date));
const entries = computed(
  () => new Map(publicVendorEntries(props.map, props.date).map((entry) => [entry.key, entry])),
);

const where = (vendor: ListedVendor) => `Table ${vendor.code}, ${vendor.locationName}`;
const groups = computed<PickerGroup[]>(() => [
  {
    options: listed.value.map((vendor) => ({
      value: vendor.key,
      label: vendor.name,
      detail: where(vendor),
    })),
  },
]);

function finds(option: PickerOption, words: string): boolean {
  const entry = entries.value.get(option.value);
  return entry !== undefined && findsVendor(entry, words);
}

function pick(key: string | string[]) {
  const vendor = listed.value.find((listedVendor) => listedVendor.key === key);
  if (vendor) emit('open', vendor);
}

const isPicked = (vendor: ListedVendor) =>
  props.pickedSeatKey !== null
    ? vendor.key === props.pickedSeatKey
    : vendor.tableId === props.pickedTableId;

function codeStyle(tableId: string): Record<string, string> | undefined {
  const paint = props.paints.get(tableId);
  return paint && { background: paint.fill, borderColor: paint.edge };
}

const scrolled = ref(false);
function onScroll(event: Event) {
  const scroller = event.target as HTMLElement;
  if (scroller.dataset.testid === 'public-map-vendors-list')
    scrolled.value = scroller.scrollTop > 0;
}
</script>

<template>
  <aside class="public-map-vendors" aria-label="Vendors" data-testid="public-map-vendors">
    <div class="public-map-vendors__find">
      <SearchPicker
        class="public-map-vendors__search"
        modelValue=""
        :groups="groups"
        :finds="finds"
        label="Find a vendor"
        placeholder="Name, table, website or Instagram"
        testid="public-map-find"
        :cap="8"
        noneWord="No vendor"
        clearsOnChoice
        listOver
        @update:modelValue="pick"
      />
    </div>

    <div class="public-map-vendors__body" @scroll.capture="onScroll">
      <ScrollBox
        class="public-map-vendors__scroll"
        fieldsLeaveTheStop
        testid="public-map-vendors-list"
      >
        <ul v-if="listed.length" class="public-map-vendors__rows">
          <li v-for="vendor in listed" :key="vendor.key" class="public-map-vendors__row">
            <button
              type="button"
              class="public-map-vendors__vendor"
              :aria-current="isPicked(vendor) ? 'true' : undefined"
              data-testid="public-map-vendor"
              @click="emit('open', vendor)"
            >
              <span
                class="public-map-vendors__code"
                :style="codeStyle(vendor.tableId)"
                aria-hidden="true"
                data-testid="public-map-vendor-code"
                >{{ vendor.code }}</span
              >
              <span class="public-map-vendors__words">
                <span class="public-map-vendors__name" data-testid="public-map-vendor-name">{{
                  vendor.name
                }}</span>
                <span class="public-map-vendors__seat"
                  ><span class="visually-hidden">Table {{ vendor.code }}, </span
                  >{{ vendor.locationName }}</span
                >
              </span>
            </button>
          </li>
        </ul>
        <p v-else class="public-map-vendors__empty" data-testid="public-map-vendors-empty">
          {{ NO_VENDORS_LISTED }}
        </p>
      </ScrollBox>
      <div
        v-if="scrolled"
        class="public-map-vendors__fade"
        aria-hidden="true"
        data-testid="public-map-vendors-fade"
      ></div>
    </div>
  </aside>
</template>

<style scoped>
.public-map-vendors {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

.public-map-vendors__find {
  position: relative;
  z-index: 2;
  flex: none;
  padding: var(--space-4) var(--space-4) var(--space-2);
}

.public-map-vendors__search :deep(.field-label) {
  font-family: var(--font-display);
  font-size: var(--text-md);
  color: var(--mm-black);
}

.public-map-vendors__search :deep(.field) {
  padding-inline: var(--space-4);
  border: 1px solid var(--mm-border-soft);
  border-radius: var(--radius-pill);
  background: var(--mm-white);
}

.public-map-vendors__body {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
}

.public-map-vendors__scroll {
  flex: 1 1 auto;
}

.public-map-vendors__scroll :deep(.scroll-box__scroller) {
  /* stylelint-disable-next-line csstools/value-no-unknown-custom-properties -- declared by PublicMapView, which holds this panel */
  scroll-padding-top: var(--public-map-card-reach);
}

.public-map-vendors__rows {
  margin: 0;
  padding: var(--space-3) var(--space-4) var(--space-4);
  list-style: none;
}

.public-map-vendors__row + .public-map-vendors__row {
  border-block-start: 1px solid var(--layout-floor);
}

.public-map-vendors__empty {
  margin: 0;
  padding: var(--space-2) var(--space-4) var(--space-4);
  color: var(--mm-text-muted);
}

.public-map-vendors__vendor {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-3);
  width: 100%;
  min-height: var(--target-min);
  padding: var(--space-2);
  border: 2px solid transparent;
  border-radius: var(--radius-card);
  background: none;
  color: var(--mm-black);
  font: inherit;
  text-align: start;
  cursor: pointer;
  overflow-wrap: anywhere;
}

.public-map-vendors__vendor[aria-current='true'] {
  border-color: var(--mm-yellow);
}

.public-map-vendors__vendor:hover .public-map-vendors__name {
  text-decoration: underline;
  text-decoration-color: var(--mm-yellow);
  text-decoration-thickness: 2px;
  text-underline-offset: 3px;
}

.public-map-vendors__code {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: calc(var(--space-8) + var(--space-3));
  max-width: 100%;
  min-height: var(--space-6);
  padding-inline: var(--space-2);
  border: 1.5px solid var(--mm-border-soft);
  border-radius: var(--radius-bubble);
  background: var(--layout-floor);
  font-size: var(--text-xs);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.public-map-vendors__words {
  display: flex;
  flex: 1 1 10rem;
  flex-direction: column;
  gap: var(--space-hairline);
  min-width: 0;
}

.public-map-vendors__name {
  font-weight: 600;
}

.public-map-vendors__seat {
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.public-map-vendors__fade {
  position: absolute;
  inset-inline: 0;
  top: 0;
  z-index: 1;
  height: var(--space-8);
  background: linear-gradient(to bottom, var(--mm-white), transparent);
  pointer-events: none;
  mask-image: linear-gradient(to bottom, var(--mm-black), transparent);
}
</style>
