import { test, type BrowserContext, type Page } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { annotateANetworkChange, attachWhatTheBrowserSaid, watchTheBrowser } from './browserSaid';
import { hideDevToolsPanel } from './hideDevToolsPanel';

/**
 * The worker's saved sign-ins: each account the worker has signed in through the form, per browser
 * string, as the storage state that form left (T905).
 *
 * A Playwright worker is one process, so this state is per worker; it is in memory only, so no run
 * reads another run's sign-ins, nothing needs cleaning, and a worker restarted after a failure
 * starts with none. `e2e-patterns.md` (Fixtures) says how a spec chooses between this and the form.
 */
type SavedState = Awaited<ReturnType<BrowserContext['storageState']>>;

const saved = new Map<string, SavedState>();
const inFlight = new Map<string, Promise<SavedState>>();

/** The sign-in's key: the address lowercased and the browser string, since a sign-in is held to it (ADR 0030). */
function keyOf(email: string, userAgent: string): string {
  return `${email.toLowerCase()}\n${userAgent}`;
}

/** Whether the page's context holds a live sign-in: one `check-session`, which no route or request count of a test sees. */
async function isAlive(page: Page): Promise<{ alive: boolean; status: number }> {
  const response = await page.request.get('/api/check-session');
  return { alive: response.status() === 200, status: response.status() };
}

/**
 * Signs `email` in through the form in a browser context of its own and returns the storage state
 * the form left. A context of its own keeps every test's page as a page that has never navigated,
 * whether or not its worker had a sign-in saved.
 */
async function signInThroughTheForm(
  page: Page,
  email: string,
  password: string,
  userAgent: string,
): Promise<SavedState> {
  const browser = page.context().browser();
  if (!browser) throw new Error('the saved sign-in needs a browser, and this context has none');
  const context = await browser.newContext({ userAgent });
  try {
    await hideDevToolsPanel(context);
    const formPage = await context.newPage();
    const said = watchTheBrowser(formPage);
    try {
      await new LoginPage(formPage).signInToMarkets(email, password);
      return await context.storageState();
    } catch (error) {
      const lines = said();
      await attachWhatTheBrowserSaid(test.info(), lines, `the saved sign-in of ${email}`);
      annotateANetworkChange(test.info(), lines);
      const cause = error instanceof Error ? error.message : String(error);
      throw new Error(
        `signing ${email} in through the form for this worker's saved sign-in failed: ${cause}`,
      );
    }
  } finally {
    await context.close();
  }
}

/**
 * Leaves `page` signed in as `email` on `about:blank`.
 *
 * The worker signs each account in through the form once per browser string and keeps that
 * sign-in; every later call applies it to the page's context and asks `GET /api/check-session`
 * whether it is still alive. When none is saved, or it is dead (a test signed out, a seed signed in
 * again on the page's cookies, another worker ended every sign-in of the account, the account was
 * made again), the worker signs in through the form again, saves that and hands it out, so a test
 * that ends the shared sign-in costs the next one a form sign-in and never fails it.
 */
export async function signInFromSaved(
  page: Page,
  { email, password }: { email: string; password: string },
): Promise<void> {
  const context = page.context();
  // Read on the blank page, which this leaves as blank as it found it.
  const userAgent = await page.evaluate(() => navigator.userAgent);
  const key = keyOf(email, userAgent);

  const state = saved.get(key);
  if (state) {
    await context.setStorageState(state);
    if ((await isAlive(page)).alive) return;
  }

  let signingIn = inFlight.get(key);
  if (!signingIn) {
    signingIn = signInThroughTheForm(page, email, password, userAgent);
    inFlight.set(key, signingIn);
    signingIn.then(
      (fresh) => {
        saved.set(key, fresh);
        inFlight.delete(key);
      },
      () => inFlight.delete(key),
    );
  }
  await context.setStorageState(await signingIn);
  const { status, alive } = await isAlive(page);
  if (!alive) {
    throw new Error(
      `the sign-in of ${email} saved by this worker answered ${status} on /api/check-session at once`,
    );
  }
}
