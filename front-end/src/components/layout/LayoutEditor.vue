<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue';
import type { FloorplanTable, SectionObject, TableTypeObject } from '@/assets/types/datatypes';
import IconCloseRound from '@/components/icons/IconCloseRound.vue';
import IconKeyboard from '@/components/icons/IconKeyboard.vue';
import RowMenu from '@/components/RowMenu.vue';
import ScrollBox from '@/components/ScrollBox.vue';
import { useDialogSubmit } from '@/utils/useDialogSubmit';
import { Refusal } from '@/utils/useSubmit';
import LayoutFillDialog from './LayoutFillDialog.vue';
import LayoutPanelKeyboard from './LayoutPanelKeyboard.vue';
import LayoutFillPreview from './LayoutFillPreview.vue';
import LayoutMap, { type MapView } from './LayoutMap.vue';
import LayoutRowPreview from './LayoutRowPreview.vue';
import {
  AT_THE_EDGE,
  NO_TABLE_FITS,
  ROW_DROPPED,
  SHAPE_NEEDS_THREE,
  saidAdded,
  saidCrosshair,
  saidCurveDrawn,
  saidDropped,
  saidMoved,
  saidPickedUp,
  saidPoint,
  saidPointTaken,
  saidPutBack,
  saidRemoved,
  saidClosed,
  saidCorner,
  saidCornerTaken,
  saidOpened,
  saidRowAdded,
  saidSide,
  saidTurned,
  saidZoneAdded,
} from './layoutAnnouncements';
import { plural } from '@/utils/utils';
import { NO_SECTION_PAINT, layoutSections } from './layoutDrawing';
import {
  ANGLE_STEP,
  STANDARD_TABLE,
  angleFrom,
  boxBetween,
  cameraShowing,
  clampMove,
  clampToHall,
  clearPlace,
  fitCamera,
  hallOf,
  nearestTo,
  snapAngle,
  snapMove,
  steppedZoom,
  tableBounds,
  tableCorners,
  tablesInBox,
  unionOf,
  zoneCorners,
  zoomPercent,
  zoomedAbout,
  type Bounds,
  type Camera,
  type Guide,
  type PointMm,
} from './layoutGeometry';
import {
  AREA_DROPPED,
  FILL_FAILED,
  LAYOUT_IS_FULL,
  NOTHING_FITS,
  fillRequest,
  saidFilled,
  useFillTool,
  type FillAnswer,
  type FillArea,
  type FillChoice,
  type FillRequest,
} from './layoutFill';
import {
  heldToTheSteps,
  keepSample,
  rowChoices,
  strokeFrom,
  strokeOptions,
  useRowTool,
  type KeptStroke,
} from './layoutRow';
import { groupRefusal, groupingOf } from './layoutGroups';
import { centreOf, selectionBounds, turnSelection } from './layoutSelection';
import { ADDING_TOOLS, TOOL_KEYS, type Tool } from './layoutTools';
import { SHORTCUTS_WIDTH, rememberedChoice, useRoomBesideTheFrame } from './layoutViewChoices';
import { MAX_ZONES, heldBackSaid, type LayoutEditor } from './useLayoutEditor';
import {
  MIN_ZONE_SIDE_MM,
  ZONE_CORNERS,
  ZONE_DRAFT_DRAWN,
  ZONE_DROPPED,
  ZONE_EDGES,
  ZONE_OFF_THE_FLOORPLAN,
  ZONE_TOO_SMALL,
  boxOfDraft,
  draftOfBox,
  draftOnTheFloorplan,
  handleCursor,
  movedDraft,
  sizedDraft,
  turnedDraft,
  zoneHandleNamed,
  type ZoneDraft,
  type ZoneEditMode,
  type ZoneHandle,
} from './layoutZoneDraft';

const props = withDefaults(
  defineProps<{
    editor: LayoutEditor;
    locationName: string;
    sections: readonly SectionObject[];
    tableTypes: readonly TableTypeObject[];
    imageUrl?: string;
    imagePending?: boolean;
    showImage?: boolean;
    imageInGrey?: boolean;
    imageFaded?: boolean;
    fill?: (request: FillRequest) => Promise<FillAnswer>;
    settled?: boolean;
  }>(),
  {
    imageUrl: '',
    imagePending: false,
    showImage: true,
    imageInGrey: true,
    imageFaded: true,
    fill: undefined,
    settled: false,
  },
);

const emit = defineEmits<{
  announce: [words: string];
  zoneAdded: [id: string];
  status: [words: string];
  tool: [tool: Tool];
  'update:showImage': [shown: boolean];
  'update:imageInGrey': [inGrey: boolean];
  'update:imageFaded': [faded: boolean];
}>();
const say = (words: string) => emit('announce', words);
function tell(words: string) {
  emit('status', words);
  say(words);
}
function tellHeldBack(): string | null {
  const held = heldBackSaid(props.editor, props.sections);
  if (held) tell(held);
  return held;
}

const layout = computed(() => props.editor.layout.value!);
const selection = computed(() => props.editor.selection.value);
const pickedUp = computed(() => props.editor.pickedUp.value);
const hall = computed(() => hallOf(layout.value));
const typeById = computed(() => new Map(props.tableTypes.map((type) => [type.id, type])));
const sizeOf = (table: FloorplanTable) => typeById.value.get(table.tableTypeId) ?? STANDARD_TABLE;
const boundsOf = (table: FloorplanTable): Bounds => tableBounds(table, sizeOf(table));

function tablesOf(ids: readonly string[]): FloorplanTable[] {
  const named = new Set(ids);
  return layout.value.tables.filter((table) => named.has(table.id));
}
const tableOf = (id: string | null) =>
  (id && layout.value.tables.find((table) => table.id === id)) || null;

const tool = ref<Tool>('select');
const shortcutsShown = rememberedChoice('shortcutsShown', false);
const shortcutsBeside = useRoomBesideTheFrame();
const viewItems = computed(() => [
  { id: 'show-image', label: 'Show the floorplan', checked: props.showImage },
  { id: 'image-grey', label: 'Greyscale', checked: props.imageInGrey, disabled: !props.showImage },
  { id: 'image-faded', label: 'Faded', checked: props.imageFaded, disabled: !props.showImage },
]);
function chooseView(id: string) {
  if (id === 'show-image') emit('update:showImage', !props.showImage);
  else if (id === 'image-grey') emit('update:imageInGrey', !props.imageInGrey);
  else if (id === 'image-faded') emit('update:imageFaded', !props.imageFaded);
}
watch(tool, (now) => emit('tool', now), { immediate: true });
const ADDING = ADDING_TOOLS;
watch(
  () => props.settled,
  (settled) => {
    if (settled && ADDING.includes(tool.value)) tool.value = 'select';
  },
);

const drawnSections = computed(() => layoutSections(layout.value, props.sections));
const ownSections = computed(() => drawnSections.value.map(({ section }) => section));
const addSectionId = defineModel<string | null>('sectionId', { default: null });
const addTypeId = defineModel<string>('typeId', { default: '' });
watch(
  [ownSections, () => props.tableTypes],
  ([sections, types]) => {
    const chosen = addSectionId.value;
    if (chosen === null || (chosen !== '' && !sections.some((section) => section.id === chosen))) {
      addSectionId.value = sections[0]?.id ?? '';
    }
    if (!types.some((type) => type.id === addTypeId.value)) addTypeId.value = types[0]?.id ?? '';
  },
  { immediate: true },
);

const fillSectionId = computed({
  get: () => addSectionId.value ?? '',
  set: (id: string) => {
    addSectionId.value = id;
  },
});

const keysOnMap = ref(false);

const row = useRowTool({
  editor: props.editor,
  tableTypes: () => props.tableTypes,
  sectionId: () => addSectionId.value || null,
  tableTypeId: () => addTypeId.value || (props.tableTypes[0]?.id ?? ''),
});
const rowHolds = () => row.refusal.value || row.poses.value.length;
const rowPaint = computed(
  () =>
    drawnSections.value.find(({ section }) => section.id === addSectionId.value)?.paint ??
    NO_SECTION_PAINT,
);
const crosshair = computed(() =>
  tool.value === 'row' && keysOnMap.value ? row.crosshair.value : null,
);

const fillTool = useFillTool({
  editor: props.editor,
  tableTypes: () => props.tableTypes,
  sectionId: () => addSectionId.value || null,
  tableTypeId: () => addTypeId.value || (props.tableTypes[0]?.id ?? ''),
});
const fillCrosshair = computed(() =>
  tool.value === 'fill' && keysOnMap.value ? fillTool.crosshair.value : null,
);
const pointTool = computed(() =>
  tool.value === 'row' ? row : tool.value === 'fill' ? fillTool : null,
);

function onContextMenu() {
  if (gesture && gesture.kind !== 'pinch') {
    const begun = 'begun' in gesture && gesture.begun;
    abandon();
    if (begun) return;
  }
  if (tool.value === 'row' && row.pending.value) {
    row.drop();
    say(ROW_DROPPED);
    return;
  }
  if (tool.value === 'fill' && fillTool.pending.value) {
    fillTool.drop();
    tell(AREA_DROPPED);
    return;
  }
  if (tool.value === 'zone' && zoneDraft.value) {
    dropZoneDraft();
    return;
  }
  tool.value = 'select';
}

watch(tool, () => {
  abandon();
  row.drop();
  fillTool.drop();
  zoneDraft.value = null;
});
watch(fillTool.points, (points) => {
  if (points.length) emit('status', '');
});

const hint = computed(() => {
  if (pickedUp.value.length) {
    const it = pickedUp.value.length === 1 ? 'it' : 'them';
    return (
      `Picked up: the arrow keys move ${it} 10 cm, or 1 m with Shift. ` +
      `R turns ${it}, Enter drops ${it} and Escape puts ${it} back.`
    );
  }
  if (keysOnMap.value) {
    if (tool.value === 'row') {
      return (
        'The arrow keys move the crosshair 10 cm, or 1 m with Shift. Enter lays a point, ' +
        'Backspace takes one back, C closes a shape, F swaps the side, Ctrl and Enter places ' +
        'the row and Escape drops it.'
      );
    }
    if (tool.value === 'fill') {
      return (
        'The arrow keys move the crosshair 10 cm, or 1 m with Shift. Enter lays a corner of the ' +
        'area, Backspace takes one back, Ctrl and Enter closes it to fill it and Escape drops it.'
      );
    }
    if (tool.value === 'zone') {
      return zoneDraft.value
        ? 'A no-table zone is drawn with the pointer. Enter adds the zone drawn; Escape drops it.'
        : 'A no-table zone is drawn with the pointer. The arrow keys move between tables.';
    }
    return tool.value === 'add'
      ? 'Enter places a table at the middle of the view. The arrow keys move between tables.'
      : selection.value.length
        ? 'The arrow keys move the selection 10 cm, or 1 m with Shift, and Alt and an arrow ' +
          (props.settled
            ? 'moves between tables. Shift and Enter selects a table or takes it out.'
            : 'moves between tables. Shift and Enter selects a table or takes it out, and Delete ' +
              'removes the selection.')
        : props.settled
          ? 'The arrow keys move between tables. Enter picks a table up to move it, and Shift and ' +
            'Enter selects it.'
          : 'The arrow keys move between tables. Enter picks a table up to move it, ' +
            'Shift and Enter selects it, and Delete removes the selection.';
  }
  if (tool.value === 'row') {
    if (row.stroking.value) {
      return (
        'Let go to finish the line. Hold Shift for a straight row, or come back to where you ' +
        'began to close a loop.'
      );
    }
    if (row.drawn.value) {
      return (
        'Drag a point to adjust the line. Enter places the row; Escape or a right-click drops ' +
        'it, and Backspace takes its last point back.'
      );
    }
    return row.pending.value
      ? 'Click along a wall: each line holds to 15° steps, any angle with Shift. Double-click ' +
          'or press Enter to place the row, or click the first point to close a shape.'
      : "Click along a wall. A sharp turn makes a corner. Or drag to draw the row's line, " +
          'straight or curved, to adjust; Enter places it.';
  }
  if (tool.value === 'fill') {
    return (
      'Drag a box over the floor to fill. For another shape, click its corners, then click the ' +
      'first corner, double-click or press Enter to close it.'
    );
  }
  if (tool.value === 'zone') {
    return zoneDraft.value
      ? 'Drag the zone to move it, an edge or a corner to size it, or its knob to turn it ' +
          '(Shift: by the degree). Enter adds it; Escape or a right-click drops it.'
      : 'Drag a box over a stage, a pillar or an exit to keep tables off it.';
  }
  return tool.value === 'add'
    ? 'Click the floor to place a table. Ctrl and the wheel zoom, and Space and a drag move the view.'
    : 'Drag a table to move it; Alt places it freely. Drag on the floor, or Shift and click, ' +
        'to select several. Drag a corner of the selection to turn it in 15° steps, with Shift ' +
        'by the degree, or press R.';
});

