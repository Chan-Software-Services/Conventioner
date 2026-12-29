import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { ManageMarketPage } from './pages/ManageMarketPage';
import { VendorsPage } from './pages/VendorsPage';
import { completePlan, loginViaApi } from './helpers/seeds';
import { savePlan } from './helpers/savePlan';
import { approvedVendorApplication, insertApplications } from './helpers/seedApplication';
import { seedPhaseMarket, transitionMarket } from './helpers/seedPhaseMarket';
import { uniqueMarketName } from './helpers/uniqueName';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { grantMarketRole } from './helpers/grantMarketRole';
import { putVerdict } from './helpers/putVerdict';

test.use({ viewport: { width: 1440, height: 900 } });

const COLLEAGUE = { email: 'e2e-history-colleague@example.com', password: 'e2epassword123' };
const VENDOR = 'e2e-history-vendor@example.com';
const VENDOR_NAME = 'Hollis Vendor';
const RENAMES_THAT_END_THE_FIRST_PAGE_OF_25 = 20;
const WHOLE_HISTORY = Object.values({
  form: 1,
  reviewSetupDecisions: 2,
  setupChange: 1,
  renames: RENAMES_THAT_END_THE_FIRST_PAGE_OF_25,
  phaseMoves: 2,
  verdict: 1,
  assignment: 1,
  colleaguesInvitation: 1,
  roles: 2,
}).reduce((sum, entries) => sum + entries, 0);
const INVITATION_ACCEPTED_ROLE_AND_ITS_CHANGE = 3;
const PAGE = 25;
const PAGED_LIST_MOST_HEIGHT_PX = 28 * 16;

const TALL_ENOUGH_FOR_THE_WHOLE_BOX_PX = 1600;
const PAGES_A_STALLED_LIST_ASKS_FOR = 2;

test.beforeAll(() => ensureVerifiedUser(COLLEAGUE.email, COLLEAGUE.password));

async function ok(response: Awaited<ReturnType<APIRequestContext['put']>>) {
  expect(response.ok(), await response.text()).toBeTruthy();
}

async function seedAHistory(request: APIRequestContext) {
  await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  const org = await request.post(`${BACKEND_URL}/organizations`, {
    data: { name: uniqueMarketName('Example History Org') },
  });
  await ok(org);
  const orgId = (await org.json()).organization_id as string;
  const seed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    orgId,
  });
  const plan = completePlan();
  await savePlan(request, BACKEND_URL, TEST_USER.email, seed.marketId, {
    ...plan,
    sections: plan.sections.map((section) => ({ ...section, count: 6 })),
  });
  let marketName = seed.marketName;
  for (let n = 1; n <= RENAMES_THAT_END_THE_FIRST_PAGE_OF_25; n++) {
    marketName = `${seed.marketName} ${n}`;
    await ok(
      await request.put(`${BACKEND_URL}/markets/${seed.marketId}/name`, {
        data: { name: marketName },
      }),
    );
  }
  const application = {
    ...approvedVendorApplication(seed.marketId, VENDOR, {
      dates: [plan.marketDates[0].date],
      tiers: ['Gold'],
      fullName: VENDOR_NAME,
    }),
    status: 'open',
  };
  insertApplications([application]);
  const applicationId = application.id;
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, seed.marketId, 'applications');
  await ok(
    await putVerdict(request, BACKEND_URL, seed.marketId, applicationId, {
      status: 'reviewer_approved',
    }),
  );
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, seed.marketId, 'assignment');
  await ok(
    await request.put(`${BACKEND_URL}/markets/${seed.marketId}/placements`, {
      data: {
        email: VENDOR,
        date: plan.marketDates[0].date,
        table_code: 'Hall A 1',
        table_choice: 'Full Table',
      },
    }),
  );
  await grantMarketRole(request, seed.marketId, COLLEAGUE, 'editor');
  const colleagueId = await request
    .get(`${BACKEND_URL}/markets/${seed.marketId}`)
    .then(async (response) => {
      const { market } = (await response.json()) as {
        market: { peopleWithAccess: Array<{ userId: string; email: string }> };
      };
      return market.peopleWithAccess.find((person) => person.email === COLLEAGUE.email)?.userId;
    });
  await ok(
    await request.put(`${BACKEND_URL}/markets/${seed.marketId}/roles/${colleagueId}`, {
      data: { role: 'viewer' },
    }),
  );
  return { marketId: seed.marketId, marketName };
}

