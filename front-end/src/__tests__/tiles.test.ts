import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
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
  planMark,
  planWindows,
  type PageLook,
  runBatches,
  runCheck,
  type Tile,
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

  it.each(['half-filled', 'a-file'])('refuses %s, which is no empty folder', (out) => {
    expect(outRefusal(join(root, out))).toContain('is not an empty folder');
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
      why: ['page above', 'long'],
      claims: false,
    });
    expect(planWindows(page({ scrollHeight: 2500, startY: 1420 }), 3, null)).toMatchObject({
      tops: [],
      inAll: 1,
      why: ['page above'],
    });
    expect(planWindows(page({ scrollHeight: 1088, startY: 8 }), 3, null).why).toEqual([]);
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

const passes: string[] = [];
afterAll(() => passes.forEach((out) => rmSync(out, { recursive: true, force: true })));

const tile = (id: string, over: Partial<Tile> = {}): Tile => ({
  id,
  state: `the state of ${id}`,
  who: 'organizer',
  route: '/markets',
  size: 'desktop',
  window: 1,
  width: 1440,
  height: 810,
  sha256: id,
  sameAs: null,
  ...over,
});

function aPass(tiles: Tile[]): string {
  const out = mkdtempSync(join(tmpdir(), 'tiles-pass-'));
  passes.push(out);
  writeFileSync(join(out, 'manifest.json'), JSON.stringify({ tiles }));
  return out;
}

const written = (out: string, file: string): unknown =>
  JSON.parse(readFileSync(join(out, file), 'utf8'));

describe('the batches of a capture', () => {
  const tiles = [
    tile('001-desktop-1'),
    tile('001-desktop-2'),
    tile('002-phone-1', { sameAs: '001-desktop-1' }),
    tile('003-desktop-1'),
  ];

  it('hold each picture once in run order, without the copies, and are told a line each', () => {
    const out = aPass(tiles);
    expect(runBatches(['--out', out, '--size', '2'])).toEqual({
      code: 0,
      lines: [
        'batch 1 (2 pictures): 001-desktop-1, 001-desktop-2',
        'batch 2 (1 picture): 003-desktop-1',
      ],
    });
    expect(written(out, 'batches.json')).toEqual([
      ['001-desktop-1', '001-desktop-2'],
      ['003-desktop-1'],
    ]);
  });

  it('hold 40 pictures unless told otherwise', () => {
    const out = aPass(Array.from({ length: 41 }, (_, at) => tile(pictureName(at + 1, 'phone', 1))));
    runBatches(['--out', out]);
    expect((written(out, 'batches.json') as string[][]).map((batch) => batch.length)).toEqual([
      40, 1,
    ]);
  });

  it('are not made of a folder with no manifest, which a capture cut short leaves', () => {
    const out = aPass([]);
    rmSync(join(out, 'manifest.json'));
    expect(() => runBatches(['--out', out])).toThrow('no manifest.json');
    expect(existsSync(join(out, 'batches.json'))).toBe(false);
  });

  it('are not made of a capture that pictured nothing, so no check passes it', () => {
    const out = aPass([]);
    expect(() => runBatches(['--out', out])).toThrow('no picture');
    expect(existsSync(join(out, 'batches.json'))).toBe(false);
  });

  it.each([
    [[], '--out'],
    [['--out', 'pass', '--size', '0'], '--size'],
    [['--out', 'pass', '--size', '1.5'], '--size'],
  ])('refuse %j, naming %s', (args, named) => {
    expect(() => runBatches(args)).toThrow(named);
  });
});

const block = (id: string, over: Record<string, string | null> = {}): string => {
  const fields = {
    What: `something is wrong on ${id}`,
    Where: 'the top bar, box 10,20,300,40',
    Rule: 'looks wrong',
    Severity: 'rough',
    Sure: 'high',
    ...over,
  };
  const lines = Object.entries(fields)
    .filter(([, value]) => value !== null)
    .map(([name, value]) => `- ${name}: ${value}`);
  return [`### ${id}`, ...lines, ''].join('\n');
};

const reply = (judged: string[], ...blocks: string[]): string =>
  `${blocks.join('\n')}\nJudged: ${judged.join(', ')}\n`;

function aBatchedPass(tiles: Tile[], size: number, replies: (string | null)[]): string {
  const out = aPass(tiles);
  runBatches(['--out', out, '--size', String(size)]);
  mkdirSync(join(out, 'replies'));
  replies.forEach((text, at) => {
    if (text !== null) writeFileSync(join(out, 'replies', `${at + 1}.md`), text);
  });
  return out;
}

