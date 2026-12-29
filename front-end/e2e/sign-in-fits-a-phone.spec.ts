import type { Locator, Page, Route } from '@playwright/test';
import { test, expect, BACKEND_URL, TEST_USER, LoginPage, PasswordResetPage } from './fixtures';
import { seedDraftMarket } from './helpers/seedDraftMarket';

const PHONE = { width: 390, height: 844 };

const PAGES: { name: string; open: (page: Page) => Promise<Locator> }[] = [
  {
    name: 'sign in',
    open: async (page) => {
      const login = new LoginPage(page);
      await login.goto();
      return login.loginForm;
    },
  },
  {
    name: 'create account',
    open: async (page) => {
      const login = new LoginPage(page);
      await login.goto();
      await login.switchToRegister();
      return login.registerForm;
    },
  },
  {
    name: 'sign in with a code',
    open: async (page) => {
      const login = new LoginPage(page);
      await login.goto();
      await login.switchToOtp();
      return login.otpForm;
    },
  },
  {
    name: 'ask for a reset link',
    open: async (page) => {
      const reset = new PasswordResetPage(page);
      await reset.gotoRequest();
      return reset.requestForm;
    },
  },
  {
    name: 'choose a new password',
    open: async (page) => {
      const reset = new PasswordResetPage(page);
      await reset.gotoReset('a-token-from-an-email');
      return reset.resetForm;
    },
  },
  {
    name: 'verify an email address',
    open: async (page) => {
      await page.goto('/verify-email?token=a-token-from-an-email');
      return page.getByTestId('email-verification-error-message');
    },
  },
];

async function expectItFits(page: Page, ready: Locator): Promise<void> {
  await expect(ready).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'the page scrolls sideways on a phone').toBeLessThanOrEqual(0);

  const card = await page.getByTestId('auth-card').boundingBox();
  expect(card, 'the card is drawn').not.toBeNull();
  expect(card!.x, 'the card starts inside the window').toBeGreaterThanOrEqual(0);
  expect(card!.x + card!.width, 'the card ends inside the window').toBeLessThanOrEqual(PHONE.width);
}

for (const { name, open } of PAGES) {
  test(`${name} fits a phone`, async ({ page }) => {
    await page.setViewportSize(PHONE);
    await expectItFits(page, await open(page));
  });
}

test('the page Discord returns to fits a phone', async ({ pageSignedInByTheForm: page }) => {
  await page.setViewportSize(PHONE);
  await page.goto('/discord/connected?error=access_denied&state=a-market.a-nonce');
  await expectItFits(page, page.getByTestId('discord-connected-error'));
});

test.describe('signing in on a phone', () => {
  test.use({
    viewport: PHONE,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
  });

  const widths = (page: Page) =>
    page.evaluate(() => ({
      layout: window.innerWidth,
      page: document.documentElement.scrollWidth,
      zoom: window.visualViewport?.scale ?? 1,
    }));

  async function expectInside(locator: Locator, what: string): Promise<void> {
    const box = await locator.boundingBox();
    expect(box, `${what} is drawn`).not.toBeNull();
    expect(box!.x, `${what} starts inside the window`).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width, `${what} ends inside the window`).toBeLessThanOrEqual(PHONE.width);
  }

  async function holdTheMarkets(page: Page): Promise<() => void> {
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.route(
      (url) => url.pathname.endsWith('/markets'),
      async (route: Route) => {
        if (route.request().resourceType() === 'document') return route.fallback();
        await released;
        await route.fallback();
      },
    );
    return release;
  }

  async function signInHolding(page: Page): Promise<() => void> {
    const release = await holdTheMarkets(page);
    const login = new LoginPage(page);
    await login.login(TEST_USER.email, TEST_USER.password);
    await login.waitForMarkets();
    return release;
  }

  async function expectMarketsFits(page: Page): Promise<void> {
    expect(await widths(page)).toEqual({ layout: 390, page: 390, zoom: 1 });
    await expectInside(page.getByTestId('markets-create-button'), 'New market');
    await expectInside(page.getByTestId('markets-finder'), 'the finder');
  }

  test("lands on Markets, which keeps the phone's width before the answer and after it", async ({
    page,
  }) => {
    const release = await signInHolding(page);
    const count = page.getByTestId('markets-result-count');
    await expect(page.getByTestId('markets-create-button')).toBeVisible();
    await expect(count, 'the count waits for the held answer').toBeHidden();
    expect(await widths(page)).toEqual({ layout: 390, page: 390, zoom: 1 });
    release();

    await expect(count).toBeVisible();
    await expectMarketsFits(page);
  });

  test('a remembered market is drawn inside the window', async ({ page, request }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    try {
      await page.addInitScript((id) => localStorage.setItem('lastMarketId', id), marketId);

      const release = await signInHolding(page);
      const line = page.getByTestId('markets-previously-opened');
      await expect(page.getByTestId('markets-create-button')).toBeVisible();
      await expect(line, 'the line waits for the held answer').toBeHidden();
      release();

      await expect(line).toBeVisible();
      await expectInside(line, 'the remembered market');
      await expectMarketsFits(page);
    } finally {
      const deleted = await request.delete(`${BACKEND_URL}/markets/${marketId}`);
      expect(deleted.ok(), await deleted.text()).toBeTruthy();
    }
  });
});

test('Markets fits a window between a phone and a desk', async ({ authenticatedPage: page }) => {
  await page.goto('/markets');
  for (const { width, height } of [
    { width: 768, height: 1024 },
    { width: 700, height: 900 },
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.getByTestId('markets-result-count')).toBeVisible();
    const window = await page.evaluate(() => document.documentElement.clientWidth);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      `Markets scrolls sideways at ${width}px`,
    ).toBeLessThanOrEqual(window);
    for (const [testid, what] of [
      ['markets-finder', 'the finder'],
      ['markets-create-button', 'New market'],
      ['market-card', 'a market'],
    ]) {
      const box = (await page.getByTestId(testid).first().boundingBox())!;
      expect(box.x, `at ${width}px ${what} keeps a gutter at its left`).toBeGreaterThanOrEqual(16);
      expect(
        box.x + box.width,
        `at ${width}px ${what} keeps a gutter at its right`,
      ).toBeLessThanOrEqual(window - 16);
    }
  }
});
