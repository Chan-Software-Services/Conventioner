import { computed, reactive, shallowRef, type ComputedRef, type ShallowRef } from 'vue';
import type { FloorplanObject, FloorplanTable, TableTypeObject } from '@/assets/types/datatypes';
import {
  ANGLE_STEP,
  STANDARD_TABLE,
  angleFrom,
  snapAngle,
  zoneCorners,
  hallOf,
  fitStroke,
  placeAlongRuns,
  placeRows,
  readStroke,
  smoothRuns,
  snapPoint,
  strokeRuns,
  tableCorners,
  type Hall,
  type PathPose,
  type PointMm,
  type RowSide,
  type Run,
  type SizeMm,
  type StrokeOptions,
} from './layoutGeometry';
import { groupRefusal, groupingOf } from './layoutGroups';
import { lengthMmOf, saidNoLength } from './layoutLength';
import type { LayoutEditor, NewTable } from './useLayoutEditor';

export const MAX_LAYOUT_TABLES = 1000;

export const MAX_ROWS = 10;

export const STROKE_PX = {
  keep: 2,
  step: 4,
  smooth: 16,
  tolerance: 12,
  gap: 8,
  close: 24,
  straight: 10,
  straightMost: 24,
} as const;

export const MAX_STROKE_SAMPLES = 2000;

export interface KeptStroke {
  kept: PointMm[];
  keptAt: { x: number; y: number };
  keepPx: number;
}

export const strokeFrom = (press: PointMm, at: { x: number; y: number }): KeptStroke => ({
  kept: [press],
  keptAt: at,
  keepPx: STROKE_PX.keep,
});

export function keepSample(stroke: KeptStroke, place: PointMm, at: { x: number; y: number }) {
  if (Math.hypot(at.x - stroke.keptAt.x, at.y - stroke.keptAt.y) < stroke.keepPx) return;
  stroke.kept.push(place);
  stroke.keptAt = at;
  if (stroke.kept.length >= MAX_STROKE_SAMPLES) {
    stroke.kept = stroke.kept.filter((_, index) => index % 2 === 0);
    stroke.keepPx *= 2;
  }
}

export function strokeOptions(pxPerMm: number, straight: boolean): StrokeOptions {
  const mm = (px: number) => px / pxPerMm;
  return {
    stepMm: mm(STROKE_PX.step),
    smoothMm: mm(STROKE_PX.smooth),
    toleranceMm: mm(STROKE_PX.tolerance),
    gapMm: mm(STROKE_PX.gap),
    closeWithinMm: mm(STROKE_PX.close),
    straightWithinMm: mm(STROKE_PX.straight),
    straightMostMm: mm(STROKE_PX.straightMost),
    straight,
  };
}

export const rowChoices = reactive({
  side: 'right' as 'right' | 'left',
  centred: true,
  gapCm: '0',
  rows: '1',
  aisleCm: '120',
  spread: false,
});

export const ROW_CHOICES_AT_FIRST = { ...rowChoices } as const;

export function rowsOf(typed: string): number {
  const rows = Math.floor(Number(String(typed).trim()));
  return Number.isFinite(rows) && rows >= 1 ? Math.min(rows, MAX_ROWS) : 1;
}

export function rowFieldErrors() {
  return {
    gap: lengthMmOf(rowChoices.gapCm) === null ? saidNoLength('gap') : '',
    aisle: lengthMmOf(rowChoices.aisleCm) === null ? saidNoLength('aisle') : '',
  };
}

export const ROW_ANGLE_HELD = 0.5;

export function heldToTheSteps(last: PointMm, at: PointMm, snapped: PointMm): PointMm {
  const offTheSteps = (point: PointMm) => {
    const angle = angleFrom(last, point);
    return Math.abs(snapAngle(angle, ANGLE_STEP) - angle);
  };
  const didSnap = snapped.xMm !== at.xMm || snapped.yMm !== at.yMm;
  if (didSnap && offTheSteps(snapped) < ROW_ANGLE_HELD) return snapped;
  const length = Math.hypot(at.xMm - last.xMm, at.yMm - last.yMm);
  const turn = (snapAngle(angleFrom(last, at), ANGLE_STEP) * Math.PI) / 180;
  return { xMm: last.xMm + length * Math.cos(turn), yMm: last.yMm + length * Math.sin(turn) };
}

