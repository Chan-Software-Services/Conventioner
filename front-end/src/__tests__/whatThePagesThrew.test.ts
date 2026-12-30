// @vitest-environment node
import { EventEmitter } from 'node:events';
import type { Browser } from '@playwright/test';
import { describe, expect, it } from 'vitest';
import {
  attachWhatThePagesThrew,
  failForWhatThePagesThrew,
  watchTheBrowsersPages,
  type MayThrow,
  type Thrown,
  type ThrownRecord,
} from '../../e2e/helpers/pagesThrew';

class StandInPage extends EventEmitter {
  constructor(private readonly address: string) {
    super();
  }

  url() {
    return this.address;
  }
}

class StandInContext extends EventEmitter {
  private readonly open: StandInPage[] = [];

  pages() {
    return this.open;
  }

  newPage(address = 'http://127.0.0.1:5173/login') {
    const page = new StandInPage(address);
    this.open.push(page);
    this.emit('page', page);
    return page;
  }

  throws(page: StandInPage | null, name: string, message: string, stack = '') {
    this.emit('weberror', { error: () => ({ name, message, stack }), page: () => page });
  }

  prints(page: StandInPage | null, text: string, type = 'error') {
    this.emit('console', { type: () => type, text: () => text, page: () => page });
  }

  fails(path: string, errorText: string, method = 'GET') {
    this.emit('requestfailed', {
      method: () => method,
      url: () => `http://127.0.0.1:5173${path}`,
      failure: () => ({ errorText }),
    });
  }
}

class StandInBrowser extends EventEmitter {
  private readonly open: StandInContext[] = [];

  contexts() {
    return this.open;
  }

  newContext() {
    const context = new StandInContext();
    this.open.push(context);
    this.emit('context', context);
    return context;
  }
}

function watched(address?: string, mayThrow?: MayThrow) {
  const browser = new StandInBrowser();
  const pages = watchTheBrowsersPages(browser as unknown as Browser, mayThrow);
  const context = browser.newContext();
  const page = context.newPage(address);
  return { browser, context, page, pages };
}

const STACK = [
  '    at save (http://127.0.0.1:5173/src/views/LoginView.vue:10:5)',
  '    at submit (http://127.0.0.1:5173/src/views/LoginView.vue:20:3)',
].join('\n');
const FRAMES = [
  'at save (http://127.0.0.1:5173/src/views/LoginView.vue:10:5)',
  'at submit (http://127.0.0.1:5173/src/views/LoginView.vue:20:3)',
];

