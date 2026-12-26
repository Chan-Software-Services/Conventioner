import type { FloorplanObject, FloorplanZone, SectionStyle } from '@/assets/types/datatypes';
import type { Grouping } from './layoutGroups';

export interface PointMm {
  xMm: number;
  yMm: number;
}

export interface SizeMm {
  widthMm: number;
  depthMm: number;
}

export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Hall {
  widthMm: number;
  heightMm: number;
}

export const STANDARD_TABLE: SizeMm = { widthMm: 1830, depthMm: 760 };

export function hallOf(
  floorplan: Pick<FloorplanObject, 'imageWidth' | 'imageHeight' | 'scalePxPerUnit'>,
): Hall | null {
  const { imageWidth, imageHeight, scalePxPerUnit } = floorplan;
  if (!imageWidth || !imageHeight || !scalePxPerUnit) return null;
  return { widthMm: imageWidth / scalePxPerUnit, heightMm: imageHeight / scalePxPerUnit };
}

export function tableCorners(
  table: PointMm & { rotation: number },
  size: SizeMm,
): [PointMm, PointMm, PointMm, PointMm] {
  const turn = (table.rotation * Math.PI) / 180;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const halfWidth = size.widthMm / 2;
  const halfDepth = size.depthMm / 2;
  const corner = (dx: number, dy: number): PointMm => ({
    xMm: table.xMm + dx * cos - dy * sin,
    yMm: table.yMm + dx * sin + dy * cos,
  });
  return [
    corner(-halfWidth, -halfDepth),
    corner(halfWidth, -halfDepth),
    corner(halfWidth, halfDepth),
    corner(-halfWidth, halfDepth),
  ];
}

export function tableBounds(table: PointMm & { rotation: number }, size: SizeMm): Bounds {
  const corners = tableCorners(table, size);
  const xs = corners.map((corner) => corner.xMm);
  const ys = corners.map((corner) => corner.yMm);
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}

export function unionOf(boxes: readonly Bounds[]): Bounds | null {
  if (!boxes.length) return null;
  return boxes.reduce((all, box) => ({
    left: Math.min(all.left, box.left),
    top: Math.min(all.top, box.top),
    right: Math.max(all.right, box.right),
    bottom: Math.max(all.bottom, box.bottom),
  }));
}

export function overlaps(a: Bounds, b: Bounds): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

export const PALETTE_SIZE = 8;

export function sectionColors(
  sectionIds: readonly string[],
  styles: readonly Pick<SectionStyle, 'sectionId' | 'color'>[],
): Map<string, number> {
  const chosen = new Map<string, number>();
  for (const { sectionId, color } of styles) {
    if (
      sectionIds.includes(sectionId) &&
      Number.isInteger(color) &&
      color >= 1 &&
      color <= PALETTE_SIZE
    ) {
      chosen.set(sectionId, color);
    }
  }
  const used = new Set(chosen.values());
  const colors = new Map<string, number>();
  for (const sectionId of sectionIds) {
    const own = chosen.get(sectionId);
    if (own !== undefined) {
      colors.set(sectionId, own);
      continue;
    }
    if (used.size >= PALETTE_SIZE) used.clear();
    let next = 1;
    while (used.has(next)) next += 1;
    used.add(next);
    colors.set(sectionId, next);
  }
  return colors;
}

export interface LabelPlacement {
  own: readonly Bounds[];
  taken: readonly Bounds[];
  hall: Hall | null;
  widthMm: number;
  heightMm: number;
  gapMm: number;
}

export function sectionLabelAt(placement: LabelPlacement): PointMm | null {
  const { own, taken, hall, widthMm, heightMm, gapMm } = placement;
  const box = unionOf(own);
  if (!box) return null;
  const middle = { xMm: (box.left + box.right) / 2, yMm: (box.top + box.bottom) / 2 };
  const centre = hall ? { xMm: hall.widthMm / 2, yMm: hall.heightMm / 2 } : middle;
  const wide = box.right - box.left >= box.bottom - box.top;

  type Side = 'top' | 'bottom' | 'left' | 'right';
  const across: [Side, Side] = middle.yMm <= centre.yMm ? ['bottom', 'top'] : ['top', 'bottom'];
  const along: [Side, Side] = middle.xMm <= centre.xMm ? ['right', 'left'] : ['left', 'right'];
  const sides: Side[] = wide ? [...across, ...along] : [...along, ...across];

  const boxAt = (at: PointMm): Bounds => ({
    left: at.xMm - widthMm / 2,
    right: at.xMm + widthMm / 2,
    top: at.yMm - heightMm / 2,
    bottom: at.yMm + heightMm / 2,
  });
  const free = (at: PointMm): boolean => {
    const label = boxAt(at);
    if (
      hall &&
      (label.left < 0 ||
        label.top < 0 ||
        label.right > hall.widthMm ||
        label.bottom > hall.heightMm)
    ) {
      return false;
    }
    return !taken.some((other) => overlaps(label, other));
  };
  const onSide = (side: Side, slide: number): PointMm | null => {
    if (side === 'top' || side === 'bottom') {
      const xMm = middle.xMm + slide;
      const beside = own.filter(
        (table) => table.left < xMm + widthMm / 2 && xMm - widthMm / 2 < table.right,
      );
      if (!beside.length) return null;
      return side === 'top'
        ? { xMm, yMm: Math.min(...beside.map((table) => table.top)) - gapMm - heightMm / 2 }
        : { xMm, yMm: Math.max(...beside.map((table) => table.bottom)) + gapMm + heightMm / 2 };
    }
    const yMm = middle.yMm + slide;
    const beside = own.filter(
      (table) => table.top < yMm + heightMm / 2 && yMm - heightMm / 2 < table.bottom,
    );
    if (!beside.length) return null;
    return side === 'left'
      ? { xMm: Math.min(...beside.map((table) => table.left)) - gapMm - widthMm / 2, yMm }
      : { xMm: Math.max(...beside.map((table) => table.right)) + gapMm + widthMm / 2, yMm };
  };

  let first: PointMm | null = null;
  for (const side of sides) {
    const runsAcross = side === 'top' || side === 'bottom';
    const reach = (runsAcross ? box.right - box.left : box.bottom - box.top) / 2;
    const step = Math.max((runsAcross ? widthMm : heightMm) / 2, 1);
    for (let slide = 0; slide <= reach; slide += step) {
      for (const signed of slide === 0 ? [0] : [slide, -slide]) {
        const at = onSide(side, signed);
        if (!at) continue;
        first ??= at;
        if (free(at)) return at;
      }
    }
  }

  const fallback = first ?? middle;
  if (!hall) return fallback;
  const hold = (value: number, half: number, length: number) =>
    length < half * 2 ? length / 2 : Math.min(Math.max(value, half), length - half);
  return {
    xMm: hold(fallback.xMm, widthMm / 2, hall.widthMm),
    yMm: hold(fallback.yMm, heightMm / 2, hall.heightMm),
  };
}

export type Direction = 'up' | 'down' | 'left' | 'right';

export function nearestInDirection<T extends PointMm>(
  from: PointMm,
  others: readonly T[],
  direction: Direction,
): T | null {
  let best: { table: T; distance: number; aside: number } | null = null;
  for (const table of others) {
    const dx = table.xMm - from.xMm;
    const dy = table.yMm - from.yMm;
    const level = direction === 'left' || direction === 'right';
    const ahead = (level ? dx : dy) * (direction === 'left' || direction === 'up' ? -1 : 1);
    const aside = Math.abs(level ? dy : dx);
    if (ahead <= 0 || aside > ahead + 1e-6) continue;
    const distance = Math.hypot(dx, dy);
    if (
      !best ||
      distance < best.distance - 1e-6 ||
      (Math.abs(distance - best.distance) <= 1e-6 && aside < best.aside - 1e-6)
    ) {
      best = { table, distance, aside };
    }
  }
  return best?.table ?? null;
}

export const PX_PER_MM_AT_100 = 0.04;

export function zoomPercent(pxPerMm: number): number {
  return Math.round((pxPerMm / PX_PER_MM_AT_100) * 100);
}

export const MAX_NUMBER_PX = 14;
const MIN_NUMBER_PX = 6;
const OUTFIT_SEMIBOLD_DIGIT_EM = 0.6;

export function numberSizePx(size: SizeMm, digits: number, pxPerMm: number): number {
  const fits = Math.min(
    MAX_NUMBER_PX,
    size.depthMm * pxPerMm * 0.7,
    (size.widthMm * pxPerMm * 0.85) / (OUTFIT_SEMIBOLD_DIGIT_EM * Math.max(digits, 1)),
  );
  return fits < MIN_NUMBER_PX ? 0 : fits;
}

export function readsUpsideDown(rotation: number): boolean {
  const turn = ((rotation % 360) + 360) % 360;
  return turn > 90 && turn <= 270;
}

export function roundMm(value: number): number {
  return Math.round(value * 100) / 100;
}

export function roundTurn(degrees: number): number {
  const turn = Math.round((((degrees % 360) + 360) % 360) * 1000) / 1000;
  return turn === 360 ? 0 : turn;
}

export const ANGLE_STEP = 15;

export function snapAngle(degrees: number, step: number): number {
  return Math.round(degrees / step) * step;
}

export function tableHit(point: PointMm, table: PointMm & { rotation: number }, size: SizeMm) {
  const turn = (-table.rotation * Math.PI) / 180;
  const dx = point.xMm - table.xMm;
  const dy = point.yMm - table.yMm;
  const along = dx * Math.cos(turn) - dy * Math.sin(turn);
  const across = dx * Math.sin(turn) + dy * Math.cos(turn);
  return Math.abs(along) <= size.widthMm / 2 && Math.abs(across) <= size.depthMm / 2;
}

export const TABLE_CORNER_MM = 40;

export function grownTable(size: SizeMm, byMm: number) {
  return {
    x: -size.widthMm / 2 - byMm,
    y: -size.depthMm / 2 - byMm,
    width: size.widthMm + byMm * 2,
    height: size.depthMm + byMm * 2,
    rx: Math.max(TABLE_CORNER_MM + byMm, 0),
  };
}

export const OUTLINE_WIDTH_PX = 1.5;
export const OUTLINE_OUT_PX = 0.75 + OUTLINE_WIDTH_PX / 2;

function roundedPath(box: Bounds, [tl, tr, br, bl]: readonly [number, number, number, number]) {
  const arc = (r: number, x: number, y: number) => (r > 0 ? ` A ${r} ${r} 0 0 1 ${x} ${y}` : '');
  return (
    `M ${box.left + tl} ${box.top} H ${box.right - tr}` +
    arc(tr, box.right, box.top + tr) +
    ` V ${box.bottom - br}` +
    arc(br, box.right - br, box.bottom) +
    ` H ${box.left + bl}` +
    arc(bl, box.left, box.bottom - bl) +
    ` V ${box.top + tl}` +
    arc(tl, box.left + tl, box.top) +
    ' Z'
  );
}

