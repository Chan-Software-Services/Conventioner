import type { Page } from '@playwright/test';
import {
  test,
  expect,
  TEST_USER,
  BACKEND_URL,
  LoginPage,
  OrganizationsPage,
  VendorPage,
} from './fixtures';
import { calendarToday, forgetSignInAttempts, signInOnThePage } from './helpers/vendorSignIn';
import {
  marketPagePath,
  marketScreenPath,
  marketSetupPath,
  vendorPagePath,
} from './helpers/marketScreens';
import { TablesPage } from './pages/TablesPage';
import { namelessControls } from './helpers/accessibleNames';
import {
  createApplicantLoginChallenge,
  planSetupObject,
  seedApplicantMarket,
} from './helpers/seedApplicantMarket';
import {
  seedLayout,
  seedPublishedMarketWithAssignments,
  UPPER_HALL_TABLES,
  UPPER_HALL_ZONES,
} from './helpers/seeds';
import { LayoutPage } from './pages/LayoutPage';
import { CsvImportPage } from './pages/CsvImportPage';
import { seedPhaseMarket } from './helpers/seedPhaseMarket';
import { savePlan } from './helpers/savePlan';
import { mongoEval } from './helpers/mongo';
import { saveApplicationForm } from './helpers/saveApplicationForm';
import { letVendorsCheckThemselvesIn } from './helpers/selfCheckIn';

/**
 * Every control can be reached and named by assistive technology (bug 44; E26/F10/S03).
 *
 * The plan's name fields, the sign-in code and a form preview's checkbox were announced as nothing;
 * "More…" opened a list of plain buttons, not a menu; the sign-in page's tabs were buttons, not a
 * tab list; and the floorplan choice was not a dialog at all.
 */
const GOLD = { id: 1, name: 'Gold' };

test('every field on the plan, the rules and the form preview has a name', async ({
  authenticatedPage: page,
  request,
}) => {
  // Vendors apply on its page, so its form has all four steps, the preview among them.
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  await saveApplicationForm(request, BACKEND_URL, marketId, {
    fields: [
      { key: 'business_name', label: 'Business name', type: 'text', required: true, order: 0 },
      { key: 'insured', label: 'I have insurance', type: 'checkbox', required: false, order: 1 },
      {
        key: 'craft',
        label: 'Craft',
        type: 'select',
        required: true,
        order: 2,
        options: ['Ceramics', 'Prints'],
      },
    ],
  });
  // One rule of each kind, so every control a rule draws is on screen: with none, the walk saw the
  // card's "Add a rule" and nothing else, and every control inside a rule went unnamed (E26 re-walk).
  await savePlan(request, BACKEND_URL, TEST_USER.email, marketId, {
    priority: [
      { id: 1, target: 'application.submitted_at', ordering: [], direction: 'ascending' },
      { id: 2, target: 'craft', ordering: ['Ceramics'], direction: null },
    ],
    marketDates: [{ date: '2099-05-01' }],
    tiers: [GOLD],
    locations: [{ name: 'Main Hall' }],
    sections: [{ name: 'Hall A', location: { name: 'Main Hall' }, tier: GOLD, count: 4 }],
    assignmentOptions: { maxAssignmentsPerVendor: null, maxHalfTableProportionPerSection: 50 },
    // A price group with a condition, so its name, prices and condition are walked (E43/F01/S02).
    pricing: {
      currency: 'CAD',
      halfTablePercent: 50,
      groups: [
        {
          name: 'Ceramicists',
          conditions: [{ key: 'craft', answers: ['Ceramics'] }],
          prices: [{ tier: 'Gold', cents: 2000 }],
        },
      ],
      everyoneElse: [{ tier: 'Gold', cents: 3500 }],
    },
  });

  for (const tab of ['setup', 'settings', 'form']) {
    await page.goto(marketSetupPath(marketId, tab));
    await expect(page.getByTestId('market-bar-title')).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(await namelessControls(page), `the ${tab} page`).toEqual([]);
  }

  // The form tab is four steps, each drawing its own controls (E33/F01/S01): walk every one, and
  // the header says which is open to assistive technology.
  await page.goto(marketSetupPath(marketId, 'form'));
  const steps = page.getByRole('navigation', { name: 'Application form setup' });
  for (const step of ['Essential questions', 'Your questions', 'Preview', 'Review setup']) {
    await steps.getByRole('button', { name: step }).click();
    await expect(steps.getByRole('button', { name: step })).toHaveAttribute('aria-current', 'step');
    await page.waitForLoadState('networkidle');
    expect(await namelessControls(page), `the form's ${step} step`).toEqual([]);
  }

  // Removing a rule, or one of its answers, is a named button a keyboard reaches.
  await page.goto(marketSetupPath(marketId, 'settings'));
  await expect(page.getByTestId('priority-rule-row')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Remove rule 2' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove Ceramics from rule 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove rule 1' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('priority-rule-row')).toHaveCount(1);
});

