import { test, expect, TEST_USER, BACKEND_URL, LoginPage, NewMarketPage } from './fixtures';
import { loginViaApi } from './helpers/seeds';
import { PHONE_AND_DESK, widths } from './helpers/phoneWindow';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { withUser } from './helpers/withUser';
import { hideDevToolsPanel } from './helpers/hideDevToolsPanel';
import { type Page } from '@playwright/test';

/**
 * A club gets the right to create markets from the site admin's one-time link (T832, ADR 0052):
 * the whole way, in the two windows an organizer works in.
 *
 * The site admin makes a link on Approvals, and its address is read from the dialog that shows it
 * once, as a person would copy it, never from the database. A club whose organization is not
 * approved is told so where "New market" would be. It opens the link signed out, signs in and is
 * brought back to it, approves its organization with it, creates a market, and when the site admin
 * revokes the approval the sentence is back and the market it made is still listed.
 *
 * What the link, the choice and each refusal do on the server is `test_approval_links.py`'s; this
 * is the screens in order, over the real server.
 */

const PASSWORD = 'ApprovalLinkE2E123!';

/**
 * The organization's row on Approvals: the list holds every organization on the stack, so it is
 * found by the list's own find field when that is shown.
 */
async function approvalRowOf(page: Page, name: string) {
  const row = page.getByTestId('approval-row').filter({ hasText: name });
  await page.goto('/organizations/approvals');
  await expect(page.getByTestId('approvals-heading')).toBeVisible({ timeout: 15000 });
  const find = page.getByTestId('approvals-list-find');
  if (await find.isVisible()) await find.fill(name);
  await expect(row).toHaveCount(1, { timeout: 15000 });
  return row;
}

let runs = 0;

