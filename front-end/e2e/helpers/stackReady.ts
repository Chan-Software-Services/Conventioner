import { chromium, request } from '@playwright/test';

const POLL_MS = 500;
const BACK_END_MS = 60_000;
const SIGN_IN_MS = 120_000;
const SIGN_IN_ATTEMPT_MS = 30_000;
const QUIET_MS = 2_000;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const firstLine = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).split('\n')[0];

async function backEndAnswers(baseURL: string): Promise<void> {
  const context = await request.newContext({ baseURL, ignoreHTTPSErrors: true });
  const deadline = Date.now() + BACK_END_MS;
  let last = 'no answer yet';
  try {
    while (Date.now() < deadline) {
      try {
        const response = await context.get('/api/healthz', {
          timeout: Math.max(1, Math.min(10_000, deadline - Date.now())),
        });
        if (response.status() === 200) return;
        last = String(response.status());
      } catch (error) {
        last = firstLine(error);
      }
      await pause(POLL_MS);
    }
  } finally {
    await context.dispose();
  }
  throw new Error(
    `e2e: the back end did not answer /api/healthz through the front end within ${BACK_END_MS / 1000}s (last: ${last})`,
  );
}

async function signInDraws(baseURL: string): Promise<void> {
  const browser = await chromium.launch();
  const deadline = Date.now() + SIGN_IN_MS;
  try {
    const page = await browser.newPage({ ignoreHTTPSErrors: true });
    while (Date.now() < deadline) {
      const timeout = Math.max(1, Math.min(SIGN_IN_ATTEMPT_MS, deadline - Date.now()));
      try {
        await page.goto(`${baseURL}/login`, { timeout });
        await page.getByTestId('login-email-input').waitFor({ state: 'visible', timeout });
        return;
      } catch {
        await pause(POLL_MS);
      }
    }
  } finally {
    await browser.close();
  }
  throw new Error(`e2e: the sign-in page did not draw within ${SIGN_IN_MS / 1000}s`);
}

export async function stackReady(baseURL: string): Promise<void> {
  const started = Date.now();
  await backEndAnswers(baseURL);
  await signInDraws(baseURL);
  const took = Date.now() - started;
  if (took > QUIET_MS) console.log(`e2e: the stack was ready in ${Math.round(took / 1000)}s`);
}
