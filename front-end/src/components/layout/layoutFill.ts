import { computed, reactive, shallowRef, type ComputedRef, type ShallowRef } from 'vue';
import type { Grouping } from './layoutGroups';
import type { FloorplanObject, FloorplanTable, TableTypeObject } from '@/assets/types/datatypes';
import { api } from '@/utils/api';
import { metres } from './layoutDrawing';
import {
  STANDARD_TABLE,
  boxBetween,
  zoneCorners,
  hallOf,
  polygonIsSimple,
  readingOrder,
  tableCorners,
  type Bounds,
  type PointMm,
  type SizeMm,
} from './layoutGeometry';
import { MAX_LAYOUT_TABLES } from './layoutRow';
import type { LayoutEditor, NewTable } from './useLayoutEditor';

export const MAX_FILL_TABLES = 500;

export const fillChoices = reactive({
  howMany: 'count' as 'count' | 'fit',
  count: '30',
  direction: 'across' as 'across' | 'down',
  aisleCm: '120',
});

export const FILL_CHOICES_AT_FIRST = { ...fillChoices } as const;

export type FillArea = { kind: 'box'; box: Bounds } | { kind: 'shape'; corners: PointMm[] };

export interface FillChoice {
  count: number | null;
  direction: 'across' | 'down';
  aisleMm: number;
}

type Pair = [number, number];

export interface FillRequest {
  walls: [];
  obstacles: { polygon: Pair[]; type: 'no_table_zone' }[];
  table_types: {
    id: string;
    name: string;
    width_mm: number;
    height_mm: number;
    max_capacity: number;
  }[];
  counts: Record<string, number>;
  scale_px_per_mm: number;
  room_mm: { width_mm: number; height_mm: number };
  aisle_config: { wallBufferMm: number; tableSpacingMm: number };
  area_mm?: [number, number, number, number];
  area_polygon_mm?: Pair[];
  existing_mm: [Pair, Pair, Pair, Pair][];
  direction: 'across' | 'down';
  grouping?: { size: number; spacer_mm: number };
}

export interface FillAnswer {
  placed_tables: { x_mm: number; y_mm: number; rotation: number }[];
  timed_out: boolean;
}

export const AREA_NEEDS_THREE = 'An area takes three corners or more.';
const MAX_AREA_CORNERS = 50;
export const AREA_HAS_TOO_MANY = `An area takes ${MAX_AREA_CORNERS} corners at most. Take some back.`;
const MIN_BOX_MM = 1;
export const AREA_CROSSES =
  "This shape's sides cross. Move a corner, or take one back, so that they do not.";
export const AREA_DROPPED = 'Area dropped. No table was added.';
export const NOTHING_FITS = 'No table fits in that area.';
export const LAYOUT_IS_FULL = `A layout holds at most ${MAX_LAYOUT_TABLES.toLocaleString('en')} tables.`;
export const FILL_FAILED = 'Could not fill the area. Try again in a moment.';

export function countOf(typed: string): number | null {
  const text = String(typed).trim();
  if (!/^\d+$/.test(text)) return null;
  const count = Number(text);
  return count >= 1 && count <= MAX_FILL_TABLES ? count : null;
}

const pair = (point: PointMm): Pair => [point.xMm, point.yMm];

