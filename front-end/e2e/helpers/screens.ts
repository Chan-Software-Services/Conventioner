import type { Page } from '@playwright/test';
import { expect, TEST_USER, NO_ORG_USER, APP_API, CsvImportPage } from '../fixtures';
import { EmailVerificationPage } from '../pages/EmailVerificationPage';
import { LayoutPage } from '../pages/LayoutPage';
import { MarketsPage } from '../pages/MarketsPage';
import { OrganizationsPage } from '../pages/OrganizationsPage';
import {
  marketPagePath,
  marketScreenPath,
  marketSetupPath,
  oneByOnePath,
  vendorPagePath,
} from './marketScreens';
import { mongoEval } from './mongo';
import { createApplicantLoginChallenge } from './seedApplicantMarket';
import { loginViaApi, UPPER_HALL_SECTIONED_TABLES, UPPER_HALL_TABLES } from './seeds';
import { askToConnect } from './connectAnApp';
import { letVendorsCheckThemselvesIn } from './selfCheckIn';
import { HUMAN_CHECK_TOKEN } from './humanCheck';
import { calendarToday } from './vendorSignIn';
import {
  FIRST_IMPORT,
  LATER_IMPORT,
  SCREENS_EDITOR,
  SCREENS_INVITEE,
  SCREENS_APP_OWNER,
  type TheScreensSeed,
} from './seedTheScreens';
import { settle } from './settle';
import { makeApprovalLink, tokenOf } from './approvalLink';

export interface Size {
  width: number;
  height: number;
}

export const DESKTOP: Size = { width: 1920, height: 1080 };
export const LAPTOP: Size = { width: 1440, height: 900 };
export const PHONE: Size = { width: 390, height: 844 };

const ORGANIZER = [DESKTOP, LAPTOP];
const PUBLIC = [DESKTOP, PHONE];
const FITS_A_PHONE = [DESKTOP, LAPTOP, PHONE];

export type Who =
  | 'organizer'
  | 'editor'
  | 'no organization'
  | 'approved newcomer'
  | 'invitee'
  | 'app owner'
  | 'club'
  | 'applicant'
  | 'nobody';

export interface Screen {
  name: string;
  who: Who;
  sizes: Size[];
  deskOnly?: true;
  open: (page: Page, seed: TheScreensSeed) => Promise<void>;
}

const visible = async (page: Page, testId: string) =>
  expect(page.getByTestId(testId).first()).toBeVisible({ timeout: 15000 });

function at(path: (seed: TheScreensSeed) => string, ready: string, ...then: [string, string][]) {
  return async (page: Page, seed: TheScreensSeed) => {
    await page.goto(path(seed));
    await visible(page, ready);
    for (const [click, shows] of then) {
      await page.getByTestId(click).first().click();
      await visible(page, shows);
    }
  };
}

const formRead = (page: Page) =>
  expect(page.getByTestId('form-builder-loading')).toBeHidden({ timeout: 15000 });

function formAt(...args: Parameters<typeof at>) {
  const open = at(...args);
  return async (page: Page, seed: TheScreensSeed) => {
    await open(page, seed);
    await formRead(page);
  };
}

function manageOrgAt(...args: Parameters<typeof at>) {
  const open = at(...args);
  return async (page: Page, seed: TheScreensSeed) => {
    await open(page, seed);
    await new OrganizationsPage(page).waitForPeopleRead();
  };
}

async function openRemembering(page: Page, id: string, ready: string) {
  await page.goto('/markets');
  await page.evaluate((remembered) => localStorage.setItem('lastMarketId', remembered), id);
  await page.reload();
  await visible(page, ready);
}

function marketsRemembering(market: keyof TheScreensSeed) {
  return (page: Page, seed: TheScreensSeed) =>
    openRemembering(
      page,
      (seed[market] as { marketId: string }).marketId,
      'markets-previously-opened',
    );
}

const marketsRememberingOneGone = (page: Page) =>
  openRemembering(page, 'a-market-that-has-gone', 'markets-last-market-gone');

function landedFromAFile(market: keyof TheScreensSeed) {
  return async (page: Page, seed: TheScreensSeed) => {
    await page.goto(setup(market, 'form')(seed));
    await visible(page, 'form-steps');
    await page.evaluate(() =>
      history.replaceState({ ...history.state, draftedFrom: 'five-day-grid.csv' }, ''),
    );
    await page.reload();
    await visible(page, 'drafted-from');
    await formRead(page);
  };
}

const setup = (market: keyof TheScreensSeed, page: string) => (seed: TheScreensSeed) =>
  marketSetupPath((seed[market] as { marketId: string }).marketId, page);
const oneByOne = (market: keyof TheScreensSeed) => (seed: TheScreensSeed) =>
  oneByOnePath((seed[market] as { marketId: string }).marketId);
type MarketScreen = Parameters<typeof marketScreenPath>[1];
const screen = (market: keyof TheScreensSeed, page: MarketScreen) => (seed: TheScreensSeed) =>
  marketScreenPath((seed[market] as { marketId: string }).marketId, page);
const marketAddress =
  (market: keyof TheScreensSeed, rest = '') =>
  (seed: TheScreensSeed) =>
    `/markets/${(seed[market] as { marketId: string }).marketId}${rest}`;
const vendorPage = (market: keyof TheScreensSeed) => (seed: TheScreensSeed) =>
  vendorPagePath((seed[market] as { marketSlug: string }).marketSlug);
const marketPage = (market: keyof TheScreensSeed) => (seed: TheScreensSeed) =>
  marketPagePath((seed[market] as { marketSlug: string }).marketSlug);
const fixed = (path: string) => () => path;

const managing = (market: keyof TheScreensSeed) => async (page: Page, seed: TheScreensSeed) => {
  const name = (seed[market] as { marketName: string }).marketName;
  const markets = new MarketsPage(page);
  await markets.goto();
  await markets.narrowTo(name);
  await markets.card(name).getByTestId('market-card-manage-button').click();
  await visible(page, 'manage-market-window');
};

const managingTheOrganization = async (page: Page, seed: TheScreensSeed) => {
  const orgs = new OrganizationsPage(page);
  await orgs.goto();
  await (
    await orgs.findCard(seed.organization.name)
  )
    .getByTestId('organizations-manage-button')
    .click();
  await visible(page, 'manage-org-member-email');
  await page.getByTestId('manage-org-add-admin-button').click();
  await visible(page, 'manage-org-add-admin-input');
  await page.getByTestId('manage-org-add-member-button').click();
  await visible(page, 'manage-org-add-member-input');
};

const invitedToTheOrganization = async (page: Page, seed: TheScreensSeed) => {
  const orgs = new OrganizationsPage(page);
  await orgs.goto();
  await (
    await orgs.findCard(seed.organization.name)
  )
    .getByTestId('organizations-manage-button')
    .click();
  await expect(orgs.invitedRows.nth(1)).toBeVisible({ timeout: 15000 });
  await orgs.waitForPeopleRead();
  await orgs.invited.scrollIntoViewIfNeeded();
};

const removingFromTheOrganization = async (page: Page, seed: TheScreensSeed) => {
  const orgs = new OrganizationsPage(page);
  await orgs.goto();
  await (
    await orgs.findCard(seed.organization.name)
  )
    .getByTestId('organizations-manage-button')
    .click();
  await visible(page, 'manage-org-member-email');
  await page.getByTestId('manage-org-remove-member-button').first().click();
  await visible(page, 'manage-org-remove-consequence');
};

