import { test, type BrowserContext, type Page } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage';
import { annotateANetworkChange, attachWhatTheBrowserSaid, watchTheBrowser } from './browserSaid';
import { hideDevToolsPanel } from './hideDevToolsPanel';

type SavedState = Awaited<ReturnType<BrowserContext['storageState']>>;

const saved = new Map<string, SavedState>();
const inFlight = new Map<string, Promise<SavedState>>();

function keyOf(email: string, userAgent: string): string {
  return `${email.toLowerCase()}\n${userAgent}`;
}

async function isAlive(page: Page): Promise<{ alive: boolean; status: number }> {
  const response = await page.request.get('/api/check-session');
  return { alive: response.status() === 200, status: response.status() };
}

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

export async function signInFromSaved(
  page: Page,
  { email, password }: { email: string; password: string },
): Promise<void> {
  const context = page.context();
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