export function fillRequest(
  layout: FloorplanObject,
  tableTypes: readonly TableTypeObject[],
  tableTypeId: string,
  area: FillArea,
  choice: FillChoice,
  grouping: Grouping | null = null,
): FillRequest {
  const sizeOf = (id: string): SizeMm =>
    tableTypes.find((type) => type.id === id) ?? STANDARD_TABLE;
  const type = tableTypes.find((one) => one.id === tableTypeId);
  const size = sizeOf(tableTypeId);
  const hall = hallOf(layout);
  const room = Math.max(0, MAX_LAYOUT_TABLES - layout.tables.length);
  return {
    walls: [],
    obstacles: layout.zones.map((zone) => ({
      polygon: zoneCorners(zone).map(pair),
      type: 'no_table_zone',
    })),
    table_types: [
      {
        id: tableTypeId,
        name: type?.name ?? 'Table',
        width_mm: size.widthMm,
        height_mm: size.depthMm,
        max_capacity: 1,
      },
    ],
    counts: { [tableTypeId]: Math.min(choice.count ?? MAX_FILL_TABLES, MAX_FILL_TABLES, room) },
    scale_px_per_mm: layout.scalePxPerUnit ?? 0,
    room_mm: { width_mm: hall?.widthMm ?? 0, height_mm: hall?.heightMm ?? 0 },
    aisle_config: { wallBufferMm: 0, tableSpacingMm: choice.aisleMm },
    ...(grouping ? { grouping: { size: grouping.size, spacer_mm: grouping.spacerMm } } : {}),
    ...(area.kind === 'box'
      ? {
          area_mm: [
            area.box.left,
            area.box.top,
            area.box.right - area.box.left,
            area.box.bottom - area.box.top,
          ],
        }
      : { area_polygon_mm: area.corners.map(pair) }),
    existing_mm: layout.tables.map(
      (table) =>
        tableCorners(table, sizeOf(table.tableTypeId)).map(pair) as [Pair, Pair, Pair, Pair],
    ),
    direction: choice.direction,
  };
}

export async function placeTables(marketId: string, request: FillRequest): Promise<FillAnswer> {
  const { data } = await api.post('/floorplans/place-tables', { market_id: marketId, ...request });
  return data as FillAnswer;
}

export function saidFilled(
  placed: number,
  asked: number | null,
  timedOut: boolean,
  sent: number = asked ?? MAX_FILL_TABLES,
): string {
  const short = asked !== null && placed < asked;
  const count = short ? `Placed ${placed} of ${asked}` : `Placed ${placed}`;
  if (timedOut) return `${count} - Fill an area ran out of time before the rest.`;
  if (placed >= sent && (short || asked === null)) {
    return sent < MAX_FILL_TABLES
      ? `${count}. ${LAYOUT_IS_FULL}`
      : `${count}, the most one fill places. Fill again for more.`;
  }
  if (!placed) return NOTHING_FITS;
  return short ? `${count}; the rest did not fit.` : `${count}.`;
}

export function areaSaid(area: FillArea): string {
  if (area.kind === 'shape') return `A shape of ${area.corners.length} corners`;
  const { left, top, right, bottom } = area.box;
  return `A box ${metres(right - left)} by ${metres(bottom - top)}`;
}

export interface FillToolOptions {
  editor: LayoutEditor;
  tableTypes: () => readonly TableTypeObject[];
  sectionId: () => string | null;
  tableTypeId: () => string;
}

export interface FillTool {
  points: Readonly<ShallowRef<PointMm[]>>;
  crosshair: Readonly<ShallowRef<PointMm | null>>;
  box: ComputedRef<Bounds | null>;
  pending: ComputedRef<boolean>;
  closable: ComputedRef<boolean>;
  closing: Readonly<ShallowRef<boolean>>;
  crosses: ComputedRef<boolean>;
  outline: ComputedRef<PointMm[]>;
  area: Readonly<ShallowRef<FillArea | null>>;
  pointNear(at: PointMm, withinMm: number): number | null;
  addPoint(at: PointMm): void;
  takePoint(): boolean;
  movePoint(index: number, to: PointMm): void;
  hoverAt(at: PointMm | null): void;
  hoverClose(on: boolean): void;
  dragTo(ends: [PointMm, PointMm] | null): void;
  moveCrosshair(to: PointMm): void;
  close(): string | null;
  closeBox(): boolean;
  cancel(): void;
  drop(): boolean;
  reset(): void;
  add(answer: FillAnswer): FloorplanTable[];
}