const keysId = useId();
const mapKeys = computed(() =>
  tool.value === 'row'
    ? 'The arrow keys move a crosshair. Enter lays a point of the row at it, Backspace takes one ' +
      'back, C closes the path into a shape, F swaps the side the tables stand on, Control and ' +
      'Enter places the row and Escape drops it.'
    : tool.value === 'fill'
      ? 'The arrow keys move a crosshair. Enter lays a corner of the area to fill at it, ' +
        'Backspace takes one back, Control and Enter closes the area and asks how to fill it, ' +
        'and Escape drops it.'
      : tool.value === 'add'
        ? 'The arrow keys move between tables. Enter places a table at the middle of the view.'
        : 'The arrow keys move between tables. Enter picks a table up; then the arrow keys move it, ' +
          'R turns it, Enter drops it and Escape puts it back. With tables selected the arrow ' +
          'keys move them, and Alt and an arrow moves between tables.',
);

const stage = ref<HTMLElement | null>(null);
const editorRoot = ref<HTMLElement | null>(null);
const size = ref<{ width: number; height: number } | null>(null);
const camera = shallowRef<Camera | null>(null);
let resize: ResizeObserver | null = null;

function wholeBox(): Bounds {
  if (hall.value)
    return { left: 0, top: 0, right: hall.value.widthMm, bottom: hall.value.heightMm };
  return (
    unionOf(layout.value.tables.map(boundsOf)) ?? { left: 0, top: 0, right: 10_000, bottom: 10_000 }
  );
}

function fit() {
  if (size.value) camera.value = fitCamera(wholeBox(), size.value.width, size.value.height);
}

function atItsFit(cam: Camera, at: { width: number; height: number }): boolean {
  const fitted = fitCamera(wholeBox(), at.width, at.height);
  return (
    Math.abs(cam.xMm - fitted.xMm) < 0.5 &&
    Math.abs(cam.yMm - fitted.yMm) < 0.5 &&
    Math.abs(cam.pxPerMm - fitted.pxPerMm) <= fitted.pxPerMm * 1e-6
  );
}

function measure() {
  const el = stage.value;
  if (!el) return;
  const { width, height } = el.getBoundingClientRect();
  if (width <= 0 || height <= 0) return;
  const was = size.value;
  size.value = { width, height };
  if (!was || !camera.value || (!gesture && atItsFit(camera.value, was))) fit();
}

const view = computed<MapView | null>(() => {
  const cam = camera.value;
  const box = size.value;
  if (!cam || !box) return null;
  const widthMm = box.width / cam.pxPerMm;
  const heightMm = box.height / cam.pxPerMm;
  return { xMm: cam.xMm - widthMm / 2, yMm: cam.yMm - heightMm / 2, widthMm, heightMm };
});

const zoomText = computed(() => (camera.value ? `${zoomPercent(camera.value.pxPerMm)}%` : ''));

function fromMiddle(event: { clientX: number; clientY: number }) {
  const rect = stage.value!.getBoundingClientRect();
  return {
    xPx: event.clientX - rect.left - rect.width / 2,
    yPx: event.clientY - rect.top - rect.height / 2,
  };
}

function toMm(event: { clientX: number; clientY: number }): PointMm {
  const cam = camera.value!;
  const at = fromMiddle(event);
  return { xMm: cam.xMm + at.xPx / cam.pxPerMm, yMm: cam.yMm + at.yPx / cam.pxPerMm };
}

function stepZoom(direction: 1 | -1) {
  const cam = camera.value;
  if (cam) camera.value = zoomedAbout(cam, steppedZoom(cam.pxPerMm, direction) / cam.pxPerMm);
}

const SHOWN_MARGIN_PX = 24;

function show(tables: readonly FloorplanTable[]) {
  const box = unionOf(tables.map(boundsOf));
  const cam = camera.value;
  if (!box || !cam || !size.value) return;
  camera.value = cameraShowing(cam, size.value.width, size.value.height, box, SHOWN_MARGIN_PX);
}

function showPlace(at: PointMm) {
  const cam = camera.value;
  if (!cam || !size.value) return;
  const room = row.size.value.widthMm;
  const box = {
    left: at.xMm - room,
    right: at.xMm + room,
    top: at.yMm - room,
    bottom: at.yMm + room,
  };
  camera.value = cameraShowing(cam, size.value.width, size.value.height, box, SHOWN_MARGIN_PX);
}

const WHEEL_ZOOM_PX = 25;

function onWheel(event: WheelEvent) {
  const cam = camera.value;
  if (!cam) return;
  event.preventDefault();
  if (gesture) return;
  const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
  if (event.ctrlKey || event.metaKey) {
    const by = Math.min(Math.max(event.deltaY * unit, -WHEEL_ZOOM_PX), WHEEL_ZOOM_PX);
    camera.value = zoomedAbout(cam, Math.exp(-by * 0.01), fromMiddle(event));
    return;
  }
  camera.value = {
    ...cam,
    xMm: cam.xMm + (event.deltaX * unit) / cam.pxPerMm,
    yMm: cam.yMm + (event.deltaY * unit) / cam.pxPerMm,
  };
}

const DRAG_PX = 4;
const SNAP_PX = 8;
const SNAP_REACH_MM = 5000;
const ZONE_STEM_PX = 17;
const ZONE_KNOB_PX = 24;
const ROW_POINT_PX = 12;

type Gesture =
  | { kind: 'pan'; from: { x: number; y: number }; camera: Camera }
  | { kind: 'add'; from: { x: number; y: number } }
  | {
      kind: 'row';
      from: { x: number; y: number };
      fromMm: PointMm;
      point: number | null;
      begun: boolean;
      stroke: (KeptStroke & { pointer: PointMm }) | null;
    }
  | {
      kind: 'fill';
      from: { x: number; y: number };
      fromMm: PointMm;
      point: number | null;
      begun: boolean;
    }
  | { kind: 'zone'; from: { x: number; y: number }; fromMm: PointMm; begun: boolean }
  | {
      kind: 'zoneEdit';
      mode: ZoneEditMode;
      handle: ZoneHandle;
      start: ZoneDraft;
      fromMm: PointMm;
      begun: boolean;
      atMm: PointMm | null;
    }
  | {
      kind: 'floor';
      from: { x: number; y: number };
      fromMm: PointMm;
      base: string[];
      keep: boolean;
      begun: boolean;
    }
  | {
      kind: 'label';
      from: { x: number; y: number };
      sectionId: string;
      at: PointMm;
      begun: boolean;
    }
  | {
      kind: 'move';
      from: { x: number; y: number };
      ids: string[];
      moving: Bounds[];
      still: Bounds[];
      begun: boolean;
      narrowTo: string | null;
    }
  | {
      kind: 'turn';
      ids: string[];
      centre: PointMm;
      fromAngle: number;
      begun: boolean;
      by: number;
      atMm: PointMm | null;
    }
  | { kind: 'pinch'; distance: number; middle: { xPx: number; yPx: number }; camera: Camera };

let gesture: Gesture | null = null;
let gesturePointer: number | null = null;
const guides = shallowRef<Guide[]>([]);
const selectBox = shallowRef<Bounds | null>(null);
const zoneBox = shallowRef<Bounds | null>(null);
const zoneDraft = shallowRef<ZoneDraft | null>(null);

function addZoneDraft() {
  const draft = zoneDraft.value;
  if (!draft) return;
  if (layout.value.zones.length < MAX_ZONES && !draftOnTheFloorplan(draft, hall.value)) {
    tell(ZONE_OFF_THE_FLOORPLAN);
    return;
  }
  zoneDraft.value = null;
  addZone(boxOfDraft(draft), draft.rotation);
}

function dropZoneDraft() {
  zoneDraft.value = null;
  tell(ZONE_DROPPED);
}

function zoneDraftKey(event: KeyboardEvent): boolean {
  if (tool.value !== 'zone' || !zoneDraft.value || gesture) return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  if (event.key === 'Enter') {
    const focused = document.activeElement;
    if (focused && focused !== document.body && !editorRoot.value?.contains(focused)) {
      return false;
    }
    if (!event.repeat) addZoneDraft();
    return true;
  }
  if (event.key === 'Escape') {
    dropZoneDraft();
    return true;
  }
  return false;
}
const dragging = ref(false);
const spaceHeld = ref(false);
const hovering = ref(false);
const touches = new Map<number, { x: number; y: number }>();

function tableAt(event: Event): string | null {
  const target = event.target instanceof Element ? event.target : null;
  return target?.closest('[data-table-id]')?.getAttribute('data-table-id') ?? null;
}

function labelAt(event: Event): { sectionId: string; at: PointMm } | null {
  const target = event.target instanceof Element ? event.target : null;
  const label = target?.closest('[data-section-label]');
  const pill = label?.querySelector('rect');
  const sectionId = label?.getAttribute('data-section-label');
  if (!pill || !sectionId) return null;
  const read = (name: string) => Number(pill.getAttribute(name));
  return {
    sectionId,
    at: { xMm: read('x') + read('width') / 2, yMm: read('y') + read('height') / 2 },
  };
}

function select(id: string, toggle: boolean) {
  const now = selection.value;
  if (!toggle) {
    if (!now.includes(id)) props.editor.select([id]);
    return;
  }
  props.editor.select(now.includes(id) ? now.filter((one) => one !== id) : [...now, id]);
}

interface RowPointer {
  clientX: number;
  clientY: number;
  altKey: boolean;
  shiftKey: boolean;
}