describe('what a page threw', () => {
  it('keeps an error thrown outside any handler as uncaught', () => {
    const { context, page, pages } = watched();

    context.throws(page, 'TypeError', 'fixture: no name', `TypeError: fixture: no name\n${STACK}`);

    expect(pages.heard().threw).toEqual([
      {
        kind: 'uncaught',
        error: 'TypeError: fixture: no name',
        frames: FRAMES,
        page: '/login',
        times: 1,
      },
    ]);
  });

  it('keeps a printed error with its stack as logged', () => {
    const { context, page, pages } = watched();

    context.prints(page, `TypeError: fixture: no name\n${STACK}`);

    expect(pages.heard().threw).toEqual([
      {
        kind: 'logged',
        error: 'TypeError: fixture: no name',
        frames: FRAMES,
        page: '/login',
        times: 1,
      },
    ]);
  });

  it('keeps words before an error as caught, with the words', () => {
    const { context, page, pages } = watched();

    context.prints(page, `Could not save: TypeError: fixture: no name\n${STACK}`);

    expect(pages.heard().threw).toMatchObject([
      { kind: 'caught', error: 'Could not save: TypeError: fixture: no name', frames: FRAMES },
    ]);
  });

  it('reads a plain Error after words', () => {
    const { context, page, pages } = watched();

    context.prints(page, `The market did not load Error: fixture: plain\n${STACK}`);

    expect(pages.heard().threw).toMatchObject([
      { kind: 'caught', error: 'The market did not load Error: fixture: plain' },
    ]);
  });

  it('reads an error with no stack, alone and after words', () => {
    const { context, page, pages } = watched();
    const failedImport =
      'TypeError: Failed to fetch dynamically imported module: http://127.0.0.1:5173/src/a.vue';

    context.prints(page, failedImport);
    context.prints(page, `The page did not load ${failedImport}`);

    expect(pages.heard().threw).toMatchObject([
      { kind: 'logged', error: failedImport, frames: [] },
      { kind: 'caught', error: `The page did not load ${failedImport}`, frames: [] },
    ]);
  });

  it('keeps a crash of a page, one open before the test included', () => {
    const browser = new StandInBrowser();
    const before = browser.newContext().newPage('http://127.0.0.1:5173/markets');
    const pages = watchTheBrowsersPages(browser as unknown as Browser);
    const after = browser.newContext().newPage('http://127.0.0.1:5173/login');

    before.emit('crash');
    after.emit('crash');

    expect(pages.heard().threw).toMatchObject([
      { kind: 'crash', error: 'the page crashed', frames: [], page: '/markets' },
      { kind: 'crash', error: 'the page crashed', frames: [], page: '/login' },
    ]);
  });

  it('hears a context open before the test', () => {
    const browser = new StandInBrowser();
    const context = browser.newContext();
    const pages = watchTheBrowsersPages(browser as unknown as Browser);

    context.throws(context.newPage(), 'Error', 'fixture: early');

    expect(pages.heard().threw).toMatchObject([{ error: 'Error: fixture: early' }]);
  });

  it('keeps no printed line that holds no error', () => {
    const { context, page, pages } = watched();

    context.prints(
      page,
      'Failed to load resource: the server responded with a status of 500 (Internal Server Error)',
    );
    context.prints(page, 'Refused to connect because it violates the Content Security Policy.');
    context.prints(page, 'fixture: plain words');
    context.prints(page, `TypeError: fixture: only logged\n${STACK}`, 'log');

    expect(pages.heard().threw).toEqual([]);
  });

  it('keeps an error with an empty message under its name', () => {
    const { context, page, pages } = watched();

    context.throws(page, 'RangeError', '');
    context.prints(page, `Error\n${STACK}`);

    expect(pages.heard().threw).toMatchObject([
      { kind: 'uncaught', error: 'RangeError' },
      { kind: 'logged', error: 'Error', frames: FRAMES },
    ]);
  });

  it('keeps a rejection with a plain value by its words', () => {
    const { context, page, pages } = watched();

    context.throws(page, '', 'a plain value');

    expect(pages.heard().threw).toMatchObject([
      { kind: 'uncaught', error: 'a plain value', frames: [] },
    ]);
  });

  it('keeps a throw that has no page', () => {
    const { context, pages } = watched();

    context.throws(null, 'Error', 'fixture: a worker');
    context.prints(null, 'Error: fixture: a worker printed');

    expect(pages.heard().threw).toMatchObject([{ page: '' }, { page: '' }]);
  });

  it('keeps a throw from a page whose address does not parse', () => {
    const { context, page, pages } = watched('not an address');

    context.throws(page, 'Error', 'fixture: lost');

    expect(pages.heard().threw).toMatchObject([{ page: '' }]);
  });

  it.each([
    ['http://127.0.0.1:5173/verify?token=secret#part', '/verify'],
    ['about:blank?token=secret#part', 'about:blank'],
  ])('leaves the query and the fragment of %s out', (address, path) => {
    const { context, page, pages } = watched(address);

    context.throws(page, 'Error', 'fixture: here');

    expect(pages.heard().threw).toMatchObject([{ page: path }]);
  });

  it('cuts an error at 300 characters', () => {
    const { context, page, pages } = watched();
    const long = 'x'.repeat(400);

    context.throws(page, 'Error', long);
    context.prints(page, `Could not save: Error: ${long}`);

    expect(pages.heard().threw.map((thrown) => thrown.error)).toEqual([
      `Error: ${long}`.slice(0, 300),
      `Could not save: Error: ${long}`.slice(0, 300),
    ]);
  });

  it('keeps the first five stack lines', () => {
    const { context, page, pages } = watched();
    const lines = [1, 2, 3, 4, 5, 6, 7].map((n) => `    at step${n} (a.ts:${n}:1)`).join('\n');
    const firstFive = [1, 2, 3, 4, 5].map((n) => `at step${n} (a.ts:${n}:1)`);

    context.throws(page, 'Error', 'fixture: deep', `Error: fixture: deep\n${lines}`);
    context.prints(page, `Error: fixture: deep\n${lines}`);

    expect(pages.heard().threw.map((thrown) => thrown.frames)).toEqual([firstFive, firstFive]);
  });

  it('keeps throws apart that differ in kind, message, first frame or page', () => {
    const { context, page, pages } = watched();
    const otherPage = context.newPage('http://127.0.0.1:5173/markets');

    context.throws(page, 'Error', 'fixture: same', STACK);
    context.prints(page, `Error: fixture: same\n${STACK}`);
    context.throws(page, 'Error', 'fixture: other', STACK);
    context.throws(page, 'Error', 'fixture: same', '    at load (a.ts:1:1)');
    context.throws(otherPage, 'Error', 'fixture: same', STACK);
    context.throws(page, 'Error', 'fixture: same', STACK);

    expect(pages.heard().threw.map((thrown) => thrown.times)).toEqual([2, 1, 1, 1, 1]);
  });

  it('keeps 20 distinct errors of 25', () => {
    const { context, page, pages } = watched();

    for (let n = 0; n < 25; n += 1) context.throws(page, 'Error', `fixture: ${n}`);

    expect(pages.heard().threw).toHaveLength(20);
  });

  it('counts 100 repeats in one entry', () => {
    const { context, page, pages } = watched();

    for (let n = 0; n < 100; n += 1) context.throws(page, 'Error', 'fixture: a loop');

    expect(pages.heard().threw).toMatchObject([{ error: 'Error: fixture: a loop', times: 100 }]);
  });
});