test('the sign-in page is a tab list, and every field on it has a name', async ({ page }) => {
  await page.goto('/login');
  const tabs = page.getByRole('tablist');
  await expect(tabs.getByRole('tab')).toHaveCount(3);
  await expect(tabs.getByRole('tab', { name: 'Sign in' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel')).toBeVisible();
  expect(await namelessControls(page), 'sign in').toEqual([]);

  await tabs.getByRole('tab', { name: 'Register' }).click();
  await expect(tabs.getByRole('tab', { name: 'Register' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(await namelessControls(page), 'register').toEqual([]);

  const login = new LoginPage(page);
  await tabs.getByRole('tab', { name: 'Sign-in code' }).click();
  await login.otpEmailInput.fill(`nobody-${Date.now()}@example.com`);
  await login.otpSubmitButton.click();
  await expect(login.otpCodeInput).toBeVisible();
  expect(await namelessControls(page), 'sign-in code').toEqual([]);
});

test('every field a vendor meets has a name, from signing in to applying', async ({
  page,
  request,
}) => {
  const { marketId, marketSlug } = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject() },
  );
  const vendor = `vendor-${Date.now()}@example.com`;
  await page.goto(vendorPagePath(marketSlug));
  await expect(page.getByTestId('vendor-sign-in-email-input')).toBeVisible();
  expect(await namelessControls(page), 'email step').toEqual([]);

  await page.getByTestId('vendor-sign-in-email-input').fill(vendor);
  await page.getByTestId('vendor-sign-in-request-btn').click();
  await expect(page.getByTestId('vendor-sign-in-code-input')).toBeVisible();
  expect(await namelessControls(page), 'code step').toEqual([]);

  // Email is off on this stack, so the code the vendor would read is planted in its place.
  createApplicantLoginChallenge(marketId, vendor, '135790');
  await page.getByTestId('vendor-sign-in-code-input').fill('135790');
  await page.getByTestId('vendor-sign-in-verify-btn').click();
  await expect(page.getByTestId('vendor-page-apply-btn')).toBeVisible();
  expect(await namelessControls(page), 'the vendor page, signed in').toEqual([]);
  await page.getByTestId('vendor-page-apply-btn').click();
  await expect(page.getByTestId('apply-form')).toBeVisible();
  expect(await namelessControls(page), 'the application form').toEqual([]);
});

/**
 * The links and buttons on screen that read as nothing: `namelessControls` counts form fields, and
 * the market page's controls are links. Each one's name is the one its accessibility snapshot
 * gives, `- link "Apply"`, which is the name a screen reader says.
 */
async function namelessLinksAndButtons(page: Page): Promise<string[]> {
  const nameless: string[] = [];
  for (const control of await page.getByRole('link').or(page.getByRole('button')).all()) {
    if (!(await control.isVisible())) continue;
    const [first] = (await control.ariaSnapshot()).split('\n');
    if (!/^- (link|button) "[^"]*\S/.test(first)) nameless.push(first);
  }
  return nameless;
}

test('every control of the market page has a name, its call and a notice', async ({
  page,
  request,
}) => {
  // The market's own address (T469): the call while it takes applications, a notice once not.
  const { marketId, marketSlug } = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject() },
  );
  await page.goto(marketPagePath(marketSlug));
  await expect(page.getByTestId('market-page-apply')).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(await namelessControls(page), 'the market page, its call').toEqual([]);
  expect(await namelessLinksAndButtons(page), 'the market page, its call').toEqual([]);
  await expect(page.getByTestId('market-page-apply')).toHaveAccessibleName('Apply');
  await expect(page.getByTestId('market-page-sign-in')).toHaveAccessibleName('Sign in');

  const stopped = await request.post(`${BACKEND_URL}/markets/${marketId}/applications-stopped`, {
    data: { stopped: true },
  });
  expect(stopped.ok(), await stopped.text()).toBeTruthy();
  await page.goto(marketPagePath(marketSlug));
  await expect(page.getByTestId('market-page-vendor-link')).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(await namelessControls(page), 'the market page, a notice').toEqual([]);
  expect(await namelessLinksAndButtons(page), 'the market page, a notice').toEqual([]);
  await expect(page.getByTestId('market-page-vendor-link')).toHaveAccessibleName('Vendor sign-in');
});

test('"More…" is a menu that opens into its items and closes back to its button', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  await page.goto(marketSetupPath(marketId, 'applications'));
  const more = page.getByTestId('phase-rail-menu-button');
  await expect(more).toHaveAttribute('aria-haspopup', 'menu');
  await expect(more).toHaveAttribute('aria-expanded', 'false');

  await more.click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  const items = menu.getByRole('menuitem');
  expect(await items.count()).toBeGreaterThan(0);
  await expect(items.first()).toBeFocused();

  // Arrow keys walk the items; Escape closes the menu and hands focus back.
  if ((await items.count()) > 1) {
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
});

test('every field on every other organizer screen and dialog has a name', async ({
  authenticatedPage: page,
  request,
}) => {
  test.setTimeout(120_000);
  const published = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  const named = async (where: string) => expect(await namelessControls(page), where).toEqual([]);

  await page.goto('/markets');
  await expect(page.getByTestId('markets-create-button')).toBeVisible();
  await named('the markets list');
  await page.getByTestId('markets-create-button').click();
  await expect(page.getByTestId('new-market-name-input')).toBeVisible();
  await named('the new-market dialog');
  await page.keyboard.press('Escape');

  await page.goto(`/markets?q=${encodeURIComponent(published.marketName)}`);
  await page.getByTestId('market-card-manage-button').click();
  await page.getByTestId('manage-market-add-user-button').click();
  await expect(page.getByTestId('manage-market-add-user-input')).toBeVisible();
  // Its History section's filters, and an entry opened to its before and after (E40/F01/S03).
  await page.getByTestId('manage-market-history-toggle').click();
  await page.getByTestId('market-history-toggle').first().click();
  await expect(page.getByTestId('market-history-changes')).toBeVisible();
  await named('Manage market');
  // Its Permissions dialog, over it, and a row's confirmation (E39/F01/S04, T217).
  await page.getByTestId('manage-market-permissions-open').click();
  await expect(page.getByTestId('manage-market-permission-select').first()).toBeVisible();
  await named('Permissions');
  await page.getByTestId('manage-market-permission-select').first().selectOption('owner');
  await expect(page.getByTestId('manage-market-permission-confirm-window')).toBeVisible();
  await named("a change to Manage market's permissions");
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  await page.goto('/organizations');
  await page.getByTestId('organizations-manage-button').first().click();
  await new OrganizationsPage(page).waitForManageOverlay();
  // Its History section, an entry opened to its before and after (E40/F02/S01).
  await page.getByTestId('manage-org-history-toggle').click();
  await page.getByTestId('org-history-toggle').first().click();
  await expect(page.getByTestId('org-history-changes')).toBeVisible();
  await named('Manage organization');
  // Its default permissions for new markets, a dialog over it, and a row's confirmation
  // (E39/F02/S01, T217).
  await page.getByTestId('manage-org-permissions-open').click();
  await expect(page.getByTestId('manage-org-permission-select').first()).toBeVisible();
  await named('Default permissions');
  await page.getByTestId('manage-org-permission-select').first().selectOption('owner');
  await expect(page.getByTestId('manage-org-permission-confirm-window')).toBeVisible();
  await named("a change to Manage organization's default permissions");
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByTestId('organizations-create-button').click();
  await named('the new-organization dialog');
  await page.keyboard.press('Escape');

  for (const screen of ['assignments', 'vendors', 'attendance'] as const) {
    // With a filter set, so its chip and "Clear all" are walked too (E28/F02/S02).
    const filtered = screen === 'attendance' ? '' : '?choice=full';
    await page.goto(`${marketScreenPath(published.marketId, screen)}${filtered}`);
    await expect(page.getByTestId('market-bar-title')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await named(screen);
  }

  // The export, with "Placed" chosen so a seat's section, tier and size are walked too (E42/F01/S01).
  await page.goto(marketScreenPath(published.marketId, 'vendors'));
  await page.getByTestId('vendors-export-button').click();
  await expect(page.getByTestId('vendor-export-summary')).not.toBeEmpty();
  await page.getByTestId('vendor-export-filters-toggle').click();
  await page.getByTestId('vendor-export-placed').selectOption('placed');
  await named('the export dialog');
  await page.keyboard.press('Escape');

  // Assignment history, opened with the run's entry in it (E35/F03/S03, T224).
  const tables = new TablesPage(page);
  await tables.goto(published.marketId);
  await tables.openHistory();
  await expect(tables.historyEntries.first()).toBeVisible();
  await named('the assignment history');
  await page.keyboard.press('Escape');
});

test("every field of a vendor's check-in has a name", async ({ page, request }) => {
  // On their vendor page, on the market's day (ADR 0022): the door code is typed in a field.
  forgetSignInAttempts();
  const vendor = `named-check-in-${Date.now()}@example.com`;
  // Its day is reckoned from one instant, at which the page's clock is held: a run that passes
  // midnight after the seed would find no today card, and so no door code's field.
  const seededAt = new Date();
  const seed = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { marketDate: calendarToday(seededAt), vendors: [vendor] },
  );
  // The check-in's field stands only where the market lets vendors check themselves in (T496).
  await letVendorsCheckThemselvesIn(request, seed.marketId);
  await page.clock.setFixedTime(seededAt);
  const vendorPage = new VendorPage(page);
  await vendorPage.goto(seed.marketSlug);
  await signInOnThePage(vendorPage, seed.marketId, vendor);
  await expect(vendorPage.doorCodeInput).toBeVisible();
  expect(await namelessControls(page), "today's check-in").toEqual([]);
});

test('every field of the import has a name', async ({ authenticatedPage: page, request }) => {
  const { marketId } = await seedApplicantMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { setupObject: planSetupObject(), intakeMode: 'csv' },
  );
  const importPage = new CsvImportPage(page);
  await page.goto(marketScreenPath(marketId, 'import'));
  await importPage.chooseFile(
    [
      'Timestamp,Email Address,Which days can you attend?,Rank the sections [Main Hall],Rank the sections [Garden]',
      '2026/05/02 9:14:03,nadia@ember.test,Saturday one,1st,2nd',
    ].join('\n'),
  );
  await expect(importPage.columnRows.first()).toBeVisible();
  await importPage.targetSelectAt(2).pick('essential_available_dates');
  expect(await namelessControls(page), 'the mapping step').toEqual([]);
});

