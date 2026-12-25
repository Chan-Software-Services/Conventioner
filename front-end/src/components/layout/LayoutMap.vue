<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import type { FloorplanObject, SectionObject, TableTypeObject } from '@/assets/types/datatypes';
import LayoutMapTable, { type DrawnHalf } from './LayoutMapTable.vue';
import {
  NO_SECTION_PAINT,
  layoutSections,
  mapName,
  seatPaint,
  tableName,
  textWidthPx,
  type LayoutSection,
  type MapSeat,
  type SeatHalf,
} from './layoutDrawing';
import {
  OUTLINE_OUT_PX,
  OUTLINE_WIDTH_PX,
  STANDARD_TABLE,
  TAP_REACH_PX,
  TAP_SLOP_PX,
  distanceToTable,
  grownTable,
  halfAt,
  halfTable,
  hallOf,
  keptView,
  nearestInDirection,
  numberSizePx,
  pannedView,
  pinchedView,
  sectionLabelAt,
  seenView,
  tableBounds,
  unionOf,
  zoomedView,
  type Bounds,
  type Direction,
  type PointPx,
  type ViewMm,
} from './layoutGeometry';

export interface MapView {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export interface MapGuide {
  x1Mm: number;
  y1Mm: number;
  x2Mm: number;
  y2Mm: number;
}

const props = withDefaults(
  defineProps<{
    layout: FloorplanObject;
    locationName: string;
    sections: readonly SectionObject[];
    tableTypes: readonly TableTypeObject[];
    mode: 'read' | 'edit' | 'print';
    imageUrl?: string;
    imagePending?: boolean;
    showImage?: boolean;
    imageInGrey?: boolean;
    imageFaded?: boolean;
    view?: MapView | null;
    selection?: readonly string[];
    guides?: readonly MapGuide[];
    carried?: readonly string[];
    numbers?: boolean;
    seats?: readonly MapSeat[] | null;
    marked?: readonly string[];
  }>(),
  {
    imageUrl: '',
    showImage: undefined,
    imageInGrey: true,
    imageFaded: true,
    view: null,
    selection: () => [],
    guides: () => [],
    carried: () => [],
    numbers: true,
    seats: null,
    marked: () => [],
  },
);

const emit = defineEmits<{
  activate: [tableId: string];
  activateSeat: [seatKey: string];
  focused: [tableId: string];
  viewed: [];
}>();

const interactive = computed(() => props.mode !== 'print');
const imageShown = computed(() => props.showImage ?? props.mode !== 'print');
const hall = computed(() => hallOf(props.layout));
const typeById = computed(() => new Map(props.tableTypes.map((type) => [type.id, type])));
const drawnSections = computed(() => layoutSections(props.layout, props.sections));

const whole = computed<MapView>(() => {
  if (hall.value) return { xMm: 0, yMm: 0, ...hall.value };
  const box = unionOf(
    props.layout.tables.map((table) =>
      tableBounds(table, typeById.value.get(table.tableTypeId) ?? STANDARD_TABLE),
    ),
  );
  if (!box) return { xMm: 0, yMm: 0, widthMm: 10_000, heightMm: 10_000 };
  return {
    xMm: box.left - 1000,
    yMm: box.top - 1000,
    widthMm: box.right - box.left + 2000,
    heightMm: box.bottom - box.top + 2000,
  };
});

const looked = ref<ViewMm | null>(null);

const shown = computed<MapView>(() => props.view ?? looked.value ?? whole.value);

const svg = ref<SVGSVGElement | null>(null);
const box = ref<{ width: number; height: number } | null>(null);
let resize: ResizeObserver | null = null;

function measure() {
  const el = svg.value;
  if (!el) return;
  const { width, height } = el.getBoundingClientRect();
  box.value = width > 0 && height > 0 ? { width, height } : null;
}

const typeLoaded = ref(0);

onMounted(() => {
  measure();
  if (svg.value && typeof ResizeObserver !== 'undefined') {
    resize = new ResizeObserver(measure);
    resize.observe(svg.value);
  }
  void document.fonts?.ready.then(() => {
    typeLoaded.value += 1;
  });
});
onBeforeUnmount(() => resize?.disconnect());

const scale = computed(() => {
  const view = shown.value;
  if (box.value) return Math.min(box.value.width / view.widthMm, box.value.height / view.heightMm);
  return 1000 / view.widthMm;
});
const mmPerPx = computed(() => 1 / scale.value);

const byHand = computed(() => props.mode === 'read' && !props.view);

const wholeSeen = computed(() =>
  seenView(whole.value, box.value?.width ?? 0, box.value?.height ?? 0),
);

const zoomedIn = computed(
  () => looked.value !== null && looked.value.widthMm < wholeSeen.value.widthMm * 0.999,
);

function look(view: ViewMm) {
  const width = box.value?.width ?? 0;
  if (width <= 0) return;
  const kept = keptView(view, wholeSeen.value, width);
  looked.value = kept.widthMm >= wholeSeen.value.widthMm * 0.999 ? null : kept;
}

const ZOOM_STEP = 1.5;
const WHEEL_ZOOM_PX = 25;

function zoomBy(factor: number, at?: PointPx) {
  const width = box.value?.width ?? 0;
  const height = box.value?.height ?? 0;
  if (!byHand.value || width <= 0) return;
  look(
    zoomedView(
      looked.value ?? wholeSeen.value,
      factor,
      at ?? { x: width / 2, y: height / 2 },
      width,
    ),
  );
}

const zoomIn = () => zoomBy(ZOOM_STEP);
const zoomOut = () => zoomBy(1 / ZOOM_STEP);
function fit() {
  looked.value = null;
}

function onWheel(event: WheelEvent) {
  if (!byHand.value || !(event.ctrlKey || event.metaKey)) return;
  event.preventDefault();
  const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
  const by = Math.min(Math.max(event.deltaY * unit, -WHEEL_ZOOM_PX), WHEEL_ZOOM_PX);
  zoomBy(Math.exp(-by * 0.01), onBox(event));
}

watch(box, (now, before) => {
  const view = looked.value;
  if (!view || !now || !before) return;
  const widthMm = view.widthMm * (now.width / before.width);
  const heightMm = (widthMm * now.height) / now.width;
  look({
    xMm: view.xMm + (view.widthMm - widthMm) / 2,
    yMm: view.yMm + (view.heightMm - heightMm) / 2,
    widthMm,
    heightMm,
  });
});

watch(
  () => {
    const view = shown.value;
    const size = box.value ? `${box.value.width} ${box.value.height}` : '';
    return `${view.xMm} ${view.yMm} ${view.widthMm} ${view.heightMm} ${size}`;
  },
  () => emit('viewed'),
  { flush: 'post' },
);

const pointers = new Map<number, PointPx>();
let hand: { start: ViewMm; from: Map<number, PointPx>; moved: boolean } | null = null;
let notATap = false;
let pressEnded = -Infinity;
const CLICK_AFTER_PRESS_MS = 1000;
let touchTapRead = false;

function onBox(event: MouseEvent): PointPx {
  const rect = svg.value!.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function rehand() {
  const view = looked.value ?? wholeSeen.value;
  hand = pointers.size
    ? { start: view, from: new Map(pointers), moved: hand?.moved ?? false }
    : null;
}

function onPointerDown(event: PointerEvent) {
  if (!byHand.value || (event.pointerType === 'mouse' && event.button !== 0)) return;
  if (!pointers.size) {
    notATap = false;
    touchTapRead = false;
  }
  pointers.set(event.pointerId, onBox(event));
  if (pointers.size > 1) notATap = true;
  rehand();
}

function onPointerMove(event: PointerEvent) {
  if (!hand || !pointers.has(event.pointerId)) return;
  pointers.set(event.pointerId, onBox(event));
  const width = box.value?.width ?? 0;
  const [first, second] = [...pointers.keys()];
  if (!hand.moved) {
    const from = hand.from.get(first)!;
    const now = pointers.get(first)!;
    if (pointers.size === 1 && Math.hypot(now.x - from.x, now.y - from.y) <= TAP_SLOP_PX) return;
    hand.moved = true;
    notATap = true;
    for (const id of pointers.keys()) {
      try {
        svg.value?.setPointerCapture(id);
      } catch {}
    }
  }
  if (width <= 0) return;
  if (second !== undefined && hand.from.has(second)) {
    look(
      pinchedView(
        hand.start,
        [hand.from.get(first)!, hand.from.get(second)!],
        [pointers.get(first)!, pointers.get(second)!],
        width,
      ),
    );
    return;
  }
  const from = hand.from.get(first)!;
  const now = pointers.get(first)!;
  look(pannedView(hand.start, now.x - from.x, now.y - from.y, width));
}

function onPointerUp(event: PointerEvent) {
  if (!pointers.delete(event.pointerId)) return;
  rehand();
  if (pointers.size) return;
  pressEnded = performance.now();
  if (event.type !== 'pointerup' || notATap) return;
  touchTapRead = event.pointerType === 'touch';
  pressAt(event, true);
}

function onTouchEnd(event: TouchEvent) {
  if (!touchTapRead) return;
  touchTapRead = false;
  if (event.cancelable) event.preventDefault();
}

function pressAt(event: MouseEvent, near: boolean) {
  const id = tableOf(event);
  if (id) {
    press(id, seatOf(event));
    return;
  }
  const found = near ? tableNear(event) : null;
  if (found) press(found.id, found.seatKey);
}

function press(tableId: string, seatKey: string | null) {
  if (seatKey) emit('activateSeat', seatKey);
  emit('activate', tableId);
}

function tableNear(event: MouseEvent): { id: string; seatKey: string | null } | null {
  const rect = svg.value?.getBoundingClientRect();
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  const seen = seenView(shown.value, rect.width, rect.height);
  const mmPerPx = seen.widthMm / rect.width;
  const point = {
    xMm: seen.xMm + (event.clientX - rect.left) * mmPerPx,
    yMm: seen.yMm + (event.clientY - rect.top) * mmPerPx,
  };
  let nearest: DrawnTable | null = null;
  let least = TAP_REACH_PX * mmPerPx;
  for (const table of tables.value) {
    const away = distanceToTable(point, table, table);
    if (away <= least) {
      nearest = table;
      least = away;
    }
  }
  if (!nearest) return null;
  if (!nearest.halves) return { id: nearest.id, seatKey: nearest.seatKey };
  const side = halfAt(point, nearest, nearest);
  return {
    id: nearest.id,
    seatKey: nearest.halves.find((half) => half.side === side)?.seatKey ?? null,
  };
}

interface DrawnTable {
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
  ink: string;
  number: string;
  numberSizeMm: number;
  bounds: Bounds;
  seatKey: string | null;
  halves: Omit<DrawnHalf, 'tabStop'>[] | null;
}

const seatsByTable = computed(() => {
  if (!props.seats || props.mode === 'edit') return null;
  const byTable = new Map<string, Partial<Record<SeatHalf, MapSeat>>>();
  for (const seat of props.seats) {
    const held = byTable.get(seat.tableId) ?? {};
    held[seat.half] ??= seat;
    byTable.set(seat.tableId, held);
  }
  return byTable;
});

const tables = computed<DrawnTable[]>(() => {
  const draw = (
    table: FloorplanObject['tables'][number],
    placed: Pick<LayoutSection, 'section' | 'paint'> | null,
  ): DrawnTable => {
    const section = placed?.section ?? null;
    const paint = placed?.paint ?? NO_SECTION_PAINT;
    const type = typeById.value.get(table.tableTypeId);
    const size = type ?? STANDARD_TABLE;
    const number = props.numbers && section && table.number !== null ? String(table.number) : '';
    const named = tableName(table, section, type);
    const drawn: DrawnTable = {
      id: table.id,
      name: named,
      xMm: table.xMm,
      yMm: table.yMm,
      rotation: table.rotation,
      widthMm: size.widthMm,
      depthMm: size.depthMm,
      fill: paint.fill,
      edge: paint.edge,
      ink: '--mm-black',
      number,
      numberSizeMm: number ? numberSizePx(size, number.length, scale.value) * mmPerPx.value : 0,
      bounds: tableBounds(table, size),
      seatKey: null,
      halves: null,
    };
    const seats = seatsByTable.value;
    if (!seats || !placed || table.number === null) return drawn;
    const held = seats.get(table.id) ?? {};
    if (held.whole || !(held.left || held.right)) {
      const seat = held.whole ?? null;
      return {
        ...drawn,
        ...seatPaint(seat ? seat.tone : 'free', placed.paint),
        name: `${named}, ${seat ? seat.name : 'no vendor'}`,
        seatKey: seat?.key ?? null,
      };
    }
    const halves = (['left', 'right'] as const).map((side) => {
      const seat = held[side] ?? null;
      const shape = halfTable(size, side, table.rotation);
      const label = props.numbers ? `${table.number}${side === 'left' ? 'L' : 'R'}` : '';
      return {
        side,
        seatKey: seat?.key ?? null,
        name: seat ? `${named}, ${side} half, ${seat.name}` : '',
        d: shape.d,
        focusD: halfTable(size, side, table.rotation, -0.25 * mmPerPx.value).d,
        ...seatPaint(seat ? seat.tone : 'free', placed.paint),
        label,
        labelSizeMm: label
          ? numberSizePx(shape.size, label.length, scale.value) * mmPerPx.value
          : 0,
        ...shape.centre,
      };
    });
    return { ...drawn, halves };
  };
  const inSections = drawnSections.value.flatMap((placed) =>
    placed.tables.map((table) => draw(table, placed)),
  );
  const placed = new Set(inSections.map((table) => table.id));
  const inNone = props.layout.tables
    .filter((table) => !placed.has(table.id))
    .map((table) => draw(table, null));
  return [...inSections, ...inNone];
});

const selected = computed(() => new Set(props.mode === 'edit' ? props.selection : []));

const targets = computed(() =>
  tables.value.flatMap((table) => {
    if (!table.halves)
      return [{ key: table.id, tableId: table.id, xMm: table.xMm, yMm: table.yMm }];
    const turn = (table.rotation * Math.PI) / 180;
    return table.halves
      .filter((half) => half.seatKey !== null)
      .map((half) => ({
        key: `${table.id}#${half.side}`,
        tableId: table.id,
        xMm: table.xMm + half.xMm * Math.cos(turn) - half.yMm * Math.sin(turn),
        yMm: table.yMm + half.xMm * Math.sin(turn) + half.yMm * Math.cos(turn),
      }));
  }),
);

interface ReadMark {
  id: string;
  transform: string;
  rect: ReturnType<typeof grownTable> | null;
  d: string | null;
}

const readMarks = computed<ReadMark[]>(() => {
  if (props.mode !== 'read' || (!props.selection.length && !props.marked.length)) return [];
  const marked = new Set([...props.selection, ...props.marked]);
  const out = OUTLINE_OUT_PX * mmPerPx.value;
  return tables.value.flatMap((table): ReadMark[] => {
    const transform = `translate(${table.xMm} ${table.yMm}) rotate(${table.rotation})`;
    if (marked.has(table.id) || (table.seatKey !== null && marked.has(table.seatKey))) {
      return [{ id: table.id, transform, rect: grownTable(table, out), d: null }];
    }
    return (table.halves ?? [])
      .filter((half) => half.seatKey !== null && marked.has(half.seatKey))
      .map((half) => ({
        id: `${table.id}#${half.side}`,
        transform,
        rect: null,
        d: halfTable(table, half.side, table.rotation, out).d,
      }));
  });
});
const carriedIds = computed(() => new Set(props.mode === 'edit' ? props.carried : []));

const LABEL_TEXT_PX = 12;
const LABEL_HEIGHT_PX = 22;
const LABEL_PADDING_PX = 10;
const LABEL_GAP_PX = 6;

interface DrawnLabel {
  id: string;
  text: string;
  edge: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

const labels = computed<DrawnLabel[]>(() => {
  void typeLoaded.value;
  const toMm = mmPerPx.value;
  const boundsOf = new Map(tables.value.map((table) => [table.id, table.bounds]));
  const taken = tables.value.map((table) => table.bounds);
  const drawn: DrawnLabel[] = [];
  for (const { section, paint, tables: own } of drawnSections.value) {
    if (!own.length) continue;
    const width = (textWidthPx(section.name, LABEL_TEXT_PX) + LABEL_PADDING_PX * 2) * toMm;
    const height = LABEL_HEIGHT_PX * toMm;
    const style = props.layout.sectionStyles?.find((s) => s.sectionId === section.id);
    const at =
      style?.labelAt ??
      sectionLabelAt({
        own: own.map((table) => boundsOf.get(table.id)!),
        taken,
        hall: hall.value,
        widthMm: width,
        heightMm: height,
        gapMm: LABEL_GAP_PX * toMm,
      });
    if (!at) continue;
    const label = {
      id: section.id,
      text: section.name,
      edge: paint.edge,
      x: at.xMm - width / 2,
      y: at.yMm - height / 2,
      width,
      height,
    };
    drawn.push(label);
    taken.push({
      left: label.x,
      top: label.y,
      right: label.x + width,
      bottom: label.y + height,
    });
  }
  return drawn;
});

function targetOf(tableId: string, half: SeatHalf): SVGGElement | null {
  const table = [...(svg.value?.querySelectorAll<SVGGElement>('[data-table-id]') ?? [])].find(
    (el) => el.getAttribute('data-table-id') === tableId,
  );
  if (!table || half === 'whole') return table ?? null;
  return table.querySelector<SVGGElement>(`[data-half="${half}"]`) ?? table;
}

function targetRect(tableId: string, half: SeatHalf): DOMRect | null {
  return targetOf(tableId, half)?.getBoundingClientRect() ?? null;
}

function focusTarget(tableId: string, half: SeatHalf): boolean {
  const target = targetOf(tableId, half);
  const button = [target, target?.closest<SVGGElement>('[data-table-id]')].find(
    (el) => el?.getAttribute('role') === 'button',
  );
  button?.focus();
  return Boolean(button);
}

defineExpose({ zoomIn, zoomOut, fit, targetRect, focusTarget });

const ZONE_TEXT_PX = 14;
const MIN_ZONE_TEXT_PX = 8;

const zones = computed(() => {
  void typeLoaded.value;
  return props.layout.zones.map((zone) => {
    const label = zone.label.trim();
    const widthPx = zone.widthMm * scale.value;
    const heightPx = zone.depthMm * scale.value;
    const fits = label
      ? Math.min(
          ZONE_TEXT_PX,
          heightPx * 0.6,
          (ZONE_TEXT_PX * widthPx * 0.9) / Math.max(textWidthPx(label, ZONE_TEXT_PX), 1),
        )
      : 0;
    const centre = `${zone.xMm + zone.widthMm / 2} ${zone.yMm + zone.depthMm / 2}`;
    return {
      ...zone,
      label,
      name: label ? `No-table zone: ${label}` : 'No-table zone',
      textSizeMm: fits >= MIN_ZONE_TEXT_PX ? fits * mmPerPx.value : 0,
      transform: zone.rotation ? `rotate(${zone.rotation} ${centre})` : undefined,
      upright: zone.rotation ? `rotate(${-zone.rotation} ${centre})` : undefined,
    };
  });
});

const hatchId = `layout-hatch-${useId()}`;

const focusedId = ref<string | null>(null);

const tabStopId = computed(() => {
  const all = targets.value;
  if (focusedId.value && all.some((target) => target.key === focusedId.value))
    return focusedId.value;
  return all.find((target) => selected.value.has(target.tableId))?.key ?? all[0]?.key ?? null;
});

watch(
  () => props.layout.id,
  () => {
    focusedId.value = null;
    looked.value = null;
  },
);

function onFocused(id: string, target: string) {
  focusedId.value = target;
  emit('focused', id);
}

function closestOf(event: Event, attribute: string): string | null {
  const target = event.target instanceof Element ? event.target : null;
  return target?.closest(`[${attribute}]`)?.getAttribute(attribute) ?? null;
}

const tableOf = (event: Event) => closestOf(event, 'data-table-id');
const seatOf = (event: Event) => closestOf(event, 'data-seat-key');

function onClick(event: MouseEvent) {
  if (props.mode !== 'read') return;
  if (performance.now() - pressEnded < CLICK_AFTER_PRESS_MS) return;
  pressAt(event, byHand.value);
}

const ARROWS: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey) return;
  if (event.altKey && (props.mode !== 'edit' || !ARROWS[event.key])) return;
  const id = tableOf(event);
  if (!id) return;
  if ((event.key === 'Enter' || event.key === ' ') && props.mode === 'read') {
    event.preventDefault();
    if (!event.repeat) press(id, seatOf(event));
    return;
  }
  const direction = ARROWS[event.key];
  if (!direction || event.shiftKey) return;
  event.preventDefault();
  const at = closestOf(event, 'data-target') ?? id;
  const from = targets.value.find((target) => target.key === at);
  if (!from) return;
  const next = nearestInDirection(
    from,
    targets.value.filter((target) => target.key !== at),
    direction,
  );
  if (!next) return;
  const el = [...(svg.value?.querySelectorAll<SVGGElement>('[data-target]') ?? [])].find(
    (target) => target.getAttribute('data-target') === next.key,
  );
  el?.focus();
}
</script>

<template>
  <svg
    ref="svg"
    class="layout-map"
    :class="`layout-map--${mode}`"
    xmlns="http://www.w3.org/2000/svg"
    :viewBox="`${shown.xMm} ${shown.yMm} ${shown.widthMm} ${shown.heightMm}`"
    preserveAspectRatio="xMidYMid meet"
    :role="interactive ? 'group' : 'img'"
    :aria-label="mapName(locationName, tables.length)"
    :tabindex="mode === 'edit' && !tables.length ? 0 : undefined"
    :style="byHand ? { touchAction: zoomedIn ? 'none' : 'pan-y' } : undefined"
    :data-zoomed="byHand && zoomedIn ? '' : undefined"
    data-testid="layout-map"
    @click="onClick"
    @keydown="onKeydown"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @touchend="onTouchEnd"
    @wheel="onWheel"
  >
    <defs>
      <pattern
        :id="hatchId"
        width="10"
        height="10"
        patternUnits="userSpaceOnUse"
        :patternTransform="`rotate(45) scale(${mmPerPx})`"
      >
        <rect width="10" height="10" fill="var(--layout-zone-fill)" />
        <line
          x1="0.75"
          y1="0"
          x2="0.75"
          y2="10"
          stroke="var(--layout-zone-hatch)"
          stroke-width="1.5"
        />
      </pattern>
    </defs>