const removingAMarketRole = async (page: Page, seed: TheScreensSeed) => {
  await managing('organizationMarket')(page, seed);
  await page
    .getByTestId('manage-market-person')
    .filter({ has: page.getByTestId('manage-market-also') })
    .getByTestId('manage-market-remove-user-button')
    .click();
  await visible(page, 'manage-market-remove-keeps');
};

const changingAMarketRole = async (page: Page, seed: TheScreensSeed) => {
  await managing('dealt')(page, seed);
  await page.getByTestId('manage-market-role-select').selectOption('admin');
  await visible(page, 'manage-market-role-change-gains');
};

const FORM_STEPS = ['essentials', 'questions', 'preview', 'review'] as const;

function layoutAt(
  stage:
    | 'upload'
    | 'calibrating'
    | 'map'
    | 'read'
    | 'selected'
    | 'several'
    | 'colours'
    | 'adding'
    | 'pickedUp'
    | 'keys'
    | 'row'
    | 'ghosts'
    | 'grouped'
    | 'drawn'
    | 'fillShape'
    | 'fillDialog'
    | 'typeDialog'
    | 'exportDialog'
    | 'replacing'
    | 'settings'
    | 'viewMenu'
    | 'zones'
    | 'zoneDraft'
    | 'settled',
) {
  return async (page: Page, seed: TheScreensSeed) => {
    const layout = new LayoutPage(page);
    if (page.url().startsWith('http')) {
      await page.evaluate(() => {
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith('conventioner.layout.')) localStorage.removeItem(key);
        }
      });
    }
    if (stage === 'upload') {
      await layout.goto(seed.draft.marketId);
      await expect(layout.uploadDropzone).toBeVisible();
      return;
    }
    if (stage === 'settled') {
      await layout.goto(seed.settled.marketId, seed.settled.upper.id);
      await expect(layout.mapImage).toHaveAttribute('href', /^blob:/);
      await expect(layout.tables).toHaveCount(UPPER_HALL_SECTIONED_TABLES.length);
      await layout.clickAt([10_000, 11_000]);
      await expect(layout.selectionTitle).toHaveText('Silver aisle 1');
      await expect(layout.selectionRemove).toBeDisabled();
      await expect(page.getByTestId('layout-setup-settled')).toBeVisible();
      return;
    }
    if (stage !== 'calibrating') {
      await layout.goto(seed.laidOut.marketId, seed.laidOut.upper.id);
      await expect(layout.mapImage).toHaveAttribute('href', /^blob:/);
      await expect(layout.tables).toHaveCount(UPPER_HALL_TABLES.length);
      if (stage === 'read') {
        await layout.clickAt([10_000, 11_000]);
        await expect(layout.tableReadTitle).toHaveText('Silver aisle 1');
      }
      if (stage === 'selected') {
        await layout.clickAt([10_000, 11_000]);
        await expect(layout.selectionTitle).toHaveText('Silver aisle 1');
        await expect(layout.turnKnob).toBeVisible();
      }
      if (stage === 'several') {
        await layout.clickAt([10_000, 11_000]);
        await page.keyboard.press('Control+a');
        await expect(layout.selectionTitle).toHaveText(
          `${UPPER_HALL_TABLES.length} tables selected`,
        );
        await expect(layout.selectionAlign).toBeVisible();
      }
      if (stage === 'colours') {
        await layout.sectionColour('Gold row').click();
        await expect(layout.paletteColour('Gold')).toBeFocused();
      }
      if (stage === 'adding') {
        await layout.toolAdd.click();
        await expect(layout.addSection).toBeVisible();
      }
      if (stage === 'pickedUp') {
        await layout.tabToTheMap();
        await page.keyboard.press('Enter');
        await expect(layout.hint).toContainText('Picked up');
      }
      if (stage === 'row') {
        await layout.toolRow.click();
        await layout.tabToTheMap();
        await page.keyboard.press('Enter');
        for (let press = 0; press < 5; press += 1) await page.keyboard.press('Shift+ArrowRight');
        await page.keyboard.press('Enter');
        for (let press = 0; press < 5; press += 1) await page.keyboard.press('Shift+ArrowDown');
        await page.keyboard.press('Enter');
        await expect(layout.rowCount).toBeVisible();
        await expect(layout.rowTables.first()).toBeVisible();
      }
      if (stage === 'drawn') {
        await layout.toolRow.click();
        const places = Array.from({ length: 41 }, (_, i): [number, number] => {
          const turn = ((i / 40 - 1) * Math.PI) / 2;
          return [13_000 + 5000 * Math.cos(turn), 20_500 + 5000 * Math.sin(turn)];
        });
        await layout.drawThrough(places);
        await expect(layout.rowPoints.first()).toBeVisible();
        await expect(layout.rowTables.first()).toBeVisible();
        await expect(layout.hint).toContainText('Drag a point to adjust the line.');
      }
      if (stage === 'ghosts') {
        await layout.toolRow.click();
        await layout.clickAt([12_000, 15_000]);
        await layout.clickAt([16_000, 15_000]);
        await layout.hoverAt([24_000, 15_000]);
        await expect(layout.rowGhosts.first()).toBeVisible();
        await expect(layout.rowCount).toContainText('with a point here');
      }
      if (stage === 'grouped') {
        await layout.toolRow.click();
        await layout.group.check();
        await expect(layout.groupSize).toHaveValue('2');
        await layout.drag([11_000, 16_000], [25_000, 16_000]);
        await expect(layout.rowPoints).toHaveCount(2);
        await expect(layout.rowTables.first()).toBeVisible();
      }
      if (stage === 'fillShape' || stage === 'fillDialog') {
        await layout.toolFill.click();
        const corners: [number, number][] = [
          [12_000, 13_500],
          [22_000, 13_500],
          [22_000, 16_500],
          [16_000, 16_500],
          [16_000, 21_000],
          [12_000, 21_000],
        ];
        for (const corner of corners) await layout.clickAt(corner);
        await expect(layout.fillPoints).toHaveCount(corners.length);
        await layout.hoverAt(corners[0]);
        await expect(layout.fillClose).toBeVisible();
        if (stage === 'fillDialog') {
          await layout.clickAt(corners[0]);
          await expect(layout.fillDialog).toBeVisible();
          await expect(layout.fillSection).toBeFocused();
        }
      }
      if (stage === 'typeDialog') {
        await layout.openSettings();
        await layout.chooseForType('Standard 6 ft', 'Edit');
        await expect(layout.typeDialog).toBeVisible();
        await expect(layout.typeName).toBeFocused();
      }
      if (stage === 'exportDialog') {
        await layout.exportOpen.click();
        await expect(layout.exportDialog).toBeVisible();
        await expect(layout.exportNumbers).toBeChecked();
      }
      if (stage === 'replacing') {
        await layout.openSettings();
        await layout.replaceImage.click();
        await expect(layout.uploadDropzone).toBeVisible();
        await expect(layout.replaceCancel).toBeVisible();
      }
      if (stage === 'keys') {
        await layout.showShortcuts();
        await expect(layout.keyboard.getByText('Show or hide these shortcuts')).toBeVisible();
      }
      if (stage === 'settings') {
        await layout.openSettings();
        await expect(layout.typesCard).toBeVisible();
      }
      if (stage === 'viewMenu') {
        await layout.openViewMenu();
        await expect(layout.viewShowImage).toBeFocused();
      }
      if (stage === 'zones') {
        await layout.toolZone.click();
        await expect(layout.zonesCard).toBeVisible();
      }
      if (stage === 'zoneDraft') {
        await layout.toolZone.click();
        await layout.drag([12_000, 13_000], [17_000, 16_000]);
        await layout.dragFrom(layout.zoneTurn, [14_500 + 2500, 14_500 - 4330]);
        await expect(layout.zoneDraft).toHaveAttribute('transform', /rotate\(30\)$/);
        await expect(layout.hint).toContainText('Enter adds it');
      }
      return;
    }
    await layout.goto(seed.layout.marketId, seed.layout.upper.id);
    await expect(layout.calibrationMap.locator('image')).toHaveAttribute('href', /^blob:/);
  };
}

