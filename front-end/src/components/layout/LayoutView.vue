<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router';
import type {
  FloorplanObject,
  FloorplanTable,
  LocationObject,
  TableTypeObject,
} from '@/assets/types/datatypes';
import MarketFrame from '@/components/MarketFrame.vue';
import AppDialog from '@/components/AppDialog.vue';
import { api } from '@/utils/api';
import { useOpenMarket } from '@/utils/openMarket';
import { useUnsavedWork } from '@/utils/useUnsavedWork';
import { MarketAction, mayTake } from '@/utils/marketActions';
import { MarketPhase } from '@/assets/types/datatypes';
import { layoutPath, marketPath } from '@/utils/market';
import FloorplanUploader from './FloorplanUploader.vue';
import LayoutCalibration from './LayoutCalibration.vue';
import LayoutEditor from './LayoutEditor.vue';
import LayoutExportDialog from './LayoutExportDialog.vue';
import LayoutMap from './LayoutMap.vue';
import LayoutPanelSections from './LayoutPanelSections.vue';
import LayoutPanelSelection, { type Arrangement } from './LayoutPanelSelection.vue';
import LayoutPanelTable from './LayoutPanelTable.vue';
import LayoutPanelTypes from './LayoutPanelTypes.vue';
import LayoutPanelZones from './LayoutPanelZones.vue';
import LayoutToolCard from './LayoutToolCard.vue';
import { isAdding, type Tool } from './layoutTools';
import { rememberedChoice } from './layoutViewChoices';
import { metresAcross, pxPerMm, type Point } from './calibration';
import {
  NO_TABLE_FITS,
  saidAdded,
  saidArranged,
  saidRetyped,
  saidSectioned,
  saidRemoved,
  saidRowAdded,
  saidTurned,
  saidZoneRemoved,
  useAnnouncements,
} from './layoutAnnouncements';
import { layoutSections } from './layoutDrawing';
import { exportLayoutPng } from './exportLayoutPng';
import { LAYOUT_IS_FULL, placeTables } from './layoutFill';
import { STANDARD_TABLE, hallOf } from './layoutGeometry';
import { lengthMmOf, saidNoLength } from './layoutLength';
import { MAX_LAYOUT_TABLES, rowChoices, rowOnFrom, standingShapes } from './layoutRow';
import { saveLayout, saveLayoutOnUnload, type UploadedFloorplan } from './layoutSave';
import { turnSelection } from './layoutSelection';
import {
  LayoutNotSaved,
  holdingTypes,
  listSavedTypes,
  saveTableTypes,
  saveTypes,
  tablesOfEachType,
  typesWriteIsOut,
} from './layoutTypes';
import { heldBackSaid, useLayoutEditor } from './useLayoutEditor';
import { useFloorplanImages, type FloorplanImageSource } from './floorplanImages';

const route = useRoute();
const router = useRouter();
const marketId = computed(() => String(route.params.marketId ?? ''));
const locationId = computed(() => String(route.params.locationId ?? ''));
const { market, refresh } = useOpenMarket(marketId);
const editorTool = ref<Tool>('select');
const toolSectionId = ref<string | null>(null);
const toolTypeId = ref('');
const editorView = ref<InstanceType<typeof LayoutEditor> | null>(null);

function selectUnsectioned() {
  editor.select(unsectioned.value.map((table) => table.id));
  void editorView.value?.focusSelection();
}

const locations = computed<(LocationObject & { id: string })[]>(() =>
  (market.value?.setupObject?.locations ?? []).filter(
    (location): location is LocationObject & { id: string } =>
      Boolean(location.id) && location.name.trim() !== '',
  ),
);

const location = computed(() => locations.value.find((l) => l.id === locationId.value) ?? null);

watch(
  [market, locationId],
  () => {
    if (market.value && !locationId.value && locations.value.length) {
      void router.replace(layoutPath(market.value.id, locations.value[0].id));
    }
  },
  { immediate: true },
);

const editable = computed(() => mayTake(market.value, MarketAction.ChangeSetup));
const settled = computed(() => Boolean(market.value?.setupLockReason));
const followsPlan = computed(() => Boolean(floorplan.value?.followsPlan));
const seatsSettled = computed(() => settled.value && !followsPlan.value);
const saysFollowsPlan = computed(
  () => followsPlan.value || (settled.value && !floorplan.value && editsHere.value),
);
const FOLLOWS_THE_PLAN =
  "This layout follows the plan: place each section's tables, up to its count. The seats " +
  'themselves are settled.';
const archived = computed(() => market.value?.phase === MarketPhase.Archived);

const stored = computed<FloorplanObject | null>(
  () =>
    (market.value?.setupObject?.floorplans ?? []).find(
      (floorplan) => floorplan.locationId === locationId.value,
    ) ?? null,
);

