import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { inTheWindow, PHONE_AND_DESK } from './helpers/phoneWindow';

const [PHONE] = PHONE_AND_DESK;

test.use(PHONE.use);

async function panel(page: Page, css: string): Promise<void> {
  await page.setContent(`<!doctype html><html><head>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      body { margin: 0; }
      #panel { position: fixed; top: 0; right: 0; height: 100px; ${css} }
    </style></head><body><div id="panel"></div></body></html>`);
}

test('a panel still sliding in is read where it comes to rest', async ({ page }) => {
  await panel(page, 'width: 92vw; transform: translateX(100%); transition: transform 0.25s;');
  await page.locator('#panel').evaluate((el) => {
    el.getBoundingClientRect();
    (el as HTMLElement).style.transform = 'translateX(0)';
  });

  await inTheWindow(PHONE).expectInside(page.locator('#panel'), 'the panel');
});

test('a panel resting past the window is still caught', async ({ page }) => {
  await panel(page, 'width: 92vw; transform: translateX(1px);');

  await expect(
    inTheWindow(PHONE).expectInside(page.locator('#panel'), 'the panel'),
  ).rejects.toThrow('the panel ends inside the window');
});
