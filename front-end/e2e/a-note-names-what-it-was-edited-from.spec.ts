import type { APIRequestContext, PlaywrightWorkerArgs } from '@playwright/test';
import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { loginViaApi, seedPublishedMarketWithAssignments } from './helpers/seeds';
import { grantMarketRole } from './helpers/grantMarketRole';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { marketScreenPath, oneByOnePath } from './helpers/marketScreens';
import { FollowUpDialog } from './pages/FollowUpDialog';
import {
  seedApplicationWithStatus,
  seedPhaseMarket,
  transitionMarket,
} from './helpers/seedPhaseMarket';
import { mongoEval } from './helpers/mongo';

const COLLEAGUE = { email: 'note-colleague@example.test', password: 'ColleaguePass123!' };
const VENDOR = 'alice@example.com';
const MINE = 'Wants the table by the window';
const THEIRS = 'Bringing a second chair';

test.beforeAll(() => {
  ensureVerifiedUser(COLLEAGUE.email, COLLEAGUE.password);
});

async function colleagueStores(
  playwright: PlaywrightWorkerArgs['playwright'],
  noteUrl: string,
  note: string,
) {
  const colleague: APIRequestContext = await playwright.request.newContext();
  try {
    await loginViaApi(colleague, BACKEND_URL, COLLEAGUE.email, COLLEAGUE.password);
    const stored = await colleague.put(noteUrl, { data: { note } });
    expect(stored.ok(), await stored.text()).toBe(true);
  } finally {
    await colleague.dispose();
  }
}

test('a colleague’s note saved while the drawer was open is shown before mine replaces it', async ({
  authenticatedPage: page,
  request,
  playwright,
  expectAccessible,
}) => {
  const seed = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  await grantMarketRole(request, seed.marketId, COLLEAGUE, 'editor');
  const noteUrl = `${BACKEND_URL}/markets/${seed.marketId}/vendor-notes/${encodeURIComponent(VENDOR)}`;

  await page.goto(
    `${marketScreenPath(seed.marketId, 'vendors')}?vendor=${encodeURIComponent(VENDOR)}`,
  );
  const notes = page.getByTestId('vendors-detail-notes');
  const box = notes.getByTestId('vendors-detail-notes-note-input');
  const save = notes.getByTestId('vendors-detail-notes-note-save');
  const newer = notes.getByTestId('vendors-detail-notes-newer');
  await box.fill(MINE);

  await colleagueStores(playwright, noteUrl, THEIRS);
  await save.click();

  await expect(newer).toContainText(`${COLLEAGUE.email} changed this note while you were writing.`);
  await expect(newer).toContainText(THEIRS);
  await expect(box).toHaveValue(MINE);
  await expect(save).toBeDisabled();
  await expect(save).toHaveAccessibleDescription('Saving waits until you choose.');
  await expectAccessible('the notes block with a newer note');

  await newer.getByTestId('vendors-detail-notes-newer-keep').click();
  await expect(box).toBeFocused();
  await expect(newer).toHaveCount(0);
  await save.click();

  await expect(notes).toContainText(TEST_USER.email);
  await expect(save).toBeDisabled();
  const stored = await request.get(`${BACKEND_URL}/markets/${seed.marketId}/vendor-notes`);
  expect((await stored.json()).notes[VENDOR].note).toBe(MINE);
});

test('a colleague’s note saved while the follow-up dialog was open holds the mark', async ({
  authenticatedPage: page,
  request,
  playwright,
  expectAccessible,
}) => {
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, marketId, 'applications');
  const nadia = seedApplicationWithStatus(marketId, 'open', 'nadia@ember.test');
  await grantMarketRole(request, marketId, COLLEAGUE, 'editor');
  const noteUrl = `${BACKEND_URL}/markets/${marketId}/vendor-notes/${encodeURIComponent('nadia@ember.test')}`;
  const statusStored = () =>
    mongoEval(`db.applications.findOne({ id: ${JSON.stringify(nadia)} }).status`);

  await page.goto(oneByOnePath(marketId));
  await page.getByTestId('app-monitor-follow-up-button').click();
  const followUp = new FollowUpDialog(page);
  const newer = followUp.dialog.getByTestId('follow-up-note-newer');
  await followUp.note.fill(MINE);
  await colleagueStores(playwright, noteUrl, THEIRS);
  await followUp.submit.click();

  await expect(newer).toContainText(`${COLLEAGUE.email} changed this note while you were writing.`);
  await expect(newer).toContainText(THEIRS);
  await expect(page.getByTestId('follow-up-error')).toHaveText(
    'This note changed while you were writing, so yours was not saved.',
  );
  await expect(followUp.note).toHaveValue(MINE);
  await expect(followUp.submit).toBeDisabled();
  await expect(followUp.submit).toHaveAccessibleDescription('Saving waits until you choose.');
  expect(statusStored()).toBe('open');
  await expectAccessible('the follow-up dialog with a newer note');

  await newer.getByTestId('follow-up-note-newer-keep').click();
  await expect(followUp.note).toBeFocused();
  await expect(page.getByTestId('follow-up-error')).toHaveCount(0);
  expect(statusStored()).toBe('open');
  await followUp.confirm();

  await expect.poll(statusStored).toBe('needs_follow_up');
  const stored = await request.get(`${BACKEND_URL}/markets/${marketId}/vendor-notes`);
  expect((await stored.json()).notes['nadia@ember.test'].note).toBe(MINE);
});
