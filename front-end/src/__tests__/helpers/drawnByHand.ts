import type { PointMm, StrokeOptions } from '@/components/layout/layoutGeometry';

export const p = (xMm: number, yMm: number): PointMm => ({ xMm, yMm });
export const apart = (a: PointMm, b: PointMm) => Math.hypot(a.xMm - b.xMm, a.yMm - b.yMm);

export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Piece = { len: number; k: number } | { turn: number };

export function truth(pieces: readonly Piece[], start: [number, number] = [0, 0], heading = 0) {
  let [x, y] = start;
  let facing = heading;
  const out = [p(x, y)];
  for (const piece of pieces) {
    if ('turn' in piece) {
      facing += (piece.turn * Math.PI) / 180;
      continue;
    }
    const steps = Math.max(1, Math.round(piece.len / 5));
    const step = piece.len / steps;
    for (let i = 0; i < steps; i += 1) {
      facing += (piece.k * step) / 2;
      x += Math.cos(facing) * step;
      y += Math.sin(facing) * step;
      facing += (piece.k * step) / 2;
      out.push(p(x, y));
    }
  }
  return out;
}

export function sampled(curve: readonly PointMm[], everyMm: number): PointMm[] {
  const out: PointMm[] = [];
  let since = 0;
  curve.forEach((point, i) => {
    if (i === 0 || i === curve.length - 1 || (since += 5) >= everyMm) {
      out.push(point);
      if (i) since = 0;
    }
  });
  return out;
}

export function hand(curve: readonly PointMm[], mmPerPx: number, seed: number, shake = 1) {
  const next = seeded(seed);
  const phase = [next() * 6.28, next() * 6.28, next() * 6.28];
  const along = [0];
  for (let i = 1; i < curve.length; i += 1)
    along.push(along[i - 1] + apart(curve[i - 1], curve[i]));
  const length = along[along.length - 1];
  const out: PointMm[] = [];
  let s = 0;
  let j = 0;
  for (;;) {
    while (j < along.length - 2 && along[j + 1] < s) j += 1;
    const a = curve[j];
    const b = curve[j + 1];
    const t = (s - along[j]) / (along[j + 1] - along[j] || 1);
    const dx = b.xMm - a.xMm;
    const dy = b.yMm - a.yMm;
    const l = Math.hypot(dx, dy) || 1;
    const px = s / mmPerPx;
    const strays = s === 0 || s === length ? 0 : 1;
    const off =
      strays *
      shake *
      (4 * Math.sin((6.28 * px) / 150 + phase[0]) +
        2 * Math.sin((6.28 * px) / 60 + phase[1]) +
        Math.sin((6.28 * px) / 25 + phase[2]));
    const x = (a.xMm + dx * t) / mmPerPx - (dy / l) * off;
    const y = (a.yMm + dy * t) / mmPerPx + (dx / l) * off;
    out.push(p(Math.round(x) * mmPerPx, Math.round(y) * mmPerPx));
    if (s >= length) break;
    s = Math.min(length, s + (6 + 8 * next()) * mmPerPx);
  }
  return out;
}

const R5 = 1 / 5000;
export function bowed(chordMm: number, sagittaMm: number): PointMm[] {
  const radius = (chordMm * chordMm) / (8 * sagittaMm) + sagittaMm / 2;
  const half = Math.asin(chordMm / 2 / radius);
  return truth([{ len: 2 * half * radius, k: 1 / radius }], [0, 0], -half);
}
export const ringOf = (radiusMm: number, shortMm: number) =>
  truth([{ len: 2 * Math.PI * radiusMm - shortMm, k: 1 / radiusMm }]);

export const SHAPES = {
  s: truth([
    { len: 10_000, k: R5 },
    { len: 10_000, k: -R5 },
  ]),
  ring: ringOf(5000, 300),
  stageRing: ringOf(1900, 200),
  arc90: truth([{ len: (Math.PI / 2) * 8000, k: 1 / 8000 }]),
  arc200: truth([{ len: ((200 * Math.PI) / 180) * 4000, k: 1 / 4000 }]),
  wallIntoBend: truth([
    { len: 12_000, k: 0 },
    { len: (Math.PI / 2) * 2000, k: 1 / 2000 },
  ]),
  oval: truth([
    { len: 6000 - 100, k: 0 },
    { len: Math.PI * 3000, k: 1 / 3000 },
    { len: 6000, k: 0 },
    { len: Math.PI * 3000, k: 1 / 3000 },
  ]),
  l: truth([{ len: 8000, k: 0 }, { turn: 90 }, { len: 8000, k: 0 }]),
  hairpin: truth([
    { len: 6000, k: 0 },
    { len: Math.PI * 300, k: 1 / 300 },
    { len: 4000, k: 0 },
  ]),
  line: truth([{ len: 20_000, k: 0 }]),
  snake: truth(Array.from({ length: 16 }, (_, i) => ({ len: 6000, k: (i % 2 ? -1 : 1) / 3000 }))),
} as const;

export const optionsAt = (mmPerPx: number, straight = false): StrokeOptions => ({
  stepMm: 4 * mmPerPx,
  smoothMm: 16 * mmPerPx,
  toleranceMm: 12 * mmPerPx,
  gapMm: 8 * mmPerPx,
  closeWithinMm: 24 * mmPerPx,
  straightWithinMm: 10 * mmPerPx,
  straightMostMm: 24 * mmPerPx,
  straight,
});

export function offLine(point: PointMm, line: readonly PointMm[]): number {
  let least = Infinity;
  for (let i = 0; i + 1 < line.length; i += 1) {
    const a = line[i];
    const b = line[i + 1];
    const dx = b.xMm - a.xMm;
    const dy = b.yMm - a.yMm;
    const l2 = dx * dx + dy * dy;
    const t = Math.max(
      0,
      Math.min(1, l2 ? ((point.xMm - a.xMm) * dx + (point.yMm - a.yMm) * dy) / l2 : 0),
    );
    least = Math.min(least, Math.hypot(point.xMm - a.xMm - t * dx, point.yMm - a.yMm - t * dy));
  }
  return least;
}

export const furthestOff = (lines: readonly (readonly PointMm[])[], from: readonly PointMm[]) =>
  Math.max(0, ...lines.flatMap((line) => line.map((point) => offLine(point, from))));
