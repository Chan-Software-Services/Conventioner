import type { Page, TestInfo } from '@playwright/test';
import { test, expect, BACKEND_URL, TEST_USER } from '../fixtures';
import { disabledWithoutLine, sweep } from './contrastSweep';
import { rememberFieldsAtRest, walkByTab, walkTheMenus, windowsFocused } from './focusSweep';
import {
  detectLayout,
  gates,
  minTargetAt,
  misplacedBars,
  PHONE_MAX_WIDTH,
  PINNED_MAX,
  pinnedBottom,
  SPACE_SCALE,
  TYPE_SCALE,
  type Finding,
  type Pinned,
} from './layoutDetectors';
import {
  openScreen,
  PHONE,
  SCREEN_GROUPS,
  SCREENS,
  signIn,
  type Screen,
  type Size,
} from './screens';
import { seedTheScreens, type TheScreensSeed } from './seedTheScreens';
import { settle } from './settle';

export const CHECKS = ['accessibility', 'contrast', 'layout', 'focus'] as const;
export type CheckName = (typeof CHECKS)[number];

export function sizesFor(check: CheckName, s: Screen): Size[] {
  if (check === 'layout') return [...s.sizes];
  const first = s.sizes.slice(0, 1);
  if (check === 'focus' && !s.deskOnly && !first.some((size) => size.width === PHONE.width)) {
    first.push(PHONE);
  }
  return first;
}

export interface Visit {
  size: Size;
  checks: CheckName[];
}

export function visits(s: Screen): Visit[] {
  const out: Visit[] = [];
  for (const check of CHECKS) {
    for (const size of sizesFor(check, s)) {
      let visit = out.find((v) => v.size.width === size.width && v.size.height === size.height);
      if (!visit) out.push((visit = { size, checks: [] }));
      visit.checks.push(check);
    }
  }
  return out;
}

export const BAR_ANCHOR = 'the result';

interface Bars {
  bars: Map<number, Map<string, [number, number]>>;
  pinned: Map<string, Pinned>;
  measured: Map<number, Set<string>>;
}

async function measureBar(page: Page, state: string, record: Bars): Promise<void> {
  const width = page.viewportSize()!.width;
  if (!record.measured.has(width)) record.measured.set(width, new Set());
  record.measured.get(width)!.add(state);
  const bar = page.getByTestId('market-bar');
  if (!(await bar.count())) return;
  const box = await bar.first().boundingBox();
  if (!box) return;
  if (!record.bars.has(width)) record.bars.set(width, new Map());
  record.bars.get(width)!.set(state, [Math.round(box.x), Math.round(box.width)]);
  if (width <= PHONE_MAX_WIDTH) record.pinned.set(state, await page.evaluate(pinnedBottom));
}

async function measureTheRest(
  page: Page,
  seed: TheScreensSeed,
  screens: readonly Screen[],
  record: Bars,
  upTo = Infinity,
): Promise<void> {
  await signIn(page, 'organizer', seed);
  for (const s of screens.filter((x) => x.who === 'organizer')) {
    for (const size of s.sizes.filter((x) => x.width <= upTo)) {
      if (record.measured.get(size.width)?.has(s.name)) continue;
      await page.setViewportSize(size);
      await openScreen(page, s, seed);
      await measureBar(page, s.name, record);
    }
  }
}

const line = (f: Finding) => `${f.kind} ${f.el}: ${f.detail} (box ${f.box.join(', ')})`;

const MAX_LINES = 25;

async function expectLaidOut(
  page: Page,
  state: string,
  testInfo: TestInfo,
  record: Bars,
): Promise<void> {
  const { width, height } = page.viewportSize()!;
  const findings = await page.evaluate(detectLayout, {
    spaceScale: SPACE_SCALE,
    textScale: TYPE_SCALE,
    minTarget: minTargetAt(width),
  });
  await measureBar(page, state, record);

  const failing = findings.filter((f) => gates(f, width));
  const reported = findings.filter((f) => !gates(f, width));
  if (reported.length) {
    await testInfo.attach(`layout report, ${width}x${height}`, {
      body: JSON.stringify(reported, null, 1),
      contentType: 'application/json',
    });
  }
  const lines = failing.map(line);
  expect
    .soft(
      lines.length > MAX_LINES
        ? [...lines.slice(0, MAX_LINES), `... and ${lines.length - MAX_LINES} more`]
        : lines,
      `${state} at ${width}x${height} has layout findings`,
    )
    .toEqual([]);
}