async function openManage(page: Page, marketName: string): Promise<ManageMarketPage> {
  await page.goto(`/markets?q=${encodeURIComponent(marketName)}`);
  await page.getByTestId('market-card-manage-button').click();
  const manage = new ManageMarketPage(page);
  await manage.waitForOverlay();
  await expect(manage.history).toBeVisible();
  await expect(manage.historySentences).toHaveCount(0);
  await manage.openHistory();
  return manage;
}

test('every kind of change reads as a sentence, newest first, and older ones come as the list ends', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketName } = await seedAHistory(request);
  const manage = await openManage(page, marketName);
  const me = TEST_USER.email;

  await expect(manage.historySentences).toHaveCount(PAGE);
  const first = await manage.historySentences.allInnerTexts();
  expect(first.slice(0, 6)).toEqual([
    `${me} changed ${COLLEAGUE.email} from Editor to Viewer`,
    `${me} gave ${COLLEAGUE.email} the Editor role, which they accepted`,
    `${me} invited ${COLLEAGUE.email} as an Editor`,
    expect.stringMatching(
      new RegExp(
        `^${me} assigned ${VENDOR_NAME} ${VENDOR} at Hall A 1 \\(Full Table\\) on May 1, 2099$`,
      ),
    ),
    `${me} moved the market from Review to Assignment`,
    `${me} set ${VENDOR_NAME} ${VENDOR} to Approved`,
  ]);
  expect(first).not.toContain(`${me} changed Market Setup: sections`);

  await expect(manage.history).not.toContainText('Load more');
  await manage.scrollHistoryToEnd();
  await expect(manage.historySentences).toHaveCount(WHOLE_HISTORY);
  const all = await manage.historySentences.allInnerTexts();
  expect(all.slice(0, PAGE)).toEqual(first);
  expect(all.slice(-4)).toEqual([
    `${me} changed Market Setup: sections`,
    `${me} decided no automatic rejections`,
    `${me} decided nothing leads the card`,
    `${me} changed the application form`,
  ]);
  await expect(manage.historySentinel).toHaveCount(0);
  await expect(manage.window).toBeVisible();

  const roleChange = await manage.openHistoryEntry(0);
  await expect(roleChange).toContainText('Role');
  await expect(roleChange).toContainText('Editor');
  await expect(roleChange).toContainText('Viewer');
});

