import { test, expect, TEST_USER, BACKEND_URL, CsvImportPage } from './fixtures';
import type { APIRequestContext, Locator } from '@playwright/test';
import { ensureTestOrg } from './helpers/seeds';
import { seedApplicationWithStatus } from './helpers/seedPhaseMarket';
import { seedApplicantMarket, planSetupObject, PLAN_TIERS } from './helpers/seedApplicantMarket';
import { putVerdict } from './helpers/putVerdict';

const HEADERS = [
  'Timestamp',
  'Email Address',
  'Full Legal Name',
  'Business name',
  'Which days can you attend?',
  'How many days do you want?',
  'Which tiers will you accept?',
  'Full or half table?',
  "Partner's email if sharing",
  'Rank the sections',
  'What do you sell?',
];

const ROWS = [
  '2026/05/02 9:14:03,nadia@ember.test,Nadia Okonkwo,Ember Ceramics,"2099-08-01, 2099-08-08",2,Gold,half,,"Garden, Main Hall",Pottery',
  '2026/05/02 11:40:22,theo@thistle.test,Theo Marchetti,Thorn & Thistle,2099-08-01,1,Silver,full,,"Main Hall, Garden",Dried flowers',
  '2026/05/03 8:02:10,,Jan van der Berg,Driftwood Prints,2099-08-08,1,Gold,either,,"Garden, Main Hall",Linocuts',
];

const CSV = [HEADERS.join(','), ...ROWS].join('\n');

const FULL_MAPPING: Record<string, string> = {
  'Full Legal Name': 'essential_full_name',
  'Which days can you attend?': 'essential_available_dates',
  'How many days do you want?': 'essential_max_dates',
  'Which tiers will you accept?': 'essential_tier_preference',
  'Full or half table?': 'essential_table_choice',
  "Partner's email if sharing": 'essential_table_share_email',
  'Rank the sections': 'essential_section_ranking',
  'Business name': 'business_name',
  'What do you sell?': 'product_type',
};

async function seedPlannedMarket(request: APIRequestContext) {
  return await seedApplicantMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    setupObject: planSetupObject(),
    intakeMode: 'csv',
  });
}

async function openImport(
  importPage: CsvImportPage,
  request: APIRequestContext,
  marketId: string,
): Promise<void> {
  const res = await request.get(`${BACKEND_URL}/markets/${marketId}`);
  const { market } = (await res.json()) as { market: Record<string, unknown> };
  await importPage.open(market);
}

function statusOf(app: ApplicationRow): string | undefined {
  return app.statusRaw ?? app.status;
}

type ApplicationRow = {
  id: string;
  applicantEmail: string;
  statusRaw?: string;
  status?: string;
  submittedAt?: string;
  formData: Record<string, unknown>;
};

async function listApplications(
  request: APIRequestContext,
  marketId: string,
): Promise<ApplicationRow[]> {
  const res = await request.get(`${BACKEND_URL}/markets/${marketId}/applications`);
  return ((await res.json()) as { applications: ApplicationRow[] }).applications;
}

