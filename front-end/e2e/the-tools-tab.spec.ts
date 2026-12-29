import { test, expect, TEST_USER, BACKEND_URL, ApplicationFormPage } from './fixtures';
import { seedDraftMarket } from './helpers/seedDraftMarket';
import { seedPhaseMarket } from './helpers/seedPhaseMarket';
import { ensureTestOrg } from './helpers/seeds';
import { marketScreenPath, marketSetupPath } from './helpers/marketScreens';
import { mongoEval } from './helpers/mongo';
import { fakeDiscordId, seedFakeDiscordServer } from './helpers/fakeDiscord';
import { ensureVerifiedUser } from './helpers/verifiedUser';
import { grantMarketRole } from './helpers/grantMarketRole';
import { withUser } from './helpers/withUser';
import { PHONE } from './helpers/screens';
import { widths } from './helpers/phoneWindow';
import {
  detectLayout,
  gates,
  minTargetAt,
  SPACE_SCALE,
  TYPE_SCALE,
} from './helpers/layoutDetectors';
import { ToolsPage } from './pages/ToolsPage';

const VIEWER = { email: 'e2e-tools-viewer@example.com', password: 'e2etoolsviewer1' };

function connectWithNothingChosen(marketId: string): string {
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
    members: [],
  });
  mongoEval(
    `db.markets.updateOne({ id: ${JSON.stringify(marketId)} }, { $set: { discord: ${JSON.stringify({
      guildId,
      guildName: 'Riverside Makers',
    })} } })`,
  );
  return roleId;
}

test.beforeAll(async ({ request }) => {
  await ensureTestOrg(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
});

test('the Discord card stands on the Tools tab, left of Stats, and no longer on Market Setup', async ({
  authenticatedPage: page,
  browser,
  request,
}) => {
  ensureVerifiedUser(VIEWER.email, VIEWER.password);
  const { marketId } = await seedDraftMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  mongoEval(
    `db.markets.updateOne({ id: ${JSON.stringify(marketId)} }, { $set: { discord: ${JSON.stringify({
      guildId: '2909267986263572999',
      guildName: 'Riverside Makers',
      roleId: '2909267986263573001',
      roleName: 'Vendor',
      inviteLink: 'https://discord.gg/riverside',
    })} } })`,
  );
  await grantMarketRole(request, marketId, VIEWER, 'viewer');

  await page.goto(marketSetupPath(marketId, 'setup'));
  await expect(page.getByTestId('plan-card-dates')).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('plan-card-discord')).toHaveCount(0);
  const tabs = page.getByTestId('market-bar-tabs').locator('[data-testid^="market-bar-tab-"]');
  await expect(tabs.nth(5)).toHaveText('Tools');
  await expect(tabs.nth(6)).toHaveText('Stats');

  const tools = new ToolsPage(page);
  await page.getByTestId('market-bar-tab-tools').click();
  await expect(page).toHaveURL(new RegExp(`/markets/${marketId}/tools$`));
  await expect(page.getByTestId('market-bar-tab-tools')).toHaveClass(/active/);
  await expect(tools.serverName).toHaveText('Riverside Makers');
  await page.reload();
  await expect(tools.serverName).toHaveText('Riverside Makers', { timeout: 15000 });

  await withUser(browser, VIEWER.email, VIEWER.password, async (viewer) => {
    const theirs = new ToolsPage(viewer);
    await theirs.goto(marketId);
    await expect(theirs.serverName).toHaveText('Riverside Makers', { timeout: 15000 });
    await expect(theirs.roleValue).toHaveText('Vendor');
    await expect(theirs.inviteValue).toHaveText('https://discord.gg/riverside');
    await expect(theirs.discordCard.getByRole('button')).toHaveCount(0);
  });
});