test('the list stands in a box one height, its shade says there is more, and the dialog stays', async ({
  authenticatedPage: page,
  request,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { marketName } = await seedAHistory(request);
  const manage = await openManage(page, marketName);
  await expect(manage.historySentences).toHaveCount(PAGE);

  const height = await manage.historyBox.evaluate((box) => box.clientHeight);
  expect(height).toBeLessThanOrEqual(PAGED_LIST_MOST_HEIGHT_PX);
  await expect(manage.historyBoxShadeBottom).toBeVisible();
  await manage.showHistoryBox();
  const windowBefore = await manage.window.boundingBox();
  const filter = manage.historyKind;
  const filterBefore = await filter.boundingBox();

  await manage.scrollHistoryToEnd();
  await expect(manage.historySentences).toHaveCount(WHOLE_HISTORY);

  expect(await manage.historyBox.evaluate((box) => box.clientHeight)).toBe(height);
  expect(await manage.window.boundingBox()).toEqual(windowBefore);
  expect(await filter.boundingBox()).toEqual(filterBefore);
  await expect(filter).toBeInViewport({ ratio: 1 });
  await expect(manage.historyWho.field).toBeInViewport({ ratio: 1 });
  await expect(manage.historyBox).toBeInViewport({ ratio: 1 });

  await manage.scrollHistoryToEnd();
  await expect(manage.historyBoxShadeBottom).toHaveCount(0);
  await expect(manage.historyBoxShadeTop).toBeVisible();
});

test('a scroll past the end of the box carries on to the dialog', async ({
  authenticatedPage: page,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { marketName } = await seedAHistory(request);
  const manage = await openManage(page, marketName);
  await manage.scrollHistoryToEnd();
  await expect(manage.historySentences).toHaveCount(WHOLE_HISTORY);
  await manage.scrollHistoryToEnd();
  await expect(manage.historyBoxShadeBottom).toHaveCount(0);

  const scrolled = () => manage.body.evaluate((element) => element.scrollTop);
  const before = await scrolled();
  await manage.historyBox.hover();

  await expect(async () => {
    await page.mouse.wheel(0, 200);
    expect(await scrolled()).toBeGreaterThan(before);
  }).toPass({ timeout: 10_000 });
});

test('a short history is only as tall as it is, with no shade and nothing to fetch', async ({
  authenticatedPage: page,
  request,
}) => {
  const seed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    intakeMode: 'form',
  });
  const manage = await openManage(page, seed.marketName);
  await expect(manage.historySentences.first()).toBeVisible();

  const { clientHeight, scrollHeight } = await manage.historyBox.evaluate((box) => ({
    clientHeight: box.clientHeight,
    scrollHeight: box.scrollHeight,
  }));
  expect(clientHeight).toBe(scrollHeight);
  expect(clientHeight).toBeLessThan(PAGED_LIST_MOST_HEIGHT_PX);
  await expect(manage.historyBoxShadeBottom).toHaveCount(0);
  await expect(manage.historySentinel).toHaveCount(0);
});

async function serveShortPages(page: Page, request: APIRequestContext, marketId: string) {
  const whole = (await (
    await request.get(`${BACKEND_URL}/markets/${marketId}/history`)
  ).json()) as { entries: unknown[]; vendorNames: unknown };
  const asked: string[] = [];
  const served = {
    whole: whole.entries.length,
    asked,
    held: Promise.resolve(),
    release: () => {},
    hold() {
      served.held = new Promise<void>((resolve) => {
        served.release = resolve;
      });
    },
  };
  await page.route(/\/markets\/[^/]+\/history(\?|$)/, async (route) => {
    const before = new URL(route.request().url()).searchParams.get('before');
    asked.push(before ?? '');
    if (before) await served.held;
    const from = Number(before ?? 0);
    await route.fulfill({
      json: {
        entries: whole.entries.slice(from, from + 2),
        next: from + 2 < whole.entries.length ? String(from + 2) : null,
        vendorNames: whole.vendorNames,
        actors: [],
        groups: [],
      },
    });
  });
  return served;
}