test("every control of a layout's upload and its calibration has a name", async ({
  authenticatedPage: page,
  request,
}) => {
  // Upper Hall's floorplan uploaded and not yet calibrated; Lower Hall's not yet uploaded (T257).
  const seeded = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    layout: true,
  });
  const layout = new LayoutPage(page);

  await layout.goto(seeded.marketId, seeded.lower.id);
  await expect(layout.uploadDropzone).toBeVisible();
  expect(await namelessControls(page), 'the upload').toEqual([]);

  await layout.goto(seeded.marketId, seeded.upper.id);
  await expect(layout.calibrationMap).toBeVisible();
  await expect(layout.calibrationMap).toHaveAccessibleName("Upper Hall's floorplan");
  await expect(layout.length).toHaveAccessibleName('Length');
  await expect(layout.unit).toHaveAccessibleName('Unit');
  expect(await namelessControls(page), 'the calibration').toEqual([]);
});

test("every table of a layout's map has a name, and the map its own", async ({
  authenticatedPage: page,
  request,
}) => {
  // Upper Hall laid out: tables of two sections and one of none, each a button (T257).
  const seeded = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    metresAcross: 30,
    tables: UPPER_HALL_TABLES,
    zones: UPPER_HALL_ZONES,
  });
  const layout = new LayoutPage(page);

  await layout.goto(seeded.marketId, seeded.upper.id);
  await expect(layout.tables).toHaveCount(UPPER_HALL_TABLES.length);
  await expect(layout.map).toHaveAccessibleName('Upper Hall layout, 20 tables');
  await expect(layout.table('Gold row 13, Standard 6 ft')).toBeVisible();
  await expect(layout.table('Table in no section, Standard 6 ft')).toBeVisible();
  expect(await namelessControls(page), 'the map').toEqual([]);
});