    <rect
      v-if="hall"
      class="layout-map__floor"
      x="0"
      y="0"
      :width="hall.widthMm"
      :height="hall.heightMm"
      fill="var(--layout-floor)"
    />
    <image
      v-if="hall && imageUrl && imageShown && !imagePending"
      class="layout-map__image"
      :class="{ 'layout-map__image--colour': !imageInGrey }"
      :href="imageUrl"
      x="0"
      y="0"
      :width="hall.widthMm"
      :height="hall.heightMm"
      preserveAspectRatio="none"
      :opacity="interactive && imageFaded ? 0.5 : undefined"
      aria-hidden="true"
      data-testid="layout-map-image"
    />

    <template v-if="!imagePending">
      <g
        v-for="zone in zones"
        :key="zone.id"
        class="layout-map__zone"
        :transform="zone.transform"
        :role="interactive ? 'img' : undefined"
        :aria-label="interactive ? zone.name : undefined"
        data-testid="layout-map-zone"
      >
        <rect
          data-testid="layout-map-zone-box"
          :x="zone.xMm"
          :y="zone.yMm"
          :width="zone.widthMm"
          :height="zone.depthMm"
          :rx="4 * mmPerPx"
          :fill="`url(#${hatchId})`"
          stroke="var(--layout-zone-edge)"
          stroke-width="1.5"
          stroke-dasharray="6 4"
          vector-effect="non-scaling-stroke"
        />
        <text
          v-if="zone.textSizeMm > 0"
          data-testid="layout-map-zone-label"
          :transform="zone.upright"
          :x="zone.xMm + zone.widthMm / 2"
          :y="zone.yMm + zone.depthMm / 2"
          :font-size="zone.textSizeMm"
          font-family="Outfit, sans-serif"
          font-weight="600"
          text-anchor="middle"
          dy="0.36em"
          fill="var(--mm-black)"
          aria-hidden="true"
        >
          {{ zone.label }}
        </text>
      </g>

