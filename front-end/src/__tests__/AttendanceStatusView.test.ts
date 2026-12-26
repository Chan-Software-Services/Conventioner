/**
 * The door's roster stays fresh (T318): Attendance reads itself again while it is in view.
 *
 * It was read on load and after the organizer's own tap, so a vendor who scanned themselves in, or
 * a second organizer's check-in, showed only after the next tap or a reload, and "who is missing"
 * was stale at exactly the moment it was asked. Two taps close together ran two unguarded re-reads,
 * the older could land last and show a vendor just checked in as not here, and one row at a time
 * was held busy.
 *
 * Now it reads every `REREAD_MS` while the tab is in view, at once when the tab comes back or the
 * browser comes back online, only the newest read lands, a write's answer shows on its row at once,
 * and each row is held busy on its own.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { AxiosError } from 'axios';
import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { parse as parseSfc } from 'vue/compiler-sfc';
import { reactive, ref } from 'vue';

import AttendanceStatusView, { REREAD_MS } from '@/views/AttendanceStatusView.vue';
import { MarketPhase, type Market } from '@/assets/types/datatypes';
import { calendarToday } from '@/utils/marketGuide';
import { getShortDate } from '@/utils/utils';
import { answersRefusing, VIEWER_ANSWERS } from './support/servedAnswers';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));

vi.mock('vue-router', () => ({
  onBeforeRouteLeave: vi.fn(),
  onBeforeRouteUpdate: vi.fn(),
  useRoute: () => route,
  useRouter: () => router,
}));
vi.mock('@/utils/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/api')>();
  return { ...actual, api };
});
vi.mock('@/utils/openMarket', () => ({
  useOpenMarket: () => ({ market: ref(marketNow), status: ref('loaded'), refresh: vi.fn() }),
}));
vi.mock('@/utils/vendorDetails', () => ({
  useVendorDetails: () => ({ loaded: { value: false }, load: vi.fn() }),
}));

const route = reactive<{ params: Record<string, string>; query: Record<string, string> }>({
  params: { marketId: 'market-1' },
  query: {},
});

const ORGANIZER = 'org@example.com';
const ANA = 'ana@example.com';
const BEN = 'ben@example.com';
const TODAY = calendarToday();
const ARRIVED = '2099-08-01T09:41:00Z';

const MARKET = {
  id: 'market-1',
  name: 'Spring Market',
  phase: MarketPhase.MarketDays,
  actionRefusals: answersRefusing(),
} as unknown as Market;
/** The market the page opens, `MARKET` unless a test says. */
let marketNow: Market = MARKET;

interface Row {
  date: string;
  vendorEmail: string;
  vendorName: string;
  tableCode: string | null;
  tableChoice: string | null;
  section: string | null;
  location: string | null;
  state: 'expected' | 'here' | 'here_elsewhere' | 'here_without_seat';
  checkedInTableCode: string | null;
  checkedInAt: string | null;
  checkedInBy: string | null;
  checkedInVia: string | null;
}

function row(email: string, tableCode: string, arrived: Partial<Row> = {}): Row {
  return {
    date: TODAY,
    vendorEmail: email,
    vendorName: '',
    tableCode,
    tableChoice: 'Full Table',
    section: 'Main Hall',
    location: 'Main Hall',
    state: arrived.checkedInAt ? 'here' : 'expected',
    checkedInTableCode: arrived.checkedInAt ? tableCode : null,
    checkedInAt: null,
    checkedInBy: null,
    checkedInVia: null,
    ...arrived,
  };
}

/** A vendor checked in on `TODAY` at `madeAt`, who holds no table that day (T318). */
function seatless(email: string, madeAt: string): Row {
  return row(email, '', {
    tableCode: null,
    tableChoice: null,
    section: null,
    location: null,
    state: 'here_without_seat',
    checkedInTableCode: madeAt,
    checkedInAt: ARRIVED,
    checkedInVia: 'door_code',
  });
}

/** The roster as the server serves it, nobody in yet unless a test says. */
function roster(...arrived: { email: string; via?: string }[]) {
  const here = new Map(arrived.map((one) => [one.email, one.via ?? null]));
  const answer = (email: string, table: string) =>
    here.has(email)
      ? row(email, table, { checkedInAt: ARRIVED, checkedInVia: here.get(email) ?? null })
      : row(email, table);
  return { data: { dates: [TODAY], roster: [answer(ANA, 'A1'), answer(BEN, 'A2')] } };
}

/** The calendar day `days` from `TODAY`, as the roster dates them. */
function dayFromToday(days: number): string {
  const [year, month, day] = TODAY.split('-').map(Number) as [number, number, number];
  return calendarToday(new Date(year, month - 1, day + days));
}

const ROSTER_URL = '/markets/market-1/attendance';

