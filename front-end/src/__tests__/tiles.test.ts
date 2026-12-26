import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  captureExit,
  drawnSources,
  type Manifest,
  outRefusal,
  parseCapture,
  pictureName,
  planWindows,
  type PageLook,
  undrawnFiles,
  unreachedRoutes,
} from '../../scripts/tilesPass';

describe('capture arguments', () => {
  it('takes three windows of every state unless told otherwise', () => {
    expect(parseCapture(['--out', '/tmp/pass'])).toEqual({
      out: '/tmp/pass',
      only: null,
      windows: 3,
      scale: null,
    });
  });

  it('takes the states, windows and scale it is given', () => {
    expect(
      parseCapture(['--out', 'pass', '--only', 'door', '--windows', '1', '--scale', '2']),
    ).toEqual({ out: 'pass', only: 'door', windows: 1, scale: 2 });
  });

  it.each([
    [[], '--out'],
    [['--out', 'pass', '--only', '('], '--only'],
    [['--out', 'pass', '--windows', '0'], '--windows'],
    [['--out', 'pass', '--windows', '1.5'], '--windows'],
    [['--out', 'pass', '--scale', '0.4'], '--scale'],
    [['--out', 'pass', '--scale', '4'], '--scale'],
    [['--out', 'pass', '--sizes', 'phone'], '--sizes'],
    [['--out', 'pass', 'extra'], 'extra'],
  ])('refuses %j, naming %s', (args, named) => {
    expect(() => parseCapture(args)).toThrow(named);
  });
});

describe('where a capture may write', () => {
  let root: string;
  let repo: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'tiles-'));
    repo = join(root, 'repo');
    mkdirSync(join(repo, 'front-end'), { recursive: true });
    execFileSync('git', ['init', '--quiet', repo]);
    writeFileSync(join(repo, '.gitignore'), 'kept-out/\n');
    mkdirSync(join(root, 'empty'));
    mkdirSync(join(root, 'half-filled'));
    writeFileSync(join(root, 'half-filled', '001-desktop-1.png'), '');
    writeFileSync(join(root, 'a-file'), '');
    symlinkSync(repo, join(root, 'link-to-repo'));
  });

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it.each(['missing/deeper', 'empty', 'repo/kept-out', 'repo/front-end/kept-out/run'])(
    'takes %s',
    (out) => {
      expect(outRefusal(join(root, out))).toBeNull();
    },
  );

  it.each(['half-filled', 'a-file'])('refuses %s, which holds something', (out) => {
    expect(outRefusal(join(root, out))).toContain('not empty');
  });

  it.each(['repo/pictures', 'repo/front-end/pictures', 'link-to-repo/pictures'])(
    'refuses %s, which git would pick up',
    (out) => {
      expect(outRefusal(join(root, out))).toContain('git does not ignore');
    },
  );
});

describe('the windows taken of a page', () => {
  const page = (over: Partial<PageLook>): PageLook => ({
    height: 1080,
    scrollHeight: 1080,
    startY: 0,
    pinned: 80,
    underDialog: false,
    scrollsInside: false,
    ...over,
  });

  it('is one window of a page that fits it, give or take a few pixels', () => {
    for (const scrollHeight of [1080, 1088]) {
      expect(planWindows(page({ scrollHeight }), 3, null)).toEqual({
        tops: [],
        inAll: 1,
        why: [],
        claims: false,
      });
    }
  });

  it('scrolls by the window less what stays pinned at its top', () => {
    expect(planWindows(page({ scrollHeight: 2500 }), 3, null)).toEqual({
      tops: [1000, 2000],
      inAll: 3,
      why: [],
      claims: true,
    });
  });

  it('stops at the windows asked for and says the page is long', () => {
    expect(planWindows(page({ scrollHeight: 5000 }), 3, null)).toMatchObject({
      tops: [1000, 2000],
      inAll: 5,
      why: ['long'],
    });
    expect(planWindows(page({ scrollHeight: 2500 }), 1, null)).toEqual({
      tops: [],
      inAll: 3,
      why: ['long'],
      claims: false,
    });
  });

  it('goes on down from where a state left the page, which covers it for no other state', () => {
    expect(planWindows(page({ scrollHeight: 5000, startY: 500 }), 3, null)).toMatchObject({
      tops: [1500, 2500],
      claims: false,
    });
    expect(planWindows(page({ scrollHeight: 2500, startY: 1420 }), 3, null)).toMatchObject({
      tops: [],
      inAll: 1,
    });
  });

  it('takes no lower window of a page under a dialog', () => {
    expect(planWindows(page({ scrollHeight: 2500, underDialog: true }), 3, null)).toEqual({
      tops: [],
      inAll: 3,
      why: ['dialog'],
      claims: false,
    });
    expect(planWindows(page({ underDialog: true }), 3, null).why).toEqual([]);
  });

  it('takes no lower window of a page another state has taken, naming that picture', () => {
    expect(planWindows(page({ scrollHeight: 2500 }), 3, '004-desktop-1')).toEqual({
      tops: [],
      inAll: 3,
      why: ['same as 004-desktop-1'],
      claims: false,
    });
    expect(planWindows(page({}), 3, '004-desktop-1').why).toEqual([]);
  });

  it('says when a dialog or panel goes on past its own edge, beside any other reason', () => {
    expect(planWindows(page({ scrollsInside: true }), 3, null).why).toEqual(['scrolls inside']);
    expect(
      planWindows(page({ scrollHeight: 2500, underDialog: true, scrollsInside: true }), 3, null)
        .why,
    ).toEqual(['dialog', 'scrolls inside']);
  });
});

describe('what no state reached', () => {
  it('is each route no state matched, less those that only redirect and the development library', () => {
    const routes = [
      { path: '/', redirects: true },
      { path: '/markets', redirects: false },
      { path: '/a-made-up-page/:id', redirects: false },
      { path: '/markets/:marketId', redirects: false },
      { path: '/dev/components', redirects: false },
    ];
    expect(unreachedRoutes(routes, ['/markets', '/markets'])).toEqual(['/a-made-up-page/:id']);
  });

  it('is each component file no state drew, less the development pages', () => {
    const files = ['src/App.vue', 'src/components/Undo.vue', 'src/dev/library/Entry.vue'];
    const drawn = drawnSources(['/app/src/App.vue', '/app/node_modules/vuedraggable/src/x.js']);
    expect(undrawnFiles(files, drawn)).toEqual(['src/components/Undo.vue']);
  });

  it('cannot be told of a build whose components name no file, so the capture refuses it', () => {
    expect(() => drawnSources([])).toThrow('names its file');
  });
});

describe('a capture', () => {
  it('names a picture by its place in the run, its size and its window alone', () => {
    expect(pictureName(7, 'phone', 2)).toBe('007-phone-2');
  });

  it('exits 0 with nothing missed, 3 with something, and 1 with no manifest', () => {
    const manifest = (missed: Manifest['missed']) => ({ missed }) as Manifest;
    expect(captureExit(manifest([]))).toBe(0);
    expect(captureExit(manifest([{ state: 'the result', size: 'phone', error: 'Timeout' }]))).toBe(
      3,
    );
    expect(captureExit(null)).toBe(1);
  });
});
