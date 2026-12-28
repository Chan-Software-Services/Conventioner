import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { detectLayout, gates, minTargetAt, SPACE_SCALE, TYPE_SCALE } from './layoutDetectors';
import { inTheWindow, PHONE_AND_DESK, type PhoneOrDesk } from './phoneWindow';

export const LIBRARY_PATH = '/dev/components';

export function eachWindow(title: string, body: (size: PhoneOrDesk) => void): void {
  for (const size of PHONE_AND_DESK) {
    test.describe(`${title}, ${size.name}`, () => {
      test.use(size.use);
      body(size);
    });
  }
}

export async function openEntry(page: Page, entry?: string): Promise<void> {
  await page.goto(entry ? `${LIBRARY_PATH}/${entry}` : LIBRARY_PATH);
  await expect(page.getByTestId(entry ? `library-entry-${entry}` : 'library-index')).toBeVisible();
}

export async function expectLaidOut(page: Page, size: PhoneOrDesk, what: string): Promise<void> {
  await inTheWindow(size).expectFits(page, what);
  const { width } = page.viewportSize()!;
  const findings = await page.evaluate(detectLayout, {
    spaceScale: SPACE_SCALE,
    textScale: TYPE_SCALE,
    minTarget: minTargetAt(width),
  });
  expect(
    findings.filter((finding) => gates(finding, width)),
    `${what}: the layout detectors' gating findings`,
  ).toEqual([]);
}