const twoFramesForAnObserverToReport = (page: Page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

test('a page too short to fill the box still leads to the next one', async ({
  authenticatedPage: page,
  request,
}) => {
  await page.setViewportSize({ width: 1280, height: TALL_ENOUGH_FOR_THE_WHOLE_BOX_PX });
  const { marketId, marketName } = await seedAHistory(request);
  const served = await serveShortPages(page, request, marketId);
  const manage = await openManage(page, marketName);

  await expect
    .poll(() => manage.historyBox.evaluate((box) => box.scrollHeight > box.clientHeight))
    .toBe(true);
  await expect(manage.historyBoxShadeBottom).toBeVisible();
  expect(served.asked.length).toBeGreaterThan(PAGES_A_STALLED_LIST_ASKS_FOR);

  await expect(async () => {
    const shown = await manage.historySentences.count();
    await twoFramesForAnObserverToReport(page);
    expect(await manage.historySentences.count()).toBe(shown);
  }).toPass();
  expect(await manage.historySentences.count()).toBeLessThan(served.whole);
});

test('a long record of permission changes stands in its own box, and its end shows the rest', async ({
  authenticatedPage: page,
  request,
}) => {
  const seed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  const changes = PAGE * 2 + 3;
  for (let n = 0; n < changes; n++) {
    await ok(
      await request.put(`${BACKEND_URL}/markets/${seed.marketId}/permissions/check-in`, {
        data: { role: n % 2 ? 'editor' : 'admin' },
      }),
    );
  }
  await page.goto(`/markets?q=${encodeURIComponent(seed.marketName)}`);
  await page.getByTestId('market-card-manage-button').click();
  const manage = new ManageMarketPage(page);
  await manage.waitForOverlay();
  await manage.showPermissions();

  await expect(manage.permissionChanges).toHaveCount(PAGE);
  const first = await manage.permissionChanges.allInnerTexts();
  const box = manage.permissionChangesBox;
  const height = await box.evaluate((element) => element.clientHeight);
  expect(height).toBeLessThanOrEqual(PAGED_LIST_MOST_HEIGHT_PX);
  await expect(page.getByRole('region', { name: 'Changes' })).toHaveAttribute('tabindex', '0');

  await box.focus();
  await expect(async () => {
    await page.keyboard.press('End');
    await expect(manage.permissionChanges).toHaveCount(changes, { timeout: 250 });
  }).toPass({ timeout: 15_000 });

  await expect(box).toBeFocused();
  expect((await manage.permissionChanges.allInnerTexts()).slice(0, PAGE)).toEqual(first);
  expect(await box.evaluate((element) => element.clientHeight)).toBe(height);
  await expect(manage.permissionsWindow).not.toContainText('Load more');
});

test('a closed section reads no further, with its sentinel in view, until it is opened again', async ({
  authenticatedPage: page,
  request,
}) => {
  await page.setViewportSize({ width: 1280, height: TALL_ENOUGH_FOR_THE_WHOLE_BOX_PX });
  const { marketId, marketName } = await seedAHistory(request);
  const served = await serveShortPages(page, request, marketId);
  served.hold();
  const manage = await openManage(page, marketName);

  await expect.poll(() => served.asked.length).toBe(2);
  await manage.historyToggle.click();
  await expect(manage.historyBox).toBeHidden();
  served.release();
  await expect(manage.historySentences).toHaveCount(4);
  await twoFramesForAnObserverToReport(page);
  expect(served.asked.length).toBe(2);

  await manage.historyToggle.click();
  await expect.poll(() => served.asked.length).toBeGreaterThan(2);
  await expect(manage.historySentences.first()).toBeVisible();
});

test('a filter changed on the second page starts again at the top', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketName } = await seedAHistory(request);
  const manage = await openManage(page, marketName);
  await manage.scrollHistoryToEnd();
  await expect(manage.historySentences).toHaveCount(WHOLE_HISTORY);
  await expect(manage.historyBox.evaluate((box) => box.scrollTop)).resolves.toBeGreaterThan(0);

  await manage.historyKind.selectOption('People');
  await expect(manage.historySentences).toHaveCount(INVITATION_ACCEPTED_ROLE_AND_ITS_CHANGE);
  await manage.historyKind.selectOption('');

  await expect(manage.historySentences).toHaveCount(PAGE);
  await expect(manage.historyBox.evaluate((box) => box.scrollTop)).resolves.toBe(0);
});

test('tabbing through the entries brings the next page, with the focus kept', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketName } = await seedAHistory(request);
  const manage = await openManage(page, marketName);
  await expect(manage.historySentences).toHaveCount(PAGE);

  await manage.historyEntries.nth(14).getByTestId('market-history-toggle').focus();
  await expect(manage.historySentences).toHaveCount(PAGE);

  const focused = page.locator(':focus');
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(manage.historySentences).toHaveCount(WHOLE_HISTORY, { timeout: 250 });
  }).toPass({ timeout: 15_000 });

  await expect(focused).toHaveAttribute('data-testid', 'market-history-toggle');
  const at = await focused.evaluate((toggle) =>
    [...document.querySelectorAll('[data-testid="market-history-toggle"]')].indexOf(toggle),
  );
  expect(at).toBeGreaterThan(14);
  expect(at).toBeLessThan(PAGE);
  await page.keyboard.press('Tab');
  await expect(manage.historyEntries.nth(at + 1).locator(':focus')).toHaveCount(1);
});