describe('the judges’ replies', () => {
  const tiles = [
    tile('001-desktop-1', { state: 'the market list', route: '/markets' }),
    tile('002-phone-1', { state: 'the door', route: '/door', size: 'phone', width: 390 }),
    tile('003-desktop-1'),
    tile('004-desktop-1', { sameAs: '001-desktop-1' }),
  ];

  it('are taken whole, a reply with no finding too, and listed worst first', () => {
    const out = aBatchedPass(tiles, 2, [
      reply(
        ['001-desktop-1', '002-phone-1'],
        block('001-desktop-1', { Severity: 'small' }),
        block('002-phone-1', { Severity: 'breaks', Sure: 'low' }),
        block('002-phone-1', { Severity: 'breaks', Sure: 'medium', Where: 'a chip, box 0,0,1,1' }),
        block('001-desktop-1'),
      ),
      'Judged: 003-desktop-1',
    ]);
    expect(runCheck(['--out', out])).toEqual({
      code: 0,
      lines: ['4 findings, 3 of 3 pictures judged, 0 refused'],
    });
    const findings = written(out, 'findings.json') as Record<string, unknown>[];
    expect(findings.map((f) => [f.severity, f.sure, f.id])).toEqual([
      ['breaks', 'medium', '002-phone-1'],
      ['breaks', 'low', '002-phone-1'],
      ['rough', 'high', '001-desktop-1'],
      ['small', 'high', '001-desktop-1'],
    ]);
    expect(findings[0]).toEqual({
      id: '002-phone-1',
      state: 'the door',
      size: 'phone',
      route: '/door',
      what: 'something is wrong on 002-phone-1',
      where: 'a chip',
      box: { x: 0, y: 0, width: 1, height: 1 },
      rule: 'looks wrong',
      severity: 'breaks',
      sure: 'medium',
    });
  });

  const answered = ['001-desktop-1', '002-phone-1'];
  const sound = reply(['003-desktop-1'], block('003-desktop-1'));
  const wrong = (over: Record<string, string | null>) =>
    reply(answered, block('001-desktop-1', over));

  it.each([
    ['a missing field', wrong({ Rule: null }), 1, 'the block of 001-desktop-1 has no Rule'],
    [
      'an unknown severity',
      wrong({ Severity: 'awful' }),
      5,
      'Severity is breaks, rough, small, not awful',
    ],
    [
      'an unknown sureness',
      wrong({ Sure: 'certain' }),
      6,
      'Sure is high, medium, low, not certain',
    ],
    [
      'a box past the picture',
      wrong({ Where: 'the top bar, box 1400,20,300,40' }),
      3,
      'box 1400,20,300,40 is not inside its picture of 1440x810',
    ],
    [
      'a box with no width',
      wrong({ Where: 'the top bar, box 10,20,0,40' }),
      3,
      'box 10,20,0,40 is not inside its picture of 1440x810',
    ],
    [
      'no box',
      wrong({ Where: 'the top bar' }),
      3,
      'Where does not end `, box <x>,<y>,<width>,<height>`',
    ],
    [
      'two boxes',
      wrong({ Where: 'two chips, box 2000,20,30,40, box 50,60,70,80' }),
      3,
      'Where takes one box, at its end',
    ],
    [
      'a block for a picture of another batch',
      reply(answered, block('003-desktop-1')),
      1,
      '003-desktop-1 is not a picture of this batch',
    ],
    [
      'a judged picture of another batch',
      reply([...answered, '003-desktop-1']),
      2,
      '003-desktop-1 is not a picture of this batch',
    ],
    [
      'a field given twice',
      wrong({}).replace('- Sure: high', '- Sure: high\n- Sure: low'),
      7,
      'Sure is given twice',
    ],
    [
      'a finding in another shape',
      `The top bar overlaps.\nJudged: ${answered.join(', ')}\n`,
      1,
      'not a line of a block, nor the `Judged:` line: The top bar overlaps.',
    ],
    [
      'words after the Judged line',
      `Judged: ${answered.join(', ')}\nThat is all.\n`,
      2,
      'nothing may follow the `Judged:` line',
    ],
  ])('are refused for %s, naming the batch and the line', (_name, text, line, why) => {
    const out = aBatchedPass(tiles, 2, [text, sound]);
    const outcome = runCheck(['--out', out]);
    expect(outcome.code).toBe(3);
    expect(outcome.lines).toContain(`batch 1, line ${line}: ${why}`);
    expect(outcome.lines).toContain(
      'batch 1: refused, so none of its findings are in findings.json',
    );
    expect(written(out, 'findings.json')).toMatchObject([{ id: '003-desktop-1' }]);
    expect(outcome.lines.at(-1)).toBe('1 finding, 3 of 3 pictures judged, 1 refused');
  });

  it('are told every field at fault in a block, not only the first', () => {
    const text = wrong({ Where: 'the top bar', Severity: 'awful', Sure: 'certain' });
    const out = aBatchedPass(tiles, 2, [text, sound]);
    expect(runCheck(['--out', out]).lines.slice(0, 3)).toEqual([
      'batch 1, line 3: Where does not end `, box <x>,<y>,<width>,<height>`',
      'batch 1, line 5: Severity is breaks, rough, small, not awful',
      'batch 1, line 6: Sure is high, medium, low, not certain',
    ]);
  });

  it('are refused without the Judged line, and its pictures named as not judged', () => {
    const out = aBatchedPass(tiles, 2, [block('001-desktop-1'), sound]);
    expect(runCheck(['--out', out])).toEqual({
      code: 3,
      lines: [
        'batch 1, line 6: the reply ends with no `Judged:` line',
        'batch 1: refused, so none of its findings are in findings.json',
        'batch 1: not judged: 001-desktop-1, 002-phone-1',
        '1 finding, 1 of 3 pictures judged, 1 refused',
      ],
    });
  });

  it('that skip a picture or a whole batch have each one named', () => {
    const out = aBatchedPass(tiles, 2, [reply(['001-desktop-1'], block('001-desktop-1')), null]);
    expect(runCheck(['--out', out])).toEqual({
      code: 3,
      lines: [
        'batch 1: not judged: 002-phone-1',
        'batch 2: no reply at replies/2.md',
        'batch 2: not judged: 003-desktop-1',
        '1 finding, 1 of 3 pictures judged, 0 refused',
      ],
    });
    expect(written(out, 'findings.json')).toMatchObject([{ id: '001-desktop-1' }]);
  });

  it('are not checked without a whole capture and its batches', () => {
    expect(() => runCheck(['--out', aPass(tiles)])).toThrow('has no batches.json');
    const half = aPass(tiles);
    rmSync(join(half, 'manifest.json'));
    expect(() => runCheck(['--out', half])).toThrow('has no manifest.json');
  });
});