const ownSections = () =>
  (market.value?.setupObject?.sections ?? []).filter(
    (section) => section.id && section.location?.id === locationId.value,
  );

const editor = useLayoutEditor({
  save: (layout, revision, ids) => saveLayout(marketId.value, layout, revision, ids),
  saveOnUnload: (layout, revision, ids) =>
    saveLayoutOnUnload(marketId.value, layout, revision, ids),
  onSaved: () => void refresh(),
  draft: () => !settled.value,
  may: () => editable.value,
  tableTypes: () => market.value?.setupObject?.tableTypes ?? [],
  sectionIds: () => ownSections().map((section) => section.id as string),
  counts: () => new Map(ownSections().map((section) => [section.id as string, section.count])),
});
const floorplan = editor.layout;
const saveState = editor.saveState;
const saveMessage = editor.saveMessage;

watch(stored, (held) => editor.adopt(held), { immediate: true });
watch(editable, (may) => {
  if (!may && editor.pending()) editor.reload(stored.value);
});
watch(settled, (now) => {
  if (!now) return;
  if (editor.pending()) editor.reload(stored.value);
  else editor.forgetUndo();
});
watch(locationId, () => {
  readId.value = null;
  editor.reload(stored.value);
  recalibrating.value = false;
  calibrationRefusal.value = '';
  stopReplacing();
});

onBeforeRouteUpdate(async () => {
  await editor.flush();
});
onBeforeRouteLeave(async () => {
  await editor.flush();
});
useUnsavedWork({
  unsaved: () => editor.pending(),
  sentence: "This layout's last changes are not saved. Leaving drops them.",
});

async function fetchFloorplanImage(id: string): Promise<Blob> {
  const { data } = await api.get<Blob>(`/floorplans/${encodeURIComponent(id)}`, {
    responseType: 'blob',
  });
  return data;
}

let replacementBytes: { id: string; blob: Blob } | null = null;

const imageSources = computed<FloorplanImageSource[]>(() => {
  const ids = (market.value?.setupObject?.floorplans ?? []).map((each) => each.imageGridfsId);
  const open = floorplan.value?.imageGridfsId;
  if (open && !ids.includes(open)) ids.push(open);
  return [...new Set(ids.filter((id): id is string => Boolean(id)))].map((id) => ({
    key: id,
    fetch: () => {
      const taken = replacementBytes;
      if (taken?.id !== id) return fetchFloorplanImage(id);
      replacementBytes = null;
      return Promise.resolve(taken.blob);
    },
  }));
});

const { open: image } = useFloorplanImages(
  imageSources,
  computed(() => floorplan.value?.imageGridfsId),
);
const imageUrl = computed(() => image.value.url);
const imageFailed = computed(() => image.value.failed);

const scaleText = computed(() => metresAcross(floorplan.value) ?? 'Not calibrated');
const calibrated = computed(() => Boolean(floorplan.value?.scalePxPerUnit));
const recalibrating = ref(false);

const showImage = rememberedChoice('showImage', true);
const imageInGrey = rememberedChoice('imageInGrey', true);
const imageFaded = rememberedChoice('imageFaded', true);
const imagePending = computed(() => image.value.pending && showImage.value);
const settingsOpen = ref(false);

const replacing = ref(false);
const replacement = ref<UploadedFloorplan | null>(null);
const { open: replacementImage } = useFloorplanImages(
  computed<FloorplanImageSource[]>(() => {
    const id = replacement.value?.gridfs_id;
    if (!id) return [];
    return [
      {
        key: id,
        fetch: async () => {
          const blob = await fetchFloorplanImage(id);
          if (replacement.value?.gridfs_id === id) replacementBytes = { id, blob };
          return blob;
        },
      },
    ];
  }),
  computed(() => replacement.value?.gridfs_id),
);
const replacementUrl = computed(() => replacementImage.value.url);
const replacementFailed = computed(() => replacementImage.value.failed);

const carriedLine = computed(() => {
  const old = floorplan.value;
  const next = replacement.value;
  if (!old?.referenceLineStart || !old.referenceLineEnd || !next) return null;
  const across = next.width / (old.imageWidth || next.width);
  const down = next.height / (old.imageHeight || next.height);
  const on = ([x, y]: [number, number]): [number, number] => [x * across, y * down];
  return { start: on(old.referenceLineStart), end: on(old.referenceLineEnd) };
});

const replaceError = ref('');

function startReplacing() {
  recalibrating.value = false;
  calibrationRefusal.value = '';
  dropReplacement();
  replacing.value = true;
}

function dropReplacement() {
  const unused = replacement.value?.gridfs_id;
  replacement.value = null;
  replacementBytes = null;
  replaceError.value = '';
  if (unused) void api.delete(`/floorplans/${encodeURIComponent(unused)}`).catch(() => {});
}

