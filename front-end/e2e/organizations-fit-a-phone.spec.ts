import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect, BACKEND_URL, LoginPage } from './fixtures';
import { loginViaApi } from './helpers/seeds';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { placeInOrganization } from './helpers/grantMarketRole';
import { OrganizationsPage } from './pages/OrganizationsPage';

const PHONE = { width: 390, height: 844 };
const OWNER = { email: 'e2e-organizations-on-a-phone@example.com', password: 'e2epassword123' };
const MEMBER = 'e2e-organizations-on-a-phone-member@example.com';
const NAME = 'The Harbour Makers and Artisans Collective, on a phone';

async function ensureTheOrganization(request: APIRequestContext): Promise<void> {
  ensureVerifiedUser(OWNER.email, OWNER.password);
  ensureVerifiedUser(MEMBER, OWNER.password);
  await loginViaApi(request, BACKEND_URL, OWNER.email, OWNER.password);
  type Listed = { id: string; name: string; memberPeople?: { email: string }[] };
  const mine = async () => {
    const res = await request.get(`${BACKEND_URL}/organizations`);
    expect(res.ok(), await res.text()).toBe(true);
    const { organizations = [] } = (await res.json()) as { organizations?: Listed[] };
    return organizations.find((o) => o.name === NAME);
  };
  let org = await mine();
  if (!org) {
    const made = await request.post(`${BACKEND_URL}/organizations`, { data: { name: NAME } });
    expect(made.ok(), await made.text()).toBe(true);
    org = (await mine())!;
  }
  if (!org.memberPeople?.some((member) => member.email === MEMBER)) {
    await placeInOrganization(
      request,
      org.id,
      { email: MEMBER, password: OWNER.password },
      'member',
    );
  }
}

test.beforeAll(async ({ request }) => {
  await ensureTheOrganization(request);
});

test.describe('on a phone', () => {
  test.use({
    viewport: PHONE,
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
  });

  const widths = (page: Page) =>
    page.evaluate(() => ({
      layout: window.innerWidth,
      page: document.documentElement.scrollWidth,
      zoom: window.visualViewport?.scale ?? 1,
    }));

  async function expectInside(locator: Locator, what: string): Promise<void> {
    const box = await locator.boundingBox();
    expect(box, `${what} is drawn`).not.toBeNull();
    expect(box!.x, `${what} starts inside the window`).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width, `${what} ends inside the window`).toBeLessThanOrEqual(PHONE.width);
  }

  const box = async (locator: Locator) => (await locator.boundingBox())!;

  test("the list keeps the phone's width, and its dialogs open inside it", async ({ page }) => {
    const login = new LoginPage(page);
    await login.login(OWNER.email, OWNER.password);
    await login.waitForMarkets();
    await page.getByTestId('app-bar-menu-button').tap();
    await page
      .getByTestId('app-bar-sheet')
      .getByRole('link', { name: 'Organizations', exact: true })
      .tap();
    await page.waitForURL('**/organizations');

    const orgs = new OrganizationsPage(page);
    const card = orgs.orgCards.filter({ hasText: NAME });
    await expect(card).toBeVisible();
    expect(await widths(page)).toEqual({ layout: 390, page: 390, zoom: 1 });
    for (const each of await orgs.orgCards.all()) await expectInside(each, 'a card');
    await expectInside(orgs.createButton, 'New organization');
    expect((await box(orgs.createButton)).height, 'New organization is one line').toBeLessThan(48);

    await card.getByTestId('organizations-manage-button').tap();
    await expect(orgs.manageWindow).toBeVisible();
    await expectInside(orgs.manageWindow, 'Manage organization');
    const address = orgs.memberEmails.filter({ hasText: MEMBER });
    await expect(address).toBeVisible();
    const remove = orgs.removeMemberButtons.first();
    const addressBox = await box(address);
    expect((await box(remove)).y, 'Remove is beneath the address').toBeGreaterThanOrEqual(
      addressBox.y + addressBox.height,
    );

    await orgs.addMemberButton.tap();
    await expect(orgs.addMemberInput).toBeVisible();
    const field = await box(orgs.addMemberInput);
    const send = await box(orgs.addMemberSubmit);
    expect(send.y, 'Send invitation is beneath the field').toBeGreaterThanOrEqual(
      field.y + field.height,
    );
    expect(field.width, 'the field takes the row').toBeGreaterThan(250);
    await expectInside(orgs.addMemberInput, 'the email field');
    await expectInside(orgs.addMemberSubmit, 'Send invitation');
    await expectInside(page.getByTestId('manage-org-add-member-cancel'), 'Cancel');
    expect(await widths(page)).toEqual({ layout: 390, page: 390, zoom: 1 });

    await orgs.deleteButton.tap();
    await expect(orgs.deleteWindow).toBeVisible();
    await expect(page.getByTestId('delete-org-no-markets')).toBeVisible();
    await expectInside(orgs.deleteWindow, 'Delete organization');
    expect(await widths(page)).toEqual({ layout: 390, page: 390, zoom: 1 });
    await orgs.deleteCancelButton.tap();
    await expect(orgs.deleteWindow).toBeHidden();
    await orgs.manageCloseButton.tap();
    await expect(orgs.manageWindow).toBeHidden();

    await orgs.createButton.tap();
    const create = page.getByTestId('organizations-create-window');
    await expect(create).toBeVisible();
    await expectInside(create, 'New organization');
    expect(await widths(page)).toEqual({ layout: 390, page: 390, zoom: 1 });
  });
});

test('Organizations fits a window between a phone and a desk', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  const login = new LoginPage(page);
  await login.login(OWNER.email, OWNER.password);
  await login.waitForMarkets();
  await page.goto('/organizations');
  const card = page.getByTestId('organization-card').filter({ hasText: NAME });
  await expect(card).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'Organizations scrolls sideways at 768px').toBeLessThanOrEqual(0);
  const cardBox = (await card.boundingBox())!;
  const manage = (await card.getByTestId('organizations-manage-button').boundingBox())!;
  expect(manage.x + manage.width, 'Manage ends inside its card').toBeLessThanOrEqual(
    cardBox.x + cardBox.width,
  );
  const list = await page.evaluate(() => {
    const block = document.querySelector('.content-block')!;
    return block.scrollWidth - block.clientWidth;
  });
  expect(list, 'the list scrolls sideways within itself at 768px').toBeLessThanOrEqual(0);
});
