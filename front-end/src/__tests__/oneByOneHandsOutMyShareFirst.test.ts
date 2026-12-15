/**
 * One by one hands out my share first, then offers the rest (E38/F07/S04, ADR 0020).
 *
 * With the review dealt among chosen reviewers, One by one still walked the whole queue, everyone's
 * share mixed. A chosen reviewer is now handed their own share, "1 of N in your share", and once it
 * has nothing left the card area says so and offers the others' with "Help with the others". Anyone
 * else, or everyone with nobody chosen, walks the whole queue as before.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import ApplicationMonitor from '@/components/application/ApplicationMonitor.vue';
import { ApplicationStatus, type Application, type Market } from '@/assets/types/datatypes';
import { MarketAction } from '@/utils/marketActions';
import { answersRefusing } from './support/servedAnswers';
import { pressRefresh } from './support/reviewViewTools';
import { servedReview } from './support/servedReview';

const ME = 'ana@example.com';
const FOLLOW_UP = ApplicationStatus.NeedsFollowUp;
const SAM = 'sam@example.com';
/** A reviewer taken off the team: what was dealt to them still carries their address. */
const CARL = 'carl@example.com';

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

function application(name: string, day: number, reviewer: string | null): Application {
  return {
    id: name,
    marketId: 'm1',
    applicantEmail: `${name}@vendor.test`,
    status: ApplicationStatus.Open,
    formData: {},
    submittedAt: `2026-09-${String(day).padStart(2, '0')}T09:00:00.000Z`,
    reviewer: reviewer ? { userId: reviewer, email: reviewer } : null,
  } as unknown as Application;
}

/** A market in the review, with the team chosen. */
function market(): Market {
  return {
    id: 'm1',
    phase: 'applications',
    roles: {},
    applicationForm: { fields: [{ key: 'shop', label: 'Shop', type: 'text' }] },
    reviewTeam: {
      reviewers: team.map((email) => ({ email, able: !unable.includes(email) })),
    },
    actionRefusals: {
      ...answersRefusing(),
      [MarketAction.GiveVerdicts]: null,
      [MarketAction.ChangeVerdicts]: null,
    },
  } as unknown as Market;
}

/**
 * The server as One by one meets it: the stored applications, the share first for a chosen
 * reviewer and with `mineOnly` nothing else, a verdict written over what is stored.
 */
let stored: Application[] = [];
let team: string[] = [];
/** The chosen reviewers who can no longer review here, as the reviewers panel marks them. */
let unable: string[] = [];

/** The state each status this fake stores is served as. */
const STATE: Partial<Record<ApplicationStatus, Application['review']['state']>> = {
  [ApplicationStatus.Open]: 'open',
  [FOLLOW_UP]: 'follow_up',
  [ApplicationStatus.ReviewerApproved]: 'approved',
  [ApplicationStatus.ReviewerRejected]: 'rejected',
};

/**
 * A stored application as this fake server answers it, its review read as `review_of` reads it:
 * an undecided one is its reviewer's while they are chosen and a follow-up its owner's too (every
 * owner here holds a role), a decided one stays its reviewer's, and an open one whose reviewer is
 * not chosen waits for the deal.
 */
function served(app: Application): Application {
  const state = STATE[app.status]!;
  const reviewer = app.reviewer?.email ?? '';
  const chosen = team.includes(reviewer);
  const undecided = state === 'open' || state === 'follow_up';
  const owner = state === 'follow_up' ? app.followUpOwner?.email : undefined;
  const share = !team.length
    ? []
    : !undecided
      ? [reviewer].filter(Boolean)
      : [...(chosen ? [reviewer] : []), ...(owner && owner !== reviewer ? [owner] : [])];
  const waiting = team.length > 0 && state === 'open' && !chosen;
  return { ...app, ...servedReview(state, { share, waiting }) };
}

