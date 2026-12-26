import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

export interface CaptureOptions {
  out: string;
  only: string | null;
  windows: number;
  scale: number | null;
}

const DEFAULT_WINDOWS = 3;
const SCALE_FROM = 0.5;
const SCALE_TO = 3;

export function parseCapture(args: readonly string[]): CaptureOptions {
  const { values } = parseArgs({
    args: [...args],
    options: {
      out: { type: 'string' },
      only: { type: 'string' },
      windows: { type: 'string' },
      scale: { type: 'string' },
    },
  });
  const { out, only = null } = values;
  if (!out) throw new Error('capture needs --out <dir>, the folder its pictures go in');
  if (only !== null) {
    try {
      new RegExp(only);
    } catch {
      throw new Error(`--only takes a regular expression, not ${only}`);
    }
  }
  const windows = Number(values.windows ?? DEFAULT_WINDOWS);
  if (!Number.isInteger(windows) || windows < 1) {
    throw new Error(`--windows takes a whole number of at least 1, not ${values.windows}`);
  }
  const scale = values.scale === undefined ? null : Number(values.scale);
  if (scale !== null && !(scale >= SCALE_FROM && scale <= SCALE_TO)) {
    throw new Error(
      `--scale takes a number from ${SCALE_FROM} to ${SCALE_TO}, not ${values.scale}`,
    );
  }
  return { out, only, windows, scale };
}

export function outRefusal(out: string): string | null {
  let existing = resolve(out);
  const missing: string[] = [];
  while (!existsSync(existing)) {
    missing.unshift(basename(existing));
    existing = dirname(existing);
  }
  const isFolder = statSync(existing).isDirectory();
  if (!isFolder || (!missing.length && readdirSync(existing).length)) {
    return `--out ${out} is not empty: a capture writes only into an empty folder, so two runs never mix`;
  }
  const folder = realpathSync(existing);
  const git = (...args: string[]) => spawnSync('git', ['-C', folder, ...args]).status;
  const inAWorkTree = git('rev-parse', '--show-toplevel') === 0;
  if (inAWorkTree && git('check-ignore', '--quiet', `${join(folder, ...missing)}/`) !== 0) {
    return `--out ${out} is inside a repository and git does not ignore it: pictures never go in git`;
  }
  return null;
}

export interface PageLook {
  height: number;
  scrollHeight: number;
  startY: number;
  pinned: number;
  underDialog: boolean;
  scrollsInside: boolean;
}

export type BelowReason = 'long' | 'dialog' | 'scrolls inside' | `same as ${string}`;

export interface WindowPlan {
  tops: number[];
  inAll: number;
  why: BelowReason[];
  claims: boolean;
}

const OVERFLOW_IGNORED_PX = 8;

export function planWindows(look: PageLook, limit: number, sameAs: string | null): WindowPlan {
  const step = look.height - look.pinned;
  const pastTheWindow = look.scrollHeight - look.startY - look.height - OVERFLOW_IGNORED_PX;
  const inAll = 1 + Math.max(0, Math.ceil(pastTheWindow / step));
  const reason: BelowReason | null = look.underDialog
    ? 'dialog'
    : sameAs === null
      ? null
      : `same as ${sameAs}`;
  const taken = reason ? 1 : Math.min(limit, inAll);
  const tops = Array.from({ length: taken - 1 }, (_, at) => look.startY + step * (at + 1));
  const why: BelowReason[] = taken < inAll ? [reason ?? 'long'] : [];
  if (look.scrollsInside) why.push('scrolls inside');
  return { tops, inAll, why, claims: tops.length > 0 && look.startY === 0 };
}

export type SizeName = 'desktop' | 'phone';

export interface Tile {
  id: string;
  state: string;
  who: string;
  route: string;
  size: SizeName;
  window: number;
  width: number;
  height: number;
  sha256: string;
  sameAs: string | null;
}

export interface Missed {
  state: string;
  size: SizeName;
  error: string;
}

export interface Below {
  state: string;
  size: SizeName;
  windowsTaken: number;
  windowsInAll: number;
  why: BelowReason;
}

export interface Manifest {
  commit: string;
  dirty: boolean;
  startedAt: string;
  minutes: number;
  only: string | null;
  windows: number;
  scale: number | null;
  tiles: Tile[];
  missed: Missed[];
  below: Below[];
  unreachedRoutes: string[];
  undrawnFiles: string[];
}

export const pictureName = (place: number, size: SizeName, window: number): string =>
  `${String(place).padStart(3, '0')}-${size}-${window}`;

export function captureExit(manifest: Manifest | null): 0 | 1 | 3 {
  if (!manifest) return 1;
  return manifest.missed.length ? 3 : 0;
}

export interface AppRoute {
  path: string;
  redirects: boolean;
}

const LANDINGS_THAT_ONLY_REDIRECT: ReadonlySet<string> = new Set(['/markets/:marketId']);

export function unreachedRoutes(routes: readonly AppRoute[], matched: Iterable<string>): string[] {
  const reached = new Set(matched);
  return routes
    .filter((r) => !r.redirects && !LANDINGS_THAT_ONLY_REDIRECT.has(r.path))
    .filter((r) => !r.path.startsWith('/dev/') && !reached.has(r.path))
    .map((r) => r.path);
}

export function drawnSources(componentFiles: readonly string[]): string[] {
  if (!componentFiles.length) {
    throw new Error(
      'no component names its file: the capture needs the dev server, since a build keeps no __file',
    );
  }
  return componentFiles.map((file) => file.slice(file.lastIndexOf('/src/') + 1));
}

export function undrawnFiles(files: readonly string[], drawn: Iterable<string>): string[] {
  const reached = new Set(drawn);
  return files.filter((file) => !file.startsWith('src/dev/') && !reached.has(file));
}
