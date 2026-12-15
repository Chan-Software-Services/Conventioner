import type { Locator, Page } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL, LoginPage } from './fixtures';
import { MarketsPage } from './pages/MarketsPage';
import { OrganizationsPage } from './pages/OrganizationsPage';
import { barsDrawn, barWidth, withClassicBars } from './helpers/classicBars';
import { marketScreenPath } from './helpers/marketScreens';
import { openScreen, SCREENS } from './helpers/screens';
import { seedTheScreens, type TheScreensSeed } from './helpers/seedTheScreens';
import { settle } from './helpers/settle';

/**
 * A long dialog keeps its title, close and buttons in view while only its body scrolls (T217).
 *
 * Each of these scrolled as a whole, by thousands of pixels at a laptop's window, so its title and
 * its Save left the view, and on a browser drawing classic bars the bar squared its right corners
 * and lay over what it held. This opens the three longest on the stress seed, on such a browser,
 * and scrolls each to its end with a real wheel.
 */

const WINDOWS = [
  { name: 'at a laptop', viewport: { width: 1440, height: 900 }, tall: 900 * 0.8 },
  // As tall as the window less the gutter, 24px above and below.
  { name: 'on a phone', viewport: { width: 390, height: 844 }, tall: 844 - 48 },
] as const;

let seed: TheScreensSeed;

test.beforeAll(async ({ request }) => {
  test.setTimeout(180_000);
  seed = await seedTheScreens(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
});

async function signIn(page: Page) {
  const login = new LoginPage(page);
  await login.login(TEST_USER.email, TEST_USER.password);
  await login.waitForMarkets();
}

async function openManageMarket(page: Page) {
  const markets = new MarketsPage(page);
  await markets.goto();
  await markets.narrowTo(seed.big.marketName);
  await markets.card(seed.big.marketName).getByTestId('market-card-manage-button').click();
  await expect(page.getByTestId('manage-market-window')).toBeVisible();
}

async function openManageOrganization(page: Page) {
  const orgs = new OrganizationsPage(page);
  await orgs.goto();
  await (
    await orgs.findCard(seed.organization.name)
  )
    .getByTestId('organizations-manage-button')
    .click();
  await expect(page.getByTestId('manage-org-member-email').first()).toBeVisible();
}

/**
 * What every one of them must do once it is open and its body overflows: the wheel takes the body to
 * its end, and everything pinned stays where it was, with no bar drawn and nothing past the body's
 * right edge.
 */
async function expectOnlyItsBodyScrolls(
  page: Page,
  testid: string,
  tall: number,
  pinned: Locator[] = [],
) {
  const window = page.getByTestId(`${testid}-window`);
  const body = page.getByTestId(`${testid}-body`);
  await expect
    .poll(() => body.evaluate((el) => el.scrollHeight - el.clientHeight), `${testid} overflows`)
    .toBeGreaterThan(1);

  const parts = [
    window.getByRole('heading', { level: 2 }),
    page.getByTestId(`${testid}-close-button`),
    ...pinned,
  ];
  const before = await Promise.all(parts.map(async (part) => (await part.boundingBox())!.y));

  // Reaching what opened it may have moved the body, so this starts from the top.
  await body.evaluate((el) => el.scrollTo(0, 0));
  await expect(page.getByTestId(`${testid}-shade-top`)).toHaveCount(0);
  await expect(page.getByTestId(`${testid}-shade-bottom`)).toBeVisible();
  const box = (await body.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(async () => {
    await page.mouse.wheel(0, 100_000);
    expect(
      await body.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop),
    ).toBeLessThanOrEqual(1);
  }, 'the wheel reaches the end of the body').toPass({ timeout: 5000 });

  await expect(page.getByTestId(`${testid}-shade-top`)).toBeVisible();
  await expect(page.getByTestId(`${testid}-shade-bottom`)).toHaveCount(0);

  for (const [index, part] of parts.entries()) {
    await expect(part, 'a pinned part stays in view').toBeInViewport({ ratio: 1 });
    expect((await part.boundingBox())!.y, 'a pinned part does not move').toBe(before[index]);
  }

  const frame = await window.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      corners: [style.borderTopRightRadius, style.borderBottomRightRadius],
      scrolls: el.scrollHeight > el.clientHeight,
    };
  });
  expect(frame, 'the window is a round frame that does not scroll').toEqual({
    corners: ['10px', '10px'],
    scrolls: false,
  });
  expect((await window.boundingBox())!.height, 'the window keeps to its cap').toBeLessThanOrEqual(
    tall + 1,
  );
  expect(await barWidth(body), 'the body gives no room to a bar').toBe(0);
  expect(await barsDrawn(page), 'what draws a bar under body').toEqual([]);

  const past = await body.evaluate((el) => {
    const edge = el.getBoundingClientRect().right;
    return [...el.querySelectorAll('*')]
      .filter((inside) => {
        const rect = inside.getBoundingClientRect();
        return rect.width > 1 && rect.height > 1 && rect.right > edge + 0.5;
      })
      .map((inside) => `${inside.tagName.toLowerCase()}.${inside.className}`);
  });
  expect(past, "what runs past the body's right edge").toEqual([]);
}