test("every control of Fill an area's tool card and its dialog has a name", async ({
  authenticatedPage: page,
  request,
}) => {
  const seeded = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    metresAcross: 30,
    tables: UPPER_HALL_TABLES,
    zones: UPPER_HALL_ZONES,
  });
  const layout = new LayoutPage(page);

  await layout.goto(seeded.marketId, seeded.upper.id);
  await expect(layout.tables).toHaveCount(UPPER_HALL_TABLES.length);
  await layout.toolFill.click();
  await expect(layout.toolFill).toHaveAttribute('aria-pressed', 'true');
  await expect(layout.fillView).toHaveAccessibleName('Fill what is in view');
  expect(await namelessControls(page), "Fill an area's tool card").toEqual([]);

  await layout.fillView.click();
  await expect(layout.fillDialog).toBeVisible();
  await expect(layout.fillSection).toHaveAccessibleName('Section');
  await expect(layout.fillType).toHaveAccessibleName('Table type');
  await expect(page.getByRole('group', { name: 'How many' })).toBeVisible();
  await expect(layout.fillCountChoice).toHaveAccessibleName('This many');
  await expect(layout.fillCount).toHaveAccessibleName('Number of tables');
  await expect(layout.fillFitChoice).toHaveAccessibleName('As many as fit');
  await expect(layout.fillDirection).toHaveAccessibleName('Direction');
  await expect(layout.fillAisle).toHaveAccessibleName('Aisle (cm)');
  await expect(layout.fillInView).toHaveAccessibleName('Fill what is in view');
  await expect(layout.fillSubmit).toHaveAccessibleName('Fill');
  expect(await namelessControls(page), 'the dialog').toEqual([]);
});

