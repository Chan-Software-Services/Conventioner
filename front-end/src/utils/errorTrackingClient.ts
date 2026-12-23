import {
  BrowserClient,
  Scope,
  dedupeIntegration,
  defaultStackParser,
  linkedErrorsIntegration,
  makeFetchTransport,
  type ErrorEvent,
  type Event,
  type EventHint,
  type Exception,
  type StackFrame,
} from '@sentry/browser';
import type { TrackedItem, TrackedRoute, TrackedViolation } from '@/utils/errorTracking';

export type Transport = NonNullable<ConstructorParameters<typeof BrowserClient>[0]['transport']>;

export interface ErrorTrackingClient {
  send(item: TrackedItem): Promise<void>;
}

const SEND_TIMEOUT_MS = 2000;

export const MESSAGE_LIMIT = 300;

const ADDRESS = /[^\s@/<>"',;]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;

const URL_QUERY = /(\b[a-z][a-z0-9+.-]*:\/\/[^\s?#"'<>]*)[?#][^\s"'<>]*/gi;

export function withoutAddresses(text: string): string {
  return text.replace(URL_QUERY, '$1').replace(ADDRESS, '[address]');
}

function message(text: string | undefined): string | undefined {
  return text === undefined ? undefined : withoutAddresses(text).slice(0, MESSAGE_LIMIT);
}

function routePath(route: TrackedRoute): string | null {
  if (!route.pattern) return null;
  const filled = route.pattern.replace(
    /:(marketId|marketSlug)(?:\([^)]*\))?[?*+]?/g,
    (pattern, name: 'marketId' | 'marketSlug') =>
      route[name] === null ? pattern : encodeURIComponent(withoutAddresses(route[name]!)),
  );
  return filled;
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function violationTitle(violation: TrackedViolation): string {
  const verb = violation.disposition === 'report' ? 'would block' : 'blocked';
  return `Content-Security-Policy ${verb} ${violation.directive} from ${violation.blocked}`;
}

function violationContext(item: TrackedItem & { caughtBy: 'csp' }): Record<string, unknown> | null {
  const { violation } = item;
  const path = routePath(item.route);
  const sourceFile = violation.inPage
    ? path === null
      ? null
      : `${window.location.origin}${path}`
    : violation.sourceFile === null
      ? null
      : withoutAddresses(decoded(violation.sourceFile));
  if (sourceFile === null) return null;
  return {
    source_file: sourceFile,
    ...(violation.line !== null ? { line: violation.line } : {}),
    ...(violation.column !== null ? { column: violation.column } : {}),
  };
}

function allowedFrame(frame: StackFrame): StackFrame {
  return {
    filename: frame.filename === undefined ? undefined : withoutAddresses(frame.filename),
    function: frame.function,
    lineno: frame.lineno,
    colno: frame.colno,
    in_app: frame.in_app,
  };
}

function allowedException(value: Exception): Exception {
  const frames = value.stacktrace?.frames;
  return {
    type: value.type,
    value: message(value.value),
    ...(frames ? { stacktrace: { frames: frames.map(allowedFrame) } } : {}),
  };
}

function definedTags(tags: Record<string, string | null>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(tags).flatMap(([key, value]) =>
      value === null ? [] : [[key, withoutAddresses(value)]],
    ),
  );
}

export function allowedEvent(event: Event, item: TrackedItem): ErrorEvent {
  const path = routePath(item.route);
  const values = item.caughtBy === 'csp' ? undefined : event.exception?.values;
  const context = item.caughtBy === 'csp' ? violationContext(item) : null;
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    level: event.level,
    ...(values ? { exception: { values: values.map(allowedException) } } : {}),
    ...(event.message !== undefined ? { message: message(event.message) } : {}),
    ...(path !== null
      ? { request: { url: `${window.location.origin}${path}` }, transaction: item.route.pattern! }
      : {}),
    tags: definedTags({
      caught_by: item.caughtBy,
      route_name: item.route.name,
      market_id: item.route.marketId,
      market_slug: item.route.marketSlug,
      ...(item.caughtBy === 'csp'
        ? { csp_directive: item.violation.directive, csp_blocked: item.violation.blocked }
        : {}),
    }),
    ...(context !== null ? { contexts: { violation: context } } : {}),
    environment: event.environment,
    ...(event.release ? { release: event.release } : {}),
    ...(event.sdk ? { sdk: { name: event.sdk.name, version: event.sdk.version } } : {}),
  };
}

async function buildCommit(): Promise<string | undefined> {
  try {
    const answer = await fetch('/version.json', { cache: 'no-store' });
    if (!answer.ok) return undefined;
    const { commit } = (await answer.json()) as { commit?: unknown };
    return typeof commit === 'string' && commit ? commit : undefined;
  } catch {
    return undefined;
  }
}

export async function startErrorTrackingClient(
  dsn: string,
  transport: Transport = makeFetchTransport,
): Promise<ErrorTrackingClient> {
  const release = await buildCommit();
  const client = new BrowserClient({
    dsn,
    release,
    environment: import.meta.env.MODE,
    transport,
    stackParser: defaultStackParser,
    integrations: [linkedErrorsIntegration(), dedupeIntegration()],
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    sendClientReports: false,
    beforeBreadcrumb: () => null,
    beforeSend: (event: ErrorEvent, hint: EventHint) =>
      hint.data ? allowedEvent(event, hint.data as TrackedItem) : null,
  });
  const scope = new Scope();
  scope.setClient(client);
  client.init();

  return {
    async send(item) {
      if (item.caughtBy === 'csp') {
        scope.captureMessage(violationTitle(item.violation), 'warning', { data: item });
      } else {
        scope.captureException(item.error, { data: item });
      }
      try {
        await client.flush(SEND_TIMEOUT_MS);
      } catch {}
    },
  };
}