for (const { name, viewport, tall } of WINDOWS) {
  test.describe(`${name}, on a browser that draws classic bars`, () => {
    test('Manage market scrolls only its body', async ({ playwright, baseURL }) => {
      await withClassicBars({ playwright, baseURL }, viewport, async (page) => {
        await signIn(page);
        await openManageMarket(page);
        await page.getByTestId('manage-market-history-toggle').click();
        await expect(page.getByTestId('market-history-entry').first()).toBeVisible();

        await expectOnlyItsBodyScrolls(page, 'manage-market', tall);
      });
    });

    test('Manage organization scrolls only its body', async ({ playwright, baseURL }) => {
      await withClassicBars({ playwright, baseURL }, viewport, async (page) => {
        await signIn(page);
        await openManageOrganization(page);
        await page.getByTestId('manage-org-history-toggle').click();
        await expect(page.getByTestId('org-history-entry').first()).toBeVisible();

        await expectOnlyItsBodyScrolls(page, 'manage-org', tall);
      });
    });

    test('Update info scrolls only its body, with Save in view', async ({
      playwright,
      baseURL,
    }) => {
      await withClassicBars({ playwright, baseURL }, viewport, async (page) => {
        await signIn(page);
        await page.goto(marketScreenPath(seed.big.marketId, 'vendors'));
        await page.getByTestId('vendors-list-item').first().click();
        await page.getByTestId('vendors-detail-update-info').click();
        await expect(page.getByTestId('update-info-window')).toBeVisible();

        await expectOnlyItsBodyScrolls(page, 'update-info', tall, [
          page.getByTestId('update-info-submit-button'),
          page.getByTestId('update-info-cancel-button'),
        ]);
      });
    });
  });
}

/**
 * Fully inside the scroller's box, not only inside the window: the body clips what is past it.
 * Within half a pixel, since a scroller stops on a whole pixel and what it holds need not.
 */
async function expectShownInTheBody(body: Locator, inside: Locator) {
  const within = await inside.evaluate(
    (el, testid) => {
      const scroller = document.querySelector(`[data-testid="${testid}"]`)!.getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      return rect.top >= scroller.top - 0.5 && rect.bottom <= scroller.bottom + 0.5;
    },
    (await body.getAttribute('data-testid'))!,
  );
  expect(within, 'it scrolled into view in the body').toBe(true);
}

/**
 * The invitations read, held until the test lets it answer, with one invitation waiting. Manage
 * market draws its "Invited" list from this read once it is open, above its invite row, so a row
 * opened before the answer meets a list that arrives over its field. Returns what lets the answer go.
 */
async function holdInvitations(page: Page, url: string): Promise<() => void> {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    await released;
    await route.fulfill({
      json: {
        invitations: [
          {
            id: 'held-invitation',
            email: 'held-invitee@example.com',
            role: 'editor',
            invitedBy: TEST_USER.email,
            sentAt: '2026-12-15T00:00:00Z',
            endsAt: '2026-12-29T00:00:00Z',
          },
        ],
      },
    });
  });
  return release;
}