describe('the crop that marks a finding', () => {
  const desktop = tile('001-desktop-1');
  const phone = tile('002-phone-1', { size: 'phone', width: 390, height: 844 });
  const mark = (out: string, id: string, box: string, to = join(out, 'crop.png')) =>
    planMark(['--out', out, '--tile', id, '--box', box, '--to', to]);

  it.each([
    [
      'around a small box, 480 wide and high',
      desktop,
      '500,300,100,50',
      { x: 310, y: 85, width: 480, height: 480 },
      { x: 187, y: 212, width: 106, height: 56 },
    ],
    [
      'kept inside the picture at its corner, the outline on the crop',
      desktop,
      '0,0,40,40',
      { x: 0, y: 0, width: 480, height: 480 },
      { x: 0, y: 0, width: 43, height: 43 },
    ],
    [
      'no wider than a phone',
      phone,
      '10,800,300,40',
      { x: 0, y: 364, width: 390, height: 480 },
      { x: 7, y: 433, width: 306, height: 46 },
    ],
    [
      'with 80 pixels round a large box',
      desktop,
      '100,100,1000,600',
      { x: 20, y: 20, width: 1160, height: 760 },
      { x: 77, y: 77, width: 1006, height: 606 },
    ],
    [
      'from a box with spaces after its commas, as a reply may write it',
      desktop,
      '500, 300, 100, 50',
      { x: 310, y: 85, width: 480, height: 480 },
      { x: 187, y: 212, width: 106, height: 56 },
    ],
  ])('is taken %s', (_name, picture, box, crop, outline) => {
    const out = aPass([picture]);
    expect(mark(out, picture.id, box)).toEqual({
      picture: join(out, `${picture.id}.png`),
      crop,
      outline,
      to: join(out, 'crop.png'),
    });
  });

  it('is refused for a box outside the picture, or one it cannot read', () => {
    const out = aPass([desktop]);
    expect(() => mark(out, desktop.id, '1400,20,300,40')).toThrow(
      'box 1400,20,300,40 is not inside its picture of 1440x810',
    );
    expect(() => mark(out, desktop.id, '10,20,300')).toThrow(
      '--box takes <x>,<y>,<width>,<height> in whole pixels, not 10,20,300',
    );
  });

  it('is refused into a repository unless git ignores it there', () => {
    const out = aPass([desktop]);
    const repo = join(out, 'repo');
    mkdirSync(repo);
    execFileSync('git', ['init', '--quiet', repo]);
    writeFileSync(join(repo, '.gitignore'), 'kept-out/\n');
    expect(() => mark(out, desktop.id, '0,0,1,1', join(repo, 'findings', '1.png'))).toThrow(
      'git does not ignore',
    );
    const ignored = join(repo, 'kept-out', '1.png');
    expect(mark(out, desktop.id, '0,0,1,1', ignored).to).toBe(ignored);
  });

  it('is refused over a file that exists, and for a picture the capture does not hold', () => {
    const out = aPass([desktop]);
    expect(() => mark(out, desktop.id, '0,0,1,1', join(out, 'manifest.json'))).toThrow(
      'exists already',
    );
    expect(() => mark(out, '009-phone-1', '0,0,1,1')).toThrow(
      '009-phone-1 is not a picture of this capture',
    );
    expect(() => planMark(['--out', out, '--tile', desktop.id])).toThrow(
      'mark needs --tile <id>, --box <x>,<y>,<width>,<height> and --to <file.png>',
    );
  });
});