function onReplacement(image: UploadedFloorplan) {
  replacement.value = image;
}

function stopReplacing() {
  replacing.value = false;
  dropReplacement();
}
onUnmounted(dropReplacement);

async function onReplacementCalibrated(line: { start: Point; end: Point; lengthMm: number }) {
  const current = floorplan.value;
  const image = replacement.value;
  const scale = pxPerMm(line.start, line.end, line.lengthMm);
  if (!current || !image || scale === null) return;
  const round = (n: number) => Math.round(n * 10) / 10;
  replaceError.value = '';
  const saved = await editor.write(
    {
      ...current,
      imageGridfsId: image.gridfs_id,
      imageWidth: image.width,
      imageHeight: image.height,
      pdfPage: image.page ?? null,
      scalePxPerUnit: scale,
      referenceLineStart: [round(line.start[0]), round(line.start[1])],
      referenceLineEnd: [round(line.end[0]), round(line.end[1])],
      referenceLineLengthMm: line.lengthMm,
    },
    { rollBack: true, onRefused: (sentence) => (replaceError.value = sentence) },
  );
  if (!saved) return;
  replacement.value = null;
  replacing.value = false;
}

const sections = computed(() =>
  floorplan.value ? layoutSections(floorplan.value, market.value?.setupObject?.sections ?? []) : [],
);
const ownLaidOutSections = computed(() => sections.value.map(({ section }) => section));

const unsectioned = computed(() => {
  const placed = new Set(sections.value.flatMap(({ tables }) => tables.map((table) => table.id)));
  return (floorplan.value?.tables ?? []).filter((table) => !placed.has(table.id));
});

const { said, say } = useAnnouncements();

const status = ref('');
const held = () => (floorplan.value?.tables ?? []).map((table) => table.id).join(' ');
let statusOf = '';
function showStatus(words: string) {
  status.value = words;
  statusOf = held();
}
watch(held, (tables) => {
  if (tables !== statusOf) status.value = '';
});

function tablesOf(ids: readonly string[]) {
  const named = new Set(ids);
  return (floorplan.value?.tables ?? []).filter((table) => named.has(table.id));
}

function duplicateSelection() {
  const copies = editor.duplicate(editor.selection.value);
  if (!copies.length) {
    if (editor.selection.value.length && !tellHeldBack()) say(LAYOUT_IS_FULL);
    return;
  }
  editor.select(copies);
  if (!tellHeldBack()) say(saidAdded(tablesOf(copies), sections.value));
}

function tellHeldBack(): string | null {
  const held = heldBackSaid(editor, ownSections());
  if (!held) return null;
  showStatus(held);
  say(held);
  return held;
}

function rowOnFromTheSelection(count: number) {
  const [table] = tablesOf(editor.selection.value);
  const layout = floorplan.value;
  if (!table || !layout || editor.selection.value.length !== 1) return;
  const gapMm = lengthMmOf(rowChoices.gapCm);
  if (gapMm === null) {
    say(saidNoLength('gap'));
    return;
  }
  const sizeOf = (one: FloorplanTable) =>
    tableTypes.value.find((type) => type.id === one.tableTypeId) ?? STANDARD_TABLE;
  const poses = rowOnFrom(table, sizeOf(table), count, {
    gapMm,
    obstacles: standingShapes(layout, sizeOf),
    hall: hallOf(layout),
  }).slice(0, Math.max(0, MAX_LAYOUT_TABLES - layout.tables.length));
  const ids = editor.addTables(
    poses.map((pose) => ({
      sectionId: table.number === null ? null : table.sectionId,
      tableTypeId: table.tableTypeId,
      xMm: pose.xMm,
      yMm: pose.yMm,
      rotation: pose.rotation,
    })),
  );
  if (!tellHeldBack())
    say(ids.length ? saidRowAdded(tablesOf(ids), sections.value) : NO_TABLE_FITS);
}

function turnTheSelection() {
  turnSelection(editor, tableTypes.value, 90);
  say(saidTurned(tablesOf(editor.selection.value), 90, sections.value));
}

function arrangeSelection(how: Arrangement) {
  if (how === 'across' || how === 'down') editor.distribute(editor.selection.value, how);
  else editor.align(editor.selection.value, how);
  say(saidArranged(tablesOf(editor.selection.value), how));
}

function sectionSelection(sectionId: string | null) {
  const before = tablesOf(editor.selection.value);
  editor.setSection(editor.selection.value, sectionId);
  const section = market.value?.setupObject?.sections.find((one) => one.id === sectionId);
  if (!tellHeldBack()) say(saidSectioned(before, section?.name ?? null, sections.value));
}

function numberSelection(number: number) {
  const [table] = tablesOf(editor.selection.value);
  if (!table || !editor.setNumber(table.id, number)) return;
  const section = ownSections().find((one) => one.id === table.sectionId);
  say(`Numbered ${section?.name ?? 'the table'} ${number}`);
}