export interface HalfTable {
  box: Bounds;
  d: string;
  centre: PointMm;
  size: SizeMm;
}

export function halfTable(
  size: SizeMm,
  side: 'left' | 'right',
  rotation: number,
  byMm = 0,
): HalfTable {
  const across = size.widthMm >= size.depthMm;
  const first = (side === 'left') !== readsUpsideDown(rotation);
  const w = size.widthMm / 2;
  const h = size.depthMm / 2;
  const ungrown: Bounds = across
    ? first
      ? { left: -w, top: -h, right: 0, bottom: h }
      : { left: 0, top: -h, right: w, bottom: h }
    : first
      ? { left: -w, top: -h, right: w, bottom: 0 }
      : { left: -w, top: 0, right: w, bottom: h };
  const box: Bounds = {
    left: ungrown.left - byMm,
    top: ungrown.top - byMm,
    right: ungrown.right + byMm,
    bottom: ungrown.bottom + byMm,
  };
  const r = Math.max(TABLE_CORNER_MM + byMm, 0);
  const radii: [number, number, number, number] = across
    ? first
      ? [r, 0, 0, r]
      : [0, r, r, 0]
    : first
      ? [r, r, 0, 0]
      : [0, 0, r, r];
  return {
    box,
    d: roundedPath(box, radii),
    centre: { xMm: (ungrown.left + ungrown.right) / 2, yMm: (ungrown.top + ungrown.bottom) / 2 },
    size: { widthMm: ungrown.right - ungrown.left, depthMm: ungrown.bottom - ungrown.top },
  };
}

export function halfAt(
  point: PointMm,
  table: PointMm & { rotation: number },
  size: SizeMm,
): 'left' | 'right' {
  const turn = (-table.rotation * Math.PI) / 180;
  const dx = point.xMm - table.xMm;
  const dy = point.yMm - table.yMm;
  const along = dx * Math.cos(turn) - dy * Math.sin(turn);
  const down = dx * Math.sin(turn) + dy * Math.cos(turn);
  const first = (size.widthMm >= size.depthMm ? along : down) < 0;
  return first !== readsUpsideDown(table.rotation) ? 'left' : 'right';
}

export interface Guide {
  x1Mm: number;
  y1Mm: number;
  x2Mm: number;
  y2Mm: number;
}

export interface Snap {
  dxMm: number;
  dyMm: number;
  guides: Guide[];
}

function linesOf(box: Bounds, axis: 'x' | 'y'): [number, number, number] {
  return axis === 'x'
    ? [box.left, (box.left + box.right) / 2, box.right]
    : [box.top, (box.top + box.bottom) / 2, box.bottom];
}

export function snapMove(
  moving: readonly Bounds[],
  still: readonly Bounds[],
  withinMm: number,
  reachMm = Infinity,
): Snap {
  const apart = (a: Bounds, b: Bounds, axis: 'x' | 'y') =>
    axis === 'x'
      ? Math.max(a.top - b.bottom, b.top - a.bottom, 0)
      : Math.max(a.left - b.right, b.left - a.right, 0);
  const nearest = (axis: 'x' | 'y') => {
    let best: { by: number; line: number; mover: Bounds; other: Bounds } | null = null;
    for (const mover of moving) {
      for (const other of still) {
        if (apart(mover, other, axis) > reachMm) continue;
        for (const from of linesOf(mover, axis)) {
          for (const to of linesOf(other, axis)) {
            const by = to - from;
            if (Math.abs(by) > withinMm) continue;
            if (!best || Math.abs(by) < Math.abs(best.by) - 1e-9) {
              best = { by, line: to, mover, other };
            }
          }
        }
      }
    }
    return best;
  };
  const across = nearest('x');
  const down = nearest('y');
  const dxMm = across?.by ?? 0;
  const dyMm = down?.by ?? 0;
  const guides: Guide[] = [];
  if (across) {
    guides.push({
      x1Mm: across.line,
      x2Mm: across.line,
      y1Mm: Math.min(across.mover.top + dyMm, across.other.top),
      y2Mm: Math.max(across.mover.bottom + dyMm, across.other.bottom),
    });
  }
  if (down) {
    guides.push({
      y1Mm: down.line,
      y2Mm: down.line,
      x1Mm: Math.min(down.mover.left + dxMm, down.other.left),
      x2Mm: Math.max(down.mover.right + dxMm, down.other.right),
    });
  }
  return { dxMm, dyMm, guides };
}

export function clampToHall(point: PointMm, hall: Hall | null): PointMm {
  if (!hall) return point;
  return {
    xMm: Math.min(Math.max(point.xMm, 0), hall.widthMm),
    yMm: Math.min(Math.max(point.yMm, 0), hall.heightMm),
  };
}

export function clampMove(
  centres: readonly PointMm[],
  move: { dxMm: number; dyMm: number },
  hall: Hall | null,
): { dxMm: number; dyMm: number } {
  if (!hall || !centres.length) return move;
  const hold = (values: number[], by: number, length: number) => {
    const least = Math.min(...values);
    const most = Math.max(...values);
    if (by < 0) return Math.max(by, Math.min(0, -least));
    return Math.min(by, Math.max(0, length - most));
  };
  return {
    dxMm: hold(
      centres.map((c) => c.xMm),
      move.dxMm,
      hall.widthMm,
    ),
    dyMm: hold(
      centres.map((c) => c.yMm),
      move.dyMm,
      hall.heightMm,
    ),
  };
}

export function shiftInside(
  centres: readonly PointMm[],
  hall: Hall | null,
): { dxMm: number; dyMm: number } {
  if (!hall || !centres.length) return { dxMm: 0, dyMm: 0 };
  const back = (values: number[], length: number) => {
    const least = Math.min(...values);
    if (least < 0) return -least;
    const most = Math.max(...values);
    return most > length ? length - most : 0;
  };
  return {
    dxMm: back(
      centres.map((c) => c.xMm),
      hall.widthMm,
    ),
    dyMm: back(
      centres.map((c) => c.yMm),
      hall.heightMm,
    ),
  };
}

export function turnedAbout<T extends PointMm & { rotation: number }>(
  table: T,
  about: PointMm,
  degrees: number,
): T {
  const turn = (degrees * Math.PI) / 180;
  const dx = table.xMm - about.xMm;
  const dy = table.yMm - about.yMm;
  return {
    ...table,
    xMm: roundMm(about.xMm + dx * Math.cos(turn) - dy * Math.sin(turn)),
    yMm: roundMm(about.yMm + dx * Math.sin(turn) + dy * Math.cos(turn)),
    rotation: roundTurn(table.rotation + degrees),
  };
}

export function angleFrom(centre: PointMm, point: PointMm): number {
  return (Math.atan2(point.yMm - centre.yMm, point.xMm - centre.xMm) * 180) / Math.PI;
}

type Numbered = { sectionId: string | null; number: number | null };

export function nextNumber(tables: readonly Numbered[], sectionId: string): number {
  return (
    tables.reduce(
      (highest, table) =>
        table.sectionId === sectionId && table.number !== null
          ? Math.max(highest, table.number)
          : highest,
      0,
    ) + 1
  );
}

export function closeGaps<T extends Numbered>(tables: readonly T[]): T[] {
  const bySection = new Map<string, T[]>();
  for (const table of tables) {
    if (table.sectionId === null || table.number === null) continue;
    bySection.set(table.sectionId, [...(bySection.get(table.sectionId) ?? []), table]);
  }
  const numbers = new Map<T, number>();
  for (const own of bySection.values()) {
    [...own]
      .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
      .forEach((table, index) => numbers.set(table, index + 1));
  }
  return tables.map((table) => {
    const number = numbers.get(table);
    return number === undefined || number === table.number ? table : { ...table, number };
  });
}

export const MIN_ZOOM_PX_PER_MM = PX_PER_MM_AT_100 * 0.1;
export const MAX_ZOOM_PX_PER_MM = PX_PER_MM_AT_100 * 8;

export interface Camera {
  xMm: number;
  yMm: number;
  pxPerMm: number;
}

function clampZoom(pxPerMm: number): number {
  return Math.min(Math.max(pxPerMm, MIN_ZOOM_PX_PER_MM), MAX_ZOOM_PX_PER_MM);
}

export function fitCamera(box: Bounds, width: number, height: number, marginPx = 0): Camera {
  const across = Math.max(box.right - box.left, 1);
  const down = Math.max(box.bottom - box.top, 1);
  const room = (side: number) => Math.max(side - marginPx * 2, 1);
  return {
    xMm: (box.left + box.right) / 2,
    yMm: (box.top + box.bottom) / 2,
    pxPerMm: clampZoom(Math.min(room(width) / across, room(height) / down)),
  };
}

export function zoomedAbout(
  camera: Camera,
  factor: number,
  at: { xPx: number; yPx: number } = { xPx: 0, yPx: 0 },
): Camera {
  const pxPerMm = clampZoom(camera.pxPerMm * factor);
  const under = {
    xMm: camera.xMm + at.xPx / camera.pxPerMm,
    yMm: camera.yMm + at.yPx / camera.pxPerMm,
  };
  return { xMm: under.xMm - at.xPx / pxPerMm, yMm: under.yMm - at.yPx / pxPerMm, pxPerMm };
}

const ZOOM_STEPS = [10, 25, 50, 75, 100, 150, 200, 300, 400, 600, 800];

export function steppedZoom(pxPerMm: number, direction: 1 | -1): number {
  const percent = (pxPerMm / PX_PER_MM_AT_100) * 100;
  const next =
    direction === 1
      ? ZOOM_STEPS.find((step) => step > percent + 0.5)
      : [...ZOOM_STEPS].reverse().find((step) => step < percent - 0.5);
  return next === undefined ? clampZoom(pxPerMm) : (next / 100) * PX_PER_MM_AT_100;
}

export const TAP_SLOP_PX = 6;

export const TAP_REACH_PX = 12;