function rowPointAt(event: RowPointer, angled = false): PointMm {
  const at = toMm(event);
  if (event.altKey) return at;
  const snapped = row.snapped(at, SNAP_PX / camera.value!.pxPerMm, SNAP_REACH_MM);
  const last = row.points.value.at(-1);
  if (!angled || event.shiftKey || !last || row.closed.value || row.drawn.value) return snapped;
  return heldToTheSteps(last, at, snapped);
}

let rowPointer: RowPointer | null = null;

const pointerOf = (event: RowPointer): RowPointer => ({
  clientX: event.clientX,
  clientY: event.clientY,
  altKey: event.altKey,
  shiftKey: event.shiftKey,
});

function reHoverRow(shiftKey: boolean) {
  if (tool.value !== 'row' || !rowPointer) return;
  const again = { ...rowPointer, shiftKey };
  if (!gesture) hoverRow(again);
  else if (gesture.kind === 'row' && !gesture.stroke && gesture.point === null) {
    row.hoverAt(rowPointAt(again, true));
  }
}

function hoverRow(event: RowPointer) {
  rowPointer = pointerOf(event);
  if (keysOnMap.value) return;
  const points = row.points.value;
  const on = row.pointNear(toMm(event), ROW_POINT_PX / camera.value!.pxPerMm);
  if (row.closed.value || (on === 0 && row.closable.value)) {
    row.hoverAt(null);
    row.hoverClose(!row.closed.value);
    return;
  }
  row.hoverAt(points.length > 1 && on === points.length - 1 ? null : rowPointAt(event, true));
}

function showStroke(straight: boolean) {
  const cam = camera.value;
  if (gesture?.kind !== 'row' || !gesture.stroke || !cam) return;
  row.strokeTo(
    [...gesture.stroke.kept, gesture.stroke.pointer],
    strokeOptions(cam.pxPerMm, straight),
  );
}

function drawStroke(event: PointerEvent) {
  if (gesture?.kind !== 'row' || !gesture.stroke) return;
  const stroke = gesture.stroke;
  keepSample(stroke, toMm(event), { x: event.clientX, y: event.clientY });
  stroke.pointer = rowPointAt(event);
  showStroke(event.shiftKey);
}

function closeRow() {
  if (row.closed.value) return;
  say(row.close() ? saidClosed(rowHolds()) : SHAPE_NEEDS_THREE);
}

function placeRow() {
  if (!row.pending.value || !row.placeable.value) return;
  if (row.refusal.value) {
    say(row.refusal.value);
    return;
  }
  const byKeys = keysOnMap.value && Boolean(stage.value?.contains(document.activeElement));
  const added = row.place();
  if (!tellHeldBack()) say(added.length ? saidRowAdded(added, drawnSections.value) : NO_TABLE_FITS);
  if (!byKeys || !added.length) return;
  void focusTable(added[0].id);
  show(added);
}

const fillPointAt = (event: PointerEvent) => clampToHall(toMm(event), hall.value);

function hoverFill(event: PointerEvent) {
  if (keysOnMap.value) return;
  const points = fillTool.points.value;
  const on = fillTool.pointNear(toMm(event), ROW_POINT_PX / camera.value!.pxPerMm);
  if (on === 0 && fillTool.closable.value) {
    fillTool.hoverAt(null);
    fillTool.hoverClose(true);
    return;
  }
  fillTool.hoverAt(points.length > 1 && on === points.length - 1 ? null : fillPointAt(event));
}

const fillAsked = ref(false);
const fillInView = ref(false);
const filling = useDialogSubmit({ opening: () => fillAsked.value, failure: FILL_FAILED });

function viewArea(): FillArea | null {
  const shown = view.value;
  if (!shown) return null;
  const box = {
    left: Math.max(shown.xMm, 0),
    top: Math.max(shown.yMm, 0),
    right: Math.min(shown.xMm + shown.widthMm, hall.value?.widthMm ?? Infinity),
    bottom: Math.min(shown.yMm + shown.heightMm, hall.value?.heightMm ?? Infinity),
  };
  return box.right > box.left && box.bottom > box.top ? { kind: 'box', box } : null;
}

const fillArea = computed(() => {
  if (!fillAsked.value) return null;
  const drawn = fillTool.area.value;
  return fillInView.value || !drawn ? viewArea() : drawn;
});

function openFill(inView: boolean) {
  fillInView.value = inView;
  fillAsked.value = true;
}

function closeFill() {
  const refused = fillTool.close();
  if (refused) tell(refused);
  else openFill(false);
}

function closeFillDialog() {
  fillAsked.value = false;
  fillTool.cancel();
}

function runFill(choice: FillChoice) {
  const area = fillArea.value;
  const typeId = addTypeId.value || (props.tableTypes[0]?.id ?? '');
  const ask = props.fill;
  if (!area || !ask) return;
  const grouping = groupingOf();
  const request = fillRequest(layout.value, props.tableTypes, typeId, area, choice, grouping);
  const asked = layout.value.id;
  const refused = groupRefusal();
  void filling.submit(
    async () => {
      if (refused) throw new Refusal(refused);
      if (!request.counts[typeId]) throw new Refusal(LAYOUT_IS_FULL);
      return ask(request);
    },
    {
      done: (answer) => {
        if (layout.value.id !== asked) return;
        const added = fillTool.add(answer);
        fillAsked.value = false;
        if (!tellHeldBack()) {
          tell(saidFilled(added.length, choice.count, answer.timed_out, request.counts[typeId]));
        }
      },
    },
  );
}

function pinchOf(): { distance: number; middle: { xPx: number; yPx: number } } | null {
  const [a, b] = [...touches.values()];
  if (!a || !b) return null;
  return {
    distance: Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1),
    middle: fromMiddle({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }),
  };
}

function onPointerDown(event: PointerEvent) {
  const cam = camera.value;
  if (!cam || !stage.value) return;
  const from = { x: event.clientX, y: event.clientY };

  if (event.pointerType === 'touch') {
    touches.set(event.pointerId, from);
    const pinch = pinchOf();
    if (pinch) {
      if (gesture && 'begun' in gesture && gesture.begun) props.editor.cancel();
      if (gesture?.kind === 'floor' && gesture.begun) props.editor.select(gesture.base);
      if (gesture?.kind === 'row') {
        row.strokeTo(null);
        row.hoverAt(null);
      }
      if (gesture?.kind === 'fill') {
        fillTool.dragTo(null);
        fillTool.hoverAt(null);
      }
      if (gesture?.kind === 'zoneEdit') zoneDraft.value = gesture.start;
      guides.value = [];
      selectBox.value = null;
      zoneBox.value = null;
      gesture = { kind: 'pinch', ...pinch, camera: cam };
      gesturePointer = null;
      stage.value.setPointerCapture(event.pointerId);
      return;
    }
  }
  if (gesture) return;
  if (pointTool.value) keysOnMap.value = false;

  const zoneHandle = tool.value === 'zone' && zoneDraft.value ? zoneHandleAt(event) : null;
  if (event.button === 1 || (event.button === 0 && spaceHeld.value)) {
    event.preventDefault();
    gesture = { kind: 'pan', from, camera: cam };
  } else if (event.button !== 0) {
    return;
  } else if (event.target instanceof Element && event.target.closest('[data-turn-handle]')) {
    const box = selectionBounds(layout.value, selection.value, props.tableTypes);
    if (!box) return;
    event.preventDefault();
    const centre = centreOf(box);
    if (restingFrame.value) turning.value = { frame: restingFrame.value, by: 0 };
    gesture = {
      kind: 'turn',
      ids: [...selection.value],
      centre,
      fromAngle: angleFrom(centre, toMm(event)),
      begun: false,
      by: 0,
      atMm: null,
    };
  } else if (tool.value === 'add') {
    gesture = { kind: 'add', from };
  } else if (tool.value === 'row') {
    gesture = {
      kind: 'row',
      from,
      fromMm: rowPointAt(event, true),
      point: row.pointNear(toMm(event), ROW_POINT_PX / cam.pxPerMm),
      begun: false,
      stroke: null,
    };
  } else if (tool.value === 'fill') {
    gesture = {
      kind: 'fill',
      from,
      fromMm: fillPointAt(event),
      point: fillTool.pointNear(toMm(event), ROW_POINT_PX / cam.pxPerMm),
      begun: false,
    };
  } else if (zoneHandle && zoneDraft.value) {
    event.preventDefault();
    gesture = {
      kind: 'zoneEdit',
      mode: zoneHandle.mode,
      handle: zoneHandle.handle,
      start: zoneDraft.value,
      fromMm: toMm(event),
      begun: false,
      atMm: null,
    };
  } else if (tool.value === 'zone') {
    gesture = { kind: 'zone', from, fromMm: clampToHall(toMm(event), hall.value), begun: false };
  } else {
    const id = tableAt(event);
    const label = id ? null : labelAt(event);
    const toggle = event.shiftKey || event.ctrlKey || event.metaKey;
    if (label) {
      gesture = { kind: 'label', from, ...label, begun: false };
    } else if (!id) {
      gesture = {
        kind: 'floor',
        from,
        fromMm: toMm(event),
        base: [...selection.value],
        keep: toggle,
        begun: false,
      };
    } else {
      const wasAmongSeveral = selection.value.includes(id) && selection.value.length > 1;
      select(id, toggle);
      if (!selection.value.includes(id)) return;
      const ids = [...selection.value];
      const moving = new Set(ids);
      gesture = {
        kind: 'move',
        from,
        ids,
        moving: layout.value.tables.filter((table) => moving.has(table.id)).map(boundsOf),
        still: layout.value.tables.filter((table) => !moving.has(table.id)).map(boundsOf),
        begun: false,
        narrowTo: wasAmongSeveral && !toggle ? id : null,
      };
    }
  }
  gesturePointer = event.pointerId;
  stage.value.setPointerCapture(event.pointerId);
}

