import { expect, type APIRequestContext } from '@playwright/test';
import { BACKEND_URL, TEST_USER } from '../fixtures';
import { runBackendScript } from './backendScript';
import { loginViaApi } from './seeds';
import { grantMarketRole, placeInOrganization } from './grantMarketRole';
import { withStackLock } from './stackLock';
import { seedApplicationWithStatus, seedPhaseMarket, transitionMarket } from './seedPhaseMarket';
import { uniqueMarketName } from './uniqueName';

export const PEOPLE_AT_SCALE_DOMAIN = 'people-at-scale.test';
export const PEOPLE_AT_SCALE_PASSWORD = 'e2epeopleatscale123';

const PEOPLE = 153;
const ADMINS = 3;
const EDITORS = 20;
const REVIEWERS = 12;
const APPLICATIONS = 5;

export interface SeededPerson {
  id: string;
  email: string;
}

export interface PeopleAtScaleSeed {
  marketId: string;
  marketName: string;
  orgId: string;
  orgName: string;
  owner: SeededPerson;
  people: SeededPerson[];
  admins: SeededPerson[];
  members: SeededPerson[];
  editors: SeededPerson[];
  reviewers: SeededPerson[];
  counts: {
    withAccess: number;
    admins: number;
    members: number;
    reviewers: number;
    applications: number;
  };
}

export function personAtScale(n: number): string {
  return `person-${String(n).padStart(3, '0')}@${PEOPLE_AT_SCALE_DOMAIN}`;
}

function signingIn(person: SeededPerson) {
  return { email: person.email, password: PEOPLE_AT_SCALE_PASSWORD };
}

async function ensureVerifiedPeople(emails: string[], password: string): Promise<SeededPerson[]> {
  const output = await withStackLock('the people at scale accounts', async () =>
    runBackendScript('create_test_user.py', '--bulk', password, ...emails),
  );
  const ids = new Map<string, string>();
  for (const line of output.split('\n')) {
    const [outcome, email, id] = line.trim().split(' ');
    if ((outcome === 'created' || outcome === 'exists') && email && id) ids.set(email, id);
  }
  return emails.map((email) => {
    const id = ids.get(email);
    if (!id) {
      throw new Error(`create_test_user.py --bulk did not answer ${email}.\nOutput:\n${output}`);
    }
    return { id, email };
  });
}

export async function seedPeopleAtScale(request: APIRequestContext): Promise<PeopleAtScaleSeed> {
  const people = await ensureVerifiedPeople(
    Array.from({ length: PEOPLE }, (_, i) => personAtScale(i + 1)),
    PEOPLE_AT_SCALE_PASSWORD,
  );
  const admins = people.slice(0, ADMINS);
  const members = people.slice(ADMINS);
  const editors = members.slice(0, EDITORS);
  const reviewers = editors.slice(0, REVIEWERS);

  await loginViaApi(request, BACKEND_URL, TEST_USER.email, TEST_USER.password);
  const orgName = uniqueMarketName('Example People Org');
  const org = await request.post(`${BACKEND_URL}/organizations`, { data: { name: orgName } });
  expect(org.ok(), await org.text()).toBeTruthy();
  const orgId = (await org.json()).organization_id as string;
  for (const [place, placed] of [
    ['admin', admins],
    ['member', members],
  ] as const) {
    for (const person of placed) {
      await placeInOrganization(request, orgId, signingIn(person), place);
    }
  }

  const market = await seedPhaseMarket(request, BACKEND_URL, TEST_USER.email, TEST_USER.password, {
    intakeMode: 'form',
    orgId,
  });
  await transitionMarket(request, BACKEND_URL, TEST_USER.email, market.marketId, 'applications');
  for (let n = 1; n <= APPLICATIONS; n++) {
    seedApplicationWithStatus(
      market.marketId,
      'open',
      `people-at-scale-applicant-${n}@example.com`,
    );
  }
  for (const editor of editors) {
    await grantMarketRole(request, market.marketId, signingIn(editor), 'editor');
  }
  const chosen = await request.put(`${BACKEND_URL}/markets/${market.marketId}/reviewers`, {
    data: { reviewers: reviewers.map((person) => person.email) },
  });
  expect(chosen.ok(), await chosen.text()).toBeTruthy();

  return {
    marketId: market.marketId,
    marketName: market.marketName,
    orgId,
    orgName,
    owner: { id: market.userId, email: TEST_USER.email },
    people,
    admins,
    members,
    editors,
    reviewers,
    counts: {
      withAccess: 1 + admins.length + members.length,
      admins: admins.length,
      members: members.length,
      reviewers: reviewers.length,
      applications: APPLICATIONS,
    },
  };
}
