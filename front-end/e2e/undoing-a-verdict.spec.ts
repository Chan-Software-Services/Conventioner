import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import {
  seedApplicationWithStatus,
  seedPhaseMarket,
  transitionMarket,
} from './helpers/seedPhaseMarket';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { grantMarketRole } from './helpers/grantMarketRole';
import { withUser } from './helpers/withUser';
import { ApplicationMonitorPage } from './pages/ApplicationMonitorPage';

const EDITOR = { email: 'e2e-undo-editor@example.com', password: 'e2epassword123' } as const;

let marketId = '';

test.beforeAll(async ({ request }) => {
  ensureVerifiedUser(EDITOR.email, EDITOR.password);
  ({ marketId } = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    intakeMode: 'form',
  }));
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');
  seedApplicationWithStatus(marketId, 'reviewer_approved', 'cleo@fern.test', {
    essential_full_name: 'Cleo Fern',
  });
  seedApplicationWithStatus(marketId, 'open', 'ben@ember.test', {
    essential_full_name: 'Ben Okafor',
  });
  seedApplicationWithStatus(marketId, 'open', 'ana@thistle.test', {
    essential_full_name: 'Ana Rivera',
  });
  await grantMarketRole(request, marketId, EDITOR, 'editor');
});

test.use({ viewport: { width: 1440, height: 900 } });

test('an Editor rejects by key, undoes from the line, and finds an earlier verdict at the top', async ({
  browser,
}) => {
  await withUser(browser, EDITOR.email, EDITOR.password, async (page) => {
    const review = new ApplicationMonitorPage(page);
    await review.goto(marketId);
    await review.waitForLoaded();

    await review.approve('ben@ember.test');

    await review.advanceTo('ana@thistle.test');
    await expect(review.name).toHaveText('Ana Rivera');
    await page.keyboard.press('r');
    await expect(review.undoLine).toContainText('Rejected Ana Rivera (ana@thistle.test).');
    await expect(review.undoLine).toHaveAttribute('role', 'status');

    await review.undoButton.click();
    await expect(review.undoLine).toHaveCount(0);
    await expect(review.email).toHaveText('ana@thistle.test');
    await expect(review.status).toHaveText('Open');

    await expect(review.decidedOpen).toBeInViewport();
    const button = await review.decidedOpen.boundingBox();
    const card = await review.card.boundingBox();
    expect(button!.y + button!.height).toBeLessThanOrEqual(card!.y);

    await review.openDecided();
    await expect(review.decidedNames).toHaveText(['Ben Okafor', 'Cleo Fern']);
    await expect(review.decidedEmails).toHaveText(['ben@ember.test', 'cleo@fern.test']);
  });
});

test('a key pressed on the next card before it is handed out lands on that card', async ({
  browser,
}) => {
  seedApplicationWithStatus(marketId, 'open', 'dee@wren.test', {
    essential_full_name: 'Dee Wren',
  });
  await withUser(browser, EDITOR.email, EDITOR.password, async (page) => {
    const review = new ApplicationMonitorPage(page);
    await review.goto(marketId);
    await review.waitForLoaded();
    await review.advanceTo('ana@thistle.test');

    let handOver = () => {};
    const held = new Promise<void>((resolve) => {
      handOver = resolve;
    });
    await page.route('**/review/next', async (route) => {
      await held;
      await route.continue();
    });

    await page.keyboard.press('a');
    await expect(review.undoLine).toContainText('Approved Ana Rivera (ana@thistle.test).');
    await expect(review.email).toHaveText('dee@wren.test');
    await page.keyboard.press('r');
    await expect(review.undoLine).toContainText('Approved Ana Rivera (ana@thistle.test).');

    handOver();
    await expect(review.undoLine).toContainText('Rejected Dee Wren (dee@wren.test).');
  });
});
