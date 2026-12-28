import { expect, type APIRequestContext } from '@playwright/test';
import { decideReviewSetup } from './decideReviewSetup';
import { SEED_MARKET_DATE, ensureTestOrgAuthenticated, loginViaApi } from './seeds';
import { uniqueMarketName } from './uniqueName';
import { saveApplicationForm } from './saveApplicationForm';

export const SECOND_DATE = '2099-05-08';
const GOLD = { id: 1, name: 'Gold' };
const SILVER = { id: 2, name: 'Silver' };
export const STUDENT = 'Current Example College student';
export const ALUMNI = 'Example College alumni/staff';
const CLUBS = ['Art Club', 'Craft Club'];
export const NO_CLUB = 'Not in any of these clubs';

export const PLAN = {
  priority: [],
  marketDates: [{ date: SEED_MARKET_DATE }, { date: SECOND_DATE }],
  tiers: [GOLD, SILVER],
  locations: [{ name: 'Main Hall' }],
  sections: [
    { name: 'North Wing', location: { name: 'Main Hall' }, tier: GOLD, count: 2 },
    { name: 'Landing', location: { name: 'Main Hall' }, tier: SILVER, count: 2 },
  ],
  assignmentOptions: { maxAssignmentsPerVendor: 2, maxHalfTableProportionPerSection: 50 },
};

const FORM = {
  fields: [
    {
      key: 'affiliation',
      label: 'Are you an Example College student or alumni?',
      type: 'multi_select',
      required: false,
      options: [STUDENT, ALUMNI],
      order: 0,
    },
    {
      key: 'clubs',
      label: 'Do you belong to any of these clubs?',
      type: 'multi_select',
      required: false,
      options: [...CLUBS, NO_CLUB],
      order: 1,
    },
  ],
};

export const EXAMPLE_GROUPS = [
  {
    name: 'Example College student + club member',
    conditions: [
      { key: 'affiliation', answers: [STUDENT] },
      { key: 'clubs', answers: CLUBS },
    ],
    prices: ['12', '10'],
  },
  {
    name: 'Example College student only',
    conditions: [{ key: 'affiliation', answers: [STUDENT] }],
    prices: ['15', '13'],
  },
  {
    name: 'Example College alumni + club member',
    conditions: [
      { key: 'affiliation', answers: [ALUMNI] },
      { key: 'clubs', answers: CLUBS },
    ],
    prices: ['25', '22'],
  },
];

export const EXAMPLE_PRICING = {
  currency: 'CAD',
  halfTablePercent: 50,
  groups: EXAMPLE_GROUPS.map((group) => ({
    name: group.name,
    conditions: group.conditions,
    prices: [
      { tier: 'Gold', cents: Number(group.prices[0]) * 100 },
      { tier: 'Silver', cents: Number(group.prices[1]) * 100 },
    ],
  })),
  everyoneElse: [
    { tier: 'Gold', cents: 3500 },
    { tier: 'Silver', cents: 3000 },
  ],
};

export async function seedExampleMarket(
  request: APIRequestContext,
  baseURL: string,
  email: string,
  password: string,
  label = 'E2E Price Groups',
) {
  await loginViaApi(request, baseURL, email, password);
  const orgId = await ensureTestOrgAuthenticated(request, baseURL);
  const name = uniqueMarketName(label);
  const created = await request.post(`${baseURL}/markets`, {
    headers: { 'Content-Type': 'application/json' },
    data: {
      name,
      creationDate: new Date().toISOString(),
      organizationId: orgId,
      setupObject: PLAN,
      intakeMode: 'form',
    },
  });
  expect(created.ok(), `create the market: ${await created.text()}`).toBeTruthy();
  const { market_id: marketId } = (await created.json()) as { market_id: string };
  await saveApplicationForm(request, baseURL, marketId, FORM);
  await decideReviewSetup(request, baseURL, marketId);
  return { marketId, name };
}
