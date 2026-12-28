import { test, expect, TEST_USER, BACKEND_URL } from './fixtures';
import { seedAssignedMarket } from './helpers/seedAssignedMarket';
import { seedApprovedVendor } from './helpers/seedApplication';
import { SEED_MARKET_DATE } from './helpers/seeds';
import { mongoEval } from './helpers/mongo';
import { connectToFakeDiscord, fakeDiscordId, seedFakeDiscordServer } from './helpers/fakeDiscord';
import { VendorsPage } from './pages/VendorsPage';
import { VendorExportDialog } from './pages/VendorExportDialog';

test('Export from “Not found” downloads exactly the vendors the page shows as not found', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedAssignedMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
  );
  const guildId = fakeDiscordId();
  const roleId = fakeDiscordId();
  const botRoleId = fakeDiscordId();
  seedFakeDiscordServer({
    guildId,
    name: 'Riverside Makers',
    roles: [
      { id: roleId, name: 'Vendor', position: 1 },
      { id: botRoleId, name: 'Conventioner', position: 2 },
    ],
    botRoles: [botRoleId],
    members: [
      { id: '2001', username: 'alice.makes', roles: [roleId] },
      { id: '2002', username: 'cy.ceramics' },
    ],
  });
  connectToFakeDiscord(marketId, {
    guildId,
    guildName: 'Riverside Makers',
    roleId,
    roleName: 'Vendor',
  });
  for (const [email, username] of [
    ['e2e-discord-cy@example.com', 'cy.ceramics'],
    ['e2e-discord-dee@example.com', 'dee_prints'],
  ]) {
    seedApprovedVendor(marketId, email, {
      dates: [SEED_MARKET_DATE],
      tiers: ['Gold'],
      extra: { discord_username: username },
    });
  }
  for (const [email, username] of [
    ['alice@example.com', 'alice.makes'],
    ['bob@example.com', 'bobb'],
  ]) {
    mongoEval(
      `db.applications.updateOne({ market_id: ${JSON.stringify(marketId)}, applicant_email: ` +
        `${JSON.stringify(email)} }, { $set: { 'form_data.discord_username': ` +
        `${JSON.stringify(username)} } })`,
    );
  }
  mongoEval(
    `db.applications.updateOne({ market_id: ${JSON.stringify(marketId)}, applicant_email: ` +
      `'bob@example.com' }, { $set: { answer_updates: { discord_username: ${JSON.stringify({
        value: 'bob.bakes',
        by: { user_id: null, email: TEST_USER.email },
        at: '2026-10-30T12:00:00Z',
        over: 'bobb',
      })} } } })`,
  );

  const states: Record<string, string> = {
    'alice@example.com': 'Has the role',
    'bob@example.com': 'Not found',
    'e2e-discord-cy@example.com': 'In the server',
    'e2e-discord-dee@example.com': 'Not found',
  };

  const vendors = new VendorsPage(page);
  await vendors.goto(marketId);
  await expect(vendors.vendorListItems).toHaveCount(4, { timeout: 15000 });
  await vendors.checkDiscordButton.click();
  await expect(vendors.discordStates).toHaveCount(4);
  for (const [email, state] of Object.entries(states)) {
    await expect(vendors.discordStateOf(email)).toHaveText(`Discord: ${state}`);
  }
  await vendors.discordFilter.selectOption('not_found');
  await expect(vendors.vendorListItems).toHaveCount(2);
  const listed = await vendors.vendorListItems.allTextContents();
  const shown = Object.keys(states)
    .filter((email) => listed.some((text) => text.includes(email)))
    .sort();
  expect(shown).toEqual(['bob@example.com', 'e2e-discord-dee@example.com']);

  await vendors.exportButton.click();
  const dialog = new VendorExportDialog(page);
  await expect(dialog.window).toBeVisible();
  await expect(dialog.filtersSummary).toHaveText('Discord: Not found');
  await dialog.showFilters();
  await expect(dialog.discordState('not_found')).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.discordState('in_server')).toHaveAttribute('aria-pressed', 'false');
  await expect(dialog.group('discord')).toContainText('Discord username');
  await expect(dialog.group('answers')).not.toContainText('Discord Username');

  await dialog.column('status').uncheck();
  await dialog.column('discordUsername').check();
  await expect(dialog.summary).toHaveText('2 vendors, 3 columns');
  await expect(dialog.previewHeader).toHaveText(/^Name\s*Email\s*Discord username$/);

  const { text } = await dialog.download();
  const lines = text.slice(1).trim().split(/\r?\n/);
  expect(lines[0]).toBe('Name,Email,Discord username');
  const rows = lines
    .slice(1)
    .map((line) => line.split(','))
    .sort((a, b) => a[1]!.localeCompare(b[1]!));
  expect(rows.map((row) => row[1])).toEqual(shown);
  expect(rows.map((row) => row[2])).toEqual(['bob.bakes', 'dee_prints']);
  for (const row of rows) expect(row[0]).not.toBe('');
});