function onPointerMove(event: PointerEvent) {
  if (touches.has(event.pointerId)) {
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
  }
  const cam = camera.value;
  if (!cam) return;
  if (!gesture) {
    if (tool.value === 'row' && event.pointerType !== 'touch') hoverRow(event);
    if (tool.value === 'fill' && event.pointerType !== 'touch') hoverFill(event);
    return;
  }
  if (gesture.kind !== 'pinch') {
    if (event.pointerId !== gesturePointer) return;
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      endGesture(event, gesture.kind === 'row' || gesture.kind === 'fill');
      return;
    }
  }
  const dx = 'from' in gesture ? event.clientX - gesture.from.x : 0;
  const dy = 'from' in gesture ? event.clientY - gesture.from.y : 0;

  if (gesture.kind === 'pinch') {
    const pinch = pinchOf();
    if (!pinch) return;
    const zoomed = zoomedAbout(gesture.camera, pinch.distance / gesture.distance, gesture.middle);
    camera.value = {
      ...zoomed,
      xMm: zoomed.xMm - (pinch.middle.xPx - gesture.middle.xPx) / zoomed.pxPerMm,
      yMm: zoomed.yMm - (pinch.middle.yPx - gesture.middle.yPx) / zoomed.pxPerMm,
    };
  } else if (gesture.kind === 'pan') {
    dragging.value = true;
    camera.value = {
      ...gesture.camera,
      xMm: gesture.camera.xMm - dx / cam.pxPerMm,
      yMm: gesture.camera.yMm - dy / cam.pxPerMm,
    };
  } else if (gesture.kind === 'move') {
    if (!gesture.begun && Math.hypot(dx, dy) < DRAG_PX) return;
    if (!gesture.begun) {
      gesture.begun = true;
      dragging.value = true;
      props.editor.begin();
    }
    let dxMm = dx / cam.pxPerMm;
    let dyMm = dy / cam.pxPerMm;
    if (event.altKey) {
      guides.value = [];
    } else {
      const moved = gesture.moving.map((box) => ({
        left: box.left + dxMm,
        right: box.right + dxMm,
        top: box.top + dyMm,
        bottom: box.bottom + dyMm,
      }));
      const snap = snapMove(moved, gesture.still, SNAP_PX / cam.pxPerMm, SNAP_REACH_MM);
      dxMm += snap.dxMm;
      dyMm += snap.dyMm;
      guides.value = snap.guides;
    }
    props.editor.moveTables(gesture.ids, dxMm, dyMm);
  } else if (gesture.kind === 'row') {
    if (!gesture.begun && Math.hypot(dx, dy) < DRAG_PX) return;
    if (!gesture.begun) {
      gesture.begun = true;
      if (gesture.point === null && !row.points.value.length) {
        gesture.stroke = { ...strokeFrom(gesture.fromMm, gesture.from), pointer: gesture.fromMm };
      }
    }
    if (gesture.point !== null) {
      row.hoverClose(false);
      row.movePoint(gesture.point, rowPointAt(event));
    } else if (gesture.stroke) drawStroke(event);
    else {
      rowPointer = pointerOf(event);
      row.hoverAt(rowPointAt(event, true));
    }
  } else if (gesture.kind === 'fill') {
    if (!gesture.begun && Math.hypot(dx, dy) < DRAG_PX) return;
    gesture.begun = true;
    const to = fillPointAt(event);
    if (gesture.point !== null) fillTool.movePoint(gesture.point, to);
    else if (!fillTool.points.value.length) fillTool.dragTo([gesture.fromMm, to]);
    else fillTool.hoverAt(to);
  } else if (gesture.kind === 'zone') {
    if (!gesture.begun && Math.hypot(dx, dy) < DRAG_PX) return;
    gesture.begun = true;
    zoneBox.value = boxBetween(gesture.fromMm, clampToHall(toMm(event), hall.value));
  } else if (gesture.kind === 'zoneEdit') {
    editZoneDraft(gesture, toMm(event), event.shiftKey);
  } else if (gesture.kind === 'floor') {
    if (!gesture.begun && Math.hypot(dx, dy) < DRAG_PX) return;
    gesture.begun = true;
    const drawn = boxBetween(gesture.fromMm, toMm(event));
    selectBox.value = drawn;
    const inside = tablesInBox(layout.value.tables, drawn, sizeOf);
    const kept = gesture.keep ? gesture.base.filter((id) => !inside.includes(id)) : [];
    props.editor.select([...kept, ...inside]);
  } else if (gesture.kind === 'label') {
    if (!gesture.begun && Math.hypot(dx, dy) < DRAG_PX) return;
    if (!gesture.begun) {
      gesture.begun = true;
      dragging.value = true;
      props.editor.begin();
    }
    props.editor.setSectionStyle(gesture.sectionId, {
      labelAt: {
        xMm: gesture.at.xMm + dx / cam.pxPerMm,
        yMm: gesture.at.yMm + dy / cam.pxPerMm,
      },
    });
  } else if (gesture.kind === 'turn') {
    turnTo(gesture, toMm(event), event.shiftKey);
  }
}

function turnTo(turn: Extract<Gesture, { kind: 'turn' }>, atMm: PointMm, fine: boolean) {
  turn.atMm = atMm;
  let by = angleFrom(turn.centre, atMm) - turn.fromAngle;
  by = ((((by + 180) % 360) + 360) % 360) - 180;
  by = snapAngle(by, fine ? 1 : ANGLE_STEP);
  if (!turn.begun) {
    if (by === 0) return;
    turn.begun = true;
    dragging.value = true;
    props.editor.begin();
  }
  turn.by = ((by % 360) + 360) % 360;
  if (turning.value) turning.value = { ...turning.value, by };
  props.editor.turnTables(turn.ids, by, turn.centre);
}

function reTurn(fine: boolean) {
  if (gesture?.kind === 'turn' && gesture.atMm) turnTo(gesture, gesture.atMm, fine);
  if (gesture?.kind === 'zoneEdit' && gesture.mode === 'turn' && gesture.atMm) {
    editZoneDraft(gesture, gesture.atMm, fine);
  }
}

function zoneHandleAt(event: Event): ReturnType<typeof zoneHandleNamed> {
  const target = event.target instanceof Element ? event.target : null;
  const handle = target?.closest('[data-zone-handle]');
  if (!handle) return null;
  return zoneHandleNamed(
    handle.getAttribute('data-zone-handle'),
    handle.getAttribute('data-handle'),
  );
}

function editZoneDraft(edit: Extract<Gesture, { kind: 'zoneEdit' }>, atMm: PointMm, fine: boolean) {
  edit.atMm = atMm;
  edit.begun = true;
  const { start, fromMm } = edit;
  zoneDraft.value =
    edit.mode === 'move'
      ? movedDraft(start, { dxMm: atMm.xMm - fromMm.xMm, dyMm: atMm.yMm - fromMm.yMm })
      : edit.mode === 'turn'
        ? turnedDraft(start, fromMm, atMm, fine)
        : sizedDraft(start, edit.handle, atMm);
}

function endGesture(event: PointerEvent, cancelled: boolean) {
  touches.delete(event.pointerId);
  const done = gesture;
  if (!done) return;
  if (done.kind !== 'pinch' && event.pointerId !== gesturePointer) return;
  gesture = null;
  gesturePointer = null;
  turning.value = null;
  guides.value = [];
  selectBox.value = null;
  zoneBox.value = null;
  dragging.value = false;
  if (stage.value?.hasPointerCapture(event.pointerId)) {
    stage.value.releasePointerCapture(event.pointerId);
  }
  if (done.kind === 'move' || done.kind === 'turn' || done.kind === 'label') {
    if (!done.begun) {
      if (done.kind === 'move' && done.narrowTo && !cancelled) {
        props.editor.select([done.narrowTo]);
      }
      return;
    }
    if (cancelled) {
      props.editor.cancel();
      return;
    }
    if (!props.editor.end()) return;
    const moved = tablesOf(done.kind === 'label' ? [] : done.ids);
    if (done.kind === 'move' && moved.length) {
      say(saidMoved(moved, tableOf(focusedTable()) ?? moved[0], drawnSections.value));
    } else if (done.kind === 'turn' && moved.length) {
      say(saidTurned(moved, done.by, drawnSections.value));
    }
    return;
  }
  if (done.kind === 'zoneEdit') {
    if (cancelled) zoneDraft.value = done.start;
    return;
  }
  if (done.kind === 'zone') {
    if (!done.begun || cancelled) return;
    const box = boxBetween(done.fromMm, clampToHall(toMm(event), hall.value));
    if (box.right - box.left < MIN_ZONE_SIDE_MM || box.bottom - box.top < MIN_ZONE_SIDE_MM) {
      tell(ZONE_TOO_SMALL);
      return;
    }
    zoneDraft.value = draftOfBox(box);
    say(ZONE_DRAFT_DRAWN);
    return;
  }
  if (done.kind === 'floor') {
    if (done.begun && cancelled) props.editor.select(done.base);
    else if (!done.begun && !cancelled && !done.keep) props.editor.select([]);
    return;
  }
  if (done.kind === 'row') {
    if (cancelled) {
      row.strokeTo(null);
      return;
    }
    if (done.stroke) {
      done.stroke.pointer = rowPointAt(event);
      row.strokeTo(
        [...done.stroke.kept, done.stroke.pointer],
        strokeOptions(camera.value!.pxPerMm, event.shiftKey),
      );
      const ended = row.endStroke();
      if (ended === 'straight' || ended === 'curve') {
        say(saidCurveDrawn(row.points.value.length, rowHolds(), row.closed.value));
      }
      return;
    }
    const points = row.points.value;
    if (done.point !== null) {
      if (done.begun) return;
      const last = points.length - 1;
      if (row.closed.value) {
        if (done.point === 0 || done.point === last) placeRow();
      } else if (done.point === 0 && row.closable.value) {
        closeRow();
      } else if (points.length > 1 && done.point === last) {
        row.hoverAt(null);
        placeRow();
      }
    } else if (!row.closed.value && !row.drawn.value) {
      row.addPoint(done.begun ? rowPointAt(event, true) : done.fromMm);
    }
    return;
  }
  if (done.kind === 'fill') {
    if (cancelled) {
      fillTool.dragTo(null);
      return;
    }
    const points = fillTool.points.value;
    if (done.point !== null) {
      if (done.begun) return;
      const last = points.length - 1;
      if ((done.point === 0 && points.length >= 3) || (last > 0 && done.point === last)) {
        fillTool.hoverAt(null);
        closeFill();
      }
    } else if (done.begun && !points.length) {
      fillTool.dragTo([done.fromMm, fillPointAt(event)]);
      if (fillTool.closeBox()) openFill(false);
      else tell(NOTHING_FITS);
    } else {
      fillTool.addPoint(done.begun ? fillPointAt(event) : done.fromMm);
    }
    return;
  }
  if (cancelled) return;
  if (
    done.kind === 'add' &&
    Math.hypot(event.clientX - done.from.x, event.clientY - done.from.y) < DRAG_PX
  ) {
    place(toMm(event));
  }
}

function place(at: PointMm): string | null {
  const ids = props.editor.addTables([
    {
      sectionId: addSectionId.value || null,
      tableTypeId: addTypeId.value || (props.tableTypes[0]?.id ?? ''),
      ...at,
    },
  ]);
  if (!ids.length) {
    if (!tellHeldBack()) say(LAYOUT_IS_FULL);
    return null;
  }
  props.editor.select(ids);
  if (!tellHeldBack()) say(saidAdded(tablesOf(ids), drawnSections.value));
  return ids[0];
}

function addZone(box: Bounds, rotation: number) {
  const id = props.editor.addZone(box, '', rotation);
  if (!id) {
    tell(
      layout.value.zones.length >= MAX_ZONES
        ? `A layout holds at most ${MAX_ZONES} no-table zones.`
        : ZONE_TOO_SMALL,
    );
    return;
  }
  const added = layout.value.zones.find((zone) => zone.id === id);
  if (added) say(saidZoneAdded(added));
  emit('zoneAdded', id);
}

function abandon() {
  const done = gesture;
  gesture = null;
  if (done?.kind === 'zoneEdit') zoneDraft.value = done.start;
  turning.value = null;
  guides.value = [];
  selectBox.value = null;
  zoneBox.value = null;
  dragging.value = false;
  if (done?.kind === 'row') {
    row.strokeTo(null);
    return;
  }
  if (done?.kind === 'fill') {
    fillTool.dragTo(null);
    return;
  }
  if (!done || !('begun' in done) || !done.begun) return;
  if (done.kind === 'floor') props.editor.select(done.base);
  else props.editor.cancel();
}