test('a half-typed invite link is refused in its own words, and stays to be finished', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedDraftMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  const guildId = fakeDiscordId();
  const roleId = fakeDiscordId();
  const botRoleId = fakeDiscordId();
  seedFakeDiscordServer({
    guildId,
    name: 'Riverside Makers',
    roles: [
      { id: botRoleId, name: 'Conventioner', position: 1 },
      { id: roleId, name: 'Vendor', position: 2 },
    ],
    botRoles: [botRoleId],
    members: [],
  });
  mongoEval(
    `db.markets.updateOne({ id: ${JSON.stringify(marketId)} }, { $set: { discord: ${JSON.stringify({
      guildId,
      guildName: 'Riverside Makers',
    })} } })`,
  );

  const tools = new ToolsPage(page);
  await tools.goto(marketId);
  await expect(
    tools.roleOption(roleId),
    'the stack answers for Discord only with DISCORD_FAKE=true (docs/TESTING.md)',
  ).toBeAttached({ timeout: 15000 });

  await tools.leaveInviteLink('discord.gg/abc');
  await expect(tools.inviteError).toHaveText(
    'An invite link is a web address starting https://, like https://discord.gg/abc123.',
  );
  await expect(tools.inviteInput).toHaveValue('discord.gg/abc');

  await tools.roleChoice.pick(roleId);
  await expect(tools.roleWarning).toBeVisible();
  await expect(tools.inviteInput).toHaveValue('discord.gg/abc');
  await expect(tools.inviteError).toBeVisible();

  await tools.leaveInviteLink('https://discord.gg/abc');
  await expect(tools.inviteError).toHaveCount(0);
  await page.reload();
  await expect(tools.inviteInput).toHaveValue('https://discord.gg/abc', { timeout: 15000 });

  await tools.leaveInviteLink('discord.gg/abc');
  await expect(tools.inviteError).toBeVisible();
  await tools.leaveInviteLink('');
  await expect(tools.inviteError).toHaveCount(0);
  await expect(tools.inviteInput).toHaveValue('');
  await page.reload();
  await expect(tools.roleChoice.root).toHaveValue(roleId, { timeout: 15000 });
  await expect(tools.inviteInput).toHaveValue('');
});

test('the card says where roles are given, and walks what is missing down to the assignment', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  const roleId = connectWithNothingChosen(marketId);
  const tools = new ToolsPage(page);
  const address = new RegExp(`${marketScreenPath(marketId, 'tools')}$`);
  await tools.goto(marketId);
  await expect(
    tools.roleOption(roleId),
    'the stack answers for Discord only with DISCORD_FAKE=true (docs/TESTING.md)',
  ).toBeAttached({ timeout: 15000 });

  await expect(tools.giving).toContainText(
    'Check who is in the server and give roles on the Vendors page.',
  );
  await expect(tools.givingItems).toHaveText([
    'Choose the role to give',
    'Choose the question that asks their Discord username',
    'Make the assignment',
  ]);
  await expect(tools.givingVendorsLink).toHaveCount(0);

  await tools.givingNeedsRole.click();
  await expect(tools.roleChoice.root).toBeFocused();
  await expect(page).toHaveURL(address);
  await page.keyboard.press('Escape');
  await tools.roleChoice.pick(roleId);
  await expect(tools.givingNeedsRole).toHaveCount(0);

  await tools.givingNeedsQuestion.click();
  await expect(tools.questionChoice.root).toBeFocused();
  await expect(page).toHaveURL(address);
  await page.keyboard.press('Escape');
  await tools.questionChoice.pick('name');
  await expect(tools.givingNeedsQuestion).toHaveCount(0);
  await expect(tools.givingItems).toHaveText(['Make the assignment']);

  await tools.givingNeedsAssignment.click();
  await expect(page).toHaveURL(new RegExp(`${marketScreenPath(marketId, 'settings')}$`));
});

test('a link to a select still answers in a browser that cannot open its list', async ({
  authenticatedPage: page,
  request,
}) => {
  await page.addInitScript(() => {
    delete (HTMLSelectElement.prototype as Partial<HTMLSelectElement>).showPicker;
  });
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  const roleId = connectWithNothingChosen(marketId);
  const tools = new ToolsPage(page);
  await tools.goto(marketId);
  await expect(tools.roleOption(roleId)).toBeAttached({ timeout: 15000 });
  const linkInk = await tools.givingNeedsRole.evaluate((link) => getComputedStyle(link).color);
  const labelInk = await tools.roleLabel.evaluate((label) => getComputedStyle(label).color);
  expect(labelInk, 'the label reads in its own ink first').not.toBe(linkInk);

  for (const [link, label, select] of [
    [tools.givingNeedsRole, tools.roleLabel, tools.roleChoice.root],
    [tools.givingNeedsQuestion, tools.questionLabel, tools.questionChoice.root],
  ] as const) {
    await link.click();

    await expect(select).toBeFocused();
    await expect(label).toHaveCSS('color', linkInk);
    await expect(select).toHaveCSS('box-shadow', 'none');
    await expect(select).toHaveCSS('outline-style', 'none');

    await expect(label).toHaveCSS('color', labelInk);
    await expect(select).toBeFocused();
  }
});

