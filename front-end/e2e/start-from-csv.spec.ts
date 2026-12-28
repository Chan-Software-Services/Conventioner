import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect, TEST_USER, BACKEND_URL, ApplicationFormPage } from './fixtures';
import type { APIRequestContext, Page, TestInfo } from '@playwright/test';
import { StartFromCsvPage } from './pages/StartFromCsvPage';
import { finishStartedPlan, UPCOMING_YEAR_ON_THE_SAME_WEEKDAYS } from './helpers/finishStartedPlan';
import { CsvImportPage } from './pages/CsvImportPage';
import { seedDraftMarket } from './helpers/seedDraftMarket';
import { decideReviewSetup } from './helpers/decideReviewSetup';
import { marketSetupPath } from './helpers/marketScreens';
import { PHONE } from './helpers/screens';

/**
 * Starting a draft from its Google Form's responses (E24/F03/S01): upload one of the five
 * corpus exports, answer the year, and read the ledger - from the draft's own address.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const CORPUS = join(HERE, '..', '..', 'back-end', 'tests', 'test_data', 'google_forms');
/** The ledger's rows, from the file itself: a run of bracketed columns under one stem is one. */
function expectedRows(file: string): number {
  const text = readFileSync(join(CORPUS, `${file}.csv`), 'utf8');
  const headers: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      headers.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      headers.push(cell);
      break;
    } else cell += c;
  }
  let rows = 0;
  let lastStem: string | null = null;
  for (const header of headers) {
    const stem = header.trim().match(/^([\s\S]+?)\s*\[[^\]]+\]$/)?.[1];
    const collapsed = stem ? stem.replace(/\s+/g, ' ') : null;
    if (collapsed && collapsed === lastStem) continue;
    lastStem = collapsed;
    rows++;
  }
  return rows;
}

async function marketState(request: import('@playwright/test').APIRequestContext, id: string) {
  const res = await request.get(`${BACKEND_URL}/markets/${id}`);
  const market = await res.json();
  return JSON.stringify({
    form: market.applicationForm ?? null,
    setup: market.setupObject ?? null,
    mapping: market.importMapping ?? null,
    intake: market.intakeMode ?? null,
  });
}

/** The upload step's help, worded for the stored market's intake (T205/F20, the spec's table). */
function uploadHelp(market: string, intake: 'csv' | 'form'): string {
  const wayOn =
    intake === 'csv'
      ? ': once the market is ready, you import the responses with Import responses, the next step ' +
        "at the top of the market's pages."
      : ": vendors apply on the market's page once applications open.";
  return (
    "In Google Sheets, open the form's responses and choose File, Download, Comma-separated " +
    `values. Conventioner reads the columns and answers to propose ${market}'s dates, tiers and ` +
    `questions. No one is imported${wayOn} Nothing is written until you confirm, and the file is ` +
    'not kept.'
  );
}

test.describe('What the start says it does', () => {
  // F20: the start read as importing the responses; it drafts the plan and questions, imports no
  // one, and each intake has its own way on, never the Applications tab (E38/F04/S03).
  for (const intake of ['csv', 'form'] as const) {
    test(`${intake}: the title and Upload step say it drafts, and how vendors come in after`, async ({
      authenticatedPage: page,
      request,
    }) => {
      const { marketId, marketName } = await seedDraftMarket(
        request,
        BACKEND_URL,
        TEST_USER.email,
        TEST_USER.password,
        { intakeMode: intake },
      );
      const flow = new StartFromCsvPage(page);
      await flow.open(marketId);
      await expect(flow.title).toHaveText('Draft this market from a Google Form');
      await expect(flow.uploadHeading).toHaveText('Choose a responses file to draft from');
      await expect(flow.uploadHelp).toHaveText(uploadHelp(marketName, intake));
      await expect(flow.view).not.toContainText('Applications tab');
    });
  }
});