const paths = (count: number) => Array.from({ length: count }, (_, n) => `/api/${n}`);

describe('what stands beside a throw', () => {
  it('keeps a Vue warning of an unhandled error once, and no other warning', () => {
    const { context, page, pages } = watched();
    const unhandled = '[Vue warn]: Unhandled error during execution of watcher getter';

    context.prints(page, unhandled, 'warning');
    context.prints(page, unhandled, 'warning');
    context.prints(page, '[Vue warn]: Missing required prop: "fixture"', 'warning');

    expect(pages.heard().vue).toEqual([unhandled]);
  });

  it('keeps 10 Vue warnings at most', () => {
    const { context, page, pages } = watched();

    for (const path of paths(12)) {
      context.prints(page, `[Vue warn]: Unhandled error during execution of ${path}`, 'warning');
    }

    expect(pages.heard().vue).toHaveLength(10);
  });

  it('keeps a failed request with its method, path and reason', () => {
    const { context, pages } = watched();

    context.fails('/api/markets?token=secret', 'net::ERR_CONNECTION_REFUSED', 'POST');
    context.fails('/api/markets', 'net::ERR_CONNECTION_REFUSED', 'POST');

    expect(pages.heard().network).toEqual(['POST /api/markets net::ERR_CONNECTION_REFUSED']);
  });

  it('keeps an aborted request apart from the other failures', () => {
    const { context, pages } = watched();

    context.fails('/api/markets', 'net::ERR_ABORTED');

    expect(pages.heard()).toMatchObject({ network: [], aborted: ['GET /api/markets'] });
  });

  it('keeps 10 failed and 10 aborted requests at most', () => {
    const { context, pages } = watched();

    for (const path of paths(12)) {
      context.fails(path, 'net::ERR_FAILED');
      context.fails(path, 'net::ERR_ABORTED');
    }

    expect(pages.heard().network).toHaveLength(10);
    expect(pages.heard().aborted).toHaveLength(10);
  });

  it("keeps one change of the host's network past the 10 failed requests", () => {
    const { context, pages } = watched();

    for (const path of paths(10)) context.fails(path, 'net::ERR_FAILED');
    context.fails('/api/first', 'net::ERR_NETWORK_CHANGED');
    context.fails('/api/second', 'net::ERR_NETWORK_CHANGED');

    expect(pages.heard().network).toHaveLength(11);
    expect(pages.heard().network.at(-1)).toBe('GET /api/first net::ERR_NETWORK_CHANGED');
  });
});

async function attachedFor(record: ThrownRecord) {
  const attached: unknown[][] = [];
  await attachWhatThePagesThrew(
    {
      attach: async (...attachment) => {
        attached.push(attachment);
      },
    },
    record,
  );
  return attached;
}

const QUIET: ThrownRecord = { threw: [], vue: [], network: [], aborted: [] };

describe('the attachment', () => {
  it('holds the record as JSON, by body', async () => {
    const record: ThrownRecord = {
      ...QUIET,
      threw: [{ kind: 'uncaught', error: 'Error: fixture: a', frames: [], page: '/', times: 1 }],
    };

    expect(await attachedFor(record)).toEqual([
      ['what the pages threw', { body: JSON.stringify(record), contentType: 'application/json' }],
    ]);
  });

  it('is left off a record with only failed requests', async () => {
    const record = { ...QUIET, network: ['GET /api net::ERR_FAILED'], aborted: ['GET /api'] };

    expect(await attachedFor(record)).toEqual([]);
  });

  it('is left off an empty record', async () => {
    expect(await attachedFor(QUIET)).toEqual([]);
  });
});

