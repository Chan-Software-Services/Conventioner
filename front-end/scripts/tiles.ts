import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { frontendURL, stack } from '../e2e/helpers/stack.ts';
import {
  captureExit,
  type CaptureOptions,
  type Manifest,
  outRefusal,
  parseCapture,
} from './tilesPass.ts';

const FRONT_END = join(import.meta.dirname, '..');
const USAGE =
  'usage: npm run tiles -- capture --out <dir> [--only <regex>] [--windows <n>] [--scale <n>]';

async function stackRefusal(): Promise<string | null> {
  const url = frontendURL(Number(process.env.FRONTEND_PORT) || stack().frontendPort);
  const answered = await fetch(`${url}/api/check-session`, {
    signal: AbortSignal.timeout(30_000),
  }).then(
    (response) => response.status < 500,
    () => false,
  );
  return answered
    ? null
    : `The stack at ${url} is not answering, so nothing was captured: start it and seed it (team-stack up).`;
}

async function capture(args: string[]): Promise<number> {
  const options: CaptureOptions = parseCapture(args);
  const out = resolve(options.out);
  const refusal = outRefusal(out) ?? (await stackRefusal());
  if (refusal) throw new Error(refusal);
  mkdirSync(out, { recursive: true });
  spawnSync('npx', ['playwright', 'test', '--config', 'e2e/tiles/playwright.config.ts'], {
    cwd: FRONT_END,
    stdio: 'inherit',
    env: { ...process.env, TILES_CAPTURE: JSON.stringify({ ...options, out }) },
  });
  const file = join(out, 'manifest.json');
  const manifest = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Manifest) : null;
  console.log(
    manifest
      ? `${manifest.tiles.length} pictures and ${manifest.missed.length} states missed: ${file}`
      : `The capture could not run, so it wrote no manifest.json: the error is above.`,
  );
  return captureExit(manifest);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command !== 'capture') throw new Error(USAGE);
  process.exitCode = await capture(args);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
