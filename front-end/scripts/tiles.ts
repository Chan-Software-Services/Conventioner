import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { chromium } from '@playwright/test';

import { frontendURL, stack } from '../e2e/helpers/stack.ts';
import {
  captureExit,
  type CaptureOptions,
  type Manifest,
  MANIFEST_FILE,
  type Outcome,
  OUTLINE_WIDTH,
  outRefusal,
  parseCapture,
  planMark,
  runBatches,
  runCheck,
} from './tilesPass.ts';

const FRONT_END = join(import.meta.dirname, '..');
const OUTLINE_COLOUR = '#ff00ff';
const USAGE = `usage: npm run tiles -- <command> --out <dir>
  capture --out <dir> [--only <regex>] [--windows <n>] [--scale <n>]
  batches --out <dir> [--size <n>]
  check --out <dir>
  mark --out <dir> --tile <id> --box <x>,<y>,<width>,<height> --to <file.png>`;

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
    : `The stack at ${url} is not answering, so nothing was captured: start it and seed it from the repository root (a team worker: ~/agent-team/bin/team-stack up; a person in a treehouse worktree: scripts/th-compose.sh up -d, then ./scripts/seed_fixture.sh; in the primary checkout: see docs/TESTING.md).`;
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
  const file = join(out, MANIFEST_FILE);
  const manifest = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Manifest) : null;
  console.log(
    manifest
      ? `${manifest.tiles.length} pictures, and ${manifest.missed.length} missed, counting a state once for each size: ${file}`
      : `The capture could not run, so it wrote no ${MANIFEST_FILE}: the error is above.`,
  );
  return captureExit(manifest);
}

async function mark(args: string[]): Promise<number> {
  const { picture, crop, outline, to } = planMark(args);
  const shot = readFileSync(picture).toString('base64');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: crop.width, height: crop.height },
      deviceScaleFactor: 1,
    });
    await page.setContent(
      `<body style="margin:0;overflow:hidden">` +
        `<img src="data:image/png;base64,${shot}" ` +
        `style="position:absolute;left:${-crop.x}px;top:${-crop.y}px">` +
        `<div style="position:absolute;box-sizing:border-box;` +
        `left:${outline.x}px;top:${outline.y}px;` +
        `width:${outline.width}px;height:${outline.height}px;` +
        `border:${OUTLINE_WIDTH}px solid ${OUTLINE_COLOUR}"></div></body>`,
    );
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, await page.screenshot(), { flag: 'wx' });
  } finally {
    await browser.close();
  }
  console.log(to);
  return 0;
}

function printOutcome({ code, lines }: Outcome): number {
  for (const line of lines) console.log(line);
  return code;
}

const COMMANDS = new Map<string, (args: string[]) => number | Promise<number>>([
  ['capture', capture],
  ['batches', (args) => printOutcome(runBatches(args))],
  ['check', (args) => printOutcome(runCheck(args))],
  ['mark', mark],
]);

const [command, ...args] = process.argv.slice(2);
try {
  const run = COMMANDS.get(command ?? '');
  if (!run) throw new Error(USAGE);
  process.exitCode = await run(args);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