test.describe('CSV vendor import', () => {
  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  });

  test('the organizer imports a Google Forms CSV and the rows become applications', async ({
    authenticatedPage: page,
    request,
  }, testInfo) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);

    await openImport(importPage, request, seed.marketId);

    await expect(importPage.targetMarket).toContainText(seed.marketName);
    await expect(importPage.targetMarket.locator('strong')).toHaveCSS('font-weight', '600');
    await expect(importPage.dropZone).toBeVisible();

    await importPage.chooseFile(CSV);

    await expect(importPage.columnRows).toHaveCount(HEADERS.length);
    await expect(importPage.filename).toContainText('form-responses.csv');

    await expect(importPage.unmappedWarning).toBeVisible();
    await importPage.mapColumns(HEADERS, FULL_MAPPING);

    await expect(importPage.allMapped).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('01-import-mapping.png'),
      fullPage: true,
    });

    await importPage.clickPreview();
    await expect(importPage.previewCounts).toContainText('2 of 3 rows');

    await expect(importPage.sampleRows.first()).toContainText('Ember Ceramics');
    await expect(importPage.sampleRows.first()).toContainText('nadia@ember.test');
    const [firstRow, secondRow] = [importPage.sampleRows.first(), importPage.sampleRows.nth(1)];
    await expect(firstRow.getByTestId('import-row-name')).toHaveText('Nadia Okonkwo');
    await expect(firstRow.getByTestId('import-row-email')).toHaveText('nadia@ember.test');
    await expect(firstRow.getByTestId('import-row-number')).toHaveText('Row 2');
    await expect(firstRow).toHaveJSProperty('open', true);
    await expect(secondRow).toHaveJSProperty('open', false);
    await secondRow.locator(':scope > summary').focus();
    await page.keyboard.press('Enter');
    await expect(secondRow).toHaveJSProperty('open', true);
    await expect(secondRow.getByTestId('import-sample-row-answers')).toContainText('Dried flowers');

    await expect(importPage.previewFailureRows).toHaveCount(1);
    await expect(importPage.previewFailureRows.first()).toContainText('Row 4');
    await expect(importPage.confirmButton).toContainText('Import 2 rows');

    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toContainText('2 new applications');

    await expect(importPage.failureRows).toHaveCount(1);
    await expect(importPage.failureRows.first()).toContainText('Row 4');
    await page.screenshot({
      path: testInfo.outputPath('02-import-result.png'),
      fullPage: true,
    });

    const applications = await listApplications(request, seed.marketId);
    const nadia = applications.find((a) => a.applicantEmail === 'nadia@ember.test');
    expect(nadia).toBeTruthy();
    expect(statusOf(nadia!)).toBe('open');
    expect(nadia!.formData).toMatchObject({
      business_name: 'Ember Ceramics',
      product_type: 'Pottery',
      essential_available_dates: ['2099-08-01', '2099-08-08'],
      essential_max_dates: 2,
      essential_tier_preference: {
        '2099-08-01': [PLAN_TIERS[0]],
        '2099-08-08': [PLAN_TIERS[0]],
      },
      essential_table_choice: 'half',
      essential_table_share_email: '',
      essential_section_ranking: ['Garden', 'Main Hall'],
    });
    expect(nadia!.submittedAt).toBe('2026-05-02T09:14:03');

    const finish = page.getByTestId('import-finish-button');
    await expect(finish).toHaveText('Go to the review');
    await expect(importPage.heading).toHaveText('Import responses');
    await finish.click();
    await expect(page).toHaveURL(/\/applications$/);
  });

  test('a file of headers and nothing else previews no rows, rather than three empty ones', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(HEADERS.join(','));
    await importPage.mapColumns(HEADERS, FULL_MAPPING);
    await importPage.clickPreview();

    await expect(importPage.previewCounts).toContainText('0 of 0 rows');
    await expect(importPage.sampleRows).toHaveCount(0);
  });

  test('an unmapped required question imports nothing', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(CSV);

    const withoutTier = Object.fromEntries(
      Object.entries(FULL_MAPPING).filter(([header]) => header !== 'Which tiers will you accept?'),
    );
    await importPage.mapColumns(HEADERS, withoutTier);

    await expect(importPage.unmappedWarning).toContainText('Tier preference');
    await expect(importPage.previewButton).toBeDisabled();

    expect(await listApplications(request, seed.marketId)).toHaveLength(0);
  });

  test('a checkbox grid is mapped as one question', async ({
    authenticatedPage: page,
    request,
  }, testInfo) => {
    const gridHeaders = [
      'Timestamp',
      'Email Address',
      'Full Legal Name',
      'Business name',
      'Which days can you attend? [2099-08-01]',
      'Which days can you attend? [2099-08-08]',
      'How many days do you want?',
      'Which tiers will you accept?',
      'Full or half table?',
      'Rank the sections [Main Hall]',
      'Rank the sections [Garden]',
      'What do you sell?',
    ];
    const gridCsv = [
      gridHeaders.join(','),
      '2026/05/02 9:14:03,nadia@ember.test,Nadia Okonkwo,Ember Ceramics,Yes,Yes,2,Gold,half,2nd choice,1st choice,Pottery',
    ].join('\n');

    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(gridCsv);

    await expect(importPage.groupRows).toHaveCount(2);
    await expect(importPage.groupShape.first()).toContainText('2 columns · one per option');
    await expect(importPage.groupMembers).toHaveCount(4);

    await importPage.mapGroup(
      gridHeaders,
      'Which days can you attend? [2099-08-01]',
      'essential_available_dates',
    );
    await importPage.mapGroup(
      gridHeaders,
      'Rank the sections [Main Hall]',
      'essential_section_ranking',
    );
    await importPage.mapColumns(gridHeaders, {
      'Full Legal Name': 'essential_full_name',
      'How many days do you want?': 'essential_max_dates',
      'Which tiers will you accept?': 'essential_tier_preference',
      'Full or half table?': 'essential_table_choice',
      'Business name': 'business_name',
      'What do you sell?': 'product_type',
    });

    await expect(importPage.allMapped).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('03-import-grid-mapping.png'),
      fullPage: true,
    });

    await importPage.previewAndConfirm();
    await expect(importPage.resultSummary).toContainText('1 new application');

    const applications = await listApplications(request, seed.marketId);
    const nadia = applications.find((a) => a.applicantEmail === 'nadia@ember.test');
    expect(nadia!.formData).toMatchObject({
      essential_available_dates: ['2099-08-01', '2099-08-08'],
      essential_section_ranking: ['Garden', 'Main Hall'],
    });
  });

  test('a tier grid headed by days as Google writes them imports, by hand', async ({
    authenticatedPage: page,
    request,
  }) => {
    const headers = [
      'Timestamp',
      'Email Address',
      'Full Legal Name',
      'Business name',
      'Which tiers would you take? [Saturday, August 1]',
      'Which tiers would you take? [Second Saturday]',
      'Which tiers would you take? [Saturday, August 15, 2099]',
      'How many days do you want?',
      'Full or half table?',
      'Rank the sections',
      'What do you sell?',
    ];
    const file = [
      headers.map((h) => (h.includes(',') ? `"${h}"` : h)).join(','),
      '2026/05/02 9:14:03,nadia@ember.test,Nadia Okonkwo,Ember Ceramics,Gold,Not available,Silver,2,half,"Garden, Main Hall",Pottery',
      '2026/05/02 11:40:22,theo@thistle.test,Theo Marchetti,Thorn & Thistle,None,"Gold, Silver",Not available,1,full,"Main Hall, Garden",Dried flowers',
    ].join('\n');

    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);
    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(file);
    await importPage.mapGroup(
      headers,
      'Which tiers would you take? [Saturday, August 1]',
      'essential_tier_preference',
    );
    await importPage.mapColumns(headers, {
      'Full Legal Name': 'essential_full_name',
      'How many days do you want?': 'essential_max_dates',
      'Full or half table?': 'essential_table_choice',
      'Rank the sections': 'essential_section_ranking',
      'Business name': 'business_name',
      'What do you sell?': 'product_type',
    });
    await importPage.clickPreview();

    await expect(importPage.unmatchedValues).toHaveText(['Second Saturday']);
    const fix = page.getByTestId('import-fix-Second Saturday');
    await expect(fix.locator('option[value="2099-08-08"]')).toHaveCount(1);
    await expect(fix.locator('option[value="Gold"]')).toHaveCount(0);
    await importPage.resolveValue('Second Saturday', '2099-08-08');
    await importPage.clickPreview();

    await expect(importPage.previewCounts).toContainText('2 of 2 rows');
    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toContainText('Imported 2 new applications');

    const applications = await listApplications(request, seed.marketId);
    const answers = Object.fromEntries(
      applications.map((a) => [
        a.applicantEmail,
        [a.formData.essential_available_dates, a.formData.essential_tier_preference],
      ]),
    );
    expect(answers).toEqual({
      'nadia@ember.test': [
        ['2099-08-01', '2099-08-15'],
        { '2099-08-01': ['Gold'], '2099-08-15': ['Silver'] },
      ],
      'theo@thistle.test': [['2099-08-08'], { '2099-08-08': ['Gold', 'Silver'] }],
    });
  });

  test('a grid the detection got wrong can be split apart', async ({
    authenticatedPage: page,
    request,
  }) => {
    const headers = ['Email Address', 'Notes [internal]', 'Notes [public]'];
    const csv = [headers.join(','), 'nadia@ember.test,a,b'].join('\n');

    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(csv);

    await expect(importPage.groupRows).toHaveCount(1);
    await importPage.splitGroup(headers, 'Notes [internal]');
    await expect(importPage.groupRows).toHaveCount(0);
    await expect(importPage.targetSelectAt(1).root).toBeVisible();
    await expect(importPage.targetSelectAt(2).root).toBeVisible();
  });

  test('a value the market does not recognise is resolved before anything is written', async ({
    authenticatedPage: page,
    request,
  }, testInfo) => {
    const rows = [
      HEADERS.join(','),
      '2026/05/02 9:14:03,nadia@ember.test,Nadia Okonkwo,Ember Ceramics,"2099-08-01, 2099-08-08",2,Gold Tier,half,,"Garden, Main Hall",Pottery',
      '2026/05/02 11:40:22,theo@thistle.test,Theo Marchetti,Thorn & Thistle,2099-08-01,1,Gold Tier,full,,"Main Hall, Garden",Dried flowers',
    ].join('\n');

    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(rows);
    await importPage.mapColumns(HEADERS, FULL_MAPPING);

    await importPage.clickPreview();
    await expect(importPage.valueFixes).toBeVisible();
    await expect(importPage.unmatchedValues).toHaveText('Gold Tier');
    await expect(importPage.valueFixes).toContainText('2 rows');
    await expect(importPage.unresolvedWarning).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('04-import-value-fix.png'),
      fullPage: true,
    });

    await importPage.resolveValue('Gold Tier', 'Gold');
    await importPage.clickPreview();
    await expect(importPage.preview).toBeVisible();
    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toContainText('2 new applications');

    const applications = await listApplications(request, seed.marketId);
    expect(applications).toHaveLength(2);
    for (const app of applications) {
      expect(app.formData.essential_tier_preference).toEqual(
        Object.fromEntries(
          (app.formData.essential_available_dates as string[]).map((d) => [d, ['Gold']]),
        ),
      );
    }
  });

  test('a second import opens with the last mapping restored', async ({
    authenticatedPage: page,
    request,
  }, testInfo) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(CSV);
    await expect(importPage.restoredBanner).toHaveCount(0);
    await importPage.mapColumns(HEADERS, FULL_MAPPING);
    await importPage.previewAndConfirm();

    const secondHeaders = [...HEADERS, 'Anything else?'];
    const secondCsv = [secondHeaders.join(','), ROWS[0] + ',No'].join('\n');

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(secondCsv);

    await expect(importPage.restoredBanner).toBeVisible();
    await expect(importPage.restoredNew).toContainText('1 column is new');
    await expect(importPage.restoredBadges.first()).toBeVisible();
    await expect(importPage.allMapped).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('05-import-restored.png'),
      fullPage: true,
    });

    await importPage.clickPreview();
    await expect(importPage.preview).toBeVisible();
  });

  test('a value decision stays on the mapping step, and a restored one can be changed', async ({
    authenticatedPage: page,
    request,
  }) => {
    const file = [HEADERS.join(','), ROWS[0].replace(',Gold,', ',Gold Tier,')].join('\n');
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(file);
    await importPage.mapColumns(HEADERS, FULL_MAPPING);
    await importPage.clickPreview();
    await importPage.resolveValue('Gold Tier', 'Gold');
    await importPage.clickPreview();
    await expect(importPage.previewCounts).toBeVisible();

    await importPage.backButton.click();
    await expect(importPage.decidedValues).toHaveText(['Gold Tier']);
    await expect(importPage.decision('Gold Tier')).toHaveValue('Gold');
    await importPage.clickPreview();
    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toContainText('Imported 1 new application');

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(file);
    await expect(importPage.restoredBanner).toBeVisible();
    await expect(importPage.decidedValues).toHaveText(['Gold Tier']);
    await expect(importPage.decision('Gold Tier')).toHaveValue('Gold');
    await importPage.decision('Gold Tier').selectOption('Silver');
    await importPage.clickPreview();
    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toContainText('updated 1');

    const [nadia] = await listApplications(request, seed.marketId);
    expect(nadia.formData.essential_tier_preference).toEqual({
      '2099-08-01': ['Silver'],
      '2099-08-08': ['Silver'],
    });
  });

  test('a re-import updates who is already here and leaves the absent alone', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(CSV);
    await importPage.mapColumns(HEADERS, FULL_MAPPING);
    await importPage.previewAndConfirm();

    const before = await listApplications(request, seed.marketId);
    const nadiaIdBefore = before.find((a) => a.applicantEmail === 'nadia@ember.test')!.id;

    const second = [
      HEADERS.join(','),
      ROWS[0].replace('Ember Ceramics', 'Ember Ceramics Studio'),
    ].join('\n');

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(second);
    await expect(importPage.restoredBanner).toBeVisible();
    await importPage.clickPreview();

    await expect(importPage.previewMerge).toContainText('0 new, 1 updated');
    await expect(importPage.absentNote).toContainText('theo@thistle.test');
    await expect(importPage.absentNote).toContainText('left exactly as they are');

    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toBeVisible();

    const after = await listApplications(request, seed.marketId);
    const nadia = after.find((a) => a.applicantEmail === 'nadia@ember.test')!;
    expect(nadia.id).toBe(nadiaIdBefore);
    expect(nadia.formData.business_name).toBe('Ember Ceramics Studio');
    const theo = after.find((a) => a.applicantEmail === 'theo@thistle.test');
    expect(theo).toBeTruthy();
    expect(theo!.formData.business_name).toBe('Thorn & Thistle');
  });

  test('a re-import that changes a solver answer returns an approval to review', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);

    const onlyNadia = [HEADERS.join(','), ROWS[0]].join('\n');
    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(onlyNadia);
    await importPage.mapColumns(HEADERS, FULL_MAPPING);
    await importPage.previewAndConfirm();

    const imported = (await listApplications(request, seed.marketId)).find(
      (a) => a.applicantEmail === 'nadia@ember.test',
    )!;
    const reviewRes = await putVerdict(request, BACKEND_URL, seed.marketId, imported.id, {
      status: 'reviewer_approved',
    });
    expect(reviewRes.ok()).toBeTruthy();

    const narrowed = [
      HEADERS.join(','),
      ROWS[0].replace('"2099-08-01, 2099-08-08",2', '2099-08-01,1'),
    ].join('\n');
    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(narrowed);
    await importPage.clickPreview();

    await expect(importPage.returningNote).toContainText(
      '1 decided application will return to review',
    );
    await expect(importPage.returningNote).toContainText('nadia@ember.test');

    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toBeVisible();

    const after = (await listApplications(request, seed.marketId)).find(
      (a) => a.applicantEmail === 'nadia@ember.test',
    )!;
    expect(statusOf(after)).toBe('open');
  });

  test('a re-import that corrects any answer returns an approval to review too', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);

    const onlyNadia = [HEADERS.join(','), ROWS[0]].join('\n');
    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(onlyNadia);
    await importPage.mapColumns(HEADERS, FULL_MAPPING);
    await importPage.previewAndConfirm();

    const imported = (await listApplications(request, seed.marketId)).find(
      (a) => a.applicantEmail === 'nadia@ember.test',
    )!;
    const reviewRes = await putVerdict(request, BACKEND_URL, seed.marketId, imported.id, {
      status: 'reviewer_approved',
    });
    expect(reviewRes.ok()).toBeTruthy();

    const renamed = [
      HEADERS.join(','),
      ROWS[0].replace('Ember Ceramics', 'Ember Ceramics Studio'),
    ].join('\n');
    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(renamed);
    await importPage.clickPreview();

    await expect(importPage.previewMerge).toHaveText(
      '0 new, 1 updated. Nothing has been written yet.',
    );
    await expect(importPage.returningNote).toContainText(
      '1 decided application will return to review',
    );

    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toBeVisible();

    const after = (await listApplications(request, seed.marketId)).find(
      (a) => a.applicantEmail === 'nadia@ember.test',
    )!;
    expect(statusOf(after)).toBe('open');
    expect(after.formData.business_name).toBe('Ember Ceramics Studio');
  });

  test('importing is refused once the market reaches assignment, and said before a file', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);
    const transition = async (toPhase: string) => {
      const res = await request.post(`${BACKEND_URL}/markets/${seed.marketId}/transition`, {
        data: { toPhase },
      });
      expect(res.ok(), `transition to ${toPhase}: ${await res.text()}`).toBeTruthy();
    };

    seedApplicationWithStatus(seed.marketId, 'reviewer_approved', 'imported@example.com');
    await transition('applications');
    await openImport(importPage, request, seed.marketId);
    await expect(importPage.upload).toBeVisible();
    await transition('assignment');

    const direct = await request.post(
      `${BACKEND_URL}/markets/${seed.marketId}/applications/import/inspect`,
      { data: { csvContent: CSV } },
    );
    expect(direct.status()).toBe(409);
    expect(await direct.text()).toContain('no more applications');

    await openImport(importPage, request, seed.marketId);
    await expect(importPage.wrongPhase).toBeVisible();
    await expect(importPage.upload).toHaveCount(0);
  });

  test('the flow is one width, centred, from upload to confirm', async ({
    authenticatedPage: page,
    request,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);
    await openImport(importPage, request, seed.marketId);

    const shell = page.getByTestId('import-view');
    const workspace = await page.evaluate(() =>
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--workspace-max')),
    );
    expect(workspace, '--workspace-max is not defined').toBeGreaterThan(0);

    const measure = async () =>
      await page.evaluate(() => {
        const view = document.querySelector('.import-view')!;
        const box = view.getBoundingClientRect();
        const page = document.body.getBoundingClientRect();
        const boxed = Array.from(document.querySelectorAll('*'))
          .filter((el) => {
            const style = getComputedStyle(el);
            return /auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 24;
          })
          .map((el) => el.className.toString().split(' ')[0] || el.tagName);
        return {
          width: Math.round(box.width),
          left: Math.round(box.left),
          right: Math.round(page.right - box.right),
          boxed,
        };
      });

    const seen: Array<{ step: string; width: number; left: number; right: number }> = [];
    const record = async (step: string) => {
      const m = await measure();
      expect(m.boxed, `${step} is hiding its content inside a box`).toEqual([]);
      seen.push({ step, width: m.width, left: m.left, right: m.right });
    };

    await expect(importPage.dropZone).toBeVisible();
    await record('upload');

    await importPage.chooseFile(CSV);
    await expect(importPage.columnRows).toHaveCount(HEADERS.length);
    await record('map');

    await importPage.mapColumns(HEADERS, FULL_MAPPING);
    await importPage.clickPreview();
    await expect(importPage.previewCounts).toBeVisible();
    await record('preview');

    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toBeVisible();
    await record('done');

    for (const step of seen) {
      expect(step.width, `${step.step} is not at the workspace width`).toBe(workspace);
      expect(step.left, `${step.step} is not centred`).toBe(step.right);
    }

    expect(
      new Set(seen.map((step) => step.width)).size,
      `the shell changes width between steps: ${JSON.stringify(seen)}`,
    ).toBe(1);

    await expect(shell.getByTestId(/^import-(wrong-phase|upload|preview|done)$/)).toHaveCount(1);
    const panel = await page.evaluate(() => {
      const view = document.querySelector('.import-view')!.getBoundingClientRect();
      const box = document.querySelector('.import-panel')!.getBoundingClientRect();
      return { lead: Math.round(box.left - view.left), trail: Math.round(view.right - box.right) };
    });
    expect(panel.lead, 'the panel is not centred within the shell').toBe(panel.trail);
    expect(panel.lead).toBeGreaterThan(0);
  });

  for (const width of [1920, 1440]) {
    test(`the import's heading starts on the rail's line at ${width}, first and redone`, async ({
      authenticatedPage: page,
      request,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const seed = await seedPlannedMarket(request);
      const importPage = new CsvImportPage(page);
      const left = (locator: Locator) =>
        locator.first().evaluate((el) => el.getBoundingClientRect().left);
      const onTheRailsLine = async (title: string) => {
        await expect(importPage.heading).toHaveText(title);
        const rail = await left(page.getByTestId('phase-spine'));
        expect(Math.abs((await left(importPage.heading)) - rail), title).toBeLessThanOrEqual(1);
      };

      await openImport(importPage, request, seed.marketId);
      await onTheRailsLine('Import responses');

      seedApplicationWithStatus(seed.marketId, 'reviewer_approved', 'imported@example.com');
      const moved = await request.post(`${BACKEND_URL}/markets/${seed.marketId}/transition`, {
        data: { toPhase: 'applications' },
      });
      expect(moved.ok(), await moved.text()).toBeTruthy();
      await openImport(importPage, request, seed.marketId);
      await onTheRailsLine('Redo import');
    });
  }

  test('a day spelled with a comma is one answer, and a date matched twice counts once', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);
    const file = [
      HEADERS.join(','),
      ROWS[0].replace('"2099-08-01, 2099-08-08"', '"Saturday, August 1st, Saturday, August 8th"'),
      ROWS[1].replace(',2099-08-01,1,', ',"2099-08-01, Saturday, August 1st",1,'),
    ].join('\n');

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(file);
    await importPage.mapColumns(HEADERS, FULL_MAPPING);
    await importPage.clickPreview();

    await expect(importPage.previewCounts).toContainText('2 of 2 rows');
    await expect(importPage.valueFixes).toHaveCount(0);
    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toContainText('Imported 2 new applications');

    const applications = await listApplications(request, seed.marketId);
    const dates = Object.fromEntries(
      applications.map((a) => [a.applicantEmail, a.formData.essential_available_dates]),
    );
    expect(dates).toEqual({
      'nadia@ember.test': ['2099-08-01', '2099-08-08'],
      'theo@thistle.test': ['2099-08-01'],
    });
  });

  test('the preview reports honestly: its sample, every problem, and what really changed', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);
    const broken = ROWS[2].replace('8:02:10,,Jan van der Berg', '8:02:10,jan@driftwood.test,');
    const file = [HEADERS.join(','), broken.replace(',either,', ',,'), ROWS[0], ROWS[1]].join('\n');

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(file);
    await importPage.mapColumns(HEADERS, FULL_MAPPING);
    await importPage.clickPreview();

    await expect(importPage.previewFailureRows).toHaveCount(1);
    await expect(importPage.previewFailureRows.first()).toContainText("'Full name' is required.");
    await expect(importPage.previewFailureRows.first()).toContainText(
      "'Table choice' is required.",
    );
    await expect(importPage.sampleRows).toHaveCount(2);
    await expect(importPage.sampleRows.first()).toContainText('Ember Ceramics');
    await expect(importPage.sampleRows.first()).toContainText('Saturday, August 1, 2099');
    await expect(importPage.sampleRows.first()).toContainText('Half a table, shared');
    await expect(importPage.preview).not.toContainText('Driftwood Prints');
    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toHaveText('Imported 2 new applications.');

    const changed = [
      HEADERS.join(','),
      ROWS[0].replace('Ember Ceramics', 'Ember Ceramics Studio'),
      ROWS[1],
    ].join('\n');
    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(changed);
    await importPage.clickPreview();
    await expect(importPage.previewMerge).toContainText('0 new, 1 updated, 1 unchanged');
    await expect(importPage.previewCounts).toHaveText('1 of 2 rows will be imported');
    await expect(importPage.confirmButton).toHaveText('Import 1 row');
    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toHaveText(
      'Imported 0 new applications, updated 1. 1 unchanged.',
    );
  });

  test('a ragged file is refused, and a day grid and an unmapped question are described truly', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);
    await openImport(importPage, request, seed.marketId);

    await importPage.chooseFile(
      [
        'Timestamp,Email Address,Name, if any,Business name',
        ROWS[0].split(',').slice(0, 4).join(','),
      ].join('\n'),
    );
    await expect(page.getByTestId('import-error')).toContainText('Row 2 has 4 cells');
    await expect(page.getByTestId('import-error')).toContainText('header has 5');

    const gridHeaders = ['Email Address', 'Tiers? [2099-08-01]', 'Tiers? [2099-08-08]'];
    await importPage.open({ id: seed.marketId });
    await importPage.chooseFile([gridHeaders.join(','), 'nadia@ember.test,Gold,Silver'].join('\n'));
    await importPage.mapGroup(gridHeaders, 'Tiers? [2099-08-01]', 'essential_tier_preference');
    await expect(importPage.groupShape.first()).toHaveText('2 columns · one per day');
    await expect(page.getByTestId('import-declare-unasked').first()).toContainText(
      'No column in this file answers',
    );
  });

  test('a file that is not a CSV export stops before the mapping, and the picker takes another', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);
    await openImport(importPage, request, seed.marketId);

    const binary = Buffer.from([
      0x89,
      0x50,
      0x4e,
      0x47,
      ...Array.from({ length: 256 }, (_, b) => b),
    ]);
    await importPage.chooseFile(binary);
    await expect(importPage.error).toHaveText(
      'This file does not look like a CSV export. Download the responses again from Google Forms as .csv.',
    );
    await expect(importPage.upload).toBeVisible();
    await expect(importPage.map).toHaveCount(0);

    await importPage.chooseFile('Email Address\nnadia@ember.test');
    await expect(importPage.columnCount).toHaveText('1 column in this file');
    await expect(importPage.error).toHaveCount(0);
  });

  test('a file too large to send is refused on the upload step, and nothing is sent', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);
    await openImport(importPage, request, seed.marketId);

    const rows = [HEADERS.join(',')];
    let bytes = rows[0]!.length;
    for (let n = 0; bytes <= 4_000_000; n += 1) {
      const row = ROWS[n % 2]!.replace(/(nadia|theo)@/, `$1${n}@`);
      rows.push(row);
      bytes += row.length + 1;
    }
    const sent: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('/applications/import')) sent.push(r.url());
    });

    await importPage.chooseFile(rows.join('\n'));
    await expect(importPage.error).toHaveText(
      'This file is too large to send: one import carries at most 4 MB. Split its rows into smaller files, each with the header row, and import them one after another.',
    );
    await expect(importPage.upload).toBeVisible();
    await expect(importPage.map).toHaveCount(0);
    expect(sent).toEqual([]);

    await importPage.chooseFile(CSV);
    await expect(importPage.map).toBeVisible();
    await expect(importPage.error).toHaveCount(0);
  });

  test('a skipped row is not written, and an address that is not one is skipped', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);
    const file = [
      HEADERS.join(','),
      ROWS[0],
      ROWS[1].replace('theo@thistle.test', 'not-an-email'),
      ROWS[2].replace('8:02:10,,Jan van der Berg', '8:02:10,jan@driftwood.test,'),
      ','.repeat(HEADERS.length - 1),
    ].join('\n');

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(file);
    await importPage.mapColumns(HEADERS, FULL_MAPPING);
    await importPage.clickPreview();

    await expect(importPage.previewCounts).toContainText('1 of 4 rows');
    await expect(importPage.previewFailureRows).toHaveCount(3);
    await expect(importPage.previewFailureRows.nth(0)).toContainText('Row 3');
    await expect(importPage.previewFailureRows.nth(0)).toContainText(
      "'not-an-email' is not an email address",
    );
    await expect(importPage.previewFailureRows.nth(1)).toContainText('Row 4');
    await expect(importPage.previewFailureRows.nth(1)).toContainText('jan@driftwood.test');
    await expect(importPage.previewFailureRows.nth(2)).toHaveText(
      'Row 5: Every column this import reads is empty.',
    );

    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toContainText('Imported 1 new application.');
    await expect(importPage.failureRows).toHaveCount(3);

    const applications = await listApplications(request, seed.marketId);
    expect(applications.map((a) => a.applicantEmail)).toEqual(['nadia@ember.test']);
  });

  test('an applicant listed twice is imported once, from their latest row, and a re-import of the same file keeps their approval', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    const importPage = new CsvImportPage(page);
    const earlier = ROWS[0]
      .replace('2026/05/02 9:14:03', '2026/05/01 16:20:00')
      .replace('Ember Ceramics', 'Ember')
      .replace('"2099-08-01, 2099-08-08",2', '2099-08-01,1');
    const file = [HEADERS.join(','), earlier, ROWS[0], ROWS[1]].join('\n');

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(file);
    await importPage.mapColumns(HEADERS, FULL_MAPPING);
    await importPage.clickPreview();

    await expect(importPage.previewCounts).toContainText('2 of 3 rows');
    await expect(importPage.repeatNote).toContainText('Row 2 (nadia@ember.test)');
    await expect(importPage.repeatNote).toContainText('latest row');
    await expect(importPage.previewFailureRows).toHaveCount(0);
    await expect(importPage.confirmButton).toContainText('Import 2 rows');

    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toHaveText('Imported 2 new applications.');

    const applications = await listApplications(request, seed.marketId);
    expect(applications).toHaveLength(2);
    const nadia = applications.find((a) => a.applicantEmail === 'nadia@ember.test')!;
    expect(nadia.formData.business_name).toBe('Ember Ceramics');
    expect(nadia.formData.essential_available_dates).toEqual(['2099-08-01', '2099-08-08']);
    expect(nadia.submittedAt).toBe('2026-05-01T16:20:00');

    for (const application of applications) {
      const res = await putVerdict(request, BACKEND_URL, seed.marketId, application.id, {
        status: 'reviewer_approved',
      });
      expect(res.ok()).toBeTruthy();
    }

    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile(file);
    await expect(importPage.restoredBanner).toBeVisible();
    await importPage.clickPreview();

    await expect(importPage.previewMerge).toContainText('0 new, 0 updated, 2 unchanged');
    await expect(importPage.previewCounts).toHaveText(
      'Nothing to import: 2 of 3 rows are already here, unchanged',
    );
    await expect(importPage.returningNote).toHaveCount(0);
    await expect(importPage.confirmButton).toHaveText('Import nothing new');
    await importPage.clickConfirm();
    await expect(importPage.resultSummary).toHaveText('Imported 0 new applications. 2 unchanged.');

    const after = await listApplications(request, seed.marketId);
    expect(after.map(statusOf)).toEqual(['reviewer_approved', 'reviewer_approved']);
  });
});
