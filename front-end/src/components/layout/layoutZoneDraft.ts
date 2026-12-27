import type { FloorplanZone } from '@/assets/types/datatypes';
import {
  ANGLE_STEP,
  angleFrom,
  roundTurn,
  snapAngle,
  zoneBounds,
  zoneCorners,
  type Bounds,
  type Hall,
  type PointMm,
} from './layoutGeometry';

export const MIN_ZONE_SIDE_MM = 100;

export const ZONE_DRAFT_DRAWN =
  'Zone drawn. Move it, size it by an edge or a corner, or turn it by its knob, then press Enter ' +
  'to add it.';
export const ZONE_DROPPED = 'Zone dropped. No zone was added.';
export const ZONE_TOO_SMALL = 'Drag a larger box to mark a no-table zone.';
export const ZONE_OFF_THE_FLOORPLAN =
  'Too little of the zone is on the floorplan. Move it further on, then press Enter to add it.';

export interface ZoneDraft {
  cxMm: number;
  cyMm: number;
  widthMm: number;
  depthMm: number;
  rotation: number;
}

export type ZoneHandle = readonly [sx: -1 | 0 | 1, sy: -1 | 0 | 1];

export const ZONE_CORNERS: readonly ZoneHandle[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];
export const ZONE_EDGES: readonly ZoneHandle[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

export type ZoneEditMode = 'move' | 'size' | 'turn';
const ZONE_EDIT_MODES: readonly ZoneEditMode[] = ['move', 'size', 'turn'];

export function zoneHandleNamed(
  mode: string | null,
  side: string | null,
): { mode: ZoneEditMode; handle: ZoneHandle } | null {
  const named = ZONE_EDIT_MODES.find((one) => one === mode);
  if (!named) return null;
  if (named !== 'size') return { mode: named, handle: [0, 0] };
  const handle = [...ZONE_CORNERS, ...ZONE_EDGES].find(([sx, sy]) => `${sx},${sy}` === side);
  return handle ? { mode: named, handle } : null;
}

export function draftOnTheFloorplan(draft: ZoneDraft, hall: Hall | null): boolean {
  if (!hall) return true;
  const on = clippedToTheHall(zoneCorners(shapeOfDraft(draft)), hall);
  const turn = (draft.rotation * Math.PI) / 180;
  const along = (ux: number, uy: number) => {
    const reach = on.map((point) => point.xMm * ux + point.yMm * uy);
    return reach.length ? Math.max(...reach) - Math.min(...reach) : 0;
  };
  const least = MIN_ZONE_SIDE_MM - 1e-3;
  return (
    along(Math.cos(turn), Math.sin(turn)) >= least &&
    along(-Math.sin(turn), Math.cos(turn)) >= least
  );
}

function clippedToTheHall(corners: readonly PointMm[], hall: Hall): PointMm[] {
  const edges: ((point: PointMm) => number)[] = [
    (point) => point.xMm,
    (point) => hall.widthMm - point.xMm,
    (point) => point.yMm,
    (point) => hall.heightMm - point.yMm,
  ];
  let shape = [...corners];
  for (const inside of edges) {
    const kept: PointMm[] = [];
    shape.forEach((point, i) => {
      const next = shape[(i + 1) % shape.length];
      const [a, b] = [inside(point), inside(next)];
      if (a >= 0) kept.push(point);
      if (a >= 0 !== b >= 0) {
        const t = a / (a - b);
        kept.push({
          xMm: point.xMm + (next.xMm - point.xMm) * t,
          yMm: point.yMm + (next.yMm - point.yMm) * t,
        });
      }
    });
    shape = kept;
  }
  return shape;
}

export function draftOfBox(box: Bounds): ZoneDraft {
  return {
    cxMm: (box.left + box.right) / 2,
    cyMm: (box.top + box.bottom) / 2,
    widthMm: box.right - box.left,
    depthMm: box.bottom - box.top,
    rotation: 0,
  };
}

export function boxOfDraft(draft: ZoneDraft): Bounds {
  return {
    left: draft.cxMm - draft.widthMm / 2,
    top: draft.cyMm - draft.depthMm / 2,
    right: draft.cxMm + draft.widthMm / 2,
    bottom: draft.cyMm + draft.depthMm / 2,
  };
}

export function shapeOfDraft(
  draft: ZoneDraft,
): Pick<FloorplanZone, 'xMm' | 'yMm' | 'widthMm' | 'depthMm' | 'rotation'> {
  return {
    xMm: draft.cxMm - draft.widthMm / 2,
    yMm: draft.cyMm - draft.depthMm / 2,
    widthMm: draft.widthMm,
    depthMm: draft.depthMm,
    rotation: draft.rotation,
  };
}

export function movedDraft(start: ZoneDraft, by: { dxMm: number; dyMm: number }): ZoneDraft {
  return { ...start, cxMm: start.cxMm + by.dxMm, cyMm: start.cyMm + by.dyMm };
}

function axesOf(rotation: number): { ux: PointMm; uy: PointMm } {
  const turn = (rotation * Math.PI) / 180;
  return {
    ux: { xMm: Math.cos(turn), yMm: Math.sin(turn) },
    uy: { xMm: -Math.sin(turn), yMm: Math.cos(turn) },
  };
}

export function sizedDraft(start: ZoneDraft, handle: ZoneHandle, at: PointMm): ZoneDraft {
  const [sx, sy] = handle;
  const { ux, uy } = axesOf(start.rotation);
  const held = {
    xMm: start.cxMm - (ux.xMm * sx * start.widthMm) / 2 - (uy.xMm * sy * start.depthMm) / 2,
    yMm: start.cyMm - (ux.yMm * sx * start.widthMm) / 2 - (uy.yMm * sy * start.depthMm) / 2,
  };
  const vx = at.xMm - held.xMm;
  const vy = at.yMm - held.yMm;
  const widthMm = sx ? Math.max(MIN_ZONE_SIDE_MM, sx * (vx * ux.xMm + vy * ux.yMm)) : start.widthMm;
  const depthMm = sy ? Math.max(MIN_ZONE_SIDE_MM, sy * (vx * uy.xMm + vy * uy.yMm)) : start.depthMm;
  return {
    ...start,
    widthMm,
    depthMm,
    cxMm: held.xMm + (ux.xMm * sx * widthMm) / 2 + (uy.xMm * sy * depthMm) / 2,
    cyMm: held.yMm + (ux.yMm * sx * widthMm) / 2 + (uy.yMm * sy * depthMm) / 2,
  };
}

export function turnedDraft(
  start: ZoneDraft,
  fromMm: PointMm,
  at: PointMm,
  fine: boolean,
): ZoneDraft {
  const centre = { xMm: start.cxMm, yMm: start.cyMm };
  const by = angleFrom(centre, at) - angleFrom(centre, fromMm);
  return {
    ...start,
    rotation: roundTurn(snapAngle(start.rotation + by, fine ? 1 : ANGLE_STEP)),
  };
}

export function heldInHall<Z extends Pick<FloorplanZone, 'xMm' | 'yMm' | 'widthMm' | 'depthMm'>>(
  zone: Z & { rotation?: number },
  hall: Hall | null,
): Z & { rotation?: number } {
  if (!hall) return zone;
  if (!roundTurn(zone.rotation ?? 0)) {
    const left = Math.max(zone.xMm, 0);
    const top = Math.max(zone.yMm, 0);
    const right = Math.min(zone.xMm + zone.widthMm, hall.widthMm);
    const bottom = Math.min(zone.yMm + zone.depthMm, hall.heightMm);
    return { ...zone, xMm: left, yMm: top, widthMm: right - left, depthMm: bottom - top };
  }
  const round = zoneBounds(zone);
  const scale = Math.min(
    1,
    hall.widthMm / (round.right - round.left),
    hall.heightMm / (round.bottom - round.top),
  );
  const widthMm = zone.widthMm * scale;
  const depthMm = zone.depthMm * scale;
  const cx = zone.xMm + zone.widthMm / 2;
  const cy = zone.yMm + zone.depthMm / 2;
  const halfW = ((round.right - round.left) * scale) / 2;
  const halfH = ((round.bottom - round.top) * scale) / 2;
  const heldCx = Math.min(Math.max(cx, halfW), hall.widthMm - halfW);
  const heldCy = Math.min(Math.max(cy, halfH), hall.heightMm - halfH);
  return {
    ...zone,
    xMm: heldCx - widthMm / 2,
    yMm: heldCy - depthMm / 2,
    widthMm,
    depthMm,
  };
}

const CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'] as const;

export function handleCursor(handle: ZoneHandle, rotation: number): (typeof CURSORS)[number] {
  const [sx, sy] = handle;
  const way = (Math.atan2(sy, sx) * 180) / Math.PI + rotation;
  const step = Math.round((((way % 180) + 180) % 180) / 45) % 4;
  return CURSORS[step];
}