function rosterReads(): number {
  return api.get.mock.calls.filter(([url]) => url === ROSTER_URL).length;
}

/** A promise the test settles when it chooses, to hold a request in flight. */
function held<T>() {
  let settle!: (value: T) => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  return { promise, settle, fail };
}

/** Every roster read from here on answers with the next of `answers`, then the last forever. */
function serveRoster(...answers: ((config?: { timeout?: number }) => Promise<unknown>)[]) {
  let next = 0;
  api.get.mockImplementation((url: string, config?: { timeout?: number }) => {
    if (url !== ROSTER_URL) return Promise.resolve({ data: {} });
    const answer = answers[Math.min(next, answers.length - 1)]!;
    next += 1;
    return answer(config);
  });
}

const offline = () => Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK'));

/** A read that never answers: as axios does, it fails only once the config's timeout runs out. */
const stalled = (config?: { timeout?: number }) =>
  new Promise((_resolve, reject) => {
    if (config?.timeout) {
      setTimeout(
        () => reject(new AxiosError(`timeout of ${config.timeout}ms exceeded`, 'ECONNABORTED')),
        config.timeout,
      );
    }
  });

let visibility: DocumentVisibilityState = 'visible';
function setVisibility(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
}

async function open(): Promise<VueWrapper> {
  const wrapper = mount(AttendanceStatusView, {
    attachTo: document.body,
    global: {
      stubs: {
        MarketFrame: { template: '<div><slot /></div>' },
        VendorDrawer: true,
        DoorCodeScreen: true,
        VendorNotes: true,
      },
    },
  });
  await flushPromises();
  return wrapper;
}

/** The view's own styles, as they ship. */
function viewStyles(): string {
  const { descriptor } = parseSfc(
    readFileSync(resolvePath(process.cwd(), 'src/views/AttendanceStatusView.vue'), 'utf8'),
  );
  return descriptor.styles.map((style) => style.content).join('\n');
}

/** A row's status chip and, after it, who made it, as one reads them: "Checked in 5:41 PM by you". */
function status(wrapper: VueWrapper, email: string): string {
  const row = wrapper.get(`[data-testid="attendance-row"][data-vendor="${email}"]`);
  const chip = row.get('[data-testid="attendance-row-status"]').text();
  const by = row.find('[data-testid="attendance-row-status-by"]');
  return by.exists() ? `${chip} ${by.text()}` : chip;
}

function checkIn(wrapper: VueWrapper, email: string) {
  return wrapper.get(
    `[data-testid="attendance-row"][data-vendor="${email}"] [data-testid="attendance-check-in"]`,
  );
}

enableAutoUnmount(afterEach);

beforeEach(() => {
  vi.resetAllMocks();
  router.replace.mockImplementation(({ query }: { query: Record<string, string> }) => {
    route.query = query;
    return Promise.resolve();
  });
  route.query = {};
  marketNow = MARKET;
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
  localStorage.setItem('user', JSON.stringify({ email: ORGANIZER }));
  serveRoster(() => Promise.resolve(roster()));
});

afterEach(() => {
  // One test's fake timers are not the next test's.
  vi.useRealTimers();
  localStorage.clear();
});

describe('the roster reads itself again', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });

  it('every 15 seconds while the page is in view, and not while it is hidden', async () => {
    expect(REREAD_MS).toBe(15_000);
    const wrapper = await open();
    expect(rosterReads()).toBe(1);
    expect(status(wrapper, ANA)).toBe('Not checked in');

    // The vendor scans themselves in; the open page shows it with no tap.
    serveRoster(() => Promise.resolve(roster({ email: ANA, via: 'door_code' })));
    await vi.advanceTimersByTimeAsync(REREAD_MS);
    expect(rosterReads()).toBe(2);
    expect(status(wrapper, ANA)).toMatch(/^Scanned in at /);

    // A phone in a pocket spends nothing.
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(4 * REREAD_MS);
    expect(rosterReads()).toBe(2);
  });

  it('at once when the tab comes back into view', async () => {
    await open();
    setVisibility('hidden');
    await flushPromises();
    expect(rosterReads()).toBe(1);

    setVisibility('visible');
    await flushPromises();
    expect(rosterReads()).toBe(2);
  });

  it('at once when the browser comes back online', async () => {
    await open();
    window.dispatchEvent(new Event('online'));
    await flushPromises();
    expect(rosterReads()).toBe(2);
  });

  it('never twice at once from the clock', async () => {
    await open();
    const slow = held<unknown>();
    serveRoster(() => slow.promise);
    await vi.advanceTimersByTimeAsync(REREAD_MS);
    expect(rosterReads()).toBe(2);

    await vi.advanceTimersByTimeAsync(2 * REREAD_MS);
    expect(rosterReads()).toBe(2);

    slow.settle(roster());
    await flushPromises();
    await vi.advanceTimersByTimeAsync(REREAD_MS);
    expect(rosterReads()).toBe(3);
  });

  it('keeps the page that could not be read while the clock reads again', async () => {
    const slow = held<unknown>();
    serveRoster(offline, () => slow.promise);
    const wrapper = await open();
    const failed = () => wrapper.find('[data-testid="attendance-read-failed"]');
    const said = failed().text();
    expect(said).toContain('offline');

    await vi.advanceTimersByTimeAsync(REREAD_MS);
    expect(rosterReads()).toBe(2);
    expect(failed().text()).toBe(said);
    expect(wrapper.text()).not.toContain('Loading…');

    slow.settle(roster());
    await flushPromises();
    expect(failed().exists()).toBe(false);
    expect(status(wrapper, ANA)).toBe('Not checked in');
  });

  it('stops when the page is left', async () => {
    const wrapper = await open();
    wrapper.unmount();

    await vi.advanceTimersByTimeAsync(3 * REREAD_MS);
    setVisibility('hidden');
    setVisibility('visible');
    window.dispatchEvent(new Event('online'));
    await flushPromises();
    expect(rosterReads()).toBe(1);
  });
});