test.describe('Draft this market from a Google Form', () => {
  // One export walks the page here: team-status-column, the widest, with a grid and the team's own
  // status column, from upload through the ledger to a Cancel that writes nothing. Every export's
  // columns, grids and year are the back end's (test_csv_proposal.py, test_csv_proposal_plan.py),
  // and the ledger's rows and count to check csvProposal.test.ts's.
  test('team-status-column: the ledger shows every column once, and nothing is written', async ({
    authenticatedPage: page,
    request,
  }) => {
    const file = 'team-status-column';
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const before = await marketState(request, marketId);
    const flow = new StartFromCsvPage(page);
    await flow.open(marketId);
    await flow.chooseFile(join(CORPUS, `${file}.csv`));

    await expect(flow.yearDialog).toBeVisible();
    await expect(flow.yearInput).toHaveValue('2026');
    await flow.answerYear();

    await expect(flow.ledger).toBeVisible();
    await expect(flow.rows).toHaveCount(expectedRows(file));
    const planChecked = await page
      .locator('[data-testid="proposal-plan-ceiling"].checking')
      .count();
    await expect(flow.toCheck).toHaveText(String((await flow.checkedRows.count()) + planChecked));

    await flow.cancel.click();
    await expect(page).toHaveURL(marketSetupPath(marketId));
    expect(await marketState(request, marketId)).toBe(before);
  });

  // Three of the five exports never asked how many days an applicant wants (bug 24). They used to
  // stop at the mapping with "Still unmapped: Number of dates you want" and no way through. One of
  // them walks the page here, from start to a stored null limit: days-as-one-question, whose
  // proposal's wording test_csv_proposal.py reads. That each of the three, started and imported,
  // stores every application with no limit is test_csv_start.py's.
  test('days-as-one-question: a form that never asked how many days is imported with no personal limit', async ({
    authenticatedPage: page,
    request,
  }) => {
    const file = 'days-as-one-question';
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const flow = new StartFromCsvPage(page);
    await flow.open(marketId);
    await flow.chooseFile(join(CORPUS, `${file}.csv`));
    await flow.answerYear(UPCOMING_YEAR_ON_THE_SAME_WEEKDAYS[file]);

    // Said on the proposal, where the organizer decides - not discovered at the import.
    const limit = flow.notAsked.filter({ hasText: 'Number of dates you want' });
    await expect(limit).toContainText('No personal limit');
    await page.getByTestId('proposal-confirm').click();
    await expect(page).toHaveURL(marketSetupPath(marketId, 'form'));

    await finishStartedPlan(request, BACKEND_URL, TEST_USER.email, marketId);
    await decideReviewSetup(request, BACKEND_URL, marketId);
    const importer = new CsvImportPage(page);
    await importer.open({ id: marketId });
    await importer.chooseFile(readFileSync(join(CORPUS, `${file}.csv`), 'utf8'));
    await expect(importer.allMapped).toBeVisible();
    await importer.clickPreview();
    await expect(importer.previewCounts).toBeVisible();
    const counts = (await importer.previewCounts.innerText()).match(/(\d+) of (\d+) rows/);
    const imported = Number(counts![1]);
    expect(imported).toBeGreaterThan(0);

    await importer.clickConfirm();
    await expect(importer.resultSummary).toContainText(`Imported ${imported} new applications`);
    const res = await request.get(`${BACKEND_URL}/markets/${marketId}/applications`);
    const { applications } = (await res.json()) as {
      applications: { formData: Record<string, unknown> }[];
    };
    expect(applications).toHaveLength(imported);
    expect(applications.every((a) => a.formData.essential_max_dates == null)).toBe(true);
  });

  test('keeping every answer of a question keeps every applicant who gave one', async ({
    authenticatedPage: page,
    request,
  }) => {
    // Bug 4 (E26/F02/S07): an option few applicants chose was left out, and an applicant whose
    // every answer was such an option lost their answer to a required question - and with it their
    // application. One-off answers past the first twenty could not be kept at all.
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const flow = new StartFromCsvPage(page);
    await flow.open(marketId);
    await flow.chooseFile(join(CORPUS, 'five-day-grid.csv'));
    await flow.answerYear(UPCOMING_YEAR_ON_THE_SAME_WEEKDAYS['five-day-grid']);

    const selling = flow.row('What do you plan to sell at the fair?');
    // Only the organizer makes a question required (E33/F02/S01); this one is, as it was on the form.
    await selling.getByTestId('proposal-row-required').check();
    // Said before it happens: how many applicants the left-out options would cost.
    await expect(selling.getByTestId('proposal-row-dropped')).toContainText(
      /\d+ applicants? answered only options that are left out/,
    );

    // Every answer can be seen and ticked, one-offs included.
    const answers = flow.answers(selling);
    const listed = await answers.options.count();
    await answers.more.click();
    expect(await answers.options.count()).toBeGreaterThan(listed + 50);

    // And one click keeps them all.
    await answers.keepAll.click();
    await expect(selling.getByTestId('proposal-row-dropped')).toHaveCount(0);
    await expect(
      selling.locator('[data-testid="proposal-option"] input:not(:checked)'),
    ).toHaveCount(0);

    await page.getByTestId('proposal-confirm').click();
    await expect(page).toHaveURL(marketSetupPath(marketId, 'form'));
    await finishStartedPlan(request, BACKEND_URL, TEST_USER.email, marketId);
    await decideReviewSetup(request, BACKEND_URL, marketId);
    const importer = new CsvImportPage(page);
    await importer.open({ id: marketId });
    await importer.chooseFile(readFileSync(join(CORPUS, 'five-day-grid.csv'), 'utf8'));
    await importer.clickPreview();
    await expect(importer.previewCounts).toBeVisible();
    const refusals = await importer.allPreviewFailures();
    expect(refusals.filter((r) => r.includes('What do you plan to sell'))).toEqual([]);
  });

  test('an applicant whose every answer was left out is skipped for that, not as unanswered', async ({
    authenticatedPage: page,
    request,
  }) => {
    // E26 re-walk: left out on the proposal, their answers are ignored by the import, and the
    // preview said "'<the question>' is required" - sending the organizer to a cell in their file
    // that was filled in, when the fix is on the import's previous step.
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const flow = new StartFromCsvPage(page);
    await flow.open(marketId);
    await flow.chooseFile(join(CORPUS, 'five-day-grid.csv'));
    await flow.answerYear(UPCOMING_YEAR_ON_THE_SAME_WEEKDAYS['five-day-grid']);
    const sellingRow = flow.row('What do you plan to sell at the fair?');
    // Only the organizer makes a question required (E33/F02/S01); this one is, as it was on the form.
    await sellingRow.getByTestId('proposal-row-required').check();
    await expect(sellingRow.getByTestId('proposal-row-dropped')).toBeVisible();
    await page.getByTestId('proposal-confirm').click();
    await expect(page).toHaveURL(marketSetupPath(marketId, 'form'));
    await finishStartedPlan(request, BACKEND_URL, TEST_USER.email, marketId);
    await decideReviewSetup(request, BACKEND_URL, marketId);

    const importer = new CsvImportPage(page);
    await importer.open({ id: marketId });
    await importer.chooseFile(readFileSync(join(CORPUS, 'five-day-grid.csv'), 'utf8'));
    // E30/F02/S01: the first import ever said "Restored from your last import". The mapping is the
    // start's, and the import says so.
    await expect(importer.restoredBanner).toContainText(
      'Mapped when your form was started from this file.',
    );
    await expect(importer.restoredBanner).not.toContainText('last import');
    // So does each column it mapped.
    const badges = page.getByTestId('import-restored-badge');
    await expect(badges.first()).toHaveText('mapped when your form was started');
    for (const badge of await badges.allInnerTexts()) expect(badge).not.toContain('last import');
    // A value the start set aside is listed as the start's decision, with its rows, to change here.
    await expect(page.getByTestId('import-decided-title').first()).toHaveText(
      /^\d+ values? set aside when your form was started - change any that are wrong\s*$/,
    );
    await expect(page.getByTestId('import-decided-value-fixes').first()).toContainText(/\d+ rows?/);
    await importer.clickPreview();
    await expect(importer.previewCounts).toBeVisible();
    const selling = (await importer.allPreviewFailures()).filter((r) =>
      r.includes('What do you plan to sell'),
    );
    expect(selling.length).toBeGreaterThan(0);
    for (const refusal of selling) {
      // The start left these out; the organizer never chose to ignore anything.
      expect(refusal).toContain(
        "Every answer to 'What do you plan to sell at the fair?' was left out when your form " +
          'was started from this file',
      );
      expect(refusal).not.toContain('chose to ignore');
      expect(refusal).not.toContain("'What do you plan to sell at the fair?' is required");
    }
    await expect(page.getByTestId('import-preview-failures')).toContainText(
      'with Back, for an answer that was left out or ignored',
    );
  });

  test('a file with no dates asks no year', async ({ authenticatedPage: page, request }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const flow = new StartFromCsvPage(page);
    await flow.open(marketId);
    await flow.fileInput.setInputFiles({
      name: 'responses.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'Timestamp,Email Address,Business name\n' +
          [1, 2, 3, 4].map((i) => `1/${i}/2026 9:00:00,p${i}@mail.test,Shop ${i}`).join('\n'),
      ),
    });
    await expect(flow.ledger).toBeVisible();
    await expect(flow.yearDialog).toBeHidden();
  });

  test('a reload keeps the address and asks for the file again', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const flow = new StartFromCsvPage(page);
    await flow.open(marketId);
    await flow.chooseFile(join(CORPUS, 'five-day-grid.csv'));
    await flow.answerYear();
    await expect(flow.ledger).toBeVisible();
    await page.reload();
    await expect(flow.upload).toBeVisible();
  });

  test('the organizer corrects the proposal, and the rail follows', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const flow = new StartFromCsvPage(page);
    await flow.open(marketId);
    await flow.chooseFile(join(CORPUS, 'team-status-column.csv'));
    await flow.answerYear();
    const toCheck = await flow.count('to-check');
    const custom = await flow.count('custom');
    const leftOut = await flow.count('left-out');

    // A left-out column brought back as a question.
    const status = flow.row('STATUS');
    await status.getByTestId('proposal-row-fate').selectOption('custom');
    await expect(page.getByTestId('proposal-count-custom')).toHaveText(String(custom + 1));
    await expect(page.getByTestId('proposal-count-left-out')).toHaveText(String(leftOut - 1));
    await expect(flow.toCheck).toHaveText(String(toCheck - 1));

    // One choice turned into several: the clubs question the rules read as one choice.
    const clubs = flow.row('Which clubs are you part of?');
    await expect(
      clubs.getByTestId('proposal-check').filter({ hasText: 'Could allow several answers' }),
    ).toHaveCount(1);
    await clubs.getByTestId('proposal-row-type').selectOption('multi_select');
    // The options inside the answers have one-offs of their own, which the server checks for that
    // reading: the row stays one to check, for them alone.
    await expect(clubs.getByTestId('proposal-check')).toHaveText([
      'Has options few applicants chose',
    ]);
    await expect(flow.toCheck).toHaveText(String(toCheck - 1));

    // A rare option kept.
    const student = flow.row('Are you an Example College student, alum or staff member?');
    const rare = student.getByTestId('proposal-option').filter({ hasText: 'keep?' }).first();
    await rare.locator('input').check();
    await expect(rare.locator('input')).toBeChecked();
    await expect(student.getByTestId('proposal-check')).toHaveCount(0);
    await expect(flow.toCheck).toHaveText(String(toCheck - 2));

    // A question read as words turned into one choice gains the checks its options earn, and turned
    // back, loses them.
    const portfolio = flow.row('Please share a link to your portfolio');
    // The yellow tint is a painted ground, so only a browser can say it shows.
    const tinted = portfolio.locator('td').first();
    await expect(page.locator('p.help').filter({ hasText: 'second look' })).toHaveText(
      "Here is what each column of your form's responses would become. Rows tinted yellow are the ones worth a second look.",
    );
    const NO_TINT = 'rgba(0, 0, 0, 0)';
    const TINTED = 'rgb(253, 248, 238)';
    await expect(portfolio.getByTestId('proposal-check')).toHaveCount(0);
    await expect(tinted).toHaveCSS('background-color', NO_TINT);
    await portfolio.getByTestId('proposal-row-type').selectOption('select');
    await expect(portfolio.getByTestId('proposal-check')).toHaveText([
      'Has options few applicants chose',
      'Has an option that names someone',
    ]);
    await expect(tinted).toHaveCSS('background-color', TINTED);
    await expect(flow.toCheck).toHaveText(String(toCheck - 1));
    await portfolio.getByTestId('proposal-row-type').selectOption('text');
    await expect(portfolio.getByTestId('proposal-check')).toHaveCount(0);
    await expect(tinted).toHaveCSS('background-color', NO_TINT);
    await expect(flow.toCheck).toHaveText(String(toCheck - 2));
  });

  test('the seam: confirm, add a left-out column, and the import of the same file asks nothing', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const flow = new StartFromCsvPage(page);
    await flow.open(marketId);
    await flow.chooseFile(join(CORPUS, 'five-day-grid.csv'));
    await flow.answerYear(UPCOMING_YEAR_ON_THE_SAME_WEEKDAYS['five-day-grid']);
    await page.getByTestId('proposal-confirm').click();

    // Landed on the form, with the organizer's own questions in the file's order.
    await expect(page).toHaveURL(marketSetupPath(marketId, 'form'));
    // Three steps on this path, and no preview: nobody fills a Google Form market's form in
    // (E33/F01/S02), so nothing offers a hint for applicants either.
    await expect(page.getByTestId('form-steps').getByRole('listitem')).toHaveText([
      '1Essential questions',
      '2Your questions',
      '3Review setup',
    ]);
    await expect(page.getByTestId('essential-fields-panel')).not.toContainText('signs in');
    await page.getByTestId('form-step-questions').click();
    await expect(
      page.getByText('Are you an Example College student, alumni or staff?').first(),
    ).toBeVisible();
    await expect(page.getByTestId('form-field-help-input')).toHaveCount(0);
    // The team's own "Review" column, which the start left out, comes back as a question before
    // the first import, and that import takes the column into it unasked (E38/F02/S02).
    const form = new ApplicationFormPage(page);
    await form.addQuestionFromFile('Review');
    // Two answers nearly every row shares between them come back as a Select of both verdicts.
    const review = (await form.builder.getByTestId('form-builder-field-item').count()) - 1;
    await expect(form.labelInput(review)).toHaveValue('Review');
    await expect(form.typeSelect(review)).toHaveValue('select');
    await expect.poll(() => form.optionValues(review)).toEqual(['Accepted', 'Rejected']);
    await form.save();
    await expect(form.saveSuccess).toBeVisible();
    await expect(page.getByTestId('form-step-next')).toHaveText('Next: Review setup');
    // The first import waits on Review setup (T206), decided there as the organizer would.
    await page.getByTestId('form-step-next').click();
    await expect(page.getByTestId('review-highlights-undecided')).toHaveText(
      'Not decided yet. Your first import waits on this.',
    );
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes(`/markets/${marketId}/review-highlights`) &&
          response.request().method() === 'PUT',
      ),
      page.getByTestId('review-highlights-none').click(),
    ]);
    await expect(page.getByTestId('review-highlights-none-chosen')).toBeVisible();
    await expect(page.getByTestId('rejection-rules-undecided')).toHaveText(
      'Not decided yet. Your first import waits on this.',
    );
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes(`/markets/${marketId}/rejection-rules`) &&
          response.request().method() === 'PUT',
      ),
      page.getByTestId('rejection-rules-none').click(),
    ]);
    await expect(page.getByTestId('rejection-rules-none-chosen')).toBeVisible();

    await finishStartedPlan(request, BACKEND_URL, TEST_USER.email, marketId);
    const importer = new CsvImportPage(page);
    await importer.open({ id: marketId });
    await importer.chooseFile(readFileSync(join(CORPUS, 'five-day-grid.csv'), 'utf8'));
    await expect(importer.restoredBanner).toBeVisible();
    await expect(importer.allMapped).toBeVisible();
    await expect(importer.restoredNew).toHaveCount(0);
    await expect(importer.valueFixes).toHaveCount(0);
    await expect(importer.unresolvedWarning).toHaveCount(0);
    // Nothing to ask - but what the proposal decided about the file's values is on the page, in
    // the row it belongs to, where a wrong decision can be changed (bug 28).
    await expect(importer.decidedValues.first()).toBeVisible();

    // And through Preview and Confirm, where it used to import nothing (bugs 2 and 3): Google
    // exports a ticked certification box as the box's own text, and "Full table" and "Half table"
    // name two of the three table choices. Neither may cost an applicant their application.
    await importer.clickPreview();
    await expect(importer.previewCounts).toBeVisible();
    const failures = await importer.allPreviewFailures();
    expect(failures.filter((f) => /I certify|I understand/.test(f))).toEqual([]);
    expect(failures.filter((f) => f.includes("'Table choice' is required"))).toEqual([]);
    // The one still refused has no name. The 15 whose every answer was an option too rare to keep
    // (bug 4) import now: no question is required unless the organizer says so (E33/F02/S01).
    await expect(importer.previewCounts).toContainText('236 of 237 rows');
    const imported = 236;

    await importer.clickConfirm();
    await expect(importer.resultSummary).toContainText(`Imported ${imported} new applications`);

    const res = await request.get(`${BACKEND_URL}/markets/${marketId}/applications`);
    const { applications } = (await res.json()) as {
      applications: { formData: Record<string, unknown> }[];
    };
    expect(applications).toHaveLength(imported);
    const choices = new Set(applications.map((a) => a.formData.essential_table_choice));
    expect([...choices].sort()).toEqual(['either', 'full', 'half']);
    const reviews = new Set(applications.map((a) => a.formData.review));
    expect([...reviews].sort()).toEqual(['Accepted', 'Rejected']);

    // Nothing the organizer did not choose to leave out is saved as ignored.
    const body = await (await request.get(`${BACKEND_URL}/markets/${marketId}`)).json();
    const saved = (body.market ?? body).importMapping.resolutions ?? {};
    expect(saved.essential_table_choice ?? {}).toEqual({});

    // An option with a comma of its own is one answer (bug 27). It was split at its commas, into
    // "Fibre arts (crochet" and "etc)", both saved as ignored, so everyone who chose only it lost
    // their answer.
    const FIBRE = 'Fibre arts (crochet, knitting, etc)';
    const fragments = Object.values(saved).flatMap((byValue) => Object.keys(byValue as object));
    expect(fragments.filter((v) => v.startsWith('Fibre arts (') || v === 'etc)')).toEqual([]);
    const chose = applications.filter((a) =>
      Object.values(a.formData).some((answer) => Array.isArray(answer) && answer.includes(FIBRE)),
    );
    expect(chose.length).toBeGreaterThan(30);
  });
});