function serve() {
  fetchMarketApplications.mockImplementation(async () => stored.map(served));
  api.post.mockImplementation(async (url: string, body: Record<string, unknown>) => {
    if (!url.endsWith('/review/next')) return { data: {} };
    const handed = [ApplicationStatus.Open, ...(body.includeFollowUps ? [FOLLOW_UP] : [])];
    const open = stored
      .filter((app) => handed.includes(app.status) && !app.heldBy)
      .sort((a, b) => Date.parse(a.submittedAt as string) - Date.parse(b.submittedAt as string));
    const at = open.findIndex((app) => app.id === body.after) + 1;
    const order = [...open.slice(at), ...open.slice(0, at)];
    const mine = order.filter((app) => app.reviewer?.email === ME);
    const walk = team.includes(ME)
      ? body.mineOnly
        ? mine
        : [...mine, ...order.filter((app) => app.reviewer?.email !== ME)]
      : order;
    return { data: { application: walk[0] ? served(walk[0]) : null } };
  });
  api.put.mockImplementation(async (url: string, body: { status?: string }) => {
    const id = url.match(/applications\/([^/]+)\/review$/)?.[1];
    if (!id) return { data: { held: true } };
    const app = stored.find((a) => a.id === id) as Application;
    app.status = body.status as ApplicationStatus;
    return { data: { application: served(app) } };
  });
}

/** Two of five are Ana's: amy and cal. The rest are Sam's. */
function fiveDealt() {
  team = [ME, SAM];
  unable = [];
  stored = [
    application('amy', 1, ME),
    application('ben', 2, SAM),
    application('cal', 3, ME),
    application('dot', 4, SAM),
    application('eve', 5, SAM),
  ];
}

const handOuts = () => api.post.mock.calls.filter(([url]) => String(url).endsWith('/review/next'));
const lastAsk = () => handOuts().at(-1)?.[1] as Record<string, unknown>;

async function monitor() {
  serve();
  const wrapper = mount(ApplicationMonitor, {
    props: reactive({ market: market(), visible: true }),
  });
  await flushPromises();
  return wrapper;
}

const text = (wrapper: Awaited<ReturnType<typeof monitor>>, id: string) =>
  wrapper.get(`[data-testid="${id}"]`).text();
const shown = (wrapper: Awaited<ReturnType<typeof monitor>>) => text(wrapper, 'app-monitor-email');

async function approve(wrapper: Awaited<ReturnType<typeof monitor>>) {
  await wrapper.get('[data-testid="app-monitor-approve-button"]').trigger('click');
  await flushPromises();
}

beforeEach(() => {
  setActivePinia(createPinia());
  for (const call of Object.values(api)) {
    call.mockReset();
    call.mockResolvedValue({ data: {} });
  }
  fetchMarketApplications.mockReset();
  fiveDealt();
});

