import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import ApplicationMonitor from '@/components/application/ApplicationMonitor.vue';
import { ApplicationStatus, type Application, type Market } from '@/assets/types/datatypes';
import { pressRefresh } from './support/reviewViewTools';
import { servedReview } from './support/servedReview';

const fetchMarketApplications = vi.fn();
const api = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
}));

vi.mock('@/utils/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/api')>()),
  api,
}));

vi.mock('@/utils/applicantApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/applicantApi')>()),
  fetchMarketApplications: (id: string) => fetchMarketApplications(id),
}));

function application(name: string): Application {
  return {
    id: name,
    marketId: 'm1',
    applicantEmail: `${name}@example.com`,
    status: ApplicationStatus.Open,
    ...servedReview('open'),
    formData: {},
    submittedAt: '2026-09-15T14:20:18.000Z',
  } as unknown as Application;
}

const AMY = application('amy');
const BEN = application('ben');
const CAL = application('cal');

const market = {
  id: 'm1',
  applicationForm: { fields: [{ key: 'shop', label: 'Shop', type: 'text' }] },
  actionRefusals: { 'give-verdicts': null, 'change-verdicts': null },
} as unknown as Market;

function handOut() {
  let answer: (app: Application | null) => void = () => undefined;
  const pending = new Promise<{ data: { application: Application | null } }>((resolve) => {
    answer = (app) => resolve({ data: { application: app } });
  });
  return { pending, answer };
}

function handOuts() {
  return api.post.mock.calls.filter(([url]) => String(url).endsWith('/review/next'));
}

const shown = (wrapper: ReturnType<typeof mount>) =>
  wrapper.get('[data-testid="app-monitor-email"]').text();

beforeEach(() => {
  setActivePinia(createPinia());
  fetchMarketApplications.mockResolvedValue([AMY, BEN, CAL]);
  api.get.mockResolvedValue({ data: {} });
  api.put.mockResolvedValue({ data: { held: true } });
  api.delete.mockResolvedValue({ data: {} });
  api.post.mockResolvedValue({ data: { application: AMY } });
});
afterEach(() => vi.clearAllMocks());

describe('entering One by one', () => {
  it('reads the list once and asks for one card once', async () => {
    const wrapper = mount(ApplicationMonitor, { props: { market, visible: true } });
    await flushPromises();

    expect(fetchMarketApplications).toHaveBeenCalledTimes(1);
    expect(handOuts()).toHaveLength(1);
    expect(shown(wrapper)).toBe('amy@example.com');
    wrapper.unmount();
  });
});

describe('two hand-outs in flight', () => {
  it("keeps the newest's card up when the first one answers last", async () => {
    const wrapper = mount(ApplicationMonitor, { props: { market, visible: true } });
    await flushPromises();
    expect(shown(wrapper)).toBe('amy@example.com');

    const first = handOut();
    const second = handOut();
    api.post.mockReturnValueOnce(first.pending).mockReturnValueOnce(second.pending);
    await wrapper.get('[data-testid="app-monitor-next-button"]').trigger('click');
    await wrapper.get('[data-testid="app-monitor-next-button"]').trigger('click');
    expect(handOuts()).toHaveLength(3);

    second.answer(CAL);
    await flushPromises();
    expect(shown(wrapper)).toBe('cal@example.com');

    first.answer(BEN);
    await flushPromises();
    expect(shown(wrapper)).toBe('cal@example.com');
    wrapper.unmount();
  });

  it('a refresh keeps the card a Next put up while the list was being read', async () => {
    const wrapper = mount(ApplicationMonitor, { props: { market, visible: true } });
    await flushPromises();

    const moved = handOut();
    api.post.mockReturnValueOnce(moved.pending);
    let reread: (apps: Application[]) => void = () => undefined;
    fetchMarketApplications.mockReturnValueOnce(new Promise((resolve) => (reread = resolve)));
    await wrapper.get('[data-testid="app-monitor-next-button"]').trigger('click');
    await pressRefresh(wrapper);

    moved.answer(BEN);
    await flushPromises();
    expect(shown(wrapper)).toBe('ben@example.com');

    reread([AMY, BEN, CAL]);
    await flushPromises();
    expect(shown(wrapper)).toBe('ben@example.com');
    wrapper.unmount();
  });

  it('a load overtaken by a later one puts up only the later one’s card', async () => {
    const first = handOut();
    api.post.mockReturnValueOnce(first.pending);
    const wrapper = mount(ApplicationMonitor, { props: { market, visible: true } });
    await flushPromises();

    await wrapper.setProps({ visible: false });
    api.post.mockResolvedValueOnce({ data: { application: CAL } });
    await wrapper.setProps({ visible: true });
    await flushPromises();
    expect(shown(wrapper)).toBe('cal@example.com');

    first.answer(BEN);
    await flushPromises();
    expect(shown(wrapper)).toBe('cal@example.com');
    wrapper.unmount();
  });
});