export interface ViewMm {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export interface PointPx {
  x: number;
  y: number;
}

export function seenView(view: ViewMm, width: number, height: number): ViewMm {
  if (width <= 0 || height <= 0) return view;
  const wider = width / view.widthMm > height / view.heightMm;
  const widthMm = wider ? (view.heightMm * width) / height : view.widthMm;
  const heightMm = wider ? view.heightMm : (view.widthMm * height) / width;
  return {
    xMm: view.xMm - (widthMm - view.widthMm) / 2,
    yMm: view.yMm - (heightMm - view.heightMm) / 2,
    widthMm,
    heightMm,
  };
}

export function zoomedView(start: ViewMm, factor: number, at: PointPx, width: number): ViewMm {
  const mmPerPx = start.widthMm / width;
  const under = { xMm: start.xMm + at.x * mmPerPx, yMm: start.yMm + at.y * mmPerPx };
  return {
    xMm: under.xMm - (at.x * mmPerPx) / factor,
    yMm: under.yMm - (at.y * mmPerPx) / factor,
    widthMm: start.widthMm / factor,
    heightMm: start.heightMm / factor,
  };
}

export function pannedView(start: ViewMm, dx: number, dy: number, width: number): ViewMm {
  const mmPerPx = start.widthMm / width;
  return { ...start, xMm: start.xMm - dx * mmPerPx, yMm: start.yMm - dy * mmPerPx };
}

export function pinchedView(
  start: ViewMm,
  from: readonly [PointPx, PointPx],
  to: readonly [PointPx, PointPx],
  width: number,
): ViewMm {
  const apart = (points: readonly [PointPx, PointPx]) =>
    Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
  const middle = (points: readonly [PointPx, PointPx]) => ({
    x: (points[0].x + points[1].x) / 2,
    y: (points[0].y + points[1].y) / 2,
  });
  const before = apart(from);
  if (before === 0) return start;
  const spread = apart(to) / before;
  const startMmPerPx = start.widthMm / width;
  const was = middle(from);
  const now = middle(to);
  const under = { xMm: start.xMm + was.x * startMmPerPx, yMm: start.yMm + was.y * startMmPerPx };
  const mmPerPx = startMmPerPx / spread;
  return {
    xMm: under.xMm - now.x * mmPerPx,
    yMm: under.yMm - now.y * mmPerPx,
    widthMm: start.widthMm / spread,
    heightMm: start.heightMm / spread,
  };
}

export function keptView(view: ViewMm, whole: ViewMm, width: number): ViewMm {
  if (view.widthMm >= whole.widthMm) return whole;
  const least = Math.min(width / MAX_ZOOM_PX_PER_MM, whole.widthMm);
  let next = view;
  if (view.widthMm < least) {
    const shrink = least / view.widthMm;
    const widthMm = least;
    const heightMm = view.heightMm * shrink;
    next = {
      xMm: view.xMm + (view.widthMm - widthMm) / 2,
      yMm: view.yMm + (view.heightMm - heightMm) / 2,
      widthMm,
      heightMm,
    };
  }
  const within = (at: number, side: number, from: number, wholeSide: number) =>
    Math.min(Math.max(at, from), from + wholeSide - side);
  return {
    ...next,
    xMm: within(next.xMm, next.widthMm, whole.xMm, whole.widthMm),
    yMm: within(next.yMm, next.heightMm, whole.yMm, whole.heightMm),
  };
}

export function distanceToTable(
  point: PointMm,
  table: PointMm & { rotation: number },
  size: SizeMm,
): number {
  const turn = (-table.rotation * Math.PI) / 180;
  const dx = point.xMm - table.xMm;
  const dy = point.yMm - table.yMm;
  const along = Math.abs(dx * Math.cos(turn) - dy * Math.sin(turn)) - size.widthMm / 2;
  const across = Math.abs(dx * Math.sin(turn) + dy * Math.cos(turn)) - size.depthMm / 2;
  return Math.hypot(Math.max(along, 0), Math.max(across, 0));
}

export function boxBetween(a: PointMm, b: PointMm): Bounds {
  return {
    left: Math.min(a.xMm, b.xMm),
    top: Math.min(a.yMm, b.yMm),
    right: Math.max(a.xMm, b.xMm),
    bottom: Math.max(a.yMm, b.yMm),
  };
}

export function tablesInBox<T extends PointMm & { id: string; rotation: number }>(
  tables: readonly T[],
  box: Bounds,
  sizeOf: (table: T) => SizeMm,
): string[] {
  return tables
    .filter((table) =>
      tableCorners(table, sizeOf(table)).every(
        (corner) =>
          corner.xMm >= box.left &&
          corner.xMm <= box.right &&
          corner.yMm >= box.top &&
          corner.yMm <= box.bottom,
      ),
    )
    .map((table) => table.id);
}

export interface MoveMm {
  dxMm: number;
  dyMm: number;
}

export type Alignment = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';

export function alignMoves(boxes: readonly Bounds[], how: Alignment): MoveMm[] {
  const all = unionOf(boxes);
  if (!all) return [];
  return boxes.map((box) => {
    switch (how) {
      case 'left':
        return { dxMm: all.left - box.left, dyMm: 0 };
      case 'right':
        return { dxMm: all.right - box.right, dyMm: 0 };
      case 'centre':
        return { dxMm: (all.left + all.right) / 2 - (box.left + box.right) / 2, dyMm: 0 };
      case 'top':
        return { dxMm: 0, dyMm: all.top - box.top };
      case 'bottom':
        return { dxMm: 0, dyMm: all.bottom - box.bottom };
      case 'middle':
        return { dxMm: 0, dyMm: (all.top + all.bottom) / 2 - (box.top + box.bottom) / 2 };
    }
  });
}

export function spreadMoves(boxes: readonly Bounds[], axis: 'across' | 'down'): MoveMm[] {
  const still = boxes.map(() => ({ dxMm: 0, dyMm: 0 }));
  if (boxes.length < 3) return still;
  const near = (box: Bounds) => (axis === 'across' ? box.left : box.top);
  const far = (box: Bounds) => (axis === 'across' ? box.right : box.bottom);
  const order = boxes
    .map((box, index) => ({ box, index }))
    .sort((a, b) => near(a.box) + far(a.box) - (near(b.box) + far(b.box)) || a.index - b.index);
  const taken = order.reduce((sum, { box }) => sum + far(box) - near(box), 0);
  const gap = (far(order[order.length - 1].box) - near(order[0].box) - taken) / (order.length - 1);
  let edge = near(order[0].box);
  for (const { box, index } of order) {
    const by = edge - near(box);
    still[index] = axis === 'across' ? { dxMm: by, dyMm: 0 } : { dxMm: 0, dyMm: by };
    edge += far(box) - near(box) + gap;
  }
  still[order[order.length - 1].index] = { dxMm: 0, dyMm: 0 };
  return still;
}

export function shapesOverlap(
  a: readonly PointMm[],
  b: readonly PointMm[],
  slackMm = 1e-3,
): boolean {
  for (const shape of [a, b]) {
    for (let i = 0; i < shape.length; i += 1) {
      const from = shape[i];
      const to = shape[(i + 1) % shape.length];
      const axis = { x: to.yMm - from.yMm, y: from.xMm - to.xMm };
      const length = Math.hypot(axis.x, axis.y);
      if (length === 0) continue;
      const shadow = (shape: readonly PointMm[]) => {
        const along = shape.map((corner) => (corner.xMm * axis.x + corner.yMm * axis.y) / length);
        return [Math.min(...along), Math.max(...along)];
      };
      const [aNear, aFar] = shadow(a);
      const [bNear, bFar] = shadow(b);
      if (aFar <= bNear + slackMm || bFar <= aNear + slackMm) return false;
    }
  }
  return true;
}

export function cornersOf(box: Bounds): PointMm[] {
  return [
    { xMm: box.left, yMm: box.top },
    { xMm: box.right, yMm: box.top },
    { xMm: box.right, yMm: box.bottom },
    { xMm: box.left, yMm: box.bottom },
  ];
}

export const DUPLICATE_GAP_MM = 300;

export function duplicateOffset(
  shapes: readonly (readonly PointMm[])[],
  taken: readonly (readonly PointMm[])[],
  depthMm: number,
  hall: Hall | null,
): MoveMm {
  const down = { dxMm: 0, dyMm: depthMm + DUPLICATE_GAP_MM };
  const xs = shapes.flatMap((shape) => shape.map((corner) => corner.xMm));
  if (!xs.length) return down;
  const middle = (shape: readonly PointMm[]) => ({
    xMm: shape.reduce((sum, corner) => sum + corner.xMm, 0) / shape.length,
    yMm: shape.reduce((sum, corner) => sum + corner.yMm, 0) / shape.length,
  });
  const inside = (by: MoveMm) =>
    !hall ||
    shapes.every((shape) => {
      const centre = middle(shape);
      const x = centre.xMm + by.dxMm;
      const y = centre.yMm + by.dyMm;
      return x >= 0 && x <= hall.widthMm && y >= 0 && y <= hall.heightMm;
    });
  const free = (by: MoveMm) =>
    inside(by) &&
    !shapes.some((shape) => {
      const copy = shape.map((corner) => ({
        xMm: corner.xMm + by.dxMm,
        yMm: corner.yMm + by.dyMm,
      }));
      return taken.some((other) => shapesOverlap(copy, other));
    });
  if (free(down)) return down;
  const step = Math.max(...xs) - Math.min(...xs) + DUPLICATE_GAP_MM;
  const ways: MoveMm[] = [
    { dxMm: step, dyMm: 0 },
    { dxMm: -step, dyMm: 0 },
    { dxMm: 0, dyMm: -down.dyMm },
  ];
  for (const way of ways) {
    for (let place = 1; place <= 100; place += 1) {
      const there = { dxMm: way.dxMm * place, dyMm: way.dyMm * place };
      if (!inside(there)) break;
      if (free(there)) return there;
    }
  }
  return [down, ...ways].find(inside) ?? down;
}

export function readingOrder<T extends PointMm>(
  tables: readonly T[],
  depthOf: (table: T) => number,
): T[] {
  const left = tables
    .map((table, index) => ({ table, index }))
    .sort((a, b) => a.table.yMm - b.table.yMm || a.index - b.index);
  const ordered: T[] = [];
  while (left.length) {
    const first = left[0];
    const reach = depthOf(first.table) / 2;
    const row = left.filter(({ table }) => table.yMm - first.table.yMm <= reach);
    left.splice(0, row.length);
    row.sort((a, b) => a.table.xMm - b.table.xMm || a.index - b.index);
    ordered.push(...row.map(({ table }) => table));
  }
  return ordered;
}

export function inNoSection<T extends Numbered>(
  tables: readonly T[],
  sectionIds: readonly string[],
): readonly T[] {
  const own = new Set(sectionIds);
  const lost = (table: T) => table.sectionId !== null && !own.has(table.sectionId);
  if (!tables.some(lost)) return tables;
  return tables.map((table) => (lost(table) ? { ...table, sectionId: null, number: null } : table));
}

export function clearPlace(
  at: PointMm,
  size: SizeMm,
  taken: readonly (readonly PointMm[])[],
  hall: Hall | null,
): PointMm {
  const held = clampToHall(at, hall);
  const shape = tableCorners({ ...held, rotation: 0 }, size);
  if (!taken.some((other) => shapesOverlap(shape, other))) return held;
  const by = duplicateOffset([shape], taken, size.depthMm, hall);
  return { xMm: held.xMm + by.dxMm, yMm: held.yMm + by.dyMm };
}

export function cameraShowing(
  camera: Camera,
  width: number,
  height: number,
  box: Bounds,
  marginPx = 0,
): Camera {
  const along = (middle: number, sidePx: number, least: number, most: number) => {
    const half = sidePx / 2 / camera.pxPerMm;
    const margin = marginPx / camera.pxPerMm;
    if (most - least + margin * 2 > half * 2) return least - margin + half;
    if (least - margin < middle - half) return least - margin + half;
    if (most + margin > middle + half) return most + margin - half;
    return middle;
  };
  const xMm = along(camera.xMm, width, box.left, box.right);
  const yMm = along(camera.yMm, height, box.top, box.bottom);
  return xMm === camera.xMm && yMm === camera.yMm ? camera : { ...camera, xMm, yMm };
}

export function nearestTo<T extends PointMm>(point: PointMm, tables: readonly T[]): T | null {
  let best: T | null = null;
  let least = Infinity;
  for (const table of tables) {
    const distance = Math.hypot(table.xMm - point.xMm, table.yMm - point.yMm);
    if (distance < least) {
      best = table;
      least = distance;
    }
  }
  return best;
}

export type Run = PointMm[];

export type RowSide = 'right' | 'left' | 'centre';

export interface MeasuredRun {
  points: PointMm[];
  cumulative: number[];
  length: number;
}

export interface PathPose {
  xMm: number;
  yMm: number;
  rotation: number;
  startS: number;
  endS: number;
}

export interface RowOptions {
  widthMm: number;
  depthMm: number;
  gapMm: number;
  side: RowSide;
  obstacles?: readonly (readonly PointMm[])[];
  extent?: SizeMm;
  maxCount?: number;
  group?: Grouping | null;
}

type Vec = readonly [number, number];
const vec = (point: PointMm): Vec => [point.xMm, point.yMm];
const pointOf = (v: Vec): PointMm => ({ xMm: v[0], yMm: v[1] });
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
const plus = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]];
const times = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Vec, b: Vec) => a[0] * b[1] - a[1] * b[0];
const between = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mix = (a: Vec, b: Vec, t: number): Vec => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];