function publicMapAt(query: Record<string, string> = {}, shows = 'public-map-hall') {
  return async (page: Page, seed: TheScreensSeed) => {
    const search = new URLSearchParams({ date: seed.dayMap.today, ...query }).toString();
    await page.goto(`${marketPage('dayMap')(seed)}?${search}`);
    await expect(page.getByTestId('layout-map-image')).toHaveAttribute('href', /^blob:/, {
      timeout: 15000,
    });
    await visible(page, shows);
    await visible(page, 'public-map-vendor');
  };
}

export const SCREEN_GROUPS = {
  'from the markets list to the assignments': [
    {
      name: 'the markets list',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/markets'), 'markets-result-count'),
    },
    {
      name: 'the markets list, remembering a long-named draft',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: marketsRemembering('draft'),
    },
    {
      name: 'the markets list, remembering a market in market days',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: marketsRemembering('big'),
    },
    {
      name: 'the markets list, a remembered market gone',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: marketsRememberingOneGone,
    },
    {
      name: 'the new-market dialog, where a disabled primary lives',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/markets'), 'markets-result-count', [
        'markets-create-button',
        'new-market-name-input',
      ]),
    },
    {
      name: 'the manage-market dialog',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(
        fixed('/markets'),
        'markets-result-count',
        ['market-card-manage-button', 'manage-market-window'],
        ['manage-market-permissions-open', 'manage-market-permission-source'],
      ),
    },
    {
      name: 'the manage-market dialog, inviting someone',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(
        fixed('/markets'),
        'markets-result-count',
        ['market-card-manage-button', 'manage-market-window'],
        ['manage-market-add-user-button', 'manage-market-add-user-input'],
      ),
    },
    {
      name: 'the manage-market dialog, two invitations waiting',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page: Page, seed: TheScreensSeed) => {
        await managing('draft')(page, seed);
        await expect(page.getByTestId('manage-market-invited-row')).toHaveCount(2, {
          timeout: 15000,
        });
      },
    },
    {
      name: 'the manage-market dialog, a member with a long address',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: managing('dealt'),
    },
    {
      name: "the manage-market dialog, an organization's people",
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: managing('organizationMarket'),
    },
    {
      name: 'the manage-market dialog, removing a market role',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: removingAMarketRole,
    },
    {
      name: 'the manage-market dialog, changing a market role',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: changingAMarketRole,
    },
    {
      name: "the manage-market dialog's history, an entry open",
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(
        fixed('/markets'),
        'markets-result-count',
        ['market-card-manage-button', 'manage-market-history-toggle'],
        ['manage-market-history-toggle', 'market-history-entry'],
        ['market-history-toggle', 'market-history-changes'],
      ),
    },
    {
      name: "the manage-market dialog's history, Who open",
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(
        fixed('/markets'),
        'markets-result-count',
        ['market-card-manage-button', 'manage-market-history-toggle'],
        ['manage-market-history-toggle', 'market-history-who-input'],
        ['market-history-who-input', 'market-history-who-list'],
      ),
    },
    {
      name: 'the sheet',
      who: 'organizer',
      sizes: [PHONE],
      open: at(fixed('/markets'), 'markets-result-count', ['app-bar-menu-button', 'app-bar-sheet']),
    },
    {
      name: 'the account menu',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: at(fixed('/markets'), 'markets-result-count', [
        'app-bar-account-button',
        'app-bar-account',
      ]),
    },
    {
      name: 'the sign-out-everywhere dialog, from the sheet',
      who: 'organizer',
      sizes: [PHONE],
      open: at(
        fixed('/markets'),
        'markets-result-count',
        ['app-bar-menu-button', 'app-bar-sheet'],
        ['app-bar-sheet-sign-out-everywhere', 'sign-out-everywhere-window'],
      ),
    },
    {
      name: 'the sign-out-everywhere dialog',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: at(
        fixed('/markets'),
        'markets-result-count',
        ['app-bar-account-button', 'app-bar-account'],
        ['app-bar-account-sign-out-everywhere', 'sign-out-everywhere-window'],
      ),
    },
    {
      name: 'the organizations',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/organizations'), 'organization-card'),
    },
    {
      name: 'the invitations, two waiting',
      who: 'invitee',
      sizes: FITS_A_PHONE,
      open: at(fixed('/invitations'), 'invitation-row'),
    },
    {
      name: 'the invitations, none waiting',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/invitations'), 'invitations-none'),
    },
    {
      name: 'the approvals',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/organizations/approvals'), 'approval-revoke'),
    },
    {
      name: 'the approvals, a link made',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/organizations/approvals'), 'approval-revoke', [
        'approval-link-make',
        'approval-link-url',
      ]),
    },
    {
      name: 'the approvals, asked to revoke',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/organizations/approvals'), 'approval-revoke', [
        'approval-revoke',
        'revoke-approval-window',
      ]),
    },
    {
      name: 'the approvals, a link waiting, asked to withdraw',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        await makeApprovalLink();
        await at(fixed('/organizations/approvals'), 'approval-link-row', [
          'approval-link-withdraw',
          'withdraw-link-window',
        ])(page, seed);
      },
    },
    {
      name: 'the approval link, none in the address',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/organizations/approval'), 'approval-link-no-token'),
    },
    {
      name: 'the approval link, signed out',
      who: 'nobody',
      sizes: FITS_A_PHONE,
      open: at(fixed('/organizations/approval#a-link-nobody-made'), 'approval-link-signed-out'),
    },
    {
      name: 'the approval link, ended',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/organizations/approval#a-link-nobody-made'), 'approval-link-ended'),
    },
    {
      name: 'the approval link, choosing an organization',
      who: 'club',
      sizes: FITS_A_PHONE,
      open: async (page) => {
        const link = await makeApprovalLink();
        await page.goto(`/organizations/approval${tokenOf(link)}`);
        await visible(page, 'approval-link-form');
      },
    },
    {
      name: 'the consent screen for a connecting app',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page) => {
        const { consentPath } = await askToConnect(page.request, APP_API, {
          scope: 'markets:read markets:write',
          state: 'the-screens',
        });
        await page.goto(consentPath);
        await visible(page, 'connect-heading');
      },
    },
    {
      name: 'Connected apps, one app connected',
      who: 'app owner',
      sizes: FITS_A_PHONE,
      open: at(fixed('/account/connected-apps'), 'connected-app-row'),
    },
    {
      name: 'the markets list, invitations waiting',
      who: 'invitee',
      sizes: FITS_A_PHONE,
      open: at(fixed('/markets'), 'markets-invitations-waiting'),
    },
    {
      name: 'the manage-organization dialog',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: manageOrgAt(
        fixed('/organizations'),
        'organization-card',
        ['organizations-manage-button', 'manage-org-window'],
        ['manage-org-permissions-open', 'manage-org-permission-source'],
      ),
    },
    {
      name: "the manage-organization dialog's history, an entry open",
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: manageOrgAt(
        fixed('/organizations'),
        'organization-card',
        ['organizations-manage-button', 'manage-org-history-toggle'],
        ['manage-org-history-toggle', 'org-history-entry'],
        ['org-history-toggle', 'org-history-changes'],
      ),
    },
    {
      name: 'the new-organization dialog',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/organizations'), 'organization-card', [
        'organizations-create-button',
        'organizations-create-name-input',
      ]),
    },
    {
      name: 'the delete-organization dialog, refused while markets are under way',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: manageOrgAt(
        fixed('/organizations'),
        'organization-card',
        ['organizations-manage-button', 'manage-org-window'],
        ['manage-org-delete-button', 'delete-org-blocked'],
      ),
    },
    {
      name: 'the manage-organization dialog, its people and both invite rows',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: managingTheOrganization,
    },
    {
      name: 'the manage-organization dialog, invitations waiting',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: invitedToTheOrganization,
    },
    {
      name: 'the manage-organization dialog, removing a member',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: removingFromTheOrganization,
    },

    {
      name: 'a draft, its plan',
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(setup('draft', 'setup'), 'setup-dates-date-display-0'),
    },
    {
      name: 'a draft, its form',
      who: 'organizer',
      sizes: ORGANIZER,
      open: formAt(setup('draft', 'form'), 'form-steps'),
    },
    {
      name: 'a draft, its applications',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(setup('draft', 'applications'), 'market-tab-note'),
    },
    {
      name: 'opening applications, choosing reviewers',
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(setup('draft', 'setup'), 'setup-dates-date-display-0', [
        'phase-transition-applications',
        'open-applications-window',
      ]),
    },
    {
      name: 'opening applications from the applications page, choosing reviewers',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(setup('draft', 'applications'), 'market-tab-note', [
        'phase-transition-applications',
        'open-applications-window',
      ]),
    },
    {
      name: 'a CSV draft, starting from a Google Form',
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(marketAddress('csvDraft', '/start-from-csv'), 'start-from-csv'),
    },
    {
      name: "a CSV draft's first import, refused for what its plan lacks",
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(screen('csvDraft', 'import'), 'blocker-item'),
    },
    {
      name: 'a CSV draft, its Questions tab after drafting from a Google Form',
      who: 'organizer',
      sizes: ORGANIZER,
      open: landedFromAFile('csvDraft'),
    },

    {
      name: 'applications open, one by one',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(oneByOne('open'), 'app-monitor-card'),
    },
    {
      name: 'a review card, and the verdicts already given',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(oneByOne('open'), 'app-monitor-card', [
        'app-monitor-decided-open',
        'app-monitor-decided-row',
      ]),
    },
    {
      name: 'the follow-up dialog',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(oneByOne('open'), 'app-monitor-card', [
        'app-monitor-follow-up-button',
        'follow-up-window',
      ]),
    },
    {
      name: 'the dialog of what leads the card',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(oneByOne('open'), 'app-monitor-card', [
        'app-monitor-choose-highlights',
        'choose-highlights-window',
      ]),
    },
    {
      name: 'applications open, all at once',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(setup('open', 'applications'), 'applications-all-tick'),
    },
    {
      name: 'the Update info dialog, over the applications',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(
        setup('open', 'applications'),
        'applications-all-tick',
        ['applications-all-row', 'vendors-detail-update-info'],
        ['vendors-detail-update-info', 'update-info-window'],
      ),
    },
    {
      name: 'the reviewers dialog',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(setup('open', 'applications'), 'applications-all-tick', [
        'reviewers-change',
        'reviewers-dialog-window',
      ]),
    },
    {
      name: 'the review divided, my share at once',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(setup('dealt', 'applications'), 'applications-all-assigned-to'),
    },
    {
      name: 'the review divided, "Assigned to" open',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(setup('dealt', 'applications'), 'applications-all-assigned-to', [
        'applications-all-assigned-to-input',
        'applications-all-assigned-to-list',
      ]),
    },
    {
      name: "the review divided, another's application in the drawer",
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(
        (seed) =>
          `${setup('dealt', 'applications')(seed)}?reviewer=anyone&vendor=applicant0@example.com`,
        'applications-all-drawer-dealt-warning',
      ),
    },
    {
      name: 'the review divided, my share done',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(oneByOne('dealt'), 'app-monitor-share-done'),
    },
    {
      name: "the review divided, helping with another's share",
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(oneByOne('dealt'), 'app-monitor-share-done', [
        'app-monitor-help-others',
        'app-monitor-dealt-warning',
      ]),
    },
    {
      name: 'applications open, the plan settled',
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(setup('open', 'setup'), 'setup-dates-date-display-0'),
    },
    {
      name: 'applications open, the form locked',
      who: 'organizer',
      sizes: ORGANIZER,
      open: formAt(setup('open', 'form'), 'form-steps'),
    },
    {
      name: 'not taking applications',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(oneByOne('closed'), 'app-monitor-card'),
    },
    {
      name: 'a Google Form market in review',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(oneByOne('review'), 'app-monitor-card'),
    },
    {
      name: 'a CSV market, redoing its import',
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(screen('csv', 'import'), 'import-view'),
    },
    {
      name: 'a CSV market, Map columns with values waiting',
      who: 'organizer',
      sizes: ORGANIZER,
      open: async (page, seed) => {
        const importing = new CsvImportPage(page);
        await page.goto(screen('csv', 'import')(seed));
        await expect(importing.view).toBeVisible({ timeout: 15000 });
        await importing.chooseFile(LATER_IMPORT.csv);
        await expect(importing.groupRows.getByTestId('import-restored-badge')).toBeVisible();
        await expect(importing.columnRows.getByTestId('import-new-badge')).toBeVisible();
        await expect(importing.allMapped).toBeVisible();
        await expect(importing.groupRows.getByTestId('import-unmatched-value')).toHaveCount(2);
        await expect(importing.unresolvedWarning).toBeVisible();
      },
    },
    {
      name: "a CSV draft's first import, choosing reviewers",
      who: 'organizer',
      sizes: ORGANIZER,
      open: async (page, seed) => {
        const importing = new CsvImportPage(page);
        await page.goto(screen('csvFirst', 'import')(seed));
        await expect(importing.view).toBeVisible({ timeout: 15000 });
        await importing.chooseFile(FIRST_IMPORT.csv);
        await importing.mapColumns(FIRST_IMPORT.headers, FIRST_IMPORT.mapping);
        await expect(importing.allMapped).toBeVisible();
        await importing.clickPreview();
        await expect(importing.previewCounts).toContainText('3 of 3 rows');
        await expect(importing.reviewers).toBeVisible();
      },
    },

    {
      name: 'in assignment, the rules open',
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(setup('assignment', 'settings'), 'assignment-card-priority'),
    },
    {
      name: 'in assignment, nothing placed yet',
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(screen('assignment', 'assignments'), 'market-bar-title'),
    },

    {
      name: "a market's own address",
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(marketAddress('big'), 'market-bar-title'),
    },
    {
      name: 'the result',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'assignments'), 'tables-count-assigned'),
    },
    {
      name: 'the result, a section unfolded',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        await at(screen('longSection', 'assignments'), 'tables-count-assigned')(page, seed);
        await page
          .getByRole('button', { name: /^Show all 24 in / })
          .first()
          .click();
        await expect(page.getByRole('button', { name: /^Show fewer in / }).first()).toBeVisible();
      },
    },
    {
      name: 'the statistics',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        await page.goto(`${marketScreenPath(seed.big.marketId, 'assignments')}?stats=open`);
        await visible(page, 'result-statistics-date');
      },
    },
    {
      name: 'a hovered statistics row',
      who: 'organizer',
      sizes: ORGANIZER,
      open: async (page, seed) => {
        await page.goto(`${marketScreenPath(seed.big.marketId, 'assignments')}?stats=open`);
        await visible(page, 'result-statistics-date');
        await page.getByTestId('result-statistics-date').first().hover();
      },
    },
    {
      name: 'the phase-rail menu',
      who: 'organizer',
      sizes: ORGANIZER,
      open: async (page, seed) => {
        await at(screen('big', 'assignments'), 'tables-count-assigned')(page, seed);
        await page.getByTestId('phase-rail-menu-button').click();
        await expect(page.getByRole('menuitem').first()).toBeVisible();
      },
    },
    {
      name: 'the archive confirmation',
      who: 'organizer',
      sizes: ORGANIZER,
      open: async (page, seed) => {
        await at(screen('big', 'assignments'), 'tables-count-assigned')(page, seed);
        await page.getByTestId('phase-rail-menu-button').click();
        await page.getByTestId('phase-rail-menu').locator('[data-direction="end"]').click();
        await visible(page, 'archive-confirm-window');
        const fill = await page
          .getByTestId('archive-confirm-submit-button')
          .evaluate((el) => getComputedStyle(el).backgroundColor);
        expect(fill, 'the archive button has no fill').not.toBe('rgba(0, 0, 0, 0)');
      },
    },
    {
      name: 'the change-placement dialog',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'assignments'), 'tables-count-assigned', [
        'tables-seat-change',
        'placement-dialog-window',
      ]),
    },
    {
      name: 'the swap picker, searched',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        await at(screen('big', 'assignments'), 'tables-count-assigned', [
          'tables-seat-change',
          'placement-dialog-window',
        ])(page, seed);
        await page.getByTestId('placement-dialog-action-swap').check();
        const field = page.getByTestId('placement-dialog-swap-target-input');
        await field.fill('a');
        await field.press('ArrowDown');
        await visible(page, 'placement-dialog-swap-target-list');
      },
    },
    {
      name: 'the move picker, open',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        await at(screen('big', 'assignments'), 'tables-count-assigned', [
          'tables-seat-change',
          'placement-dialog-window',
        ])(page, seed);
        await page.getByTestId('placement-dialog-action-move').check();
        await page.getByTestId('placement-dialog-move-target-input').click();
        await visible(page, 'placement-dialog-move-target-list');
      },
    },
    {
      name: 'the place picker, open',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        await at(screen('big', 'assignments'), 'tables-count-assigned', [
          'tables-seat-empty',
          'placement-dialog-window',
        ])(page, seed);
        await page.getByTestId('placement-dialog-vendor-input').click();
        await visible(page, 'placement-dialog-vendor-list');
        await visible(page, 'placement-dialog-seated-elsewhere');
      },
    },
    {
      name: 'the vendor drawer, over the assignments',
      who: 'organizer',
      sizes: [PHONE],
      open: at(
        screen('big', 'assignments'),
        'tables-count-assigned',
        ['tables-seat-vendor', 'vendors-detail-email'],
        ['vendor-drawer-tab-assignments', 'vendors-detail-assignment-item'],
      ),
    },
    {
      name: 'the assignment history',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'assignments'), 'tables-count-assigned', [
        'result-history-button',
        'assignment-history-dialog-window',
      ]),
    },
  ],
  'from the vendors to the signed-out pages': [
    {
      name: 'the vendors',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'vendors'), 'vendors-list-item'),
    },
    {
      name: 'the dialog of who the role report names',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('roleReport', 'vendors'), 'vendors-role-report', [
        'vendors-role-report-open',
        'vendors-role-report-who-window',
      ]),
    },
    {
      name: 'the vendor drawer',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'vendors'), 'vendors-list-item', [
        'vendors-list-item',
        'vendors-detail-email',
      ]),
    },
    {
      name: 'the Update info dialog, over the vendors',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(
        screen('big', 'vendors'),
        'vendors-list-item',
        ['vendors-list-item', 'vendors-detail-email'],
        ['vendors-detail-update-info', 'update-info-window'],
      ),
    },
    {
      name: "an Editor's update-info dialog, the essentials locked",
      who: 'editor',
      sizes: FITS_A_PHONE,
      open: at(
        screen('big', 'vendors'),
        'vendors-list-item',
        ['vendors-list-item', 'vendors-detail-email'],
        ['vendors-detail-update-info', 'update-info-essentials'],
      ),
    },
    {
      name: "the vendor drawer's history",
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(
        screen('big', 'vendors'),
        'vendors-list-item',
        ['vendors-list-item', 'vendors-detail-email'],
        ['vendor-drawer-tab-history', 'market-history'],
      ),
    },
    {
      name: "the vendor drawer's Payment tab",
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(
        screen('big', 'vendors'),
        'vendors-list-item',
        ['vendors-list-item', 'vendors-detail-email'],
        ['vendor-drawer-tab-payment', 'payment-tab'],
      ),
    },
    {
      name: 'the record-payment dialog',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(
        screen('big', 'vendors'),
        'vendors-list-item',
        ['vendors-list-item', 'vendors-detail-email'],
        ['vendor-drawer-tab-payment', 'payment-record'],
        ['payment-record', 'record-payment-window'],
      ),
    },
    {
      name: "a Payment tab line's menu",
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(
        screen('big', 'vendors'),
        'vendors-list-item',
        ['vendors-list-item', 'vendors-detail-email'],
        ['vendor-drawer-tab-payment', 'payment-line-menu-button'],
        ['payment-line-menu-button', 'payment-line-menu'],
      ),
    },
    {
      name: 'the change-owed dialog',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(
        screen('big', 'vendors'),
        'vendors-list-item',
        ['vendors-list-item', 'vendors-detail-email'],
        ['vendor-drawer-tab-payment', 'payment-line-menu-button'],
        ['payment-line-menu-button', 'payment-line-menu'],
        ['payment-line-menu-owed', 'change-owed-window'],
      ),
    },
    {
      name: 'the add-vendor dialog',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'vendors'), 'vendors-list-item', [
        'vendors-add-button',
        'add-vendor-name-input',
      ]),
    },
    {
      name: 'the export dialog',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'vendors'), 'vendors-list-item', [
        'vendors-export-button',
        'vendor-export-summary',
      ]),
    },
    {
      name: 'the export dialog, its cart unfolded',
      who: 'organizer',
      sizes: [PHONE],
      open: at(
        screen('big', 'vendors'),
        'vendors-list-item',
        ['vendors-export-button', 'vendor-export-summary'],
        ['vendor-export-cart-toggle', 'vendor-export-preview-row'],
      ),
    },
    {
      name: 'the export dialog, its filters unfolded',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(
        screen('big', 'vendors'),
        'vendors-list-item',
        ['vendors-export-button', 'vendor-export-summary'],
        ['vendor-export-filters-toggle', 'vendor-export-search'],
      ),
    },
    {
      name: 'the payments',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'payments'), 'payments-row'),
    },
    {
      name: 'the payments, priced',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        await at(screen('rules', 'payments'), 'payments-row')(page, seed);
        await visible(page, 'payments-by-date-row');
      },
    },
    {
      name: 'the vendor drawer, over the payments',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'payments'), 'payments-row', ['payments-row-open', 'payment-tab']),
    },
    {
      name: 'the attendance',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'attendance'), 'attendance-row'),
    },
    {
      name: "the attendance's map",
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        await page.goto(`${screen('dayMap', 'attendance')(seed)}?view=map`);
        await expect(
          page.getByTestId('attendance-map').getByTestId('layout-map-image'),
        ).toHaveAttribute('href', /^blob:/, { timeout: 15000 });
        await visible(page, 'day-map-legend-item');
      },
    },
    {
      name: 'the stats',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        await at(screen('big', 'stats'), 'stats-status')(page, seed);
        await visible(page, 'stats-over-time-column');
        await visible(page, 'stats-fill-cell');
        await visible(page, 'stats-answer');
      },
    },
    {
      name: 'the stats, priced',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        await at(screen('rules', 'stats'), 'stats-headline-checkedIn')(page, seed);
        await visible(page, 'stats-over-time-column');
        await visible(page, 'stats-room-row');
        await visible(page, 'stats-fill-cell');
        await visible(page, 'stats-money-card');
        await visible(page, 'stats-check-in-missing');
        await visible(page, 'stats-answer');
      },
    },
    {
      name: 'the tools',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'tools'), 'plan-card-discord'),
    },
    {
      name: 'the tools, the public map on',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('dayMap', 'tools'), 'public-map-address'),
    },
    {
      name: 'the door code, vendors not checking themselves in',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        const off = await page.request.put(
          `${APP_API}/markets/${seed.big.marketId}/self-check-in`,
          { data: { enabled: false } },
        );
        expect(off.ok(), await off.text()).toBeTruthy();
        await at(screen('big', 'attendance'), 'attendance-row', [
          'attendance-door-code',
          'door-code-off',
        ])(page, seed);
      },
    },
    {
      name: 'the door code, none made yet',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        await letVendorsCheckThemselvesIn(page.request, seed.big.marketId);
        mongoEval(
          `db.markets.updateOne({ id: '${seed.big.marketId}' }, { $unset: { doorCode: 1 } })`,
        );
        await at(screen('big', 'attendance'), 'attendance-row', [
          'attendance-door-code',
          'door-code-make',
        ])(page, seed);
      },
    },
    ...(
      [
        ['full screen', []],
        ["New code's confirmation", [['door-code-new', 'door-code-new-confirm-window']]],
      ] as const
    ).map(([state, then]): Screen => ({
      name: `the door code, ${state}`,
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        await letVendorsCheckThemselvesIn(page.request, seed.big.marketId);
        const made = await page.request.post(`${APP_API}/markets/${seed.big.marketId}/door-code`);
        expect(made.ok(), await made.text()).toBeTruthy();
        await at(
          screen('big', 'attendance'),
          'attendance-row',
          ['attendance-door-code', 'door-code-qr'],
          ...then.map(([click, shows]): [string, string] => [click, shows]),
        )(page, seed);
      },
    })),
    {
      name: 'the sheet, at the door',
      who: 'organizer',
      sizes: [PHONE],
      open: at(screen('big', 'attendance'), 'attendance-row', [
        'app-bar-menu-button',
        'app-bar-sheet',
      ]),
    },
    {
      name: 'the vendor drawer, at the door',
      who: 'organizer',
      sizes: [PHONE],
      open: at(screen('big', 'attendance'), 'attendance-row', [
        'attendance-vendor',
        'vendors-detail-email',
      ]),
    },
    ...(
      [
        ['assignments', 'vendors-detail-assignment-item'],
        ['payment', 'payment-tab'],
        ['history', 'market-history'],
      ] as const
    ).map(([tab, ready]): Screen => ({
      name: `the vendor drawer's ${tab}, at the door`,
      who: 'organizer',
      sizes: [PHONE],
      open: at(
        screen('big', 'attendance'),
        'attendance-row',
        ['attendance-vendor', 'vendors-detail-email'],
        [`vendor-drawer-tab-${tab}`, ready],
      ),
    })),
    {
      name: 'the archive confirmation, at the door',
      who: 'organizer',
      sizes: [PHONE],
      open: async (page, seed) => {
        await at(screen('big', 'attendance'), 'attendance-row')(page, seed);
        await page.getByTestId('phase-rail-menu-button').click();
        await page.getByTestId('phase-rail-menu').locator('[data-direction="end"]').click();
        await visible(page, 'archive-confirm-window');
      },
    },
    {
      name: 'the phase-rail menu, at the door',
      who: 'organizer',
      sizes: [PHONE],
      open: async (page, seed) => {
        await at(screen('big', 'attendance'), 'attendance-row')(page, seed);
        await page.getByTestId('phase-rail-menu-button').click();
        await expect(page.getByRole('menuitem').first()).toBeVisible();
      },
    },
    ...(
      [
        ['in draft', 'draft'],
        ['taking applications on its own page', 'open'],
        ['in review, from a Google Form', 'review'],
        ['in assignment', 'assignment'],
        ['archived', 'archived'],
      ] as const
    ).map(([phase, market]): Screen => ({
      name: `the rail at the door, ${phase}`,
      who: 'organizer',
      sizes: [PHONE],
      open: at(screen(market, 'attendance'), 'phase-rail-current'),
    })),
    {
      name: 'the layout, past draft',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'layout'), 'layout-panel-start'),
    },
    {
      name: 'the layout, its upload step',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('upload'),
    },
    {
      name: 'the layout, calibrating',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('calibrating'),
    },
    {
      name: 'the layout, its map',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: layoutAt('map'),
    },
    {
      name: 'the layout on a phone, a table read',
      who: 'organizer',
      sizes: [PHONE],
      open: layoutAt('read'),
    },
    {
      name: 'the layout, a table selected',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('selected'),
    },
    {
      name: 'the layout, several tables selected',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('several'),
    },
    {
      name: "the layout, a section's colours",
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('colours'),
    },
    {
      name: 'the layout, adding a table',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('adding'),
    },
    {
      name: 'the layout, a table picked up',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('pickedUp'),
    },
    {
      name: 'the layout, its keyboard shortcuts shown',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('keys'),
    },
    {
      name: 'the layout, a row being drawn',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('row'),
    },
    {
      name: 'the layout, a row with ghosts past its last point',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('ghosts'),
    },
    {
      name: 'the layout, a grouped row waiting for Enter',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('grouped'),
    },
    {
      name: 'the layout, a curve drawn by hand',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('drawn'),
    },
    {
      name: 'the layout, an area being drawn',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('fillShape'),
    },
    {
      name: 'the layout, the Fill dialog',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('fillDialog'),
    },
    {
      name: "the layout, a table type's dialog",
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('typeDialog'),
    },
    {
      name: "the layout, Export PNG's dialog",
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: layoutAt('exportDialog'),
    },
    {
      name: 'the layout, Layout settings',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('settings'),
    },
    {
      name: "the layout, the map's Floorplan menu",
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('viewMenu'),
    },
    {
      name: 'the layout, the No-table zone tool',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('zones'),
    },
    {
      name: 'the layout, a no-table zone drawn and turned',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('zoneDraft'),
    },
    {
      name: 'the layout, its image being replaced',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('replacing'),
    },
    {
      name: 'the layout past Draft, a table selected',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('settled'),
    },
    {
      name: 'market days, the plan',
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(setup('big', 'setup'), 'setup-dates-date-display-0'),
    },
    ...FORM_STEPS.map((step): Screen => ({
      name: `market days, the form, ${step}`,
      who: 'organizer',
      sizes: ORGANIZER,
      open: formAt(setup('big', 'form'), 'form-steps', [
        `form-step-${step}`,
        `form-step-body-${step}`,
      ]),
    })),
    {
      name: 'market days, the applications',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(setup('big', 'applications'), 'applications-all-row'),
    },
    {
      name: 'a market tab under the pointer',
      who: 'organizer',
      sizes: ORGANIZER,
      open: async (page, seed) => {
        await at(setup('big', 'setup'), 'setup-dates-date-display-0')(page, seed);
        await page.getByTestId('market-bar-tab-applications').hover();
      },
    },

    {
      name: 'the rules, settled',
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(setup('rules', 'settings'), 'assignment-rules-settled'),
    },
    {
      name: 'the result of a market with rules',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('rules', 'assignments'), 'tables-count-assigned'),
    },
    {
      name: 'an archive, its result',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('archived', 'assignments'), 'tables-count-assigned'),
    },
    {
      name: 'an archive, its plan',
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(setup('archived', 'setup'), 'setup-dates-date-display-0'),
    },

    {
      name: 'the markets list, with no market',
      who: 'approved newcomer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/markets'), 'markets-no-market-yet'),
    },
    {
      name: 'the markets list, its only remembered market gone',
      who: 'no organization',
      sizes: FITS_A_PHONE,
      open: marketsRememberingOneGone,
    },

    {
      name: 'sign in',
      who: 'nobody',
      sizes: PUBLIC,
      open: at(fixed('/login'), 'login-submit-button'),
    },
    {
      name: 'sign in with a code',
      who: 'nobody',
      sizes: PUBLIC,
      open: at(fixed('/login'), 'login-submit-button', ['login-tab-otp', 'login-otp-form']),
    },
    {
      name: 'create an account',
      who: 'nobody',
      sizes: PUBLIC,
      open: at(fixed('/login'), 'login-submit-button', [
        'login-tab-register',
        'login-register-form',
      ]),
    },
    {
      name: 'ask for a reset link',
      who: 'nobody',
      sizes: PUBLIC,
      open: at(fixed('/reset-password-request'), 'auth-card'),
    },
    {
      name: 'ask for a reset link, signed in',
      who: 'organizer',
      sizes: PUBLIC,
      open: at(fixed('/reset-password-request'), 'auth-card'),
    },
    {
      name: 'choose a new password',
      who: 'nobody',
      sizes: PUBLIC,
      open: at(fixed('/reset-password?token=a-token-from-an-email'), 'auth-card'),
    },
    {
      name: 'choose a new password, signed in',
      who: 'organizer',
      sizes: PUBLIC,
      open: at(fixed('/reset-password?token=a-token-from-an-email'), 'auth-card'),
    },
    {
      name: 'verify an email address',
      who: 'nobody',
      sizes: PUBLIC,
      open: at(
        fixed('/verify-email?token=a-token-from-an-email'),
        'email-verification-error-message',
      ),
    },
    {
      name: 'verify an email address, no address typed',
      who: 'nobody',
      sizes: PUBLIC,
      open: async (page, seed) => {
        await at(
          fixed('/verify-email?token=a-token-from-an-email'),
          'email-verification-error-message',
          ['email-verification-resend-button', 'email-verification-email-error'],
        )(page, seed);
        await page.mouse.move(0, 0);
      },
    },
    {
      name: 'verify an email address, the link sent again',
      who: 'nobody',
      sizes: PUBLIC,
      open: async (page) => {
        const verification = new EmailVerificationPage(page);
        await verification.goto('a-token-from-an-email');
        await expect(verification.emailInput).toBeVisible({ timeout: 15000 });
        await verification.sendTheLinkAgain('e2e-screens-nobody@example.com');
        await expect(verification.resentMessage).toBeVisible({ timeout: 15000 });
      },
    },
    {
      name: 'a page that is not there',
      who: 'nobody',
      sizes: PUBLIC,
      open: at(fixed('/no/such/page'), 'page-not-found'),
    },
    {
      name: 'a page that is not there, signed in',
      who: 'organizer',
      sizes: PUBLIC,
      open: at(fixed('/no/such/page'), 'page-not-found'),
    },
    {
      name: 'the refused connection',
      who: 'nobody',
      sizes: PUBLIC,
      open: at(fixed('/connect/refused?reason=client'), 'connect-refused-reason'),
    },
    {
      name: 'the Discord return page, reached without a connection',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/discord/connected'), 'discord-connected-error'),
    },
    {
      name: 'the public map',
      who: 'nobody',
      sizes: PUBLIC,
      open: publicMapAt(),
    },
    {
      name: 'the public map, a shared table picked',
      who: 'nobody',
      sizes: PUBLIC,
      open: publicMapAt({ table: 'north-table-3' }, 'public-map-card-half'),
    },
    {
      name: 'the public map, a half picked',
      who: 'nobody',
      sizes: PUBLIC,
      open: publicMapAt({ table: 'north-table-3', half: 'right' }, 'public-map-card-half'),
    },
    {
      name: 'the market page, its application call',
      who: 'nobody',
      sizes: PUBLIC,
      open: at(marketPage('open'), 'market-page-call'),
    },
    {
      name: 'the market page, applications closed',
      who: 'nobody',
      sizes: PUBLIC,
      open: at(marketPage('closed'), 'market-page-notice'),
    },
    {
      name: 'the vendor page, signed out',
      who: 'nobody',
      sizes: PUBLIC,
      open: at(vendorPage('open'), 'vendor-sign-in-email-input'),
    },
    {
      name: 'the vendor page, an organizer signed in',
      who: 'organizer',
      sizes: PUBLIC,
      open: at(vendorPage('open'), 'vendor-sign-in-email-input'),
    },
    {
      name: 'the vendor page, the code step',
      who: 'nobody',
      sizes: PUBLIC,
      open: async (page, seed) => {
        await at(vendorPage('open'), 'vendor-sign-in-email-input')(page, seed);
        const address = `e2e-screens-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
        await page.getByTestId('vendor-sign-in-email-input').fill(address);
        await page.getByTestId('vendor-sign-in-request-btn').click();
        await visible(page, 'vendor-sign-in-code-input');
      },
    },
    {
      name: 'the vendor page, a used-up code',
      who: 'nobody',
      sizes: PUBLIC,
      open: async (page, seed) => {
        await at(vendorPage('open'), 'vendor-sign-in-email-input')(page, seed);
        const address = `e2e-screens-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
        await page.getByTestId('vendor-sign-in-email-input').fill(address);
        await page.getByTestId('vendor-sign-in-request-btn').click();
        await visible(page, 'vendor-sign-in-code-input');
        createApplicantLoginChallenge(seed.open.marketId, address, '424242', { attempts: 4 });
        await page.getByTestId('vendor-sign-in-code-input').fill('000000');
        await page.getByTestId('vendor-sign-in-verify-btn').click();
        await visible(page, 'vendor-sign-in-send-new-code-btn');
      },
    },
    {
      name: 'the vendor page, signed in',
      who: 'applicant',
      sizes: PUBLIC,
      open: at(vendorPage('open'), 'vendor-page-status'),
    },
    {
      name: 'the vendor page, the application form',
      who: 'applicant',
      sizes: PUBLIC,
      open: async (page, seed) => {
        await at(vendorPage('open'), 'vendor-page-edit-btn')(page, seed);
        await page.getByTestId('vendor-page-edit-btn').click();
        await visible(page, 'apply-form');
      },
    },
    {
      name: 'the vendor page, a long question',
      who: 'applicant',
      sizes: PUBLIC,
      open: async (page, seed) => {
        await page.route(
          `**/public/markets/${seed.open.marketSlug}/application-form`,
          async (route) => {
            const response = await route.fetch();
            const body = await response.json();
            const fields = [...body.application_form.fields, ...LONG_QUESTIONS];
            await route.fulfill({
              response,
              json: { ...body, application_form: { ...body.application_form, fields } },
            });
          },
        );
        await at(vendorPage('open'), 'vendor-page-edit-btn')(page, seed);
        await page.getByTestId('vendor-page-edit-btn').click();
        await visible(page, 'apply-form');
        await page.getByTestId('apply-submit-button').click();
        await visible(page, 'apply-error-long_one');
        const several = page.getByTestId('apply-input-long_several-input');
        await several.click();
        await page.getByTestId('apply-input-long_several-option').first().click();
        await visible(page, 'apply-input-long_several-chip');
        await page.evaluate(() => sessionStorage.removeItem('conventioner.applicationDraft'));
      },
    },
    {
      name: 'the vendor page, on a market day',
      who: 'nobody',
      sizes: PUBLIC,
      open: asAVendorAt(
        'big',
        (today) => [seatOn(today), seatOn('2099-08-22')],
        'vendor-check-in-btn',
      ),
    },
    {
      name: 'the vendor page, checked in',
      who: 'nobody',
      sizes: PUBLIC,
      open: asAVendorAt(
        'big',
        (today) => [seatOn(today, `${today}T09:41:00+00:00`), seatOn('2099-08-22')],
        'vendor-check-out-btn',
      ),
    },
    {
      name: 'the vendor page, checked out',
      who: 'nobody',
      sizes: PUBLIC,
      open: asAVendorAt(
        'big',
        (today) => [
          seatOn(today, `${today}T09:41:00+00:00`, `${today}T16:05:00+00:00`),
          seatOn('2099-08-22', '2099-08-22T09:41:00+00:00', '2099-08-22T16:05:00+00:00'),
        ],
        'vendor-check-out-undo-btn',
      ),
    },
    {
      name: 'the vendor page, checked in at the door',
      who: 'nobody',
      sizes: PUBLIC,
      open: asAVendorAt(
        'big',
        (today) => [seatOn(today, `${today}T09:41:00+00:00`), seatOn('2099-08-22')],
        'vendor-check-in-at-door',
        false,
      ),
    },
    {
      name: 'the vendor page, the record',
      who: 'nobody',
      sizes: PUBLIC,
      open: asAVendorAt(
        'archived',
        () => [seatOn('2099-05-01', '2099-05-01T09:41:00+00:00'), seatOn('2099-05-02')],
        'vendor-check-in-record',
      ),
    },
  ],
} satisfies Record<string, Screen[]>;