test.describe('An answer that names someone', () => {
  // T352: an answer carrying a link that 3 applicants gave was kept by default, and the start
  // published it as an option of the market's own form, for every later applicant to read.
  const QUESTION = 'Where can we see your work?';
  const LINK = 'Online at https://example.com/prints';

  /**
   * A synthetic export, fixture values only: 24 and 12 plain answers, the link 3 times, and a
   * one-off unless `oneOff` is false, which leaves the link the only answer unticked by default.
   */
  function writeExport(testInfo: TestInfo, oneOff = true): string {
    const answers = [
      ...Array<string>(24).fill('In person'),
      ...Array<string>(12).fill('Instagram'),
      ...Array<string>(3).fill(LINK),
      ...(oneOff ? ['Etsy'] : []),
    ];
    const rows = answers.map(
      (answer, i) =>
        `1/${(i % 28) + 1}/2026 9:00:00,vendor${String(i).padStart(3, '0')}@example.com,"${answer}"`,
    );
    const path = testInfo.outputPath('names-someone.csv');
    writeFileSync(path, [`Timestamp,Email Address,${QUESTION}`, ...rows].join('\n') + '\n');
    return path;
  }

  /**
   * Start a draft from the export, the link left unticked, ticked or kept by "Keep all" on an export
   * where it is the only answer unticked, and read the question it published.
   */
  async function startFrom(
    page: Page,
    request: APIRequestContext,
    testInfo: TestInfo,
    theLink: 'left' | 'ticked' | 'keep-all',
  ): Promise<string[]> {
    const { marketId } = await seedDraftMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    const flow = new StartFromCsvPage(page);
    await flow.open(marketId);
    await flow.chooseFile(writeExport(testInfo, theLink !== 'keep-all'));
    await expect(flow.ledger).toBeVisible();

    const row = flow.row(QUESTION);
    const link = flow.answers(row).option(LINK);
    await expect(link).toContainText('names someone, chosen by 3 - keep?');
    await expect(link.locator('input')).not.toBeChecked();
    await expect(flow.answers(row).option('In person').locator('input')).toBeChecked();
    await expect(
      row.getByTestId('proposal-check').filter({ hasText: 'Has an option that names someone' }),
    ).toHaveCount(1);
    if (theLink === 'ticked') {
      await link.locator('input').check();
      await expect(link.locator('input')).toBeChecked();
    }
    if (theLink === 'keep-all') {
      // The one press that keeps it says so before it is pressed.
      const { keepAll } = flow.answers(row);
      await expect(keepAll).toHaveText('Keep all 3, 1 names someone');
      // Whole and on one line, at a desk and on the phone's 390, where the page keeps its floor.
      await keepAll.scrollIntoViewIfNeeded();
      await expect(keepAll).toBeInViewport({ ratio: 1 });
      const lines = await keepAll.evaluate((button) => {
        const words = document.createRange();
        words.selectNodeContents(button);
        return new Set([...words.getClientRects()].map((rect) => Math.round(rect.top))).size;
      });
      expect(lines, 'the label wraps').toBe(1);
      await keepAll.click();
      await expect(link.locator('input')).toBeChecked();
      await expect(keepAll).toHaveCount(0);
    }

    await flow.confirm.click();
    await expect(page).toHaveURL(marketSetupPath(marketId, 'form'));
    const res = await request.get(`${BACKEND_URL}/markets/${marketId}`);
    const { market } = (await res.json()) as {
      market: { applicationForm: { fields: Array<{ label: string; options: string[] }> } };
    };
    return market.applicationForm.fields.find((field) => field.label === QUESTION)!.options;
  }

  test('is off on the Review step, says so, and the start leaves it out of the form', async ({
    authenticatedPage: page,
    request,
  }, testInfo) => {
    expect(await startFrom(page, request, testInfo, 'left')).toEqual(['In person', 'Instagram']);
  });

  test('ticked, it is published as the organizer chose', async ({
    authenticatedPage: page,
    request,
  }, testInfo) => {
    expect(await startFrom(page, request, testInfo, 'ticked')).toEqual([
      'In person',
      'Instagram',
      LINK,
    ]);
  });

  for (const size of [{ width: 1280, height: 800 }, PHONE]) {
    test(`at ${size.width}, "Keep all" says it names someone, and keeps it as the organizer chose`, async ({
      authenticatedPage: page,
      request,
    }, testInfo) => {
      await page.setViewportSize(size);
      expect(await startFrom(page, request, testInfo, 'keep-all')).toEqual([
        'In person',
        'Instagram',
        LINK,
      ]);
    });
  }
});
