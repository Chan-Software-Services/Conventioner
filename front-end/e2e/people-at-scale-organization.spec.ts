import type { Locator } from '@playwright/test';
import { test, expect } from './fixtures';
import { MarketsPage } from './pages/MarketsPage';
import { OrganizationsPage } from './pages/OrganizationsPage';
import {
  expectLaidOut,
  idsNamed,
  openManageOrganization,
  PAGE,
  readsMade,
  requestsWhile,
  seedOnePersonMarket,
  usersReadsWhile,
} from './helpers/peopleAtScale';
import { PHONE_AND_DESK } from './helpers/phoneWindow';
import { seedPeopleAtScale, type PeopleAtScaleSeed } from './helpers/seedPeopleAtScale';

test.describe('Manage organization at 150 people', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.setTimeout(120_000);

  let seed: PeopleAtScaleSeed;
  test.beforeEach(async ({ request }) => {
    seed = await seedPeopleAtScale(request);
  });

  test('names every admin and member in one read of the database', async ({
    authenticatedPage: page,
  }) => {
    const seededIds = new Set(seed.people.map((person) => person.id));
    await requestsWhile(page, {}, () => new MarketsPage(page).goto());

    let requests: string[] = [];
    const reads = await usersReadsWhile(async () => {
      requests = await requestsWhile(page, {}, async () => {
        await openManageOrganization(page, seed.orgId, seed.counts);
      });
    });

    const alone = reads.map((read) => idsNamed(read).alone).filter((id) => id && seededIds.has(id));
    expect(alone, 'a seeded person read alone').toEqual([]);
    const batches = reads.filter((read) => idsNamed(read).batch.some((id) => seededIds.has(id)));
    const organizationReads = requests.filter((made) => made === 'GET /api/organizations');
    expect(organizationReads).toHaveLength(2);
    expect(batches).toHaveLength(organizationReads.length);
    for (const read of batches) {
      const batch = new Set(idsNamed(read).batch);
      expect([...seededIds].filter((id) => !batch.has(id))).toEqual([]);
    }
    expect(readsMade(reads).length, 'the reads the opening made').toBeLessThan(10);
  });

  test('opens with as many requests as an organization of one person', async ({
    authenticatedPage: page,
    request,
  }) => {
    const onePerson = await seedOnePersonMarket(request);

    const forOne = await requestsWhile(page, { org: onePerson.orgId }, async () => {
      await openManageOrganization(page, onePerson.orgId, { admins: 0, members: 0 });
    });
    const forMany = await requestsWhile(page, { org: seed.orgId }, async () => {
      await openManageOrganization(page, seed.orgId, seed.counts);
    });

    expect(forMany).toEqual(forOne);
  });
});

for (const size of PHONE_AND_DESK) {
  test.describe(`Admins and Members at 150 people, ${size.name}`, () => {
    test.use(size.use);
    test.setTimeout(120_000);

    let seed: PeopleAtScaleSeed;
    let orgs: OrganizationsPage;
    const press = (locator: Locator) => (size.phone ? locator.tap() : locator.click());

    test.beforeEach(async ({ authenticatedPage: page, request }) => {
      seed = await seedPeopleAtScale(request);
      orgs = await openManageOrganization(page, seed.orgId, seed.counts);
    });

    test('Members reads a page at a time, and fits', async ({ authenticatedPage: page }) => {
      const whole = seed.counts.members;
      await expect(orgs.membersFind).toHaveAccessibleName('Find in members');
      await expect(orgs.membersCount).toHaveText(`Showing ${PAGE} of ${whole}`);
      await expect(orgs.memberEmails).toHaveCount(PAGE);
      await expectLaidOut(page, 'the first page of Members');

      await expect(orgs.membersMore).toHaveText(`Show ${PAGE} more`);
      await press(orgs.membersMore);
      await expect(orgs.membersCount).toHaveText(`Showing ${2 * PAGE} of ${whole}`);
      await press(orgs.membersMore);
      await expect(orgs.membersCount).toHaveText(`${whole} members`);
      await expect(orgs.membersMore).toHaveCount(0);

      await orgs.membersFind.fill('person');
      await expect(page).not.toHaveURL(/[?&]q=/);

      if (size.phone) {
        await page.setViewportSize({ width: 320, height: 640 });
        await expectLaidOut(page, 'Members at 320');
      }
    });

    test('finds one member, and Remove asks about that member, keeping the words', async ({
      authenticatedPage: page,
    }) => {
      const whole = seed.counts.members;
      const { email } = seed.members[whole - 1]!;
      const part = email.slice(2, 10).toUpperCase();
      await orgs.membersFind.fill(part);
      await expect(orgs.membersCount).toHaveText(`1 of ${whole} matches "${part}"`);
      await expect(orgs.memberEmails).toHaveText([email]);
      await expectLaidOut(page, 'one member found');

      await press(orgs.removeMemberButtons);
      await expect(orgs.removeConfirm).toHaveAccessibleName(
        `Remove ${email} from ${seed.orgName}?`,
      );
      await press(orgs.removeConfirmButton);
      await expect(orgs.removeConfirm).toHaveCount(0);

      await expect(orgs.membersFind).toHaveValue(part);
      await expect(orgs.membersCount).toHaveText(`Nothing matches "${part}"`);
      await expect(orgs.members).toBeFocused();
    });
  });
}
