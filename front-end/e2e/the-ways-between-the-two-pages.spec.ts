import type { Page } from '@playwright/test';
import { test, expect, BACKEND_URL, TEST_USER, VendorPage } from './fixtures';
import { marketPagePath, vendorPagePath } from './helpers/marketScreens';
import { seedMarketDayMap, type SeededMarketDayMap } from './helpers/seedMarketDayMap';
import { signInOnThePage } from './helpers/vendorSignIn';
import { MarketPage } from './pages/MarketPage';
import { PublicMapPage } from './pages/PublicMapPage';

let mapped: SeededMarketDayMap;
let unmapped: SeededMarketDayMap;

const inWords = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });

test.beforeAll(async ({ request }) => {
  mapped = await seedMarketDayMap(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    publicMap: true,
  });
  unmapped = await seedMarketDayMap(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
});

async function openTheVendorPage(
  page: Page,
  market: SeededMarketDayMap,
  signedIn: boolean,
  vendor: number,
): Promise<VendorPage> {
  const vendorPage = new VendorPage(page);
  await vendorPage.goto(market.slug);
  await expect(vendorPage.marketName).toHaveText(market.marketName);
  if (signedIn) await signInOnThePage(vendorPage, market.marketId, market.vendors[vendor].email);
  return vendorPage;
}

for (const signedIn of [false, true]) {
  test.describe(signedIn ? 'signed in as a vendor' : 'signed out', () => {
    test("the vendor page lists the market's dates, and links its open map, which opens at the market's address", async ({
      page,
    }) => {
      const vendorPage = await openTheVendorPage(page, mapped, signedIn, 0);
      await expect(page.getByRole('list', { name: 'Market dates' })).toBeVisible();
      await expect(vendorPage.dates.getByRole('listitem')).toHaveText([
        inWords(mapped.today),
        inWords(mapped.tomorrow),
      ]);
      await expect(vendorPage.mapLink).toHaveText('See the market map');
      await expect(vendorPage.mapLink).toHaveAttribute('href', marketPagePath(mapped.slug));

      await vendorPage.mapLink.click();
      await expect(page).toHaveURL(new RegExp(`${marketPagePath(mapped.slug)}$`));
      await expect(new PublicMapPage(page).heading).toHaveText(mapped.marketName);
    });

    test('the vendor page of a market whose map is off lists its dates, with no map link', async ({
      page,
    }) => {
      const vendorPage = await openTheVendorPage(page, unmapped, signedIn, 1);
      await expect(vendorPage.dates.getByRole('listitem')).toHaveText([
        inWords(unmapped.today),
        inWords(unmapped.tomorrow),
      ]);
      await expect(vendorPage.mapLink).toHaveCount(0);
    });

    test("the market page's app bar leads back to the vendor page", async ({ page }) => {
      if (signedIn) await openTheVendorPage(page, unmapped, true, 2);
      const market = new MarketPage(page);
      await market.goto(unmapped.slug);
      await expect(market.noticeLine).toHaveText("The map isn't published yet.");
      const barLink = page.getByTestId('app-bar').getByRole('link');
      await expect(barLink).toHaveText(signedIn ? 'Your vendor page' : 'Vendor sign-in');
      await expect(barLink).toHaveAttribute('href', vendorPagePath(unmapped.slug));

      await barLink.click();
      await expect(page).toHaveURL(new RegExp(`${vendorPagePath(unmapped.slug)}$`));
      const vendorPage = new VendorPage(page);
      await expect(vendorPage.marketName).toHaveText(unmapped.marketName);
      await expect(signedIn ? vendorPage.signedInAs : vendorPage.emailInput).toBeVisible();
    });

    test("the map's app bar leads to the vendor page too", async ({ page }) => {
      if (signedIn) await openTheVendorPage(page, mapped, true, 3);
      await new MarketPage(page).goto(mapped.slug);
      await expect(new PublicMapPage(page).heading).toHaveText(mapped.marketName);
      const barLink = page.getByTestId('app-bar').getByRole('link');
      await expect(barLink).toHaveText(signedIn ? 'Your vendor page' : 'Vendor sign-in');

      await barLink.click();
      await expect(page).toHaveURL(new RegExp(`${vendorPagePath(mapped.slug)}$`));
      await expect(new VendorPage(page).marketName).toHaveText(mapped.marketName);
    });
  });
}