function inAField(event: KeyboardEvent): boolean {
  const target = event.target instanceof HTMLElement ? event.target : null;
  return Boolean(target?.closest('input, textarea, select, [contenteditable="true"]'));
}

function mapHasTheKeys(): boolean {
  const focused = document.activeElement;
  if (focused && stage.value?.contains(focused)) return true;
  return hovering.value && (!focused || focused === document.body);
}

function focusedTable(): string | null {
  const focused = document.activeElement;
  if (!focused || !stage.value?.contains(focused)) return null;
  return focused.closest('[data-table-id]')?.getAttribute('data-table-id') ?? null;
}

async function focusTable(id: string) {
  await nextTick();
  [...(stage.value?.querySelectorAll<SVGElement>('[data-table-id]') ?? [])]
    .find((table) => table.getAttribute('data-table-id') === id)
    ?.focus();
}

function targets(): string[] {
  if (selection.value.length) return [...selection.value];
  const focused = focusedTable();
  return focused ? [focused] : [];
}

function removeByKey() {
  if (props.settled) return;
  const ids = targets();
  const going = tablesOf(ids);
  if (!going.length) return;
  props.editor.removeTables(ids);
  say(saidRemoved(going, drawnSections.value));
}

function duplicateByKey() {
  if (props.settled) return;
  const hadFocus = focusedTable() !== null;
  const originals = targets();
  const copies = props.editor.duplicate(originals);
  if (!copies.length) {
    if (originals.length && !tellHeldBack()) say(LAYOUT_IS_FULL);
    return;
  }
  props.editor.select(copies);
  const made = tablesOf(copies);
  if (!tellHeldBack()) say(saidAdded(made, drawnSections.value));
  if (hadFocus) void focusTable(copies[0]);
  show(made);
}

function turnByKey(degrees: number) {
  const ids = targets();
  if (!ids.length) return;
  if (!selection.value.length) props.editor.select(ids);
  turnSelection(props.editor, props.tableTypes, degrees);
  say(saidTurned(tablesOf(ids), degrees, drawnSections.value));
}

function onWindowKeydown(event: KeyboardEvent) {
  if (event.key === 'Shift') {
    showStroke(true);
    reTurn(true);
    reHoverRow(true);
  }
  if (event.defaultPrevented || inAField(event)) return;
  const modalOpen = '[role="dialog"][aria-modal="true"]:not([aria-hidden="true"]), dialog[open]';
  if (document.querySelector(modalOpen)) return;
  const command = event.ctrlKey || event.metaKey;
  const plain = !command && !event.altKey;
  const key = event.key.toLowerCase();
  if (pickedUp.value.length) {
    if (command && !event.altKey && ['a', 'd', 'z', 'y'].includes(key)) event.preventDefault();
    return;
  }
  if (tool.value === 'row' && rowKey(event, false)) {
    event.preventDefault();
    return;
  }
  if (tool.value === 'fill' && fillKey(event, false)) {
    event.preventDefault();
    return;
  }
  if (zoneDraftKey(event)) {
    event.preventDefault();
    return;
  }
  if (event.key === 'Escape' && gesture) {
    event.preventDefault();
    abandon();
  } else if (event.key === '?' && !command && !event.altKey && !event.repeat) {
    event.preventDefault();
    shortcutsShown.value = !shortcutsShown.value;
  } else if (event.key === 'Escape' && tool.value !== 'select') {
    event.preventDefault();
    tool.value = 'select';
  } else if (
    plain &&
    !event.shiftKey &&
    !event.repeat &&
    key in TOOL_KEYS &&
    !(props.settled && ADDING.includes(TOOL_KEYS[key]))
  ) {
    event.preventDefault();
    tool.value = TOOL_KEYS[key];
  } else if (event.key === 'Escape' && selection.value.length && mapHasTheKeys()) {
    event.preventDefault();
    props.editor.select([]);
    say('Nothing selected');
  } else if (command && !event.altKey && !event.shiftKey && key === 'a' && mapHasTheKeys()) {
    event.preventDefault();
    props.editor.select(layout.value.tables.map((table) => table.id));
    say(`${plural(layout.value.tables.length, 'table', 'tables')} selected`);
  } else if (command && !event.altKey && key === 'z') {
    event.preventDefault();
    const redo = event.shiftKey;
    if (gesture || (redo ? !canRedo.value : !canUndo.value)) return;
    if (redo) props.editor.redo();
    else props.editor.undo();
    say(redo ? 'Redid the change' : 'Undid the last change');
  } else if (command && !event.altKey && !event.shiftKey && key === 'y') {
    event.preventDefault();
    if (gesture || !canRedo.value) return;
    props.editor.redo();
    say('Redid the change');
  } else if (command && !event.altKey && !event.shiftKey && key === 'd' && mapHasTheKeys()) {
    event.preventDefault();
    if (!gesture && !event.repeat) duplicateByKey();
  } else if (plain && key === 'r' && !event.repeat && mapHasTheKeys()) {
    if (!targets().length || gesture) return;
    event.preventDefault();
    turnByKey(event.shiftKey ? ANGLE_STEP : 90);
  } else if (
    plain &&
    !event.shiftKey &&
    (event.key === 'Delete' || event.key === 'Backspace') &&
    mapHasTheKeys()
  ) {
    if (!targets().length || gesture) return;
    event.preventDefault();
    if (!event.repeat) removeByKey();
  } else if (plain && (event.key === '+' || event.key === '=') && mapHasTheKeys()) {
    event.preventDefault();
    if (!gesture) zoomByKey(1);
  } else if (plain && (event.key === '-' || event.key === '_') && mapHasTheKeys()) {
    event.preventDefault();
    if (!gesture) zoomByKey(-1);
  } else if (plain && !event.shiftKey && event.key === '0' && mapHasTheKeys()) {
    event.preventDefault();
    if (!gesture) fit();
  } else if (event.key === ' ' && hovering.value) {
    const onAControl = event.target instanceof Element && event.target.closest('button, a');
    if (onAControl) return;
    event.preventDefault();
    spaceHeld.value = true;
  }
}

function rowKey(event: KeyboardEvent, onStage: boolean): boolean {
  if (event.altKey) return false;
  const command = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  const ours = onStage || mapHasTheKeys();
  if (command) {
    if (key === 'z' && !event.shiftKey && row.pending.value) {
      if (!gesture) takeRowPoint();
      return true;
    }
    if (key === 'enter' && ours && row.pending.value) {
      if (!event.repeat && !gesture) placeRow();
      return true;
    }
    return false;
  }
  if (onStage && crosshairKey(event, row)) return true;
  if (event.shiftKey) return false;
  if (key === 'enter' && ours) {
    if (event.repeat || gesture) return true;
    if (onStage && keysOnMap.value && !row.closed.value && !row.drawn.value) {
      const at = row.crosshair.value ?? crosshairStart();
      const last = row.points.value.at(-1);
      row.moveCrosshair(at);
      if (!last || last.xMm !== at.xMm || last.yMm !== at.yMm) row.addPoint(at);
      say(saidPoint(row.points.value.length, at, rowHolds()));
      return true;
    }
    if (!row.pending.value) return false;
    placeRow();
    return true;
  }
  if (key === 'backspace' && ours) {
    if (!gesture && row.pending.value) takeRowPoint();
    return true;
  }
  if (key === 'escape' && !gesture && row.pending.value) {
    row.drop();
    say(ROW_DROPPED);
    return true;
  }
  if (key === 'f') {
    if (!event.repeat) flipRow();
    return true;
  }
  if (key === 'c' && ours && row.pending.value) {
    if (!event.repeat && !gesture) closeRow();
    return true;
  }
  return false;
}

function crosshairKey(
  event: KeyboardEvent,
  points: { crosshair: { readonly value: PointMm | null }; moveCrosshair(to: PointMm): void },
): boolean {
  const nudge = NUDGES[event.key];
  if (!nudge) return false;
  const step = event.shiftKey ? LONG_NUDGE_MM : NUDGE_MM;
  const from = points.crosshair.value ?? crosshairStart();
  const to = clampToHall(
    { xMm: from.xMm + nudge[0] * step, yMm: from.yMm + nudge[1] * step },
    hall.value,
  );
  keysOnMap.value = true;
  points.moveCrosshair(to);
  showPlace(to);
  if (event.repeat) unsaidMove = true;
  else say(to.xMm === from.xMm && to.yMm === from.yMm ? AT_THE_EDGE : saidCrosshair(to));
  return true;
}

function fillKey(event: KeyboardEvent, onStage: boolean): boolean {
  if (event.altKey) return false;
  const command = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  const ours = onStage || mapHasTheKeys();
  if (command) {
    if (key === 'z' && !event.shiftKey && fillTool.pending.value) {
      if (!gesture) takeFillPoint();
      return true;
    }
    if (key === 'enter' && ours) {
      if (!event.repeat && !gesture) closeFill();
      return true;
    }
    return false;
  }
  if (onStage && crosshairKey(event, fillTool)) return true;
  if (event.shiftKey) return false;
  if (key === 'enter' && ours) {
    if (event.repeat || gesture) return true;
    if (onStage && keysOnMap.value) {
      const at = fillTool.crosshair.value ?? crosshairStart();
      const last = fillTool.points.value.at(-1);
      fillTool.moveCrosshair(at);
      if (!last || last.xMm !== at.xMm || last.yMm !== at.yMm) fillTool.addPoint(at);
      say(saidCorner(fillTool.points.value.length, at));
      return true;
    }
    if (!fillTool.pending.value) return false;
    closeFill();
    return true;
  }
  if (key === 'backspace' && ours) {
    if (!gesture && fillTool.pending.value) takeFillPoint();
    return true;
  }
  if (key === 'escape' && !gesture && fillTool.pending.value) {
    fillTool.drop();
    tell(AREA_DROPPED);
    return true;
  }
  return false;
}

function takeFillPoint() {
  const number = fillTool.points.value.length;
  if (fillTool.takePoint()) say(saidCornerTaken(number));
}

function crosshairStart(): PointMm {
  const cam = camera.value;
  const at = cam ? { xMm: cam.xMm, yMm: cam.yMm } : { xMm: 0, yMm: 0 };
  return clampToHall(
    {
      xMm: Math.round(at.xMm / NUDGE_MM) * NUDGE_MM,
      yMm: Math.round(at.yMm / NUDGE_MM) * NUDGE_MM,
    },
    hall.value,
  );
}

function takeRowPoint() {
  if (row.open()) {
    say(saidOpened(rowHolds()));
    return;
  }
  const number = row.points.value.length;
  if (row.takePoint()) say(saidPointTaken(number, rowHolds()));
}

function flipRow() {
  if (rowChoices.centred) return;
  row.flip();
  say(saidSide(rowChoices.side, row.pending.value ? rowHolds() : null));
}

function zoomByKey(direction: 1 | -1) {
  stepZoom(direction);
  const focused = tableOf(focusedTable());
  if (focused) show([focused]);
}

function onWindowKeyup(event: KeyboardEvent) {
  if (event.key === ' ') spaceHeld.value = false;
  if (event.key === 'Shift') {
    showStroke(false);
    reTurn(false);
    reHoverRow(false);
  }
}

