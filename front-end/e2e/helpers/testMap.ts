import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type {
  APIRequestContext,
  APIResponse,
  Browser,
  BrowserContext,
  CDPSession,
  Page,
  test as playwrightTest,
} from '@playwright/test';

import { stack } from './stack';

type Range = { startOffset: number; endOffset: number; count: number };
type CoveredFunction = { ranges: readonly Range[] };
type Stretch = [number, number];

export function coveredRanges(functions: readonly CoveredFunction[]): Stretch[] {
  const ranges = functions
    .flatMap((f) => f.ranges)
    .sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
  const out: Stretch[] = [];
  const ran = (start: number, end: number, count: number) => {
    if (end <= start || count <= 0) return;
    const last = out[out.length - 1];
    if (last && last[1] >= start) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  };
  const open: Range[] = [];
  let at = 0;
  const close = () => {
    const done = open.pop()!;
    ran(at, done.endOffset, done.count);
    at = Math.max(at, done.endOffset);
  };
  for (const range of ranges) {
    while (open.length && open[open.length - 1]!.endOffset <= range.startOffset) close();
    if (open.length) ran(at, range.startOffset, open[open.length - 1]!.count);
    at = Math.max(at, range.startOffset);
    open.push(range);
  }
  while (open.length) close();
  return out;
}

