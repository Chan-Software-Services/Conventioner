import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedDraftMarket } from './helpers/seedDraftMarket';
import { seedApplicantMarket } from './helpers/seedApplicantMarket';
import { seedApplication } from './helpers/seedApplication';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { ApplicationMonitorPage } from './pages/ApplicationMonitorPage';
import { marketScreenPath, marketSetupPath, oneByOnePath } from './helpers/marketScreens';

test.describe('What to show, and when', () => {
  test('an empty draft is told what is missing before the click, and where to fix it', async ({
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
    await page.goto(marketSetupPath(marketId, 'form'));

    await expect(page.getByTestId('phase-transition-applications')).toBeDisabled();
    const next = page.getByTestId('phase-rail-next');
    await expect(next).toContainText('To open applications: This market has no market dates.');
    const fix = page.getByTestId('phase-rail-fix');
    await expect(fix).toHaveText('Pick market dates');
    await fix.click();
    await expect(page).toHaveURL(marketSetupPath(marketId, 'setup'));
  });

  test('a CSV market speaks of its Google Form, and a form market of applications', async ({
    authenticatedPage: page,
    request,
  }) => {
    const csv = await seedDraftMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'csv',
    });
    await page.goto(marketSetupPath(csv.marketId, 'setup'));
    await expect(page.getByTestId('phase-transition-applications')).toHaveText('Begin review');
    await expect(page.getByTestId('market-bar-tab-form')).toHaveText('Questions');
    await expect(page.getByTestId('phase-rail-spine')).toContainText('Review');
    await expect(page.getByTestId('phase-rail-spine')).not.toContainText('Applications');

    const form = await seedDraftMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
      intakeMode: 'form',
    });
    await page.goto(marketSetupPath(form.marketId, 'setup'));
    await expect(page.getByTestId('phase-transition-applications')).toHaveText('Open applications');
    await expect(page.getByTestId('market-bar-tab-form')).toHaveText('Application Form');
  });

  test('the bar keeps all seven tabs, and one out of its phase says when it matters', async ({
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
    await page.goto(marketSetupPath(marketId, 'setup'));
    await expect(page.getByTestId('market-bar-tab-attendance')).toBeVisible();
    await expect(
      page.getByTestId('market-bar-tabs').locator('[data-testid^="market-bar-tab-"]'),
    ).toHaveText([
      'Market Setup',
      'Application Form',
      'Applications',
      'Assignment',
      'Attendance',
      'Tools',
      'Stats',
    ]);

    await page.getByTestId('market-bar-tab-attendance').click();
    await expect(page.getByTestId('market-tab-note')).toHaveText(
      'Opens when the market is published.',
    );
    await page.getByTestId('market-bar-tab-applications').click();
    await expect(page.getByTestId('market-tab-note')).toHaveText(
      'Applications arrive here once they open.',
    );
  });

  test('past draft the setup is settled, and a form market imports nothing', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await page.goto(marketSetupPath(marketId, 'setup'));
    await expect(page.getByTestId('plan-setup-settled')).toContainText(
      'The setup is settled: it cannot change once applications have opened',
    );
    await expect(page.getByTestId('plan-setup-settled')).toContainText('go back to draft');
    await expect(page.locator('fieldset.plan-body')).toHaveAttribute('disabled', '');

    await page.goto(marketSetupPath(marketId, 'form'));
    await page.getByTestId('form-step-questions').click();
    await expect(page.getByTestId('form-builder-lock-banner')).toContainText(
      'The application form is fixed: it cannot change once applications have opened',
    );

    await page.goto(marketSetupPath(marketId, 'applications'));
    await expect(page.getByTestId('market-setup-applications-condition')).toBeVisible();
    await expect(page.getByTestId('market-setup-import-button')).toHaveCount(0);
  });

  test('past draft the layout offers the upload, and says the layout follows the plan', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    await page.goto(marketScreenPath(marketId, 'layout'));
    await expect(page.getByTestId('layout-follows-plan')).toContainText(
      'This layout follows the plan',
    );
    await expect(page.getByTestId('layout-setup-settled')).toHaveCount(0);
    await expect(page.getByTestId('floorplan-upload-dropzone')).toBeVisible();
    await expect(page.getByTestId('layout-no-floorplan')).toHaveCount(0);
    await page.getByRole('link', { name: 'Back to Market Setup' }).click();
    await expect(page).toHaveURL(marketSetupPath(marketId, 'setup'));
  });

  test('each tab past its phase says why, in the words of its path', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedAssignedMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { run: false },
    );
    await page.goto(marketSetupPath(marketId, 'setup'));
    await expect(page.getByTestId('plan-setup-settled')).toContainText(
      'The setup is settled: it cannot change once its responses have been imported',
    );
    await page.goto(marketSetupPath(marketId, 'form'));
    await page.getByTestId('form-step-questions').click();
    await expect(page.getByTestId('form-builder-lock-banner')).toContainText(
      'The questions are fixed: they cannot change once its responses have been imported',
    );
    await page.goto(marketSetupPath(marketId, 'applications'));
    await expect(page.getByTestId('applications-toolbar')).toBeVisible();
    await expect(page.getByTestId('market-setup-applications-condition')).toHaveCount(0);
  });

  test('a move the server would refuse says why in the menu', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    seedApplication(marketId, 'someone@example.com');
    await page.goto(marketSetupPath(marketId, 'applications'));

    await page.getByTestId('phase-rail-menu-button').click();
    const reopen = page.getByTestId('phase-transition-draft');
    await expect(reopen).toHaveAttribute('aria-disabled', 'true');
    await expect(reopen.getByTestId('phase-transition-reason')).toContainText(
      'cannot return to draft',
    );
    await reopen.click({ force: true });
    await expect(page.getByTestId('phase-rail-blockers')).toHaveCount(0);
    await expect(page.getByTestId('phase-rail-current')).toHaveText('Applications');
  });

  test('deciding the last application opens the way to assignment, with no reload', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedApplicantMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
    );
    seedApplication(marketId, 'last@example.com');
    await page.goto(oneByOnePath(marketId));
    const begin = page.getByTestId('phase-transition-assignment');
    await expect(begin).toBeDisabled();

    await new ApplicationMonitorPage(page).approve('last@example.com');

    await expect(begin).toBeEnabled();
  });

  test('before a run nothing is shown as assigned', async ({
    authenticatedPage: page,
    request,
  }) => {
    const { marketId } = await seedAssignedMarket(
      request,
      BACKEND_URL,
      TEST_USER.email,
      TEST_USER.password,
      { run: false },
    );
    await page.goto(marketScreenPath(marketId, 'assignments'));
    await expect(page.getByTestId('result-empty')).toContainText('Nothing assigned yet');
    await expect(page.getByTestId('phase-rail-next')).toHaveText(
      /Set the rules and allocate tables\./,
    );
    await expect(page.getByTestId('phase-transition-market_days')).toBeDisabled();

    await page.goto(marketScreenPath(marketId, 'vendors'));
    const empty = page.getByTestId('vendors-empty');
    await expect(empty).toContainText('Nothing assigned yet');
    await expect(page.getByTestId('vendors-summary')).toHaveText('2 vendors');
    await expect(page.getByTestId('vendors-list-item')).toHaveCount(2);
    await expect(page.getByTestId('vendor-date-count')).toHaveCount(0);
    await empty.getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`/markets/${marketId}/settings$`));
  });
});