describe('a chosen reviewer', () => {
  it('is handed their share first, counted as their share', async () => {
    const wrapper = await monitor();

    expect(lastAsk()).toMatchObject({ mineOnly: true });
    expect(shown(wrapper)).toBe('amy@vendor.test');
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 2 in your share');

    await wrapper.get('[data-testid="app-monitor-next-button"]').trigger('click');
    await flushPromises();
    expect(shown(wrapper)).toBe('cal@vendor.test');
    expect(text(wrapper, 'app-monitor-progress')).toBe('2 of 2 in your share');
  });

  it('reads that their share is done once it is decided, and how many are left outside it', async () => {
    const wrapper = await monitor();
    await approve(wrapper);
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 1 in your share');
    await approve(wrapper);

    expect(lastAsk()).toMatchObject({ mineOnly: true });
    expect(wrapper.find('[data-testid="app-monitor-card"]').exists()).toBe(false);
    expect(text(wrapper, 'app-monitor-share-done')).toContain('Your share is done.');
    expect(text(wrapper, 'app-monitor-share-done-others')).toBe(
      "3 applications are left outside your share. You can help with them; each one's history will say you decided it.",
    );
    expect(text(wrapper, 'app-monitor-help-others')).toBe('Help with the others');
    expect(wrapper.find('[data-testid="app-monitor-all-held"]').exists()).toBe(false);
    expect(text(wrapper, 'app-monitor-tally')).toContain('2 reviewed');
  });

  it('counts every application left outside their share, as many as "Help with the others" walks', async () => {
    stored = [
      application('amy', 1, ME),
      application('ben', 2, SAM),
      {
        ...application('fox', 3, SAM),
        status: FOLLOW_UP,
        followUpOwner: { userId: SAM, email: SAM },
      },
      application('gus', 4, null),
    ];
    stored[0].status = ApplicationStatus.ReviewerApproved;
    const wrapper = await monitor();
    await wrapper.get('[data-testid="app-monitor-include-follow-ups"]').setValue(true);
    await flushPromises();

    expect(text(wrapper, 'app-monitor-share-done-others')).toBe(
      "3 applications are left outside your share. You can help with them; each one's history will say you decided it.",
    );

    await wrapper.get('[data-testid="app-monitor-help-others"]').trigger('click');
    await flushPromises();
    const walked: string[] = [];
    while (wrapper.find('[data-testid="app-monitor-card"]').exists()) {
      walked.push(shown(wrapper));
      await approve(wrapper);
    }
    expect(walked).toEqual(['ben@vendor.test', 'fox@vendor.test', 'gus@vendor.test']);
  });

  it('counts the rest by what it holds after "Help with the others", follow-ups named as such (T263)', async () => {
    stored = [
      application('amy', 1, ME),
      application('ben', 2, SAM),
      {
        ...application('fox', 3, SAM),
        status: FOLLOW_UP,
        followUpOwner: { userId: SAM, email: SAM },
      },
      application('gus', 4, null),
    ];
    stored[0].status = ApplicationStatus.ReviewerApproved;
    const wrapper = await monitor();
    await wrapper.get('[data-testid="app-monitor-include-follow-ups"]').setValue(true);
    await flushPromises();
    await wrapper.get('[data-testid="app-monitor-help-others"]').trigger('click');
    await flushPromises();

    const counts: string[] = [];
    while (wrapper.find('[data-testid="app-monitor-card"]').exists()) {
      counts.push(text(wrapper, 'app-monitor-progress'));
      await approve(wrapper);
    }
    expect(counts).toEqual([
      '1 of 3 open or needing a follow-up',
      '2 of 2 open or needing a follow-up',
      '1 of 1 open',
    ]);
  });

  it('goes on through the rest after "Help with the others", each card warning whose it is', async () => {
    stored.forEach((app) => {
      if (app.reviewer?.email === ME) app.status = ApplicationStatus.ReviewerApproved;
    });
    const wrapper = await monitor();
    expect(text(wrapper, 'app-monitor-share-done')).toContain('Your share is done.');

    await wrapper.get('[data-testid="app-monitor-help-others"]').trigger('click');
    await flushPromises();

    expect(lastAsk()).not.toHaveProperty('mineOnly');
    expect(shown(wrapper)).toBe('ben@vendor.test');
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 3 open');
    expect(text(wrapper, 'app-monitor-dealt-warning')).toContain(`dealt to ${SAM}`);

    await approve(wrapper);
    expect(shown(wrapper)).toBe('dot@vendor.test');
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 2 open');
  });

  it('is still handed a new arrival dealt to them first while helping', async () => {
    stored.forEach((app) => {
      if (app.reviewer?.email === ME) app.status = ApplicationStatus.ReviewerApproved;
    });
    const wrapper = await monitor();
    await wrapper.get('[data-testid="app-monitor-help-others"]').trigger('click');
    await flushPromises();

    stored.push(application('fay', 6, ME));
    await approve(wrapper);

    expect(shown(wrapper)).toBe('fay@vendor.test');
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 1 in your share');
  });

  it('says it of one left outside their share in the singular', async () => {
    stored = stored.filter((app) => ['amy', 'ben'].includes(app.id));
    stored[0].status = ApplicationStatus.ReviewerApproved;
    const wrapper = await monitor();

    expect(text(wrapper, 'app-monitor-share-done-others')).toBe(
      '1 application is left outside your share. You can help with it; its history will say you decided it.',
    );
  });

  it('reads that every one left is open with another reviewer when the rest of their share is', async () => {
    stored[0].status = ApplicationStatus.ReviewerApproved;
    stored[2].heldBy = { userId: SAM, email: SAM };
    const wrapper = await monitor();

    expect(wrapper.find('[data-testid="app-monitor-card"]').exists()).toBe(false);
    expect(text(wrapper, 'app-monitor-all-held')).toContain(
      `Every application left in your share is open with another reviewer: ${SAM}.`,
    );
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 in your share');
    expect(wrapper.find('[data-testid="app-monitor-share-done"]').exists()).toBe(false);
  });

  it('moves from done to their share when a refresh finds a new one dealt to them', async () => {
    stored.forEach((app) => {
      if (app.reviewer?.email === ME) app.status = ApplicationStatus.ReviewerApproved;
    });
    const wrapper = await monitor();
    expect(text(wrapper, 'app-monitor-share-done')).toContain('Your share is done.');

    stored.push(application('fay', 6, ME));
    await pressRefresh(wrapper);
    await flushPromises();

    expect(shown(wrapper)).toBe('fay@vendor.test');
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 1 in your share');
  });

  it('moves to done when a refresh finds the rest of their share decided elsewhere', async () => {
    stored[2].status = ApplicationStatus.ReviewerApproved;
    const wrapper = await monitor();
    expect(shown(wrapper)).toBe('amy@vendor.test');

    stored[0].status = ApplicationStatus.ReviewerRejected;
    await pressRefresh(wrapper);
    await flushPromises();

    expect(wrapper.find('[data-testid="app-monitor-card"]').exists()).toBe(false);
    expect(text(wrapper, 'app-monitor-share-done')).toContain('Your share is done.');
  });

  it('puts up only the newest hand-out when a refresh overtakes a Next', async () => {
    const wrapper = await monitor();
    let answerNext: (app: Application | null) => void = () => undefined;
    api.post.mockImplementationOnce(
      () =>
        new Promise((resolve) => (answerNext = (app) => resolve({ data: { application: app } }))),
    );
    await wrapper.get('[data-testid="app-monitor-next-button"]').trigger('click');
    stored.forEach((app) => {
      if (app.reviewer?.email === ME) app.status = ApplicationStatus.ReviewerApproved;
    });
    await pressRefresh(wrapper);
    await flushPromises();

    answerNext(served(application('cal', 3, ME)));
    await flushPromises();
    expect(wrapper.find('[data-testid="app-monitor-card"]').exists()).toBe(false);
    expect(text(wrapper, 'app-monitor-share-done')).toContain('Your share is done.');
  });

  it('moves on to the one left in their share from a card handed up outside it', async () => {
    // As a verdict they undid comes back up, dealt to Sam since (T277 ticket 02).
    stored = [application('amy', 1, ME), application('ben', 2, SAM)];
    serve();
    api.post.mockImplementationOnce(async () => ({
      data: { application: served(stored[1]) },
    }));
    const wrapper = mount(ApplicationMonitor, {
      props: reactive({ market: market(), visible: true }),
    });
    await flushPromises();
    expect(shown(wrapper)).toBe('ben@vendor.test');
    // Counted in the whole queue, as the rail counts it: two are open, and this is the second.
    expect(text(wrapper, 'app-monitor-progress')).toBe('2 of 2 open');

    const next = wrapper.get('[data-testid="app-monitor-next-button"]');
    expect(next.attributes('disabled')).toBeUndefined();
    await next.trigger('click');
    await flushPromises();

    expect(lastAsk()).toMatchObject({ after: 'ben', mineOnly: true });
    expect(shown(wrapper)).toBe('amy@vendor.test');
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 1 in your share');
  });

  it('counts a card up outside their share in the whole queue, whichever place it holds', async () => {
    // The undone verdict sorts first, and is dealt to Sam since: it is the first of two open, not
    // "1 of 1" among the cards outside the share.
    stored = [application('ben', 1, SAM), application('amy', 2, ME)];
    serve();
    api.post.mockImplementationOnce(async () => ({
      data: { application: served(stored[0]) },
    }));
    const wrapper = mount(ApplicationMonitor, {
      props: reactive({ market: market(), visible: true }),
    });
    await flushPromises();

    expect(shown(wrapper)).toBe('ben@vendor.test');
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 2 open');
  });

  it('reads a card in nobody’s share as not dealt yet, warning of no one, and outside their share', async () => {
    // Dealt to Carl before he was taken off the team: it waits for the next deal.
    stored = [application('amy', 1, ME), application('cal', 2, CARL)];
    stored[0].status = ApplicationStatus.ReviewerApproved;
    const wrapper = await monitor();

    expect(text(wrapper, 'app-monitor-share-done')).toContain('Your share is done.');
    expect(text(wrapper, 'app-monitor-share-done-others')).toContain(
      '1 application is left outside your share.',
    );
    await wrapper.get('[data-testid="app-monitor-help-others"]').trigger('click');
    await flushPromises();

    expect(shown(wrapper)).toBe('cal@vendor.test');
    expect(text(wrapper, 'app-monitor-reviewer')).toBe('Reviewer: not dealt yet');
    expect(wrapper.find('[data-testid="app-monitor-dealt-warning"]').exists()).toBe(false);
  });

  it('keeps a reviewer who can no longer review here on their share, by name', async () => {
    unable = [SAM];
    stored = [application('ben', 1, SAM)];
    const wrapper = await monitor();
    await wrapper.get('[data-testid="app-monitor-help-others"]').trigger('click');
    await flushPromises();

    expect(shown(wrapper)).toBe('ben@vendor.test');
    expect(text(wrapper, 'app-monitor-reviewer')).toBe(`Reviewer: ${SAM}`);
    expect(text(wrapper, 'app-monitor-dealt-warning')).toContain(`dealt to ${SAM}`);
  });

  it('has nothing to move on to with the one card of their share up', async () => {
    stored = [application('amy', 1, ME), application('ben', 2, SAM)];
    const wrapper = await monitor();

    expect(shown(wrapper)).toBe('amy@vendor.test');
    expect(
      wrapper.get('[data-testid="app-monitor-next-button"]').attributes('disabled'),
    ).toBeDefined();
  });
});

