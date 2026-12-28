import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedDraftMarket } from './helpers/seedDraftMarket';
import { savePlan } from './helpers/savePlan';
import { marketSetupPath } from './helpers/marketScreens';

const TIER = { id: 1, name: 'Gold' };
const PLAN = {
  priority: [],
  marketDates: [{ date: '2026-11-07' }],
  tiers: [TIER],
  locations: [{ name: 'Hall' }],
  sections: [
    { name: 'North', location: { name: 'Hall' }, tier: TIER, count: 2 },
    { name: 'South', location: { name: 'Hall' }, tier: TIER, count: 2 },
  ],
  assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: null },
  floorplans: null,
};

test('"Ask this" stays off after a custom field is added and the form saved', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedDraftMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  await savePlan(request, BACKEND_URL, TEST_USER.email, marketId, PLAN);

  await page.goto(marketSetupPath(marketId, 'form'));
  const askThis = page.getByTestId('essential-asks-section').getByRole('checkbox');
  await expect(askThis).toBeChecked();
  await askThis.uncheck();
  await expect(page.getByTestId('form-builder-save-success')).toBeVisible();

  await page.getByTestId('form-step-questions').click();
  await page.getByRole('button', { name: 'Add field' }).click();
  await page.getByTestId('form-field-label-input').first().fill('Product category');
  await page.getByTestId('form-field-required-checkbox').first().check();
  await page.getByRole('button', { name: 'Save form', exact: true }).click();
  await expect(page.getByTestId('form-builder-save-success')).toBeVisible();

  const res = await request.get(`${BACKEND_URL}/markets/${marketId}`);
  const { market } = (await res.json()) as {
    market: { applicationForm: { unaskedEssentials: string[]; fields: { label: string }[] } };
  };
  expect(market.applicationForm.fields.map((f) => f.label)).toEqual(['Product category']);
  expect(market.applicationForm.unaskedEssentials).toContain('essential_section_ranking');

  await page.reload();
  await expect(page.getByTestId('form-step-title')).toHaveText('Your questions');
  await page.getByTestId('form-step-essentials').click();
  await expect(page.getByTestId('essential-asks-section').getByRole('checkbox')).not.toBeChecked();
  await page.getByTestId('form-step-preview').click();
  await expect(page.getByTestId('form-preview-essential-fields')).toBeVisible();
  await expect(page.getByTestId('form-preview-essential-section-ranking')).toHaveCount(0);
});