describe('only the newest answer lands', () => {
  it('an older read answering after a newer one changes nothing', async () => {
    const wrapper = await open();
    const older = held<unknown>();
    const newer = held<unknown>();
    serveRoster(
      () => older.promise,
      () => newer.promise,
    );
    window.dispatchEvent(new Event('online'));
    setVisibility('visible');
    await flushPromises();
    expect(rosterReads()).toBe(3);

    newer.settle(roster({ email: ANA, via: 'door_code' }));
    await flushPromises();
    expect(status(wrapper, ANA)).toMatch(/^Scanned in at /);

    older.settle(roster());
    await flushPromises();
    expect(status(wrapper, ANA)).toMatch(/^Scanned in at /);
  });

  it("an older read answering after a write's answer changes nothing", async () => {
    const wrapper = await open();
    const older = held<unknown>();
    const after = held<unknown>();
    serveRoster(
      () => older.promise,
      () => after.promise,
    );
    window.dispatchEvent(new Event('online'));
    await flushPromises();

    api.post.mockResolvedValue({ data: { message: 'Checked in', checkedInAt: ARRIVED } });
    await checkIn(wrapper, ANA).trigger('click');
    await flushPromises();
    expect(status(wrapper, ANA)).toMatch(/^Checked in .+ by you$/);

    // The read asked before the write answers last, with the roster from before it.
    older.settle(roster());
    await flushPromises();
    expect(status(wrapper, ANA)).toMatch(/^Checked in .+ by you$/);
    // ...and the read the write asked for still lands.
    after.settle(roster({ email: BEN, via: 'door_code' }));
    await flushPromises();
    expect(status(wrapper, BEN)).toMatch(/^Scanned in at /);
  });
});

describe('a check-in', () => {
  it("shows on its row from the server's answer, with no wait for the re-read", async () => {
    const wrapper = await open();
    serveRoster(() => new Promise(() => {}));
    api.post.mockResolvedValue({ data: { message: 'Checked in', checkedInAt: ARRIVED } });

    await checkIn(wrapper, ANA).trigger('click');
    await flushPromises();
    expect(status(wrapper, ANA)).toMatch(/^Checked in .+ by you$/);
    expect(wrapper.get('[data-testid="attendance-summary"]').text()).toBe('1 of 2 checked in');
    expect(rosterReads()).toBe(2);

    // Undo patches it back, as its answer says.
    api.delete.mockResolvedValue({ data: { message: 'Check-in undone' } });
    await wrapper
      .get(`[data-testid="attendance-row"][data-vendor="${ANA}"] [data-testid="attendance-undo"]`)
      .trigger('click');
    await flushPromises();
    expect(status(wrapper, ANA)).toBe('Not checked in');
  });

  it('on two rows at once: each held busy only while its own write is out', async () => {
    const wrapper = await open();
    serveRoster(() => new Promise(() => {}));
    const forAna = held<unknown>();
    const forBen = held<unknown>();
    api.post.mockImplementation((_url: string, body: { vendorEmail: string }) =>
      body.vendorEmail === ANA ? forAna.promise : forBen.promise,
    );

    await checkIn(wrapper, ANA).trigger('click');
    expect(checkIn(wrapper, ANA).attributes('disabled')).toBeDefined();
    expect(checkIn(wrapper, BEN).attributes('disabled')).toBeUndefined();
    await checkIn(wrapper, BEN).trigger('click');
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(checkIn(wrapper, BEN).attributes('disabled')).toBeDefined();

    forBen.settle({ data: { message: 'Checked in', checkedInAt: ARRIVED } });
    await flushPromises();
    expect(status(wrapper, BEN)).toMatch(/ by you$/);
    expect(checkIn(wrapper, ANA).attributes('disabled')).toBeDefined();

    forAna.settle({ data: { message: 'Checked in', checkedInAt: ARRIVED } });
    await flushPromises();
    expect(status(wrapper, ANA)).toMatch(/^Checked in .+ by you$/);
    expect(wrapper.get('[data-testid="attendance-summary"]').text()).toBe('2 of 2 checked in');
  });
});

