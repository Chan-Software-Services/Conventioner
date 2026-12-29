import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedApplicantMarket, planSetupObject } from './helpers/seedApplicantMarket';
import { ApplicationMonitorPage } from './pages/ApplicationMonitorPage';
import { ApplicationsAllPage } from './pages/ApplicationsAllPage';
import { UpdateInfoDialog } from './pages/UpdateInfoDialog';

const VENDOR = 'nadia@ember.test';

const FIELDS = [
  { key: 'business_name', label: 'Business Name', type: 'text', required: true, options: [] },
  {
    key: 'student',
    label: 'Are you a student?',
    type: 'select',
    required: true,
    options: ['Yes', 'No'],
  },
].map((field, order) => ({ ...field, order }));

const HEADERS = [
  'Timestamp',
  'Email Address',
  'Full Legal Name',
  'Business name',
  'Are you a student?',
  'Which days can you attend?',
  'Which tiers will you accept?',
  'Full or half table?',
  'Rank the sections',
  'Table-share partner',
];

const MAPPING = {
  submitted_at: 0,
  applicant_email: 1,
  essential_full_name: 2,
  business_name: 3,
  student: 4,
  essential_available_dates: 5,
  essential_tier_preference: 6,
  essential_table_choice: 7,
  essential_section_ranking: 8,
  essential_table_share_email: 9,
};

async function importResponses(
  request: APIRequestContext,
  marketId: string,
  business: string,
  shareWords = '',
) {
  const row = [
    '2026/05/02 9:14:03',
    VENDOR,
    'Nadia Okonkwo',
    business,
    'No',
    '"2099-08-01, 2099-08-08"',
    'Gold',
    'half',
    '"Garden, Main Hall"',
    `"${shareWords}"`,
  ].join(',');
  const res = await request.post(`${BACKEND_URL}/markets/${marketId}/applications/import`, {
    data: { csvContent: [HEADERS.join(','), row].join('\n'), mapping: MAPPING },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
}

function drawerAnswer(page: Page, key: string) {
  const answer = page.getByTestId(`vendors-detail-answer-${key}`);
  return {
    answer,
    updated: page.getByTestId(`vendors-detail-answer-${key}-updated`),
    changed: page.getByTestId(`vendors-detail-answer-${key}-changed`),
  };
}

test('an organizer updates a vendor’s info, the review reads it, and a re-import keeps it', async ({
  authenticatedPage: page,
  request,
  expectAccessible,
}) => {
  const seed = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject(), intakeMode: 'csv', fields: FIELDS },
  );
  await importResponses(request, seed.marketId, 'Ember Ceramcs');

  const all = new ApplicationsAllPage(page);
  const dialog = new UpdateInfoDialog(page);
  const business = drawerAnswer(page, 'business_name');
  const student = drawerAnswer(page, 'student');
  await all.goto(seed.marketId);
  await all.open(VENDOR);
  await expect(business.answer).toHaveText('Ember Ceramcs');

  await dialog.open();
  await dialog.input('business_name').fill('Something else');
  await dialog.cancelButton.click();
  await expect(dialog.window).toHaveCount(0);
  await expect(business.answer).toHaveText('Ember Ceramcs');
  await expect(business.updated).toHaveCount(0);

  await dialog.open();
  await page.keyboard.press('Escape');
  await expect(dialog.window).toHaveCount(0);
  await expect(business.answer).toBeVisible();

  await dialog.open();
  await expect(dialog.saveButton).toBeDisabled();
  await expect(dialog.essential('full-name-input')).toHaveValue('Nadia Okonkwo');
  await dialog.input('business_name').fill('Ember Ceramics');
  await dialog.input('student').selectOption('Yes');
  await expect(dialog.theirs('business_name')).toContainText('They wrote: Ember Ceramcs');
  await expect(dialog.theirs('student')).toContainText('They wrote: No');
  await expectAccessible('the Update info dialog, two answers changed');
  await dialog.save();

  await expect(business.answer).toContainText('Ember Ceramics');
  await expect(business.updated).toHaveText(
    /^Updated by e2e@example\.com, .+; they wrote Ember Ceramcs$/,
  );
  await expect(student.answer).toContainText('Yes');
  await expect(student.updated).toContainText('they wrote No');

  await dialog.open();
  await dialog.useTheirs('student');
  await expect(dialog.theirs('student')).toHaveCount(0);
  await dialog.save();
  await expect(student.answer).toHaveText('No');
  await expect(student.updated).toHaveCount(0);
  await expect(business.updated).toBeVisible();

  const review = new ApplicationMonitorPage(page);
  await review.goto(seed.marketId);
  await review.waitForLoaded();
  await expect(page.getByTestId('app-monitor-answer-business_name')).toContainText(
    'Ember Ceramics',
  );
  await expect(page.getByTestId('app-monitor-answer-business_name-updated')).toHaveText(
    /^Updated by e2e@example\.com, .+; they wrote Ember Ceramcs$/,
  );

  await importResponses(request, seed.marketId, 'Ember Ceramcs');
  await all.goto(seed.marketId);
  await all.open(VENDOR);
  await expect(business.answer).toContainText('Ember Ceramics');
  await expect(business.updated).toBeVisible();
  await expect(business.changed).toHaveCount(0);

  await importResponses(request, seed.marketId, 'Ember Pottery');
  await page.reload();
  await all.drawer.waitFor();
  await expect(business.answer).toContainText('Ember Ceramics');
  await expect(business.updated).toContainText('they wrote Ember Pottery');
  await expect(business.changed).toHaveText('Their answer changed since your update.');

  await dialog.open();
  await expect(dialog.updated('business_name')).toContainText('Save keeps your update.');
  await expect(dialog.saveButton).toBeEnabled();
  await dialog.save();
  await expect(business.answer).toContainText('Ember Ceramics');
  await expect(business.updated).toContainText('they wrote Ember Pottery');
  await expect(business.changed).toHaveCount(0);
  await page.getByTestId('vendor-drawer-tab-history').click();
  await expect(
    page.getByTestId('vendor-drawer-panel-history').getByTestId('market-history-sentence').first(),
  ).toHaveText('e2e@example.com kept their update to the info of Nadia Okonkwo');
});

test('an imported table-share answer in the vendor’s words does not block another answer’s Save', async ({
  authenticatedPage: page,
  request,
}) => {
  const seed = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject(), intakeMode: 'csv', fields: FIELDS },
  );
  const words = 'Seat me with Ana, ana@example.com';
  await importResponses(request, seed.marketId, 'Ember Ceramcs', words);

  const all = new ApplicationsAllPage(page);
  const dialog = new UpdateInfoDialog(page);
  const business = drawerAnswer(page, 'business_name');
  const share = dialog.essential('table-share-email-input');
  await all.goto(seed.marketId);
  await all.open(VENDOR);
  await dialog.open();
  await expect(share).toHaveValue(words);

  await dialog.input('business_name').fill('Ember Ceramics');
  await dialog.save();
  await expect(business.answer).toContainText('Ember Ceramics');
  await expect(business.updated).toBeVisible();

  await dialog.open();
  await expect(share).toHaveValue(words);
});
