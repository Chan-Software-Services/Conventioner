import { test, expect, APP_API, LoginPage } from './fixtures';
import { askToConnect, exchangeCode } from './helpers/connectAnApp';
import { deleteUser } from './helpers/deleteUser';
import {
  EXAMPLE_ASSISTANT,
  FAKE_CLIENT_NAME,
  FAKE_CLIENT_REDIRECT,
  seedFakeClientDocument,
} from './helpers/fakeClientDocument';
import { PHONE_AND_DESK, inTheWindow } from './helpers/phoneWindow';
import { ensureVerifiedUser } from './helpers/verifiedUser';

const PASSWORD = 'e2epassword123';
const STATE = 'a-state-the-app-keeps';

function uniqueEmail(): string {
  return `e2e-connect-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

for (const size of PHONE_AND_DESK) {
  test.describe(`Connecting an app, ${size.name}`, () => {
    test.use(size.use);

    let email: string;

    test.beforeEach(() => {
      email = uniqueEmail();
      ensureVerifiedUser(email, PASSWORD);
      seedFakeClientDocument();
    });

    test.afterEach(() => {
      deleteUser(email);
    });

    test('allows reading only, then the organizer disconnects the app', async ({
      page,
      baseURL,
    }) => {
      const window = inTheWindow(size);
      const app = new URL(baseURL!).origin;
      let arrived: URL | null = null;
      await page.route(`${FAKE_CLIENT_REDIRECT}**`, (route) => {
        arrived = new URL(route.request().url());
        return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>The app</p>' });
      });

      const asked = await askToConnect(page.request, APP_API, {
        scope: 'markets:read markets:write',
        state: STATE,
      });
      await page.goto(`${app}${asked.consentPath}`);

      await page.waitForURL((url) => url.pathname === '/login');
      expect(new URL(page.url()).searchParams.get('next')).toMatch(/^\/connect\/[\w-]+$/);
      await new LoginPage(page).signIn(email, PASSWORD);

      await expect(page.getByTestId('connect-heading')).toContainText(FAKE_CLIENT_NAME);
      await expect(page.getByTestId('connect-redirect-host')).toHaveText('client.example.test');
      if (size.phone) await inTheWindow(size).expectFits(page, 'The consent screen');

      const bodyText = [
        page.getByTestId('connect-comes-from'),
        page.locator('label', { has: page.getByTestId('connect-changes') }),
        page.getByTestId('connect-acts-as-you'),
        page.getByTestId('connect-never-reads'),
        ...(await page.getByRole('listitem').all()),
      ];
      const styles = await Promise.all(
        bodyText.map((block) =>
          block.evaluate((drawn) => {
            const { color, lineHeight } = getComputedStyle(drawn);
            return { color, lineHeight };
          }),
        ),
      );
      expect(
        [...new Set(styles.map((style) => style.color))],
        "the consent card's body text is one ink",
      ).toHaveLength(1);
      expect(
        [...new Set(styles.map((style) => style.lineHeight))],
        "the consent card's body text has one line spacing",
      ).toHaveLength(1);

      const changes = page.getByTestId('connect-changes');
      const offCentre = await changes.evaluate((box) => {
        const text = [...box.closest('label')!.childNodes].find(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
        )!;
        const words = document.createRange();
        words.selectNodeContents(text);
        const [line, drawn] = [words.getClientRects()[0], box.getBoundingClientRect()];
        return Math.abs(drawn.top + drawn.height / 2 - (line.top + line.height / 2));
      });
      expect(offCentre, "the tick box is centred on its label's first line").toBeLessThanOrEqual(1);
      await expect(changes).toBeChecked();
      await changes.uncheck();
      await window.press(page.getByTestId('connect-allow'));

      await expect
        .poll(() => arrived, { message: "the browser reaches the app's redirect" })
        .not.toBeNull();
      const back = arrived!;
      expect(`${back.origin}${back.pathname}`).toBe(FAKE_CLIENT_REDIRECT);
      const code = back.searchParams.get('code');
      expect(code, 'a code').toBeTruthy();
      expect(back.searchParams.get('state')).toBe(STATE);
      expect(back.searchParams.get('iss')).toBe(asked.issuer);

      const tokens = await exchangeCode(page.request, APP_API, asked, code!);
      expect(tokens.scope.split(' '), 'only what the organizer left ticked').not.toContain(
        'markets:write',
      );

      await expect(page.getByText('The app', { exact: true })).toBeVisible();
      await page.goto('/account/connected-apps');
      const row = page.getByTestId('connected-app-row');
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(EXAMPLE_ASSISTANT.clientName);
      await expect(row).toContainText('Reads your markets');
      await expect(row).not.toContainText('changes');

      await window.press(page.getByTestId('connected-app-disconnect'));
      await expect(page.getByTestId('disconnect-app-window')).toContainText(
        `Disconnect ${FAKE_CLIENT_NAME}?`,
      );
      await window.press(page.getByTestId('disconnect-app-submit-button'));
      await expect(page.getByTestId('connected-apps-none')).toHaveText('No apps are connected.');
      await expect(row).toHaveCount(0);
    });
  });
}
