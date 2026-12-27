import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { reactive } from 'vue';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';

import MarketSetupView from '@/views/MarketSetupView.vue';
import ElementMarketDates from '@/components/elements/ElementMarketDates.vue';
import { marketRoute, marketRouter, serveMarket } from './support/marketScreen';
import { answersRefusing } from './support/servedAnswers';
import { MarketAction } from '@/utils/marketActions';
import { useMarketStore } from '@/stores/market';
import PhaseRail from '@/components/PhaseRail.vue';
import MarketAssignmentTab from '@/components/market/MarketAssignmentTab.vue';

const api = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn() }));
const routing = vi.hoisted(() => ({ page: 'setup', router: null as unknown }));

vi.mock('vue-router', () => ({
  useRouter: () => routing.router,
  useRoute: () => reactive(marketRoute(routing.page)),
}));
vi.mock('@/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api')>();
  return { ...actual, api };
});

const PLAN = {
  priority: [],
  marketDates: [{ date: '2026-08-01' }],
  tiers: [],
  locations: [],
  sections: [],
  assignmentOptions: {},
};

function serveTheMarket() {
  serveMarket(api.get, { id: 'market-1', name: 'Riverside', phase: 'draft', setupObject: PLAN });
}

async function mountPlan() {
  const wrapper = mount(MarketSetupView, {
    shallow: true,
    global: {
      stubs: {
        MarketFrame: false,
        MarketPlanTab: false,
        PlanSaveStatus: false,
        MarketAssignmentTab: false,
        ElementSettingContainer: {
          template: '<div><slot name="setting-title" /><slot name="setting-content" /></div>',
        },
      },
    },
  });
  await vi.advanceTimersByTimeAsync(0);
  return wrapper;
}

