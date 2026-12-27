import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { APIRequestContext, Locator, Page, TestInfo } from '@playwright/test';

import { expect, test as suiteTest } from './fixtures';
import { keyScreens, pictureName, type KeyScreen, type ScreenSize } from './helpers/keyScreens';
import { pictureDifference } from './helpers/pictureDifference';
import { connectToThePinnedBrowser, DRAWN_ON_LINUX_X64, drawsHere } from './helpers/pinnedBrowser';
import {
  marketPagePath,
  marketScreenPath,
  marketSetupPath,
  vendorPagePath,
} from './helpers/marketScreens';
import { signInFromSaved } from './helpers/savedSignIns';
import {
  KEY_SCREENS_APPLICANT,
  KEY_SCREENS_ORGANIZER,
  seedTheKeyScreens,
  type KeyScreensMarkets,
} from './helpers/seedTheKeyScreens';
import { forgetSignInAttempts, signInOnThePage } from './helpers/vendorSignIn';
import { VendorPage } from './pages/VendorPage';
import { settle } from './helpers/settle';

const test = suiteTest.extend({ connectOptions: connectToThePinnedBrowser });

test.use({
  locale: 'en-CA',
  timezoneId: 'America/Vancouver',
  colorScheme: 'light',
  deviceScaleFactor: 1,
  trace: 'off',
  video: 'off',
  screenshot: 'off',
});
const TWO_PAGE_LOADS_MS = 90_000;
const SEEDING_MS = 60_000;
const THE_PICTURES_MOMENT = new Date('2026-12-01T18:00:00Z');

test.describe.configure({ retries: 0, timeout: TWO_PAGE_LOADS_MS });
test.skip(!drawsHere && !process.env.CI, DRAWN_ON_LINUX_X64);

type Markets = () => Promise<KeyScreensMarkets>;
type Visit = (page: Page, markets: Markets) => Promise<{ address: string; press?: Locator }>;

const signedOut =
  (address: string): Visit =>
  async () => ({ address });

const asTheOrganizer =
  (address: (markets: KeyScreensMarkets) => string): Visit =>
  async (page, markets) => {
    const theirs = await markets();
    await signInFromSaved(page, KEY_SCREENS_ORGANIZER);
    return { address: address(theirs) };
  };

const VISITS: Record<KeyScreen['name'], Visit> = {
  primitives: signedOut('/dev/components/primitives'),
  'sign-in': signedOut('/login'),
  markets: asTheOrganizer(() => '/markets'),
  setup: asTheOrganizer(({ takingApplications }) =>
    marketSetupPath(takingApplications.marketId, 'setup'),
  ),
  applications: asTheOrganizer(({ takingApplications }) =>
    marketScreenPath(takingApplications.marketId, 'applications'),
  ),
  assignments: asTheOrganizer(({ running }) => marketScreenPath(running.marketId, 'assignments')),
  payments: asTheOrganizer(({ running }) => marketScreenPath(running.marketId, 'payments')),
  attendance: asTheOrganizer(({ running }) => marketScreenPath(running.marketId, 'attendance')),
  'market-page': async (_page, markets) => ({
    address: marketPagePath((await markets()).takingApplications.slug),
  }),
  'application-form': async (page, markets) => {
    const { marketId, slug } = (await markets()).takingApplications;
    const vendorPage = new VendorPage(page);
    forgetSignInAttempts();
    await vendorPage.goto(slug);
    await signInOnThePage(vendorPage, marketId, KEY_SCREENS_APPLICANT);
    return { address: vendorPagePath(slug), press: vendorPage.applyButton };
  },
};

let seeded: Promise<KeyScreensMarkets> | undefined;

function seededOnce(request: APIRequestContext, testInfo: TestInfo): Markets {
  return () => {
    if (!seeded) {
      testInfo.setTimeout(testInfo.timeout + SEEDING_MS);
      seeded = seedTheKeyScreens(request);
    }
    return seeded;
  };
}

for (const screen of keyScreens) {
  test(screen.name, async ({ page, request }, testInfo) => {
    await page.clock.setFixedTime(THE_PICTURES_MOMENT);
    const { address, press } = await VISITS[screen.name](page, seededOnce(request, testInfo));
    for (const size of screen.sizes) {
      await page.setViewportSize(size);
      await page.goto(address);
      if (press) await press.click();
      await expect(page.getByTestId(screen.ready).first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);
      await nameEveryStackAlike(page);
      await settle(page);
      const picture = await page.screenshot({
        fullPage: true,
        animations: 'disabled',
        caret: 'hide',
        scale: 'css',
      });
      await compareWithTheKeptPicture(testInfo, screen, size, picture);
    }
  });
}

async function nameEveryStackAlike(page: Page): Promise<void> {
  await page.evaluate(() => {
    const rename = () => {
      const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const text = texts.currentNode;
        if (text.nodeValue?.includes(location.host)) {
          text.nodeValue = text.nodeValue.replaceAll(location.host, 'conventioner.test');
        }
      }
    };
    rename();
    new MutationObserver(rename).observe(document.body, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
}

async function compareWithTheKeptPicture(
  testInfo: TestInfo,
  screen: KeyScreen,
  size: ScreenSize,
  actual: Buffer,
): Promise<void> {
  const file = pictureName(screen, size);
  const kept = join(`${testInfo.file}-snapshots`, file);
  const mayWrite = ['all', 'changed'].includes(testInfo.config.updateSnapshots);
  const keep = () => {
    mkdirSync(dirname(kept), { recursive: true });
    writeFileSync(kept, actual);
  };
  const again = `run scripts/screenshots.sh --update-snapshots --screen ${screen.name}`;

  if (!existsSync(kept)) {
    if (mayWrite) keep();
    else expect.soft(existsSync(kept), `${file} is not kept yet: ${again}.`).toBe(true);
    return;
  }

  const expected = readFileSync(kept);
  const { pixels, box, expectedSize, actualSize, picture } = pictureDifference(expected, actual);
  if (!box) return;
  if (mayWrite) return keep();

  const attachments = { expected, actual, diff: picture };
  for (const [kind, body] of Object.entries(attachments)) {
    await testInfo.attach(file.replace('.png', `-${kind}.png`), {
      body,
      contentType: 'image/png',
    });
  }
  const resized =
    expectedSize.width !== actualSize.width || expectedSize.height !== actualSize.height
      ? ` It is now ${actualSize.width}x${actualSize.height}, ` +
        `it was ${expectedSize.width}x${expectedSize.height}.`
      : '';
  expect
    .soft(
      pixels,
      `${file} changed: ${pixels} pixels differ, between ${box.left},${box.top} and ` +
        `${box.right},${box.bottom}.${resized} If the change is wanted, ${again}.`,
    )
    .toBe(0);
}
