import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedPublishedMarketWithAssignments } from './helpers/seeds';
import { marketScreenPath } from './helpers/marketScreens';
import { AttendanceStatusPage } from './pages/AttendanceStatusPage';
import { mongoEval } from './helpers/mongo';

function askFor(marketId: string, email: string, request: string): void {
  mongoEval(
    `db.applications.updateOne({market_id:${JSON.stringify(marketId)}, applicant_email:${JSON.stringify(email)}}, {$set:{"form_data.essential_request": ${JSON.stringify(request)}}})`,
  );
}

test('a request and a note follow the vendor from Vendors to the door, where it is handled', async ({
  authenticatedPage: page,
  request,
}) => {
  const seed = await seedPublishedMarketWithAssignments(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  askFor(seed.marketId, 'alice@example.com', 'An extra chair, please');

  await page.goto(`${marketScreenPath(seed.marketId, 'vendors')}?vendor=alice%40example.com`);
  const notes = page.getByTestId('vendors-detail-notes');
  await expect(notes.getByTestId('vendors-detail-notes-request')).toContainText(
    'An extra chair, please',
  );
  await notes.getByTestId('vendors-detail-notes-note-input').fill('Chair set aside by the door');
  await notes.getByTestId('vendors-detail-notes-note-save').click();
  await expect(notes).toContainText(TEST_USER.email);

  const attendance = new AttendanceStatusPage(page);
  await attendance.goto(seed.marketId);
  const alice = page.getByTestId('attendance-notes-alice@example.com');
  await expect(alice.getByTestId('attendance-notes-alice@example.com-request-marker')).toHaveText(
    'Request',
  );
  await expect(page.getByTestId('attendance-notes-bob@example.com')).toHaveCount(0);

  await alice.getByTestId('attendance-notes-alice@example.com-summary').click();
  await expect(alice.getByTestId('attendance-notes-alice@example.com-note-input')).toHaveValue(
    'Chair set aside by the door',
  );
  await alice.getByTestId('attendance-notes-alice@example.com-handled').check();
  await expect(alice.getByTestId('attendance-notes-alice@example.com-request-marker')).toHaveText(
    'Request handled',
  );
});
