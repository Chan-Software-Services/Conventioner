import { test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { annotateANetworkChange, attachWhatTheBrowserSaid, watchTheBrowser } from './browserSaid';
import { hideDevToolsPanel } from './hideDevToolsPanel';
import { signInFromSaved } from './savedSignIns';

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
