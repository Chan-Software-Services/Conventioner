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
import { letVendorsCheckThemselvesIn } from './selfCheckIn';
import { HUMAN_CHECK_TOKEN } from './humanCheck';
import { calendarToday } from './vendorSignIn';
import {
  FIRST_IMPORT,
  LATER_IMPORT,
  SCREENS_EDITOR,
  SCREENS_INVITEE,
  SCREENS_VIEWER,
  type TheScreensSeed,
} from './seedTheScreens';
import { settle } from './settle';
import { makeApprovalLink, tokenOf } from './approvalLink';

/**
 * Every screen and deliberate state of the app, walked once by the screen sweeps
 * (`screenSweeps.ts`), which run their four checks on each: contrast, what axe can see, layout and
 * focus. A state added here is walked by all four.
 *
 * **A sweep is only worth the states it walks.** A twenty-screen pass missed the invisible
 * archive-confirmation button, because nobody opened that dialog; a layout trial missed a row's
 * squeezed dates until it opened a market first (T67). So the list names the router's routes, the
 * dialogs, menus and drawers, hover states, Markets with a market remembered, every phase, settled rules and the signed-out pages, over the stress seed's
 * markets (`seedTheScreens.ts`), and the list is part of the deliverable (`docs/design-system.md`,
 * "What keeps this true").
 */

export interface Size {
  width: number;
  height: number;
}

export const DESKTOP: Size = { width: 1920, height: 1080 };
export const LAPTOP: Size = { width: 1440, height: 900 };
export const PHONE: Size = { width: 390, height: 844 };

/** The sizes each kind of screen ships at: an organizer works at a desk; the rest may be a phone. */
const ORGANIZER = [DESKTOP, LAPTOP];
const PUBLIC = [DESKTOP, PHONE];
/**
 * A route with `meta.fitsAPhone`: an organizer's that works on a phone too, with the dialogs, menus
 * and drawers that open over it. One place a line, each with the work that brought it:
 *
 * - the door (E29/F01);
 * - Tools, and the Discord return page;
 * - `/markets`, where signing in lands (T142);
 * - the Assignments page (T142), so "Change assignment" at the door lands on a page that fits the
 *   phone it was tapped on;
 * - Organizations (T148);
 * - Invitations (T538), answered from the email on whatever is to hand;
 * - Vendors (T180), with its drawer and dialogs, so a vendor is looked up and corrected at the door;
 * - Payments (T180), so who still owes is read at the door;
 * - Requests (T874), so a vendor's request is read and marked handled at the door;
 * - the Applications page (T180), the one page of Market Setup's view that fits, both its views,
 *   its drawer and dialogs, so a late application is decided, the review dealt and a vendor's
 *   answer corrected from a phone;
 * - Stats (T180), so how the day stands is read at the market;
 * - a location's layout (T257), read at the venue, pinched and tapped, and edited at a desk;
 * - Approvals (T832), the site admin's list of organizations and links, so a club is approved from
 *   a phone;
 * - the approval link's page (T832), opened from a message on whatever is to hand.
 */
const FITS_A_PHONE = [DESKTOP, LAPTOP, PHONE];

/** Who is signed in to see a screen. */
export type Who =
  | 'organizer'
  | 'editor'
  | 'viewer'
  | 'no organization'
  | 'approved newcomer'
  | 'invitee'
  | 'club'
  | 'applicant'
  | 'nobody';

export interface Screen {
  name: string;
  who: Who;
  sizes: Size[];
  /** A state that cannot be walked narrower than a desk, so the focus check's phone passes it by. */
  deskOnly?: true;
  /** Go there and open the state, returning once what it shows has drawn. */
  open: (page: Page, seed: TheScreensSeed) => Promise<void>;
}

const visible = async (page: Page, testId: string) =>
  expect(page.getByTestId(testId).first()).toBeVisible({ timeout: 15000 });

/** Opens `path` and waits for `ready`, then clicks each of `then` in turn, waiting on the last. */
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

/**
 * The form tab paints the copy the market holds while it reads the server's, under "Loading the
 * application form...": a moment nobody stays on, so a state on a form step waits for the read.
 */
const formRead = (page: Page) =>
  expect(page.getByTestId('form-builder-loading')).toBeHidden({ timeout: 15000 });

/** `at` on a form step, once the form's own read has answered. */
function formAt(...args: Parameters<typeof at>) {
  const open = at(...args);
  return async (page: Page, seed: TheScreensSeed) => {
    await open(page, seed);
    await formRead(page);
  };
}

/**
 * `at` on Manage organization, once its own read of the organization has answered: until then its
 * Admins and Members say they are loading.
 */
function manageOrgAt(...args: Parameters<typeof at>) {
  const open = at(...args);
  return async (page: Page, seed: TheScreensSeed) => {
    await open(page, seed);
    await new OrganizationsPage(page).waitForPeopleRead();
  };
}

/**
 * Five requests on `market`'s first vendors (T874), as the vendors' answers to "Anything else you
 * need from us?": two handled, two with the organizer's note, one of them long, so the Requests
 * page is walked with every kind of row. Written straight to the database, as no seed script writes
 * a request, and the same values each time: every sweep file opens it, and none changes it.
 */