const STRAIGHT_WITHIN_MM = 0.5;
const SAME_POINT_MM = 1;

interface Circle {
  centre: Vec;
  radius: number;
  way: number;
}

function circleThrough(a: Vec, b: Vec, c: Vec): Circle | null {
  const chord = between(a, c);
  const sagitta = Math.abs(cross(minus(c, a), minus(b, a))) / (chord || 1);
  if (chord === 0 || sagitta < STRAIGHT_WITHIN_MM) return null;
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  const a2 = dot(a, a);
  const b2 = dot(b, b);
  const c2 = dot(c, c);
  const centre: Vec = [
    (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d,
    (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d,
  ];
  return { centre, radius: between(centre, a), way: Math.sign(cross(minus(b, a), minus(c, b))) };
}

function sweepOn(circle: Circle, p: Vec, q: Vec): number {
  const from = Math.atan2(p[1] - circle.centre[1], p[0] - circle.centre[0]);
  const to = Math.atan2(q[1] - circle.centre[1], q[0] - circle.centre[0]);
  let sweep = (to - from) * circle.way;
  while (sweep <= 0) sweep += 2 * Math.PI;
  while (sweep > 2 * Math.PI) sweep -= 2 * Math.PI;
  return sweep;
}

function arcOn(circle: Circle, p: Vec, q: Vec): (t: number) => Vec {
  const from = Math.atan2(p[1] - circle.centre[1], p[0] - circle.centre[0]);
  const sweep = sweepOn(circle, p, q);
  return (t) => {
    const angle = from + circle.way * sweep * t;
    return [
      circle.centre[0] + circle.radius * Math.cos(angle),
      circle.centre[1] + circle.radius * Math.sin(angle),
    ];
  };
}

function flattened(curve: (t: number) => Vec, toleranceMm: number): Vec[] {
  const out: Vec[] = [curve(0)];
  const halve = (t0: number, p0: Vec, t1: number, p1: Vec, depth: number) => {
    const tm = (t0 + t1) / 2;
    const pm = curve(tm);
    const chord = between(p0, p1);
    const off =
      chord === 0 ? between(pm, p0) : Math.abs(cross(minus(p1, p0), minus(pm, p0))) / chord;
    if (depth < 12 && (off > toleranceMm || depth < 2)) {
      halve(t0, p0, tm, pm, depth + 1);
      halve(tm, pm, t1, p1, depth + 1);
    } else {
      out.push(p1);
    }
  };
  halve(0, out[0], 1, curve(1), 0);
  return out;
}

export function smoothRuns(
  points: readonly PointMm[],
  options: { toleranceMm?: number; cornerDeg?: number; closed?: boolean } = {},
): Run[] {
  const path = pathThrough(points, options);
  if (!path) return [];
  const runs: Vec[][] = [];
  let run: Vec[] = [];
  path.spans.forEach((span, k) => {
    if (path.corner[(path.start + k) % path.at.length] && run.length) {
      runs.push(run);
      run = [];
    }
    run = run.length ? run.concat(span.slice(1)) : span;
  });
  runs.push(run);
  return runs.map((one) => one.map(pointOf));
}

function turnThrough(a: Vec, b: Vec, c: Vec): { circle: Circle | null; sweep: number } {
  const circle = circleThrough(a, b, c);
  if (!circle) return { circle, sweep: dot(minus(b, a), minus(c, b)) < 0 ? Math.PI : 0 };
  return { circle, sweep: Math.max(sweepOn(circle, a, b), sweepOn(circle, b, c)) };
}

interface PathThrough {
  at: Vec[];
  start: number;
  spans: Vec[][];
  corner: boolean[];
}

function pathThrough(
  points: readonly PointMm[],
  options: { toleranceMm?: number; cornerDeg?: number; closed?: boolean },
): PathThrough | null {
  const tolerance = options.toleranceMm ?? 2;
  const limit = ((options.cornerDeg ?? 70) * Math.PI) / 180;
  const at: Vec[] = [];
  for (const point of points) {
    const next = vec(point);
    if (!at.length || between(at[at.length - 1], next) >= SAME_POINT_MM) at.push(next);
  }
  if (options.closed && at.length > 1 && between(at[0], at[at.length - 1]) < SAME_POINT_MM) {
    at.pop();
  }
  if (at.length < 2) return null;
  const count = at.length;
  const closed = options.closed === true && count >= 3;
  const pointAt = (i: number) => at[((i % count) + count) % count];

  const turnAt = (i: number): Circle | 'corner' | 'straight' | null => {
    if (!closed && (i <= 0 || i >= count - 1)) return null;
    const { circle, sweep } = turnThrough(pointAt(i - 1), pointAt(i), pointAt(i + 1));
    if (!circle) return sweep ? 'corner' : 'straight';
    return sweep > limit ? 'corner' : circle;
  };
  const turns = at.map((_, i) => turnAt(i));

  let start = 0;
  if (closed && turns[0] !== 'corner') start = Math.max(0, turns.lastIndexOf('corner'));
  const spans: Vec[][] = [];
  for (let k = 0; k < (closed ? count : count - 1); k += 1) {
    const i = (start + k) % count;
    const [p, q] = [pointAt(i), pointAt(i + 1)];
    const before = turns[i];
    const after = turns[(i + 1) % count];
    const line = (t: number) => mix(p, q, t);
    const way = (turn: Circle | 'corner' | 'straight' | null) =>
      turn === 'straight' ? line : turn && turn !== 'corner' ? arcOn(turn, p, q) : null;
    const first = way(before);
    const second = way(after);
    const curved = (first && first !== line) || (second && second !== line);
    const span: Vec[] = !curved
      ? [p, q]
      : first && second
        ? flattened((t) => mix(first(t), second(t), t), tolerance)
        : flattened((first ?? second)!, tolerance);
    span[0] = p;
    span[span.length - 1] = q;
    spans.push(span);
  }
  return { at, start, spans, corner: turns.map((turn) => turn === 'corner') };
}

export function measureRun(run: Run): MeasuredRun {
  const cumulative = [0];
  for (let i = 1; i < run.length; i += 1) {
    cumulative.push(cumulative[i - 1] + between(vec(run[i - 1]), vec(run[i])));
  }
  return { points: run, cumulative, length: cumulative[cumulative.length - 1] ?? 0 };
}

function segmentAt(run: MeasuredRun, s: number): number {
  let low = 0;
  let high = run.cumulative.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (run.cumulative[middle] <= s) low = middle;
    else high = middle;
  }
  return low;
}

function vecAtLength(run: MeasuredRun, s: number): Vec {
  const { points, cumulative } = run;
  if (s <= 0) return vec(points[0]);
  if (s >= run.length) return vec(points[points.length - 1]);
  const i = segmentAt(run, s);
  const span = cumulative[i + 1] - cumulative[i] || 1;
  return mix(vec(points[i]), vec(points[i + 1]), (s - cumulative[i]) / span);
}

export function pointAtLength(run: MeasuredRun, s: number): PointMm {
  return pointOf(vecAtLength(run, s));
}

export function chordEnd(run: MeasuredRun, fromS: number, chordMm: number): number | null {
  const a = vecAtLength(run, fromS);
  for (let i = segmentAt(run, fromS); i < run.points.length - 1; i += 1) {
    const p = vec(run.points[i]);
    const q = vec(run.points[i + 1]);
    if (between(q, a) < chordMm) continue;
    const along = minus(q, p);
    const from = minus(p, a);
    const A = dot(along, along);
    const B = 2 * dot(from, along);
    const C = dot(from, from) - chordMm * chordMm;
    const root = Math.sqrt(Math.max(0, B * B - 4 * A * C));
    const t = Math.min(1, Math.max(0, (-B + root) / (2 * A)));
    const s = run.cumulative[i] + t * (run.cumulative[i + 1] - run.cumulative[i]);
    if (s > fromS) return s;
  }
  return null;
}

function toSegment(point: Vec, a: Vec, b: Vec): number {
  const along = minus(b, a);
  const t = Math.max(0, Math.min(1, dot(minus(point, a), along) / (dot(along, along) || 1)));
  return between(point, plus(a, times(along, t)));
}

function separationOf(a: readonly Vec[], b: readonly Vec[]): number {
  let best = -Infinity;
  for (const [shape, other] of [
    [a, b],
    [b, a],
  ] as const) {
    for (let i = 0; i < shape.length; i += 1) {
      const edge = minus(shape[(i + 1) % shape.length], shape[i]);
      const length = Math.hypot(edge[0], edge[1]);
      if (length === 0) continue;
      const axis: Vec = [edge[1] / length, -edge[0] / length];
      let near = Infinity;
      let far = -Infinity;
      for (const corner of shape) {
        const along = dot(corner, axis);
        near = Math.min(near, along);
        far = Math.max(far, along);
      }
      let otherNear = Infinity;
      let otherFar = -Infinity;
      for (const corner of other) {
        const along = dot(corner, axis);
        otherNear = Math.min(otherNear, along);
        otherFar = Math.max(otherFar, along);
      }
      best = Math.max(best, otherNear - far, near - otherFar);
    }
  }
  if (best <= 0) return best;
  let least = Infinity;
  for (const [shape, other] of [
    [a, b],
    [b, a],
  ] as const) {
    for (const corner of shape) {
      for (let j = 0; j < other.length; j += 1) {
        least = Math.min(least, toSegment(corner, other[j], other[(j + 1) % other.length]));
      }
    }
  }
  return least;
}

export function separation(a: readonly PointMm[], b: readonly PointMm[]): number {
  return separationOf(a.map(vec), b.map(vec));
}

interface Pose {
  centre: Vec;
  rotation: number;
  startS: number;
  endS: number;
}

function poseAt(
  run: MeasuredRun,
  startS: number,
  widthMm: number,
  depthMm: number,
  side: RowSide,
): Pose | null {
  const endS = chordEnd(run, startS, widthMm);
  if (endS === null) return null;
  const a = vecAtLength(run, startS);
  const b = vecAtLength(run, endS);
  const length = between(a, b) || 1;
  const along: Vec = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const right: Vec = [-along[1], along[0]];
  const middle = mix(a, b, 0.5);
  let most = 0;
  let least = 0;
  for (
    let i = segmentAt(run, startS) + 1;
    i < run.points.length && run.cumulative[i] < endS;
    i += 1
  ) {
    const off = dot(minus(vec(run.points[i]), middle), right);
    most = Math.max(most, off);
    least = Math.min(least, off);
  }
  const off =
    side === 'centre'
      ? (most + least) / 2
      : side === 'right'
        ? most + depthMm / 2
        : least - depthMm / 2;
  let rotation = (Math.atan2(along[1], along[0]) * 180) / Math.PI;
  if (rotation > 90) rotation -= 180;
  else if (rotation <= -90) rotation += 180;
  return { centre: plus(middle, times(right, off)), rotation, startS, endS };
}

const shown = (pose: Pose): PathPose => ({
  xMm: pose.centre[0],
  yMm: pose.centre[1],
  rotation: pose.rotation,
  startS: pose.startS,
  endS: pose.endS,
});

export function poseOnPath(
  run: MeasuredRun,
  startS: number,
  widthMm: number,
  depthMm: number,
  side: RowSide,
): PathPose | null {
  const pose = poseAt(run, startS, widthMm, depthMm, side);
  return pose && shown(pose);
}

function cornersAt(centre: Vec, rotation: number, widthMm: number, depthMm: number): Vec[] {
  const turn = (rotation * Math.PI) / 180;
  const half = times([Math.cos(turn), Math.sin(turn)], widthMm / 2);
  const deep = times([-Math.sin(turn), Math.cos(turn)], depthMm / 2);
  return [
    minus(minus(centre, half), deep),
    minus(plus(centre, half), deep),
    plus(plus(centre, half), deep),
    plus(minus(centre, half), deep),
  ];
}

const MARCH_WITHIN_MM = 0.05;
const MARCH_EXACT_MM = 0.01;

interface Standing {
  centre: Vec;
  reach: number;
  corners: Vec[];
}

const LOOP_SEAM_RAD = Math.PI / 6;

function loops(points: readonly Vec[]): boolean {
  const count = points.length;
  if (count < 4 || between(points[0], points[count - 1]) > 1e-6) return false;
  const into = minus(points[0], points[count - 2]);
  const out = minus(points[1], points[0]);
  return Math.abs(Math.atan2(cross(into, out), dot(into, out))) <= LOOP_SEAM_RAD;
}

const SPREAD_WITHIN_MM = 0.02;
const SPREAD_TRIES = 12;

function rowAlong(
  runs: readonly Run[],
  options: RowOptions,
  placedBefore: readonly PathPose[],
  spread: boolean,
): PathPose[] {
  const { widthMm, depthMm, gapMm, side, extent } = options;
  const maxCount = options.maxCount ?? Infinity;
  const half = Math.hypot(widthMm, depthMm) / 2;
  const standing = (centre: Vec, rotation: number): Standing => ({
    centre,
    reach: half,
    corners: cornersAt(centre, rotation, widthMm, depthMm),
  });
  const placed: Standing[] = placedBefore.map((pose) =>
    standing([pose.xMm, pose.yMm], pose.rotation),
  );
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const run of runs) {
    for (const point of run) {
      box.left = Math.min(box.left, point.xMm);
      box.right = Math.max(box.right, point.xMm);
      box.top = Math.min(box.top, point.yMm);
      box.bottom = Math.max(box.bottom, point.yMm);
    }
  }
  const near = half * 2 + 1;
  const obstacles: Standing[] = [];
  for (const shape of options.obstacles ?? []) {
    const corners = shape.map(vec);
    const centre = times(
      corners.reduce<Vec>((sum, corner) => plus(sum, corner), [0, 0]),
      1 / (corners.length || 1),
    );
    const reach = Math.max(0, ...corners.map((c) => between(c, centre)));
    if (
      centre[0] + reach < box.left - near ||
      centre[0] - reach > box.right + near ||
      centre[1] + reach < box.top - near ||
      centre[1] - reach > box.bottom + near
    ) {
      continue;
    }
    obstacles.push({ centre, corners, reach });
  }
  const out: PathPose[] = [];

  const roundMm = widthMm * 2;
  let roundCentre: Vec | null = null;
  let round: Standing[] = [];
  const obstaclesNear = (centre: Vec): Standing[] => {
    if (!roundCentre || between(centre, roundCentre) > roundMm) {
      roundCentre = centre;
      round = obstacles.filter(
        (other) => between(centre, other.centre) <= roundMm + half + other.reach + 1,
      );
    }
    return round;
  };

  const slack = (pose: Pose, gap: number): number => {
    const corners = cornersAt(pose.centre, pose.rotation, widthMm, depthMm);
    let best = Infinity;
    for (let i = placed.length - 1; i >= 0; i -= 1) {
      const other = placed[i];
      if (between(pose.centre, other.centre) > half + other.reach + gap + 1) continue;
      best = Math.min(best, separationOf(corners, other.corners) - gap);
      if (best < -MARCH_EXACT_MM) return best;
    }
    for (const other of obstaclesNear(pose.centre)) {
      if (between(pose.centre, other.centre) > half + other.reach + 1) continue;
      best = Math.min(best, separationOf(corners, other.corners));
      if (best < -MARCH_EXACT_MM) return best;
    }
    return best;
  };

  for (const points of runs) {
    if (points.length < 2) continue;
    const whole = measureRun(points);
    const loop = loops(points.map(vec));
    const run = loop ? measureRun(lapped(points, widthMm * 2)) : whole;
    const at = (s: number) =>
      loop && s >= whole.length ? null : poseAt(run, s, widthMm, depthMm, side);

    const step = widthMm / 16;
    const march = (rowGap: number): { count: number; left: number; capped: boolean } => {
      const from = placed.length;
      const group = options.group;
      const gapBefore = (k: number) =>
        group && k > 0 && k % group.size === 0 ? group.spacerMm + (rowGap - gapMm) : rowGap;
      let gap = rowGap;
      const firstClear = (blocked: number, blockedBy: number, clear: number, clearBy: number) => {
        let low = blocked;
        let high = clear;
        let lowBy = blockedBy;
        let highBy = clearBy;
        let stands = clearBy;
        let pose: Pose | null = null;
        let kept = 0;
        while (high - low > MARCH_WITHIN_MM && stands > MARCH_EXACT_MM / 2) {
          const guided = lowBy < 0 && highBy > 0 && Number.isFinite(highBy);
          const edge = (high - low) / 64;
          const middle = guided
            ? Math.min(
                high - edge,
                Math.max(low + edge, low + ((high - low) * -lowBy) / (highBy - lowBy)),
              )
            : (low + high) / 2;
          const there = at(middle);
          const by = there ? slack(there, gap) : NaN;
          if (there && by >= 0) {
            high = middle;
            highBy = by;
            stands = by;
            pose = there;
            if (kept === 1) lowBy /= 2;
            kept = 1;
          } else {
            low = middle;
            lowBy = by;
            if (kept === -1) highBy /= 2;
            kept = -1;
          }
        }
        return pose ?? at(high)!;
      };
      const backFrom = (clearAt: number, clearBy: number, lastS: number): Pose => {
        let found = clearAt;
        let foundBy = clearBy;
        let blocked: number | null = null;
        let blockedBy = NaN;
        for (let next = clearAt - step; next > lastS && next >= 0; next -= step) {
          const there = at(next);
          const by = there ? slack(there, gap) : NaN;
          if (!there || by < 0) {
            blocked = next;
            blockedBy = by;
            break;
          }
          found = next;
          foundBy = by;
        }
        return blocked !== null ? firstClear(blocked, blockedBy, found, foundBy) : at(found)!;
      };
      const besideLast = (near: number, lastS: number): Pose | null => {
        if (!Number.isFinite(lastS)) return null;
        const last = placed[placed.length - 1];
        const clearOfLast = (pose: Pose) =>
          separationOf(cornersAt(pose.centre, pose.rotation, widthMm, depthMm), last.corners) -
            gap >=
          0;
        const lastFit = (fits: number, past: number): number => {
          while (past - fits > MARCH_EXACT_MM) {
            const middle = (fits + past) / 2;
            if (at(middle)) fits = middle;
            else past = middle;
          }
          return fits;
        };
        let from = Math.min(near, run.length);
        if (!at(from)) {
          let fits = from - step;
          while (fits > lastS && !at(fits)) fits -= step;
          if (fits <= lastS) return null;
          from = lastFit(fits, fits + step);
        }
        let low: number;
        let high: number;
        if (clearOfLast(at(from)!)) {
          low = lastS;
          high = from;
        } else {
          low = from;
          high = from;
          for (;;) {
            let next = high + step;
            if (!at(next)) {
              next = lastFit(high, next);
              if (next <= low || !clearOfLast(at(next)!)) return null;
              high = next;
              break;
            }
            high = next;
            if (clearOfLast(at(high)!)) break;
            low = high;
          }
        }
        while (high - low > MARCH_WITHIN_MM) {
          const middle = (low + high) / 2;
          const pose = at(middle);
          if (pose && clearOfLast(pose)) high = middle;
          else low = middle;
        }
        const pose = at(high)!;
        return slack(pose, gap) >= -MARCH_EXACT_MM ? pose : null;
      };
      let s = 0;
      let lastS = -Infinity;
      let lastEnd = 0;
      let firstEnd = 0;
      let capped = false;
      for (;;) {
        gap = gapBefore(placed.length - from);
        if (out.length >= maxCount) {
          capped = at(s) !== null;
          break;
        }
        let pose = at(s);
        if (!pose) {
          pose = besideLast(s, lastS);
          if (!pose) break;
        } else {
          const clear = slack(pose, gap);
          if (clear < -MARCH_EXACT_MM) {
            let blocked = s;
            let blockedBy = clear;
            let found: number | null = null;
            let foundBy = NaN;
            for (let next = s + step; ; next += step) {
              const there = at(next);
              if (!there) break;
              const by = slack(there, gap);
              if (by >= 0) {
                found = next;
                foundBy = by;
                break;
              }
              blocked = next;
              blockedBy = by;
            }
            if (found !== null) {
              pose = firstClear(blocked, blockedBy, found, foundBy);
            } else {
              pose = besideLast(s, lastS);
              if (!pose) break;
            }
          } else if (clear > MARCH_EXACT_MM) {
            pose = backFrom(s, clear, lastS);
          }
        }
        placed.push(standing(pose.centre, pose.rotation));
        const inside =
          !extent ||
          (pose.centre[0] >= 0 &&
            pose.centre[0] <= extent.widthMm &&
            pose.centre[1] >= 0 &&
            pose.centre[1] <= extent.depthMm);
        if (inside) out.push(shown(pose));
        if (placed.length - from === 1) firstEnd = pose.endS;
        lastS = pose.startS;
        lastEnd = pose.endS;
        s = pose.endS + gapBefore(placed.length - from);
      }
      gap = rowGap;
      const count = placed.length - from;
      if (!count) return { count, left: 0, capped };
      const seam = group ? group.spacerMm + (rowGap - gapMm) : rowGap;
      const left = !loop
        ? whole.length - lastEnd
        : count > 2
          ? separationOf(placed[placed.length - 1].corners, placed[from].corners) - seam
          : count === 2
            ? whole.length - lastEnd - (lastS - firstEnd)
            : 0;
      return { count, left, capped };
    };

    const placedFrom = placed.length;
    const outFrom = out.length;
    const first = march(gapMm);
    if (!spread || first.capped || first.count < 2 || first.left <= SPREAD_WITHIN_MM) continue;

    const keep = () => ({ placed: placed.slice(placedFrom), out: out.slice(outFrom) });
    let best = keep();
    let low = gapMm;
    let high = Infinity;
    let left = first.left;
    if (loop && first.count === 2) {
      let high = gapMm + whole.length;
      while (high - low > MARCH_EXACT_MM) {
        const gap = (low + high) / 2;
        placed.length = placedFrom;
        out.length = outFrom;
        const tried = march(gap);
        if (tried.count === 2 && !tried.capped && tried.left >= 0) {
          low = gap;
          best = keep();
        } else {
          high = gap;
        }
      }
      placed.length = placedFrom;
      out.length = outFrom;
      placed.push(...best.placed);
      out.push(...best.out);
      continue;
    }
    const gaps = loop ? first.count : first.count - 1;
    let rate = 2 * gaps;
    for (let tries = 0; tries < SPREAD_TRIES && left > SPREAD_WITHIN_MM; tries += 1) {
      let gap = low + Math.min(left * 0.98, left - SPREAD_WITHIN_MM / 2) / rate;
      if (gap >= high) gap = (low + high) / 2;
      if (gap <= low || high - low < 0.001) break;
      placed.length = placedFrom;
      out.length = outFrom;
      const tried = march(gap);
      if (tried.count === first.count && !tried.capped && tried.left >= -SPREAD_WITHIN_MM) {
        const shown = (left - tried.left) / (gap - low);
        low = gap;
        left = tried.left;
        best = keep();
        if (shown < gaps / 4) break;
        rate = Math.max(shown, gaps / 2);
      } else {
        high = gap;
      }
    }
    placed.length = placedFrom;
    out.length = outFrom;
    placed.push(...best.placed);
    out.push(...best.out);
  }
  return out;
}