describe('when a read fails', () => {
  it('a later read failing keeps the rows and says so, and the next read clears it', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const wrapper = await open();
    serveRoster(offline);
    await vi.advanceTimersByTimeAsync(REREAD_MS);

    expect(wrapper.findAll('[data-testid="attendance-row"]')).toHaveLength(2);
    expect(wrapper.get('[data-testid="attendance-refresh-error"]').text()).toBe(
      'Could not update. The roster is as it was last read.',
    );
    expect(wrapper.find('[data-testid="attendance-read-failed"]').exists()).toBe(false);

    serveRoster(() => Promise.resolve(roster({ email: ANA, via: 'door_code' })));
    await vi.advanceTimersByTimeAsync(REREAD_MS);
    expect(wrapper.find('[data-testid="attendance-refresh-error"]').exists()).toBe(false);
    expect(status(wrapper, ANA)).toMatch(/^Scanned in at /);
  });

  it('a read that never answers is given up by the next re-read, and the clock and Refresh go on', async () => {
    vi.useFakeTimers({
      toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'],
    });
    const wrapper = await open();
    serveRoster(stalled);
    const refreshButton = () => wrapper.get('[data-testid="attendance-refresh"]');
    await refreshButton().trigger('click');
    await flushPromises();
    expect(api.get).toHaveBeenLastCalledWith(ROSTER_URL, { timeout: REREAD_MS });
    expect(refreshButton().attributes('disabled')).toBeDefined();

    await vi.advanceTimersByTimeAsync(REREAD_MS);
    expect(wrapper.get('[data-testid="attendance-refresh-error"]').text()).toBe(
      'Could not update. The roster is as it was last read.',
    );
    expect(wrapper.findAll('[data-testid="attendance-row"]')).toHaveLength(2);
    expect(refreshButton().attributes('disabled')).toBeUndefined();

    serveRoster(() => Promise.resolve(roster({ email: ANA, via: 'door_code' })));
    const before = rosterReads();
    await vi.advanceTimersByTimeAsync(REREAD_MS);
    expect(rosterReads()).toBe(before + 1);
    expect(wrapper.find('[data-testid="attendance-refresh-error"]').exists()).toBe(false);
    expect(status(wrapper, ANA)).toMatch(/^Scanned in at /);
  });

  it('a failed Refresh says so too', async () => {
    const wrapper = await open();
    serveRoster(offline);
    await wrapper.get('[data-testid="attendance-refresh"]').trigger('click');
    await flushPromises();
    expect(wrapper.get('[data-testid="attendance-refresh-error"]').text()).toBe(
      'Could not update. The roster is as it was last read.',
    );
    expect(wrapper.findAll('[data-testid="attendance-row"]')).toHaveLength(2);
  });

  it('the first read failing is still the page that could not be read, with Try again', async () => {
    serveRoster(offline, () => Promise.resolve(roster()));
    const wrapper = await open();
    expect(wrapper.find('[data-testid="attendance-read-failed"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="attendance-refresh"]').exists()).toBe(false);

    await wrapper.get('[data-testid="attendance-retry"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('[data-testid="attendance-read-failed"]').exists()).toBe(false);
    expect(wrapper.findAll('[data-testid="attendance-row"]')).toHaveLength(2);
  });
});