function onPointerLeave() {
  hovering.value = false;
  rowPointer = null;
  row.hoverAt(null);
  fillTool.hoverAt(null);
}

function onWindowBlur() {
  spaceHeld.value = false;
}

const NUDGE_MM = 100;
const LONG_NUDGE_MM = 1000;
const NUDGES: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function onStageKeydown(event: KeyboardEvent) {
  const id = tableAt(event);
  if (pickedUp.value.length) {
    carriedKey(event, id);
    return;
  }
  if (nudgeKey(event)) return;
  if (zoneDraftKey(event)) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  if (tool.value === 'row' || tool.value === 'fill') {
    if (tool.value === 'row' ? rowKey(event, true) : fillKey(event, true)) event.preventDefault();
    else if (event.key === 'Enter' || (event.key === ' ' && keysOnMap.value)) {
      event.preventDefault();
    }
    return;
  }
  if (event.key !== 'Enter' && event.key !== ' ') return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === ' ' && hovering.value && !keysOnMap.value) return;
  const onTheMap = event.target instanceof Element && event.target.matches('.layout-map');
  if (!id && !onTheMap) return;
  event.preventDefault();
  if (event.repeat || gesture) return;
  if (id && event.shiftKey) {
    select(id, true);
    return;
  }
  if (tool.value === 'add') {
    if (!event.shiftKey) placeAtTheMiddle();
    return;
  }
  if (!id) return;
  if (!selection.value.includes(id)) props.editor.select([id]);
  if (props.editor.pickUp(selection.value)) {
    say(saidPickedUp(tablesOf(pickedUp.value), drawnSections.value));
  }
}

let nudging: { from: PointMm[]; by: { dxMm: number; dyMm: number } } | null = null;

function nudgeKey(event: KeyboardEvent): boolean {
  const nudge = NUDGES[event.key];
  if (!nudge || tool.value !== 'select' || !selection.value.length || gesture) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  event.preventDefault();
  event.stopPropagation();
  if (!nudging) {
    nudging = { from: tablesOf(selection.value), by: { dxMm: 0, dyMm: 0 } };
    props.editor.begin();
  }
  const step = event.shiftKey ? LONG_NUDGE_MM : NUDGE_MM;
  nudging.by = clampMove(
    nudging.from,
    { dxMm: nudging.by.dxMm + nudge[0] * step, dyMm: nudging.by.dyMm + nudge[1] * step },
    hall.value,
  );
  props.editor.moveTables(selection.value, nudging.by.dxMm, nudging.by.dyMm);
  show(tablesOf(selection.value));
  return true;
}

function endNudge(): boolean {
  if (!nudging) return false;
  nudging = null;
  return props.editor.end();
}

function carriedKey(event: KeyboardEvent, focused: string | null) {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const ids = pickedUp.value;
  const sections = drawnSections.value;
  const lead = () => tableOf(focused) ?? tablesOf(ids)[0];
  const nudge = NUDGES[event.key];
  if (nudge) {
    event.preventDefault();
    const step = event.shiftKey ? LONG_NUDGE_MM : NUDGE_MM;
    const before = lead();
    props.editor.moveTables(ids, nudge[0] * step, nudge[1] * step);
    const after = lead();
    const stayed = before && after && before.xMm === after.xMm && before.yMm === after.yMm;
    if (event.repeat) unsaidMove = true;
    else say(stayed ? AT_THE_EDGE : saidMoved(tablesOf(ids), after, sections));
    show(tablesOf(ids));
  } else if (event.key.toLowerCase() === 'r') {
    event.preventDefault();
    if (event.repeat) return;
    const by = event.shiftKey ? ANGLE_STEP : 90;
    turnSelection(props.editor, props.tableTypes, by);
    say(saidTurned(tablesOf(ids), by, sections));
    show(tablesOf(ids));
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    if (!event.repeat) dropWhatIsPickedUp(focused);
  } else if (event.key === 'Escape') {
    event.preventDefault();
    props.editor.putBack();
    say(saidPutBack(tablesOf(ids), lead(), sections));
    show(tablesOf(ids));
  }
}

let unsaidMove = false;

function onStageKeyup(event: KeyboardEvent) {
  if (nudging && NUDGES[event.key]) {
    const tables = tablesOf(selection.value);
    const lead = tableOf(tableAt(event)) ?? tables[0];
    if (endNudge()) {
      if (lead) say(saidMoved(tables, lead, drawnSections.value));
    } else say(AT_THE_EDGE);
    return;
  }
  if (!unsaidMove || !NUDGES[event.key]) return;
  unsaidMove = false;
  if (pointTool.value) {
    const at = pointTool.value.crosshair.value;
    if (at) say(saidCrosshair(at));
    return;
  }
  const tables = tablesOf(pickedUp.value);
  const lead = tableOf(tableAt(event)) ?? tables[0];
  if (lead) say(saidMoved(tables, lead, drawnSections.value));
}

function dropWhatIsPickedUp(focused: string | null = focusedTable()) {
  const ids = pickedUp.value;
  if (!ids.length) return;
  props.editor.drop();
  const tables = tablesOf(ids);
  const lead = tableOf(focused) ?? tables[0];
  if (lead) say(saidDropped(tables, lead, drawnSections.value));
}

function onWindowPointerDown() {
  dropWhatIsPickedUp();
}

function onDocumentFocusIn(event: FocusEvent) {
  if (!pickedUp.value.length) return;
  if (event.target instanceof Node && stage.value?.contains(event.target)) return;
  keysOnMap.value = false;
  dropWhatIsPickedUp(null);
}

function placeAtTheMiddle() {
  const cam = camera.value;
  if (!cam) return;
  const size = typeById.value.get(addTypeId.value) ?? STANDARD_TABLE;
  const taken = [
    ...layout.value.tables.map((table) => tableCorners(table, sizeOf(table))),
    ...layout.value.zones.map(zoneCorners),
  ];
  const id = place(clearPlace({ xMm: cam.xMm, yMm: cam.yMm }, size, taken, hall.value));
  if (!id) return;
  void focusTable(id);
  show(tablesOf([id]));
}

function onStageFocusIn(event: FocusEvent) {
  const target = event.target instanceof Element ? event.target : null;
  keysOnMap.value = Boolean(target?.matches(':focus-visible'));
  if (keysOnMap.value && pointTool.value && !pointTool.value.crosshair.value) {
    pointTool.value.moveCrosshair(crosshairStart());
  }
  const table = keysOnMap.value && !pointTool.value ? tableOf(tableAt(event)) : null;
  if (table) show([table]);
}

function onStageFocusOut(event: FocusEvent) {
  const to = event.relatedTarget;
  if (to instanceof Node && stage.value?.contains(to)) return;
  endNudge();
  if (!document.hasFocus()) return;
  keysOnMap.value = false;
  dropWhatIsPickedUp(tableAt(event));
}

watch(
  () => layout.value.tables,
  async (now, before) => {
    const id = focusedTable();
    if (!id || now.some((table) => table.id === id)) return;
    const was = before.find((table) => table.id === id);
    const next = was ? nearestTo(was, now) : (now[0] ?? null);
    await nextTick();
    if (document.activeElement && document.activeElement !== document.body) return;
    if (next) await focusTable(next.id);
    else stage.value?.querySelector<SVGElement>('.layout-map')?.focus();
  },
);

const toolbar = ref<HTMLElement | null>(null);
const toolbarStop = ref('select');

const canUndo = computed(() => props.editor.canUndo.value);
const canRedo = computed(() => props.editor.canRedo.value);