function lapped(points: readonly PointMm[], furtherMm: number): PointMm[] {
  const out = points.slice();
  let further = 0;
  for (let i = 1; i < points.length && further < furtherMm; i += 1) {
    further += between(vec(points[i - 1]), vec(points[i]));
    out.push(points[i]);
  }
  return out;
}

export function placeAlongRuns(
  runs: readonly Run[],
  options: RowOptions,
  placedBefore: readonly PathPose[] = [],
): PathPose[] {
  return rowAlong(runs, options, placedBefore, false);
}

export function spreadEvenly(
  runs: readonly Run[],
  options: RowOptions,
  placedBefore: readonly PathPose[] = [],
): PathPose[] {
  return rowAlong(runs, options, placedBefore, true);
}

const OFFSET_STEP_MM = 250;
const OFFSET_WITHIN_MM = 0.01;
const MITER_MOST = 4;

export function offsetRuns(runs: readonly Run[], distanceMm: number): Run[] {
  const paths = runs.map((run) => run.map(vec)).filter((run) => run.length > 1);
  if (distanceMm === 0) return paths.map((run) => run.map(pointOf));
  const away = Math.abs(distanceMm);

  const cell = away * 2;
  const grid = new Map<number, [Vec, Vec][]>();
  const keyOf = (column: number, line: number) => column * 0x100000 + line;
  for (const path of paths) {
    for (let i = 0; i + 1 < path.length; i += 1) {
      const segment: [Vec, Vec] = [path[i], path[i + 1]];
      const steps = Math.max(1, Math.ceil(between(path[i], path[i + 1]) / away));
      let last = NaN;
      for (let j = 0; j <= steps; j += 1) {
        const at = steps === 1 ? segment[j] : mix(path[i], path[i + 1], j / steps);
        const key = keyOf(Math.floor(at[0] / cell), Math.floor(at[1] / cell));
        if (key === last) continue;
        last = key;
        const held = grid.get(key);
        if (held) held.push(segment);
        else grid.set(key, [segment]);
      }
    }
  }
  const clear = (v: Vec): boolean => {
    const column = Math.floor(v[0] / cell);
    const line = Math.floor(v[1] / cell);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const held = grid.get(keyOf(column + dx, line + dy));
        if (!held) continue;
        for (const [a, b] of held) {
          if (toSegment(v, a, b) < away - OFFSET_WITHIN_MM) return false;
        }
      }
    }
    return true;
  };

  const out: Vec[][] = [];
  for (const path of paths) {
    const loop = loops(path);
    const count = path.length;
    const moved: Vec[] = [];
    for (let i = 0; i < count; i += 1) {
      const before = i > 0 ? path[i - 1] : loop ? path[count - 2] : null;
      const after = i < count - 1 ? path[i + 1] : loop ? path[1] : null;
      const rightOf = (from: Vec, to: Vec): Vec | null => {
        const length = between(from, to);
        return length ? [-(to[1] - from[1]) / length, (to[0] - from[0]) / length] : null;
      };
      const first = before && rightOf(before, path[i]);
      const second = after && rightOf(path[i], after);
      const sum = first && second ? plus(first, second) : (first ?? second);
      const length = sum ? Math.hypot(sum[0], sum[1]) : 0;
      if (!sum || length < 1e-9) continue;
      const normal = times(sum, 1 / length);
      const miter = first && second ? 1 / Math.max(1 / MITER_MOST, dot(normal, first)) : 1;
      const at = plus(path[i], times(normal, distanceMm * miter));
      moved.push([at[0] + 0, at[1] + 0]);
    }
    if (moved.length < 2) continue;
    if (loop) moved[moved.length - 1] = moved[0];

    const pieces: Vec[][] = [];
    let piece: Vec[] = [];
    let from = moved[0];
    let fromClear = clear(from);
    if (fromClear) piece.push(from);
    for (let i = 1; i < moved.length; i += 1) {
      const to = moved[i];
      const steps = Math.max(1, Math.ceil(between(from, to) / OFFSET_STEP_MM));
      let lastT = 0;
      for (let j = 1; j <= steps; j += 1) {
        const t = j / steps;
        const here = j === steps ? to : mix(from, to, t);
        const hereClear = clear(here);
        if (hereClear !== fromClear) {
          let inT = fromClear ? lastT : t;
          let outT = fromClear ? t : lastT;
          for (let k = 0; k < 24; k += 1) {
            const middle = (inT + outT) / 2;
            if (clear(mix(from, to, middle))) inT = middle;
            else outT = middle;
          }
          const cut = inT === 0 ? from : inT === 1 ? to : mix(from, to, inT);
          if (fromClear) {
            if (piece[piece.length - 1] !== cut) piece.push(cut);
            pieces.push(piece);
            piece = [];
          } else {
            piece = [cut];
          }
          fromClear = hereClear;
        }
        lastT = t;
      }
      if (fromClear && piece[piece.length - 1] !== to) piece.push(to);
      from = to;
    }
    if (piece.length) pieces.push(piece);
    if (loop && pieces.length > 1 && pieces[0][0] === moved[0] && fromClear) {
      const last = pieces.pop()!;
      pieces[0] = last.concat(pieces[0].slice(1));
    }
    for (const kept of pieces) {
      let length = 0;
      for (let i = 1; i < kept.length; i += 1) length += between(kept[i - 1], kept[i]);
      if (length >= SAME_POINT_MM) out.push(kept);
    }
  }
  return out.map((run) => run.map(pointOf));
}