test('every control of a vendor notes panel has a name, wherever it opens', async ({
  authenticatedPage: page,
  request,
}) => {
  // A row carrying each kind of note (E31/F04/S04): the walk only sees what it seeds (bug 50).
  const seed = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  mongoEval(
    `db.applications.updateOne({market_id:${JSON.stringify(seed.marketId)}, applicant_email:"alice@example.com"}, {$set:{"form_data.essential_request":"An extra chair"}}); db.vendor_notes.insertOne({market_id:${JSON.stringify(seed.marketId)}, vendor_email:"alice@example.com", note:"Chair set aside", from_sheet:"Paid"})`,
  );

  await page.goto(marketScreenPath(seed.marketId, 'attendance'));
  await page.getByTestId('attendance-notes-alice@example.com-summary').click();
  await expect(page.getByTestId('attendance-notes-alice@example.com-sheet')).toBeVisible();
  expect(await namelessControls(page), 'the door, with notes open').toEqual([]);

  await page.goto(`${marketScreenPath(seed.marketId, 'vendors')}?vendor=alice%40example.com`);
  await expect(page.getByTestId('vendors-detail-notes-sheet')).toBeVisible();
  // Every tab of the drawer, each its own controls (E35/F01/S01).
  for (const tab of ['application', 'assignments', 'history']) {
    await page.getByTestId(`vendor-drawer-tab-${tab}`).click();
    await expect(page.getByTestId(`vendor-drawer-panel-${tab}`)).toBeVisible();
    expect(await namelessControls(page), `a vendor's panel, ${tab}`).toEqual([]);
  }

  await page.getByTestId('vendors-detail-notes-note-input').fill('Chair taken');
  await page.getByTestId('vendors-detail-close').click();
  await expect(page.getByTestId('unsaved-work-submit-button')).toBeVisible();
  expect(await namelessControls(page), 'the question over a note not saved').toEqual([]);
  expect(await namelessLinksAndButtons(page), 'the question over a note not saved').toEqual([]);
});