describe('the card handed out', () => {
  it('is the one handed, even when the list read after it does not hold it', async () => {
    const dee = application('dee');
    api.post.mockResolvedValueOnce({ data: { application: dee, dealt: 1 } });
    fetchMarketApplications
      .mockResolvedValueOnce([AMY, BEN, CAL])
      .mockResolvedValueOnce([AMY, BEN, CAL]);

    const wrapper = mount(ApplicationMonitor, { props: { market, visible: true } });
    await flushPromises();

    expect(fetchMarketApplications).toHaveBeenCalledTimes(2);
    expect(shown(wrapper)).toBe('dee@example.com');
    wrapper.unmount();
  });

  it('is the one handed when the list holds it past where the walk is', async () => {
    api.post.mockResolvedValueOnce({ data: { application: CAL } });

    const wrapper = mount(ApplicationMonitor, { props: { market, visible: true } });
    await flushPromises();

    expect(shown(wrapper)).toBe('cal@example.com');
    wrapper.unmount();
  });
});

describe('a verdict on the card', () => {
  it('asks the server for the next card, after the one decided, and puts that one up', async () => {
    const wrapper = mount(ApplicationMonitor, { props: { market, visible: true } });
    await flushPromises();
    api.put.mockResolvedValueOnce({
      data: {
        application: {
          ...AMY,
          status: ApplicationStatus.ReviewerApproved,
          ...servedReview('approved'),
        },
      },
    });
    api.post.mockResolvedValueOnce({ data: { application: CAL } });

    await wrapper.get('[data-testid="app-monitor-approve-button"]').trigger('click');
    await flushPromises();

    expect(handOuts()).toHaveLength(2);
    expect(handOuts()[1][1]).toMatchObject({ after: 'amy' });
    expect(shown(wrapper)).toBe('cal@example.com');
    wrapper.unmount();
  });

  it('reloads nothing when the market is read again after it', async () => {
    const wrapper = mount(ApplicationMonitor, { props: { market, visible: true } });
    await flushPromises();

    await wrapper.setProps({ market: { ...market } });
    await flushPromises();

    expect(fetchMarketApplications).toHaveBeenCalledTimes(1);
    expect(handOuts()).toHaveLength(1);
    wrapper.unmount();
  });
});

describe('taking the follow-ups out', () => {
  it('hands out the next card when the one held leaves the walk', async () => {
    const fay = {
      ...application('fay'),
      status: ApplicationStatus.NeedsFollowUp,
      ...servedReview('follow_up'),
    };
    fetchMarketApplications.mockResolvedValue([fay, BEN]);
    api.post.mockResolvedValueOnce({ data: { application: BEN } });
    const wrapper = mount(ApplicationMonitor, { props: { market, visible: true } });
    await flushPromises();
    await wrapper.get('[data-testid="app-monitor-include-follow-ups"]').setValue(true);
    api.post.mockResolvedValueOnce({ data: { application: fay } });
    await wrapper.get('[data-testid="app-monitor-next-button"]').trigger('click');
    await flushPromises();
    expect(shown(wrapper)).toBe('fay@example.com');

    api.post.mockResolvedValueOnce({ data: { application: BEN } });
    await wrapper.get('[data-testid="app-monitor-include-follow-ups"]').setValue(false);
    await flushPromises();

    expect(handOuts().at(-1)?.[1]).toMatchObject({ after: 'fay', includeFollowUps: false });
    expect(shown(wrapper)).toBe('ben@example.com');
    wrapper.unmount();
  });
});

describe('taking the follow-ups in', () => {
  it('puts the follow-up up when ticked while the hand-out after marking it is out', async () => {
    fetchMarketApplications.mockResolvedValue([AMY]);
    const wrapper = mount(ApplicationMonitor, {
      props: { market, visible: true },
      global: { stubs: { teleport: true } },
    });
    await flushPromises();
    expect(shown(wrapper)).toBe('amy@example.com');

    const amyFollowedUp = {
      ...AMY,
      status: ApplicationStatus.NeedsFollowUp,
      ...servedReview('follow_up'),
    };
    api.put.mockResolvedValueOnce({ data: { application: amyFollowedUp } });
    const afterMarking = handOut();
    api.post.mockReturnValueOnce(afterMarking.pending);
    fetchMarketApplications.mockResolvedValue([amyFollowedUp]);
    await wrapper.get('[data-testid="app-monitor-follow-up-button"]').trigger('click');
    await wrapper.get('[data-testid="follow-up-window"] form').trigger('submit');
    await flushPromises();
    expect(handOuts().at(-1)?.[1]).toMatchObject({ after: 'amy', includeFollowUps: false });

    api.post.mockResolvedValueOnce({ data: { application: amyFollowedUp } });
    await wrapper.get('[data-testid="app-monitor-include-follow-ups"]').setValue(true);
    afterMarking.answer(null);
    await flushPromises();

    expect(handOuts().at(-1)?.[1]).toMatchObject({ after: 'amy', includeFollowUps: true });
    expect(shown(wrapper)).toBe('amy@example.com');
    expect(wrapper.find('[data-testid="app-monitor-follow-up-owner"]').exists()).toBe(true);
    wrapper.unmount();
  });
});
