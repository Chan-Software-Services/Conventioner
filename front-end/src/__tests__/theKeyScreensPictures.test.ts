import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { keyScreens, pictureName } from '../../e2e/helpers/keyScreens';
import {
  BROWSER_WITHIN,
  installedPlaywright,
  pin,
  pinMismatch,
  startPinnedBrowser,
  unlessItFailedThisRun,
  type DockerHost,
} from '../../e2e/helpers/pinnedBrowser';

const E2E = resolve(import.meta.dirname, '../../e2e');

describe('the key screens and their pictures', () => {
  it('keeps exactly the pictures the list names', () => {
    const named = keyScreens.flatMap((screen) =>
      screen.sizes.map((size) => pictureName(screen, size)),
    );

    const kept = readdirSync(resolve(E2E, 'key-screens.spec.ts-snapshots'));

    expect(kept.sort()).toEqual(named.sort());
  });
});

const DIGEST = `sha256:${'a'.repeat(64)}`;
const PIN = { playwright: '1.66.1', digest: DIGEST };
const IMAGE = `mcr.microsoft.com/playwright:v1.66.1-noble@${DIGEST}`;

describe('the pinned browser', () => {
  it('is pinned to the installed Playwright and one digest', () => {
    expect(pinMismatch(installedPlaywright(), pin)).toBeNull();
    expect(pin.digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('names the command that pins it again when Playwright has moved', () => {
    expect(pinMismatch('1.67.0', PIN)).toBe(
      '@playwright/test is 1.67.0 and the pictures were made with 1.66.1: run ' +
        'scripts/screenshots.sh --update-snapshots, which pins the new browser and makes ' +
        'each picture that differs again.',
    );
  });
});

type Answers = {
  imageIsHere?: boolean;
  pull?: (nth: number) => boolean;
  run?: (nth: number) => boolean;
  logs?: (nth: number) => string | null;
  rm?: () => boolean;
};

function fakeDocker({
  imageIsHere = true,
  pull = () => true,
  run = () => true,
  logs = () => 'Listening on ws://0.0.0.0:3000/',
  rm = () => true,
}: Answers = {}) {
  let time = 0;
  let pulls = 0;
  const calls: { args: string[]; at: number }[] = [];
  const names: string[] = [];
  const answer = (stdout: string) => Promise.resolve({ stdout, stderr: '' });
  const refuse = (why: string) => Promise.reject(new Error(why));

  const host: DockerHost = {
    docker: (args) => {
      calls.push({ args, at: time });
      switch (args[0]) {
        case 'image':
          return imageIsHere ? answer('[]') : refuse('No such image');
        case 'pull':
          return pull(++pulls) ? answer('') : refuse('dial tcp: no route to host');
        case 'run':
          names.push(args[args.indexOf('--name') + 1]!);
          return run(names.length) ? answer('') : refuse('timed out');
        case 'logs': {
          const said = logs(names.indexOf(args[1]!) + 1);
          return said === null ? refuse('No such container') : answer(said);
        }
        case 'port':
          return answer('127.0.0.1:49200\n');
        case 'rm':
          return rm() ? answer('') : refuse('timed out');
        default:
          return answer('');
      }
    },
    now: () => time,
    pause: (ms) => {
      time += ms;
      return Promise.resolve();
    },
    env: {},
  };

  const called = (command: string) => calls.filter(({ args }) => args[0] === command);
  const started = () => called('run').map(({ args }) => args[args.indexOf('--name') + 1]);
  const elapsed = () => time;
  return { host, called, started, elapsed };
}

describe('starting the pinned browser', () => {
  it('serves on a path of its own, at the port Docker gave, until it is removed', async () => {
    const { host, called, started } = fakeDocker();

    const browser = await startPinnedBrowser(PIN, host);

    const run = called('run')[0]!.args;
    const path = run[run.indexOf('--path') + 1]!;
    expect(path).toMatch(/^\/[0-9a-f]{32}$/);
    expect(browser.wsEndpoint).toBe(`ws://127.0.0.1:49200${path}`);
    expect(called('rm')).toEqual([]);

    await browser.remove();

    expect(called('rm').map(({ args }) => args)).toEqual([['rm', '--force', started()[0]]]);
  });

  it.each([
    ['answered', true],
    ['did not answer in time', false],
  ])(
    "waits out the host's network after a removal Docker %s, before the next spec",
    async (_, answered) => {
      const { host, called, elapsed } = fakeDocker({ rm: () => answered });
      const browser = await startPinnedBrowser(PIN, host);

      await browser.remove().catch(() => undefined);

      expect(elapsed() - called('rm')[0]!.at).toBe(5_000);
    },
  );

  it('runs the pinned image, limited, labelled for the team and published to this machine alone', async () => {
    const { host, called } = fakeDocker();

    await startPinnedBrowser(PIN, {
      ...host,
      env: {
        TEAM_OWNER: 'builder-1',
        TEAM_TASK: 'T1',
        TEAM_KIND: 'agent',
        TEAM_WORKTREE: '/trees/1',
        TEAM_EXPIRES: '2026-12-27',
        TEAM_CGROUP_PARENT: 'team.slice',
      },
    });

    const run = called('run')[0]!.args;
    const flags = run.slice(1, run.indexOf(IMAGE)).join(' ');
    for (const flag of [
      '--detach --rm --init',
      '--user pwuser',
      '--shm-size 1g',
      '--cpus 2',
      '--memory 2g',
      '--publish 127.0.0.1::3000',
      '--label io.github.chanjdaniel.team.owner=builder-1',
      '--label io.github.chanjdaniel.team.task=T1',
      '--label io.github.chanjdaniel.team.kind=agent',
      '--label io.github.chanjdaniel.team.worktree=/trees/1',
      '--label io.github.chanjdaniel.team.expires=2026-12-27',
      '--cgroup-parent=team.slice',
    ]) {
      expect(flags).toContain(flag);
    }
    expect(run.join(' ')).toContain(
      'timeout 1800 npx -y playwright@1.66.1 run-server --port 3000 --host 0.0.0.0',
    );
  });

  it('pulls a missing image, and starts it when the third pull brings it', async () => {
    const { host, called } = fakeDocker({ imageIsHere: false, pull: (nth) => nth === 3 });

    await startPinnedBrowser(PIN, host);

    expect(called('pull').map(({ args, at }) => [args[1], at])).toEqual([
      [IMAGE, 0],
      [IMAGE, 10_000],
      [IMAGE, 20_000],
    ]);
    expect(called('run')).toHaveLength(1);
  });

  it('gives the command that pulls the image when the third pull fails', async () => {
    const { host, called } = fakeDocker({ imageIsHere: false, pull: () => false });

    const failure = startPinnedBrowser(PIN, host);

    await expect(failure).rejects.toThrow(
      "The pinned browser's image could not be pulled, so no picture was compared. " +
        `Pull it with: docker pull ${IMAGE}\ndial tcp: no route to host`,
    );
    expect(called('pull')).toHaveLength(3);
    expect(called('run')).toEqual([]);
  });

  it('starts again a browser that exits before it listens', async () => {
    const { host, called, started } = fakeDocker({
      logs: (nth) => (nth === 1 ? null : 'Listening on ws://'),
    });

    await startPinnedBrowser(PIN, host);

    expect(called('run')).toHaveLength(2);
    expect(called('rm').map(({ args }) => args[2])).toEqual([started()[0]]);
  });

  it('gives each browser a minute, and says what the third one said', async () => {
    const { host, called } = fakeDocker({ logs: () => 'npm error\nnpm error code ENOTFOUND' });

    const failure = startPinnedBrowser(PIN, host);

    await expect(failure).rejects.toThrow(
      'The pinned browser did not start in 3 tries, so no picture was compared. Its last ' +
        'log lines:\nnpm error\nnpm error code ENOTFOUND',
    );
    expect(called('run').map(({ at }) => at)).toEqual([0, 65_000, 130_000]);
    expect(called('rm')).toHaveLength(3);
  });

  it('removes by its name the container of a start Docker did not answer in time', async () => {
    const { host, called, started } = fakeDocker({ run: () => false });

    await expect(startPinnedBrowser(PIN, host)).rejects.toThrow('timed out');

    expect(new Set(started()).size).toBe(3);
    expect(called('rm').map(({ args }) => args[2])).toEqual(started());
  });

  it("gives up inside the fixture's timeout when Docker is slow at every turn", async () => {
    let time = 0;
    let pulls = 0;
    const answersLate = (timeoutMs: number, stdout: string) => {
      time += timeoutMs - 1;
      return Promise.resolve({ stdout, stderr: '' });
    };
    const neverAnswers = (timeoutMs: number) => {
      time += timeoutMs;
      return Promise.reject(new Error('timed out'));
    };
    const { host } = fakeDocker();

    const failure = startPinnedBrowser(PIN, {
      ...host,
      now: () => time,
      pause: (ms) => {
        time += ms;
        return Promise.resolve();
      },
      docker: ([command], timeoutMs) => {
        if (command === 'run') return answersLate(timeoutMs, '');
        if (command === 'pull' && ++pulls === 3) return answersLate(timeoutMs, '');
        return neverAnswers(timeoutMs);
      },
    });

    await expect(failure).rejects.toThrow('did not start in 3 tries');
    expect(time).toBeLessThan(BROWSER_WITHIN);
  });

  it('keeps what a browser said before its container went', async () => {
    const timesAsked = new Map<number, number>();
    const { host } = fakeDocker({
      logs: (nth) => {
        const asked = (timesAsked.get(nth) ?? 0) + 1;
        timesAsked.set(nth, asked);
        return asked === 1 ? 'the last thing it said' : null;
      },
    });

    await expect(startPinnedBrowser(PIN, host)).rejects.toThrow('the last thing it said');
  });
});

describe('a browser that never started', () => {
  let outputFolder: string;

  beforeEach(() => {
    outputFolder = join(mkdtempSync(join(tmpdir(), 'pinned-browser-')), 'test-results');
  });

  afterEach(() => {
    rmSync(resolve(outputFolder, '..'), { recursive: true, force: true });
  });

  it('fails the rest of the run at once, in the same words, and not the next run', async () => {
    let starts = 0;
    const failing = () => {
      starts++;
      return Promise.reject(new Error('did not start'));
    };

    await expect(unlessItFailedThisRun(outputFolder, failing)).rejects.toThrow('did not start');
    await expect(unlessItFailedThisRun(outputFolder, failing)).rejects.toThrow('did not start');
    expect(starts).toBe(1);

    rmSync(outputFolder, { recursive: true });
    await expect(unlessItFailedThisRun(outputFolder, failing)).rejects.toThrow('did not start');
    expect(starts).toBe(2);
  });
});
