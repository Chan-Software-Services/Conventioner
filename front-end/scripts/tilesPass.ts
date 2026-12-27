import { spawnSync } from 'node:child_process';
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

export interface CaptureOptions {
  out: string;
  only: string | null;
  windows: number;
  scale: number | null;
}

export const MANIFEST_FILE = 'manifest.json';
const BATCHES_FILE = 'batches.json';
const DEFAULT_WINDOWS = 3;
const DEFAULT_BATCH_SIZE = 40;
const SCALE_FROM = 0.5;
const SCALE_TO = 3;

function countFrom(flag: string, value: string | undefined, fallback: number): number {
  const count = Number(value ?? fallback);
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`--${flag} takes a whole number of at least 1, not ${value}`);
  }
  return count;
}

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
  const windows = countFrom('windows', values.windows, DEFAULT_WINDOWS);
  const scale = values.scale === undefined ? null : Number(values.scale);
  if (scale !== null && !(scale >= SCALE_FROM && scale <= SCALE_TO)) {
    throw new Error(
      `--scale takes a number from ${SCALE_FROM} to ${SCALE_TO}, not ${values.scale}`,
    );
  }
  return { out, only, windows, scale };
}

function deepestExisting(path: string) {
  let existing = resolve(path);
  const missing: string[] = [];
  while (!existsSync(existing)) {
    missing.unshift(basename(existing));
    existing = dirname(existing);
  }
  return { existing, missing };
}

function gitWouldPickUp(folder: string, path: string): boolean {
  const git = (...args: string[]) => spawnSync('git', ['-C', folder, ...args]).status;
  return git('rev-parse', '--show-toplevel') === 0 && git('check-ignore', '--quiet', path) !== 0;
}

