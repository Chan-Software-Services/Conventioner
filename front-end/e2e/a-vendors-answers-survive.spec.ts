import type { Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, VendorPage } from './fixtures';
import {
  anApplicantEmail,
  planSetupObject,
  seedApplicantMarket,
} from './helpers/seedApplicantMarket';
import { seedApprovedVendor } from './helpers/seedApplication';
import { signInOnThePage } from './helpers/vendorSignIn';

const DATE = '2099-08-01';
const RESTORED = 'Your unsaved answers are back. They reach the market when you save.';

function keptAnswers(page: Page): Promise<string | null> {
  return page.evaluate(() => sessionStorage.getItem('conventioner.applicationDraft'));
}

test('answers typed into Apply come back after a reload, with the note, until they are saved', async ({
  page,
  request,
  expectAccessible,
}) => {
  const market = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject([DATE]) },
  );
  const vendor = new VendorPage(page);
  await vendor.goto(market.marketSlug);
  await signInOnThePage(vendor, market.marketId, anApplicantEmail('answers-survive-apply'));

  await vendor.applyButton.click();
  await expect(vendor.form).toBeVisible({ timeout: 30000 });
  expect(await keptAnswers(page)).toBeNull();
  await vendor.fullNameInput.fill('Ada Reloaded');
  await vendor.fillField('business_name', 'Reloaded Prints');

  await page.reload();

  await expect(vendor.form).toBeVisible({ timeout: 30000 });
  await expect(vendor.fullNameInput).toHaveValue('Ada Reloaded');
  await expect(vendor.input('business_name')).toHaveValue('Reloaded Prints');
  await expect(page.getByTestId('apply-draft-restored')).toHaveText(RESTORED);
  await expectAccessible('the application form, restored after a reload');

  await vendor.tierCheckbox(DATE, 'Gold').check();
  await vendor.maxDatesInput.fill('1');
  await vendor.tableChoiceRadio('full').check();
  await vendor.fillField('product_type', 'Letterpress cards');
  await vendor.submit();
  await expect(vendor.form).toHaveCount(0, { timeout: 10000 });
  await expect(vendor.answers).toContainText('Reloaded Prints');

  await page.reload();
  await expect(vendor.answers).toContainText('Reloaded Prints', { timeout: 30000 });
  await expect(vendor.form).toHaveCount(0);
  await expect(page.getByTestId('apply-draft-restored')).toHaveCount(0);
});

test('a change typed into Edit comes back after a reload, and Cancel drops it', async ({
  page,
  request,
}) => {
  const market = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject([DATE]) },
  );
  const email = anApplicantEmail('answers-survive-edit');
  seedApprovedVendor(market.marketId, email, {
    dates: [DATE],
    tiers: ['Gold'],
    maxDates: 1,
    sections: ['Main Hall', 'Garden'],
    fullName: 'Rowan Returning',
    extra: { business_name: 'Returning Ceramics', product_type: 'Mugs' },
  });
  const vendor = new VendorPage(page);
  await vendor.goto(market.marketSlug);
  await signInOnThePage(vendor, market.marketId, email);

  await vendor.editButton.click();
  await expect(vendor.form).toBeVisible({ timeout: 30000 });
  await vendor.fillField('product_type', 'Mugs and bowls');

  await page.reload();

  await expect(vendor.form).toBeVisible({ timeout: 30000 });
  await expect(vendor.input('product_type')).toHaveValue('Mugs and bowls');
  await expect(vendor.input('business_name')).toHaveValue('Returning Ceramics');
  await expect(page.getByTestId('apply-draft-restored')).toHaveText(RESTORED);

  await vendor.cancelButton.click();
  await expect(vendor.form).toHaveCount(0);
  await expect(vendor.answer('product_type')).toContainText('Mugs');
  await expect(vendor.answers).not.toContainText('Mugs and bowls');

  await page.reload();
  await expect(vendor.answer('product_type')).toContainText('Mugs', { timeout: 30000 });
  await expect(vendor.form).toHaveCount(0);
});

test('Sign out drops the kept answers, so the next sign-in on the tab opens on none', async ({
  page,
  request,
}) => {
  const market = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject([DATE]) },
  );
  const email = anApplicantEmail('answers-survive-sign-out');
  const vendor = new VendorPage(page);
  await vendor.goto(market.marketSlug);
  await signInOnThePage(vendor, market.marketId, email);

  await vendor.applyButton.click();
  await vendor.fullNameInput.fill('Shared Device');
  await vendor.signOutButton.click();
  await expect(vendor.emailInput).toBeVisible();
  expect(await keptAnswers(page)).toBeNull();

  await signInOnThePage(vendor, market.marketId, email);
  await expect(vendor.info).toContainText('You have not applied to this market yet.');
  await expect(vendor.form).toHaveCount(0);
});

test('a save that met an ended sign-in is kept, and sent by itself after the next sign-in', async ({
  page,
  request,
}) => {
  const market = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject([DATE]) },
  );
  const email = anApplicantEmail('answers-survive-expired');
  const vendor = new VendorPage(page);
  await vendor.goto(market.marketSlug);
  await signInOnThePage(vendor, market.marketId, email);

  await vendor.applyButton.click();
  await expect(vendor.form).toBeVisible({ timeout: 30000 });
  await vendor.fullNameInput.fill('Ada Expired');
  await vendor.fillField('business_name', 'Expired Prints');
  await vendor.tierCheckbox(DATE, 'Gold').check();
  await vendor.maxDatesInput.fill('1');
  await vendor.tableChoiceRadio('full').check();
  await vendor.fillField('product_type', 'Letterpress cards');

  const saved = `**/public/markets/${market.marketSlug}/applicant/application`;
  await page.route(
    saved,
    (route) =>
      route.request().method() === 'PUT'
        ? route.fulfill({ status: 401, json: { message: 'Sign in again.' } })
        : route.fallback(),
    { times: 1 },
  );
  await vendor.submit();

  await expect(vendor.emailInput).toBeVisible({ timeout: 10000 });
  await expect(vendor.error).toHaveText(
    'Your session has expired. Sign in again, and your answers will be saved.',
  );

  await signInOnThePage(vendor, market.marketId, email);
  await expect(vendor.form).toHaveCount(0, { timeout: 10000 });
  await expect(vendor.answers).toContainText('Expired Prints');
  expect(await keptAnswers(page)).toBeNull();

  const token = await page.evaluate(
    () =>
      (
        JSON.parse(sessionStorage.getItem('conventioner.applicantSession') ?? '{}') as {
          token: string;
        }
      ).token,
  );
  const read = await request.get(
    `${BACKEND_URL}/public/markets/${market.marketSlug}/applicant/application`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  expect(read.ok()).toBe(true);
  const { application } = (await read.json()) as {
    application: { formData: Record<string, unknown> } | null;
  };
  expect(application?.formData).toMatchObject({
    essential_full_name: 'Ada Expired',
    business_name: 'Expired Prints',
    product_type: 'Letterpress cards',
    essential_max_dates: 1,
  });
});