describe('anyone else', () => {
  it('walks the whole queue when not chosen', async () => {
    team = [SAM];
    const wrapper = await monitor();

    expect(shown(wrapper)).toBe('amy@vendor.test');
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 5 open');
    await wrapper.get('[data-testid="app-monitor-next-button"]').trigger('click');
    await flushPromises();
    expect(shown(wrapper)).toBe('ben@vendor.test');
    expect(text(wrapper, 'app-monitor-progress')).toBe('2 of 5 open');
  });

  it('counts what is left open when every one is open with another reviewer (T263)', async () => {
    team = [];
    stored.forEach((app) => (app.heldBy = { userId: SAM, email: SAM }));
    const wrapper = await monitor();

    expect(wrapper.find('[data-testid="app-monitor-card"]').exists()).toBe(false);
    expect(text(wrapper, 'app-monitor-all-held')).toContain(
      `Every application left is open with another reviewer: ${SAM}.`,
    );
    expect(text(wrapper, 'app-monitor-progress')).toBe('5 open');
  });

  it('never calls a follow-up open when the follow-ups are taken into the walk (T263)', async () => {
    team = [];
    stored[4].status = FOLLOW_UP;
    const wrapper = await monitor();
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 4 open');

    await wrapper.get('[data-testid="app-monitor-include-follow-ups"]').setValue(true);
    await flushPromises();
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 5 open or needing a follow-up');

    for (let i = 0; i < 4; i += 1) await approve(wrapper);
    expect(shown(wrapper)).toBe('eve@vendor.test');
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 1 needing a follow-up');
  });

  it('counts a walk of follow-ups alone as needing a follow-up (T263)', async () => {
    team = [];
    stored.slice(0, 3).forEach((app) => (app.status = ApplicationStatus.ReviewerApproved));
    stored.slice(3).forEach((app) => (app.status = FOLLOW_UP));
    const wrapper = await monitor();
    await wrapper.get('[data-testid="app-monitor-include-follow-ups"]').setValue(true);
    await flushPromises();

    expect(shown(wrapper)).toBe('dot@vendor.test');
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 2 needing a follow-up');
  });

  it('counts what is left with no card up by what it holds, follow-ups named as such (T263)', async () => {
    team = [];
    stored[4].status = FOLLOW_UP;
    stored.forEach((app) => (app.heldBy = { userId: SAM, email: SAM }));
    const wrapper = await monitor();
    await wrapper.get('[data-testid="app-monitor-include-follow-ups"]').setValue(true);
    await flushPromises();

    expect(wrapper.find('[data-testid="app-monitor-card"]').exists()).toBe(false);
    expect(text(wrapper, 'app-monitor-progress')).toBe('5 open or needing a follow-up');
  });

  it('walks the whole queue with nobody chosen', async () => {
    team = [];
    const wrapper = await monitor();

    expect(lastAsk()).not.toHaveProperty('mineOnly');
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 5 open');
    await approve(wrapper);
    await approve(wrapper);
    expect(shown(wrapper)).toBe('cal@vendor.test');
    expect(wrapper.find('[data-testid="app-monitor-share-done"]').exists()).toBe(false);
  });
});

