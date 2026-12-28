import type { APIRequestContext, Page, Request, Route } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { marketScreenPath, marketSetupPath, oneByOnePath } from './helpers/marketScreens';
import { plantSignInCode } from './helpers/accountSecrets';
import { mongoEval } from './helpers/mongo';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { seedDraftMarket } from './helpers/seedDraftMarket';
import {
  seedApplicationWithStatus,
  seedPhaseMarket,
  transitionMarket,
} from './helpers/seedPhaseMarket';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { ApplicationsAllPage } from './pages/ApplicationsAllPage';
import { LoginPage } from './pages/LoginPage';
import { MarketsPage } from './pages/MarketsPage';
import { MarketSetupPage } from './pages/MarketSetupPage';

const SERVER_FAULT = 'Something went wrong on our side. Try again in a moment.';
const OFFLINE = 'You seem to be offline. Check the connection and try again.';
const SESSION_ENDED = 'Your session has ended. Sign in again.';

type Kind = 'server' | 'offline';
const KINDS: { kind: Kind; says: string }[] = [
  { kind: 'server', says: SERVER_FAULT },
  { kind: 'offline', says: OFFLINE },
];

const isApiCall = (request: Request, method: string) =>
  request.method() === method && ['xhr', 'fetch'].includes(request.resourceType());

function failAs(route: Route, kind: Kind) {
  if (kind === 'offline') return route.abort('internetdisconnected');
  return route.fulfill({
    status: 500,
    contentType: 'application/json',
    body: JSON.stringify({ error: 'Internal server error' }),
  });
}

async function failOnce(page: Page, url: RegExp, kind: Kind, method = 'GET'): Promise<void> {
  let failed = false;
  await page.route(url, async (route) => {
    if (failed || !isApiCall(route.request(), method)) return route.continue();
    failed = true;
    return failAs(route, kind);
  });
}

async function failUntilCleared(page: Page, url: RegExp, kind: Kind): Promise<void> {
  await page.route(url, async (route) => {
    if (!isApiCall(route.request(), 'GET')) return route.continue();
    return failAs(route, kind);
  });
}

async function reviewingMarket(
  request: APIRequestContext,
  status = 'open',
  account: { email: string; password: string } = TEST_USER,
) {
  const { marketId, orgId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    account.email,
    account.password,
    { intakeMode: 'form' },
  );
  await transitionMarket(request, BACKEND_URL, account.email, marketId, 'applications');
  for (const email of ['nadia@ember.test', 'theo@thistle.test', 'ines@loom.test']) {
    seedApplicationWithStatus(marketId, status, email);
  }
  return { marketId, orgId };
}

const openApplications = (marketId: string) =>
  `${marketScreenPath(marketId, 'applications')}?view=all&status=undecided`;

function reads(
  reviewing: string,
  published: string,
): { screen: string; at: string; url: RegExp; name: string; kind: Kind }[] {
  const list = /\/markets\/[^/]+\/applications(\?.*)?$/;
  return [
    {
      screen: 'Markets',
      at: '/markets',
      url: /\/markets(\?.*)?$/,
      name: 'markets',
      kind: 'offline',
    },
    {
      screen: 'Organizations',
      at: '/organizations',
      url: /\/organizations(\?.*)?$/,
      name: 'organizations',
      kind: 'server',
    },
    {
      screen: 'Applications, All',
      at: `${marketScreenPath(reviewing, 'applications')}?view=all`,
      url: list,
      name: 'applications',
      kind: 'server',
    },
    {
      screen: 'Applications, One by one',
      at: oneByOnePath(reviewing),
      url: list,
      name: 'applications',
      kind: 'offline',
    },
    {
      screen: 'Assignments',
      at: marketScreenPath(published, 'assignments'),
      url: /\/markets\/[^/]+\/tables$/,
      name: 'tables',
      kind: 'offline',
    },
    {
      screen: 'Attendance',
      at: marketScreenPath(published, 'attendance'),
      url: /\/markets\/[^/]+\/attendance$/,
      name: 'attendance',
      kind: 'server',
    },
  ];
}

