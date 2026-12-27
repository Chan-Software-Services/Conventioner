import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import type { PlaywrightWorkerOptions, WorkerFixture } from '@playwright/test';

export type Pin = { playwright: string; digest: string };

export type DockerHost = {
  docker: (args: string[], timeoutMs: number) => Promise<{ stdout: string; stderr: string }>;
  now: () => number;
  pause: (ms: number) => Promise<void>;
  env: Record<string, string | undefined>;
};

export type PinnedBrowser = { wsEndpoint: string; remove: () => Promise<void> };

export const DRAWN_ON_LINUX_X64 =
  "The key screens' pictures are made and checked on Linux x64 alone; CI checks them.";

export const drawsHere = process.platform === 'linux' && process.arch === 'x64';

export const pin: Pin = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'pinned-browser.json'), 'utf8'),
);

export function installedPlaywright(): string {
  return createRequire(import.meta.url)('@playwright/test/package.json').version;
}

export function pinMismatch(installed: string, { playwright }: Pin): string | null {
  if (installed === playwright) return null;
  return (
    `@playwright/test is ${installed} and the pictures were made with ${playwright}: run ` +
    'scripts/screenshots.sh --update-snapshots, which pins the new browser and makes each ' +
    'picture that differs again.'
  );
}

const PORT = 3000;
const TRIES = 3;
const PULL_WITHIN = 120_000;
const PULL_AGAIN_AFTER = 10_000;
const LISTENING_WITHIN = 60_000;
const ASKED_EVERY = 250;
const DOCKER_ANSWERS_WITHIN = 10_000;
const A_FAILED_TRY_IS_REMOVED_WITHIN = 5_000;
const THE_HOSTS_NETWORK_SETTLES_WITHIN = 5_000;
const LIVES_SECONDS = 1800;
const SAYS_ITS_LAST_FOR_SECONDS = 5;
const TEAM_LABELS = ['owner', 'task', 'kind', 'worktree', 'expires'];

export async function startPinnedBrowser(pin: Pin, host: DockerHost): Promise<PinnedBrowser> {
  const image = `mcr.microsoft.com/playwright:v${pin.playwright}-noble@${pin.digest}`;
  await pullIfMissing(image, host);

  let lastOutput = '';
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    const name = `pinned-browser-${randomBytes(8).toString('hex')}`;
    const secret = randomBytes(16).toString('hex');
    const deadline = host.now() + LISTENING_WITHIN;
    const answersInTime = () => Math.max(1, Math.min(DOCKER_ANSWERS_WITHIN, deadline - host.now()));
    lastOutput = '';
    try {
      await host.docker(runArguments(image, name, pin, secret, host.env), LISTENING_WITHIN);
      while (!lastOutput.includes('Listening on')) {
        if (host.now() >= deadline) throw new Error(lastOutput);
        await host.pause(ASKED_EVERY);
        const logs = await host.docker(['logs', name], answersInTime());
        lastOutput = logs.stdout + logs.stderr;
      }
      const published = await host.docker(['port', name, `${PORT}/tcp`], answersInTime());
      const port = published.stdout.split('\n')[0]!.split(':').at(-1);
      return {
        wsEndpoint: `ws://127.0.0.1:${port}/${secret}`,
        remove: () => removeContainer(name, host, DOCKER_ANSWERS_WITHIN),
      };
    } catch (error) {
      lastOutput ||= (error as Error).message;
      await removeContainer(name, host, A_FAILED_TRY_IS_REMOVED_WITHIN).catch(() => undefined);
    }
  }
  throw new Error(
    `The pinned browser did not start in ${TRIES} tries, so no picture was compared. ` +
      `Its last log lines:\n${lastLines(lastOutput)}`,
  );
}