export const SCREENS: Screen[] = Object.values(SCREEN_GROUPS).flat();

function seatOn(
  date: string,
  checkedInAt: string | null = null,
  checkedOutAt: string | null = null,
) {
  return {
    date,
    tableCode: 'Indoors 12',
    tableChoice: 'Full Table',
    section: 'Indoors',
    location: 'Indoors - the old cannery warehouse',
    checkedInAt,
    checkedOutAt,
  };
}

function asAVendorAt(
  market: 'big' | 'archived',
  seats: (today: string) => ReturnType<typeof seatOn>[],
  ready: string,
  selfCheckIn = true,
) {
  return async (page: Page, seed: TheScreensSeed) => {
    const at = new Date();
    const { marketId, marketSlug } = seed[market];
    if (market === 'big') {
      mongoEval(
        `db.markets.updateOne({ id: '${marketId}' }, { $set: { vendorSelfCheckIn: ${selfCheckIn} } })`,
      );
    }
    const session = {
      marketId,
      marketSlug,
      applicantEmail: 'vendor0@example.com',
      token: 'a-sweep-sign-in',
    };
    await page.addInitScript(
      (kept) => sessionStorage.setItem('conventioner.applicantSession', kept),
      JSON.stringify(session),
    );
    const application = {
      id: 'sweep-application',
      marketId,
      applicantEmail: session.applicantEmail,
      status: 'open',
      applicationType: 'main',
      submittedAt: '2099-06-01T00:00:00+00:00',
      updatedAt: '2099-06-01T00:00:00+00:00',
      outcome: 'has_a_table',
      seats: seats(calendarToday(at)),
      vendorName: 'Maximilian Alexander Featherstonehaugh-Montgomery',
    };
    await page.route(`**/public/markets/${marketSlug}/applicant/application`, (route) =>
      route.fulfill({ json: { application } }),
    );
    await page.clock.setFixedTime(at);
    await page.goto(vendorPagePath(marketSlug));
    await visible(page, ready);
  };
}

