import { randomInt } from 'node:crypto';
import { test, expect, TEST_USER } from './fixtures';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { withUser } from './helpers/withUser';
import { devices, type Page } from '@playwright/test';

/**
 * Why E2E: the session - a real cookie the server signs in, signs out and renews across a worker's tests.
 *
 * The worker signs each account in through the form once per browser string and hands every later
 * test that saved sign-in, renewing it when a test ended it (T905, `helpers/savedSignIns.ts`).
 * What a spec can see of that is the session cookie a context holds, so these tests read it.
 *
 * The tests of a case run in order by one worker and read each other's cookie, so a
 * run of this file is `npx playwright test <this file>`, never `--repeat-each`. It is not in
 * `SERIAL_SPECS`: it touches only its own account and the worker's own saved sign-in.
 */
test.describe.configure({ mode: 'default' });

/** Opens Markets and expects to be signed in on it, then returns the session cookie's value. */
async function signedInOnMarkets(page: Page): Promise<string> {
  await page.goto('/markets');
  await expect(page.getByRole('heading', { name: 'Markets', level: 1 })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/markets');
  return await sessionCookie(page);
}

async function sessionCookie(page: Page): Promise<string> {
  const cookie = (await page.context().cookies()).find((c) => c.name === 'session');
  expect(cookie, 'the context holds a session cookie').toBeDefined();
  return cookie!.value;
}

test.describe('two tests in a row share one sign-in', () => {
  let first = '';

  test('the first signs in', async ({ authenticatedPage: page }) => {
    first = await signedInOnMarkets(page);
  });

  test('the second holds the same session', async ({ authenticatedPage: page }) => {
    expect(first, 'the first test ran in this worker').not.toBe('');
    expect(await signedInOnMarkets(page)).toBe(first);
  });
});

test.describe('a sign-out in one test leaves the next signed in', () => {
  let ended = '';

  test('one test signs out, which ends the saved sign-in', async ({ authenticatedPage: page }) => {
    ended = await signedInOnMarkets(page);
    await page.getByTestId('app-bar-account-button').click();
    await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
    await page.waitForURL(/\/login$/);
  });

  test('the next is signed in on a sign-in of its own', async ({ authenticatedPage: page }) => {
    expect(ended, 'the sign-out ran in this worker').not.toBe('');
    expect(await signedInOnMarkets(page)).not.toBe(ended);
  });
});

test.describe("a phone's browser string gets a sign-in of its own", () => {
  let deskCookie = '';
  let phoneCookie = '';

  test('the desk and the phone hold different sessions', async ({
    authenticatedPage: desk,
    browser,
  }) => {
    deskCookie = await signedInOnMarkets(desk);
    phoneCookie = await withUser(
      browser,
      TEST_USER.email,
      TEST_USER.password,
      signedInOnMarkets,
      devices['Pixel 7'],
    );
    expect(phoneCookie).not.toBe(deskCookie);
  });

  // A key without the browser string still gives the two different cookies above, since the phone's
  // form sign-in overwrites the desk's saved one; only a second round shows the saving was lost.
  test('each keeps its own session when they alternate', async ({
    authenticatedPage: desk,
    browser,
  }) => {
    expect(deskCookie, 'the case before ran in this worker').not.toBe('');
    expect(await signedInOnMarkets(desk)).toBe(deskCookie);
    const phone = await withUser(
      browser,
      TEST_USER.email,
      TEST_USER.password,
      signedInOnMarkets,
      devices['Pixel 7'],
    );
    expect(phone).toBe(phoneCookie);
  });
});

test.describe('two people of one account at once share one sign-in', () => {
  const PERSON = {
    email: `e2e-saved-sign-in-${Date.now()}${randomInt(1000, 10000)}@example.com`,
    password: 'E2eSavedSignIn123!',
  };

  test.beforeAll(() => ensureVerifiedUser(PERSON.email, PERSON.password));

  test('both pages hold one session cookie', async ({ browser }) => {
    const [one, other] = await Promise.all([
      withUser(browser, PERSON.email, PERSON.password, signedInOnMarkets),
      withUser(browser, PERSON.email, PERSON.password, signedInOnMarkets),
    ]);
    expect(one).toBe(other);
  });
});
