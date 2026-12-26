import { PNG } from 'pngjs';

import type { ScreenSize } from './keyScreens';

export type Box = { left: number; top: number; right: number; bottom: number };

export type PictureDifference = {
  pixels: number;
  box: Box | null;
  expectedSize: ScreenSize;
  actualSize: ScreenSize;
  picture: Buffer;
};

const DIFFERING = [255, 0, 0, 255];
const UNCHANGED = [238, 238, 238, 255];

export function pictureDifference(expected: Buffer, actual: Buffer): PictureDifference {
  const before = PNG.sync.read(expected);
  const after = PNG.sync.read(actual);
  const marked = new PNG({
    width: Math.max(before.width, after.width),
    height: Math.max(before.height, after.height),
  });

  let pixels = 0;
  let box: Box | null = null;
  for (let y = 0; y < marked.height; y++) {
    for (let x = 0; x < marked.width; x++) {
      const differs = !samePixel(pixelAt(before, x, y), pixelAt(after, x, y));
      marked.data.set(differs ? DIFFERING : UNCHANGED, offsetOf(marked, x, y));
      if (differs) {
        pixels++;
        box = widened(box, x, y);
      }
    }
  }

  return {
    pixels,
    box,
    expectedSize: { width: before.width, height: before.height },
    actualSize: { width: after.width, height: after.height },
    picture: PNG.sync.write(marked),
  };
}

function pixelAt(png: PNG, x: number, y: number): Buffer | null {
  if (x >= png.width || y >= png.height) return null;
  const start = offsetOf(png, x, y);
  return png.data.subarray(start, start + 4);
}

function offsetOf(png: PNG, x: number, y: number): number {
  return (y * png.width + x) * 4;
}

function samePixel(one: Buffer | null, other: Buffer | null): boolean {
  if (one === null || other === null) return one === other;
  return one.equals(other);
}

function widened(box: Box | null, x: number, y: number): Box {
  if (box === null) return { left: x, top: y, right: x, bottom: y };
  return {
    left: Math.min(box.left, x),
    top: Math.min(box.top, y),
    right: Math.max(box.right, x),
    bottom: Math.max(box.bottom, y),
  };
}