export function useFillTool(options: FillToolOptions): FillTool {
  const points = shallowRef<PointMm[]>([]);
  const hover = shallowRef<PointMm | null>(null);
  const drag = shallowRef<[PointMm, PointMm] | null>(null);
  const crosshair = shallowRef<PointMm | null>(null);
  const closing = shallowRef(false);
  const area = shallowRef<FillArea | null>(null);

  const corners = computed(() => {
    const apart = (a: PointMm, b: PointMm) => Math.hypot(a.xMm - b.xMm, a.yMm - b.yMm) >= 1;
    const own = points.value.filter((point, i, all) => i === 0 || apart(point, all[i - 1]));
    return own.length > 1 && !apart(own[0], own[own.length - 1]) ? own.slice(0, -1) : own;
  });
  const closable = computed(() => corners.value.length >= 3 && area.value === null);
  const crosses = computed(() => corners.value.length >= 3 && !polygonIsSimple(corners.value));

  function clear() {
    points.value = [];
    hover.value = null;
    drag.value = null;
    closing.value = false;
    area.value = null;
  }

  function add(answer: FillAnswer): FloorplanTable[] {
    const sectionId = options.sectionId();
    const tableTypeId = options.tableTypeId();
    const size: SizeMm =
      options.tableTypes().find((type) => type.id === tableTypeId) ?? STANDARD_TABLE;
    const placed: (NewTable & { rotation: number })[] = answer.placed_tables.map((table) => ({
      sectionId,
      tableTypeId,
      xMm: table.x_mm,
      yMm: table.y_mm,
      rotation: table.rotation,
    }));
    clear();
    if (!placed.length) return [];
    const ordered = readingOrder(placed, () => size.depthMm);
    const ids = new Set(options.editor.addTables(ordered));
    options.editor.select([...ids]);
    return (options.editor.layout.value?.tables ?? []).filter((table) => ids.has(table.id));
  }

  return {
    points,
    crosshair,
    box: computed(() => (drag.value ? boxBetween(drag.value[0], drag.value[1]) : null)),
    pending: computed(() => points.value.length > 0 || drag.value !== null),
    closable,
    closing,
    crosses,
    outline: computed(() =>
      hover.value && points.value.length && !closing.value && area.value === null
        ? [...points.value, hover.value]
        : points.value,
    ),
    area,
    pointNear(at, withinMm) {
      let nearest: number | null = null;
      let least = withinMm;
      points.value.forEach((point, index) => {
        const away = Math.hypot(point.xMm - at.xMm, point.yMm - at.yMm);
        if (away <= least) {
          nearest = index;
          least = away;
        }
      });
      return nearest;
    },
    addPoint(at) {
      if (area.value) return;
      points.value = [...points.value, at];
      closing.value = false;
    },
    takePoint() {
      if (!points.value.length || area.value) return false;
      points.value = points.value.slice(0, -1);
      return true;
    },
    movePoint(index, to) {
      points.value = points.value.map((point, at) => (at === index ? to : point));
    },
    hoverAt(at) {
      hover.value = at;
      closing.value = false;
    },
    hoverClose(on) {
      closing.value = on;
    },
    dragTo(ends) {
      drag.value = ends;
    },
    moveCrosshair(to) {
      crosshair.value = to;
      hover.value = null;
      closing.value = false;
    },
    close() {
      if (area.value) return null;
      if (corners.value.length < 3) return AREA_NEEDS_THREE;
      if (corners.value.length > MAX_AREA_CORNERS) return AREA_HAS_TOO_MANY;
      if (crosses.value) return AREA_CROSSES;
      area.value = { kind: 'shape', corners: corners.value };
      closing.value = false;
      hover.value = null;
      return null;
    },
    closeBox() {
      if (!drag.value) return false;
      const box = boxBetween(drag.value[0], drag.value[1]);
      drag.value = null;
      if (box.right - box.left < MIN_BOX_MM || box.bottom - box.top < MIN_BOX_MM) return false;
      area.value = { kind: 'box', box };
      return true;
    },
    cancel() {
      area.value = null;
    },
    drop() {
      const had = points.value.length > 0 || drag.value !== null || area.value !== null;
      clear();
      return had;
    },
    reset() {
      clear();
      crosshair.value = null;
    },
    add,
  };
}