async function pullIfMissing(image: string, host: DockerHost): Promise<void> {
  try {
    await host.docker(['image', 'inspect', image], DOCKER_ANSWERS_WITHIN);
    return;
  } catch {
    let lastError = '';
    for (let attempt = 1; attempt <= TRIES; attempt++) {
      if (attempt > 1) await host.pause(PULL_AGAIN_AFTER);
      try {
        await host.docker(['pull', image], PULL_WITHIN);
        return;
      } catch (error) {
        lastError = (error as Error).message;
      }
    }
    throw new Error(
      "The pinned browser's image could not be pulled, so no picture was compared. " +
        `Pull it with: docker pull ${image}\n${lastLines(lastError)}`,
    );
  }
}

function runArguments(
  image: string,
  name: string,
  pin: Pin,
  secret: string,
  env: DockerHost['env'],
): string[] {
  const labels = TEAM_LABELS.flatMap((label) => [
    '--label',
    `io.github.chanjdaniel.team.${label}=${env[`TEAM_${label.toUpperCase()}`] ?? ''}`,
  ]);
  return [
    'run',
    '--detach',
    '--rm',
    '--init',
    '--name',
    name,
    '--user',
    'pwuser',
    '--workdir',
    '/home/pwuser',
    '--shm-size',
    '1g',
    '--cpus',
    '2',
    '--memory',
    '2g',
    '--publish',
    `127.0.0.1::${PORT}`,
    ...labels,
    ...(env.TEAM_CGROUP_PARENT ? [`--cgroup-parent=${env.TEAM_CGROUP_PARENT}`] : []),
    image,
    'sh',
    '-c',
    `"$@"; sleep ${SAYS_ITS_LAST_FOR_SECONDS}`,
    'sh',
    'timeout',
    String(LIVES_SECONDS),
    'npx',
    '-y',
    `playwright@${pin.playwright}`,
    'run-server',
    '--port',
    String(PORT),
    '--host',
    '0.0.0.0',
    '--path',
    `/${secret}`,
  ];
}

async function removeContainer(name: string, host: DockerHost, within: number): Promise<void> {
  try {
    await host.docker(['rm', '--force', name], within);
  } finally {
    await host.pause(THE_HOSTS_NETWORK_SETTLES_WITHIN);
  }
}

function lastLines(output: string): string {
  return output.trim().split('\n').slice(-20).join('\n');
}

const NOTE = 'pinned-browser-failed.txt';

export async function unlessItFailedThisRun<T>(
  outputFolder: string,
  start: () => Promise<T>,
): Promise<T> {
  const note = join(outputFolder, NOTE);
  if (existsSync(note)) throw new Error(readFileSync(note, 'utf8'));
  try {
    return await start();
  } catch (error) {
    mkdirSync(outputFolder, { recursive: true });
    writeFileSync(note, (error as Error).message);
    throw error;
  }
}

const execFileAsync = promisify(execFile);

const thisMachine: DockerHost = {
  docker: async (args, timeoutMs) => {
    try {
      return await execFileAsync('docker', args, {
        timeout: timeoutMs,
        maxBuffer: 16 * 1024 * 1024,
      });
    } catch (error) {
      const { stderr, message } = error as Error & { stderr?: string };
      throw new Error(stderr?.trim() || message);
    }
  },
  now: () => Date.now(),
  pause: (ms) => new Promise((resume) => setTimeout(resume, ms)),
  env: process.env,
};

export const BROWSER_WITHIN = 660_000;

export const connectToThePinnedBrowser: [
  WorkerFixture<PlaywrightWorkerOptions['connectOptions'], object>,
  { scope: 'worker'; timeout: number },
] = [
  async ({}, use, workerInfo) => {
    if (!drawsHere) throw new Error(DRAWN_ON_LINUX_X64);
    const mismatch = pinMismatch(installedPlaywright(), pin);
    if (mismatch) throw new Error(mismatch);
    const browser = await unlessItFailedThisRun(workerInfo.project.outputDir, () =>
      startPinnedBrowser(pin, thisMachine),
    );
    try {
      await use({ wsEndpoint: browser.wsEndpoint, exposeNetwork: '<loopback>' });
    } finally {
      await browser.remove();
    }
  },
  { scope: 'worker', timeout: BROWSER_WITHIN },
];