const AISLE_WITHIN_MM = 0.5;
const AISLE_OVER = 1.05;
const AISLE_TRIES = 6;

function leastBetween(a: readonly Standing[], b: readonly Standing[]): number {
  let least = Infinity;
  for (const one of a) {
    for (const other of b) {
      if (between(one.centre, other.centre) - one.reach - other.reach > least) continue;
      least = Math.min(least, separationOf(one.corners, other.corners));
    }
  }
  return least;
}

export interface RowsOptions extends RowOptions {
  rows: number;
  aisleMm: number;
  spread?: boolean;
}

export function placeRows(runs: readonly Run[], options: RowsOptions): PathPose[][] {
  const { widthMm, depthMm, aisleMm, side } = options;
  const most = options.maxCount ?? Infinity;
  const way = side === 'left' ? -1 : 1;
  const half = Math.hypot(widthMm, depthMm) / 2;
  const standingOf = (row: readonly PathPose[]): Standing[] =>
    row.map((pose) => ({
      centre: [pose.xMm, pose.yMm],
      reach: half,
      corners: cornersAt([pose.xMm, pose.yMm], pose.rotation, widthMm, depthMm),
    }));
  const lay = (path: readonly Run[], room: number, obstacles = options.obstacles) =>
    room > 0 ? rowAlong(path, { ...options, obstacles, maxCount: room }, [], !!options.spread) : [];

  const rows: PathPose[][] = [lay(runs, most)];
  const stood: Standing[][] = [standingOf(rows[0])];
  let count = rows[0].length;
  let offset = 0;
  for (let k = 1; k < Math.max(1, Math.floor(options.rows)); k += 1) {
    offset += depthMm + aisleMm;
    let row: PathPose[] = [];
    let standing: Standing[] = [];
    let apart = Infinity;
    for (let tries = 0; ; tries += 1) {
      const path = offsetRuns(runs, way * offset);
      row = path.length ? lay(path, most - count) : [];
      standing = standingOf(row);
      apart = leastBetween(stood[k - 1], standing);
      if (apart >= aisleMm - AISLE_WITHIN_MM || tries === AISLE_TRIES) break;
      offset += (aisleMm - apart) * AISLE_OVER + AISLE_WITHIN_MM / 2;
    }
    if (apart < aisleMm - AISLE_WITHIN_MM) {
      const clear = standing.map(
        (table) => leastBetween(stood[k - 1], [table]) >= aisleMm - AISLE_WITHIN_MM,
      );
      row = row.filter((_, i) => clear[i]);
      standing = standing.filter((_, i) => clear[i]);
    }
    const earlier = stood.flat();
    if (row.length && leastBetween(earlier, standing) < -MARCH_EXACT_MM) {
      const path = offsetRuns(runs, way * offset);
      row = lay(path, most - count, [
        ...(options.obstacles ?? []),
        ...earlier.map((table) => table.corners.map(pointOf)),
      ]);
      standing = standingOf(row);
    }
    rows.push(row);
    stood.push(standing);
    count += row.length;
  }
  return rows;
}

