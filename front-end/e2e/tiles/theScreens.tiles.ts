import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { devices, type Browser, type BrowserContext, type Page } from '@playwright/test';

import {
  drawnSources,
  type AppRoute,
  type CaptureOptions,
  type Manifest,
  MANIFEST_FILE,
  pictureName,
  planWindows,
  type SizeName,
  undrawnFiles,
  unreachedRoutes,
  type WindowPlan,
} from '../../scripts/tilesPass';
import { BACKEND_URL, test, TEST_USER } from '../fixtures';
import { hideDevToolsPanel } from '../helpers/hideDevToolsPanel';
import { pinnedBottom } from '../helpers/layoutDetectors';
import {
  LAPTOP,
  openScreen,
  PHONE,
  SCREENS,
  signIn,
  type Screen,
  type Size,
} from '../helpers/screens';
import { seedTheScreens, type TheScreensSeed } from '../helpers/seedTheScreens';
import { settle } from '../helpers/settle';

const FRONT_END = fileURLToPath(new URL('../..', import.meta.url));
const ACTION_MS = 30_000;
const STATE_MS = 120_000;

const sizeName = (size: Size): SizeName => (size.width === PHONE.width ? 'phone' : 'desktop');
const SCALES: Record<SizeName, number> = { desktop: 0.75, phone: 1 };

const needsItsOwnContext = (s: Screen) => s.who === 'nobody' || s.who === 'applicant';

async function newContext(
  browser: Browser,
  baseURL: string,
  size: Size,
  scale: number | null,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    ...devices['Desktop Chrome'],
    baseURL,
    ignoreHTTPSErrors: true,
    viewport: size,
    deviceScaleFactor: scale ?? SCALES[sizeName(size)],
  });
  context.setDefaultTimeout(ACTION_MS);
  await hideDevToolsPanel(context);
  return context;
}

function lookAtThePage() {
  interface VNode {
    component?: { type?: { __file?: string }; subTree?: VNode };
    children?: unknown;
    suspense?: { activeBranch?: VNode };
  }
  interface App {
    _vnode: VNode;
    __vue_app__: {
      config: {
        globalProperties: {
          $router: {
            currentRoute: { value: { matched: { path: string }[] } };
            getRoutes: () => { path: string; redirect?: unknown }[];
          };
        };
      };
    };
  }
  const files = new Set<string>();
  const walk = (node?: VNode | null) => {
    if (!node || typeof node !== 'object') return;
    if (node.component) {
      if (node.component.type?.__file) files.add(node.component.type.__file);
      walk(node.component.subTree);
    }
    if (node.suspense) walk(node.suspense.activeBranch);
    if (Array.isArray(node.children)) node.children.forEach((child) => walk(child as VNode));
  };
  const app = document.querySelector('#app') as unknown as App;
  walk(app._vnode);
  const router = app.__vue_app__.config.globalProperties.$router;
  const shown = (el: Element) =>
    el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const page = document.scrollingElement!;
  const main = document.querySelector('main');
  return {
    url: location.href,
    route: router.currentRoute.value.matched.at(-1)?.path ?? '',
    routes: router
      .getRoutes()
      .map((r): AppRoute => ({ path: r.path, redirects: Boolean(r.redirect) })),
    files: [...files],
    text: main?.innerText ?? '',
    height: innerHeight,
    scrollHeight: page.scrollHeight,
    startY: Math.round(scrollY),
    underDialog:
      [...document.querySelectorAll('[role="dialog"]')].some(shown) || !!main?.closest('[inert]'),
    scrollsInside: [...document.body.querySelectorAll('*')].some(
      (el) =>
        el.clientHeight > 200 &&
        el.scrollHeight > el.clientHeight + 8 &&
        /auto|scroll/.test(getComputedStyle(el).overflowY) &&
        shown(el) &&
        !el.closest('[inert]'),
    ),
  };
}

const picture = (page: Page) => page.screenshot({ animations: 'disabled' });

interface Visit {
  look: ReturnType<typeof lookAtThePage>;
  plan: WindowPlan;
  pageKey: string;
  pictures: Buffer[];
}

async function visit(
  page: Page,
  s: Screen,
  seed: TheScreensSeed,
  options: CaptureOptions,
  taken: ReadonlyMap<string, string>,
): Promise<Visit> {
  await signIn(page, s.who, seed);
  await openScreen(page, s, seed);
  const look = await page.evaluate(lookAtThePage);
  const pictures = [await picture(page)];
  const pinned = (await page.evaluate(pinnedBottom)).bottom;
  const pageKey = JSON.stringify([look.url, s.who, page.viewportSize(), look.text]);
  const plan = planWindows({ ...look, pinned }, options.windows, taken.get(pageKey) ?? null);
  for (const top of plan.tops) {
    await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), top);
    await settle(page);
    pictures.push(await picture(page));
  }
  return { look, plan, pageKey, pictures };
}

