import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { loginViaApi, seedPublishedMarketWithAssignments } from './helpers/seeds';
import { grantMarketRole } from './helpers/grantMarketRole';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { marketScreenPath } from './helpers/marketScreens';

const COLLEAGUE = { email: 'note-colleague@example.test', password: 'ColleaguePass123!' };
const VENDOR = 'alice@example.com';
const MINE = 'Wants the table by the window';
const THEIRS = 'Bringing a second chair';

test.beforeAll(() => {
  ensureVerifiedUser(COLLEAGUE.email, COLLEAGUE.password);
});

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

  const colleague = await playwright.request.newContext();
  try {
    await loginViaApi(colleague, BACKEND_URL, COLLEAGUE.email, COLLEAGUE.password);
    const theirs = await colleague.put(noteUrl, { data: { note: THEIRS } });
    expect(theirs.ok(), await theirs.text()).toBe(true);
  } finally {
    await colleague.dispose();
  }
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
