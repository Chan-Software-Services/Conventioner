import type { Page, TestInfo } from '@playwright/test';

export function watchTheBrowser(page: Page): () => string[] {
  const said: string[] = [];
  const at = () => new Date().toISOString();
  page.on('console', (message) => {
    if (message.type() === 'error') said.push(`${at()} console.error: ${message.text()}`);
  });
  page.on('pageerror', (error) => said.push(`${at()} pageerror: ${error.message}`));
  page.on('crash', () => said.push(`${at()} the page crashed`));
  page.on('requestfailed', (request) => {
    const why = request.failure()?.errorText ?? '';
    if (!why.includes('ERR_ABORTED')) {
      said.push(`${at()} requestfailed: ${request.method()} ${request.url()} ${why}`);
    }
  });
  return () => [...said];
}

export function saidTheNetworkChanged(lines: readonly string[]): boolean {
  return lines.some((line) => line.includes('net::ERR_NETWORK_CHANGED'));
}

const NETWORK_CHANGED = 'network changed';

export function annotateANetworkChange(testInfo: TestInfo, lines: readonly string[]): void {
  if (!saidTheNetworkChanged(lines)) return;
  if (testInfo.annotations.some((annotation) => annotation.type === NETWORK_CHANGED)) return;
  testInfo.annotations.push({
    type: NETWORK_CHANGED,
    description:
      "The host's network changed under the browser (a stack started or stopped on this machine), which fails requests in flight; see docs/implementation/testing/e2e-patterns.md, Sharp edges.",
  });
}

export async function attachWhatTheBrowserSaid(
  testInfo: TestInfo,
  said: string[],
  whose?: string,
): Promise<void> {
  if (!said.length) return;
  await testInfo.attach('what the browser said', {
    body: (whose ? [whose, ...said] : said).join('\n'),
    contentType: 'text/plain',
  });
}