function toolbarButtons(): HTMLButtonElement[] {
  return [...(toolbar.value?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
}

const effectiveStop = computed(() => {
  const off =
    (toolbarStop.value === 'undo' && !canUndo.value) ||
    (toolbarStop.value === 'redo' && !canRedo.value) ||
    (props.settled && ADDING.includes(toolbarStop.value as Tool));
  return off ? 'select' : toolbarStop.value;
});

function onToolbarKeydown(event: KeyboardEvent) {
  const step =
    event.key === 'ArrowRight'
      ? 1
      : event.key === 'ArrowLeft'
        ? -1
        : event.key === 'Home'
          ? 0
          : null;
  if (step === null && event.key !== 'End') return;
  const buttons = toolbarButtons();
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  event.preventDefault();
  const next =
    event.key === 'End'
      ? buttons.length - 1
      : step === 0
        ? 0
        : (at + step! + buttons.length) % buttons.length;
  buttons[next].focus();
}

function onToolbarFocus(event: FocusEvent) {
  const name = (event.target as HTMLElement).dataset.tool;
  if (name) toolbarStop.value = name;
}

watch([canUndo, canRedo], async ([undoable, redoable]) => {
  const focused = (document.activeElement as HTMLElement | null)?.dataset?.tool;
  if (!(focused === 'undo' && !undoable) && !(focused === 'redo' && !redoable)) return;
  if (!toolbar.value?.contains(document.activeElement)) return;
  await nextTick();
  const next =
    focused === 'undo' && redoable ? 'redo' : focused === 'redo' && undoable ? 'undo' : 'select';
  toolbar.value?.querySelector<HTMLButtonElement>(`[data-tool="${next}"]`)?.focus();
});

const FRAME_OUT_PX = 6;
const FRAME_CORNERS = [
  ['top-left', -1, -1],
  ['top-right', 1, -1],
  ['bottom-right', 1, 1],
  ['bottom-left', -1, 1],
] as const;

interface Frame {
  xMm: number;
  yMm: number;
  widthMm: number;
  depthMm: number;
  rotation: number;
}

const restingFrame = computed<Frame | null>(() => {
  if (tool.value !== 'select') return null;
  const chosen = tablesOf(selection.value);
  if (!chosen.length) return null;
  if (chosen.length === 1) {
    const [table] = chosen;
    const size = sizeOf(table);
    return {
      xMm: table.xMm,
      yMm: table.yMm,
      widthMm: size.widthMm,
      depthMm: size.depthMm,
      rotation: table.rotation,
    };
  }
  const box = selectionBounds(layout.value, selection.value, props.tableTypes);
  if (!box) return null;
  return {
    ...centreOf(box),
    widthMm: box.right - box.left,
    depthMm: box.bottom - box.top,
    rotation: 0,
  };
});

const turning = shallowRef<{ frame: Frame; by: number } | null>(null);

const frame = computed<Frame | null>(() =>
  turning.value
    ? { ...turning.value.frame, rotation: turning.value.frame.rotation + turning.value.by }
    : restingFrame.value,
);

onMounted(() => {
  measure();
  if (stage.value) {
    if (typeof ResizeObserver !== 'undefined') {
      resize = new ResizeObserver(measure);
      resize.observe(stage.value);
    }
    stage.value.addEventListener('wheel', onWheel, { passive: false });
  }
  window.addEventListener('keydown', onWindowKeydown);
  window.addEventListener('keyup', onWindowKeyup);
  window.addEventListener('blur', onWindowBlur);
  window.addEventListener('pointerdown', onWindowPointerDown, true);
  document.addEventListener('focusin', onDocumentFocusIn);
});

onBeforeUnmount(() => {
  resize?.disconnect();
  stage.value?.removeEventListener('wheel', onWheel);
  window.removeEventListener('keydown', onWindowKeydown);
  window.removeEventListener('keyup', onWindowKeyup);
  window.removeEventListener('blur', onWindowBlur);
  window.removeEventListener('pointerdown', onWindowPointerDown, true);
  document.removeEventListener('focusin', onDocumentFocusIn);
  props.editor.putBack();
  abandon();
});

watch(
  () => layout.value.id,
  () => {
    props.editor.putBack();
    abandon();
    row.reset();
    fillTool.reset();
    zoneDraft.value = null;
    fillAsked.value = false;
    fit();
  },
);

async function focusSelection() {
  const [first] = tablesOf(selection.value);
  if (!first) return;
  show([first]);
  await focusTable(first.id);
}

defineExpose({
  focusSelection,
  flipRow,
  fillInView: () => openFill(true),
  rowClosed: computed(() => row.closed.value),
});
</script>

<template>
  <div ref="editorRoot" class="layout-editor" data-testid="layout-editor">
    <div
      ref="toolbar"
      class="layout-toolbar"
      role="toolbar"
      aria-label="Layout tools"
      data-testid="layout-toolbar"
      @keydown="onToolbarKeydown"
      @focusin="onToolbarFocus"
    >
      <button
        type="button"
        class="btn btn--secondary btn--compact layout-tool"
        data-tool="select"
        data-testid="layout-tool-select"
        :aria-pressed="tool === 'select'"
        :tabindex="effectiveStop === 'select' ? 0 : -1"
        @click="tool = 'select'"
        :aria-keyshortcuts="'V'"
        :title="'Select (V)'"
      >
        Select<kbd class="layout-tool__key" aria-hidden="true">V</kbd>
      </button>
      <button
        type="button"
        class="btn btn--secondary btn--compact layout-tool"
        data-tool="add"
        data-testid="layout-tool-add"
        :aria-pressed="tool === 'add'"
        :disabled="settled"
        :tabindex="effectiveStop === 'add' ? 0 : -1"
        @click="tool = 'add'"
        :aria-keyshortcuts="'T'"
        :title="'Add table (T)'"
      >
        Add table<kbd class="layout-tool__key" aria-hidden="true">T</kbd>
      </button>
      <button
        type="button"
        class="btn btn--secondary btn--compact layout-tool"
        data-tool="row"
        data-testid="layout-tool-row"
        :aria-pressed="tool === 'row'"
        :disabled="settled"
        :tabindex="effectiveStop === 'row' ? 0 : -1"
        @click="tool = 'row'"
        :aria-keyshortcuts="'W'"
        :title="'Row of tables (W)'"
      >
        Row of tables<kbd class="layout-tool__key" aria-hidden="true">W</kbd>
      </button>
      <button
        type="button"
        class="btn btn--secondary btn--compact layout-tool"
        data-tool="fill"
        data-testid="layout-tool-fill"
        :aria-pressed="tool === 'fill'"
        :disabled="settled"
        :tabindex="effectiveStop === 'fill' ? 0 : -1"
        @click="tool = 'fill'"
        :aria-keyshortcuts="'A'"
        :title="'Fill an area (A)'"
      >
        Fill an area<kbd class="layout-tool__key" aria-hidden="true">A</kbd>
      </button>
      <button
        type="button"
        class="btn btn--secondary btn--compact layout-tool"
        data-tool="zone"
        data-testid="layout-tool-zone"
        :aria-pressed="tool === 'zone'"
        :tabindex="effectiveStop === 'zone' ? 0 : -1"
        @click="tool = 'zone'"
        :aria-keyshortcuts="'Z'"
        :title="'No-table zone (Z)'"
      >
        No-table zone<kbd class="layout-tool__key" aria-hidden="true">Z</kbd>
      </button>
      <button
        type="button"
        class="btn btn--secondary btn--compact layout-tool layout-shortcuts-toggle"
        data-tool="shortcuts"
        data-testid="layout-shortcuts-toggle"
        :aria-pressed="shortcutsShown"
        aria-label="Keyboard shortcuts"
        aria-keyshortcuts="?"
        title="Keyboard shortcuts (?)"
        :tabindex="effectiveStop === 'shortcuts' ? 0 : -1"
        @click="shortcutsShown = !shortcutsShown"
      >
        <IconKeyboard class="layout-shortcuts-toggle__icon" />
      </button>
      <span class="layout-toolbar__spacer" aria-hidden="true" />
      <button
        type="button"
        class="btn btn--secondary btn--compact"
        data-tool="undo"
        data-testid="layout-undo"
        :disabled="!canUndo"
        :tabindex="effectiveStop === 'undo' ? 0 : -1"
        @click="editor.undo()"
      >
        Undo
      </button>
      <button
        type="button"
        class="btn btn--secondary btn--compact"
        data-tool="redo"
        data-testid="layout-redo"
        :disabled="!canRedo"
        :tabindex="effectiveStop === 'redo' ? 0 : -1"
        @click="editor.redo()"
      >
        Redo
      </button>
    </div>

    <div class="layout-stage-frame">
      <div
        ref="stage"
        class="layout-stage"
        :class="{
          'layout-stage--drawing': tool !== 'select' && tool !== 'zone',
          'layout-stage--zone': tool === 'zone',
          'layout-stage--hand': spaceHeld,
          'layout-stage--dragging': dragging,
        }"
        :style="{ aspectRatio: `${layout.imageWidth ?? 4} / ${layout.imageHeight ?? 3}` }"
        data-testid="layout-stage"
        @pointerdown="onPointerDown"
        @contextmenu.prevent="onContextMenu"
        @pointermove="onPointerMove"
        @pointerup="endGesture($event, false)"
        @pointercancel="endGesture($event, true)"
        @pointerenter="hovering = true"
        @pointerleave="onPointerLeave"
        @keydown.capture="onStageKeydown"
        @keyup="onStageKeyup"
        @focusin="onStageFocusIn"
        @focusout="onStageFocusOut"
      >
        <LayoutMap
          :layout="layout"
          :locationName="locationName"
          :sections="sections"
          :tableTypes="tableTypes"
          :imageUrl="imageUrl"
          :imagePending="imagePending"
          :showImage="showImage"
          :imageInGrey="imageInGrey"
          :imageFaded="imageFaded"
          :view="view"
          :selection="selection"
          :guides="guides"
          :carried="pickedUp"
          :aria-describedby="keysId"
          mode="edit"
        >
          <template #default="{ mmPerPx }">
            <rect
              v-if="selectBox"
              class="layout-select-box"
              :x="selectBox.left"
              :y="selectBox.top"
              :width="selectBox.right - selectBox.left"
              :height="selectBox.bottom - selectBox.top"
              fill="var(--mm-blue)"
              fill-opacity="0.08"
              stroke="var(--mm-blue)"
              stroke-width="1"
              stroke-dasharray="4 4"
              vector-effect="non-scaling-stroke"
              aria-hidden="true"
              data-testid="layout-select-box"
            />
            <rect
              v-if="zoneBox"
              class="layout-zone-box"
              :x="zoneBox.left"
              :y="zoneBox.top"
              :width="zoneBox.right - zoneBox.left"
              :height="zoneBox.bottom - zoneBox.top"
              fill="var(--layout-zone-fill)"
              fill-opacity="0.7"
              stroke="var(--layout-zone-edge)"
              stroke-width="1.5"
              stroke-dasharray="6 4"
              vector-effect="non-scaling-stroke"
              aria-hidden="true"
              data-testid="layout-zone-box"
            />
            <g
              v-if="zoneDraft"
              class="layout-zone-draft"
              :transform="`translate(${zoneDraft.cxMm} ${zoneDraft.cyMm}) rotate(${zoneDraft.rotation})`"
              aria-hidden="true"
              data-testid="layout-zone-draft"
            >
              <rect
                :x="-zoneDraft.widthMm / 2"
                :y="-zoneDraft.depthMm / 2"
                :width="zoneDraft.widthMm"
                :height="zoneDraft.depthMm"
                fill="var(--layout-zone-fill)"
                fill-opacity="0.7"
                stroke="var(--mm-blue)"
                stroke-width="1.5"
                vector-effect="non-scaling-stroke"
                class="layout-zone-draft__body"
                data-zone-handle="move"
                data-testid="layout-zone-draft-body"
              />
              <line
                x1="0"
                :y1="-zoneDraft.depthMm / 2"
                x2="0"
                :y2="-zoneDraft.depthMm / 2 - ZONE_STEM_PX * mmPerPx"
                stroke="var(--mm-blue)"
                stroke-width="1.5"
                vector-effect="non-scaling-stroke"
                pointer-events="none"
              />
              <line
                v-for="[sx, sy] in ZONE_EDGES"
                :key="`edge ${sx} ${sy}`"
                :x1="sx ? (sx * zoneDraft.widthMm) / 2 : -zoneDraft.widthMm / 2"
                :y1="sy ? (sy * zoneDraft.depthMm) / 2 : -zoneDraft.depthMm / 2"
                :x2="sx ? (sx * zoneDraft.widthMm) / 2 : zoneDraft.widthMm / 2"
                :y2="sy ? (sy * zoneDraft.depthMm) / 2 : zoneDraft.depthMm / 2"
                stroke="transparent"
                stroke-width="12"
                vector-effect="non-scaling-stroke"
                pointer-events="stroke"
                :style="{ cursor: handleCursor([sx, sy], zoneDraft.rotation) }"
                data-zone-handle="size"
                :data-handle="`${sx},${sy}`"
                data-testid="layout-zone-edge"
              />
              <rect
                v-for="[sx, sy] in ZONE_EDGES"
                :key="`mid ${sx} ${sy}`"
                :x="(sx * zoneDraft.widthMm) / 2 - (sx ? 4 : 8) * mmPerPx"
                :y="(sy * zoneDraft.depthMm) / 2 - (sy ? 4 : 8) * mmPerPx"
                :width="(sx ? 8 : 16) * mmPerPx"
                :height="(sy ? 8 : 16) * mmPerPx"
                :rx="2 * mmPerPx"
                fill="white"
                stroke="var(--mm-blue)"
                stroke-width="1.5"
                vector-effect="non-scaling-stroke"
                :style="{ cursor: handleCursor([sx, sy], zoneDraft.rotation) }"
                data-zone-handle="size"
                :data-handle="`${sx},${sy}`"
                data-testid="layout-zone-edge-handle"
              />
              <rect
                v-for="[sx, sy] in ZONE_CORNERS"
                :key="`corner ${sx} ${sy}`"
                :x="(sx * zoneDraft.widthMm) / 2 - 5 * mmPerPx"
                :y="(sy * zoneDraft.depthMm) / 2 - 5 * mmPerPx"
                :width="10 * mmPerPx"
                :height="10 * mmPerPx"
                fill="white"
                stroke="var(--mm-blue)"
                stroke-width="1.5"
                vector-effect="non-scaling-stroke"
                :style="{ cursor: handleCursor([sx, sy], zoneDraft.rotation) }"
                data-zone-handle="size"
                :data-handle="`${sx},${sy}`"
                data-testid="layout-zone-corner"
              />
              <g class="layout-turn-handle" data-zone-handle="turn" data-testid="layout-zone-turn">
                <circle
                  cx="0"
                  :cy="-zoneDraft.depthMm / 2 - ZONE_KNOB_PX * mmPerPx"
                  :r="14 * mmPerPx"
                  fill="transparent"
                />
                <circle
                  cx="0"
                  :cy="-zoneDraft.depthMm / 2 - ZONE_KNOB_PX * mmPerPx"
                  :r="6 * mmPerPx"
                  fill="white"
                  stroke="var(--mm-blue)"
                  stroke-width="1.5"
                  vector-effect="non-scaling-stroke"
                />
              </g>
            </g>
            <LayoutRowPreview
              v-if="tool === 'row' && (row.pending.value || crosshair)"
              :runs="row.runs.value"
              :poses="row.poses.value"
              :ghosts="row.ghosts.value"
              :withAPoint="row.withAPoint.value"
              :size="row.size.value"
              :points="row.points.value"
              :countAt="
                row.pending.value && !row.refusal.value ? (crosshair ?? row.countAt.value) : null
              "
              :closeAt="row.closeAt.value"
              :finished="row.closed.value || row.drawn.value"
              :crosshair="crosshair"
              :paint="rowPaint"
              :mmPerPx="mmPerPx"
            />
            <LayoutFillPreview
              v-if="tool === 'fill' && (fillTool.pending.value || fillCrosshair || fillArea)"
              :outline="fillTool.outline.value"
              :points="fillTool.points.value"
              :box="fillTool.box.value"
              :area="fillArea"
              :closes="fillTool.closing.value && fillTool.closable.value && !fillTool.crosses.value"
              :crosses="fillTool.crosses.value"
              :crosshair="fillCrosshair"
              :mmPerPx="mmPerPx"
            />
            <g
              v-if="frame"
              class="layout-selection-frame"
              data-testid="layout-selection-frame"
              :transform="`translate(${frame.xMm} ${frame.yMm}) rotate(${frame.rotation})`"
              aria-hidden="true"
            >
              <rect
                :x="-frame.widthMm / 2 - FRAME_OUT_PX * mmPerPx"
                :y="-frame.depthMm / 2 - FRAME_OUT_PX * mmPerPx"
                :width="frame.widthMm + 2 * FRAME_OUT_PX * mmPerPx"
                :height="frame.depthMm + 2 * FRAME_OUT_PX * mmPerPx"
                fill="none"
                stroke="var(--mm-black)"
                stroke-width="1"
                vector-effect="non-scaling-stroke"
                pointer-events="none"
              />
              <g
                v-for="[corner, sx, sy] in FRAME_CORNERS"
                :key="corner"
                class="layout-turn-handle"
                data-turn-handle
                :data-corner="corner"
                data-testid="layout-turn-handle"
              >
                <circle
                  :cx="sx * (frame.widthMm / 2 + FRAME_OUT_PX * mmPerPx)"
                  :cy="sy * (frame.depthMm / 2 + FRAME_OUT_PX * mmPerPx)"
                  :r="14 * mmPerPx"
                  fill="transparent"
                />
                <circle
                  :cx="sx * (frame.widthMm / 2 + FRAME_OUT_PX * mmPerPx)"
                  :cy="sy * (frame.depthMm / 2 + FRAME_OUT_PX * mmPerPx)"
                  :r="5 * mmPerPx"
                  fill="white"
                  stroke="var(--mm-black)"
                  stroke-width="1.5"
                  vector-effect="non-scaling-stroke"
                  data-testid="layout-turn-knob"
                />
              </g>
            </g>
          </template>
        </LayoutMap>
      </div>
      <aside
        v-if="shortcutsShown"
        class="layout-shortcuts"
        :class="{ 'layout-shortcuts--beside': shortcutsBeside }"
        aria-label="Keyboard shortcuts"
        data-testid="layout-shortcuts"
      >
        <button
          type="button"
          class="layout-shortcuts__close"
          aria-label="Hide the keyboard shortcuts"
          data-testid="layout-shortcuts-close"
          @click="shortcutsShown = false"
        >
          <IconCloseRound />
        </button>
        <ScrollBox class="layout-shortcuts__scroll" testid="layout-shortcuts-scroll">
          <LayoutPanelKeyboard class="layout-shortcuts__list" :settled="settled" />
        </ScrollBox>
      </aside>
      <div class="layout-zoom" role="group" aria-label="Zoom" data-testid="layout-zoom-controls">
        <RowMenu
          label="Floorplan"
          :items="viewItems"
          testid="layout-view-menu"
          opens="above"
          buttonClass="btn btn--secondary btn--compact"
          @select="chooseView"
        >
          <template #trigger>Floorplan</template>
        </RowMenu>
        <span class="layout-zoom__rule" aria-hidden="true" />
        <button
          type="button"
          class="btn btn--secondary btn--compact layout-zoom__button"
          data-testid="layout-zoom-out"
          @click="stepZoom(-1)"
        >
          <span aria-hidden="true">-</span><span class="visually-hidden">Zoom out</span>
        </button>
        <span class="layout-zoom__level" data-testid="layout-zoom">
          <span class="visually-hidden">Zoom </span>{{ zoomText }}
        </span>
        <button
          type="button"
          class="btn btn--secondary btn--compact layout-zoom__button"
          data-testid="layout-zoom-in"
          @click="stepZoom(1)"
        >
          <span aria-hidden="true">+</span><span class="visually-hidden">Zoom in</span>
        </button>
        <button
          type="button"
          class="btn btn--secondary btn--compact layout-zoom__button"
          data-testid="layout-fit"
          @click="fit"
        >
          Fit
        </button>
      </div>
    </div>

    <p class="layout-hint" data-testid="layout-hint">{{ hint }}</p>
    <p :id="keysId" class="visually-hidden" data-testid="layout-map-keys">{{ mapKeys }}</p>

    <LayoutFillDialog
      v-model:sectionId="fillSectionId"
      v-model:tableTypeId="addTypeId"
      v-model:inView="fillInView"
      :open="fillAsked"
      :sections="ownSections"
      :tableTypes="tableTypes"
      :area="fillTool.area.value"
      :submission="filling"
      @fill="runFill"
      @close="closeFillDialog"
    />
  </div>
</template>

<style scoped>
.layout-editor {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
}

.layout-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.layout-toolbar__spacer {
  flex: 1;
}

.layout-tool {
  gap: var(--space-2);
}

.layout-tool__key {
  font-family: inherit;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}

.layout-tool[aria-pressed='true'] {
  background: var(--mm-green);
  border-color: var(--mm-green);
  color: var(--mm-white);
}

.layout-tool[aria-pressed='true']:hover:not(:disabled) {
  background: var(--mm-green-hover);
  border-color: var(--mm-green-hover);
}

.layout-tool[aria-pressed='true']:active:not(:disabled) {
  background: var(--mm-green-pressed);
  border-color: var(--mm-green-pressed);
}

.layout-tool[aria-pressed='true'] .layout-tool__key {
  color: var(--mm-white);
}

.layout-tool:disabled .layout-tool__key {
  color: inherit;
}

.layout-shortcuts-toggle {
  min-width: 2.25rem;
  justify-content: center;
}

.layout-shortcuts-toggle__icon {
  font-size: var(--text-md);
}

.layout-shortcuts {
  position: absolute;
  top: var(--space-3);
  left: var(--space-3);
  z-index: 2;
  display: flex;
  flex-direction: column;
  width: v-bind(SHORTCUTS_WIDTH);
  max-width: calc(100% - 2 * var(--space-3));
  max-height: calc(100% - 2 * var(--space-3));
  overflow: hidden;
  background: var(--mm-white);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.layout-shortcuts--beside {
  position: fixed;
  top: calc(var(--space-12) + var(--space-4));
  left: calc((100vw - var(--workspace-max)) / 2 - v-bind(SHORTCUTS_WIDTH) - var(--space-4));
  max-width: none;
  max-height: calc(100vh - var(--space-12) - 2 * var(--space-4));
}

.layout-shortcuts__scroll {
  flex: 1 1 auto;
  min-height: 0;
}

.layout-shortcuts__list {
  padding: var(--space-4);
}

.layout-shortcuts__close {
  position: absolute;
  z-index: 1;
  top: var(--space-3);
  right: var(--space-3);
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--target-min);
  height: var(--target-min);
  padding: 0;
  border: none;
  background: none;
  color: var(--mm-text-muted);
  font-size: var(--text-lg);
  cursor: pointer;
}

.layout-stage-frame {
  position: relative;
}

.layout-zoom {
  position: absolute;
  right: var(--space-3);
  bottom: var(--space-3);
  display: flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1);
  background: var(--mm-white);
  border-radius: var(--radius-card);
  box-shadow: var(--shadow-card);
}

