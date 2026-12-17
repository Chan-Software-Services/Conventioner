import { test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { annotateANetworkChange, attachWhatTheBrowserSaid, watchTheBrowser } from './browserSaid';
import { hideDevToolsPanel } from './hideDevToolsPanel';
import { signInFromSaved } from './savedSignIns';

/**
 * Log a user in inside their own browser context, so no two users in a test ever share a
 * session cookie or the persisted `user` in localStorage. The context is closed afterwards.
 * The page is signed in from the worker's saved sign-in of that account and browser string
 * (`helpers/savedSignIns.ts`), and starts on `about:blank`, so `body` goes where it needs.
 * `options` are the context's own, a phone's emulation say. When `body` throws, the test gains what
 * this page's browser said, if it said anything, as the fixture's page does (T263), and the note
 * that the host's network changed when the browser saw it (T284). A saved sign-in that fails
 * signs in through the form in a context of its own, and that context attaches what its browser
 * said, headed "the saved sign-in of <email>" (`helpers/savedSignIns.ts`), as it does for the
 * fixture's `authenticatedPage`.
 */
export async function withUser<T>(
  browser: Browser,
  email: string,
  password: string,
  body: (page: Page) => Promise<T>,
  options: BrowserContextOptions = {},
): Promise<T> {
  const context = await browser.newContext(options);
  await hideDevToolsPanel(context);
  try {
    const page = await context.newPage();
    const said = watchTheBrowser(page);
    try {
      await signInFromSaved(page, { email, password });
      return await body(page);
    } catch (error) {
      const lines = said();
      await attachWhatTheBrowserSaid(test.info(), lines, `the page of withUser(${email})`);
      annotateANetworkChange(test.info(), lines);
      throw error;
    }
  } finally {
    await context.close();
  }
}