function union(a: readonly Stretch[], b: readonly Stretch[]): Stretch[] {
  const out: Stretch[] = [];
  for (const [start, end] of [...a, ...b].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && last[1] >= start) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

export function requestKey(method: string, url: string, backendOrigin?: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const path = parsed.pathname;
  if (backendOrigin !== undefined && parsed.origin === backendOrigin) {
    return `${method} /api${path}`;
  }
  if (path.startsWith('/src/')) return path;
  if (path.startsWith('/api/')) return `${method} ${path}`;
  return null;
}

export function recordsFile(dir: string, workerIndex: number): string {
  return join(dir, `records-${workerIndex}.jsonl`);
}

type Recording = { requests: Set<string>; coverage: Map<string, Stretch[]> };
type Between = { start: number; requests: Set<string> };

let recording: Recording | null = null;
let between: Between | null = null;

function counting(): { requests: Set<string> } | null {
  return recording ?? between;
}

export function startBetween(): Between {
  between = { start: Date.now(), requests: new Set() };
  return between;
}

export function endBetween(): Between | null {
  const ended = between;
  between = null;
  return ended;
}

export function startRecording(): Recording {
  recording = { requests: new Set(), coverage: new Map() };
  return recording;
}

export function endRecording(): Recording | null {
  const ended = recording;
  recording = null;
  return ended;
}

const started = new WeakSet<Page>();
const stopped = new WeakSet<Page>();
const attached = new WeakSet<BrowserContext>();
const patched = new WeakSet<Browser>();
let contexts = new Set<BrowserContext>();

const sessions = new WeakMap<Page, CDPSession>();

async function startPage(page: Page) {
  if (started.has(page)) return;
  started.add(page);
  try {
    const session = await page.context().newCDPSession(page);
    await session.send('Profiler.enable');
    await session.send('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
    await session.send('Debugger.enable');
    await session.send('Debugger.setSkipAllPauses', { skip: true });
    sessions.set(page, session);
  } catch {}
  const close = page.close.bind(page);
  page.close = async (options) => {
    await stopPage(page);
    return close(options);
  };
}

async function stopPage(page: Page) {
  const session = sessions.get(page);
  if (!session || stopped.has(page) || page.isClosed()) return;
  stopped.add(page);
  let entries: { url: string; functions: CoveredFunction[] }[];
  try {
    ({ result: entries } = await session.send('Profiler.takePreciseCoverage'));
    await session.send('Profiler.stopPreciseCoverage');
    await session.detach();
  } catch {
    return;
  }
  const into = recording;
  if (!into) return;
  for (const entry of entries) {
    const path = requestKey('GET', entry.url);
    if (!path?.startsWith('/src/')) continue;
    const key = new URL(entry.url).search.includes('type=style') ? `${path}?style` : path;
    into.coverage.set(key, union(into.coverage.get(key) ?? [], coveredRanges(entry.functions)));
  }
}

async function stopContext(context: BrowserContext) {
  await Promise.all(context.pages().map((page) => stopPage(page)));
}

function attach(context: BrowserContext) {
  contexts.add(context);
  if (attached.has(context)) return;
  attached.add(context);
  context.on('request', (request) => {
    const key = requestKey(request.method(), request.url());
    const into = counting();
    if (key && into) into.requests.add(key);
  });
  context.on('page', (page) => void startPage(page));
  for (const page of context.pages()) void startPage(page);
  const close = context.close.bind(context);
  context.close = async (options) => {
    await stopContext(context);
    return close(options);
  };
}

function patchBrowser(browser: Browser) {
  if (patched.has(browser)) return;
  patched.add(browser);
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await newContext(options);
    attach(context);
    return context;
  };
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (options) => {
    const page = await newPage(options);
    attach(page.context());
    await startPage(page);
    return page;
  };
}

type Fetch = APIRequestContext['fetch'];
const wrapped = new WeakSet<object>();
let backEnd: string | undefined;

export function recordApiCalls(context: APIRequestContext, backendOrigin: string): void {
  backEnd = new URL(backendOrigin).origin;
  const prototype = Object.getPrototypeOf(context) as { fetch: Fetch };
  if (wrapped.has(prototype)) return;
  wrapped.add(prototype);
  const fetch = prototype.fetch;
  prototype.fetch = async function (
    this: APIRequestContext,
    urlOrRequest,
    options,
  ): Promise<APIResponse> {
    const into = counting();
    const response = await fetch.call(this, urlOrRequest, options);
    const method =
      options?.method ?? (typeof urlOrRequest === 'string' ? 'GET' : urlOrRequest.method());
    const key = requestKey(method.toUpperCase(), response.url(), backEnd);
    if (key && into) into.requests.add(key);
    return response;
  };
}

type Test = typeof playwrightTest;

function appendBetween(file: string, ended: Between | null) {
  if (!ended?.requests.size) return;
  const line = { between: true, start: ended.start, end: Date.now() };
  appendFileSync(file, `${JSON.stringify({ ...line, requests: [...ended.requests].sort() })}\n`);
}

export function withTheTestMap(base: Test): Test {
  const out = process.env.TEST_MAP_OUT;
  if (!out) return base;
  mkdirSync(out, { recursive: true });
  return base.extend<{ testMapRecording: void }, { testMapBrowser: void; testMapApiCalls: void }>({
    testMapBrowser: [
      async ({ browser }, use) => {
        patchBrowser(browser);
        await use();
      },
      { scope: 'worker', auto: true },
    ],
    testMapApiCalls: [
      async ({ playwright }, use, workerInfo) => {
        const backendOrigin = process.env.BACKEND_URL || stack().backendURL;
        const context = await playwright.request.newContext();
        recordApiCalls(context, backendOrigin);
        await context.dispose();
        startBetween();
        await use();
        appendBetween(recordsFile(out, workerInfo.workerIndex), endBetween());
      },
      { scope: 'worker', auto: true },
    ],
    testMapRecording: [
      async ({}, use, testInfo) => {
        const file = recordsFile(out, testInfo.workerIndex);
        appendBetween(file, endBetween());
        startRecording();
        contexts = new Set();
        const start = Date.now();
        await use();
        await Promise.all([...contexts].map((context) => stopContext(context)));
        const end = Date.now();
        const mine = endRecording()!;
        startBetween();
        appendFileSync(
          file,
          `${JSON.stringify({
            spec: testInfo.titlePath[0],
            title: testInfo.titlePath.slice(1).join(' › '),
            status: testInfo.status,
            retry: testInfo.retry,
            start,
            end,
            requests: [...mine.requests].sort(),
            coverage: Object.fromEntries(mine.coverage),
          })}\n`,
        );
      },
      { auto: true },
    ],
    context: async ({ context }, use) => {
      attach(context);
      await use(context);
      await stopContext(context);
    },
  });
}