function typeSelection(tableTypeId: string) {
  const before = tablesOf(editor.selection.value);
  editor.setType(editor.selection.value, tableTypeId);
  const type = tableTypes.value.find((one) => one.id === tableTypeId);
  if (type) say(saidRetyped(before, type.name, sections.value));
}

function removeSelection() {
  const going = tablesOf(editor.selection.value);
  editor.removeTables(editor.selection.value);
  if (going.length) say(saidRemoved(going, sections.value));
}

watch(
  () => editor.selection.value.length,
  async (now, before) => {
    if (now > 0 || before === 0) return;
    if (!document.activeElement?.closest('[data-testid="layout-panel-selection"]')) return;
    await nextTick();
    if (document.activeElement && document.activeElement !== document.body) return;
    const next =
      document.querySelector<SVGElement>(
        '[data-testid="layout-map"] [data-table-id][tabindex="0"]',
      ) ?? document.querySelector<HTMLElement>('[data-testid="layout-toolbar"] [tabindex="0"]');
    next?.focus();
  },
  { flush: 'pre' },
);

const zonesCard = ref<InstanceType<typeof LayoutPanelZones> | null>(null);

function removeZone(id: string) {
  const zone = floorplan.value?.zones.find((one) => one.id === id);
  editor.removeZone(id);
  if (zone) say(saidZoneRemoved(zone.label));
}

async function flushLayout(): Promise<string | null> {
  const why = await editor.flush();
  return why === null ? null : `The market did not move, because the layout did not save. ${why}`;
}

async function reload() {
  await refresh();
  editor.reload(stored.value);
}

function onUploaded(image: UploadedFloorplan) {
  const imageFields = {
    imageGridfsId: image.gridfs_id,
    imageWidth: image.width,
    imageHeight: image.height,
    pdfPage: image.page ?? null,
  };
  const next: FloorplanObject = floorplan.value
    ? { ...floorplan.value, ...imageFields }
    : {
        id: crypto.randomUUID(),
        locationId: locationId.value,
        revision: 0,
        ...imageFields,
        tables: [],
        zones: [],
        sectionStyles: [],
        startingCounts: [],
      };
  void editor.write(next);
}

const calibrationRefusal = ref('');

const SERVER_EDGE_TOLERANCE_MM = 0.5;

function outsideAt(layout: FloorplanObject, scale: number): number {
  const width = (layout.imageWidth ?? 0) / scale;
  const depth = (layout.imageHeight ?? 0) / scale;
  return layout.tables.filter(
    (table) =>
      table.xMm < -SERVER_EDGE_TOLERANCE_MM ||
      table.yMm < -SERVER_EDGE_TOLERANCE_MM ||
      table.xMm > width + SERVER_EDGE_TOLERANCE_MM ||
      table.yMm > depth + SERVER_EDGE_TOLERANCE_MM,
  ).length;
}

async function onCalibrated(line: { start: Point; end: Point; lengthMm: number }) {
  const current = floorplan.value;
  const scale = pxPerMm(line.start, line.end, line.lengthMm);
  if (!current || scale === null) return;
  const outside = outsideAt(current, scale);
  if (outside) {
    calibrationRefusal.value =
      outside === 1
        ? 'At this scale 1 table would stand outside the floorplan. Draw the line again, or move it in first.'
        : `At this scale ${outside} tables would stand outside the floorplan. Draw the line again, or move them in first.`;
    return;
  }
  calibrationRefusal.value = '';
  const round = (n: number) => Math.round(n * 10) / 10;
  const saved = await editor.write(
    {
      ...current,
      scalePxPerUnit: scale,
      referenceLineStart: [round(line.start[0]), round(line.start[1])],
      referenceLineEnd: [round(line.end[0]), round(line.end[1])],
      referenceLineLengthMm: line.lengthMm,
    },
    { rollBack: true, onRefused: (sentence) => (calibrationRefusal.value = sentence) },
  );
  if (saved) recalibrating.value = false;
}

const showSaveState = computed(
  () => editsHere.value && (saveState.value !== 'idle' || Boolean(stored.value)),
);

const atADesk = ref(true);
let phoneWindow: MediaQueryList | null = null;
function readTheWindow() {
  atADesk.value = !phoneWindow?.matches;
}
onMounted(() => {
  phoneWindow = window.matchMedia('(width <= 640px)');
  phoneWindow.addEventListener('change', readTheWindow);
  readTheWindow();
});
onUnmounted(() => phoneWindow?.removeEventListener('change', readTheWindow));

const editsHere = computed(() => editable.value && atADesk.value);

const editing = computed(
  () => calibrated.value && editsHere.value && !recalibrating.value && !replacing.value,
);