test("every control of a layout's zones card, Floorplan menu and Layout settings, and the types' dialogs, has a name", async ({
  authenticatedPage: page,
  request,
}) => {
  const seeded = await seedLayout(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    metresAcross: 30,
    tables: UPPER_HALL_TABLES,
    zones: UPPER_HALL_ZONES,
  });
  const layout = new LayoutPage(page);

  await layout.goto(seeded.marketId, seeded.upper.id);
  await expect(layout.tables).toHaveCount(UPPER_HALL_TABLES.length);
  await layout.toolZone.click();
  await expect(layout.toolZone).toHaveAttribute('aria-pressed', 'true');
  await expect(layout.zoneLabels.first()).toHaveAccessibleName('Name of zone 1');
  await expect(layout.shortcutsToggle).toHaveAccessibleName('Keyboard shortcuts');
  await expect(layout.viewMenuButton).toHaveAccessibleName('Floorplan');
  expect(await namelessControls(page), 'the page, the zones card').toEqual([]);

  await layout.openViewMenu();
  await expect(layout.viewShowImage).toHaveAccessibleName('Show the floorplan');
  await expect(layout.viewGrey).toHaveAccessibleName('Greyscale');
  await expect(layout.viewFaded).toHaveAccessibleName('Faded');
  expect(await namelessControls(page), 'the Floorplan menu').toEqual([]);
  await page.keyboard.press('Escape');

  await layout.showShortcuts();
  await expect(layout.shortcutsClose).toHaveAccessibleName('Hide the keyboard shortcuts');
  expect(await namelessControls(page), 'the shortcuts').toEqual([]);

  await layout.openSettings();
  await expect(
    layout.typesCard.getByRole('button', { name: 'Edit or remove Standard 6 ft' }),
  ).toBeVisible();
  await expect(layout.replaceImage).toHaveAccessibleName('Replace the image');
  expect(await namelessControls(page), 'Layout settings').toEqual([]);

  await layout.typesAdd.click();
  await expect(layout.typeDialog).toBeVisible();
  await expect(layout.typeName).toHaveAccessibleName('Name');
  await expect(layout.typeWidth).toHaveAccessibleName('Width');
  await expect(layout.typeDepth).toHaveAccessibleName('Depth');
  await expect(layout.typeUnit).toHaveAccessibleName('Unit');
  expect(await namelessControls(page), 'the type dialog').toEqual([]);
  await layout.typeCancel.click();

  await layout.typesSave.click();
  await expect(layout.saveTypesName).toHaveAccessibleName('Name');
  expect(await namelessControls(page), 'the save dialog').toEqual([]);
  await page.keyboard.press('Escape');

  await layout.typesUseSaved.click();
  await expect(layout.savedTypesDialog).toBeVisible();
  await expect(
    layout.savedTypesDialog
      .getByText(/Listing the saved types|Saved types|No table types are saved/)
      .first(),
  ).toBeVisible();
  expect(await namelessControls(page), 'the saved types dialog').toEqual([]);
});