describe('when it was read (T466)', () => {
  it("is said over the list, out of the toolbar, and ages; Refresh, the toolbar's last, reads at once", async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const wrapper = await open();
    const updated = wrapper.get('[data-testid="attendance-updated"]');
    expect(updated.text()).toBe('Updated just now');
    expect(updated.element.tagName).toBe('P');
    // Over the list, under the pinned tools, and never in the toolbar.
    const tools = wrapper.get('[data-testid="attendance-tools"]');
    expect(tools.find('[data-testid="attendance-updated"]').exists()).toBe(false);
    expect(tools.text()).not.toMatch(/Updated/);
    const list = wrapper.get('[data-testid="attendance-list-seated"]').element;
    expect(
      updated.element.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Hidden, it reads nothing, and the time it says ages.
    setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(2 * 60 * 1000);
    expect(wrapper.get('[data-testid="attendance-updated"]').text()).toBe('Updated 2 minutes ago');
    setVisibility('visible');
    await flushPromises();
    expect(wrapper.get('[data-testid="attendance-updated"]').text()).toBe('Updated just now');

    const before = rosterReads();
    await wrapper.get('[data-testid="attendance-refresh"]').trigger('click');
    await flushPromises();
    expect(rosterReads()).toBe(before + 1);
  });

  it("a failed refresh's line stands in the pinned block, after the toolbar's Refresh", async () => {
    const wrapper = await open();
    serveRoster(offline);
    await wrapper.get('[data-testid="attendance-refresh"]').trigger('click');
    await flushPromises();
    const toolbar = wrapper
      .get('[data-testid="attendance-tools"]')
      .get('[data-testid="attendance-toolbar"]');
    const error = toolbar.get('[data-testid="attendance-refresh-error"]');
    expect(error.attributes('role')).toBe('alert');
    expect(error.text()).toBe('Could not update. The roster is as it was last read.');
    const ids = toolbar.findAll('[data-testid]').map((el) => el.attributes('data-testid'));
    expect(ids.indexOf('attendance-refresh-error')).toBeGreaterThan(
      ids.indexOf('attendance-refresh'),
    );
  });
});

/*
 * Attendance's toolbar (T466, release walk F5): the date as one select, List and Map, the paper
 * tools and Refresh last, a second row of the count, the list's filters and the search, both pinned
 * under the market's frame at a desk.
 */