      <template v-if="mode === 'edit'">
        <line
          v-for="(guide, index) in guides"
          :key="index"
          class="layout-map__guide"
          :x1="guide.x1Mm"
          :y1="guide.y1Mm"
          :x2="guide.x2Mm"
          :y2="guide.y2Mm"
          stroke="var(--mm-blue)"
          stroke-width="1"
          stroke-dasharray="4 4"
          vector-effect="non-scaling-stroke"
          aria-hidden="true"
          data-testid="layout-map-guide"
        />
      </template>

      <LayoutMapTable
        v-for="table in tables"
        :id="table.id"
        :key="table.id"
        :name="table.name"
        :xMm="table.xMm"
        :yMm="table.yMm"
        :rotation="table.rotation"
        :widthMm="table.widthMm"
        :depthMm="table.depthMm"
        :fill="table.fill"
        :edge="table.edge"
        :dashes="table.dashes"
        :ink="table.ink"
        :seatKey="table.seatKey"
        :halves="
          table.halves?.map((half) => ({
            ...half,
            tabStop: `${table.id}#${half.side}` === tabStopId,
          })) ?? null
        "
        :number="table.number"
        :numberSizeMm="table.numberSizeMm"
        :selected="selected.has(table.id)"
        :carried="carriedIds.has(table.id)"
        :pressed="mode === 'edit' ? selected.has(table.id) : undefined"
        :interactive="interactive"
        :tabStop="table.id === tabStopId"
        :mmPerPx="mmPerPx"
        @focused="onFocused"
      />