test('a page that fails says so at the end of the list, and Try again brings it', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketName } = await seedAHistory(request);
  const manage = await openManage(page, marketName);
  await expect(manage.historySentences).toHaveCount(PAGE);

  await page.route(/\/history\?.*before=/, (route) => route.abort());
  await manage.scrollHistoryToEnd();
  const failed = manage.historyPageFailed;
  await expect(failed).toBeVisible();
  await expect(manage.historySentences).toHaveCount(PAGE);
  await manage.scrollHistoryToEnd();
  await expect(failed).toBeInViewport();
  await page.unroute(/\/history\?.*before=/);

  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/history\?.*before=/, async (route) => {
    await held;
    await route.continue();
  });
  await manage.historyRetry.click();
  await expect(manage.historyLoading).toHaveText('Loading…');
  await expect(manage.historyLoading).toHaveRole('status');
  await expect(failed).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  release();

  await expect(manage.historySentences).toHaveCount(WHOLE_HISTORY);
  await expect(manage.historyEntries.nth(PAGE).getByTestId('market-history-toggle')).toBeFocused();
  await expect(manage.historyLoading).toHaveText('');
});

test('a page that fails with the reader at the very end says so in sight, and the focus stays', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketName } = await seedAHistory(request);
  const manage = await openManage(page, marketName);
  await expect(manage.historySentences).toHaveCount(PAGE);
  const focused = () =>
    page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);
  const focusBefore = await focused();

  await page.route(/\/history\?.*before=/, (route) => route.abort());
  await manage.scrollHistoryToEnd();
  await expect(manage.historyPageFailed).toBeVisible();

  const boxRect = (await manage.historyBox.boundingBox())!;
  for (const line of [manage.historyPageFailed, manage.historyRetry]) {
    const rect = (await line.boundingBox())!;
    expect(rect.y).toBeGreaterThanOrEqual(boxRect.y);
    expect(rect.y + rect.height, 'whole inside the box').toBeLessThanOrEqual(
      boxRect.y + boxRect.height,
    );
  }
  await expect(manage.historyBoxShadeBottom).toHaveCount(0);
  expect(await focused()).toBe(focusBefore);
});

test('a page that fails with the reader still above the end leaves their place alone', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketName } = await seedAHistory(request);
  const manage = await openManage(page, marketName);
  await expect(manage.historySentences).toHaveCount(PAGE);

  await page.route(/\/history\?.*before=/, (route) => route.abort());
  const scrolledTo = await manage.historyBox.evaluate((box) => {
    box.scrollIntoView({ block: 'nearest' });
    box.scrollTop = box.scrollHeight - box.clientHeight - 60;
    return box.scrollTop;
  });
  await expect(manage.historyPageFailed).toBeAttached();

  expect(await manage.historyBox.evaluate((box) => box.scrollTop)).toBe(scrolledTo);
});

test('closing the section and opening it again keeps what it read and its filters', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketName } = await seedAHistory(request);
  const manage = await openManage(page, marketName);
  await expect(manage.historySentences).toHaveCount(PAGE);
  await manage.scrollHistoryToEnd();
  await expect(manage.historySentences).toHaveCount(WHOLE_HISTORY);
  await manage.historyKind.selectOption('People');
  await expect(manage.historySentences).toHaveCount(INVITATION_ACCEPTED_ROLE_AND_ITS_CHANGE);

  const asked: string[] = [];
  page.on('request', (sent) => {
    if (sent.url().includes('/history')) asked.push(sent.url());
  });
  await manage.historyToggle.click();
  await expect(manage.historySentences.first()).toBeHidden();
  await manage.historyToggle.click();

  await expect(manage.historySentences).toHaveCount(INVITATION_ACCEPTED_ROLE_AND_ITS_CHANGE);
  await expect(manage.historyKind).toHaveValue('People');
  expect(asked).toEqual([]);
});