export function standingShapes(
  layout: Pick<FloorplanObject, 'tables' | 'zones'>,
  sizeOf: (table: FloorplanTable) => SizeMm,
): PointMm[][] {
  return [
    ...layout.tables.map((table) => tableCorners(table, sizeOf(table))),
    ...layout.zones.map(zoneCorners),
  ];
}

const extentOf = (hall: Hall | null) =>
  hall ? { widthMm: hall.widthMm, depthMm: hall.heightMm } : undefined;

export function rowOnFrom(
  table: Pick<FloorplanTable, 'xMm' | 'yMm' | 'rotation'>,
  size: SizeMm,
  count: number,
  options: { gapMm: number; obstacles: readonly (readonly PointMm[])[]; hall: Hall | null },
): PathPose[] {
  const turn = (table.rotation * Math.PI) / 180;
  const from = size.widthMm / 2 + options.gapMm;
  const reach = options.hall
    ? Math.hypot(options.hall.widthMm, options.hall.heightMm)
    : count * (size.widthMm + options.gapMm);
  const toward = (way: 1 | -1) => {
    const at = (far: number): PointMm => ({
      xMm: table.xMm + way * Math.cos(turn) * far,
      yMm: table.yMm + way * Math.sin(turn) * far,
    });
    return placeAlongRuns([[at(from), at(from + reach)]], {
      ...size,
      gapMm: options.gapMm,
      side: 'centre',
      obstacles: options.obstacles,
      extent: extentOf(options.hall),
      maxCount: count,
    });
  };
  const on = toward(1);
  if (on[0]?.startS === 0) return on;
  const back = toward(-1);
  return (back[0]?.startS ?? Infinity) < (on[0]?.startS ?? Infinity) ? back : on;
}

export interface RowToolOptions {
  editor: LayoutEditor;
  tableTypes: () => readonly TableTypeObject[];
  sectionId: () => string | null;
  tableTypeId: () => string;
}

export interface RowTool {
  points: Readonly<ShallowRef<PointMm[]>>;
  crosshair: Readonly<ShallowRef<PointMm | null>>;
  pending: ComputedRef<boolean>;
  placeable: ComputedRef<boolean>;
  stroking: ComputedRef<boolean>;
  drawn: Readonly<ShallowRef<boolean>>;
  closed: Readonly<ShallowRef<boolean>>;
  closable: ComputedRef<boolean>;
  closing: Readonly<ShallowRef<boolean>>;
  closeAt: ComputedRef<PointMm | null>;
  runs: ComputedRef<Run[]>;
  poses: ComputedRef<PathPose[]>;
  ghosts: ComputedRef<PathPose[]>;
  withAPoint: ComputedRef<number>;
  refusal: ComputedRef<string>;
  size: ComputedRef<SizeMm>;
  countAt: ComputedRef<PointMm | null>;
  side: ComputedRef<RowSide>;
  snapped(at: PointMm, withinMm: number, reachMm?: number): PointMm;
  pointNear(at: PointMm, withinMm: number): number | null;
  addPoint(at: PointMm): void;
  close(): boolean;
  open(): boolean;
  hoverClose(on: boolean): void;
  takePoint(): boolean;
  movePoint(index: number, to: PointMm): void;
  hoverAt(at: PointMm | null): void;
  strokeTo(samples: readonly PointMm[] | null, options?: StrokeOptions): void;
  endStroke(): 'none' | 'straight' | 'curve';
  moveCrosshair(to: PointMm): void;
  flip(): void;
  drop(): boolean;
  reset(): void;
  place(): FloorplanTable[];
}