test.describe('in a window too short to show the whole body', () => {
  test.use({ viewport: { width: 1280, height: 480 } });

  test("with nothing pinned at its foot, the body and its shade run to the window's edge", async ({
    authenticatedPage: page,
  }) => {
    await openManageMarket(page);
    const window = (await page.getByTestId('manage-market-window').boundingBox())!;
    const edge = window.y + window.height;
    const body = page.getByTestId('manage-market-body');
    const shade = (await page.getByTestId('manage-market-shade-bottom').boundingBox())!;
    expect(shade.y + shade.height, 'the shade ends at the frame').toBeCloseTo(edge, 0);

    // Its end still holds the window's inset, the last of its content 24px above the frame.
    await body.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(page.getByTestId('manage-market-shade-bottom')).toHaveCount(0);
    const scrolled = page.getByTestId('manage-market-scrolled');
    const end = (await body.boundingBox())!;
    const inset =
      end.y +
      end.height -
      (await scrolled.evaluate((el) => el.lastElementChild!.getBoundingClientRect().bottom));
    // Within a pixel, since a browser rounds the extent of a body whose content is a fractional
    // height, so the same inset can read 24.5 at its end.
    expect(Math.abs(inset - 24)).toBeLessThanOrEqual(1);
  });

  test("Manage market's invite row scrolls into view, and its form still submits by Enter", async ({
    authenticatedPage: page,
  }) => {
    await openManageMarket(page);
    const body = page.getByTestId('manage-market-body');

    const add = page.getByTestId('manage-market-add-user-button');
    await add.scrollIntoViewIfNeeded();
    await add.click();
    const field = page.getByTestId('manage-market-add-user-input');
    await expect(field).toBeFocused();
    await expectShownInTheBody(body, field);
    await expectShownInTheBody(body, page.getByTestId('manage-market-add-user-submit'));

    // Enter runs the row's own form, whose refusal names the address, with the dialog still open:
    // an address already on the market, since any other is invited.
    await field.fill(TEST_USER.email);
    await field.press('Enter');
    await expect(page.getByTestId('manage-market-add-user-error')).toBeVisible();
    await expect(page.getByTestId('manage-market-window')).toBeVisible();
    await expectShownInTheBody(body, page.getByTestId('manage-market-add-user-error'));
  });

  test("Manage organization's invite rows scroll into view, and their forms still submit by Enter", async ({
    authenticatedPage: page,
  }) => {
    await openManageOrganization(page);
    const body = page.getByTestId('manage-org-body');

    for (const [button, input, error] of [
      ['manage-org-add-admin-button', 'manage-org-add-admin-input', 'manage-org-add-admin-error'],
      [
        'manage-org-add-member-button',
        'manage-org-add-member-input',
        'manage-org-add-member-error',
      ],
    ]) {
      const add = page.getByTestId(button);
      await add.scrollIntoViewIfNeeded();
      await add.click();
      const field = page.getByTestId(input);
      await expect(field).toBeFocused();
      await expectShownInTheBody(body, field);

      // Enter runs the row's own form, whose refusal names the address: the organization's
      // owner, already in it, since any other address is invited.
      await field.fill(TEST_USER.email);
      await field.press('Enter');
      await expect(page.getByTestId(error)).toHaveText(
        `${TEST_USER.email} owns this organization.`,
      );
      await expect(page.getByTestId('manage-org-window')).toBeVisible();
      await expectShownInTheBody(body, page.getByTestId(error));
    }
  });

  test("Manage market's invite field stays in view when the invited list arrives over it", async ({
    authenticatedPage: page,
  }) => {
    const release = await holdInvitations(page, '**/markets/*/invitations');
    await openManageMarket(page);
    const body = page.getByTestId('manage-market-body');

    const add = page.getByTestId('manage-market-add-user-button');
    await add.scrollIntoViewIfNeeded();
    await add.click();
    const field = page.getByTestId('manage-market-add-user-input');
    await expect(field).toBeFocused();
    await expect(page.getByTestId('manage-market-invited-row')).toHaveCount(0);

    release();
    await expect(page.getByTestId('manage-market-invited-row')).toHaveCount(1);
    await settle(page);
    await expect(field).toBeFocused();
    await expectShownInTheBody(body, field);
  });
});