const reading = computed(
  () =>
    calibrated.value &&
    !editing.value &&
    !(editsHere.value && (recalibrating.value || replacing.value)),
);

const readId = ref<string | null>(null);
const readTable = computed(
  () => (floorplan.value?.tables ?? []).find((table) => table.id === readId.value) ?? null,
);

const selectedTables = computed(() => {
  const ids = new Set(editor.selection.value);
  return (floorplan.value?.tables ?? []).filter((table) => ids.has(table.id));
});
const tableTypes = computed(() => market.value?.setupObject?.tableTypes ?? []);

const typeCounts = computed(() =>
  tablesOfEachType(market.value?.setupObject?.floorplans ?? [], floorplan.value),
);

const typesWriteOut = computed(() => typesWriteIsOut(marketId.value));

function writeTableTypes(types: TableTypeObject[]) {
  const id = marketId.value;
  return holdingTypes(id, async () => {
    const refused = await editor.flush();
    if (refused) throw new LayoutNotSaved(refused);
    await saveTableTypes(id, types);
    await refresh().catch(() => {});
  });
}

const typesOrganization = () =>
  market.value?.inOrganization ? (market.value.organizationId ?? null) : null;
const listSaved = () => listSavedTypes(typesOrganization());
const saveTheseTypes = (name: string) => saveTypes(name, tableTypes.value, typesOrganization());

const exportOpen = ref(false);
const exporting = ref(false);
const exportError = ref('');

function openExport() {
  exportError.value = '';
  exportOpen.value = true;
}

async function exportPng(choice: { withImage: boolean; withNumbers: boolean }) {
  const layout = floorplan.value;
  const place = location.value;
  if (!market.value || !layout || !place || exporting.value) return;
  exporting.value = true;
  exportError.value = '';
  try {
    await exportLayoutPng({
      market: {
        name: market.value.name,
        slug: market.value.slug,
        dates: (market.value.setupObject?.marketDates ?? []).map((day) => day.date),
      },
      location: place,
      layout,
      sections: market.value.setupObject?.sections ?? [],
      tableTypes: tableTypes.value,
      ...choice,
    });
    exportOpen.value = false;
  } catch {
    exportError.value = 'The PNG could not be made. Try again.';
  } finally {
    exporting.value = false;
  }
}
</script>