      <g
        v-for="mark in readMarks"
        :key="mark.id"
        class="layout-map__read"
        :transform="mark.transform"
        aria-hidden="true"
        data-testid="layout-map-read"
      >
        <rect
          v-if="mark.rect"
          v-bind="mark.rect"
          fill="none"
          stroke="var(--mm-black)"
          :stroke-width="OUTLINE_WIDTH_PX"
          vector-effect="non-scaling-stroke"
        />
        <path
          v-else
          :d="mark.d!"
          fill="none"
          stroke="var(--mm-black)"
          :stroke-width="OUTLINE_WIDTH_PX"
          vector-effect="non-scaling-stroke"
        />
      </g>

      <g
        v-for="label in labels"
        :key="label.id"
        class="layout-map__label"
        :data-section-label="label.id"
        aria-hidden="true"
        data-testid="layout-map-label"
      >
        <rect
          data-testid="layout-map-label-pill"
          :x="label.x"
          :y="label.y"
          :width="label.width"
          :height="label.height"
          :rx="label.height / 2"
          fill="white"
          :stroke="`var(${label.edge})`"
          stroke-width="1.5"
          vector-effect="non-scaling-stroke"
        />
        <text
          :x="label.x + label.width / 2"
          :y="label.y + label.height / 2"
          :font-size="LABEL_TEXT_PX * mmPerPx"
          font-family="Outfit, sans-serif"
          font-weight="600"
          text-anchor="middle"
          dy="0.36em"
          fill="var(--mm-black)"
        >
          {{ label.text }}
        </text>
      </g>

      <slot :mmPerPx="mmPerPx" />
    </template>
  </svg>
</template>

<style scoped>
.layout-map {
  display: block;
  width: 100%;
  height: 100%;
  background: var(--layout-floor);
}

.layout-map--read .layout-map__image,
.layout-map--edit .layout-map__image {
  filter: grayscale(1);
}

.layout-map .layout-map__image--colour {
  filter: none;
}

.layout-map__image,
.layout-map__label,
.layout-map__read,
.layout-map__zone text {
  pointer-events: none;
  user-select: none;
}
</style>