export function outRefusal(out: string): string | null {
  const { existing, missing } = deepestExisting(out);
  const isFolder = statSync(existing).isDirectory();
  if (!isFolder || (!missing.length && readdirSync(existing).length)) {
    return `--out ${out} is not an empty folder: a capture writes only into an empty folder, so two runs never mix`;
  }
  const folder = realpathSync(existing);
  if (gitWouldPickUp(folder, `${join(folder, ...missing)}/`)) {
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

export type BelowReason = 'page above' | 'long' | 'dialog' | 'scrolls inside' | `same as ${string}`;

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
  const why: BelowReason[] = look.startY > OVERFLOW_IGNORED_PX ? ['page above'] : [];
  if (taken < inAll) why.push(reason ?? 'long');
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

export interface Outcome {
  code: 0 | 3;
  lines: string[];
}

function readPass(command: string, out: string | undefined) {
  if (!out) throw new Error(`${command} needs --out <dir>, the folder a capture wrote`);
  const folder = resolve(out);
  const file = join(folder, MANIFEST_FILE);
  if (!existsSync(file)) {
    throw new Error(
      `--out ${folder} has no ${MANIFEST_FILE}, so it holds no whole capture: delete it and capture again`,
    );
  }
  return { folder, manifest: JSON.parse(readFileSync(file, 'utf8')) as Manifest };
}

const writeJson = (file: string, value: unknown): void =>
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

const counted = (count: number, noun: string): string =>
  `${count} ${noun}${count === 1 ? '' : 's'}`;

export function runBatches(args: readonly string[]): Outcome {
  const { values } = parseArgs({
    args: [...args],
    options: { out: { type: 'string' }, size: { type: 'string' } },
  });
  const size = countFrom('size', values.size, DEFAULT_BATCH_SIZE);
  const { folder, manifest } = readPass('batches', values.out);
  const ids = manifest.tiles.filter((t) => !t.sameAs).map((t) => t.id);
  if (!ids.length) {
    throw new Error(
      `--out ${folder} holds a capture with no picture, so there is nothing to judge: see missed in its ${MANIFEST_FILE}`,
    );
  }
  const batches = Array.from({ length: Math.ceil(ids.length / size) }, (_, at) =>
    ids.slice(at * size, (at + 1) * size),
  );
  writeJson(join(folder, BATCHES_FILE), batches);
  return {
    code: 0,
    lines: batches.map(
      (batch, at) => `batch ${at + 1} (${counted(batch.length, 'picture')}): ${batch.join(', ')}`,
    ),
  };
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const SEVERITIES = ['breaks', 'rough', 'small'] as const;
const SURENESSES = ['high', 'medium', 'low'] as const;
const FIELDS = ['What', 'Where', 'Rule', 'Severity', 'Sure'] as const;

export interface Finding {
  id: string;
  state: string;
  size: SizeName;
  route: string;
  what: string;
  where: string;
  box: Box;
  rule: string;
  severity: (typeof SEVERITIES)[number];
  sure: (typeof SURENESSES)[number];
}

type Field = (typeof FIELDS)[number];

interface Block {
  id: string;
  line: number;
  fields: Map<Field, { value: string; line: number }>;
}

interface Refusal {
  line: number;
  why: string;
}

const BLOCK_HEADING = /^### (.+)$/;
const FIELD_LINE = new RegExp(`^- (${FIELDS.join('|')}):(.*)$`);
const JUDGED_LINE = /^Judged:(.*)$/;
const WHERE = /^(.+), box (.+)$/;
const ANOTHER_BOX = /\bbox \d+, ?\d/;
const BOX = /^(\d+), ?(\d+), ?(\d+), ?(\d+)$/;

function parseBox(text: string): Box | null {
  const numbers = BOX.exec(text);
  if (!numbers) return null;
  const [x, y, width, height] = numbers.slice(1).map(Number) as [number, number, number, number];
  return { x, y, width, height };
}

const isOneOf = <T extends string>(values: readonly T[], value: string): value is T =>
  (values as readonly string[]).includes(value);

function readBlock(
  block: Block,
  pictures: ReadonlyMap<string, Tile>,
  refuse: (line: number, why: string) => void,
): Finding | null {
  const picture = pictures.get(block.id);
  if (!picture) {
    refuse(block.line, `${block.id} is not a picture of this batch`);
    return null;
  }
  const missing = FIELDS.filter((name) => !block.fields.get(name)?.value);
  if (missing.length) {
    refuse(block.line, `the block of ${block.id} has no ${missing.join(', no ')}`);
    return null;
  }
  const field = (name: Field) => block.fields.get(name)!;
  const severity = field('Severity').value;
  const sure = field('Sure').value;
  const where = WHERE.exec(field('Where').value);
  const what = where?.[1] ?? '';
  const box = where && !ANOTHER_BOX.test(what) ? parseBox(where[2]!) : null;
  const boxFault = ANOTHER_BOX.test(what)
    ? 'Where takes one box, at its end'
    : box
      ? boxRefusal(box, picture)
      : 'Where does not end `, box <x>,<y>,<width>,<height>`';
  if (boxFault) refuse(field('Where').line, boxFault);
  const knownSeverity = isOneOf(SEVERITIES, severity);
  if (!knownSeverity) {
    refuse(field('Severity').line, `Severity is ${SEVERITIES.join(', ')}, not ${severity}`);
  }
  const knownSureness = isOneOf(SURENESSES, sure);
  if (!knownSureness) {
    refuse(field('Sure').line, `Sure is ${SURENESSES.join(', ')}, not ${sure}`);
  }
  if (boxFault || !box || !knownSeverity || !knownSureness) return null;
  return {
    id: picture.id,
    state: picture.state,
    size: picture.size,
    route: picture.route,
    what: field('What').value,
    where: what,
    box,
    rule: field('Rule').value,
    severity,
    sure,
  };
}

function readReply(text: string, pictures: ReadonlyMap<string, Tile>) {
  const findings: Finding[] = [];
  const refusals: Refusal[] = [];
  const judged: string[] = [];
  const refuse = (line: number, why: string) => refusals.push({ line, why });
  let block: Block | null = null;
  let judgedLine = 0;
  const close = () => {
    const finding = block && readBlock(block, pictures, refuse);
    if (finding) findings.push(finding);
    block = null;
  };

  const lines = text.trimEnd().split('\n');
  lines.forEach((raw, at) => {
    const line = raw.trim();
    const number = at + 1;
    if (!line) return;
    const heading = BLOCK_HEADING.exec(line);
    const field = FIELD_LINE.exec(line);
    const judgedIds = JUDGED_LINE.exec(line);
    if (judgedLine) {
      refuse(number, 'nothing may follow the `Judged:` line');
    } else if (heading) {
      close();
      block = { id: heading[1]!.trim(), line: number, fields: new Map() };
    } else if (field && block) {
      const name = field[1] as Field;
      if (block.fields.has(name)) refuse(number, `${name} is given twice`);
      block.fields.set(name, { value: field[2]!.trim(), line: number });
    } else if (judgedIds) {
      close();
      judgedLine = number;
      for (const id of judgedIds[1]!.split(',').map((part) => part.trim())) {
        if (pictures.has(id)) judged.push(id);
        else if (id) refuse(number, `${id} is not a picture of this batch`);
      }
    } else {
      refuse(number, `not a line of a block, nor the \`Judged:\` line: ${line}`);
    }
  });
  close();
  if (!judgedLine) refuse(lines.length, 'the reply ends with no `Judged:` line');
  return { findings, judged, refusals: refusals.sort((a, b) => a.line - b.line) };
}

function boxRefusal(box: Box, picture: { width: number; height: number }): string | null {
  const inside =
    box.width > 0 &&
    box.height > 0 &&
    box.x + box.width <= picture.width &&
    box.y + box.height <= picture.height;
  return inside
    ? null
    : `box ${box.x},${box.y},${box.width},${box.height} is not inside its picture of ${picture.width}x${picture.height}`;
}

const worstFirst = (a: Finding, b: Finding): number =>
  SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
  SURENESSES.indexOf(a.sure) - SURENESSES.indexOf(b.sure) ||
  a.id.localeCompare(b.id, 'en', { numeric: true });

export function runCheck(args: readonly string[]): Outcome {
  const { values } = parseArgs({ args: [...args], options: { out: { type: 'string' } } });
  const { folder, manifest } = readPass('check', values.out);
  const file = join(folder, BATCHES_FILE);
  if (!existsSync(file)) {
    throw new Error(`--out ${folder} has no ${BATCHES_FILE}: run batches first`);
  }
  const batches = JSON.parse(readFileSync(file, 'utf8')) as string[][];
  const tiles = new Map(manifest.tiles.map((t) => [t.id, t]));

  const lines: string[] = [];
  const findings: Finding[] = [];
  let judgedCount = 0;
  let refused = 0;
  for (const [at, batch] of batches.entries()) {
    const number = at + 1;
    const replyFile = join(folder, 'replies', `${number}.md`);
    const judged = new Set<string>();
    if (existsSync(replyFile)) {
      const pictures = new Map(batch.map((id) => [id, tiles.get(id)!]));
      const reply = readReply(readFileSync(replyFile, 'utf8'), pictures);
      for (const id of reply.judged) judged.add(id);
      for (const r of reply.refusals) lines.push(`batch ${number}, line ${r.line}: ${r.why}`);
      if (reply.refusals.length) {
        refused += 1;
        lines.push(`batch ${number}: refused, so none of its findings are in findings.json`);
      } else {
        findings.push(...reply.findings);
      }
    } else {
      lines.push(`batch ${number}: no reply at replies/${number}.md`);
    }
    judgedCount += judged.size;
    const unjudged = batch.filter((id) => !judged.has(id));
    if (unjudged.length) lines.push(`batch ${number}: not judged: ${unjudged.join(', ')}`);
  }
  writeJson(join(folder, 'findings.json'), findings.sort(worstFirst));

  const code = lines.length ? 3 : 0;
  const total = batches.flat().length;
  lines.push(
    `${counted(findings.length, 'finding')}, ${judgedCount} of ${total} pictures judged, ${refused} refused`,
  );
  return { code, lines };
}

const MARK_MARGIN = 80;
const MARK_LEAST_SIDE = 480;
export const OUTLINE_WIDTH = 3;

export interface Mark {
  picture: string;
  crop: Box;
  outline: Box;
  to: string;
}

function cropSide(start: number, length: number, limit: number) {
  const size = Math.min(limit, Math.max(MARK_LEAST_SIDE, length + 2 * MARK_MARGIN));
  const centred = Math.round(start + length / 2 - size / 2);
  return { at: Math.max(0, Math.min(centred, limit - size)), size };
}

function outlineSide(start: number, length: number, crop: { at: number; size: number }) {
  const from = Math.max(0, start - OUTLINE_WIDTH - crop.at);
  const to = Math.min(crop.size, start + length + OUTLINE_WIDTH - crop.at);
  return { from, length: to - from };
}

export function planMark(args: readonly string[]): Mark {
  const { values } = parseArgs({
    args: [...args],
    options: {
      out: { type: 'string' },
      tile: { type: 'string' },
      box: { type: 'string' },
      to: { type: 'string' },
    },
  });
  const { folder, manifest } = readPass('mark', values.out);
  if (!values.tile || !values.box || !values.to) {
    throw new Error('mark needs --tile <id>, --box <x>,<y>,<width>,<height> and --to <file.png>');
  }
  const picture = manifest.tiles.find((t) => t.id === values.tile);
  if (!picture) throw new Error(`${values.tile} is not a picture of this capture`);
  const box = parseBox(values.box);
  if (!box) {
    throw new Error(`--box takes <x>,<y>,<width>,<height> in whole pixels, not ${values.box}`);
  }
  const outside = boxRefusal(box, picture);
  if (outside) throw new Error(outside);
  const to = resolve(values.to);
  if (existsSync(to)) throw new Error(`--to ${to} exists already`);
  const { existing, missing } = deepestExisting(to);
  const folderOfTo = realpathSync(existing);
  if (gitWouldPickUp(folderOfTo, join(folderOfTo, ...missing))) {
    throw new Error(
      `--to ${to} is inside a repository and git does not ignore it: pictures never go in git`,
    );
  }

  const across = cropSide(box.x, box.width, picture.width);
  const down = cropSide(box.y, box.height, picture.height);
  const left = outlineSide(box.x, box.width, across);
  const top = outlineSide(box.y, box.height, down);
  return {
    picture: join(folder, `${picture.id}.png`),
    crop: { x: across.at, y: down.at, width: across.size, height: down.size },
    outline: { x: left.from, y: top.from, width: left.length, height: top.length },
    to,
  };
}