for (const size of PHONE_AND_DESK) {
  test.describe(size.name, () => {
    test.use(size.use);

    test('a club approved by a link creates a market, and loses the right when it is revoked', async ({
      browser,
    }) => {
      test.setTimeout(180_000);
      // Short, since the names are drawn in a card and a row, even on a phone.
      const run = `${Date.now().toString(36)}${(runs += 1)}${size.phone ? 'p' : 'd'}`;
      const email = `e2e-approval-link-${run}@example.com`;
      const organizationName = `Club ${run}`;
      const marketName = `Club Fair ${run}`;
      ensureVerifiedUser(email, PASSWORD);

      // The club's account has an organization, which no one has approved.
      let organizationId = '';
      const setup = await browser.newContext();
      try {
        const request = setup.request;
        await loginViaApi(request, BACKEND_URL, email, PASSWORD);
        const made = await request.post(`${BACKEND_URL}/organizations`, {
          headers: { 'Content-Type': 'application/json' },
          data: { name: organizationName },
        });
        expect(made.ok(), await made.text()).toBe(true);
        organizationId = (await made.json()).organization_id;
      } finally {
        await setup.close();
      }

      let link = '';
      await test.step('the site admin makes a link on Approvals', async () => {
        await withUser(
          browser,
          TEST_USER.email,
          TEST_USER.password,
          async (page) => {
            await page.goto('/organizations/approvals');
            await expect(page.getByTestId('approvals-heading')).toBeVisible({ timeout: 15000 });
            await expect(
              (await approvalRowOf(page, organizationName)).getByTestId('approval-state'),
            ).toHaveText('Not approved');
            await page.getByTestId('approval-link-make').click();
            // The link is served once, here: it is read as it is shown.
            const url = page.getByTestId('approval-link-url');
            await expect(url).toBeVisible({ timeout: 15000 });
            link = await url.inputValue();
            expect(link).toContain('/organizations/approval#');
            await expect(page.getByTestId('approval-link-sentence')).toContainText('once');
            expect(await widths(page)).toEqual({
              layout: size.use.viewport.width,
              sideways: 0,
              zoom: 1,
            });
            await page.getByTestId('approval-link-made-done').click();
            await expect(page.getByTestId('approval-link-row').first()).toBeVisible();
          },
          size.use,
        );
      });
      const fragment = new URL(link).hash;

      await test.step('the club is told only approved organizations create markets', async () => {
        await withUser(
          browser,
          email,
          PASSWORD,
          async (page) => {
            await page.goto('/markets');
            await expect(page.getByTestId('markets-only-approved')).toHaveText(
              'Only approved organizations create markets.',
            );
            await expect(page.getByTestId('markets-create-button')).toHaveCount(0);
          },
          size.use,
        );
      });

      // The link, opened by a person who is not signed in, in a window of its own.
      const club = await browser.newContext(size.use);
      await hideDevToolsPanel(club);
      try {
        const page = await club.newPage();

        await test.step('signed out, the link asks the visitor to sign in, and brings them back', async () => {
          await page.goto(`/organizations/approval${fragment}`);
          await expect(page.getByTestId('approval-link-heading')).toBeVisible({ timeout: 15000 });
          await expect(page.getByTestId('approval-link-signed-out')).toBeVisible();
          // The token left the address as the page opened.
          await expect(page).toHaveURL((url) => url.hash === '');
          expect(await widths(page)).toEqual({
            layout: size.use.viewport.width,
            sideways: 0,
            zoom: 1,
          });

          await page.getByTestId('approval-link-sign-in').click();
          await new LoginPage(page).signIn(email, PASSWORD);
          await page.waitForURL((url) => url.pathname === '/organizations/approval', {
            timeout: 15000,
          });
          await expect(page.getByTestId('approval-link-form')).toBeVisible({ timeout: 15000 });
          await expect(page.getByTestId(`approval-link-choice-${organizationId}`)).toBeVisible();
        });

        await test.step('the club approves its organization and creates a market', async () => {
          await page.getByTestId(`approval-link-choice-${organizationId}`).check();
          await page.getByTestId('approval-link-approve').click();
          await expect(page.getByTestId('approval-link-done')).toHaveText(
            `${organizationName} can now create markets.`,
            { timeout: 15000 },
          );
          expect(await widths(page)).toEqual({
            layout: size.use.viewport.width,
            sideways: 0,
            zoom: 1,
          });
          await page.getByTestId('approval-link-markets').click();
          await expect(page.getByTestId('markets-create-button')).toBeVisible({ timeout: 15000 });
          await expect(page.getByTestId('markets-only-approved')).toHaveCount(0);

          await page.getByTestId('markets-create-button').click();
          const newMarket = new NewMarketPage(page);
          await newMarket.waitForOverlay();
          await newMarket.selectFirstOrg();
          await newMarket.fillMarketName(marketName);
          await newMarket.choosePath('form');
          await newMarket.clickSubmit();
          await newMarket.waitForSetupRedirect();
        });

        await test.step('the link is spent', async () => {
          await page.goto(`/organizations/approval${fragment}`);
          await expect(page.getByTestId('approval-link-ended')).toBeVisible({ timeout: 15000 });
        });

        await test.step('the site admin revokes the approval', async () => {
          await withUser(
            browser,
            TEST_USER.email,
            TEST_USER.password,
            async (admin) => {
              const row = await approvalRowOf(admin, organizationName);
              await expect(row.getByTestId('approval-state')).toHaveText('Approved by link', {
                timeout: 15000,
              });
              await row.getByTestId('approval-revoke').click();
              await expect(admin.getByTestId('revoke-approval-window')).toBeVisible();
              await admin.getByTestId('revoke-approval-submit-button').click();
              await expect(row.getByTestId('approval-state')).toHaveText('Not approved', {
                timeout: 15000,
              });
            },
            size.use,
          );
        });

        await test.step('the club is told again, and its market is still listed', async () => {
          await page.goto('/markets');
          await expect(page.getByTestId('markets-only-approved')).toBeVisible({ timeout: 15000 });
          await expect(page.getByTestId('markets-create-button')).toHaveCount(0);
          await expect(
            page.getByTestId('market-card').filter({ hasText: marketName }),
          ).toBeVisible();
        });
      } finally {
        await club.close();
      }
    });
  });
}