.layout-zoom__rule {
  align-self: stretch;
  width: 1px;
  margin: 0 var(--space-1);
  background: var(--mm-border);
}

.layout-zoom__button {
  min-width: 2.25rem;
  justify-content: center;
}

.layout-zoom__level {
  min-width: 3rem;
  text-align: center;
  font-size: var(--text-xs);
  font-variant-numeric: tabular-nums;
  color: var(--mm-black);
}

.layout-stage {
  position: relative;
  width: 100%;
  min-height: 20rem;
  max-height: max(20rem, calc(100vh - 24rem));
  overflow: hidden;
  background: var(--mm-beige);
  border: 1px solid var(--mm-border);
  border-radius: var(--radius-card);
  touch-action: none;
  user-select: none;
}

.layout-stage :deep(.layout-map) {
  background: var(--mm-beige);
}

.layout-stage:has(:focus-visible) {
  box-shadow: var(--focus-halo);
}

.layout-stage :deep(.layout-map:focus-visible) {
  outline: none;
  box-shadow: none;
}

.layout-stage :deep(.layout-table--button) {
  cursor: move;
}

.layout-stage :deep(.layout-map__label) {
  pointer-events: auto;
  cursor: grab;
}

.layout-select-box,
.layout-zone-box {
  pointer-events: none;
}

.layout-zone-draft__body {
  cursor: move;
}

.layout-stage--drawing,
.layout-stage--drawing :deep(.layout-table--button),
.layout-stage--drawing :deep(.layout-map__label),
.layout-stage--zone,
.layout-stage--zone :deep(.layout-table--button),
.layout-stage--zone :deep(.layout-map__label) {
  cursor: crosshair;
}

.layout-stage--hand,
.layout-stage--hand :deep(.layout-table--button),
.layout-stage--hand :deep(.layout-map__label) {
  cursor: grab;
}

.layout-stage--dragging,
.layout-stage--dragging :deep(.layout-table--button),
.layout-stage--dragging :deep(.layout-map__label) {
  cursor: grabbing;
}

.layout-turn-handle {
  cursor:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M5 12a7 7 0 1 1 2.05 4.95' fill='none' stroke='white' stroke-width='4' stroke-linecap='round'/%3E%3Cpath d='M5 12a7 7 0 1 1 2.05 4.95' fill='none' stroke='black' stroke-width='1.8' stroke-linecap='round'/%3E%3Cpath d='M2 9l3 4 3-4z' fill='black' stroke='white' stroke-width='0.8'/%3E%3C/svg%3E")
      12 12,
    grab;
}

.layout-hint {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--mm-text-muted);
}
</style>