function askedForSomething(market: keyof TheScreensSeed, seed: TheScreensSeed): void {
  const marketId = (seed[market] as { marketId: string }).marketId;
  const asks = [
    ['An extra chair, please. My back is not what it was.', null, null],
    [
      'Could we have a table near an outlet? I run a small fridge for cold drinks.',
      'handled',
      null,
    ],
    [
      'I sell candles and need to be out of direct sun, and the corner the map shows me is in it. ' +
        'If a shaded spot opens up in the first week, please move me there, and tell me by email ' +
        'before the market so I can bring the right display.',
      null,
      'Asked twice. Try the north wall.',
    ],
    ['Parking close to the hall, I carry heavy crates.', 'handled', 'Pass left at the side door.'],
    ['Can my daughter sit with me on Saturday?', null, null],
  ] as const;
  const script = asks
    .map(([request, handled, note], i) => {
      const email = `${market}${i}@example.com`;
      const notes = {
        ...(handled
          ? {
              request_handled_at: `2026-12-1${i}T15:30:00.000+00:00`,
              request_handled_by: TEST_USER.email,
            }
          : { request_handled_at: null, request_handled_by: null }),
        note: note ?? '',
        note_edited_by: note ? TEST_USER.email : null,
        note_edited_at: note ? `2026-12-0${i + 1}T09:15:00.000+00:00` : null,
      };
      return (
        `db.applications.updateOne({market_id:${JSON.stringify(marketId)},` +
        `applicant_email:${JSON.stringify(email)}},` +
        `{$set:{"form_data.essential_request":${JSON.stringify(request)}}});` +
        `db.vendor_notes.updateOne({market_id:${JSON.stringify(marketId)},` +
        `vendor_email:${JSON.stringify(email)}},{$set:${JSON.stringify(notes)}},{upsert:true});`
      );
    })
    .join('');
  mongoEval(script);
}

/** `market`'s Requests page, once its vendors have asked for something (`askedForSomething`). */
function requestsOf(market: keyof TheScreensSeed) {
  return async (page: Page, seed: TheScreensSeed) => {
    askedForSomething(market, seed);
    await at(screen(market, 'requests'), 'market-requests-row')(page, seed);
    // The names are a read of their own: wait for the first row's, so no row is drawn twice.
    await visible(page, 'vendor-identity-name');
  };
}

/** Markets, in a browser that remembers `id` as the market it opened last (E21/F02/S05). */
async function openRemembering(page: Page, id: string, ready: string) {
  await page.goto('/markets');
  await page.evaluate((remembered) => localStorage.setItem('lastMarketId', remembered), id);
  await page.reload();
  await visible(page, ready);
}

/** Markets, with the market this browser opened last on its one line. */
function marketsRemembering(market: keyof TheScreensSeed) {
  return (page: Page, seed: TheScreensSeed) =>
    openRemembering(
      page,
      (seed[market] as { marketId: string }).marketId,
      'markets-previously-opened',
    );
}

/** Markets, saying once that the market this browser opened last has gone. */
const marketsRememberingOneGone = (page: Page) =>
  openRemembering(page, 'a-market-that-has-gone', 'markets-last-market-gone');

/**
 * `market`'s Questions tab as the start from a Google Form's confirm lands on it (T205/F20): the
 * file's name in the entry's history state, under the key `utils/draftedFrom.ts` reads. Planted and
 * reloaded rather than confirmed, since a confirm writes the seeded draft every other state reads.
 */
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
/** The review's One by one view: the Applications tab opens on All (E38/F05/S01). */
const oneByOne = (market: keyof TheScreensSeed) => (seed: TheScreensSeed) =>
  oneByOnePath((seed[market] as { marketId: string }).marketId);
type MarketScreen = Parameters<typeof marketScreenPath>[1];
const screen = (market: keyof TheScreensSeed, page: MarketScreen) => (seed: TheScreensSeed) =>
  marketScreenPath((seed[market] as { marketId: string }).marketId, page);
/** A market's address off the bar: its landing, or a flow such as starting from a CSV. */
const marketAddress =
  (market: keyof TheScreensSeed, rest = '') =>
  (seed: TheScreensSeed) =>
    `/markets/${(seed[market] as { marketId: string }).marketId}${rest}`;
/** `market`'s vendor page, `/<slug>/vendor` (T469). */
const vendorPage = (market: keyof TheScreensSeed) => (seed: TheScreensSeed) =>
  vendorPagePath((seed[market] as { marketSlug: string }).marketSlug);
/** `market`'s own address, `/<slug>`: its market page, for anyone (T469). */
const marketPage = (market: keyof TheScreensSeed) => (seed: TheScreensSeed) =>
  marketPagePath((seed[market] as { marketSlug: string }).marketSlug);
const fixed = (path: string) => () => path;

/**
 * Manage market on `market`'s own card, found by searching `/markets`: the first card is not
 * always the market whose people the sweep must draw.
 */
const managing = (market: keyof TheScreensSeed) => async (page: Page, seed: TheScreensSeed) => {
  const name = (seed[market] as { marketName: string }).marketName;
  const markets = new MarketsPage(page);
  await markets.goto();
  await markets.narrowTo(name);
  await markets.card(name).getByTestId('market-card-manage-button').click();
  await visible(page, 'manage-market-window');
};

/**
 * Manage organization on the screens' own organization (T148), its admin's and member's long
 * addresses drawn and both its invite rows open.
 */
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

/**
 * Manage organization on the screens' own organization, its "Invited" in sight (T538): an admin's
 * invitation to a long address and a member's, each its address over its place and when it ends,
 * beside Withdraw, or above it on a phone.
 */
const invitedToTheOrganization = async (page: Page, seed: TheScreensSeed) => {
  const orgs = new OrganizationsPage(page);
  await orgs.goto();
  await (
    await orgs.findCard(seed.organization.name)
  )
    .getByTestId('organizations-manage-button')
    .click();
  await expect(orgs.invitedRows.nth(1)).toBeVisible({ timeout: 15000 });
  // The people above it are a read of their own, and move it as they arrive.
  await orgs.waitForPeopleRead();
  await orgs.invited.scrollIntoViewIfNeeded();
};

