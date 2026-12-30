import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import ApplicationMonitor from '@/components/application/ApplicationMonitor.vue';
import { ApplicationStatus, type Application, type Market } from '@/assets/types/datatypes';
import { MarketAction } from '@/utils/marketActions';
import { answersRefusing } from './support/servedAnswers';
import { servedReview } from './support/servedReview';

const ME = 'ana@example.com';
const SAM = 'sam@example.com';

const fetchMarketApplications = vi.fn();
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));

vi.mock('@/utils/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/api')>()),
  api,
}));
vi.mock('@/utils/applicantApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/applicantApi')>()),
  fetchMarketApplications: (id: string) => fetchMarketApplications(id),
}));
vi.mock('@/utils/signedIn', () => ({ signedInEmail: () => ME }));

function application(
  name: string,
  day: number,
  state: 'open' | 'follow_up' | 'approved',
  reviewer: string | null = null,
): Application {
  return {
    id: name,
    marketId: 'm1',
    applicantEmail: `${name}@vendor.test`,
    status: {
      open: ApplicationStatus.Open,
      follow_up: ApplicationStatus.NeedsFollowUp,
      approved: ApplicationStatus.ReviewerApproved,
    }[state],
    formData: {},
    submittedAt: `2026-09-0${day}T09:00:00.000Z`,
    reviewer: reviewer ? { userId: reviewer, email: reviewer } : null,
    ...servedReview(state, { share: reviewer ? [reviewer] : [] }),
  } as unknown as Application;
}

let stored: Application[] = [];
let team: string[] = [];

function market(refusal: string | null): Market {
  return {
    id: 'm1',
    phase: 'applications',
    roles: {},
    applicationForm: { fields: [{ key: 'shop', label: 'Shop', type: 'text' }] },
    reviewTeam: { reviewers: team.map((email) => ({ email, able: true })) },
    actionRefusals: {
      ...answersRefusing(),
      [MarketAction.GiveVerdicts]: refusal,
      [MarketAction.ChangeVerdicts]: refusal,
    },
  } as unknown as Market;
}

function handOut(want: string | undefined, includeFollowUps: boolean): Application | null {
  const queue = stored.filter(
    (app) =>
      !app.heldBy &&
      (app.status === ApplicationStatus.Open ||
        (includeFollowUps && app.status === ApplicationStatus.NeedsFollowUp)),
  );
  return queue.find((app) => app.id === want) ?? queue[0] ?? null;
}

const handOuts = () =>
  api.post.mock.calls
    .filter(([url]) => String(url).endsWith('/review/next'))
    .map(([, body]) => body as Record<string, unknown>);

async function follow(named: string, refusal: string | null = null) {
  const wrapper = mount(ApplicationMonitor, {
    props: { market: market(refusal), visible: true, named },
  });
  await flushPromises();
  return {
    card: () => wrapper.get('[data-testid="app-monitor-email"]').text(),
    ticked: () =>
      wrapper.get<HTMLInputElement>('[data-testid="app-monitor-include-follow-ups"]').element
        .checked,
  };
}

enableAutoUnmount(afterEach);

beforeEach(() => {
  setActivePinia(createPinia());
  team = [];
  stored = [
    application('amy', 1, 'open'),
    application('ben', 2, 'open'),
    application('fern', 3, 'follow_up'),
    application('dot', 4, 'approved'),
  ];
  for (const call of Object.values(api)) {
    call.mockReset();
    call.mockResolvedValue({ data: {} });
  }
  api.post.mockImplementation(async (url: string, body: Record<string, unknown>) => {
    if (!url.endsWith('/review/next')) return { data: {} };
    return {
      data: {
        application: handOut(body.want as string | undefined, body.includeFollowUps as boolean),
      },
    };
  });
  fetchMarketApplications.mockReset();
  fetchMarketApplications.mockImplementation(async () => stored);
});

describe('a link to a follow-up', () => {
  it('takes the follow-ups into the queue and is handed that card, and no other', async () => {
    const page = await follow('fern');

    expect(page.card()).toBe('fern@vendor.test');
    expect(page.ticked()).toBe(true);
    expect(handOuts()).toEqual([{ after: null, includeFollowUps: true, want: 'fern' }]);
  });

  it('opens that card for someone who only reads, holding nothing', async () => {
    const page = await follow('fern', 'Only a reviewer may give a verdict.');

    expect(page.card()).toBe('fern@vendor.test');
    expect(page.ticked()).toBe(true);
    expect(handOuts()).toEqual([]);
  });

  it("is asked for by name with Only mine on, though it is in another reviewer's share", async () => {
    team = [ME, SAM];
    stored = [application('amy', 1, 'open', ME), application('fern', 2, 'follow_up', SAM)];

    const page = await follow('fern');

    expect(page.card()).toBe('fern@vendor.test');
    expect(handOuts()).toEqual([
      { after: null, includeFollowUps: true, want: 'fern', mineOnly: true },
    ]);
  });

  it('hands out the next one while another reviewer holds it, as an open one does', async () => {
    stored[2]!.heldBy = { userId: SAM, email: SAM };

    const page = await follow('fern');

    expect(page.card()).toBe('amy@vendor.test');
    expect(page.ticked()).toBe(true);
    expect(handOuts()).toHaveLength(1);
  });
});

describe('a link to any other application leaves the follow-ups out', () => {
  it('opens an open one', async () => {
    const page = await follow('ben');

    expect(page.card()).toBe('ben@vendor.test');
    expect(page.ticked()).toBe(false);
    expect(handOuts()).toEqual([{ after: null, includeFollowUps: false, want: 'ben' }]);
  });

  it.each([
    ['a decided one', 'dot'],
    ['one the market does not hold', 'nobody'],
  ])('brings up the next card for %s', async (_which, named) => {
    const page = await follow(named);

    expect(page.card()).toBe('amy@vendor.test');
    expect(page.ticked()).toBe(false);
    expect(handOuts()).toEqual([{ after: null, includeFollowUps: false }]);
  });
});