<template>
  <MarketFrame :market="market" :beforeTransition="flushLayout">
    <div v-if="market" class="layout-page" data-testid="layout-page">
      <header class="layout-head" data-testid="layout-head">
        <h2 class="layout-title">Layout</h2>
        <nav
          v-if="locations.length"
          class="layout-locations"
          aria-label="Locations"
          data-testid="layout-locations"
        >
          <RouterLink
            v-for="place in locations"
            :key="place.id"
            :to="layoutPath(market.id, place.id)"
            class="layout-location"
            :class="{ 'layout-location--here': place.id === locationId }"
            :aria-current="place.id === locationId ? 'page' : undefined"
            :data-testid="`layout-location-${place.id}`"
          >
            {{ place.name }}
          </RouterLink>
        </nav>
        <div class="layout-status">
          <template v-if="showSaveState && location">
            <p
              v-if="saveState === 'failed' || saveState === 'stale'"
              class="layout-save layout-save--failed"
              role="alert"
              data-testid="layout-save-state"
            >
              {{ saveMessage }}
              <button
                v-if="saveState === 'failed'"
                type="button"
                class="btn btn--secondary btn--compact"
                data-testid="layout-save-retry"
                @click="editor.retry()"
              >
                Retry
              </button>
              <button
                v-else
                type="button"
                class="btn btn--secondary btn--compact"
                data-testid="layout-save-reload"
                @click="reload"
              >
                Reload
              </button>
            </p>
            <p v-else class="layout-save" role="status" data-testid="layout-save-state">
              {{ saveState === 'saving' ? 'Saving…' : 'Saved' }}
            </p>
          </template>
          <p v-if="location && floorplan" class="layout-scale" data-testid="layout-scale">
            {{ scaleText }}
          </p>
          <button
            v-if="location && calibrated"
            type="button"
            class="btn btn--secondary"
            data-testid="layout-export-open"
            @click="openExport"
          >
            Export PNG
          </button>
          <button
            v-if="editing"
            type="button"
            class="btn btn--secondary"
            data-testid="layout-settings-open"
            @click="settingsOpen = true"
          >
            Layout settings
          </button>
          <RouterLink
            :to="marketPath(market.id, 'setup')"
            class="btn btn--secondary"
            data-testid="layout-back-to-setup"
          >
            Back to Market Setup
          </RouterLink>
        </div>
      </header>

      <p
        v-if="settled && !archived && saysFollowsPlan"
        class="note"
        data-testid="layout-follows-plan"
      >
        {{ FOLLOWS_THE_PLAN }}
      </p>
      <p v-else-if="settled && !archived" class="note" data-testid="layout-setup-settled">
        {{ market.setupLockReason }}
      </p>

      <p v-if="!locations.length" class="layout-empty" data-testid="layout-no-locations">
        Name a location on Market Setup's Location setup card to lay it out.
      </p>
      <p v-else-if="locationId && !location" class="layout-empty" data-testid="layout-no-location">
        This location is not one of the market's.
      </p>

      <div v-else-if="location" class="layout-columns">
        <section class="layout-map-column" :aria-label="`${location.name}'s floorplan`">
          <template v-if="!floorplan?.imageGridfsId">
            <FloorplanUploader
              v-if="editsHere"
              :marketId="market.id"
              :busy="saveState === 'saving'"
              @uploaded="onUploaded"
            />
            <p v-else class="layout-empty" data-testid="layout-no-floorplan">
              No floorplan has been uploaded for {{ location.name }} yet.
            </p>
          </template>
          <template v-else-if="editsHere && replacing">
            <p
              v-if="replaceError"
              class="layout-replace-error"
              role="alert"
              data-testid="layout-replace-error"
            >
              {{ replaceError }}
            </p>
            <template v-if="!replacement || !replacementUrl">
              <FloorplanUploader
                v-if="!replacement"
                :marketId="market.id"
                :busy="saveState === 'saving'"
                @uploaded="onReplacement"
              />
              <p
                v-else-if="replacementFailed"
                class="layout-empty"
                data-testid="layout-image-failed"
              >
                The new image could not be shown. Choose it again, or keep the current one.
              </p>
              <p v-else class="layout-empty" data-testid="layout-replace-loading">
                Showing the new image…
              </p>
              <div class="layout-card-actions">
                <button
                  v-if="replacementFailed"
                  type="button"
                  class="btn btn--secondary"
                  data-testid="layout-replace-again"
                  @click="startReplacing"
                >
                  Choose another image
                </button>
                <button
                  type="button"
                  class="btn btn--secondary"
                  data-testid="layout-replace-cancel"
                  @click="stopReplacing"
                >
                  Keep the current image
                </button>
              </div>
            </template>
            <LayoutCalibration
              v-else
              :key="replacement.gridfs_id"
              :imageUrl="replacementUrl"
              :imageWidth="replacement.width"
              :imageHeight="replacement.height"
              :locationName="location.name"
              :start="carriedLine?.start"
              :end="carriedLine?.end"
              :lengthMm="floorplan.referenceLineLengthMm"
              :busy="saveState === 'saving'"
              cancellable
              cancelLabel="Keep the current image"
              @set="onReplacementCalibrated"
              @cancel="stopReplacing"
            />
          </template>
          <template v-else-if="calibrated && !(editsHere && recalibrating)">
            <p v-if="imageFailed" class="layout-empty" data-testid="layout-image-failed">
              The floorplan's image could not be shown. Reload the page to try again.
            </p>
            <LayoutEditor
              v-if="editing"
              :editor="editor"
              :locationName="location.name"
              :sections="market.setupObject?.sections ?? []"
              :tableTypes="tableTypes"
              :imageUrl="imageUrl"
              :imagePending="imagePending"
              v-model:showImage="showImage"
              v-model:imageInGrey="imageInGrey"
              v-model:imageFaded="imageFaded"
              :settled="seatsSettled"
              :fill="(request) => placeTables(marketId, request)"
              @announce="say"
              @status="showStatus"
              @zoneAdded="zonesCard?.focusZone($event)"
              @tool="editorTool = $event"
              ref="editorView"
              v-model:sectionId="toolSectionId"
              v-model:typeId="toolTypeId"
            />
            <div
              v-else
              class="layout-map-frame"
              :style="{
                aspectRatio: `${floorplan.imageWidth ?? 1} / ${floorplan.imageHeight ?? 1}`,
              }"
            >
              <LayoutMap
                :layout="floorplan"
                :locationName="location.name"
                :sections="market.setupObject?.sections ?? []"
                :tableTypes="tableTypes"
                :imageUrl="imageUrl"
                :imagePending="imagePending"
                :showImage="showImage"
                :imageInGrey="imageInGrey"
                :imageFaded="imageFaded"
                mode="read"
                :selection="readTable ? [readTable.id] : []"
                @activate="readId = $event"
                @focused="readId = $event"
              />
            </div>
          </template>
          <p v-else-if="imageFailed" class="layout-empty" data-testid="layout-image-failed">
            The floorplan's image could not be shown. Reload the page to try again.
          </p>
          <LayoutCalibration
            v-else-if="imageUrl && editsHere"
            :key="`${floorplan.id}-${floorplan.imageGridfsId}`"
            :imageUrl="imageUrl"
            :imageWidth="floorplan.imageWidth ?? 1"
            :imageHeight="floorplan.imageHeight ?? 1"
            :locationName="location.name"
            :start="floorplan.referenceLineStart"
            :end="floorplan.referenceLineEnd"
            :lengthMm="floorplan.referenceLineLengthMm"
            :busy="saveState === 'saving'"
            :cancellable="calibrated"
            :refusal="calibrationRefusal"
            @set="onCalibrated"
            @cancel="
              recalibrating = false;
              calibrationRefusal = '';
            "
          />
          <img
            v-else-if="imageUrl"
            :src="imageUrl"
            class="layout-image"
            :alt="`${location.name}'s floorplan`"
            data-testid="layout-image"
          />
        </section>

        <aside class="layout-panel" aria-label="Layout details">
          <section v-if="!floorplan?.imageGridfsId" class="layout-card">
            <p class="layout-card-text" data-testid="layout-panel-start">
              <template v-if="editsHere">
                Upload the venue's floorplan for {{ location.name }} to start.
              </template>
              <template v-else>{{ location.name }} has no layout yet.</template>
            </p>
          </section>
          <section v-else-if="!calibrated && editsHere" class="layout-card">
            <h2 class="layout-card-title">Set the scale</h2>
            <p class="layout-card-text">
              Draw a line over something of known length, then type its length, so every table is
              drawn at its true size.
            </p>
          </section>
          <template v-else-if="calibrated">
            <LayoutPanelTable
              v-if="reading"
              class="layout-card"
              :table="readTable"
              :sections="sections"
              :tableTypes="tableTypes"
              :phone="!atADesk"
            />
            <LayoutPanelSections
              class="layout-card layout-card--info"
              :locationName="location.name"
              :sections="sections"
              :unsectioned="unsectioned.length"
              :startingCounts="floorplan?.startingCounts ?? []"
              :editable="editing"
              :settled="seatsSettled"
              :followsPlan="followsPlan"
              @color="(sectionId, color) => editor.setSectionStyle(sectionId, { color })"
              @renumber="editor.renumber($event)"
              @selectUnsectioned="selectUnsectioned"
            />
            <p
              v-if="editing && status"
              class="layout-card layout-fill-status"
              data-testid="layout-status"
            >
              {{ status }}
            </p>
            <LayoutToolCard
              v-if="editing && isAdding(editorTool)"
              v-model:sectionId="toolSectionId"
              v-model:typeId="toolTypeId"
              :tool="editorTool"
              :sections="ownLaidOutSections"
              :tableTypes="tableTypes"
              :rowClosed="editorView?.rowClosed ?? false"
              @flip="editorView?.flipRow()"
              @fillInView="editorView?.fillInView()"
            />
            <LayoutPanelZones
              v-if="editing && editorTool === 'zone'"
              ref="zonesCard"
              class="layout-card"
              :zones="floorplan?.zones ?? []"
              @label="editor.setZoneLabel"
              @remove="removeZone"
            />
            <LayoutPanelSelection
              v-if="editing && editorTool === 'select'"
              class="layout-card"
              :tables="selectedTables"
              :sections="sections"
              :tableTypes="tableTypes"
              :settled="seatsSettled"
              :typesSettled="settled"
              :followsPlan="followsPlan"
              @turn="turnTheSelection"
              @remove="removeSelection"
              @duplicate="duplicateSelection"
              @arrange="arrangeSelection"
              @section="sectionSelection"
              @type="typeSelection"
              @row="rowOnFromTheSelection"
              @number="numberSelection"
            />
            <section
              v-if="atADesk && !editing"
              class="layout-card"
              data-testid="layout-panel-floorplan"
            >
              <h2 class="layout-card-title">Floorplan</h2>
              <p class="layout-card-text">{{ location.name }}'s floorplan reads {{ scaleText }}.</p>
              <label class="layout-tick">
                <input v-model="showImage" type="checkbox" data-testid="layout-show-image" />
                <span>Show the floorplan</span>
              </label>
              <label class="layout-tick">
                <input
                  v-model="imageInGrey"
                  type="checkbox"
                  :disabled="!showImage"
                  data-testid="layout-image-grey"
                />
                <span>Greyscale</span>
              </label>
              <label class="layout-tick">
                <input
                  v-model="imageFaded"
                  type="checkbox"
                  :disabled="!showImage"
                  data-testid="layout-image-faded"
                />
                <span>Faded</span>
              </label>
            </section>
            <p v-if="reading && !atADesk" class="layout-phone-hint" data-testid="layout-phone-hint">
              Pinch to zoom, drag to look around, tap a table to read it. The layout is edited at a
              desk.
            </p>
          </template>
        </aside>
      </div>
      <AppDialog
        v-if="editing && location"
        :open="settingsOpen"
        title="Layout settings"
        testid="layout-settings"
        size="wide"
        scroll="body"
        @close="settingsOpen = false"
      >
        <div class="layout-settings">
          <div class="layout-settings__column">
            <LayoutPanelTypes
              class="layout-settings__section"
              :tableTypes="tableTypes"
              :counts="typeCounts"
              :settled="settled"
              :save="writeTableTypes"
              :writeOut="typesWriteOut"
              :listSaved="listSaved"
              :saveAs="saveTheseTypes"
            />
            <section
              class="layout-settings__section"
              aria-labelledby="layout-settings-floorplan"
              data-testid="layout-panel-floorplan"
            >
              <h2 id="layout-settings-floorplan" class="layout-card-title">Floorplan image</h2>
              <p class="layout-card-text">{{ location.name }}'s floorplan reads {{ scaleText }}.</p>
              <div v-if="!recalibrating && !replacing" class="layout-card-actions">
                <button
                  type="button"
                  class="btn btn--secondary"
                  data-testid="layout-replace-image"
                  @click="
                    settingsOpen = false;
                    startReplacing();
                  "
                >
                  Replace the image
                </button>
                <button
                  type="button"
                  class="btn btn--secondary"
                  data-testid="layout-recalibrate"
                  @click="
                    settingsOpen = false;
                    recalibrating = true;
                  "
                >
                  Recalibrate
                </button>
              </div>
            </section>
          </div>
        </div>
      </AppDialog>
      <LayoutExportDialog
        v-if="location"
        :open="exportOpen"
        :locationName="location.name"
        :busy="exporting"
        :error="exportError"
        @close="exportOpen = false"
        @export="exportPng"
      />
      <p
        v-if="editing"
        class="visually-hidden"
        role="status"
        aria-live="polite"
        data-testid="layout-announcement"
      >
        {{ said }}
      </p>
    </div>
  </MarketFrame>
