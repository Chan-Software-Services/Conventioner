import { test, expect, TEST_USER, BACKEND_URL, VendorPage } from './fixtures';
import { vendorPagePath } from './helpers/marketScreens';
import {
  createApplicantLoginChallenge,
  planSetupObject,
  seedApplicantMarket,
} from './helpers/seedApplicantMarket';
import { seedApprovedVendor } from './helpers/seedApplication';

const DATE = '2099-08-01';
const VENDOR = 'editing-vendor@example.com';
const CODE = '975310';

test('a returning vendor sees their answers, changes one, and stays signed in through reloads', async ({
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
  seedApprovedVendor(market.marketId, VENDOR, {
    dates: [DATE],
    tiers: ['Gold'],
    maxDates: 1,
    sections: ['Main Hall', 'Garden'],
    fullName: 'Rowan Returning',
    extra: { business_name: 'Returning Ceramics', product_type: 'Mugs' },
  });

  const login = new VendorPage(page);
  await page.goto(vendorPagePath(market.marketSlug));
  await login.requestCode(VENDOR);
  createApplicantLoginChallenge(market.marketId, VENDOR, CODE);
  await login.enterCode(CODE);
  await expect(login.signedInAs).toBeVisible();

  await login.editButton.click();
  await expect(login.form).toBeVisible({ timeout: 30000 });

  await expect(login.fullNameInput).toHaveValue('Rowan Returning');
  await expect(login.input('business_name')).toHaveValue('Returning Ceramics');
  await expect(login.tierCheckbox(DATE, 'Gold')).toBeChecked();
  await expect(login.notAvailableCheckbox(DATE)).not.toBeChecked();

  await login.fillField('product_type', 'Never saved');
  await login.cancelButton.click();
  await expect(login.form).toHaveCount(0);
  await expect(login.answer('product_type')).toContainText('Mugs');
  await expect(login.answers).not.toContainText('Never saved');

  await page.reload();
  await expect(login.answer('business_name')).toContainText('Returning Ceramics', {
    timeout: 30000,
  });
  await login.editButton.click();
  await expect(login.input('business_name')).toHaveValue('Returning Ceramics');

  await login.fillField('product_type', 'Mugs and bowls');
  await login.submit();
  await expect(login.form).toHaveCount(0, { timeout: 10000 });
  await expect(login.answers).toContainText('Mugs and bowls');
  await expect(page).toHaveURL(new RegExp(`${vendorPagePath(market.marketSlug)}$`));

  const closed = await request.post(
    `${BACKEND_URL}/markets/${market.marketId}/applications-stopped`,
    {
      headers: { 'Content-Type': 'application/json' },
      data: { stopped: true },
    },
  );
  expect(closed.ok(), await closed.text()).toBeTruthy();
  await page.goto(vendorPagePath(market.marketSlug));
  await expect(page.getByTestId('vendor-page-answers')).toContainText('Mugs and bowls', {
    timeout: 30000,
  });
  await expect(login.editButton).toHaveCount(0);
  await expect(login.form).toHaveCount(0);
});

test('a saved application that does not arrive is said so, never shown as none, and a retry brings it', async ({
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
  seedApprovedVendor(market.marketId, 'stalled-vendor@example.com', {
    dates: [DATE],
    tiers: ['Gold'],
    maxDates: 1,
    sections: ['Main Hall', 'Garden'],
    fullName: 'Sam Stalled',
    extra: { business_name: 'Stalled Prints', product_type: 'Prints' },
  });
  const saved = `**/public/markets/${market.marketSlug}/applicant/application`;
  const login = new VendorPage(page);
  await page.goto(vendorPagePath(market.marketSlug));
  await login.requestCode('stalled-vendor@example.com');
  createApplicantLoginChallenge(market.marketId, 'stalled-vendor@example.com', CODE);

  await page.route(saved, (route) =>
    route.request().method() === 'GET' ? route.abort('failed') : route.continue(),
  );
  await login.enterCode(CODE);
  await expect(page.getByTestId('vendor-page-load-failed')).toBeVisible();
  await expect(page.getByTestId('vendor-page-info')).toHaveCount(0);
  await page.unroute(saved);
  await page.getByTestId('vendor-page-retry-button').click();
  await expect(page.getByTestId('vendor-page-answers')).toContainText('Stalled Prints');
  await login.editButton.click();
  await expect(login.input('business_name')).toHaveValue('Stalled Prints');
});
