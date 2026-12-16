import { test, expect, BACKEND_URL, APP_API, TEST_USER, ApplicationFormPage } from './fixtures';
import { marketSetupPath } from './helpers/marketScreens';
import { saveApplicationForm } from './helpers/saveApplicationForm';
import { seedApplication } from './helpers/seedApplication';
import { ensureTestOrg, loginViaApi } from './helpers/seeds';
import type { Page } from '@playwright/test';

/** Create a bare market via the API and land on the setup view. Returns its id. */
async function createMarket(page: Page): Promise<string> {
  const ctx = page.request;
  await loginViaApi(ctx, APP_API, TEST_USER.email, TEST_USER.password);
  const orgsRes = await ctx.get(`${APP_API}/organizations`);
  const orgs = (await orgsRes.json()).organizations as { id: string }[];
  const orgId = orgs[0]?.id;
  if (!orgId) throw new Error('No organization found');

  const marketName = `Form Builder E2E ${Date.now()}`;
  const createRes = await ctx.post(`${APP_API}/markets`, {
    headers: {
      'Content-Type': 'application/json',
    },
    data: {
      name: marketName,
      creationDate: new Date().toISOString(),
      organizationId: orgId,
      // Vendors apply on its page, so its form has a preview (E33/F01/S02).
      intakeMode: 'form',
    },
  });
  if (!createRes.ok()) {
    throw new Error(`Market creation failed: ${createRes.status()} ${await createRes.text()}`);
  }
  const { market_id: marketId } = (await createRes.json()) as { market_id: string };

  await page.evaluate((user) => {
    localStorage.setItem('user', JSON.stringify(user));
  }, TEST_USER.email);

  await page.goto(marketSetupPath(marketId));
  return marketId;
}

