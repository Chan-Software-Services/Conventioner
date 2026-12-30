import type {
  Browser,
  BrowserContext,
  ConsoleMessage,
  Page,
  Request,
  TestInfo,
  WebError,
} from '@playwright/test';
import { saidTheNetworkChanged } from './browserSaid';

export interface Thrown {
  kind: 'uncaught' | 'logged' | 'caught' | 'crash';
  error: string;
  frames: string[];
  page: string;
  times: number;
}

export type MayThrow = Record<string, RegExp>;

export interface ThrownRecord {
  threw: Thrown[];
  vue: string[];
  network: string[];
  aborted: string[];
}

const MOST_THROWN = 20;
const MOST_BESIDE = 10;
const MOST_FRAMES = 5;
const TEXT_LIMIT = 300;
const VUE_NOTICE = /^\[Vue warn\]: Unhandled error/;
const AN_ERROR_WITH_OR_WITHOUT_ITS_STACK =
  /(?:^|\s)(?:((?:[A-Z]\w*)?(?:Error|Exception)(?:: [\s\S]*?)?)\n((?:\s+at .*(?:\n|$))+)|((?:[A-Z]\w*)?(?:Error|Exception): [\s\S]+)$)/;

const failsTheTest = ({ kind, error }: Pick<Thrown, 'kind' | 'error'>, mayThrow: MayThrow) =>
  kind !== 'caught' && Object.values(mayThrow).every((pattern) => error.search(pattern) === -1);

function pathOf(address: string | undefined): string {
  try {
    const { protocol, pathname } = new URL(address ?? '');
    return protocol.startsWith('http') ? pathname : address!.split(/[?#]/)[0]!.slice(0, 100);
  } catch {
    return '';
  }
}

const framesOf = (stack: string) =>
  stack
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('at '))
    .slice(0, MOST_FRAMES);

function readPrinted(text: string): Pick<Thrown, 'kind' | 'error' | 'frames'> | null {
  const found = AN_ERROR_WITH_OR_WITHOUT_ITS_STACK.exec(text);
  if (!found) return null;
  const error = (found[1] ?? found[3])!;
  const start = found.index + found[0].indexOf(error);
  return {
    kind: start === 0 ? 'logged' : 'caught',
    error: text.slice(0, start + error.length).slice(0, TEXT_LIMIT),
    frames: framesOf(found[2] ?? ''),
  };
}

export function watchTheBrowsersPages(browser: Browser, mayThrow: MayThrow = {}) {
  const threw = new Map<string, Thrown>();
  const vue = new Set<string>();
  const network = new Set<string>();
  const aborted = new Set<string>();
  const stops: (() => void)[] = [];
  let heardTheHostsNetworkChange = false;
  let keptOneThatFails = false;

  const keep = (one: Omit<Thrown, 'times'>) => {
    const key = JSON.stringify([one.kind, one.error, one.frames[0], one.page]);
    const known = threw.get(key);
    if (known) {
      known.times += 1;
      return;
    }
    const fails = failsTheTest(one, mayThrow);
    if (threw.size < MOST_THROWN || (fails && !keptOneThatFails)) {
      threw.set(key, { ...one, times: 1 });
      keptOneThatFails ||= fails;
    }
  };
  const keepBeside = (kept: Set<string>, words: string) => {
    if (kept.size < MOST_BESIDE) kept.add(words);
  };

  const watchPage = (page: Page) => {
    const onCrash = () =>
      keep({ kind: 'crash', error: 'the page crashed', frames: [], page: pathOf(page.url()) });
    page.on('crash', onCrash);
    stops.push(() => page.off('crash', onCrash));
  };

  const watchContext = (context: BrowserContext) => {
    const onError = (event: WebError) => {
      const error = event.error();
      keep({
        kind: 'uncaught',
        error: [error.name, error.message].filter(Boolean).join(': ').slice(0, TEXT_LIMIT),
        frames: framesOf(error.stack ?? ''),
        page: pathOf(event.page()?.url()),
      });
    };
    const onConsole = (message: ConsoleMessage) => {
      if (message.type() === 'warning' && VUE_NOTICE.test(message.text())) {
        keepBeside(vue, message.text().slice(0, TEXT_LIMIT));
      }
      if (message.type() !== 'error') return;
      const printed = readPrinted(message.text());
      if (printed) keep({ ...printed, page: pathOf(message.page()?.url()) });
    };
    const onFailed = (request: Request) => {
      const why = request.failure()?.errorText ?? '';
      const asked = `${request.method()} ${pathOf(request.url())}`;
      if (why.includes('ERR_ABORTED')) {
        keepBeside(aborted, asked);
      } else if (saidTheNetworkChanged([why]) && !heardTheHostsNetworkChange) {
        heardTheHostsNetworkChange = true;
        network.add(`${asked} ${why}`);
      } else {
        keepBeside(network, `${asked} ${why}`);
      }
    };
    context.on('weberror', onError);
    context.on('console', onConsole);
    context.on('requestfailed', onFailed);
    context.on('page', watchPage);
    context.pages().forEach(watchPage);
    stops.push(() => {
      context.off('weberror', onError);
      context.off('console', onConsole);
      context.off('requestfailed', onFailed);
      context.off('page', watchPage);
    });
  };

  browser.contexts().forEach(watchContext);
  browser.on('context', watchContext);

  return {
    heard: (): ThrownRecord => ({
      threw: [...threw.values()],
      vue: [...vue],
      network: [...network],
      aborted: [...aborted],
    }),
    stop: () => {
      browser.off('context', watchContext);
      stops.forEach((stop) => stop());
    },
  };
}

export async function attachWhatThePagesThrew(
  testInfo: Pick<TestInfo, 'attach'>,
  record: ThrownRecord,
): Promise<void> {
  if (record.threw.length === 0) return;
  await testInfo.attach('what the pages threw', {
    body: JSON.stringify(record),
    contentType: 'application/json',
  });
}

const named = ({ kind, error, page, frames }: Thrown) =>
  [
    `${kind}${page && ` on ${page}`}: ${error}`,
    ...frames.slice(0, 1).map((frame) => `    ${frame}`),
  ].join('\n');

export function failureForWhatThePagesThrew(
  record: ThrownRecord,
  mayThrow: MayThrow,
  alreadyNamed: Set<Thrown>,
): Error | undefined {
  if (saidTheNetworkChanged(record.network)) return;
  const failing = record.threw.filter(
    (one) => !alreadyNamed.has(one) && failsTheTest(one, mayThrow),
  );
  if (failing.length === 0) return;
  failing.forEach((one) => alreadyNamed.add(one));
  return new Error(
    ['the pages threw, and no mayThrow allows it:', ...failing.map(named)].join('\n'),
  );
}

export function failForWhatThePagesThrew(
  record: ThrownRecord,
  mayThrow: MayThrow,
  alreadyNamed = new Set<Thrown>(),
): void {
  const failure = failureForWhatThePagesThrew(record, mayThrow, alreadyNamed);
  if (failure) throw failure;
}