async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`still not captured after ${ms / 1000}s`)), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: FRONT_END, encoding: 'utf8' }).trim();

const componentFiles = () =>
  (readdirSync(join(FRONT_END, 'src'), { recursive: true }) as string[])
    .filter((file) => file.endsWith('.vue'))
    .map((file) => `src/${file}`)
    .sort();

test('the screens', async ({ browser, baseURL, request }) => {
  const options = JSON.parse(process.env.TILES_CAPTURE!) as CaptureOptions;
  const started = Date.now();
  const only = options.only === null ? null : new RegExp(options.only);
  const screens = SCREENS.filter((s) => !only || only.test(s.name));
  if (!screens.length) throw new Error(`--only ${options.only} matches no state's name`);
  const seed = await seedTheScreens(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  ).catch((cause: unknown) => {
    throw new Error(
      `the seed failed, so nothing was captured: is the stack seeded (a team worker: ~/agent-team/bin/team-stack seed; a person in a treehouse worktree: ./scripts/seed_fixture.sh, in the primary checkout: ./scripts/seed_fixture.sh --primary, each from the repository root)? ${cause}`,
    );
  });

  const manifest: Manifest = {
    commit: git('rev-parse', 'HEAD'),
    dirty: git('status', '--porcelain') !== '',
    startedAt: new Date(started).toISOString(),
    minutes: 0,
    only: options.only,
    windows: options.windows,
    scale: options.scale,
    tiles: [],
    missed: [],
    below: [],
    unreachedRoutes: [],
    undrawnFiles: [],
  };
  const visits = screens.flatMap((s) =>
    s.sizes.filter((size) => size.width !== LAPTOP.width).map((size) => ({ s, size })),
  );
  const kept = new Map<string, BrowserContext>();
  const taken = new Map<string, string>();
  const bySha = new Map<string, string>();
  const matched = new Set<string>();
  const drawn = new Set<string>();
  let routes: AppRoute[] = [];

  for (const [at, { s, size }] of visits.entries()) {
    const sizeLabel = sizeName(size);
    const key = `${s.who} ${sizeLabel}`;
    console.log(`[${at + 1}/${visits.length}] ${s.name} (${sizeLabel})`);

    const attempt = async (context: BrowserContext) => {
      const page = await context.newPage();
      const visited = await within(STATE_MS, visit(page, s, seed, options, taken));
      await page.evaluate(() => localStorage.clear());
      await page.close();
      return visited;
    };

    let visited: Visit | null = null;
    for (const retry of [false, true]) {
      const own = retry || needsItsOwnContext(s);
      let context = own ? undefined : kept.get(key);
      try {
        context ??= await newContext(browser, baseURL!, size, options.scale);
        visited = await attempt(context);
        if (own) await context.close();
        else kept.set(key, context);
        break;
      } catch (error) {
        await context?.close();
        kept.delete(key);
        const why = stripVTControlCharacters(String(error)).split('\n')[0]!;
        console.log(`  failed${retry ? ' again' : ''}: ${why}`);
        if (retry) manifest.missed.push({ state: s.name, size: sizeLabel, error: why });
      }
    }
    if (!visited) continue;

    const { look, plan, pageKey, pictures } = visited;
    for (const source of drawnSources(look.files)) drawn.add(source);
    matched.add(look.route);
    routes = look.routes;

    for (const [window, png] of pictures.entries()) {
      const id = pictureName(at + 1, sizeLabel, window + 1);
      const sha256 = createHash('sha256').update(png).digest('hex');
      writeFileSync(join(options.out, `${id}.png`), png);
      manifest.tiles.push({
        id,
        state: s.name,
        who: s.who,
        route: look.route,
        size: sizeLabel,
        window: window + 1,
        width: png.readUInt32BE(16),
        height: png.readUInt32BE(20),
        sha256,
        sameAs: bySha.get(sha256) ?? null,
      });
      if (!bySha.has(sha256)) bySha.set(sha256, id);
    }
    if (plan.claims) taken.set(pageKey, pictureName(at + 1, sizeLabel, 1));
    for (const why of plan.why) {
      manifest.below.push({
        state: s.name,
        size: sizeLabel,
        windowsTaken: pictures.length,
        windowsInAll: plan.inAll,
        why,
      });
    }
  }

  for (const context of kept.values()) await context.close();
  if (!only) {
    manifest.unreachedRoutes = unreachedRoutes(routes, matched);
    manifest.undrawnFiles = undrawnFiles(componentFiles(), drawn);
  }
  manifest.minutes = Math.round((Date.now() - started) / 6_000) / 10;
  writeFileSync(join(options.out, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
});
