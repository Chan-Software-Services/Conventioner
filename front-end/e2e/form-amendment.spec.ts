import { test, expect, TEST_USER, BACKEND_URL, CsvImportPage } from './fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { ensureTestOrg } from './helpers/seeds';
import { seedApplicantMarket, planSetupObject } from './helpers/seedApplicantMarket';
import { seedApplication } from './helpers/seedApplication';
import { savePlan } from './helpers/savePlan';

const HEADERS = [
  'Timestamp',
  'Email Address',
  'Full Legal Name',
  'Which days can you attend?',
  'How many days do you want?',
  'Which tiers will you accept?',
  'Full or half table?',
  "Partner's email if sharing",
  'Rank the sections',
  'Our secret handshake',
];

const ROWS = [
  '2026/05/02 9:14:03,nadia@ember.test,Nadia Okonkwo,"2099-08-01, 2099-08-08",2,Gold,half,,"Garden, Main Hall",Left hand twice',
];

const CSV = [HEADERS.join(','), ...ROWS].join('\n');

async function seedPlannedMarket(request: APIRequestContext) {
  return await seedApplicantMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    setupObject: planSetupObject(),
    intakeMode: 'csv',
  });
}

async function phaseOf(request: APIRequestContext, marketId: string): Promise<string> {
  const res = await request.get(`${BACKEND_URL}/markets/${marketId}`);
  return ((await res.json()) as { market: { phase: string } }).market.phase;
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

async function reachTheLedger(page: Page, request: APIRequestContext, marketId: string) {
  const importPage = new CsvImportPage(page);
  await openImport(importPage, request, marketId);
  await importPage.chooseFile(CSV);
  await expect(importPage.columnRows).toHaveCount(HEADERS.length);
  return importPage;
}

test.describe('Fixing the form from inside the import', () => {
  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  });

  test('on a first import, it adds a question and the market stays a draft', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    expect(await phaseOf(request, seed.marketId)).toBe('draft');

    const importPage = await reachTheLedger(page, request, seed.marketId);

    await importPage.targetSelectAt(HEADERS.length - 1).pick('__needs_a_field__');
    await expect(page.getByTestId('import-needs-a-field')).toBeVisible();
    await page.getByTestId('import-add-a-field-button').click();

    const dialog = page.getByTestId('amend-form-window');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('amend-form-body'), 'only its body scrolls').toBeVisible();

    await expect(page.getByTestId('amend-form-label-input')).toHaveValue('Our secret handshake');
    await expect(page.getByTestId('amend-form-key-input')).toHaveValue('our_secret_handshake');

    await page.getByTestId('amend-form-submit-button').click();
    await expect(dialog).toBeHidden({ timeout: 20000 });

    expect(await phaseOf(request, seed.marketId)).toBe('draft');
    await expect(importPage.map).toBeVisible();
    const target = importPage.targetSelectAt(HEADERS.length - 1);
    await target.field.click();
    await expect(target.option('our_secret_handshake')).toHaveCount(1);
    await target.field.press('Escape');

    await page.getByTestId('import-leave-button').click();
    await page.getByTestId('unsaved-work-submit-button').click();
    await expect(page).toHaveURL(/\/applications$/);
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Draft', {
      timeout: 10000,
    });
    await page.getByTestId('market-bar-tab-form').click();
    await page.getByTestId('form-step-questions').click();
    await expect(page.getByTestId('form-field-label-input').last()).toHaveValue(
      'Our secret handshake',
      { timeout: 10000 },
    );
  });

  test('on a first import, it stops asking a ranking the file never answered', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);

    const importPage = await reachTheLedger(page, request, seed.marketId);

    const stopAsking = page.getByTestId('import-stop-asking-essential_section_ranking');
    await expect(stopAsking).toBeVisible();
    await stopAsking.click();

    const dialog = page.getByTestId('amend-form-window');
    await expect(dialog).toBeVisible({ timeout: 5000 });
    await expect(
      page.getByTestId('amend-form-unask-essential_section_ranking').locator('input'),
    ).toBeChecked();

    await page.getByTestId('amend-form-submit-button').click();
    await expect(dialog).toBeHidden({ timeout: 20000 });

    expect(await phaseOf(request, seed.marketId)).toBe('draft');
    await expect(importPage.map).toBeVisible();
  });

  test('the uploaded file and the mapping survive the dialog', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    const importPage = await reachTheLedger(page, request, seed.marketId);

    await importPage.targetSelectAt(2).pick('essential_full_name');
    await importPage.targetSelectAt(HEADERS.length - 1).pick('__needs_a_field__');
    await page.getByTestId('import-add-a-field-button').click();
    await expect(page.getByTestId('amend-form-window')).toBeVisible({ timeout: 5000 });
    await page.getByTestId('amend-form-submit-button').click();
    await expect(page.getByTestId('amend-form-window')).toBeHidden({ timeout: 20000 });

    await expect(importPage.filename).toContainText('.csv');
    await expect(importPage.columnRows).toHaveCount(HEADERS.length);
    await expect(importPage.targetSelectAt(2).field).toHaveValue('Full name *');
  });

  test('once something is imported the questions are fixed, and a Redo import says why', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedPlannedMarket(request);
    seedApplication(seed.marketId, 'already@applied.test', { essential_full_name: 'Alva Reidy' });
    const moved = await request.post(`${BACKEND_URL}/markets/${seed.marketId}/transition`, {
      data: { toPhase: 'applications' },
    });
    expect(moved.ok(), await moved.text()).toBeTruthy();

    const importPage = await reachTheLedger(page, request, seed.marketId);
    await importPage.targetSelectAt(HEADERS.length - 1).pick('__needs_a_field__');
    await expect(page.getByTestId('import-needs-a-field')).toContainText('The questions are fixed');
    await expect(page.getByTestId('import-add-a-field-button')).toHaveCount(0);
  });
});