test.describe('a failed read', () => {
  test('says which kind of failure it was, and Try again reads it again', async ({
    authenticatedPage: page,
    request,
  }) => {
    test.setTimeout(90_000);
    const { marketId: reviewing } = await reviewingMarket(request);
    const { marketId: published } = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );

    for (const { screen, at, url, name, kind } of reads(reviewing, published)) {
      await test.step(`${screen}, ${kind}`, async () => {
        await failUntilCleared(page, url, kind);
        await page.goto(at);

        const failed = page.getByTestId(`${name}-read-failed`);
        await expect(failed).toContainText(KINDS.find((each) => each.kind === kind)!.says);
        await expect(page.getByText('Internal server error')).toHaveCount(0);

        await page.unroute(url);
        await page.getByTestId(`${name}-retry`).click();
        await expect(failed).toHaveCount(0);
      });
    }
  });

  test("Attendance's Try again is a thumb's target on a phone", async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedPublishedMarketWithAssignments(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await failOnce(page, /\/markets\/[^/]+\/attendance$/, 'offline');
    await page.goto(marketScreenPath(marketId, 'attendance'));

    const retry = page.getByTestId('attendance-retry');
    await expect(page.getByTestId('attendance-read-failed')).toContainText(OFFLINE);
    const box = await retry.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await retry.click();
    await expect(page.getByTestId('attendance-read-failed')).toHaveCount(0);
    await expect(page.getByTestId('attendance-summary')).toBeVisible();
  });
});

test.describe('a failed write', () => {
  test('a verdict and a selection say which kind of failure it was', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await reviewingMarket(request);
    const all = new ApplicationsAllPage(page);
    const verdict = /\/markets\/[^/]+\/applications\/[^/]+\/review$/;
    const selection = /\/markets\/[^/]+\/applications\/verdicts$/;
    await all.goto(marketId);
    await expect(all.rows).toHaveCount(3);

    for (const { kind, says } of KINDS) {
      await test.step(`a verdict, ${kind}`, async () => {
        await failOnce(page, verdict, kind, 'PUT');
        await all.open('nadia@ember.test');
        await all.drawerButton('approve').click();
        await expect(page.getByTestId('applications-all-verdict-message')).toHaveText(says);
        await page.keyboard.press('Escape');
        await page.unroute(verdict);
      });

      await test.step(`a selection, ${kind}`, async () => {
        await failOnce(page, selection, kind, 'POST');
        await all.tickOf('theo@thistle.test').check();
        await all.decideSelection('approve');
        await page.getByTestId('applications-all-confirm-submit-button').click();
        await expect(page.getByTestId('applications-all-confirm-error')).toHaveText(says);
        await page.getByTestId('applications-all-confirm-cancel-button').click();
        await all.tickOf('theo@thistle.test').uncheck();
        await page.unroute(selection);
      });
    }
    await expect(page.getByText('Internal server error')).toHaveCount(0);
  });

  test('a phase move says which kind of failure it was', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await reviewingMarket(request, 'reviewer_approved');
    const setup = new MarketSetupPage(page);
    const move = /\/markets\/[^/]+\/transition$/;
    await page.goto(`${marketScreenPath(marketId, 'applications')}?view=all`);

    for (const { kind, says } of KINDS) {
      await failOnce(page, move, kind, 'POST');
      await setup.clickTransition('assignment');
      const confirm = page.getByTestId('sweep-confirm-submit-button');
      const error = page.getByTestId('phase-rail-error');
      await confirm.or(error).first().waitFor();
      if (await confirm.isVisible()) await confirm.click();
      await expect(error).toHaveText(says);
      await page.unroute(move);
    }
  });

  test("the plan's save says which kind of failure it was", async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const save = /\/markets\/[^/]+\/plan$/;
    await page.goto(marketSetupPath(marketId));

    for (const [index, { kind, says }] of KINDS.entries()) {
      await failOnce(page, save, kind, 'PUT');
      await page.getByTestId('setup-location-add-button').click();
      await page.getByTestId(`setup-location-name-input-${index}`).fill(`Hall ${index + 1}`);
      await expect(page.getByTestId('market-setup-plan-save-error')).toHaveText(says);
      await page.unroute(save);
    }
  });

  test('Manage organization says which kind of failure it was', async ({
    authenticatedPage: page,
  }) => {
    const invite = /\/organizations\/[^/]+\/invitations$/;
    await page.goto('/organizations');
    await page.getByTestId('organizations-manage-button').first().click();
    await page.getByTestId('manage-org-add-admin-button').click();
    await page.getByTestId('manage-org-add-admin-input').fill('new-admin@example.test');

    for (const { kind, says } of KINDS) {
      await failOnce(page, invite, kind, 'POST');
      await page.getByTestId('manage-org-add-admin-submit').click();
      await expect(page.getByTestId('manage-org-add-admin-error')).toHaveText(says);
      await page.unroute(invite);
    }
  });
});

