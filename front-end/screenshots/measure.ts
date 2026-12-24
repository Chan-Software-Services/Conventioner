import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { TestInfo } from '@playwright/test';
import { PNG } from 'pngjs';

interface Difference {
  sameSize: boolean;
  baselineSize: string;
  actualSize: string;
  differentPixels: number;
  largestChannelStep: number;
  box: { left: number; top: number; right: number; bottom: number } | null;
}

function everyPixelCompared(baseline: PNG, actual: PNG): Difference {
  const width = Math.min(baseline.width, actual.width);
  const height = Math.min(baseline.height, actual.height);
  let differentPixels = 0;
  let largestChannelStep = 0;
  let box: Difference['box'] = null;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inBaseline = (y * baseline.width + x) * 4;
      const inActual = (y * actual.width + x) * 4;
      let step = 0;
      for (let channel = 0; channel < 4; channel++) {
        const one = baseline.data[inBaseline + channel]!;
        const other = actual.data[inActual + channel]!;
        step = Math.max(step, Math.abs(one - other));
      }
      if (step === 0) continue;
      differentPixels++;
      largestChannelStep = Math.max(largestChannelStep, step);
      box = {
        left: Math.min(box?.left ?? x, x),
        top: Math.min(box?.top ?? y, y),
        right: Math.max(box?.right ?? x, x),
        bottom: Math.max(box?.bottom ?? y, y),
      };
    }
  }
  return {
    sameSize: baseline.width === actual.width && baseline.height === actual.height,
    baselineSize: `${baseline.width}x${baseline.height}`,
    actualSize: `${actual.width}x${actual.height}`,
    differentPixels,
    largestChannelStep,
    box,
  };
}

const sha256 = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');

export function recordAgainstTheBaseline(
  name: string,
  actual: Buffer,
  browser: string,
  testInfo: TestInfo,
): void {
  const run = process.env.SCREENSHOT_RUN ?? 'unnamed';
  const folder = path.resolve(testInfo.config.rootDir, '../test-results/measurements', run);
  mkdirSync(folder, { recursive: true });
  const baselinePath = path.join(testInfo.config.rootDir, 'baselines', `${name}.png`);
  const baseline = existsSync(baselinePath) ? readFileSync(baselinePath) : null;
  const difference = baseline
    ? everyPixelCompared(PNG.sync.read(baseline), PNG.sync.read(actual))
    : null;
  if (!difference || !difference.sameSize || difference.differentPixels > 0) {
    writeFileSync(path.join(folder, `${name}-${testInfo.repeatEachIndex}.png`), actual);
  }
  const line = {
    run,
    name,
    repeat: testInfo.repeatEachIndex,
    playwrightVerdict: testInfo.errors.length === 0 ? 'match' : 'differs',
    browser,
    bytes: actual.length,
    sha256: sha256(actual),
    baselineSha256: baseline ? sha256(baseline) : null,
    difference,
  };
  appendFileSync(path.join(folder, 'measurements.jsonl'), `${JSON.stringify(line)}\n`);
}