describe('a next card whose deal moved others (T270)', () => {
  /** Two arrivals a dead deal left undealt, which the next card's deal hands both to me. */
  function dealtByTheNextCard(dealt: number) {
    team = [ME, SAM];
    stored = [application('amy', 1, null), application('ben', 2, null)];
    serve();
    api.post.mockImplementation(async (url: string) => {
      if (!url.endsWith('/review/next')) return { data: {} };
      for (const app of stored) app.reviewer = { userId: ME, email: ME } as Application['reviewer'];
      return { data: { application: served(stored[0]), dealt } };
    });
  }

  it('reads the list again, so the share counts what the deal handed me', async () => {
    dealtByTheNextCard(2);
    const wrapper = mount(ApplicationMonitor, {
      props: reactive({ market: market(), visible: true }),
    });
    await flushPromises();

    expect(shown(wrapper)).toBe('amy@vendor.test');
    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 2 in your share');
    expect(fetchMarketApplications).toHaveBeenCalledTimes(2);
  });

  it('puts the card handed out up before it reads the list again', async () => {
    const wrapper = await monitor();
    expect(shown(wrapper)).toBe('amy@vendor.test');
    // The next card is cal, further down; its deal dealt another, and the list read it asks is
    // held, so the card up meanwhile is whatever the screen chose before that read.
    let letGo: () => void = () => undefined;
    fetchMarketApplications.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          letGo = () => resolve(stored.map(served));
        }),
    );
    const handOut = api.post.getMockImplementation() as (
      url: string,
      body: Record<string, unknown>,
    ) => Promise<{ data: Record<string, unknown> }>;
    api.post.mockImplementation(async (url: string, body: Record<string, unknown>) => {
      const answer = await handOut(url, body);
      return url.endsWith('/review/next') ? { data: { ...answer.data, dealt: 1 } } : answer;
    });

    await approve(wrapper);

    expect(fetchMarketApplications).toHaveBeenCalledTimes(2);
    expect(shown(wrapper)).toBe('cal@vendor.test');
    letGo();
    await flushPromises();
    expect(shown(wrapper)).toBe('cal@vendor.test');
  });

  it('reads nothing more when the deal moved nothing', async () => {
    const wrapper = await monitor();

    expect(text(wrapper, 'app-monitor-progress')).toBe('1 of 2 in your share');
    expect(fetchMarketApplications).toHaveBeenCalledTimes(1);
  });
});