test.describe('signing in keeps the place', () => {
  const ACCOUNT = {
    email: 'e2e-ends-its-sign-in@example.com',
    password: 'e2eendsitssignin123',
  };

  test.beforeAll(() => {
    ensureVerifiedUser(ACCOUNT.email, ACCOUNT.password);
  });

  const endTheSession = () =>
    mongoEval(`db.users.updateOne({ email: '${ACCOUNT.email}' }, { $unset: { login_id: '' } })`);

  async function onTheReview(page: Page, request: APIRequestContext): Promise<void> {
    await new LoginPage(page).signInToMarkets(ACCOUNT.email, ACCOUNT.password);
    const { marketId } = await reviewingMarket(request, 'open', ACCOUNT);
    await page.goto(openApplications(marketId));
    await expect(new ApplicationsAllPage(page).rows).toHaveCount(3);
  }

  async function openADrawer(page: Page): Promise<string> {
    await new ApplicationsAllPage(page).open('nadia@ember.test');
    const opened = new URL(page.url());
    return opened.pathname + opened.search;
  }

  async function signsInAgainTo(page: Page, place: string): Promise<void> {
    await page.waitForURL(/\/login\?/);
    const url = new URL(page.url());
    expect(url.searchParams.get('next')).toBe(place);
    expect(url.searchParams.get('ended')).toBe('1');
    await expect(page.getByTestId('login-session-ended')).toHaveText(SESSION_ENDED);

    await new LoginPage(page).signIn(ACCOUNT.email, ACCOUNT.password);
    await page.waitForURL((at) => at.pathname + at.search === place);
    await expect(new ApplicationsAllPage(page).rows).toHaveCount(3);
  }

  test('a session that ends mid-review signs in again and returns to the same address', async ({
    page,
    request,
  }) => {
    await onTheReview(page, request);
    const place = await openADrawer(page);

    const verdict = /\/markets\/[^/]+\/applications\/[^/]+\/review$/;
    await page.route(verdict, async (route) => {
      if (isApiCall(route.request(), 'PUT')) endTheSession();
      return route.continue();
    });
    await new ApplicationsAllPage(page).drawerButton('approve').click();

    await signsInAgainTo(page, place);
  });

  test("a session that ends under a read of the page's own signs in again and returns to the same address", async ({
    page,
    request,
  }) => {
    await onTheReview(page, request);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let reached!: () => void;
    const sent = new Promise<void>((resolve) => (reached = resolve));
    await page.route(/\/markets\/[^/]+\/vendor-notes$/, async (route) => {
      if (!isApiCall(route.request(), 'GET')) return route.continue();
      reached();
      await held;
      return route.continue();
    });
    const place = await openADrawer(page);
    await sent;

    endTheSession();
    release();

    await signsInAgainTo(page, place);
  });

  test('a link opened signed out lands where it pointed, signed in by password', async ({
    page,
    request,
  }) => {
    const { marketId } = await reviewingMarket(request, 'open', ACCOUNT);
    const place = openApplications(marketId);
    await page.goto(place);

    await page.waitForURL(/\/login\?/);
    expect(new URL(page.url()).searchParams.get('next')).toBe(place);
    await expect(page.getByTestId('login-session-ended')).toHaveCount(0);
    await new LoginPage(page).signIn(ACCOUNT.email, ACCOUNT.password);

    await page.waitForURL((at) => at.pathname + at.search === place);
    await expect(new ApplicationsAllPage(page).rows).toHaveCount(3);
  });

  test('a link opened signed out lands where it pointed, signed in by code', async ({
    page,
    request,
  }) => {
    const { marketId } = await reviewingMarket(request, 'open', ACCOUNT);
    const place = openApplications(marketId);
    const login = new LoginPage(page);
    await page.goto(place);
    await page.waitForURL(/\/login\?/);

    await page.route('**/request-otp', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ msg: 'A sign-in code has been sent to your email.' }),
      }),
    );
    await login.switchToOtp();
    await login.otpEmailInput.fill(ACCOUNT.email);
    await login.otpSubmitButton.click();
    await expect(login.otpCodeInput).toBeVisible();
    plantSignInCode(ACCOUNT.email, '246810');
    await login.otpCodeInput.fill('246810');
    await login.otpSubmitButton.click();

    await page.waitForURL((at) => at.pathname + at.search === place);
    await expect(new ApplicationsAllPage(page).rows).toHaveCount(3);
  });

  test('a next that is not a path of this app lands on Markets', async ({ page }) => {
    await page.goto('/login?next=%2F%2Fevil.example%2Fmarkets');
    await new LoginPage(page).signIn(ACCOUNT.email, ACCOUNT.password);

    await new LoginPage(page).waitForMarkets();
    expect(new URL(page.url()).host).not.toBe('evil.example');
  });
});

