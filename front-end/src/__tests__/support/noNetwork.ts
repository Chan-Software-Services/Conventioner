import { afterAll, afterEach, beforeEach, expect } from 'vitest';

export interface SentRequest {
  request: string;
  test?: string;
}

let sent: SentRequest[] = [];
let running: string | undefined;

function refuse(method: string, url: unknown): Error {
  const request = `${method.toUpperCase()} ${String(url)}`;
  sent.push(running === undefined ? { request } : { request, test: running });
  return new Error(`a unit test sent ${request}: stub it`);
}

function refuseFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const isRequest = typeof input === 'object' && 'url' in input;
  const method = init?.method ?? (isRequest ? input.method : 'GET');
  return Promise.reject(refuse(method, isRequest ? input.url : input));
}

export function refuseRequests(): void {
  if (typeof window === 'undefined') return;
  const opened = new WeakMap<XMLHttpRequest, [string, string | URL]>();
  const xhr = window.XMLHttpRequest.prototype;
  const open = xhr.open as (this: XMLHttpRequest, ...args: unknown[]) => void;
  xhr.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: unknown[]
  ) {
    opened.set(this, [method, url]);
    open.call(this, method, url, ...rest);
  } as XMLHttpRequest['open'];
  xhr.send = function (this: XMLHttpRequest) {
    const [method, url] = opened.get(this) ?? ['GET', '(unopened)'];
    throw refuse(method, url);
  };
  window.fetch = refuseFetch;
  globalThis.fetch = refuseFetch;

  beforeEach(() => {
    running = expect.getState().currentTestName;
  });
  afterEach(() => {
    running = undefined;
    failOnSentRequests();
  });
  afterAll(failOnSentRequests);
}

export function takeSentRequests(): SentRequest[] {
  const taken = sent;
  sent = [];
  return taken;
}

export function failOnSentRequests(): void {
  const taken = takeSentRequests();
  if (!taken.length) return;
  const named = taken
    .map(({ request, test }) => `${request} (${test ? `in "${test}"` : 'outside any test'})`)
    .join(', ');
  throw new Error(
    `A unit test makes no network call, but these requests were sent: ${named}: stub them.`,
  );
}
