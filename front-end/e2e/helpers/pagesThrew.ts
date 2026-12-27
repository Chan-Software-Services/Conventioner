import type {
  Browser,
  BrowserContext,
  ConsoleMessage,
  Page,
  Request,
  TestInfo,
  WebError,
} from '@playwright/test';

export interface Thrown {
  kind: 'uncaught' | 'logged' | 'caught' | 'crash';
  error: string;
  frames: string[];
  page: string;
  times: number;
}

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
const HOSTS_NETWORK_CHANGED = 'ERR_NETWORK_CHANGED';
const VUE_NOTICE = /^\[Vue warn\]: Unhandled error/;
const AN_ERROR_WITH_OR_WITHOUT_ITS_STACK =
  /(?:^|\s)(?:((?:[A-Z]\w*)?(?:Error|Exception)(?:: [\s\S]*?)?)\n((?:\s+at .*(?:\n|$))+)|((?:[A-Z]\w*)?(?:Error|Exception): [\s\S]+)$)/;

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

export function watchTheBrowsersPages(browser: Browser) {
  const threw = new Map<string, Thrown>();
  const vue = new Set<string>();
  const network = new Set<string>();
  const aborted = new Set<string>();
  const stops: (() => void)[] = [];
  let heardTheHostsNetworkChange = false;

  const keep = (one: Omit<Thrown, 'times'>) => {
    const key = JSON.stringify([one.kind, one.error, one.frames[0], one.page]);
    const known = threw.get(key);
    if (known) known.times += 1;
    else if (threw.size < MOST_THROWN) threw.set(key, { ...one, times: 1 });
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
      } else if (why.includes(HOSTS_NETWORK_CHANGED) && !heardTheHostsNetworkChange) {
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
