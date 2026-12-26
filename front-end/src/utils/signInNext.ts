import type { LocationQueryValue, RouteLocationRaw } from 'vue-router';

const LOGIN_PATH = '/login';

const UNSAFE_CHARACTER = /[\\\u0000-\u001f\u007f]/;

function isSignInPath(path: string): boolean {
  return path.toLowerCase().replace(/\/$/, '') === LOGIN_PATH;
}

export function safeNext(
  next: LocationQueryValue | LocationQueryValue[] | string | undefined,
): string | null {
  if (typeof next !== 'string') return null;
  if (!next.startsWith('/') || next.startsWith('//')) return null;
  if (UNSAFE_CHARACTER.test(next)) return null;
  let url: URL;
  try {
    url = new URL(next, window.location.origin);
  } catch {
    return null;
  }
  if (url.origin !== window.location.origin) return null;
  if (isSignInPath(url.pathname)) return null;
  return next;
}

export const SIGNED_OUT_EVERYWHERE_MESSAGE = 'You are signed out on every device.';

export function loginAddress(
  fullPath: string | null,
  { ended = false, everywhere = false }: { ended?: boolean; everywhere?: boolean } = {},
): RouteLocationRaw & { path: string; query: Record<string, string> } {
  const query: Record<string, string> = {};
  const next = safeNext(fullPath);
  if (next) query.next = next;
  if (ended) query.ended = '1';
  if (everywhere) query.everywhere = '1';
  return { path: LOGIN_PATH, query };
}