test('a form with no text question sends the organizer to the form, not an empty select', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedDraftMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  const roleId = connectWithNothingChosen(marketId);
  const tools = new ToolsPage(page);
  await tools.goto(marketId);
  await expect(tools.roleOption(roleId)).toBeAttached({ timeout: 15000 });

  await expect(tools.givingNeedsQuestion).toHaveText(
    'Add a question that asks their Discord username',
  );
  await tools.givingNeedsQuestion.click();
  await expect(page).toHaveURL(new RegExp(`${marketScreenPath(marketId, 'form')}$`));
});

test('the checklist fits a phone, each link a full target', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedPhaseMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  const roleId = connectWithNothingChosen(marketId);
  const tools = new ToolsPage(page);
  await page.setViewportSize(PHONE);
  await tools.goto(marketId);
  await expect(tools.roleOption(roleId)).toBeAttached({ timeout: 15000 });
  await expect(tools.giving).toBeVisible();

  for (const link of [
    tools.givingNeedsRole,
    tools.givingNeedsQuestion,
    tools.givingNeedsAssignment,
  ]) {
    const box = (await link.boundingBox())!;
    expect(box.height, await link.innerText()).toBeGreaterThanOrEqual(44);
  }
  const card = (await tools.discordCard.boundingBox())!;
  const block = (await tools.giving.boundingBox())!;
  expect(block.x + block.width, 'the block ends inside the card').toBeLessThanOrEqual(
    card.x + card.width,
  );
  expect(await widths(page), 'the Tools tab with the checklist keeps the window').toMatchObject({
    layout: PHONE.width,
    sideways: 0,
  });
  const findings = await page.evaluate(detectLayout, {
    spaceScale: SPACE_SCALE,
    textScale: TYPE_SCALE,
    minTarget: minTargetAt(PHONE.width),
  });
  expect(
    findings.filter((f) => gates(f, PHONE.width)).map((f) => `${f.kind} ${f.el}: ${f.detail}`),
    'the Tools tab with the checklist at 390x844 has layout findings',
  ).toEqual([]);
});

test('the form builder adds a Discord username question in one click, once', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedDraftMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  const form = new ApplicationFormPage(page);
  await page.goto(marketSetupPath(marketId, 'form'));
  await form.openStep('questions');

  await form.addDiscordButton.click();
  await expect(form.labelInput(0)).toHaveValue('Discord username');
  await expect(form.keyInput(0)).toHaveValue('discord_username');
  await expect(form.typeSelect(0)).toHaveValue('text');
  await expect(form.requiredCheckbox(0)).not.toBeChecked();
  await expect(form.addDiscordButton).toHaveCount(0);

  await form.save();
  await expect(form.saveSuccess).toBeVisible({ timeout: 15000 });
  await page.goto(marketScreenPath(marketId, 'form'));
  await form.openStep('questions');
  await expect(form.labelInput(0)).toHaveValue('Discord username', { timeout: 15000 });
  await expect(form.addDiscordButton).toHaveCount(0);
});

test('the Tools tab fits a phone, a draft with its three rail actions included', async ({
  authenticatedPage: page,
  request,
}) => {
  const { marketId } = await seedDraftMarket(
    request,
    BACKEND_URL,
    TEST_USER.email,
    TEST_USER.password,
    { intakeMode: 'form' },
  );
  const tools = new ToolsPage(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await tools.goto(marketId);
  await expect(tools.discordCard).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId('phase-rail-menu-button')).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'the page scrolls sideways on a phone').toBeLessThanOrEqual(0);
  await expect(page.getByTestId('phase-rail-menu-button')).toBeInViewport({ ratio: 1 });
});
