import { test, expect, BACKEND_URL, APP_API, TEST_USER, ApplicationFormPage } from './fixtures';
import { changeASettledPlan } from './helpers/settledPlanChanged';
import { marketSetupPath, vendorPagePath } from './helpers/marketScreens';
import { VendorPage } from './pages/VendorPage';
import { MarketSetupPage } from './pages/MarketSetupPage';
import { ensureTestOrg, loginViaApi } from './helpers/seeds';
import {
  seedApplicantMarket,
  seedApplicationDoc,
  createApplicantLoginChallenge,
  anApplicantEmail,
  planSetupObject,
  PLAN_DATES,
} from './helpers/seedApplicantMarket';
import type { APIRequestContext, Page } from '@playwright/test';

const KNOWN_CODE = '123456';
const SUBMIT_UNDER_FULL_SUITE_LOAD_TIMEOUT_MS = 10000;

async function createMarketWithPlan(
  page: Page,
  setupObject: Record<string, unknown>,
): Promise<string> {
  const ctx = page.request;
  await loginViaApi(ctx, APP_API, TEST_USER.email, TEST_USER.password);
  const orgsRes = await ctx.get(`${APP_API}/organizations`);
  const orgs = (await orgsRes.json()).organizations as { id: string }[];
  const orgId = orgs[0]?.id;
  if (!orgId) throw new Error('No organization found');

  const marketName = `Essential Fields E2E ${Date.now()}`;
  const createRes = await ctx.post(`${APP_API}/markets`, {
    headers: { 'Content-Type': 'application/json' },
    data: {
      name: marketName,
      creationDate: new Date().toISOString(),
      organizationId: orgId,
      setupObject,
      intakeMode: 'form',
    },
  });
  if (!createRes.ok()) {
    throw new Error(`Market creation failed: ${createRes.status()} ${await createRes.text()}`);
  }
  const { market_id: marketId } = (await createRes.json()) as { market_id: string };

  await page.goto(marketSetupPath(marketId));
  return marketId;
}

async function signInApplicant(
  page: Page,
  marketId: string,
  marketSlug: string,
  email: string,
): Promise<VendorPage> {
  seedApplicationDoc(marketId, email);
  createApplicantLoginChallenge(marketId, email, KNOWN_CODE);

  await page.route('**/applicant-login/request-code', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ message: "We've sent a code to this address." }),
    });
  });

  const vendor = new VendorPage(page);
  await page.goto(vendorPagePath(marketSlug));
  await vendor.requestCode(email);
  await expect(vendor.codeInput).toBeVisible({ timeout: 5000 });
  await vendor.enterCode(KNOWN_CODE);
  await page.unroute('**/applicant-login/request-code');

  await vendor.signedInAs.or(vendor.loadFailed).waitFor({ timeout: 30000 });

  for (let attempt = 0; attempt < 3 && (await vendor.loadFailed.count()) > 0; attempt += 1) {
    await vendor.retryButton.click();
    await vendor.signedInAs.or(vendor.loadFailed).waitFor({ timeout: 30000 });
  }
  await expect(vendor.loadFailed).toHaveCount(0);

  await vendor.editButton.click();
  return vendor;
}

async function applicantToken(
  request: APIRequestContext,
  marketId: string,
  marketSlug: string,
  email: string,
): Promise<string> {
  createApplicantLoginChallenge(marketId, email, KNOWN_CODE);
  const verifyRes = await request.post(
    `${BACKEND_URL}/public/markets/${marketSlug}/applicant-login/verify-code`,
    { data: { email, code: KNOWN_CODE } },
  );
  expect(verifyRes.ok()).toBeTruthy();
  const { token } = (await verifyRes.json()) as { token: string };
  expect(token).toBeTruthy();
  return token;
}