const MIN_TEXT_NODES = 1;

async function expectAA(page: Page, state: string): Promise<void> {
  await settle(page);
  const { failures, checked } = await sweep(page);
  expect
    .soft(
      failures.map((f) => `"${f.text}" ${f.ratio}:1 (needs ${f.needs}) ${f.color} on ${f.ground}`),
      `${state} has text below AA`,
    )
    .toEqual([]);
  expect
    .soft(checked, `${state} rendered almost no text, so its pass means nothing`)
    .toBeGreaterThan(MIN_TEXT_NODES);
}

async function expectDisabledLine(page: Page, state: string): Promise<void> {
  expect
    .soft(await disabledWithoutLine(page), `${state} has a disabled control with no line`)
    .toEqual([]);
}

async function expectFocusShown(page: Page, name: string): Promise<void> {
  const state = `${name}, at ${page.viewportSize()?.width}px`;
  await page.mouse.move(0, 0);
  const stops = await rememberFieldsAtRest(page);
  const { failures, checked } = await walkByTab(page, state);
  if (stops > 0) expect.soft(checked, `${state}: Tab reached nothing`).toBeGreaterThan(0);
  failures.push(...(await walkTheMenus(page, state)));
  failures.push(...(await windowsFocused(page, state)));
  expect.soft(failures).toEqual([]);
}

export function sweepTheScreens(group: keyof typeof SCREEN_GROUPS): void {
  const screens: readonly Screen[] = SCREEN_GROUPS[group];
  const anchor = SCREENS.find((s) => s.name === BAR_ANCHOR);
  if (!anchor) throw new Error(`no screen is named ${BAR_ANCHOR}, the market bar's anchor`);
  const across = screens.includes(anchor) ? screens : [...screens, anchor];
  const record: Bars = { bars: new Map(), pinned: new Map(), measured: new Map() };
  let seed: TheScreensSeed;

  test.describe(`The screen sweeps, ${group}`, () => {
    test.beforeAll(async ({ request }) => {
      test.setTimeout(120_000);
      seed = await seedTheScreens(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    });

    for (const s of screens) {
      const plan = visits(s);
      test(s.name, async ({ page, expectAccessible }, testInfo) => {
        test.setTimeout(60_000 * plan.reduce((n, v) => n + v.checks.length, 0));
        const run: Record<CheckName, () => Promise<void>> = {
          accessibility: () => expectAccessible(s.name, { soft: true }),
          contrast: async () => {
            await expectAA(page, s.name);
            await expectDisabledLine(page, s.name);
          },
          layout: () => expectLaidOut(page, s.name, testInfo, record),
          focus: () => expectFocusShown(page, s.name),
        };
        await signIn(page, s.who, seed);
        for (const { size, checks } of plan) {
          const at = `${size.width}x${size.height}`;
          await page.setViewportSize(size);
          await test.step(`open at ${at}`, () => openScreen(page, s, seed));
          for (const check of checks) await test.step(`${check} at ${at}`, run[check]);
        }
      });
    }

    test('the market bar stands in one place on every market screen', async ({ page }) => {
      test.setTimeout(10 * 60_000);
      await measureTheRest(page, seed, across, record);

      const most = Math.max(0, ...[...record.bars.values()].map((placed) => placed.size));
      expect(
        most,
        'the market bar was measured on two market screens of one size',
      ).toBeGreaterThanOrEqual(2);

      for (const { width, usual, apart } of misplacedBars(record.bars)) {
        expect
          .soft(
            apart,
            `at ${width}px the market bar stands at ${usual} on the other market screens`,
          )
          .toEqual([]);
      }
    });

    test(`on a phone no market screen pins more than ${PINNED_MAX}px of the window`, async ({
      page,
    }) => {
      test.setTimeout(10 * 60_000);
      await measureTheRest(page, seed, across, record, PHONE_MAX_WIDTH);

      expect(
        record.pinned.size,
        'the pinned area was measured on a phone market screen',
      ).toBeGreaterThan(0);
      const over = [...record.pinned]
        .filter(([, p]) => p.bottom > PINNED_MAX)
        .map(([state, p]) => `${state}: ${p.bottom}px, to the bottom of ${p.el}`);
      expect(over, `on a phone a market screen pins at most ${PINNED_MAX}px of the window`).toEqual(
        [],
      );
    });
  });
}