/**
 * Manage organization on the screens' own organization, its member's Remove asking first
 * (E38/F15/S01): the confirmation names their long address and what they lose.
 */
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

/**
 * Manage market on the organization's market, its admin's Editor role's Remove asking first
 * (E38/F15/S01): the role they lose, and that they still run it through the organization.
 */
const removingAMarketRole = async (page: Page, seed: TheScreensSeed) => {
  await managing('organizationMarket')(page, seed);
  // The admin's row: its one Remove is the one beneath "Also Editor on this market".
  await page
    .getByTestId('manage-market-person')
    .filter({ has: page.getByTestId('manage-market-also') })
    .getByTestId('manage-market-remove-user-button')
    .click();
  await visible(page, 'manage-market-remove-keeps');
};

/**
 * Manage market on the divided market, its Viewer's select choosing Admin (T211): the longest list
 * the confirmation has, every row above Viewer up to Admin, in a body that scrolls.
 */
const changingAMarketRole = async (page: Page, seed: TheScreensSeed) => {
  await managing('dealt')(page, seed);
  await page.getByTestId('manage-market-role-select').selectOption('admin');
  await visible(page, 'manage-market-role-change-gains');
};

const FORM_STEPS = ['essentials', 'questions', 'preview', 'review'] as const;

/**
 * A location's layout (T257) at one of its steps: the draft's first location, whose layout has not
 * begun, on its upload's drop zone; and the layout seed's Upper Hall, its floorplan uploaded and its
 * scale not yet set, calibrating; and the laid-out seed's Upper Hall, drawn as its map, 20 tables
 * over the faded floorplan with the panel's list of sections: the editor at a desk and the map read
 * on a phone, and on a phone with Silver aisle 1 tapped and read under the map; then, at a desk,
 * with a table selected, with every table selected, with a section's
 * colours open, with Add table's card, with a table picked up by keyboard, with the
 * keyboard shortcuts shown, with a row being drawn by the crosshair, with a curve drawn by hand
 * waiting with its points, with an L-shaped area's
 * corners clicked for Fill an area, with that area closed and its dialog open, with a table type's
 * dialog open over Layout settings, with Layout settings open, with the map's Floorplan menu open,
 * with the No-table zone tool's card of zones, and with the image being replaced; with Export
 * PNG's dialog open, at a desk and
 * on a phone; and the settled seed's Upper Hall past Draft,
 * a table selected under the setup-settled sentence, with what would change a seat disabled.
 * Nothing is saved, so each walk finds them as seeded.
 */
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
    // Each stage starts from the editor's own choices: a page that walks several (the layout
    // check's `measureTheRest`, in `screenSweeps.ts`) would otherwise keep the shortcuts a stage
    // before showed, over the table the next one clicks (`layoutViewChoices.ts`).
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
      // Silver aisle's first table, pressed: its card's fields and buttons that change a seat
      // disabled, beside Turn 90° and the toolbar's disabled drawing tools.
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
        // Silver aisle's first table, tapped: its code, tier and type in the card under the map.
        await layout.clickAt([10_000, 11_000]);
        await expect(layout.tableReadTitle).toHaveText('Silver aisle 1');
      }
      if (stage === 'selected') {
        // Silver aisle's first table, pressed: outlined, its frame round it with a turn knob on
        // each corner, its card filled.
        await layout.clickAt([10_000, 11_000]);
        await expect(layout.selectionTitle).toHaveText('Silver aisle 1');
        await expect(layout.turnKnob).toBeVisible();
      }
      if (stage === 'several') {
        // Every table selected: the card's count, how many in each section, its fields reading
        // "Mixed", the Align menu beside its buttons, and the frame round them all.
        await layout.clickAt([10_000, 11_000]);
        await page.keyboard.press('Control+a');
        await expect(layout.selectionTitle).toHaveText(
          `${UPPER_HALL_TABLES.length} tables selected`,
        );
        await expect(layout.selectionAlign).toBeVisible();
      }
      if (stage === 'colours') {
        // Gold row's colours, open under its row of the Sections card.
        await layout.sectionColour('Gold row').click();
        await expect(layout.paletteColour('Gold')).toBeFocused();
      }
      if (stage === 'adding') {
        await layout.toolAdd.click();
        await expect(layout.addSection).toBeVisible();
      }
      if (stage === 'pickedUp') {
        // Gold row's first table, reached by Tab and picked up by Enter: drawn lifted, the map
        // wearing the halo, and the hint saying the keys that move it.
        await layout.tabToTheMap();
        await page.keyboard.press('Enter');
        await expect(layout.hint).toContainText('Picked up');
      }
      if (stage === 'row') {
        // Row of tables on, its tool card in the panel, and a path of three points laid by the
        // crosshair round a corner: the row it would place drawn dashed, with its count.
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
        // Row of tables on, and a quarter of a 5 m circle drawn by hand over the clear floor
        // south of the tables: let go, it waits as a path with its points, its row and its count.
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
        // Row of tables on, two points clicked over the clear floor south of the tables and the
        // pointer on past the last: the row the points hold, and the ghosts a point at the
        // pointer would add, counted beside it (T422, item 17).
        await layout.toolRow.click();
        await layout.clickAt([12_000, 15_000]);
        await layout.clickAt([16_000, 15_000]);
        await layout.hoverAt([24_000, 15_000]);
        await expect(layout.rowGhosts.first()).toBeVisible();
        await expect(layout.rowCount).toContainText('with a point here');
      }
      if (stage === 'grouped') {
        // Row of tables on, Group tables ticked, and a straight line dragged over the clear
        // floor south of the tables: let go, it waits with its two ends, its tables in pairs
        // (T422, item 15).
        await layout.toolRow.click();
        await layout.group.check();
        await expect(layout.groupSize).toHaveValue('2');
        await layout.drag([11_000, 16_000], [25_000, 16_000]);
        await expect(layout.rowPoints).toHaveCount(2);
        await expect(layout.rowTables.first()).toBeVisible();
      }
      if (stage === 'fillShape' || stage === 'fillDialog') {
        // Fill an area on, and an L's corners clicked over the clear floor south of the tables.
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
        // The pointer on the first corner, which wears its ring: a click there closes the shape.
        await layout.hoverAt(corners[0]);
        await expect(layout.fillClose).toBeVisible();
        if (stage === 'fillDialog') {
          await layout.clickAt(corners[0]);
          await expect(layout.fillDialog).toBeVisible();
          await expect(layout.fillSection).toBeFocused();
        }
      }
      if (stage === 'typeDialog') {
        // Standard 6 ft's dialog, opened from its row's menu of Layout settings' Table types, over
        // the settings.
        await layout.openSettings();
        await layout.chooseForType('Standard 6 ft', 'Edit');
        await expect(layout.typeDialog).toBeVisible();
        await expect(layout.typeName).toBeFocused();
      }
      if (stage === 'exportDialog') {
        // Export PNG's dialog, its two ticks as it opens.
        await layout.exportOpen.click();
        await expect(layout.exportDialog).toBeVisible();
        await expect(layout.exportNumbers).toBeChecked();
      }
      if (stage === 'replacing') {
        // "Replace the image", from Layout settings: the upload's drop zone in the map's place,
        // and the way back.
        await layout.openSettings();
        await layout.replaceImage.click();
        await expect(layout.uploadDropzone).toBeVisible();
        await expect(layout.replaceCancel).toBeVisible();
      }
      if (stage === 'keys') {
        // The keyboard shortcuts, shown by the toolbar's button: beside the page where the window
        // has room, else over the map's corner.
        await layout.showShortcuts();
        await expect(layout.keyboard.getByText('Show or hide these shortcuts')).toBeVisible();
      }
      if (stage === 'settings') {
        // Layout settings: the table types and the floorplan's image.
        await layout.openSettings();
        await expect(layout.typesCard).toBeVisible();
      }
      if (stage === 'viewMenu') {
        // The map's Floorplan menu, open over the map above its zoom bar.
        await layout.openViewMenu();
        await expect(layout.viewShowImage).toBeFocused();
      }
      if (stage === 'zones') {
        // The No-table zone tool on, its card the list of the layout's zones.
        await layout.toolZone.click();
        await expect(layout.zonesCard).toBeVisible();
      }
      if (stage === 'zoneDraft') {
        // The No-table zone tool on, a box dragged over the clear floor south of the tables and
        // turned 30° by its knob: a draft with its handles, not added (T422, item 19).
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

/**
 * The day map market's public map (T422) at its market page, `/<slug>` (ADR 0039), its address
 * carrying `query` (a table picked, a half of it) when given, once its floorplan has drawn and
 * `shows` is on screen: the hall, or a part of the card, which shows only once a table is picked
 * (T465).
 *
 * The address names the seed's first day: the map opens on the browser's today otherwise, and a
 * sweep whose `beforeAll` seeded before midnight would open on the seed's second day, where the
 * shared table seats nobody and no card shows.
 */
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

/**
 * The screens, in the groups the sweeps walk them by: one spec file a group
 * (`screen-sweeps-*.spec.ts`, by `sweepTheScreens()` in `screenSweeps.ts`), each walking its
 * screens once for all four checks. All of them in one file would be one file of about ten
 * minutes, which CI's shards, dealt whole files by their minutes (`scripts/e2e-shards.ts`), cannot
 * balance. In the order a market runs, cut where the two take about as long; a new state goes beside
 * the one it is most like, in whichever group that is.
 */
export const SCREEN_GROUPS = {
  // The organizer's markets and organizations, and a market from its draft to its assignments.
  'from the markets list to the assignments': [
    // The organizer's own pages.
    {
      // The count, not "New market": the button is drawn before the list arrives, and on a stack
      // holding thousands of markets the sweep measured "Loading markets..." and nothing else.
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
      // With its Permissions dialog open over it (E39/F01/S04, T217).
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
      // Its "Invite someone" row open (T142): on a phone the row squeezed its email field and its
      // role to 66px each beside Add and Cancel, and no state opened it.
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
      // Two invitations waiting under "Invited" (T538), one to a long address: each row its
      // address over its role and when it ends, beside Withdraw, or above it on a phone.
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
      // A second member whose address is long (T142): the row gives it its own line rather than
      // squeezing it into a column a few letters wide.
      name: 'the manage-market dialog, a member with a long address',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: managing('dealt'),
    },
    {
      // A market of an organization with an admin and a member, the admin also Editor on it
      // (E38/F12/S01): rows "through" the organization, the line beneath a market role that adds
      // nothing, and the note that links to Manage organization.
      name: "the manage-market dialog, an organization's people",
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: managing('organizationMarket'),
    },
    {
      // Its Remove asking first (E38/F15/S01), on the admin's market role.
      name: 'the manage-market dialog, removing a market role',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: removingAMarketRole,
    },
    {
      // Its role select asking first (T211), Viewer to Admin, the confirmation's longest list.
      name: 'the manage-market dialog, changing a market role',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: changingAMarketRole,
    },
    {
      // Its History section, loaded, with an entry opened to its before and after (E40/F01/S03).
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
      // Its "Who" open, the list lying over the filters below it (T204).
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
      // The app's own menu, behind the bar's button on a phone.
      name: 'the sheet',
      who: 'organizer',
      sizes: [PHONE],
      open: at(fixed('/markets'), 'markets-result-count', ['app-bar-menu-button', 'app-bar-sheet']),
    },
    {
      // The bar's account menu, on every organizer screen at a desk.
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
      // Sign out everywhere's question, from the sheet on a phone (T311); never confirmed.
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
      // The same question, from the account menu at a desk; never confirmed.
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
      // Two invitations waiting, to a market and an organization whose names are long (T538).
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
      // The site admin's list of every organization on the stack, a row's Revoke in it (T832).
      name: 'the approvals',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/organizations/approvals'), 'approval-revoke'),
    },
    {
      // The link, shown once to be copied, over the list it was made on (T832).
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
      // A link waiting in its list, then asked to withdraw it (T832).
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
      // Opened with no link in the address: what the page says of that (T832).
      name: 'the approval link, none in the address',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/organizations/approval'), 'approval-link-no-token'),
    },
    {
      // A link opened by someone signed out, its token already out of the address (T832).
      name: 'the approval link, signed out',
      who: 'nobody',
      sizes: FITS_A_PHONE,
      open: at(fixed('/organizations/approval#a-link-nobody-made'), 'approval-link-signed-out'),
    },
    {
      // A link no one made, or one already used: the server answers the same (T832).
      name: 'the approval link, ended',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(fixed('/organizations/approval#a-link-nobody-made'), 'approval-link-ended'),
    },
    {
      // A live link, a club's organization to choose, its long name beside "A new one" (T832).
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
      // Someone with no market yet whom two invitations wait for: the line above the first-time
      // words.
      name: 'the markets list, invitations waiting',
      who: 'invitee',
      sizes: FITS_A_PHONE,
      open: at(fixed('/markets'), 'markets-invitations-waiting'),
    },
    {
      // With its default permissions for new markets open over it (E39/F02/S01, T217).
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
      // Its History section, loaded, with an entry opened to its before and after (E40/F02/S01):
      // the seeded organization's market, created in it.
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
      // On the organization the seed's markets are made in: markets under way stop it, and it names
      // them. Never confirmed.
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
      // An admin and a member whose addresses are long (T148), and both invite rows open.
      name: 'the manage-organization dialog, its people and both invite rows',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: managingTheOrganization,
    },
    {
      // Its invitations waiting under "Invited" (T538), one to a long address.
      name: 'the manage-organization dialog, invitations waiting',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: invitedToTheOrganization,
    },
    {
      // Its Remove asking first (E38/F15/S01), on the member with a long address.
      name: 'the manage-organization dialog, removing a member',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: removingFromTheOrganization,
    },

    // A draft with a long name: its plan, its form being written, its applications not yet open.
    {
      name: 'a draft, its plan',
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(setup('draft', 'setup'), 'setup-dates-date-display-0'),
    },
    {
      // The densest authoring surface in the product, and unwalked until E17/F03/S01 - which is how
      // a field-type badge shipped at 3.73:1 on it.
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
      // Opening applications offers the reviewers in the same step (E38/F07/S02).
      name: 'opening applications, choosing reviewers',
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(setup('draft', 'setup'), 'setup-dates-date-display-0', [
        'phase-transition-applications',
        'open-applications-window',
      ]),
    },
    {
      // The same dialog from the rail over the draft's Applications page, which fits a phone while
      // the plan keeps the desk floor (T180): the organizer deals the review from a phone.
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
      // A bare draft's first import lists everything it waits on, each with its link (T205/F09).
      name: "a CSV draft's first import, refused for what its plan lacks",
      who: 'organizer',
      sizes: ORGANIZER,
      open: at(screen('csvDraft', 'import'), 'blocker-item'),
    },
    {
      // What the start drafted and what the first import still waits on, said once (T205/F20, F09).
      name: 'a CSV draft, its Questions tab after drafting from a Google Form',
      who: 'organizer',
      sizes: ORGANIZER,
      open: landedFromAFile('csvDraft'),
    },

    // Applications open, closed and in review, each with 40 applications in every review state.
    {
      name: 'applications open, one by one',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(oneByOne('open'), 'app-monitor-card'),
    },
    {
      // A status is a tinted chip, on the card's own beige ground as well as on white (bug 43).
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
      // What leads the card, in a dialog over it (T217).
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
      // Update info opens inside a phone's window over the All view as it does over Vendors (T180);
      // T122 found it cut there.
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
      // Who reviews which application, chosen from the panel over the views (E38/F07/S02).
      name: 'the reviewers dialog',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(setup('open', 'applications'), 'applications-all-tick', [
        'reviewers-change',
        'reviewers-dialog-window',
      ]),
    },
    // The review divided between the organizer and another reviewer (E38/F07): the organizer lands
    // on their share, which is all decided, and helps with the other's.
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
      // A later file on a saved mapping: restored and new columns, a grid, values waiting on a column
      // and on the grid, and every required question ticked, each on its own ground (T223).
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
      // The first import offers the reviewers on its preview, as "Open applications" does on a
      // market's own form (E38/F07/S02); nothing is imported, so every run finds it the same.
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

    // Assignment, its rules still open and nothing run.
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

    // Market days: 36 vendors placed over four dates and three sections.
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
      // A section past the fold of 20 tables, unfolded, its button now "Show fewer" (T223).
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
      // The ledger of bars (E35/F03/S01): a share in muted ink on white.
      name: 'the statistics',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        await page.goto(`${marketScreenPath(seed.big.marketId, 'assignments')}?stats=open`);
        await visible(page, 'result-statistics-date');
      },
    },
    {
      // And on a hovered row's beige.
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
        await expect(page.locator('.rail-menu-item').first()).toBeVisible();
      },
    },
    {
      // The invisible archive-confirmation button lived here, behind two clicks, and a twenty-screen
      // walk never found it. Opened and never confirmed: archiving is permanent.
      name: 'the archive confirmation',
      who: 'organizer',
      sizes: ORGANIZER,
      open: async (page, seed) => {
        await at(screen('big', 'assignments'), 'tables-count-assigned')(page, seed);
        await page.getByTestId('phase-rail-menu-button').click();
        await page.locator('.rail-menu-item--end').click();
        await visible(page, 'archive-confirm-window');
        // And the button is actually there, which is the whole of E16/F01/S01.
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
      // Its swap picker searched, the list open with a choice active on its beige (E38/F08/S03).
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
      // A taken seat's move picker open (T208): the day's empty seats, grouped by section.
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
      // And the place picker's groups, open on a free seat: its market has vendors seated already,
      // so the last is "Seated elsewhere today (moves them)" (T208).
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
      // Whoever holds a seat opens their drawer over the page, on its Assignments tab: on a phone it
      // is where "Change assignment" at the door leads back to (T142).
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
  // A market's other tabs, its door, its layout and its market days, an archive, the markets of an
  // account in no organization, and the signed-out pages.
  'from the vendors to the signed-out pages': [
    {
      name: 'the vendors',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'vendors'), 'vendors-list-item'),
    },
    {
      // Who a Discord run reached, in a dialog over the vendors (T217): each group, a reason in words
      // and a vendor no longer listed. The seed's other markets connect no Discord.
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
      // An Editor corrects a vendor's answer at the door (T180), so it opens inside a phone's window.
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
      // An Editor's Update info (E41/F01/S02): the answers the assignment reads are an Admin's to
      // update, so they are locked, the essential questions drawn as the market's own locked ones
      // are (T181). It opens on `big`, whose plan asks the tiers, the table and the section ranking.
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
      // Its History tab, the market's history narrowed to the vendor (E40/F01/S04).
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
      // What the vendor owes and paid (E44/F01/S01).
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
      // A table-day's "..." menu, and the dialog it opens (E44/F01/S02).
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
      // The cart's count, not the dialog: its fields and its cart arrive with the first preview. A
      // phone folds the preview's rows away.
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
      // Every filter, a seat's among them.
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
      // Who owes (E44/F02/S01): the list, on a market that sets no prices, so it draws no figures.
      name: 'the payments',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'payments'), 'payments-row'),
    },
    {
      // A priced market (T180): its money by tier and by date, laid out as blocks on a phone.
      name: 'the payments, priced',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: async (page, seed) => {
        await at(screen('rules', 'payments'), 'payments-row')(page, seed);
        await visible(page, 'payments-by-date-row');
      },
    },
    {
      // A vendor's line opens their drawer on its Payment tab (E44/F02/S01), over the page.
      name: 'the vendor drawer, over the payments',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'payments'), 'payments-row', ['payments-row-open', 'payment-tab']),
    },
    {
      // Every vendor's request in one list (T874): the outstanding first, each with its note, and
      // the handled ones below, with who handled them.
      name: 'the requests',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: requestsOf('rules'),
    },
    {
      // A market whose vendors asked for nothing says so, and says what a request is.
      name: 'the requests, none asked',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('assignment', 'requests'), 'market-requests-empty'),
    },
    {
      // The same list for a Viewer (T874): the sentence that says why, and no mark to press.
      name: 'the requests, read only',
      who: 'viewer',
      sizes: FITS_A_PHONE,
      open: requestsOf('rules'),
    },
    {
      name: 'the attendance',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'attendance'), 'attendance-row'),
    },
    {
      // Attendance as a map (T422): today's North Wing drawn by who is here and who is expected, a
      // shared table in halves, the legend under it, at the door on a phone as at a desk.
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
      // The strip, who applied - a column a day over the 19 days its applications span, and
      // the review's split bar (T201) - the room, how full each section is each day (T201), and a
      // chart per choice question, as ledgers of bars (E45/F01/S01 to S03); it fits a phone (T180).
      // The parts load apart, so it waits for each.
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
      // A priced market's Stats in Market Days with check-ins (T180, T201): every section drawn, the
      // money and the check-in among them, under a strip of the day's check-ins and what is still
      // owed, one row at a desk and two tiles to a row on a phone.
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
      // The manual tools, Discord's card first (E46/F01/S02); it fits a phone, as the door does.
      name: 'the tools',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'tools'), 'plan-card-discord'),
    },
    {
      // The Public map card turned on (T422): its three questions chosen, the switch on, and the
      // map's address with Copy link and Open the map.
      name: 'the tools, the public map on',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('dayMap', 'tools'), 'public-map-address'),
    },
    // The door code over the attendance (ADR 0022), on the tablet or laptop at the entrance or the
    // phone in the organizer's hand: with the self check-in switch off (T496), where the screen
    // shows no code and says why, then with it on: before a code is made, full screen, and New
    // code's confirmation.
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
    // What else the organizer reaches at the door, on the phone in their hand (T82).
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
    // Its other tabs, each read on the phone in the organizer's hand (T142, T82 re-check note 8):
    // "Change assignment" on the Assignments tab is the way from the door to the Assignments page.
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
        await page.locator('.rail-menu-item--end').click();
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
        await expect(page.locator('.rail-menu-item').first()).toBeVisible();
      },
    },
    // The rail on a phone in every phase the seed holds, on both intake paths (T142): market days is
    // the attendance above. Each phase draws its own chips and actions, and a squeezed address chip, an
    // overlapping More… (T139) or an action past the window (T104) showed in one phase only.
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
      // Before publishing the door is a note, so the rail is what the state waits on.
      open: at(screen(market, 'attendance'), 'phase-rail-current'),
    })),
    // A layout past draft, with no floorplan: its upload at a desk, since a layout started past
    // draft follows the plan (T422), and read on a phone, which starts no layout.
    {
      name: 'the layout, past draft',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(screen('big', 'layout'), 'layout-panel-start'),
    },
    // Its upload step is the app's one drop zone (T205). The page fits a phone (T257), where it only
    // reads: a layout is started and its scale set at a desk.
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
    // The layout drawn (T257): the map's tables, names and zones, and the panel's sections.
    {
      name: 'the layout, its map',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: layoutAt('map'),
    },
    // Read on a phone (T257): a table tapped and read under the map, over the sections and the hint.
    {
      name: 'the layout on a phone, a table read',
      who: 'organizer',
      sizes: [PHONE],
      open: layoutAt('read'),
    },
    // The editor (T257), at a desk alone: a table selected, and Add table's tool card.
    {
      name: 'the layout, a table selected',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('selected'),
    },
    // Several at once (T257): every table selected, and a section's colours open in the panel, with
    // the one table in no section counted under the sections.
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
    // By keyboard (T257): a table picked up, and the panel's list of the editor's keys.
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
    // A row along a drawn path (T257): the tool card, the pending path and the crosshair.
    {
      name: 'the layout, a row being drawn',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('row'),
    },
    // A clicked path's ghosts past its last point (T422, item 17).
    {
      name: 'the layout, a row with ghosts past its last point',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('ghosts'),
    },
    // Row of tables with Group tables, a straight line waiting for Enter (T422, items 15 and 17).
    {
      name: 'the layout, a grouped row waiting for Enter',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('grouped'),
    },
    // A row's line drawn by hand (T257): the smoothed path waiting with its points.
    {
      name: 'the layout, a curve drawn by hand',
      who: 'organizer',
      sizes: ORGANIZER,
      deskOnly: true,
      open: layoutAt('drawn'),
    },
    // Fill an area (T257): a shape's corners clicked over the map, then its dialog.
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
    // Export PNG (T257), for anyone who reads the layout, on a phone too.
    {
      name: "the layout, Export PNG's dialog",
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: layoutAt('exportDialog'),
    },
    // The layout's frame (T422): Layout settings, the Floorplan menu and the zones' card.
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
    // A no-table zone drawn and turned, waiting for Enter (T422, item 19).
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
    // Past Draft (T257): the editor under the setup-settled sentence, what would change a seat
    // disabled, a table selected.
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
      // The form tab is steps, each its own surface (E33/F01/S01).
      name: `market days, the form, ${step}`,
      who: 'organizer',
      sizes: ORGANIZER,
      open: formAt(setup('big', 'form'), 'form-steps', [
        `form-step-${step}`,
        `form-step-body-${step}`,
      ]),
    })),
    {
      // Past the applications stage the tab says nothing over the review (T466): ready once the
      // All view's rows are read.
      name: 'market days, the applications',
      who: 'organizer',
      sizes: FITS_A_PHONE,
      open: at(setup('big', 'applications'), 'applications-all-row'),
    },
    {
      // Hover is a state too: the tab bar's hover once set its label to a 25% near-black on the
      // black bar, invisible under the pointer (E21/F01/S01).
      name: 'a market tab under the pointer',
      who: 'organizer',
      sizes: ORGANIZER,
      open: async (page, seed) => {
        await at(setup('big', 'setup'), 'setup-dates-date-display-0')(page, seed);
        await page.getByTestId('market-bar-tab-applications').hover();
      },
    },

    // Settled rules, read as a record (E22/F02/S02), and an archive.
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

    // The first thing a new organizer sees, and nothing on it is seeded.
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

    // Signed out: the way in, and what vendors and the door see.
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
      // Where the bar's Change password leads, with the address filled in and the full bar over it.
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
      // An unknown token, so the page settles on its error and the form that answers it.
      name: 'verify an email address',
      who: 'nobody',
      sizes: PUBLIC,
      open: at(
        fixed('/verify-email?token=a-token-from-an-email'),
        'email-verification-error-message',
      ),
    },
    {
      // "Send the link again" with nothing typed: the field's own message, in red under it (T181).
      // The pointer then leaves the button: this state is the message, not a hovered button.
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
      // An address with no account: the server answers as for any, and the page says a link is on
      // its way (T181).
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
      // A signed-in organizer keeps the full bar on a public page, and is offered Markets here.
      name: 'a page that is not there, signed in',
      who: 'organizer',
      sizes: PUBLIC,
      open: at(fixed('/no/such/page'), 'page-not-found'),
    },
    {
      // A market's public map, signed out (T422, T465): one sheet filling the window on its
      // blurred backdrop, the map side holding the market's name, the day and hall selects at its
      // top right and North Wing's hall filling the rest, its section legend and zoom at the hall's
      // foot, no card before a press; and the vendor panel, "Find a vendor" over every named
      // vendor of the day, beside the map at a desk and under it on a phone.
      name: 'the public map',
      who: 'nobody',
      sizes: PUBLIC,
      open: publicMapAt(),
    },
    {
      // The public map with a shared table picked whole from the address, as an old shared link
      // opens it: the card names both halves, in a speech bubble from the table at a desk and over
      // the vendor panel's top on a phone, scrolling in its own box there, and the list rings the
      // two vendors at it.
      name: 'the public map, a shared table picked',
      who: 'nobody',
      sizes: PUBLIC,
      open: publicMapAt({ table: 'north-table-3' }, 'public-map-card-half'),
    },
    {
      // The public map with one half of the shared table picked, as a vendor's link or QR code
      // opens it (T465): the map outlines that half, the card names its vendor alone under "Right
      // half", and the list rings that vendor's row alone.
      name: 'the public map, a half picked',
      who: 'nobody',
      sizes: PUBLIC,
      open: publicMapAt({ table: 'north-table-3', half: 'right' }, 'public-map-card-half'),
    },
    {
      // A market's own address while it takes applications (T469): its name, dates and the call,
      // with Apply and "Already applied? Sign in" to the vendor page.
      name: 'the market page, its application call',
      who: 'nobody',
      sizes: PUBLIC,
      open: at(marketPage('open'), 'market-page-call'),
    },
    {
      // Once its page stops taking applications, a notice says so, with "Vendor sign-in".
      name: 'the market page, applications closed',
      who: 'nobody',
      sizes: PUBLIC,
      open: at(marketPage('closed'), 'market-page-notice'),
    },
    {
      // A market's vendor page, signed out (ADR 0022): its name and the email step.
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
        // An address of its own each time: the screen sweeps open this once at each of its sizes,
        // and one address may ask for only so many codes (`sign_in_limits`).
        const address = `e2e-screens-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
        await page.getByTestId('vendor-sign-in-email-input').fill(address);
        await page.getByTestId('vendor-sign-in-request-btn').click();
        await visible(page, 'vendor-sign-in-code-input');
      },
    },
    {
      // A code that no longer works (T191 F22): the field and Sign in give way to Send a new code.
      name: 'the vendor page, a used-up code',
      who: 'nobody',
      sizes: PUBLIC,
      open: async (page, seed) => {
        await at(vendorPage('open'), 'vendor-sign-in-email-input')(page, seed);
        const address = `e2e-screens-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
        await page.getByTestId('vendor-sign-in-email-input').fill(address);
        await page.getByTestId('vendor-sign-in-request-btn').click();
        await visible(page, 'vendor-sign-in-code-input');
        // Four of its five tries used, so one wrong try uses it up through the real verify.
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
      // The form, opened in place on the vendor page by Edit (ADR 0022).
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
      // A question of more than 12 options (T223), which only a long form reaches: the fixture's
      // questions stand in for the market's, one in error, one with a chip and its list open.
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
        // The answers typed here are kept in this tab (T271), and the tab is shared by the next size,
        // which would reopen the form on them with no Edit to click. Only the draft goes: the tab's
        // sign-in is kept there too.
        await page.evaluate(() => sessionStorage.removeItem('conventioner.applicationDraft'));
      },
    },
    {
      // A vendor on a market day (ADR 0022): today's seat on top, with the door code's field.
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
      // Both chips and the one Undo, and a past day that reads both times (T496).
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
      // The switch off: no control, and who checks them out.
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
      // Archived after it ran: each seat, and when they came.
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

/** Every screen and deliberate state the sweeps walk, each in one of `SCREEN_GROUPS`. */
export const SCREENS: Screen[] = Object.values(SCREEN_GROUPS).flat();

/** One seat, as the vendor's own read lists it. */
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

/**
 * A vendor signed in at `market`'s vendor page, their own read answered with `seats` (today's date
 * given): the screen sweeps open each state at each of its sizes, and a real sign-in each time
 * would pass the limits a caller and an address may sign in by (`sign_in_limits`). The page's own
 * read is the server's, so a market in its days has its self check-in switch set first, in the
 * database since nobody here is signed in to turn it: on unless a state is of the switch off, since
 * the vendor's own controls are offered only where it is on (T496), and the door code's states
 * turn it off and on. Today is reckoned from one instant, at which the page's clock is held before it
 * opens: a run that passes midnight between the seats and the page would find no today card.
 */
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

/** Two questions of more than 12 options, one choice and several, both unanswered and required. */
const LONG_QUESTIONS = (['long_one', 'long_several'] as const).map((key, at) => ({
  key,
  label: at === 0 ? 'What do you sell most of?' : 'Which clubs do you belong to?',
  type: at === 0 ? 'select' : 'multi_select',
  required: true,
  options: Array.from({ length: 60 }, (_, option) => `Answer ${option + 1}`),
  order: 100 + at,
}));

/** Signs the page's browser in as `who`, over the API: the sign-in pages are screens of their own. */
export async function signIn(page: Page, who: Who, seed: TheScreensSeed): Promise<void> {
  if (who === 'nobody') return;
  if (who === 'applicant') {
    // A code planted as the email would carry it, used once, so each sign-in plants its own.
    const email = seed.applicant.email;
    createApplicantLoginChallenge(seed.open.marketId, email, '424242');
    const res = await page.request.post(
      `${APP_API}/public/markets/${seed.open.marketSlug}/applicant-login/verify-code`,
      { data: { email, code: '424242', captcha_token: HUMAN_CHECK_TOKEN } },
    );
    expect(res.ok(), `the applicant's sign-in: ${res.status()}`).toBe(true);
    const { token } = (await res.json()) as { token: string };
    // The tab keeps a vendor's sign-in (`stores/application.ts`).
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
    viewer: SCREENS_VIEWER,
    'no organization': NO_ORG_USER,
    invitee: SCREENS_INVITEE,
    club: seed.approvalClub,
    'approved newcomer': seed.approvedNewcomer,
  }[who];
  // At the page's own address for the API (`APP_API`), as its sign-in page would sign in.
  await loginViaApi(page.request, APP_API, user.email, user.password);
  // The shell keeps who is signed in here, and the router reads it before any probe (`App.vue`).
  await page.addInitScript(
    (email) => localStorage.setItem('user', JSON.stringify(email)),
    user.email,
  );
}

/**
 * Opens a screen and lets it come to rest: its requests answered, its fonts loaded and its
 * transitions run. A row can draw before its name arrives on a second request (a payments row's
 * name and address come from the market's tables), so a sweep that measured it then would hold the
 * one-line box and judge the two-line box that follows as focus resizing it.
 */
export async function openScreen(page: Page, s: Screen, seed: TheScreensSeed): Promise<void> {
  await s.open(page, seed);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
}