export function snapPoint(
  point: PointMm,
  shapes: readonly (readonly PointMm[])[],
  withinMm: number,
  reachMm = 0,
): PointMm {
  const from = vec(point);
  let corner: Vec | null = null;
  let onEdge: Vec | null = null;
  let cornerAway = withinMm;
  let edgeAway = withinMm;
  for (const shape of shapes) {
    for (let i = 0; i < shape.length; i += 1) {
      const a = vec(shape[i]);
      const b = vec(shape[(i + 1) % shape.length]);
      const away = between(from, a);
      if (away <= cornerAway) {
        corner = a;
        cornerAway = away;
      }
      const along = minus(b, a);
      const length = Math.hypot(along[0], along[1]);
      if (length === 0) continue;
      const past = reachMm / length;
      const t = dot(minus(from, a), along) / (length * length);
      if (t < -past || t > 1 + past) continue;
      const foot = plus(a, times(along, t));
      const off = between(from, foot);
      if (off <= edgeAway) {
        onEdge = foot;
        edgeAway = off;
      }
    }
  }
  const to = corner ?? onEdge;
  return to ? pointOf(to) : point;
}

export interface StrokeOptions {
  stepMm: number;
  smoothMm: number;
  toleranceMm: number;
  gapMm: number;
  closeWithinMm: number;
  straightWithinMm: number;
  straightMostMm: number;
  straight?: boolean;
}

export type StrokeRead =
  | { kind: 'none' }
  | { kind: 'straight'; ends: [PointMm, PointMm] }
  | { kind: 'open' | 'closed'; line: PointMm[]; stepMm: number };

const STROKE_SAMPLE_MM = 1;
const STRAIGHT_SHARE = 0.04;
const MOST_RESAMPLED = 1000;
const LEAST_CLOSED_SPANS = 6;
const SHARP_DEG = 60;
const MEND_TURN_DEG = 30;
const CLOSED_START = 8;
const MOST_POINTS = 48;

const wrapped = (i: number, n: number) => ((i % n) + n) % n;

function toPolyline(point: Vec, line: readonly Vec[]): number {
  let least = Infinity;
  for (let i = 0; i + 1 < line.length; i += 1) {
    const away = toSegment(point, line[i], line[i + 1]);
    if (away < least) least = away;
  }
  return least;
}

function resampled(samples: readonly Vec[], stepMm: number, closed: boolean) {
  const source = closed ? [...samples, samples[0]] : samples;
  const along = [0];
  for (let i = 1; i < source.length; i += 1) {
    along.push(along[i - 1] + between(source[i - 1], source[i]));
  }
  const length = along[along.length - 1];
  const spans = Math.min(
    Math.max(closed ? LEAST_CLOSED_SPANS : 1, Math.round(length / stepMm)),
    MOST_RESAMPLED,
  );
  const step = length / spans;
  const points: Vec[] = [];
  let j = 0;
  for (let i = 0; i < (closed ? spans : spans + 1); i += 1) {
    const s = Math.min(i * step, length);
    while (j < along.length - 2 && along[j + 1] < s) j += 1;
    points.push(mix(source[j], source[j + 1], (s - along[j]) / (along[j + 1] - along[j] || 1)));
  }
  if (!closed) {
    points[0] = samples[0];
    points[points.length - 1] = samples[samples.length - 1];
  }
  return { points, stepMm: step };
}

function gaussed(points: readonly Vec[], deviation: number, closed: boolean): Vec[] {
  if (!(deviation > 0)) return [...points];
  const n = points.length;
  const reach = Math.ceil(3 * deviation);
  const weights: number[] = [];
  for (let k = 0; k <= reach; k += 1) {
    weights.push(Math.exp(-(k * k) / (2 * deviation * deviation)));
  }
  const mirrored = (end: Vec, other: Vec): Vec => [2 * end[0] - other[0], 2 * end[1] - other[1]];
  const at = (j: number): Vec => {
    if (closed) return points[wrapped(j, n)];
    if (j < 0) return mirrored(points[0], points[Math.min(-j, n - 1)]);
    if (j > n - 1) return mirrored(points[n - 1], points[Math.max(2 * (n - 1) - j, 0)]);
    return points[j];
  };
  return points.map((_, i) => {
    let x = 0;
    let y = 0;
    let sum = 0;
    for (let k = -reach; k <= reach; k += 1) {
      const point = at(i + k);
      const weight = weights[Math.abs(k)];
      x += point[0] * weight;
      y += point[1] * weight;
      sum += weight;
    }
    return [x / sum, y / sum] as const;
  });
}

type VecRead =
  | { kind: 'none' }
  | { kind: 'straight'; ends: [Vec, Vec] }
  | { kind: 'open' | 'closed'; line: Vec[]; stepMm: number };

function strokeRead(samples: readonly PointMm[], options: StrokeOptions): VecRead {
  const kept: Vec[] = [];
  for (const sample of samples) {
    const next = vec(sample);
    if (!kept.length || between(kept[kept.length - 1], next) >= STROKE_SAMPLE_MM) kept.push(next);
  }
  if (kept.length < 2) return { kind: 'none' };
  const first = kept[0];
  const last = kept[kept.length - 1];
  const chord = between(first, last);
  let far = 0;
  for (const sample of kept) far = Math.max(far, between(first, sample));
  const closed =
    !options.straight && chord <= options.closeWithinMm && far >= 2 * options.closeWithinMm;
  if (!closed) {
    let off = 0;
    for (const sample of kept) off = Math.max(off, toSegment(sample, first, last));
    const along = far <= chord + options.straightWithinMm;
    const within = Math.max(
      options.straightWithinMm,
      Math.min(options.straightMostMm, STRAIGHT_SHARE * chord),
    );
    if (options.straight || (along && off <= within))
      return { kind: 'straight', ends: [first, last] };
  }
  const even = resampled(kept, options.stepMm, closed);
  const line = gaussed(even.points, options.smoothMm / even.stepMm, closed);
  if (!closed) {
    line[0] = first;
    line[line.length - 1] = last;
  }
  return { kind: closed ? 'closed' : 'open', line, stepMm: even.stepMm };
}

export function readStroke(samples: readonly PointMm[], options: StrokeOptions): StrokeRead {
  const read = strokeRead(samples, options);
  if (read.kind === 'none') return read;
  if (read.kind === 'straight') {
    return { kind: 'straight', ends: [pointOf(read.ends[0]), pointOf(read.ends[1])] };
  }
  return { kind: read.kind, line: read.line.map(pointOf), stepMm: read.stepMm };
}

export function strokeRuns(read: StrokeRead): Run[] {
  if (read.kind === 'none') return [];
  if (read.kind === 'straight') return smoothRuns(read.ends);
  if (read.line.length < 2) return [];
  return [read.kind === 'closed' ? [...read.line, read.line[0]] : read.line];
}

export function fitStroke(
  samples: readonly PointMm[],
  options: StrokeOptions,
): { points: PointMm[]; closed: boolean } {
  const read = strokeRead(samples, options);
  if (read.kind === 'none') return { points: [], closed: false };
  if (read.kind === 'straight') return { points: read.ends.map(pointOf), closed: false };
  const closed = read.kind === 'closed';
  const chosen = chosenPoints(read.line, closed, {
    toleranceMm: options.toleranceMm,
    gap: Math.max(1, Math.round(options.gapMm / read.stepMm)),
  });
  return { points: chosen.map((i) => pointOf(read.line[i])), closed };
}

