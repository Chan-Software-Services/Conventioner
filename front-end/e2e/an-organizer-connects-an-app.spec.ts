import { createHash, randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { test, expect, APP_API, LoginPage } from './fixtures';
import { deleteUser } from './helpers/deleteUser';
import {
  EXAMPLE_ASSISTANT,
  FAKE_CLIENT_ID,
  FAKE_CLIENT_NAME,
  FAKE_CLIENT_REDIRECT,
  seedFakeClientDocument,
} from './helpers/fakeClientDocument';
import { PHONE_AND_DESK, inTheWindow } from './helpers/phoneWindow';
import { ensureVerifiedUser } from './helpers/verifiedUser';

/**
 * An organizer connects an AI app and disconnects it (T847), as the app's own side and the
 * browser's meet at the back end's real routes.
 *
 * The app is a fake one (`helpers/fakeClientDocument.ts`): its client document is written to the
 * database the stack's `CLIENT_DOCUMENT_FAKE` reads, so no address is fetched. Everything else is
 * real: the authorization request, sign-in, the consent screen, the redirect with the code, the
 * code's exchange at the token endpoint, and Connected apps. The app's own redirect address is
 * answered by the test (`page.route`), since nothing serves it.
 *
 * Each window signs in an account of its own: the list of connected apps is the account's, and
 * "finds none" must not meet another worker's app.
 */

const PASSWORD = 'e2epassword123';
const STATE = 'a-state-the-app-keeps';

function uniqueEmail(): string {
  return `e2e-connect-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

/** A PKCE pair (RFC 7636): a 43-character verifier and the S256 challenge of it. */
function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

/** The issuer the connector's metadata names, which the resource an app asks a token for is built from. */
async function issuerOf(page: Page): Promise<string> {
  const response = await page.request.get(`${APP_API}/.well-known/oauth-authorization-server`);
  expect(response.status(), 'the connector is on: API_URL is set on the stack').toBe(200);
  const { issuer } = (await response.json()) as { issuer: string };
  return issuer.replace(/\/+$/, '');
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
      const { verifier, challenge } = pkce();
      const resource = `${await issuerOf(page)}/mcp`;

      // The app's own redirect address is nothing's to serve: the test catches the browser at it.
      let arrived: URL | null = null;
      await page.route(`${FAKE_CLIENT_REDIRECT}**`, (route) => {
        arrived = new URL(route.request().url());
        return route.fulfill({ status: 200, contentType: 'text/html', body: '<p>The app</p>' });
      });

      // Signed out, the app sends the organizer to authorize.
      const authorize = new URLSearchParams({
        response_type: 'code',
        client_id: FAKE_CLIENT_ID,
        redirect_uri: FAKE_CLIENT_REDIRECT,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        scope: 'markets:read markets:write',
        resource,
        state: STATE,
      });
      // The back end answers with a redirect to the consent screen at FRONTEND_URL, the front end's
      // default port; a slot's front end listens at its own. So the redirect is read, not followed,
      // and the browser goes to the same path on this stack's front end.
      const authorized = await page.request.get(`${APP_API}/oauth/authorize?${authorize}`, {
        maxRedirects: 0,
      });
      expect(authorized.status()).toBe(302);
      const consent = new URL(authorized.headers()['location']!);
      expect(consent.pathname).toMatch(/^\/connect\/[\w-]+$/);
      await page.goto(`${app}${consent.pathname}`);

      // The consent screen is for a signed-in organizer: sign in, and return to it.
      await page.waitForURL((url) => url.pathname === '/login');
      expect(new URL(page.url()).searchParams.get('next')).toMatch(/^\/connect\/[\w-]+$/);
      await new LoginPage(page).signIn(email, PASSWORD);

      await expect(page.getByTestId('connect-heading')).toContainText(FAKE_CLIENT_NAME);
      await expect(page.getByTestId('connect-redirect-host')).toHaveText('client.example.test');
      if (size.phone) await inTheWindow(size).expectFits(page, 'The consent screen');

      // The app asked to change markets too; this organizer lets it read only.
      const changes = page.getByTestId('connect-changes');
      await expect(changes).toBeChecked();
      await changes.uncheck();
      await window.press(page.getByTestId('connect-allow'));

      // The browser is sent back to the app with a code, the app's state and the issuer.
      await expect
        .poll(() => arrived, { message: "the browser reaches the app's redirect" })
        .not.toBeNull();
      const back = arrived!;
      expect(`${back.origin}${back.pathname}`).toBe(FAKE_CLIENT_REDIRECT);
      const code = back.searchParams.get('code');
      expect(code, 'a code').toBeTruthy();
      expect(back.searchParams.get('state')).toBe(STATE);
      expect(back.searchParams.get('iss')).toBe(await issuerOf(page));

      // The app makes the connection by exchanging the code, as an app does, with no browser.
      const exchanged = await page.request.post(`${APP_API}/oauth/token`, {
        form: {
          grant_type: 'authorization_code',
          code: code!,
          redirect_uri: FAKE_CLIENT_REDIRECT,
          client_id: FAKE_CLIENT_ID,
          code_verifier: verifier,
          resource,
        },
      });
      expect(exchanged.status(), await exchanged.text()).toBe(200);
      const tokens = (await exchanged.json()) as { scope: string };
      expect(tokens.scope.split(' '), 'only what the organizer left ticked').not.toContain(
        'markets:write',
      );

      // Connected apps lists it, reading only.
      await page.goto('/account/connected-apps');
      const row = page.getByTestId('connected-app-row');
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(EXAMPLE_ASSISTANT.clientName);
      await expect(row).toContainText('Reads your markets');
      await expect(row).not.toContainText('changes');

      // Disconnecting asks first, then the list is empty.
      await window.press(page.getByTestId('connected-app-disconnect'));
      await expect(page.getByTestId('disconnect-app-window')).toContainText(
        `Disconnect ${FAKE_CLIENT_NAME}?`,
      );
      await window.press(page.getByTestId('disconnect-app-submit-button'));
      await expect(page.getByTestId('connected-apps-none')).toBeVisible();
      await expect(row).toHaveCount(0);

      // The app's tokens end with the connection: its code's exchange cannot be repeated.
      const again = await page.request.post(`${APP_API}/oauth/token`, {
        form: {
          grant_type: 'authorization_code',
          code: code!,
          redirect_uri: FAKE_CLIENT_REDIRECT,
          client_id: FAKE_CLIENT_ID,
          code_verifier: verifier,
          resource,
        },
      });
      expect(again.status()).toBe(400);
    });
  });
}
