import { expect, test, type Locator, type Page } from '@playwright/test';
import { hideDevToolsPanel } from '../e2e/helpers/hideDevToolsPanel';
import { marketPagePath, marketScreenPath } from '../e2e/helpers/marketScreens';
import { loginViaApi } from '../e2e/helpers/seeds';
import { settle } from '../e2e/helpers/settle';
import { recordAgainstTheBaseline } from './measure';
import { ORGANIZER } from './seed';

const NOW = new Date('2026-12-01T18:00:00Z');
const DESKTOP = { width: 1920, height: 1080 };
const PHONE = { width: 390, height: 844 };

interface Shot {
  name: string;
  viewport: { width: number; height: number };
  open: (page: Page) => Promise<void>;
  volatile: (page: Page) => Locator[];
}

async function signInAsTheOrganizer(page: Page): Promise<void> {
  await loginViaApi(page.request, '/api', ORGANIZER.email, ORGANIZER.password);
  await page.addInitScript(
    (email) => localStorage.setItem('user', JSON.stringify(email)),
    ORGANIZER.email,
  );
}

async function nameTheStackAlike(page: Page): Promise<void> {
  await page.evaluate(() => {
    const rename = () => {
      const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const text = texts.currentNode;
        if (!text.nodeValue?.includes(location.host)) continue;
        text.nodeValue = text.nodeValue.replaceAll(location.host, 'conventioner.test');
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

const SHOTS: Shot[] = [
  {
    name: 'sign-in-desktop',
    viewport: DESKTOP,
    open: async (page) => {
      await page.goto('/login');
      await expect(page.getByTestId('login-submit-button')).toBeVisible();
    },
    volatile: () => [],
  },
  {
    name: 'applications-desktop',
    viewport: DESKTOP,
    open: async (page) => {
      await signInAsTheOrganizer(page);
      await page.goto(marketScreenPath(process.env.SCREENSHOT_MARKET_ID!, 'applications'));
      await expect(page.getByTestId('applications-all-tick').first()).toBeVisible();
    },
    volatile: (page) => [page.getByText(/^Updated /)],
  },
  {
    name: 'market-page-phone',
    viewport: PHONE,
    open: async (page) => {
      await page.goto(marketPagePath(process.env.SCREENSHOT_MARKET_SLUG!));
      await expect(page.getByTestId('market-page-call')).toBeVisible();
    },
    volatile: () => [],
  },
];

for (const shot of SHOTS) {
  test.describe(shot.name, () => {
    test.use({ viewport: shot.viewport });

    test(shot.name, async ({ page, browser }, testInfo) => {
      await hideDevToolsPanel(page.context());
      await page.clock.setFixedTime(NOW);
      await shot.open(page);
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);
      if (process.env.SCREENSHOT_CHANGE) {
        await page.addStyleTag({ content: process.env.SCREENSHOT_CHANGE });
      }
      await nameTheStackAlike(page);
      await settle(page);

      const mask = shot.volatile(page);
      await expect.soft(page).toHaveScreenshot(`${shot.name}.png`, { fullPage: true, mask });
      const actual = await page.screenshot({
        fullPage: true,
        mask,
        animations: 'disabled',
        caret: 'hide',
        scale: 'css',
      });
      recordAgainstTheBaseline(shot.name, actual, browser.version(), testInfo);
    });
  });
}