beforeEach(() => {
  setActivePinia(createPinia());
  routing.page = 'setup';
  routing.router = marketRouter();
  api.get.mockReset();
  api.put.mockReset();
  api.post.mockReset();
  api.put.mockResolvedValue({ data: {} });
  api.post.mockResolvedValue({ data: {} });
  serveTheMarket();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

enableAutoUnmount(afterEach);

function answered(status: number, error?: string) {
  return { isAxiosError: true, response: { status, data: error ? { error } : {} } };
}

const noAnswer = { isAxiosError: true, response: undefined };

const OFFLINE = 'You seem to be offline. Check the connection and try again.';

function shownDates(wrapper: Awaited<ReturnType<typeof mountPlan>>) {
  return wrapper.findComponent(ElementMarketDates).props('setupObject').marketDates;
}

function asksBeforeUnload(): boolean {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

async function edit(
  wrapper: Awaited<ReturnType<typeof mountPlan>>,
  plan: Record<string, unknown> = PLAN,
) {
  wrapper.findComponent(ElementMarketDates).vm.$emit('update:setupObject', plan);
  await wrapper.vm.$nextTick();
}

describe('the plan saves itself', () => {
  it('writes only the plan, never the whole market', async () => {
    const wrapper = await mountPlan();

    await edit(wrapper);
    await vi.advanceTimersByTimeAsync(1000);

    const [url, body] = api.put.mock.calls[0];
    expect(url).toBe('/markets/market-1/plan');
    expect(Object.keys(body).sort()).toEqual(['intakeMode', 'planRevision', 'setupObject']);
  });

  it('writes an edit to the server', async () => {
    const wrapper = await mountPlan();

    await edit(wrapper);
    await vi.advanceTimersByTimeAsync(1000);

    expect(api.put).toHaveBeenCalledWith('/markets/market-1/plan', expect.anything());
  });

  it('waits, so a name typed one letter at a time is one save and not eleven', async () => {
    const wrapper = await mountPlan();

    for (let keystroke = 0; keystroke < 'Riverside 1'.length; keystroke += 1) {
      await edit(wrapper);
      await vi.advanceTimersByTimeAsync(50);
    }
    await vi.advanceTimersByTimeAsync(1000);

    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it('says it saved, and stops saying so', async () => {
    const wrapper = await mountPlan();

    await edit(wrapper);
    await vi.advanceTimersByTimeAsync(1000);
    expect(wrapper.find('[data-testid="market-setup-plan-saved"]').exists()).toBe(true);

    await vi.advanceTimersByTimeAsync(2500);
    expect(wrapper.find('[data-testid="market-setup-plan-saved"]').exists()).toBe(false);
  });

  it('says so when a save fails, rather than reporting a plan that is not there', async () => {
    api.put.mockRejectedValue(new Error('offline'));
    const wrapper = await mountPlan();

    await edit(wrapper);
    await vi.advanceTimersByTimeAsync(1000);

    expect(wrapper.find('[data-testid="market-setup-plan-save-error"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="market-setup-plan-saved"]').exists()).toBe(false);
  });

  it('takes a card reporting the re-read after a save for an echo, not an edit', async () => {
    let stored: Record<string, unknown> = PLAN;
    api.put.mockImplementation((_url: string, body: { setupObject: Record<string, unknown> }) => {
      stored = JSON.parse(JSON.stringify(body.setupObject));
      return Promise.resolve({ data: {} });
    });
    serveMarket(api.get, { id: 'market-1', name: 'Riverside', phase: 'draft', setupObject: PLAN });
    api.get.mockImplementation(() =>
      Promise.resolve({
        data: {
          market: {
            id: 'market-1',
            name: 'Riverside',
            phase: 'draft',
            setupObject: stored,
            actionRefusals: answersRefusing(),
          },
        },
      }),
    );
    const wrapper = await mountPlan();

    await edit(wrapper, { ...PLAN, marketDates: [{ date: '2026-08-02' }] });
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.put).toHaveBeenCalledTimes(1);

    const card = wrapper.findComponent(ElementMarketDates);
    card.vm.$emit('update:setupObject', card.props('setupObject'));
    await wrapper.vm.$nextTick();
    await vi.advanceTimersByTimeAsync(5000);

    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it('keeps the last edit when a slow first save answers after the one sent behind it', async () => {
    let stored: Record<string, unknown> = PLAN;
    const out: { body: Record<string, unknown>; answer: () => void }[] = [];
    api.put.mockImplementation(
      (_url: string, body: { setupObject: Record<string, unknown> }) =>
        new Promise((resolve) => {
          const copy = JSON.parse(JSON.stringify(body.setupObject));
          out.push({
            body: copy,
            answer: () => {
              stored = copy;
              resolve({ data: {} });
            },
          });
        }),
    );
    api.get.mockImplementation(() =>
      Promise.resolve({
        data: {
          market: {
            id: 'market-1',
            name: 'Riverside',
            phase: 'draft',
            setupObject: stored,
            actionRefusals: answersRefusing(),
          },
        },
      }),
    );
    const wrapper = await mountPlan();
    const first = { ...PLAN, marketDates: [{ date: '2026-08-01' }, { date: '2026-08-08' }] };
    const last = {
      ...PLAN,
      marketDates: [{ date: '2026-08-01' }, { date: '2026-08-08' }, { date: '2026-08-15' }],
    };

    await edit(wrapper, first);
    await vi.advanceTimersByTimeAsync(600);
    await edit(wrapper, last);
    await vi.advanceTimersByTimeAsync(600);
    while (out.length) {
      out.pop()!.answer();
      await vi.advanceTimersByTimeAsync(0);
    }

    expect(wrapper.find('[data-testid="market-setup-plan-saved"]').exists()).toBe(true);
    expect(stored.marketDates).toEqual(last.marketDates);
    const shown = wrapper.findComponent(ElementMarketDates).props('setupObject');
    expect(shown.marketDates).toEqual(last.marketDates);
    const sent = api.put.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.put).toHaveBeenCalledTimes(sent);
  });

  it('sends a pending edit when the organizer leaves before it fires', async () => {
    const wrapper = await mountPlan();

    await edit(wrapper);
    await vi.advanceTimersByTimeAsync(100);
    expect(api.put).not.toHaveBeenCalled();

    wrapper.unmount();
    await vi.advanceTimersByTimeAsync(0);

    expect(api.put).toHaveBeenCalledWith('/markets/market-1/plan', expect.anything());
  });
});

describe('a save that did not land', () => {
  const ADDED = { ...PLAN, marketDates: [{ date: '2026-08-01' }, { date: '2026-08-08' }] };

  it('puts the plan back as the server holds it when the server refuses, and says why', async () => {
    api.put.mockRejectedValue(answered(400, 'The setup is settled.'));
    const wrapper = await mountPlan();

    await edit(wrapper, ADDED);
    await vi.advanceTimersByTimeAsync(1000);

    const line = wrapper.find('[data-testid="market-setup-plan-refused"]');
    expect(line.text()).toBe('The setup is settled. The plan is back as it was last saved.');
    expect(wrapper.find('[data-testid="market-setup-plan-retry-button"]').exists()).toBe(false);
    expect(shownDates(wrapper)).toEqual(PLAN.marketDates);
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it('puts the plan back even when the re-read hands back the market it already had', async () => {
    api.put.mockRejectedValue(answered(400, 'The setup is settled.'));
    const wrapper = await mountPlan();
    api.get.mockRejectedValue(noAnswer);

    await edit(wrapper, ADDED);
    await vi.advanceTimersByTimeAsync(1000);

    expect(wrapper.find('[data-testid="market-setup-plan-refused"]').exists()).toBe(true);
    expect(shownDates(wrapper)).toEqual(PLAN.marketDates);
  });

  it('drops an edit the organizer may no longer save, and takes the market as the server holds it', async () => {
    const first = { ...PLAN, marketDates: [{ date: '2026-08-01' }, { date: '2026-08-08' }] };
    const second = {
      ...PLAN,
      marketDates: [{ date: '2026-08-01' }, { date: '2026-08-08' }, { date: '2026-08-15' }],
    };
    const answers: (() => void)[] = [];
    api.put.mockImplementation(
      () => new Promise((resolve) => answers.push(() => resolve({ data: {} }))),
    );
    const wrapper = await mountPlan();
    await edit(wrapper, first);
    await vi.advanceTimersByTimeAsync(600);
    await edit(wrapper, second);
    await vi.advanceTimersByTimeAsync(300);

    serveMarket(api.get, {
      id: 'market-1',
      name: 'Riverside',
      phase: 'draft',
      setupObject: first,
      actionRefusals: answersRefusing(MarketAction.ChangeSetup),
    });
    answers.shift()!();
    await vi.advanceTimersByTimeAsync(1000);

    expect(api.put).toHaveBeenCalledTimes(1);
    expect(asksBeforeUnload()).toBe(false);
    expect(shownDates(wrapper)).toEqual(first.marketDates);

    const moved = { ...PLAN, marketDates: [{ date: '2026-09-05' }] };
    serveMarket(api.get, {
      id: 'market-1',
      name: 'Riverside',
      phase: 'draft',
      setupObject: moved,
      actionRefusals: answersRefusing(MarketAction.ChangeSetup),
    });
    await useMarketStore().refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(shownDates(wrapper)).toEqual(moved.marketDates);
  });

  it('drops an edit a failed save left once the organizer may no longer save it', async () => {
    api.put.mockRejectedValue(noAnswer);
    const wrapper = await mountPlan();
    await edit(wrapper, ADDED);
    await vi.advanceTimersByTimeAsync(1000);
    expect(wrapper.find('[data-testid="market-setup-plan-save-error"]').text()).toBe(OFFLINE);

    serveMarket(api.get, {
      id: 'market-1',
      name: 'Riverside',
      phase: 'draft',
      setupObject: PLAN,
      actionRefusals: answersRefusing(MarketAction.ChangeSetup),
    });
    await useMarketStore().refresh();
    await vi.advanceTimersByTimeAsync(0);

    expect(asksBeforeUnload()).toBe(false);
    expect(shownDates(wrapper)).toEqual(PLAN.marketDates);
    expect(wrapper.find('[data-testid="market-setup-plan-save-error"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="market-setup-plan-retry-button"]').exists()).toBe(false);
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it('lets later re-reads reach the screen after a refusal', async () => {
    api.put.mockRejectedValue(answered(400, 'The setup is settled.'));
    const wrapper = await mountPlan();
    await edit(wrapper, ADDED);
    await vi.advanceTimersByTimeAsync(1000);

    const moved = { ...PLAN, marketDates: [{ date: '2026-09-05' }] };
    serveMarket(api.get, { id: 'market-1', name: 'Riverside', phase: 'draft', setupObject: moved });
    await useMarketStore().refresh();
    await vi.advanceTimersByTimeAsync(0);

    expect(shownDates(wrapper)).toEqual(moved.marketDates);
  });

  it('keeps the edit when the save fails, says so, and Retry sends the whole plan again', async () => {
    api.put.mockRejectedValueOnce(noAnswer);
    const wrapper = await mountPlan();

    await edit(wrapper, ADDED);
    await vi.advanceTimersByTimeAsync(1000);

    expect(wrapper.find('[data-testid="market-setup-plan-save-error"]').text()).toBe(OFFLINE);
    expect(shownDates(wrapper)).toEqual(ADDED.marketDates);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.put).toHaveBeenCalledTimes(1);

    await wrapper.find('[data-testid="market-setup-plan-retry-button"]').trigger('click');
    await vi.advanceTimersByTimeAsync(0);

    expect(api.put).toHaveBeenCalledTimes(2);
    expect(api.put.mock.calls[1][1].setupObject.marketDates).toEqual(ADDED.marketDates);
    expect(wrapper.find('[data-testid="market-setup-plan-saved"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="market-setup-plan-save-error"]').exists()).toBe(false);
  });

  it.each([
    ['failed', () => noAnswer, 'market-setup-plan-save-error'],
    ['refused', () => answered(400, 'The rules are settled.'), 'market-setup-plan-refused'],
  ])('shows the %s line on Settings, where a rule edit is the same save', async (_k, err, id) => {
    routing.page = 'settings';
    api.put.mockRejectedValue(err());
    const wrapper = await mountPlan();

    wrapper.findComponent(MarketAssignmentTab).vm.$emit('update:setupObject', ADDED);
    await wrapper.vm.$nextTick();
    await vi.advanceTimersByTimeAsync(1000);

    expect(wrapper.find(`[data-testid="${id}"]`).exists()).toBe(true);
  });

  it('stops a phase move over a plan that did not save, and says why', async () => {
    api.put.mockRejectedValue(noAnswer);
    const wrapper = await mountPlan();
    await edit(wrapper, ADDED);

    const why = await wrapper.findComponent(PhaseRail).props('beforeTransition')!();

    expect(why).toBe(`The market did not move, because the plan did not save. ${OFFLINE}`);
  });

  it('lets a move go when the plan saved', async () => {
    const wrapper = await mountPlan();
    await edit(wrapper, ADDED);

    const why = await wrapper.findComponent(PhaseRail).props('beforeTransition')!();

    expect(why).toBeNull();
    expect(api.put).toHaveBeenCalledTimes(1);
  });

  it('stops Allocate tables over a plan that did not save, and posts no run', async () => {
    routing.page = 'settings';
    serveMarket(api.get, {
      id: 'market-1',
      name: 'Riverside',
      phase: 'assignment',
      setupObject: PLAN,
    });
    api.put.mockRejectedValue(noAnswer);
    const wrapper = await mountPlan();
    const tab = wrapper.findComponent(MarketAssignmentTab);
    tab.vm.$emit('update:setupObject', ADDED);
    await wrapper.vm.$nextTick();

    tab.vm.$emit('assign');
    await vi.advanceTimersByTimeAsync(0);

    expect(api.post).not.toHaveBeenCalled();
    expect(wrapper.findComponent(MarketAssignmentTab).props('assignError')).toBe(
      `The tables were not allocated, because the plan did not save. ${OFFLINE}`,
    );
  });

  it('keeps Start from a CSV on the page when the plan did not save', async () => {
    api.put.mockRejectedValue(noAnswer);
    const wrapper = await mountPlan();
    await edit(wrapper, ADDED);

    wrapper.findComponent({ name: 'MarketPlanTab' }).vm.$emit('startFromCsv');
    await vi.advanceTimersByTimeAsync(0);

    expect(api.put).toHaveBeenCalledTimes(1);
    expect((routing.router as ReturnType<typeof marketRouter>).push).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="market-setup-plan-save-error"]').text()).toBe(OFFLINE);
  });

  it('goes to Start from a CSV once the plan saved', async () => {
    const wrapper = await mountPlan();
    await edit(wrapper, ADDED);

    wrapper.findComponent({ name: 'MarketPlanTab' }).vm.$emit('startFromCsv');
    await vi.advanceTimersByTimeAsync(0);

    expect((routing.router as ReturnType<typeof marketRouter>).push).toHaveBeenCalledWith(
      '/markets/market-1/start-from-csv',
    );
  });
});

describe("the plan's revision", () => {
  const SENTENCE =
    'This market changed while you were working on it, so your change was not saved. ' +
    'Reload to see the latest, then make your change again.';
  const ADDED = { ...PLAN, marketDates: [{ date: '2026-08-01' }, { date: '2026-08-08' }] };
  const BOTH = {
    ...PLAN,
    marketDates: [{ date: '2026-08-01' }, { date: '2026-08-08' }, { date: '2026-08-15' }],
  };

  function aServer(planRevision: number, phase = 'draft') {
    const server = {
      market: { id: 'market-1', name: 'Riverside', phase, setupObject: PLAN, planRevision },
      sent: [] as number[],
    };
    api.get.mockImplementation((url: string) =>
      url === '/markets/market-1'
        ? Promise.resolve({
            data: { market: { actionRefusals: answersRefusing(), ...server.market } },
          })
        : Promise.resolve({ data: {} }),
    );
    api.put.mockImplementation((_url: string, body: Record<string, unknown>) => {
      server.sent.push(body.planRevision as number);
      if (body.planRevision !== server.market.planRevision) {
        return Promise.reject({
          isAxiosError: true,
          response: { status: 409, data: { error: SENTENCE, code: 'market_changed' } },
        });
      }
      const next = server.market.planRevision + 1;
      server.market = {
        ...server.market,
        setupObject: body.setupObject as typeof PLAN,
        planRevision: next,
      };
      return Promise.resolve({ data: { message: 'Plan saved', planRevision: next } });
    });
    return server;
  }

  it('sends the revision it read, and the one each save answered after it', async () => {
    const server = aServer(4);
    const wrapper = await mountPlan();

    await edit(wrapper, ADDED);
    await vi.advanceTimersByTimeAsync(1000);
    await edit(wrapper, BOTH);
    await vi.advanceTimersByTimeAsync(1000);

    expect(server.sent).toEqual([4, 5]);
    expect(server.market.planRevision).toBe(6);
    expect(server.market.setupObject.marketDates).toEqual(BOTH.marketDates);
    expect(wrapper.find('[data-testid="market-setup-plan-saved"]').exists()).toBe(true);
  });

  it("takes a save's answer for the next save, not waiting on a re-read", async () => {
    const server = aServer(4);
    const wrapper = await mountPlan();
    api.get.mockRejectedValue(noAnswer);
    let answer: () => void = () => {};
    const write = api.put.getMockImplementation()!;
    api.put.mockImplementationOnce(
      (url: string, body: Record<string, unknown>) =>
        new Promise((resolve, reject) => {
          answer = () => write(url, body).then(resolve, reject);
        }),
    );

    await edit(wrapper, ADDED);
    await vi.advanceTimersByTimeAsync(1000);
    await edit(wrapper, BOTH);
    await vi.advanceTimersByTimeAsync(1000);
    answer();
    await vi.advanceTimersByTimeAsync(0);

    expect(server.sent).toEqual([4, 5]);
    expect(server.market.setupObject.marketDates).toEqual(BOTH.marketDates);
  });

  it("sends it with Allocate tables' save of the plan before the run", async () => {
    routing.page = 'settings';
    const server = aServer(2, 'assignment');
    const wrapper = await mountPlan();
    const tab = wrapper.findComponent(MarketAssignmentTab);
    tab.vm.$emit('update:setupObject', ADDED);
    await wrapper.vm.$nextTick();

    tab.vm.$emit('assign');
    await vi.advanceTimersByTimeAsync(0);

    expect(server.sent).toEqual([2]);
    expect(api.post).toHaveBeenCalledWith('/markets/market-1/assignment');
  });

  it('drops the edit refused as the market changed, shows the plan as it now stands, and says so', async () => {
    const server = aServer(4);
    const wrapper = await mountPlan();
    const theirs = { ...PLAN, marketDates: [{ date: '2026-08-01' }, { date: '2026-09-05' }] };
    server.market = { ...server.market, setupObject: theirs, planRevision: 5 };

    await edit(wrapper, ADDED);
    await vi.advanceTimersByTimeAsync(1000);

    expect(server.sent).toEqual([4]);
    const line = wrapper.find('[data-testid="market-setup-plan-refused"]');
    expect(line.text()).toContain(SENTENCE);
    expect(wrapper.find('[data-testid="market-setup-plan-saved"]').exists()).toBe(false);
    expect(shownDates(wrapper)).toEqual(theirs.marketDates);
    expect(server.market.setupObject).toEqual(theirs);
    await vi.advanceTimersByTimeAsync(5000);
    expect(server.sent).toEqual([4]);

    const next = { ...theirs, marketDates: [...theirs.marketDates, { date: '2026-09-12' }] };
    await edit(wrapper, next);
    await vi.advanceTimersByTimeAsync(1000);

    expect(server.sent).toEqual([4, 5]);
    expect(server.market.setupObject.marketDates).toEqual(next.marketDates);
  });

  it('refuses the keepalive of an edit made while a save is out, keeping the save that was out', async () => {
    const server = aServer(0);
    const keepalive = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(new Response(null, { status: 200 })),
    );
    vi.stubGlobal('fetch', keepalive);
    const wrapper = await mountPlan();
    let answer: () => void = () => {};
    const write = api.put.getMockImplementation()!;
    api.put.mockImplementationOnce(
      (url: string, body: Record<string, unknown>) =>
        new Promise((resolve, reject) => {
          answer = () => write(url, body).then(resolve, reject);
        }),
    );

    await edit(wrapper, ADDED);
    await vi.advanceTimersByTimeAsync(1000);
    await edit(wrapper, BOTH);
    expect(asksBeforeUnload()).toBe(true);
    window.dispatchEvent(new Event('pagehide'));
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(keepalive).toHaveBeenCalledTimes(1);
    const [url, init] = keepalive.mock.calls[0]!;
    await write(url, JSON.parse(init.body as string)).catch(() => {});

    expect(server.sent).toEqual([0, 0]);
    expect(server.market.planRevision).toBe(1);
    expect(server.market.setupObject.marketDates).toEqual(ADDED.marketDates);
  });
});

describe('leaving the page', () => {
  const ADDED = { ...PLAN, marketDates: [{ date: '2026-08-01' }, { date: '2026-08-08' }] };

  it('has the browser ask while an edit is unsaved, and not before or once it saved', async () => {
    const wrapper = await mountPlan();
    expect(asksBeforeUnload()).toBe(false);

    await edit(wrapper, ADDED);
    expect(asksBeforeUnload()).toBe(true);

    await vi.advanceTimersByTimeAsync(1000);
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(asksBeforeUnload()).toBe(false);
  });

  it('has the browser ask after a save that failed', async () => {
    api.put.mockRejectedValue(noAnswer);
    const wrapper = await mountPlan();

    await edit(wrapper, ADDED);
    await vi.advanceTimersByTimeAsync(1000);

    expect(wrapper.find('[data-testid="market-setup-plan-save-error"]').exists()).toBe(true);
    expect(asksBeforeUnload()).toBe(true);
  });

  it('sends an edit still in its pause with a keepalive write as the page goes', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response(null, { status: 200 })));
    vi.stubGlobal('fetch', fetch);
    const wrapper = await mountPlan();

    await edit(wrapper, ADDED);
    window.dispatchEvent(new Event('pagehide'));

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${import.meta.env.VITE_FLASK_HOST}/markets/market-1/plan`);
    expect(init).toMatchObject({
      method: 'PUT',
      keepalive: true,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    });
    const body = JSON.parse(init.body as string);
    expect(Object.keys(body)).toEqual(['setupObject', 'planRevision']);
    expect(body.planRevision).toBe(0);
    expect(body.setupObject.marketDates).toEqual(ADDED.marketDates);
    expect(api.put).not.toHaveBeenCalled();
  });

  it('sends nothing as the page goes with nothing unsaved', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response(null, { status: 200 })));
    vi.stubGlobal('fetch', fetch);
    await mountPlan();

    window.dispatchEvent(new Event('pagehide'));

    expect(fetch).not.toHaveBeenCalled();
  });

  it('lets a keepalive write the browser refuses go quietly', async () => {
    const fetch = vi.fn(() => {
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('fetch', fetch);
    const reported = vi.fn();
    window.addEventListener('error', reported);
    const wrapper = await mountPlan();

    await edit(wrapper, ADDED);
    expect(() => window.dispatchEvent(new Event('pagehide'))).not.toThrow();

    window.removeEventListener('error', reported);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(reported).not.toHaveBeenCalled();
  });
});