test('each filter narrows the list, and a vendor links to their drawer', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId, marketName } = await seedAHistory(request);
  const manage = await openManage(page, marketName);
  await expect(manage.historySentences).toHaveCount(PAGE);

  await manage.historyKind.selectOption('People');
  await expect(manage.historySentences).toHaveCount(INVITATION_ACCEPTED_ROLE_AND_ITS_CHANGE);

  await manage.historyKind.selectOption('');
  await manage.historyVendor.field.fill(VENDOR);
  await expect(manage.historySentences).toHaveCount(2);
  await expect(manage.historySentences.first()).toContainText(`assigned ${VENDOR_NAME}`);
  await expect(manage.historySentences.last()).toContainText('to Approved');

  await manage.historyVendor.field.press('Escape');

  await manage.historyWho.field.click();
  await expect(manage.historyWho.options).toHaveCount(2);
  await expect(manage.historyWho.options.first()).toHaveText('Anyone');
  await expect(manage.historyWho.option(TEST_USER.email)).toBeVisible();
  await manage.historyWho.field.press('Escape');

  await manage.historyVendorLinks.first().click();
  await expect(page).toHaveURL(`/markets/${marketId}/vendors?vendor=${VENDOR}`);
  await expect(new VendorsPage(page).detailPanel).toContainText(VENDOR);
});

for (const width of [1280, 390]) {
  test(`the filters keep their columns at ${width}, and the vendor's list moves nothing`, async ({
    authenticatedPage: page,
    request,
    expectAccessible,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    const { marketName } = await seedAHistory(request);
    const manage = await openManage(page, marketName);
    await expect(manage.historySentences).toHaveCount(PAGE);
    const vendor = manage.historyVendor;
    const from = page.getByTestId('market-history-from');
    const to = page.getByTestId('market-history-to');
    const others = [manage.historyWho.field, manage.historyKind, from, to];
    const where = () =>
      Promise.all(
        [...others, manage.historySentences.first()].map((item) =>
          item.evaluate((element) => {
            const scroller = element.closest('[data-testid="manage-market-body"]');
            const { x, y, width } = element.getBoundingClientRect();
            return { x, y: y + (scroller?.scrollTop ?? 0), width };
          }),
        ),
      );
    const before = await where();

    const [whoBox, kindBox, fromBox, toBox] = before;
    expect(whoBox!.y).toBeCloseTo(kindBox!.y, 0);
    expect(fromBox!.y).toBeCloseTo(toBox!.y, 0);
    expect(whoBox!.width).toBeCloseTo(kindBox!.width, 0);
    const fieldBox = (await vendor.field.boundingBox())!;
    expect(fieldBox.x).toBeCloseTo(whoBox!.x, 0);
    expect(fieldBox.x + fieldBox.width).toBeCloseTo(kindBox!.x + kindBox!.width, 0);

    await vendor.field.click();
    await expect(vendor.list).toBeVisible();
    expect(await where()).toEqual(before);
    await expect(vendor.list.evaluate((list) => list.getBoundingClientRect().width)).resolves.toBe(
      fieldBox.width,
    );
    await expectAccessible('the vendor list open');

    await vendor.field.fill('hollis');
    expect((await where()).slice(0, others.length)).toEqual(before.slice(0, others.length));
  });
}

test('a market whose vendors apply on its page names its stage Applications', async ({
  authenticatedPage: page,
  request,
}) => {
  const seed = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    intakeMode: 'form',
  });
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, seed.marketId, 'applications');

  const manage = await openManage(page, seed.marketName);

  await expect(manage.historySentences.first()).toHaveText(
    `${TEST_USER.email} moved the market from Draft to Applications`,
  );
});