const LONG_QUESTIONS = (['long_one', 'long_several'] as const).map((key, at) => ({
  key,
  label: at === 0 ? 'What do you sell most of?' : 'Which clubs do you belong to?',
  type: at === 0 ? 'select' : 'multi_select',
  required: true,
  options: Array.from({ length: 60 }, (_, option) => `Answer ${option + 1}`),
  order: 100 + at,
}));

export async function signIn(page: Page, who: Who, seed: TheScreensSeed): Promise<void> {
  if (who === 'nobody') return;
  if (who === 'applicant') {
    const email = seed.applicant.email;
    createApplicantLoginChallenge(seed.open.marketId, email, '424242');
    const res = await page.request.post(
      `${APP_API}/public/markets/${seed.open.marketSlug}/applicant-login/verify-code`,
      { data: { email, code: '424242', captcha_token: HUMAN_CHECK_TOKEN } },
    );
    expect(res.ok(), `the applicant's sign-in: ${res.status()}`).toBe(true);
    const { token } = (await res.json()) as { token: string };
    const session = {
      marketId: seed.open.marketId,
      marketSlug: seed.open.marketSlug,
      applicantEmail: email,
      token,
    };
    await page.addInitScript(
      (kept) => sessionStorage.setItem('conventioner.applicantSession', kept),
      JSON.stringify(session),
    );
    return;
  }
  const user = {
    organizer: TEST_USER,
    editor: SCREENS_EDITOR,
    'no organization': NO_ORG_USER,
    invitee: SCREENS_INVITEE,
    'app owner': SCREENS_APP_OWNER,
    club: seed.approvalClub,
    'approved newcomer': seed.approvedNewcomer,
  }[who];
  await loginViaApi(page.request, APP_API, user.email, user.password);
  await page.addInitScript(
    (email) => localStorage.setItem('user', JSON.stringify(email)),
    user.email,
  );
}

export async function openScreen(page: Page, s: Screen, seed: TheScreensSeed): Promise<void> {
  await s.open(page, seed);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
}