describe('the toolbar (T466)', () => {
  const YESTERDAY = dayFromToday(-1);
  const TOMORROW = dayFromToday(1);

  function threeDays() {
    serveRoster(() =>
      Promise.resolve({
        data: {
          dates: [YESTERDAY, TODAY, TOMORROW],
          roster: [
            row(ANA, 'A1', { checkedInAt: ARRIVED }),
            row(BEN, 'A2'),
            { ...row(ANA, 'A1'), date: TOMORROW },
          ],
        },
      }),
    );
  }

  it('the date is one select, its options the day alone, the open day chosen', async () => {
    threeDays();
    const wrapper = await open();
    const select = wrapper.get('[data-testid="attendance-date-select"]');
    expect(select.element.tagName).toBe('SELECT');
    expect(select.attributes('name')).toBe('attendance-date-select');
    expect(select.classes()).toEqual(
      expect.arrayContaining(['field', 'field--select', 'field--compact']),
    );
    expect(select.findAll('option').map((option) => option.text())).toEqual(
      [YESTERDAY, TODAY, TOMORROW].map(getShortDate),
    );
    expect((select.element as HTMLSelectElement).value).toBe(TODAY);
    // Named by a label a screen reader hears, though its words are not on screen.
    const label = select.element.closest('label');
    expect(label?.querySelector('.visually-hidden')?.textContent?.trim()).toBe('Market date');
    // No button per date, and no tally of each.
    expect(wrapper.find(`[data-testid="attendance-date-${TODAY}"]`).exists()).toBe(false);
    expect(wrapper.get('[data-testid="attendance-toolbar"]').text()).not.toMatch(/\d+\/\d+/);
  });

  it("choosing a day replaces the address's date, and the page shows that day", async () => {
    threeDays();
    route.query = { view: 'list' };
    const wrapper = await open();
    await wrapper.get('[data-testid="attendance-date-select"]').setValue(TOMORROW);
    expect(router.replace).toHaveBeenLastCalledWith({ query: { view: 'list', date: TOMORROW } });
    expect(router.push).not.toHaveBeenCalled();
    await flushPromises();
    expect(wrapper.get('[data-testid="attendance-summary"]').text()).toBe('0 of 1 checked in');
    expect(
      (wrapper.get('[data-testid="attendance-date-select"]').element as HTMLSelectElement).value,
    ).toBe(TOMORROW);
  });

  it('the Tab order follows the toolbar as drawn: date, List, Map, Print roster, Door code, Refresh', async () => {
    const wrapper = await open();
    const focusable = (testid: string) =>
      wrapper
        .get(`[data-testid="${testid}"]`)
        .findAll('select, button, input')
        .map((el) => el.attributes('data-testid'));
    expect(focusable('attendance-toolbar')).toEqual([
      'attendance-date-select',
      'attendance-view-list',
      'attendance-view-map',
      'attendance-print',
      'attendance-door-code',
      'attendance-refresh',
    ]);
    // Then the count row's: the list's filters and the search.
    expect(focusable('attendance-bar')).toEqual([
      'attendance-show-all',
      'attendance-show-not-checked-in',
      'attendance-show-checked-in',
      'attendance-show-checked-out',
      'attendance-search',
    ]);
    expect(focusable('attendance-tools')).toEqual([
      ...focusable('attendance-toolbar'),
      ...focusable('attendance-bar'),
    ]);
    // The markup is the order: nothing in the page's styles moves a control.
    expect(viewStyles()).not.toMatch(/(^|[\s;{])order\s*:/);
  });

  it('List and Map are one joined choice; Print roster and Door code are one group, Refresh its own', async () => {
    const wrapper = await open();
    const view = wrapper.get('[data-testid="attendance-view"]');
    expect(view.attributes('role')).toBe('group');
    expect(view.attributes('aria-label')).toBe('Show as');
    expect(view.classes()).toContain('segmented');
    const groups = wrapper
      .get('[data-testid="attendance-toolbar"]')
      .findAll('.tool-group')
      .map((group) => group.findAll('button').map((el) => el.attributes('data-testid')));
    expect(groups).toEqual([
      ['attendance-view-list', 'attendance-view-map'],
      ['attendance-print', 'attendance-door-code'],
      ['attendance-refresh'],
    ]);
  });

  it('the count row holds the count, the Show buttons and the search, each compact', async () => {
    const wrapper = await open();
    const bar = wrapper
      .get('[data-testid="attendance-tools"]')
      .get('[data-testid="attendance-bar"]');
    expect(bar.get('[data-testid="attendance-summary"]').text()).toBe('0 of 2 checked in');
    const search = bar.get('[data-testid="attendance-search"]');
    expect(search.classes()).toEqual(expect.arrayContaining(['field', 'field--compact']));
    expect(search.attributes('aria-label')).toBe('Find a vendor');
    expect(search.attributes('placeholder')).toBe('Name, email or table');
    for (const id of ['all', 'not-checked-in', 'checked-in', 'checked-out']) {
      expect(bar.get(`[data-testid="attendance-show-${id}"]`).classes()).toContain('btn--compact');
    }
  });

  it('no pinned tools while the roster loads, fails its first read or has no dates', async () => {
    serveRoster(() => new Promise(() => {}));
    let wrapper = await open();
    expect(wrapper.text()).toContain('Loading');
    expect(wrapper.find('[data-testid="attendance-tools"]').exists()).toBe(false);
    wrapper.unmount();

    serveRoster(offline);
    wrapper = await open();
    expect(wrapper.find('[data-testid="attendance-read-failed"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="attendance-tools"]').exists()).toBe(false);
    wrapper.unmount();

    serveRoster(() => Promise.resolve({ data: { dates: [], roster: [] } }));
    wrapper = await open();
    expect(wrapper.text()).toContain('This market has no dates yet.');
    expect(wrapper.find('[data-testid="attendance-tools"]').exists()).toBe(false);
  });
});

describe('where each vendor stands (T318)', () => {
  const CY = 'cy@example.com';

  function chip(wrapper: VueWrapper, email: string) {
    return wrapper
      .get(`[data-testid="attendance-row"][data-vendor="${email}"]`)
      .get('[data-testid="attendance-row-status"]');
  }

  /** The plain line after the status chip: who made it, then where they checked in (T501). */
  function chipLine(wrapper: VueWrapper, email: string) {
    return wrapper
      .get(`[data-testid="attendance-row"][data-vendor="${email}"]`)
      .get('[data-testid="attendance-row-status-by"]');
  }

  function table(wrapper: VueWrapper, email: string): string {
    return wrapper
      .get(`[data-testid="attendance-row"][data-vendor="${email}"]`)
      .get('[data-testid="attendance-row-table"]')
      .text();
  }

  it('a vendor here at another table than the one they hold says where, after an attention chip', async () => {
    serveRoster(() =>
      Promise.resolve({
        data: {
          dates: [TODAY],
          roster: [
            row(ANA, 'A1', {
              state: 'here_elsewhere',
              checkedInTableCode: 'A7',
              checkedInAt: ARRIVED,
              checkedInVia: 'door_code',
            }),
            row(BEN, 'A2', { checkedInAt: ARRIVED }),
          ],
        },
      }),
    );
    const wrapper = await open();

    // The chip is the state and the time alone, and the line after it says where, with no "by" for
    // the vendor's own scan: a chip holding the table left a narrow phone's row (T501).
    expect(chip(wrapper, ANA).text()).toMatch(/^Scanned in at \d{1,2}:\d{2}\s[AP]M$/);
    expect(chipLine(wrapper, ANA).text()).toBe('at\u00a0table\u00a0A7');
    expect(chip(wrapper, ANA).classes()).toContain('chip--attention');
    expect(table(wrapper, ANA)).toBe('Table A1, a whole table');
    expect(chip(wrapper, BEN).classes()).toContain('chip--positive');
    expect(wrapper.get('[data-testid="attendance-summary"]').text()).toBe('2 of 2 checked in');
  });

  it('the table they checked in at is never broken across lines, on screen or on paper', async () => {
    serveRoster(() =>
      Promise.resolve({
        data: {
          dates: [TODAY],
          roster: [
            row(ANA, 'A1', {
              state: 'here_elsewhere',
              checkedInTableCode: 'Hall B 12',
              checkedInAt: ARRIVED,
              checkedInBy: 'pat@example.com',
            }),
          ],
        },
      }),
    );
    const wrapper = await open();

    // "at table Hall B 12" is one unbreakable run: a no-break space between each of its words, after
    // who made the check-in on the line after the chip. The sheet is teleported to the page's body.
    expect(chip(wrapper, ANA).text()).toMatch(/^Checked in \d{1,2}:\d{2}\s[AP]M$/);
    expect(chipLine(wrapper, ANA).text()).toBe(
      'by pat@example.com, at\u00a0table\u00a0Hall\u00a0B\u00a012',
    );
    expect(document.querySelector('[data-testid="attendance-print-here"]')?.textContent).toMatch(
      /, at\u00a0table\u00a0Hall\u00a0B\u00a012$/,
    );
  });

  it('a vendor here with no table that day is listed under the seated rows, counted apart', async () => {
    serveRoster(() =>
      Promise.resolve({
        data: { dates: [TODAY], roster: [row(ANA, 'A1'), row(BEN, 'A2'), seatless(CY, 'A3')] },
      }),
    );
    const wrapper = await open();

    const vendors = wrapper
      .findAll('[data-testid="attendance-row"]')
      .map((r) => r.attributes('data-vendor'));
    expect(vendors).toEqual([ANA, BEN, CY]);
    const heading = wrapper.get('[data-testid="attendance-unseated-heading"]');
    expect(heading.text()).toBe('Checked in, with no table on this date (1)');
    expect(table(wrapper, CY)).toBe('No table');
    expect(chip(wrapper, CY).text()).toMatch(/^Scanned in at /);
    expect(chip(wrapper, CY).classes()).toContain('chip--attention');
    expect(
      wrapper
        .find(`[data-testid="attendance-row"][data-vendor="${CY}"] [data-testid="attendance-undo"]`)
        .exists(),
    ).toBe(true);
    // The tally and the toggles count the day's seats only.
    expect(wrapper.get('[data-testid="attendance-summary"]').text()).toBe('0 of 2 checked in');
    expect(wrapper.get('[data-testid="attendance-show-all"]').text()).toBe('All 2');
    expect(wrapper.get('[data-testid="attendance-show-not-checked-in"]').text()).toBe(
      'Not checked in 2',
    );
    expect(wrapper.get('[data-testid="attendance-show-checked-in"]').text()).toBe('Checked in 0');
    expect(wrapper.get('[data-testid="attendance-show-checked-out"]').text()).toBe('Checked out 0');

    await wrapper.get('[data-testid="attendance-show-not-checked-in"]').trigger('click');
    expect(wrapper.find(`[data-testid="attendance-row"][data-vendor="${CY}"]`).exists()).toBe(
      false,
    );
    expect(wrapper.find('[data-testid="attendance-unseated-heading"]').exists()).toBe(false);

    await wrapper.get('[data-testid="attendance-show-checked-in"]').trigger('click');
    expect(wrapper.find(`[data-testid="attendance-row"][data-vendor="${CY}"]`).exists()).toBe(true);
    expect(wrapper.find(`[data-testid="attendance-row"][data-vendor="${ANA}"]`).exists()).toBe(
      false,
    );
  });

  it('a day with no seats still lists who checked in without one', async () => {
    serveRoster(() => Promise.resolve({ data: { dates: [TODAY], roster: [seatless(CY, 'A3')] } }));
    const wrapper = await open();

    expect(wrapper.text()).not.toContain('Nobody is assigned on this date.');
    expect(wrapper.find(`[data-testid="attendance-row"][data-vendor="${CY}"]`).exists()).toBe(true);
  });

  it("undoing a check-in with no table takes the row away on the server's answer", async () => {
    serveRoster(() =>
      Promise.resolve({ data: { dates: [TODAY], roster: [row(ANA, 'A1'), seatless(CY, 'A3')] } }),
    );
    const wrapper = await open();
    serveRoster(() => new Promise(() => {}));
    api.delete.mockResolvedValue({ data: { message: 'Check-in undone' } });

    await wrapper
      .get(`[data-testid="attendance-row"][data-vendor="${CY}"] [data-testid="attendance-undo"]`)
      .trigger('click');
    await flushPromises();

    expect(wrapper.find(`[data-testid="attendance-row"][data-vendor="${CY}"]`).exists()).toBe(
      false,
    );
    expect(wrapper.find('[data-testid="attendance-unseated-heading"]').exists()).toBe(false);
  });

  it("a check-in reads as here at the vendor's table on the server's answer", async () => {
    serveRoster(() =>
      Promise.resolve({
        data: {
          dates: [TODAY],
          roster: [
            row(ANA, 'A1', {
              state: 'here_elsewhere',
              checkedInTableCode: 'A7',
              checkedInAt: ARRIVED,
            }),
          ],
        },
      }),
    );
    const wrapper = await open();
    serveRoster(() => new Promise(() => {}));
    api.delete.mockResolvedValue({ data: { message: 'Check-in undone' } });
    api.post.mockResolvedValue({ data: { message: 'Checked in', checkedInAt: ARRIVED } });

    await wrapper
      .get(`[data-testid="attendance-row"][data-vendor="${ANA}"] [data-testid="attendance-undo"]`)
      .trigger('click');
    await flushPromises();
    expect(chip(wrapper, ANA).text()).toBe('Not checked in');
    await checkIn(wrapper, ANA).trigger('click');
    await flushPromises();

    expect(chip(wrapper, ANA).text()).toMatch(/^Checked in \d{1,2}:\d{2}\s[AP]M$/);
    expect(status(wrapper, ANA)).toMatch(/ by you$/);
    expect(chip(wrapper, ANA).classes()).toContain('chip--positive');
  });

  it.each([
    ['today', 0, true],
    ['a past day', -1, true],
    ['a day to come', 1, false],
  ])('on %s, offers Check in: %s', async (_name, days, offered) => {
    const day = dayFromToday(days);
    route.query = { date: day };
    serveRoster(() =>
      Promise.resolve({
        data: {
          dates: [dayFromToday(-1), TODAY, dayFromToday(1)],
          roster: [{ ...row(ANA, 'A1'), date: day }],
        },
      }),
    );
    const wrapper = await open();

    expect(wrapper.find('[data-testid="attendance-check-in"]').exists()).toBe(offered);
    expect(wrapper.find(`[data-testid="attendance-row"][data-vendor="${ANA}"]`).exists()).toBe(
      true,
    );
  });

  it('offers Undo on a day to come, wherever there is a check-in', async () => {
    const day = dayFromToday(1);
    route.query = { date: day };
    serveRoster(() =>
      Promise.resolve({
        data: {
          dates: [TODAY, day],
          roster: [{ ...row(ANA, 'A1', { checkedInAt: ARRIVED }), date: day }],
        },
      }),
    );
    const wrapper = await open();

    expect(wrapper.find('[data-testid="attendance-undo"]').exists()).toBe(true);
  });
});

/*
 * A paper roster is the door's only fallback when the venue's network or the back end fails, and
 * nothing prompted the organizer to keep one (T318).
 */
describe('printing the roster (T318)', () => {
  function onDay(days: number) {
    const day = dayFromToday(days);
    route.query = { date: day };
    serveRoster(() =>
      Promise.resolve({
        data: {
          dates: [dayFromToday(-1), TODAY, dayFromToday(1)],
          roster: [{ ...row(ANA, 'A1'), date: day }],
        },
      }),
    );
  }

  it('Print roster stands in the toolbar, before Door code, and prints', async () => {
    // happy-dom has no `window.print`.
    const print = vi.fn();
    Object.defineProperty(window, 'print', { configurable: true, value: print });
    const wrapper = await open();

    const toolbar = wrapper.get('[data-testid="attendance-toolbar"]');
    const testids = toolbar.findAll('[data-testid]').map((el) => el.attributes('data-testid'));
    expect(testids).toContain('attendance-print');
    expect(testids.indexOf('attendance-print')).toBeLessThan(
      testids.indexOf('attendance-door-code'),
    );
    expect(wrapper.get('[data-testid="attendance-print"]').text()).toBe('Print roster');

    await wrapper.get('[data-testid="attendance-print"]').trigger('click');
    expect(print).toHaveBeenCalledTimes(1);
    Reflect.deleteProperty(window, 'print');
  });

  it.each([
    ['a Viewer', { ...MARKET, actionRefusals: VIEWER_ANSWERS }],
    ['an archived market', { ...MARKET, phase: MarketPhase.Archived }],
  ])('is offered to %s too', async (_name, market) => {
    marketNow = market as Market;
    const wrapper = await open();
    expect(wrapper.find('[data-testid="attendance-print"]').exists()).toBe(true);
  });

  it('is not offered before the market has dates', async () => {
    serveRoster(() => Promise.resolve({ data: { dates: [], roster: [] } }));
    const wrapper = await open();
    expect(wrapper.find('[data-testid="attendance-print"]').exists()).toBe(false);
  });

  // The page says only what it must (T466): the phase guide asks for paper already.
  it.each([
    ['today', 0],
    ['a day to come', 1],
    ['a past day', -1],
  ])('no note asks for paper on %s', async (_name, days) => {
    onDay(days);
    const wrapper = await open();
    expect(wrapper.find('[data-testid="attendance-print-note"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('a printed roster still works');
  });
});