test.describe('Application form builder', () => {
  test.beforeAll(async ({ request }) => {
    await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  });

  /**
   * The organizer's real journey: create a market (API, no CSV), open the
   * form builder tab, define the application fields in the draft phase, watch
   * the applicant preview follow along, save, and find the form still there
   * on reload.
   */
  test('organizer builds a form, previews it live, saves it, and it persists', async ({
    authenticatedPage: page,
  }, testInfo) => {
    const formPage = new ApplicationFormPage(page);
    await createMarket(page);

    // The Application Form tab is four steps, and opens on the essential questions (E33/F01/S01).
    await formPage.openFormTab();
    await expect(formPage.formTab).toHaveClass(/active/);
    await expect(formPage.step('essentials')).toHaveAttribute('aria-current', 'step');
    await expect(formPage.essentialPanel).toBeVisible();
    await expect(formPage.builder).toHaveCount(0);

    // Next is one step on, to the organizer's own questions; it starts empty.
    await formPage.nextButton.click();
    await expect(formPage.step('questions')).toHaveAttribute('aria-current', 'step');
    await expect(formPage.builderEmpty).toBeVisible();
    await expect(formPage.preview).toHaveCount(0);
    await expect(formPage.saveButton).toBeDisabled();
    await expect(formPage.saveHint).toHaveText(
      'This form already asks the essential questions. Add a field to save one of your own.',
    );
    await page.screenshot({
      path: testInfo.outputPath('01-empty-form-builder.png'),
      fullPage: true,
    });

    // Field 1: a required text field; the key auto-slugs from the label
    await formPage.addField();
    await formPage.fillLabel(0, 'Business Name');
    await expect(formPage.keyInput(0)).toHaveValue('business_name');
    await formPage.toggleRequired(0);
    await formPage.fillHelpText(0, 'The name shown on your table sign');

    // Field 2: a select with options
    await formPage.addField();
    await formPage.fillLabel(1, 'Table Size');
    await formPage.selectType(1, 'select');
    await formPage.addOption(1, 'Half Table');
    await formPage.addOption(1, 'Full Table');
    await expect(formPage.keyInput(1)).toHaveValue('table_size');

    // Field 3: an email field, key hand-typed to override the slug
    await formPage.addField();
    await formPage.fillLabel(2, 'Contact Email');
    await formPage.selectType(2, 'email');
    await formPage.keyInput(2).fill('vendor_email');
    await formPage.fillLabel(2, 'Contact Email Address');
    await expect(formPage.keyInput(2)).toHaveValue('vendor_email');

    // The preview, a step of its own, shows the unsaved form as an applicant would see it:
    // label, required marker, help text, options.
    await formPage.nextButton.click();
    await expect(formPage.step('preview')).toHaveAttribute('aria-current', 'step');
    await expect(formPage.builder).toHaveCount(0);
    await expect(formPage.previewField('business_name')).toContainText('Business Name');
    await expect(page.getByTestId('preview-business_name-required')).toHaveText('*');
    await expect(formPage.previewField('business_name')).toContainText(
      'The name shown on your table sign',
    );
    await expect(formPage.previewField('table_size').locator('option')).toHaveText([
      '-- Select --',
      'Half Table',
      'Full Table',
    ]);
    await expect(formPage.previewField('vendor_email')).toContainText('Contact Email Address');
    await page.screenshot({
      path: testInfo.outputPath('03-form-preview.png'),
      fullPage: true,
    });

    // The last step, what a reviewer reads first, already offers the unsaved questions.
    await formPage.nextButton.click();
    await expect(formPage.step('review')).toHaveAttribute('aria-current', 'step');
    await expect(formPage.nextButton).toHaveCount(0);
    await expect(page.getByTestId('review-highlights')).toContainText('Contact Email Address');

    // Back two steps: the questions still hold every unsaved edit.
    await formPage.backButton.click();
    await formPage.backButton.click();
    await expect(formPage.step('questions')).toHaveAttribute('aria-current', 'step');
    await expect(formPage.labelInput(2)).toHaveValue('Contact Email Address');
    await expect(formPage.keyInput(2)).toHaveValue('vendor_email');
    await expect(formPage.saveButton).toBeEnabled();
    await formPage.save();
    await expect(formPage.saveSuccess).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('04-form-saved.png'), fullPage: true });

    // It came from the server, not from local state
    await page.reload();
    await formPage.openFormTab();
    await formPage.openStep('questions');
    await expect(formPage.labelInput(0)).toHaveValue('Business Name');
    await expect(formPage.keyInput(1)).toHaveValue('table_size');
    await expect(formPage.keyInput(2)).toHaveValue('vendor_email');
    await expect(formPage.optionInputs(1).nth(0)).toHaveValue('Half Table');
    await expect(formPage.optionInputs(1).nth(1)).toHaveValue('Full Table');
    await formPage.openStep('preview');
    await expect(formPage.previewField('business_name')).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('05-form-reloaded-from-server.png'),
      fullPage: true,
    });
  });

  /**
   * Two tabs of one organizer on the form of one draft (ADR 0024): A saves a question, then B,
   * opened before A saved, saves its own from the older copy. B's save is refused in the server's
   * words, B shows the form as A left it, and nothing of B's is stored.
   */
  test('a save from a tab opened before another saved is refused, and shows what that one saved', async ({
    authenticatedPage: pageA,
  }) => {
    const marketId = await createMarket(pageA);
    const pageB = await pageA.context().newPage();
    const formA = new ApplicationFormPage(pageA);
    const formB = new ApplicationFormPage(pageB);
    await pageB.goto(marketSetupPath(marketId, 'form'));
    await formB.openStep('questions');
    await expect(formB.builderEmpty).toBeVisible();

    await formA.openFormTab();
    await formA.openStep('questions');
    await formA.addField();
    await formA.fillLabel(0, 'Website');
    await formA.save();
    await expect(formA.saveSuccess).toBeVisible();

    await formB.addField();
    await formB.fillLabel(0, 'Instagram');
    await formB.save();

    await expect(formB.saveError).toHaveText(
      'This market changed while you were working on it, so your change was not saved. ' +
        'Reload to see the latest, then make your change again.',
    );
    await expect(formB.saveSuccess).toHaveCount(0);
    await expect(formB.labelInput(0)).toHaveValue('Website');
    await expect(formB.labelInput(1)).toHaveCount(0);
    const stored = await (
      await pageA.request.get(`${APP_API}/markets/${marketId}/application-form`)
    ).json();
    expect(
      (stored.application_form.fields as Array<{ key: string }>).map((field) => field.key),
    ).toEqual(['website']);
    await pageB.close();
  });

  /**
   * D9: once an applicant has submitted, the form is frozen for good. The builder says so
   * before the organizer touches anything, and the invariant is enforced on every route -
   * the application-form endpoint refuses with 409, and a market PUT cannot smuggle a new
   * form past it either.
   */
  test('an existing application locks the form in the builder and on every route', async ({
    authenticatedPage: page,
    playwright,
  }, testInfo) => {
    const formPage = new ApplicationFormPage(page);
    const marketId = await createMarket(page);

    // Build and save a form while the market is still applicant-free.
    await formPage.openFormTab();
    await formPage.openStep('questions');
    await formPage.addField();
    await formPage.fillLabel(0, 'Business Name');
    await formPage.save();
    await expect(formPage.saveSuccess).toBeVisible();

    // An applicant applies.
    seedApplication(marketId);

    // The builder reflects the lock before any edit is attempted. The tab's own address, with no
    // step, since a refresh keeps the step the address names (T206).
    await page.goto(marketSetupPath(marketId, 'form'));
    await formPage.steps.waitFor({ state: 'visible' });
    // A locked form opens on what is still the organizer's to change, and saves it (E33/F01/S03).
    await expect(formPage.step('review')).toHaveAttribute('aria-current', 'step');
    await expect(formPage.lockBanner).toHaveCount(0);
    const [highlighted] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().includes(`/markets/${marketId}/review-highlights`) &&
          response.request().method() === 'PUT',
      ),
      page.getByTestId('review-highlight-business_name').click(),
    ]);
    expect(highlighted.ok()).toBeTruthy();
    // The earlier steps are a click away, read-only, saying why.
    await formPage.openStep('questions');
    await expect(formPage.lockBanner).toBeVisible();
    await expect(formPage.lockBanner).toContainText('Application form is locked');
    await expect(formPage.lockBanner).toContainText('1 application has already been submitted');
    await expect(formPage.addFieldButton).toHaveCount(0);
    await expect(formPage.saveButton).toHaveCount(0);
    await expect(formPage.removeFieldButton(0)).toHaveCount(0);
    await expect(formPage.labelInput(0)).toBeDisabled();
    await expect(formPage.keyInput(0)).toBeDisabled();
    // The applicant preview still shows the form applicants are answering.
    await formPage.openStep('preview');
    await expect(formPage.previewField('business_name')).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('06-form-locked-readonly.png'),
      fullPage: true,
    });

    // The lock is an invariant of the API, not a UI courtesy
    const api = await playwright.request.newContext({
      baseURL: BACKEND_URL,
      ignoreHTTPSErrors: true,
    });
    await api.post('/login', { data: { email: TEST_USER.email, password: TEST_USER.password } });

    const tamperedForm = {
      fields: [
        { key: 'sneaky', label: 'Sneaky', type: 'text', required: false, options: [], order: 0 },
      ],
    };

    // The dedicated endpoint refuses with 409, a save from the form as it stands included.
    await expect(saveApplicationForm(api, '', marketId, tamperedForm)).rejects.toThrow(
      /Form write failed: 409 .*Application form is locked/,
    );

    // Nor is there another door: the market PUT that once carried a whole market, form and all,
    // is gone (E21/F03/S06), so a rewritten form has nowhere else to go.
    const marketBefore = await (await api.get(`/markets/${marketId}`)).json();
    const marketPut = await api.put(`/markets/${marketId}`, {
      data: { ...marketBefore.market, applicationForm: tamperedForm },
    });
    expect(marketPut.status()).toBe(405);

    // Whatever route was used, the stored form is still the one applicants see.
    const after = await (await api.get(`/markets/${marketId}/application-form`)).json();
    expect(after.editable).toBe(false);
    expect(after.lock_reason).toContain('Application form is locked');
    expect(after.application_form.fields).toHaveLength(1);
    expect(after.application_form.fields[0].key).toBe('business_name');

    await api.dispose();
  });
});