</template>

<style scoped>
.layout-page {
  align-self: stretch;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-6);
  container-type: inline-size;
  min-width: 0;
}

.layout-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3) var(--space-4);
  margin: calc(-1 * var(--space-6)) calc(-1 * var(--space-6)) 0;
  padding: var(--space-4) var(--space-6);
  border-bottom: 1px solid var(--mm-border);
}

.layout-title {
  margin: 0;
  font-family: var(--font-display);
  font-size: var(--text-xl);
  font-weight: 400;
}

.layout-locations {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
  padding: var(--space-1);
  border-radius: var(--radius-card);
  background: var(--mm-beige);
}

.layout-location {
  display: inline-flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
  min-height: var(--target-min);
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-control);
  background: var(--mm-beige);
  font-size: var(--text-sm);
  color: var(--mm-black);
  text-align: center;
  text-decoration: none;
}

.layout-location:hover {
  background: var(--mm-beige-hover);
}

.layout-location--here,
.layout-location--here:hover {
  background: var(--mm-white);
  box-shadow: var(--shadow-card);
}

.layout-location--here:focus-visible {
  box-shadow: var(--focus-halo), var(--shadow-card);
}

.layout-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin-left: auto;
}

.layout-save,
.layout-scale {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-text-muted);
}

.layout-save--failed {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  color: var(--mm-text-red-on-tint);
}