describe('what fails the test', () => {
  const failing = (record: ThrownRecord, mayThrow: MayThrow = {}) =>
    expect(() => failForWhatThePagesThrew(record, mayThrow));

  it('is an uncaught error, named with its page and first frame', () => {
    const { context, page, pages } = watched();

    context.throws(page, 'TypeError', 'fixture: no name', `TypeError: fixture: no name\n${STACK}`);

    failing(pages.heard()).toThrow(
      new Error(
        `the pages threw, and no mayThrow allows it:\nuncaught on /login: TypeError: fixture: no name\n    ${FRAMES[0]}`,
      ),
    );
  });

  it('is an error printed bare and a crash', () => {
    const { context, page, pages } = watched();

    context.prints(page, `TypeError: fixture: bare\n${STACK}`);
    page.emit('crash');

    failing(pages.heard()).toThrow(
      /logged on \/login: TypeError: fixture: bare[\s\S]*crash on \/login/,
    );
  });

  it('is not an error printed after words', () => {
    const { context, page, pages } = watched();

    context.prints(page, `Could not save: TypeError: fixture: caught\n${STACK}`);

    failing(pages.heard()).not.toThrow();
  });

  it('names an error that has no page and no frame', () => {
    const { context, pages } = watched();

    context.throws(null, 'Error', 'fixture: a worker');

    failing(pages.heard()).toThrow(/uncaught: Error: fixture: a worker$/);
  });

  it('is nothing on an attempt whose network changed', async () => {
    const { context, page, pages } = watched();

    context.throws(page, 'Error', 'fixture: cut off');
    context.fails('/src/views/LoginView.vue', 'net::ERR_NETWORK_CHANGED');

    failing(pages.heard()).not.toThrow();
    expect(await attachedFor(pages.heard())).toHaveLength(1);
  });

  it.each(['net::ERR_INSUFFICIENT_RESOURCES', 'net::ERR_CONNECTION_REFUSED', 'net::ERR_ABORTED'])(
    'is still the error beside a request that failed with %s',
    (reason) => {
      const { context, page, pages } = watched();

      context.throws(page, 'Error', 'fixture: not excused');
      context.fails('/src/views/LoginView.vue', reason);

      failing(pages.heard()).toThrow('fixture: not excused');
    },
  );

  const MAY_THROW = {
    'the spec aborts the read': /fixture: read/,
    'the spec breaks the save': /fixture: save/g,
  };

  it('is not an error that any entry of mayThrow matches, however often', () => {
    const { context, page, pages } = watched(undefined, MAY_THROW);
    const otherPage = context.newPage('http://127.0.0.1:5173/markets');

    context.throws(page, 'Error', 'fixture: read');
    context.throws(page, 'Error', 'fixture: save');
    context.throws(otherPage, 'Error', 'fixture: save');

    failing(pages.heard(), MAY_THROW).not.toThrow();
    failing(pages.heard(), MAY_THROW).not.toThrow();
  });

  it('is an error that mayThrow does not match, and that one alone', () => {
    const { context, page, pages } = watched(undefined, MAY_THROW);

    context.throws(page, 'Error', 'fixture: read');
    context.throws(page, 'Error', 'fixture: another');

    failing(pages.heard(), MAY_THROW).toThrow(
      new Error(
        'the pages threw, and no mayThrow allows it:\nuncaught on /login: Error: fixture: another',
      ),
    );
  });

  it('is found behind 20 distinct errors that fail nothing', () => {
    const { context, page, pages } = watched(undefined, MAY_THROW);

    for (let n = 0; n < 10; n += 1) {
      context.prints(page, `Could not save: Error: fixture: ${n}`);
      context.throws(page, 'Error', `fixture: read ${n}`);
    }
    context.throws(page, 'Error', 'fixture: first behind');
    context.throws(page, 'Error', 'fixture: second behind');

    expect(pages.heard().threw).toHaveLength(21);
    failing(pages.heard(), MAY_THROW).toThrow('fixture: first behind');
  });

  it('names each error once over the two times a test is failed', () => {
    const { context, page, pages } = watched();
    const alreadyNamed = new Set<Thrown>();
    const fail = () => failForWhatThePagesThrew(pages.heard(), {}, alreadyNamed);

    context.throws(page, 'Error', 'fixture: in the body');
    expect(fail).toThrow('fixture: in the body');
    context.throws(page, 'Error', 'fixture: in the body');
    expect(fail).not.toThrow();
    context.throws(page, 'Error', 'fixture: at the close');

    expect(fail).toThrow(
      new Error(
        'the pages threw, and no mayThrow allows it:\nuncaught on /login: Error: fixture: at the close',
      ),
    );
  });
});

describe('the end of a test', () => {
  it('leaves no listener on the browser, a context or a page', () => {
    const browser = new StandInBrowser();
    const before = browser.newContext();
    const openBefore = before.newPage();
    const pages = watchTheBrowsersPages(browser as unknown as Browser);
    const during = browser.newContext();
    const openDuring = during.newPage();
    const laterInBefore = before.newPage();

    pages.stop();
    const after = browser.newContext();

    for (const emitter of [browser, before, openBefore, during, openDuring, laterInBefore, after]) {
      expect(emitter.eventNames()).toEqual([]);
    }
  });
});