test.describe('a page that could not be opened', () => {
  test('says the connection, and Try again opens it', async ({ authenticatedPage: page }) => {
    await new MarketsPage(page).goto();
    await expect(page.getByTestId('markets-read-failed')).toHaveCount(0);
    const code = /\/src\/views\/OrganizationsView\.vue/;
    await page.route(code, (route) => route.abort('internetdisconnected'));
    await page.context().setOffline(true);

    await page.getByRole('link', { name: 'Organizations' }).click();

    await expect(page.getByTestId('page-read-failed')).toContainText(OFFLINE);
    await expect(page).toHaveURL(/\/markets$/);

    await page.context().setOffline(false);
    await page.unroute(code);
    await page.getByTestId('page-retry').click();
    await page.waitForURL(/\/organizations$/);
    await expect(page.getByTestId('page-read-failed')).toHaveCount(0);
  });

  test('says the page could not be opened when its code is gone, as after a deploy', async ({
    authenticatedPage: page,
  }) => {
    await new MarketsPage(page).goto();
    await expect(page.getByTestId('markets-read-failed')).toHaveCount(0);
    const code = /\/src\/views\/OrganizationsView\.vue/;
    await page.route(code, (route) => route.fulfill({ status: 404, body: '' }));

    await page.getByRole('link', { name: 'Organizations' }).click();

    await expect(page.getByTestId('page-read-failed')).toContainText(
      'The page could not be opened. Try again to load it.',
    );
    await page.unroute(code);
    await page.getByTestId('page-retry').click();
    await page.waitForURL(/\/organizations$/);
    await expect(page.getByTestId('page-read-failed')).toHaveCount(0);
  });
});

test.describe("the shell's session probe", () => {
  for (const { kind } of KINDS) {
    test(`keeps the organizer on the page when it fails as ${kind}`, async ({
      pageSignedInByTheForm: page,
    }) => {
      await failOnce(page, /\/check-session$/, kind);
      await page.goto('/markets');
      await page.waitForLoadState('networkidle');

      await expect(page.getByTestId('app-bar-account-button')).toHaveText(TEST_USER.email);
      await expect(page).toHaveURL(/\/markets$/);
      expect(await page.evaluate(() => localStorage.getItem('user'))).toContain(TEST_USER.email);
    });
  }
});

test.describe('a session is its cookie', () => {
  test('a request without the cookie is not signed in', async ({ pageSignedInByTheForm: page }) => {
    await page.goto('/api/check-session');
    const context = page.context();
    expect((await page.request.get('/api/check-session')).status()).toBe(200);

    await context.clearCookies();
    expect(await context.cookies()).toEqual([]);

    expect((await page.request.get('/api/check-session')).status()).toBe(401);
    const fromThePage = await page.evaluate(async () => {
      const answer = await fetch('/api/check-session', { credentials: 'include' });
      return answer.status;
    });
    expect(fromThePage).toBe(401);
  });
});
