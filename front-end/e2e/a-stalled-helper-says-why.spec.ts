import { test, expect, TEST_USER, LoginPage } from './fixtures';
import { MarketsPage } from './pages/MarketsPage';
import { requestsWhile } from './helpers/peopleAtScale';
import { withUser } from './helpers/withUser';

const THE_MARKETS_READ = /\/api\/markets$/;

test('a withUser page that fails attaches what its browser said, naming a failed request', async ({
  browser,
}, testInfo) => {
  const failed = withUser(browser, TEST_USER.email, TEST_USER.password, async (page) => {
    await page.route(THE_MARKETS_READ, (route) => route.abort());
    await page.goto('/markets');
    await expect(page.getByTestId('market-card-name')).toBeVisible({ timeout: 2_000 });
  });
  await expect(failed).rejects.toThrow();

  const said = testInfo.attachments.filter((a) => a.name === 'what the browser said');
  expect(said).toHaveLength(1);
  const words = said[0].body!.toString();
  expect(words).toContain(`withUser(${TEST_USER.email})`);
  expect(words).toMatch(/requestfailed: GET \S+\/api\/markets net::ERR_FAILED/);
});

test('the wait for quiet fails naming each API request still open, and its age', async ({
  authenticatedPage: page,
}) => {
  await page.route(THE_MARKETS_READ, () => {});
  const stalled = requestsWhile(
    page,
    {},
    async () => {
      await page.goto('/markets');
    },
    { within: 2_000 },
  );
  await expect(stalled).rejects.toThrow(/still open: (?:.+; )?GET \/api\/markets for \d+ms/);
});

test('a sign-in to Markets that never lands fails on the landing, not on the wait for its reads', async ({
  page,
}) => {
  const signIn = new LoginPage(page).signInToMarkets(
    'fixture-never-lands@example.com',
    'fixture-wrong-password',
  );
  await expect(signIn).rejects.toThrow(/page\.waitForURL: Timeout/);
});

const THE_ORGANIZATIONS_READ = /\/api\/organizations$/;

test('the wait for quiet ends across a reload, though the old page dropped its reads', async ({
  authenticatedPage: page,
}) => {
  await new MarketsPage(page).goto();
  let heldOne = false;
  let isOut!: () => void;
  const out = new Promise<void>((resolve) => (isOut = resolve));
  await page.route(THE_MARKETS_READ, async (route) => {
    if (heldOne) return route.continue();
    heldOne = true;
    isOut();
  });
  const made = await requestsWhile(page, {}, async () => {
    await page.evaluate(() => void fetch('/api/markets'));
    await out;
    await page.reload();
  });
  expect(made.filter((read) => read === 'GET /api/markets')).toHaveLength(2);
});

test("the wait for quiet still waits for the new page's reads after a reload", async ({
  authenticatedPage: page,
}) => {
  await new MarketsPage(page).goto();
  let reloaded = false;
  let answered = 0;
  await page.route(THE_ORGANIZATIONS_READ, async (route) => {
    if (reloaded) await new Promise((resolve) => setTimeout(resolve, 2_000));
    await route.continue();
  });
  page.on('requestfinished', (request) => {
    if (reloaded && THE_ORGANIZATIONS_READ.test(request.url())) answered = Date.now();
  });
  await requestsWhile(page, {}, async () => {
    reloaded = true;
    await page.reload();
  });
  const quietAt = Date.now();
  expect(answered, "the new page's organizations read was answered").toBeGreaterThan(0);
  expect(quietAt - answered).toBeGreaterThanOrEqual(700);
  await page.unrouteAll({ behavior: 'wait' });
});