function chosenPoints(
  line: readonly Vec[],
  closed: boolean,
  options: { toleranceMm: number; gap: number },
): number[] {
  const n = line.length;
  const { toleranceMm, gap } = options;
  const turn = (MEND_TURN_DEG * Math.PI) / 180;
  const spanOf = (a: number, b: number) => (closed ? wrapped(b - a, n) || n : b - a);
  const directionAt = (i: number): Vec => {
    const a = closed ? line[wrapped(i - 1, n)] : line[Math.max(0, i - 1)];
    const b = closed ? line[wrapped(i + 1, n)] : line[Math.min(n - 1, i + 1)];
    const length = between(a, b) || 1;
    return [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  };
  const turned = (u: Vec, v: Vec) => Math.acos(Math.max(-1, Math.min(1, dot(u, v))));

  interface Furthest {
    off: number;
    span: number;
    t: number;
    length: number;
  }
  const judged = (chosen: readonly number[]) => {
    const points = chosen.map((i) => line[i]);
    const count = points.length;
    const sharp: number[] = [];
    points.forEach((b, i) => {
      if (!closed && (i === 0 || i === count - 1)) return;
      const { sweep } = turnThrough(
        points[wrapped(i - 1, count)],
        b,
        points[wrapped(i + 1, count)],
      );
      if ((sweep * 180) / Math.PI > SHARP_DEG) sharp.push(i);
    });
    const path = pathThrough(points.map(pointOf), { closed });
    const spans: Furthest[] = [];
    let worst = 0;
    const told =
      path !== null &&
      path.at.length === count &&
      path.spans.length === (closed ? count : count - 1);
    if (path && told) {
      for (let k = 0; k < (closed ? count : count - 1); k += 1) {
        const from = chosen[k];
        const length = spanOf(from, chosen[(k + 1) % count]);
        const stretch = path.spans[wrapped(k - path.start, count)];
        const furthest: Furthest = { off: 0, span: k, t: Math.floor(length / 2), length };
        for (let t = 1; t < length; t += 1) {
          const off = toPolyline(line[wrapped(from + t, n)], stretch);
          if (off > furthest.off) {
            furthest.off = off;
            furthest.t = t;
          }
        }
        spans.push(furthest);
        worst = Math.max(worst, furthest.off);
      }
    }
    return { sharp, spans, path: told, holds: !sharp.length && told && worst <= toleranceMm };
  };

  let chosen: number[];
  if (closed) {
    const first = Math.min(CLOSED_START, Math.floor(n / gap));
    chosen = [...new Set(Array.from({ length: first }, (_, i) => Math.round((i * n) / first)))];
  } else if (n >= 3 && between(line[0], line[n - 1]) < SAME_POINT_MM) {
    chosen = [0, Math.floor((n - 1) / 2), n - 1];
  } else {
    chosen = [0, n - 1];
  }
  let now = judged(chosen);
  while (chosen.length < MOST_POINTS) {
    const add: number[] = [];
    for (const c of now.sharp) {
      const at = chosen[c];
      const here = directionAt(at);
      for (const way of [-1, 1]) {
        if (!closed && ((way < 0 && c === 0) || (way > 0 && c === chosen.length - 1))) continue;
        const other = chosen[wrapped(c + way, chosen.length)];
        const length = way > 0 ? spanOf(at, other) : spanOf(other, at);
        if (length < 2 * gap) continue;
        let t = Math.floor(length / 2);
        for (let s = 1; s <= length - gap; s += 1) {
          if (turned(here, directionAt(wrapped(at + way * s, n))) >= turn) {
            t = Math.max(gap, s);
            break;
          }
        }
        add.push(wrapped(at + way * Math.min(t, length - gap), n));
      }
    }
    if (!add.length) {
      if (!now.path) break;
      let furthest: Furthest | null = null;
      for (const span of now.spans) {
        if (span.off > toleranceMm && span.length >= 2 * gap && span.off > (furthest?.off ?? 0)) {
          furthest = span;
        }
      }
      if (!furthest) break;
      const t = Math.max(gap, Math.min(furthest.length - gap, furthest.t));
      add.push(wrapped(chosen[furthest.span] + t, n));
    }
    const next = new Set(chosen);
    for (const one of add) if (next.size < MOST_POINTS) next.add(one);
    if (next.size === chosen.length) break;
    chosen = [...next].sort((a, b) => a - b);
    now = judged(chosen);
  }
  if (now.holds) {
    const least = closed ? 3 : 2;
    let k = closed ? 0 : 1;
    while (k < (closed ? chosen.length : chosen.length - 1) && chosen.length > least) {
      const without = chosen.filter((_, i) => i !== k);
      if (judged(without).holds) chosen = without;
      else k += 1;
    }
  }
  return chosen;
}

const sideOf = (a: PointMm, b: PointMm, c: PointMm) =>
  (b.xMm - a.xMm) * (c.yMm - a.yMm) - (b.yMm - a.yMm) * (c.xMm - a.xMm);

const within = (a: PointMm, b: PointMm, c: PointMm) =>
  Math.min(a.xMm, b.xMm) <= c.xMm &&
  c.xMm <= Math.max(a.xMm, b.xMm) &&
  Math.min(a.yMm, b.yMm) <= c.yMm &&
  c.yMm <= Math.max(a.yMm, b.yMm);

function sidesMeet(a: PointMm, b: PointMm, c: PointMm, d: PointMm): boolean {
  const c1 = sideOf(a, b, c);
  const d1 = sideOf(a, b, d);
  const a2 = sideOf(c, d, a);
  const b2 = sideOf(c, d, b);
  if (((c1 > 0 && d1 < 0) || (c1 < 0 && d1 > 0)) && ((a2 > 0 && b2 < 0) || (a2 < 0 && b2 > 0))) {
    return true;
  }
  return (
    (c1 === 0 && within(a, b, c)) ||
    (d1 === 0 && within(a, b, d)) ||
    (a2 === 0 && within(c, d, a)) ||
    (b2 === 0 && within(c, d, b))
  );
}

export function polygonIsSimple(points: readonly PointMm[]): boolean {
  const count = points.length;
  if (count < 3) return false;
  let twiceArea = 0;
  for (let i = 0; i < count; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % count];
    if (a.xMm === b.xMm && a.yMm === b.yMm) return false;
    twiceArea += a.xMm * b.yMm - b.xMm * a.yMm;
    const c = points[(i + 2) % count];
    if (
      sideOf(a, b, c) === 0 &&
      (a.xMm - b.xMm) * (c.xMm - b.xMm) + (a.yMm - b.yMm) * (c.yMm - b.yMm) > 0
    ) {
      return false;
    }
  }
  if (twiceArea === 0) return false;
  for (let i = 0; i < count; i += 1) {
    for (let j = i + 2; j < count; j += 1) {
      if (i === 0 && j === count - 1) continue;
      if (sidesMeet(points[i], points[i + 1], points[j], points[(j + 1) % count])) return false;
    }
  }
  return true;
}

type ZoneShape = Pick<FloorplanZone, 'xMm' | 'yMm' | 'widthMm' | 'depthMm' | 'rotation'>;

export function zoneCorners(zone: ZoneShape): PointMm[] {
  const box = cornersOf({
    left: zone.xMm,
    top: zone.yMm,
    right: zone.xMm + zone.widthMm,
    bottom: zone.yMm + zone.depthMm,
  });
  const turn = ((zone.rotation ?? 0) * Math.PI) / 180;
  if (!turn) return box;
  const cx = zone.xMm + zone.widthMm / 2;
  const cy = zone.yMm + zone.depthMm / 2;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  return box.map(({ xMm, yMm }) => ({
    xMm: cx + (xMm - cx) * cos - (yMm - cy) * sin,
    yMm: cy + (xMm - cx) * sin + (yMm - cy) * cos,
  }));
}

export function zoneBounds(zone: ZoneShape): Bounds {
  return boxOfPoints(zoneCorners(zone));
}

const PAST_THE_EDGE_MM = 0.05;
const TOUCHING_A_ZONE_MM = 0.03;
const PUSH_TRIES = 400;
const PUSH_PAIRS = 60_000;

export function offZones(
  shapes: readonly (readonly PointMm[])[],
  zones: readonly Bounds[],
  hall: Hall | null,
): MoveMm {
  const still: MoveMm = { dxMm: 0, dyMm: 0 };
  if (!shapes.length || !zones.length) return still;
  const boxes = shapes.map(boxOfPoints);
  const all = unionOf(boxes)!;
  const zoneShapes = zones.map(cornersOf);
  let pairs = 0;
  const centres = shapes.map((shape) => ({
    xMm: shape.reduce((sum, corner) => sum + corner.xMm, 0) / shape.length,
    yMm: shape.reduce((sum, corner) => sum + corner.yMm, 0) / shape.length,
  }));
  const inside = (by: MoveMm) =>
    !hall ||
    centres.every(
      (centre) =>
        centre.xMm + by.dxMm >= 0 &&
        centre.xMm + by.dxMm <= hall.widthMm &&
        centre.yMm + by.dyMm >= 0 &&
        centre.yMm + by.dyMm <= hall.heightMm,
    );
  const meeting = (by: MoveMm): [number, number][] | null => {
    const met: [number, number][] = [];
    const near = zones.flatMap((zone, j) =>
      all.right + by.dxMm <= zone.left ||
      all.left + by.dxMm >= zone.right ||
      all.bottom + by.dyMm <= zone.top ||
      all.top + by.dyMm >= zone.bottom
        ? []
        : [j],
    );
    pairs += near.length * boxes.length;
    if (pairs > PUSH_PAIRS) return null;
    boxes.forEach((box, i) => {
      near.forEach((j) => {
        const zone = zones[j];
        if (
          box.right + by.dxMm <= zone.left ||
          box.left + by.dxMm >= zone.right ||
          box.bottom + by.dyMm <= zone.top ||
          box.top + by.dyMm >= zone.bottom
        ) {
          return;
        }
        const moved = shapes[i].map((corner) => ({
          xMm: corner.xMm + by.dxMm,
          yMm: corner.yMm + by.dyMm,
        }));
        if (shapesOverlap(moved, zoneShapes[j], TOUCHING_A_ZONE_MM)) met.push([i, j]);
      });
    });
    return met;
  };
  const length = (by: MoveMm) => Math.hypot(by.dxMm, by.dyMm);
  const queue: MoveMm[] = [still];
  const seen = new Set<string>();
  for (let tries = 0; queue.length && tries < PUSH_TRIES; tries += 1) {
    queue.sort((a, b) => length(a) - length(b));
    const by = queue.shift()!;
    const key = `${by.dxMm.toFixed(2)} ${by.dyMm.toFixed(2)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!inside(by)) continue;
    const met = meeting(by);
    if (met === null) return still;
    if (!met.length) return by;
    for (const [i, j] of met) {
      const box = boxes[i];
      const zone = zones[j];
      const x = box.left + by.dxMm;
      const y = box.top + by.dyMm;
      const width = box.right - box.left;
      const depth = box.bottom - box.top;
      queue.push(
        { dxMm: by.dxMm + zone.left - (x + width) - PAST_THE_EDGE_MM, dyMm: by.dyMm },
        { dxMm: by.dxMm + zone.right - x + PAST_THE_EDGE_MM, dyMm: by.dyMm },
        { dxMm: by.dxMm, dyMm: by.dyMm + zone.top - (y + depth) - PAST_THE_EDGE_MM },
        { dxMm: by.dxMm, dyMm: by.dyMm + zone.bottom - y + PAST_THE_EDGE_MM },
      );
    }
  }
  return still;
}

export function standsOnAZone(
  shapes: readonly (readonly PointMm[])[],
  zones: readonly Pick<FloorplanZone, 'xMm' | 'yMm' | 'widthMm' | 'depthMm' | 'rotation'>[],
): boolean {
  if (!shapes.length || !zones.length) return false;
  const boxes = shapes.map(boxOfPoints);
  return zones.some((zone) => {
    const round = zoneBounds(zone);
    let corners: PointMm[] | null = null;
    return boxes.some((box, i) => {
      if (
        box.right <= round.left ||
        box.left >= round.right ||
        box.bottom <= round.top ||
        box.top >= round.bottom
      ) {
        return false;
      }
      corners ??= zoneCorners(zone);
      return shapesOverlap(shapes[i], corners, TOUCHING_A_ZONE_MM);
    });
  });
}

function boxOfPoints(points: readonly PointMm[]): Bounds {
  const xs = points.map((point) => point.xMm);
  const ys = points.map((point) => point.yMm);
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}
