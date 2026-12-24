import type { App } from 'vue';
import type { Router } from 'vue-router';
import type { ErrorTrackingClient, Transport } from '@/utils/errorTrackingClient';

export type CaughtBy = 'vue' | 'onerror' | 'unhandledrejection' | 'csp';

export interface TrackedRoute {
  pattern: string | null;
  name: string | null;
  marketId: string | null;
  marketSlug: string | null;
}

export interface TrackedViolation {
  disposition: 'enforce' | 'report';
  directive: string;
  blocked: string;
  sourceFile: string | null;
  inPage: boolean;
  line: number | null;
  column: number | null;
}

export type TrackedItem =
  | { error: unknown; caughtBy: Exclude<CaughtBy, 'csp'>; route: TrackedRoute }
  | { violation: TrackedViolation; caughtBy: 'csp'; route: TrackedRoute };

export const QUEUE_LIMIT = 10;

export const MAX_EVENTS_PER_PAGE = 20;

const PAGE_CODE_NOT_FETCHED = [
  'Failed to fetch dynamically imported module',
  'Importing a module script failed',
  'error loading dynamically imported module',
  'Unable to preload CSS for',
];

const CROSS_ORIGIN_SCRIPT_ERROR = /^Script error\.?$/;

export interface ErrorTrackingForTests {
  transport?: Transport;
  load?: () => Promise<typeof import('@/utils/errorTrackingClient')>;
}

export interface InstalledErrorTracking {
  flush(): Promise<void>;
  remove(): void;
}

interface Tracker {
  load(): void;
}

let tracker: Tracker | null = null;

function routeOf(router: Router): TrackedRoute {
  const route = router.currentRoute.value;
  const param = (name: string) => {
    const value = route.params[name];
    return typeof value === 'string' ? value : null;
  };
  return {
    pattern: route.matched.at(-1)?.path ?? null,
    name: typeof route.name === 'string' ? route.name : null,
    marketId: param('marketId'),
    marketSlug: param('marketSlug'),
  };
}

const KEYWORD = /^[a-z][a-z-]*$/;

function blockedOrigin(blockedURI: string): string {
  if (!blockedURI) return 'none';
  if (KEYWORD.test(blockedURI)) return blockedURI;
  try {
    const url = new URL(blockedURI);
    if (url.origin !== 'null') return url.origin;
    return url.host ? `${url.protocol}//${url.host}` : url.protocol.slice(0, -1);
  } catch {
    return 'unreadable';
  }
}

function scriptAddress(sourceFile: string): string | null {
  if (!sourceFile) return null;
  try {
    const url = new URL(sourceFile);
    return `${url.protocol}//${url.host}${url.pathname}`;
  } catch {
    return null;
  }
}

function violationOf(event: SecurityPolicyViolationEvent): TrackedViolation {
  const source = scriptAddress(event.sourceFile);
  const page = `${window.location.origin}${window.location.pathname}`;
  const inPage = source === page;
  const position = (value: number) => (Number.isInteger(value) && value > 0 ? value : null);
  return {
    disposition: event.disposition === 'report' ? 'report' : 'enforce',
    directive: KEYWORD.test(event.effectiveDirective) ? event.effectiveDirective : 'unreadable',
    blocked: blockedOrigin(event.blockedURI),
    sourceFile: inPage ? null : source,
    inPage,
    line: position(event.lineNumber),
    column: position(event.columnNumber),
  };
}

function isPageCodeNotFetched(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return PAGE_CODE_NOT_FETCHED.some((words) => message.includes(words));
}

export function installErrorTracking(
  app: App,
  router: Router,
  testing: ErrorTrackingForTests = {},
): InstalledErrorTracking | null {
  const configured = import.meta.env.VITE_SENTRY_DSN?.trim();
  if (!configured) return null;
  const dsn: string = configured;

  let queue: TrackedItem[] = [];
  let accepted = 0;
  let client: ErrorTrackingClient | null = null;
  let loading: Promise<void> | null = null;
  let off = false;
  const sending: Promise<void>[] = [];

  function load(): void {
    if (loading) return;
    const importClient = testing.load ?? (() => import('@/utils/errorTrackingClient'));
    loading = importClient()
      .then((module) => module.startErrorTrackingClient(dsn, testing.transport))
      .then((started) => {
        if (off) return;
        client = started;
        for (const item of queue) sending.push(started.send(item));
        queue = [];
      })
      .catch(() => {
        off = true;
        queue = [];
      });
  }

  function track(error: unknown, caughtBy: Exclude<CaughtBy, 'csp'>): void {
    if (isPageCodeNotFetched(error)) return;
    accept({ error, caughtBy, route: routeOf(router) });
  }

  function accept(item: TrackedItem): void {
    if (off || accepted >= MAX_EVENTS_PER_PAGE) return;
    if (client) {
      accepted += 1;
      sending.push(client.send(item));
      return;
    }
    if (queue.length >= QUEUE_LIMIT) return;
    accepted += 1;
    queue.push(item);
    load();
  }

  const onError = (event: ErrorEvent) => {
    if (!event.error && CROSS_ORIGIN_SCRIPT_ERROR.test(event.message)) return;
    track(event.error ?? event.message, 'onerror');
  };
  const onRejection = (event: PromiseRejectionEvent) => track(event.reason, 'unhandledrejection');
  const violations = new Set<string>();
  const onViolation = (event: SecurityPolicyViolationEvent) => {
    const violation = violationOf(event);
    const key = `${violation.directive} ${violation.blocked}`;
    if (violations.has(key)) return;
    violations.add(key);
    accept({ violation, caughtBy: 'csp', route: routeOf(router) });
  };

  app.config.errorHandler = (error) => {
    console.error(error);
    track(error, 'vue');
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  document.addEventListener('securitypolicyviolation', onViolation);
  tracker = { load };

  return {
    async flush() {
      await loading;
      await Promise.all(sending);
    },
    remove() {
      off = true;
      app.config.errorHandler = undefined;
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
      document.removeEventListener('securitypolicyviolation', onViolation);
      tracker = null;
    },
  };
}

export function loadErrorTrackingAfterFirstPaint(): void {
  if (!import.meta.env.VITE_SENTRY_DSN?.trim() || !tracker) return;
  const { load } = tracker;
  if (
    typeof PerformanceObserver === 'undefined' ||
    !PerformanceObserver.supportedEntryTypes?.includes('paint')
  ) {
    requestAnimationFrame(() => setTimeout(load, 0));
    return;
  }
  const observer = new PerformanceObserver((list) => {
    if (list.getEntriesByName('first-contentful-paint').length === 0) return;
    observer.disconnect();
    setTimeout(load, 0);
  });
  observer.observe({ type: 'paint', buffered: true });
}