async function readPublicForm(
  request: APIRequestContext,
  marketSlug: string,
): Promise<{ essential_options: { dates: string[] }; formVersion: string }> {
  const read = await request.get(`${BACKEND_URL}/public/markets/${marketSlug}/application-form`);
  expect(read.ok(), await read.text()).toBe(true);
  return read.json();
}

test.describe('Essential form fields', () => {
  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  });

  test('the organizer customises the essential offering through the market plan', async ({
    authenticatedPage: page,
  }, testInfo) => {
    const formPage = new ApplicationFormPage(page);
    await createMarketWithPlan(page, {
      ...planSetupObject([]),
      sections: [],
      tiers: [],
    });

    await formPage.openFormTab();
    await expect(formPage.essentialPanel).toBeVisible();
    await expect(formPage.essentialBadge).toHaveText('Always included');
    await expect(formPage.essentialItem('email')).toContainText('signs in');
    await expect(formPage.essentialDatesEmpty).toBeVisible();
    await expect(formPage.essentialSectionsEmpty).toBeVisible();
    await expect(formPage.essentialTiersEmpty).toBeVisible();
    await expect(formPage.essentialTableTypesStubbed).toBeVisible();
    await expect(formPage.essentialTableTypeChips).toHaveCount(0);
    await expect(formPage.essentialPanel.locator('button')).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath('01-essential-panel-before-plan.png'),
      fullPage: true,
    });

    await formPage.openSetupTab();
    const setupPage = new MarketSetupPage(page);
    await setupPage.addMarketDate('2026-08-01');
    await setupPage.addMarketDate('2026-08-08');

    await page.getByTestId('setup-section-add-button').click();
    await page.getByTestId('setup-section-name-input-0').fill('Main Hall');
    await page.getByTestId('setup-section-count-input-0').fill('4');
    await page.getByTestId('setup-section-add-button').click();
    await page.getByTestId('setup-section-name-input-1').fill('Garden');
    await page.getByTestId('setup-section-count-input-1').fill('2');
    await expect(page.getByTestId('market-setup-plan-saved')).toBeVisible({ timeout: 5000 });

    await formPage.openFormTab();
    await expect(formPage.essentialDateChips).toHaveCount(2);
    await expect(formPage.essentialDateChips.nth(0)).toHaveText('Saturday, August 1, 2026');
    await expect(formPage.essentialSectionChips).toHaveCount(2);
    await expect(formPage.essentialSectionChips.nth(0)).toContainText('Main Hall');
    await expect(formPage.essentialSectionChips.nth(1)).toContainText('Garden');
    await formPage.openStep('preview');
    await expect(formPage.previewEssential).toBeVisible();
    await expect(
      formPage.previewEssential.getByTestId('form-preview-essential-tier-day-2026-08-01'),
    ).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('02-essential-panel-offering-from-plan.png'),
      fullPage: true,
    });

    await formPage.openStep('questions');
    await formPage.addField();
    await formPage.fillLabel(0, 'Business Name');
    await formPage.keyInput(0).fill('essential_business');
    await expect(formPage.validationError).toContainText('reserved "essential_" prefix');
    await formPage.keyInput(0).fill('business_name');
    await expect(formPage.saveButton).toBeEnabled();
    await formPage.save();
    await expect(formPage.saveSuccess).toBeVisible();

    await page.reload();
    await formPage.openFormTab();
    await formPage.openStep('essentials');
    await expect(formPage.essentialDateChips).toHaveCount(2);
    await expect(formPage.essentialSectionChips).toHaveCount(2);
    await expect(formPage.essentialTableTypesStubbed).toBeVisible();
    await formPage.openStep('preview');
    await expect(formPage.previewField('business_name')).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('03-essential-panel-after-reload.png'),
      fullPage: true,
    });
  });

  test('the applicant answers the essential questions and the answers persist', async ({
    page,
    request,
  }, testInfo) => {
    const market = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { setupObject: planSetupObject() },
    );
    const email = anApplicantEmail();
    const apply = await signInApplicant(page, market.marketId, market.marketSlug, email);
    await expect(apply.form).toBeVisible();

    await expect(apply.essentialEmail).toContainText(email);

    await expect(page.getByTestId('apply-essential-full-name-help')).toContainText(
      'as it appears officially',
    );
    await apply.fullNameInput.fill('Jan van der Berg');

    await expect(apply.dateRow(PLAN_DATES[0])).toBeVisible();
    await expect(apply.dateLabel('2099-08-01')).toHaveText('Saturday, August 1, 2099');

    await apply.maxDatesInput.fill('2');

    await expect(apply.tierCheckbox('2099-08-01', 'Silver')).toBeVisible();
    await apply.tierCheckbox('2099-08-01', 'Gold').check();
    await apply.tierCheckbox('2099-08-08', 'Gold').check();
    await expect(apply.notAvailableCheckbox('2099-08-01')).not.toBeChecked();

    await apply.tableChoiceRadio('half').check();
    await apply.tableShareEmailInput.fill('buddy@example.com');

    await expect(apply.sectionRankName(0)).toHaveText('Main Hall');
    await apply.sectionRankUp(1).click();
    await expect(apply.sectionRankName(0)).toHaveText('Garden');
    await expect(apply.sectionRankName(1)).toHaveText('Main Hall');

    await apply.fillField('business_name', 'Vermilion Ceramics');
    await apply.fillField('product_type', 'Hand-thrown pottery');

    await apply.preferredNameInput.fill('Jan');

    await expect(apply.businessNameInput).toHaveAttribute('autocomplete', 'organization');
    await apply.businessNameInput.fill('  Paper & Pine ');

    await page.screenshot({
      path: testInfo.outputPath('04-applicant-essential-fields.png'),
      fullPage: true,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: testInfo.outputPath('05-applicant-essential-fields-mobile.png'),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 720 });

    await apply.submit();
    await expect(apply.form).toHaveCount(0, { timeout: SUBMIT_UNDER_FULL_SUITE_LOAD_TIMEOUT_MS });

    const answers = page.getByTestId('vendor-page-answers');
    await expect(answers.getByTestId('vendor-page-answer-essential_full_name')).toContainText(
      'Jan van der Berg',
    );
    await expect(answers.getByTestId('vendor-page-answer-essential_preferred_name')).toContainText(
      'Jan',
    );
    await expect(
      answers.getByTestId('vendor-page-answer-essential_business_name').locator('dd'),
    ).toHaveText('Paper & Pine');
    await expect(
      answers.getByTestId('vendor-page-answer-essential_available_dates').locator('dd'),
    ).toHaveText('Saturday, August 1, 2099 · Saturday, August 8, 2099');
    await expect(answers.getByTestId('vendor-page-answer-essential_max_dates')).toContainText('2');
    await expect(
      answers.getByTestId('vendor-page-answer-essential_tier_preference').locator('dd'),
    ).toHaveText('Saturday, August 1, 2099: Gold · Saturday, August 8, 2099: Gold');
    await expect(answers.getByTestId('vendor-page-answer-essential_table_choice')).toContainText(
      'Half a table',
    );
    await expect(
      answers.getByTestId('vendor-page-answer-essential_table_share_email'),
    ).toContainText('buddy@example.com');
    await expect(answers.getByTestId('vendor-page-answer-essential_section_ranking')).toContainText(
      '1. Garden',
    );
    await page.screenshot({
      path: testInfo.outputPath('06-vendor-page-answers.png'),
      fullPage: true,
    });

    await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
    const appsRes = await request.get(`${BACKEND_URL}/markets/${market.marketId}/applications`);
    const { applications } = (await appsRes.json()) as {
      applications: Array<{ applicantEmail: string; formData: Record<string, unknown> }>;
    };
    const app = applications.find((a) => a.applicantEmail === email);
    expect(app).toBeTruthy();
    expect(app!.formData).toEqual({
      business_name: 'Vermilion Ceramics',
      product_type: 'Hand-thrown pottery',
      essential_full_name: 'Jan van der Berg',
      essential_preferred_name: 'Jan',
      essential_business_name: 'Paper & Pine',
      essential_available_dates: ['2099-08-01', '2099-08-08'],
      essential_max_dates: 2,
      essential_tier_preference: { '2099-08-01': ['Gold'], '2099-08-08': ['Gold'] },
      essential_table_choice: 'half',
      essential_table_share_email: 'buddy@example.com',
      essential_table_share_answer: 'buddy@example.com',
      essential_table_share_also: [],
      essential_section_ranking: ['Garden', 'Main Hall'],
      essential_table_type_ranking: [],
      essential_request: '',
    });
  });

  test('the essential offering freezes once an applicant has answered', async ({
    authenticatedPage: page,
    request,
  }, testInfo) => {
    const market = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { setupObject: planSetupObject() },
    );
    const email = anApplicantEmail();
    seedApplicationDoc(market.marketId, email);
    const token = await applicantToken(request, market.marketId, market.marketSlug, email);

    const opened = await readPublicForm(request, market.marketSlug);
    const saveRes = await request.put(
      `${BACKEND_URL}/public/markets/${market.marketSlug}/applicant/application`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: {
          formData: {
            business_name: 'Vermilion Ceramics',
            product_type: 'Pottery',
            essential_full_name: 'Nadia Okonkwo',
            essential_available_dates: ['2099-08-01'],
            essential_max_dates: 1,
            essential_tier_preference: { '2099-08-01': ['Gold'] },
            essential_table_choice: 'half',
            essential_section_ranking: ['Main Hall', 'Garden'],
          },
          formVersion: opened.formVersion,
        },
      },
    );
    expect(saveRes.status()).toBe(200);
    const saved = JSON.stringify(await saveRes.json());
    expect(saved).toContain('"essential_preferred_name":""');
    expect(saved).not.toContain('essential_business_name');

    const marketRes = await request.get(`${BACKEND_URL}/markets/${market.marketId}`);
    const { market: marketDoc } = (await marketRes.json()) as {
      market: { setupObject: { marketDates: Array<{ date: string }> } } & Record<string, unknown>;
    };
    marketDoc.setupObject.marketDates.push({ date: '2099-08-22' });
    changeASettledPlan(market.marketId, marketDoc.setupObject);

    const publicForm = await readPublicForm(request, market.marketSlug);
    expect(publicForm.essential_options.dates).toEqual(PLAN_DATES);

    const staleToken = await applicantToken(request, market.marketId, market.marketSlug, email);
    const sneakyRes = await request.put(
      `${BACKEND_URL}/public/markets/${market.marketSlug}/applicant/application`,
      {
        headers: { Authorization: `Bearer ${staleToken}` },
        data: {
          formData: {
            business_name: 'Vermilion Ceramics',
            product_type: 'Pottery',
            essential_full_name: 'Nadia Okonkwo',
            essential_available_dates: ['2099-08-22'],
            essential_max_dates: 1,
            essential_tier_preference: { '2099-08-01': ['Gold'], '2099-08-08': ['Gold'] },
            essential_table_choice: 'half',
            essential_section_ranking: ['Main Hall', 'Garden'],
          },
          formVersion: publicForm.formVersion,
        },
      },
    );
    expect(sneakyRes.status()).toBe(422);
    expect((await sneakyRes.json()).error).toContain('does not offer');

    await page.goto(marketSetupPath(market.marketId));
    const formPage = new ApplicationFormPage(page);
    await formPage.openFormTab();
    await formPage.openStep('essentials');
    await expect(formPage.lockBanner).toBeVisible();
    await expect(formPage.essentialDateChips).toHaveCount(3);
    await page.screenshot({
      path: testInfo.outputPath('07-essential-offering-frozen.png'),
      fullPage: true,
    });
  });
});