test.describe('in a window too short to show an invite row and its refusal', () => {
  test.use({ viewport: { width: 1280, height: 400 } });

  /** Whole in the body and clear of its bottom edge shade, 12px, so it never reads as cut off. */
  async function expectRefusalShown(page: Page, body: string, error: Locator) {
    await expect(error).toBeVisible();
    const scroller = page.getByTestId(body);
    await expectShownInTheBody(scroller, error);
    const foot = (await scroller.boundingBox())!;
    const line = (await error.boundingBox())!;
    expect(line.y + line.height, 'its foot is above the shade').toBeLessThanOrEqual(
      foot.y + foot.height - 12 + 0.5,
    );
  }

  /**
   * Refused with the form's foot at the body's foot, as a person who has scrolled there has it, so
   * the refusal arrives past the foot however many people the stack holds.
   */
  async function refuse(page: Page, body: string, button: string, input: string, address: string) {
    const add = page.getByTestId(button);
    await add.scrollIntoViewIfNeeded();
    await add.click();
    const field = page.getByTestId(input);
    await field.fill(address);
    const scroller = page.getByTestId(body);
    const form = (await field.locator('xpath=ancestor::form').boundingBox())!;
    const foot = (await scroller.boundingBox())!;
    await scroller.evaluate(
      (el, by) => el.scrollBy({ top: by }),
      form.y + form.height - (foot.y + foot.height),
    );
    await settle(page);
    await field.press('Enter');
  }

  test("Manage market's refusal comes into view whole", async ({ authenticatedPage: page }) => {
    await openManageMarket(page);
    await refuse(
      page,
      'manage-market-body',
      'manage-market-add-user-button',
      'manage-market-add-user-input',
      // Already on the market, so refused: any other address is invited.
      TEST_USER.email,
    );
    await expectRefusalShown(
      page,
      'manage-market-body',
      page.getByTestId('manage-market-add-user-error'),
    );
  });

  for (const row of ['admin', 'member']) {
    test(`Manage organization's refusal of a new ${row} comes into view whole`, async ({
      authenticatedPage: page,
    }) => {
      await openManageOrganization(page);
      await refuse(
        page,
        'manage-org-body',
        `manage-org-add-${row}-button`,
        `manage-org-add-${row}-input`,
        // The organization's owner, already in it, so refused: any other address is invited.
        TEST_USER.email,
      );
      await expectRefusalShown(
        page,
        'manage-org-body',
        page.getByTestId(`manage-org-add-${row}-error`),
      );
    });
  }
});

/*
 * What the rule for "long" named and no other spec reads (`dialogs.md`): each scrolls its `-body`,
 * and has no `-scroll`, which is what a dialog scrolling whole has. The rest are read where a spec
 * already opens them: Fix the form, Load Template and the permissions reset.
 */
test.describe('each dialog a market can outgrow scrolls only its body', () => {
  for (const [state, testid] of [
    ['the change-placement dialog', 'placement-dialog'],
    ['the assignment history', 'assignment-history-dialog'],
    ['the delete-organization dialog, refused while markets are under way', 'delete-org'],
    ['opening applications, choosing reviewers', 'open-applications'],
  ] as const) {
    test(testid, async ({ authenticatedPage: page }) => {
      await openScreen(
        page,
        SCREENS.find((s) => s.name === state)!,
        seed,
      );
      await expect(page.getByTestId(`${testid}-body`)).toBeVisible();
      await expect(page.getByTestId(`${testid}-scroll`)).toHaveCount(0);
    });
  }
});

test.describe('an anchored long dialog', () => {
  async function openReviewers(page: Page) {
    await page.goto(marketScreenPath(seed.open.marketId, 'applications'));
    await page.getByTestId('reviewers-change').click();
    const window = page.getByTestId('reviewers-dialog-window');
    await expect(window).toBeVisible();
    await expect(page.getByTestId('reviewers-dialog-body')).toBeVisible();
    return window;
  }

  test('keeps its top at a laptop, and stops at the cap when it outgrows it', async ({
    authenticatedPage: page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const window = await openReviewers(page);
    const body = page.getByTestId('reviewers-dialog-scrolled');
    const short = (await window.boundingBox())!;
    expect(short.y).toBe(48);
    expect(short.height, 'it holds only what its content needs').toBeLessThan(900 * 0.8);

    // More chosen reviewers than the seed has: what grows here is the list, and only its height counts.
    await body.evaluate((el) => {
      el.append(Object.assign(document.createElement('div'), { style: 'height: 2000px' }));
    });
    await expect(page.getByTestId('reviewers-dialog-shade-bottom')).toBeVisible();

    const grown = (await window.boundingBox())!;
    expect(grown.y, 'its top stays where it opened').toBe(48);
    expect(grown.height, "80% of the window's height").toBe(900 * 0.8);
  });

  test('on a phone it runs from that top to the gutter', async ({ authenticatedPage: page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const box = (await (await openReviewers(page)).boundingBox())!;
    expect(box.y).toBe(48);
    expect(box.y + box.height).toBeCloseTo(844 - 24, 0);
  });
});