const samePose = (a: PathPose, b: PathPose) =>
  Math.hypot(a.xMm - b.xMm, a.yMm - b.yMm) < 0.5 && Math.abs(a.rotation - b.rotation) < 0.01;

export function useRowTool(options: RowToolOptions): RowTool {
  const points = shallowRef<PointMm[]>([]);
  const hover = shallowRef<PointMm | null>(null);
  const stroke = shallowRef<{ samples: readonly PointMm[]; options: StrokeOptions } | null>(null);
  const drawn = shallowRef(false);
  const crosshair = shallowRef<PointMm | null>(null);
  const closed = shallowRef(false);
  const closing = shallowRef(false);
  const places = computed(() => {
    const apart = (a: PointMm, b: PointMm) => Math.hypot(a.xMm - b.xMm, a.yMm - b.yMm) >= 1;
    const own = points.value.filter((point, i, all) => i === 0 || apart(point, all[i - 1]));
    return own.length > 1 && !apart(own[0], own[own.length - 1]) ? own.length - 1 : own.length;
  });
  const closable = computed(() => places.value >= 3 && !closed.value);
  const read = computed(() =>
    stroke.value ? readStroke(stroke.value.samples, stroke.value.options) : null,
  );
  const drawnClosed = computed(() =>
    read.value ? read.value.kind === 'closed' : closed.value || (closing.value && closable.value),
  );

  const layout = () => options.editor.layout.value;
  const typeSize = (id: string): SizeMm =>
    options.tableTypes().find((type) => type.id === id) ?? STANDARD_TABLE;
  const size = computed(() => typeSize(options.tableTypeId()));
  const side = computed<RowSide>(() => (rowChoices.centred ? 'centre' : rowChoices.side));

  const shapes = computed(() => {
    const now = layout();
    return now ? standingShapes(now, (table) => typeSize(table.tableTypeId)) : [];
  });
  const tableShapes = computed(() => shapes.value.slice(0, layout()?.tables.length ?? 0));

  const path = computed<PointMm[]>(() => {
    if (drawnClosed.value || drawn.value) return points.value;
    return hover.value && points.value.length ? [...points.value, hover.value] : points.value;
  });
  const runs = computed(() =>
    read.value ? strokeRuns(read.value) : smoothRuns(path.value, { closed: drawnClosed.value }),
  );
  const refusal = computed(() => {
    const errors = rowFieldErrors();
    return errors.gap || (rowsOf(rowChoices.rows) > 1 ? errors.aisle : '') || groupRefusal();
  });
  const laidRuns = computed(() =>
    read.value ? strokeRuns(read.value) : smoothRuns(points.value, { closed: drawnClosed.value }),
  );
  const rowsAlong = (along: Run[]): PathPose[][] => {
    const now = layout();
    if (!now || !along.length || refusal.value) return [];
    return placeRows(along, {
      ...size.value,
      gapMm: lengthMmOf(rowChoices.gapCm) ?? 0,
      side: side.value,
      obstacles: shapes.value,
      extent: extentOf(hallOf(now)),
      maxCount: Math.max(0, MAX_LAYOUT_TABLES - now.tables.length),
      rows: rowsOf(rowChoices.rows),
      aisleMm: lengthMmOf(rowChoices.aisleCm) ?? 0,
      spread: drawnClosed.value || rowChoices.spread,
      group: groupingOf(),
    });
  };
  const laidRows = computed(() => rowsAlong(laidRuns.value));
  const poses = computed(() => laidRows.value.flat());
  const nextRows = computed(() =>
    read.value || path.value.length === points.value.length ? [] : rowsAlong(runs.value),
  );
  const ghosts = computed(() =>
    nextRows.value.flatMap((whole, k) => {
      const laid = laidRows.value[k] ?? [];
      return whole.filter((pose, i) => !(laid[i] && samePose(pose, laid[i])));
    }),
  );
  const withAPoint = computed(() =>
    ghosts.value.length ? nextRows.value.reduce((sum, one) => sum + one.length, 0) : 0,
  );

  const placeable = computed(
    () => read.value !== null || drawn.value || drawnClosed.value || points.value.length >= 2,
  );

  function clear() {
    points.value = [];
    hover.value = null;
    stroke.value = null;
    drawn.value = false;
    closed.value = false;
    closing.value = false;
  }

  function place(): FloorplanTable[] {
    if (refusal.value) return [];
    if (!placeable.value) return [];
    const sectionId = options.sectionId();
    const tableTypeId = options.tableTypeId();
    const added: NewTable[] = poses.value.map((pose) => ({
      sectionId,
      tableTypeId,
      xMm: pose.xMm,
      yMm: pose.yMm,
      rotation: pose.rotation,
    }));
    clear();
    if (!added.length) return [];
    const ids = new Set(options.editor.addTables(added));
    options.editor.select([...ids]);
    return (layout()?.tables ?? []).filter((table) => ids.has(table.id));
  }

  return {
    points,
    crosshair,
    pending: computed(() => points.value.length > 0 || stroke.value !== null),
    placeable,
    stroking: computed(() => stroke.value !== null),
    drawn,
    closed,
    closable,
    closing,
    closeAt: computed(() => {
      if (read.value) return read.value.kind === 'closed' ? stroke.value!.samples[0] : null;
      return closing.value && closable.value ? points.value[0] : null;
    }),
    runs,
    poses,
    ghosts,
    withAPoint,
    refusal,
    size,
    countAt: computed(() => {
      if (stroke.value) return stroke.value.samples.at(-1) ?? null;
      return (drawnClosed.value ? points.value[0] : path.value.at(-1)) ?? null;
    }),
    side,
    snapped: (at, withinMm, reachMm = 0) => snapPoint(at, tableShapes.value, withinMm, reachMm),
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
      if (closed.value || drawn.value) return;
      points.value = [...points.value, at];
      closing.value = false;
    },
    close() {
      if (!closable.value) return false;
      closed.value = true;
      closing.value = false;
      hover.value = null;
      return true;
    },
    open() {
      if (!closed.value) return false;
      closed.value = false;
      return true;
    },
    hoverClose(on) {
      closing.value = on;
    },
    takePoint() {
      if (!points.value.length) return false;
      points.value = points.value.slice(0, -1);
      if (points.value.length < 3) closed.value = false;
      if (points.value.length < 2) drawn.value = false;
      return true;
    },
    movePoint(index, to) {
      points.value = points.value.map((point, at) => (at === index ? to : point));
    },
    hoverAt(at) {
      hover.value = drawn.value ? null : at;
      closing.value = false;
    },
    strokeTo(samples, strokeOptions) {
      if (!samples) {
        stroke.value = null;
        return;
      }
      const readBy = strokeOptions ?? stroke.value?.options;
      if (!readBy || points.value.length) return;
      stroke.value = { samples, options: readBy };
    },
    endStroke() {
      const held = stroke.value;
      const was = read.value;
      stroke.value = null;
      if (!held || !was || was.kind === 'none') return 'none';
      hover.value = null;
      closing.value = false;
      if (was.kind === 'straight') {
        points.value = [...was.ends];
        drawn.value = true;
        return 'straight';
      }
      const fit = fitStroke(held.samples, held.options);
      const loop = fit.closed && fit.points.length >= 3;
      if (!smoothRuns(fit.points, { closed: loop }).length) return 'none';
      points.value = fit.points;
      closed.value = loop;
      drawn.value = true;
      return 'curve';
    },
    moveCrosshair(to) {
      crosshair.value = to;
      hover.value = null;
      closing.value = false;
    },
    flip() {
      rowChoices.side = rowChoices.side === 'right' ? 'left' : 'right';
    },
    drop() {
      const had = points.value.length > 0 || stroke.value !== null;
      clear();
      return had;
    },
    reset() {
      clear();
      crosshair.value = null;
    },
    place,
  };
}