test.describe('A form that asks nothing, from inside the import', () => {
  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  });

  function untieredPlan(sections: string[], dates: string[]) {
    return {
      ...planSetupObject(dates),
      tiers: [],
      sections: sections.map((name) => ({
        name,
        location: { name: 'Indoors' },
        tier: null,
        count: 4,
      })),
    };
  }

  async function seedUntiered(request: APIRequestContext, sections: string[]) {
    const plan = untieredPlan(sections, ['2099-08-01']);
    const seed = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      {
        setupObject: plan,
        intakeMode: 'csv',
        fields: [],
      },
    );
    return { ...seed, sections };
  }

  async function reachTheLedgerOnNoDates(
    page: Page,
    request: APIRequestContext,
    seed: { marketId: string; sections: string[] },
    headers: string[],
    row: string,
  ) {
    const importPage = new CsvImportPage(page);
    await openImport(importPage, request, seed.marketId);
    await importPage.chooseFile([headers.join(','), row].join('\n'));
    await expect(importPage.columnRows).toHaveCount(headers.length);
    await savePlan(
      request,
      BACKEND_URL,
      TEST_USER.email,
      seed.marketId,
      untieredPlan(seed.sections, []),
    );
    return importPage;
  }

  test('turning off the last question the plan offers names that question, and is not saved', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedUntiered(request, ['Main Hall', 'Garden']);
    await reachTheLedgerOnNoDates(
      page,
      request,
      seed,
      ['Timestamp', 'Email Address', 'Full Legal Name'],
      '2026/05/02 9:14:03,nadia@ember.test,Nadia Okonkwo',
    );

    await page.getByTestId('import-stop-asking-essential_section_ranking').click();
    await expect(page.getByTestId('amend-form-window')).toBeVisible({ timeout: 5000 });

    await expect(
      page.getByTestId('amend-form-unask-essential_request').locator('input'),
    ).not.toBeChecked();
    await expect(page.getByTestId('amend-form-asks-nothing')).toHaveText(
      'That would leave the form asking nothing about what this market offers, so it could not ' +
        'enter Review. Keep asking Section preference, or add a question.',
    );
    await expect(page.getByTestId('amend-form-submit-button')).toBeDisabled();

    await page.getByTestId('amend-form-label-input').fill('What do you sell?');
    await expect(page.getByTestId('amend-form-asks-nothing')).toBeHidden();
    await expect(page.getByTestId('amend-form-submit-button')).toBeEnabled();
  });

  test('on a plan that offers nothing, it says what is already true and saves a change', async ({
    authenticatedPage: page,
    request,
  }) => {
    const seed = await seedUntiered(request, ['Main Hall']);
    const headers = ['Timestamp', 'Email Address', 'Full Legal Name', 'Our secret handshake'];
    const importPage = await reachTheLedgerOnNoDates(
      page,
      request,
      seed,
      headers,
      '2026/05/02 9:14:03,nadia@ember.test,Nadia Okonkwo,Left hand twice',
    );

    await importPage.targetSelectAt(headers.length - 1).pick('__needs_a_field__');
    await page.getByTestId('import-add-a-field-button').click();
    await expect(page.getByTestId('amend-form-window')).toBeVisible({ timeout: 5000 });
    await page.getByTestId('amend-form-label-input').fill('');
    await expect(page.getByTestId('amend-form-asks-nothing')).toHaveText(
      'The form asks nothing about what this market offers, so it cannot enter Review until you ' +
        'add a question.',
    );

    await page.getByTestId('amend-form-unask-essential_request').locator('input').check();
    await expect(page.getByTestId('amend-form-asks-nothing')).toBeVisible();
    await page.getByTestId('amend-form-submit-button').click();
    await expect(page.getByTestId('amend-form-window')).toBeHidden({ timeout: 20000 });

    const res = await request.get(`${BACKEND_URL}/markets/${seed.marketId}/application-form`);
    const { application_form: form } = (await res.json()) as {
      application_form: { unaskedEssentials: string[] };
    };
    expect(form.unaskedEssentials).toEqual(['essential_request']);
    expect(await phaseOf(request, seed.marketId)).toBe('draft');
  });
});