.layout-scale {
  color: var(--mm-black);
}

.layout-empty {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.layout-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  align-items: start;
  gap: var(--space-6);
}

@container (width < 1100px) {
  .layout-columns {
    grid-template-columns: minmax(0, 1fr);
  }
}

.layout-map-column {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
}

.layout-image {
  display: block;
  width: 100%;
  height: auto;
  max-height: 70vh;
  object-fit: contain;
  background: var(--layout-floor);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
}

.layout-map-frame {
  width: 100%;
  overflow: hidden;
  background: var(--layout-floor);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
}

.layout-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.layout-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-card);
  background: var(--mm-white);
  box-shadow: var(--shadow-card);
}

.layout-settings {
  display: flex;
  flex-direction: column;
}

.layout-settings__column {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  min-width: 0;
}

.layout-settings__section {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-3);
}

.layout-settings__section + .layout-settings__section {
  padding-top: var(--space-6);
  border-top: 1px solid var(--mm-border);
}

.layout-card--info {
  background: var(--mm-beige);
  box-shadow: none;
  border: 1px solid var(--mm-border);
}

.layout-card-title {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 600;
}

.layout-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.layout-tick {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: var(--target-min);
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.layout-replace-error {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-text-red-on-tint);
}

.layout-card-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--mm-black);
}

.layout-phone-hint {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

@media (width <= 640px) {
  .layout-page {
    padding: var(--space-4);
  }

  .layout-head {
    margin: calc(-1 * var(--space-4)) calc(-1 * var(--space-4)) 0;
    padding: var(--space-4);
  }
}
</style>
