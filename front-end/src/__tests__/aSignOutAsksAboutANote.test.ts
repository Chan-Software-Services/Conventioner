/**
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, provide, ref } from 'vue';
import { DOMWrapper, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { createMemoryHistory, createRouter, RouterView, type Router } from 'vue-router';

import AppBar from '@/components/AppBar.vue';
import UnsavedWorkDialog from '@/components/UnsavedWorkDialog.vue';
import AttendanceStatusView from '@/views/AttendanceStatusView.vue';
import LoginView from '@/views/LoginView.vue';
import { api } from '@/utils/api';
import { calendarToday } from '@/utils/marketGuide';
import { installSessionEnded } from '@/utils/sessionEnded';
import { useOpenMarket } from '@/utils/openMarket';
import { leaveQuestion, useUnsavedWork } from '@/utils/useUnsavedWork';
import { answersRefusing } from './support/servedAnswers';

const ME = 'alex@market.test';
const NADIA = 'nadia@ember.test';
const OMAR = 'omar@kiln.test';
const KEPT = 'Met at the spring fair';
const TYPED = 'Call back about power';
const OTHER_WORDS = 'Ask about a second table';
const DOOR = '/markets/m1/attendance';
const NOTES = '/markets/m1/vendor-notes';
const LINE = (name: string) => `Your note on ${name} was not saved before your session ended.`;

let router: Router;
let mounted: VueWrapper | null = null;
let uninstall: () => void;
let stored: Record<string, string>;
let sent: string[];
let signedOut: string[];
let fault: (request: string) => number | null;

const rosterRow = (email: string, name: string, tableCode: string) => ({
  date: calendarToday(),
  vendorEmail: email,
  vendorName: name,
  tableCode,
  tableChoice: 'Full Table',
  section: 'Main Hall',
  location: 'Main Hall',
  state: 'expected',
  checkedInTableCode: null,
  checkedInAt: null,
  checkedInBy: null,
  checkedInVia: null,
});

function bodyFor(url: string): unknown {
  if (url === NOTES) {
    return {
      notes: Object.fromEntries(
        Object.entries(stored).map(([email, note]) => [
          email,
          {
            request: '',
            note,
            noteEditedBy: ME,
            noteEditedAt: '2026-09-16T10:00:00+00:00',
            fromSheet: null,
            requestHandledAt: null,
            requestHandledBy: null,
          },
        ]),
      ),
    };
  }
  if (url === '/markets/m1/attendance') {
    return {
      dates: [calendarToday()],
      roster: [rosterRow(NADIA, 'Ember Ceramics', 'A1'), rosterRow(OMAR, 'Kiln Works', 'A2')],
    };
  }
  if (url === '/markets/m1') {
    return {
      market: {
        id: 'm1',
        name: 'Spring Fair',
        phase: 'market_days',
        roles: { [ME]: 'owner' },
        actionRefusals: answersRefusing(),
        setupObject: {},
      },
    };
  }
  return {};
}

async function server(config: InternalAxiosRequestConfig) {
  const request = `${config.method} ${config.url}`;
  sent.push(request);
  const status = fault(request);
  if (status) {
    const response = { data: {}, status, statusText: '', headers: {}, config };
    throw new AxiosError('Request failed', 'ERR_BAD_REQUEST', config, {}, response);
  }
  if (config.method === 'put' && config.url?.startsWith(NOTES)) {
    const email = decodeURIComponent(config.url.split('/').at(-1)!);
    stored[email] = (JSON.parse(config.data as string) as { note: string }).note;
  }
  return { data: bodyFor(config.url!), status: 200, statusText: '', headers: {}, config };
}

const page = () => new DOMWrapper(document.body);
const byId = (id: string) => page().find(`[data-testid="${id}"]`);
const asking = () => byId('unsaved-work-window').exists();
const title = () => byId('unsaved-work-window').find('h2').text();
const noteWrites = () => sent.filter((request) => request.startsWith(`put ${NOTES}`));
const linesShown = () =>
  page()
    .findAll('[data-testid="login-note-not-saved"]')
    .map((line) => line.text());
const path = () => router.currentRoute.value.path;

async function click(testid: string) {
  await byId(testid).trigger('click');
  await flushPromises();
}

const typeInRow = (email: string, words: string) =>
  byId(`attendance-notes-${email}-note-input`).setValue(words);

const Shell = defineComponent({
  setup() {
    provide('user', ref(ME));
    return () => [h(AppBar), h(RouterView), h(UnsavedWorkDialog)];
  },
});

const HeldWhileTheMarketIsOpen = defineComponent({
  setup() {
    const { market } = useOpenMarket(ref('m1'));
    return () => (market.value ? h(AttendanceStatusView) : null);
  },
});

async function atTheDoor(extra?: { component: ReturnType<typeof defineComponent> }) {
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
      { path: '/markets/:marketId/attendance', component: HeldWhileTheMarketIsOpen },
      { path: '/builder', component: extra?.component ?? { render: () => h('div') } },
      { path: '/markets', component: { render: () => h('div') } },
    ],
  });
  uninstall = installSessionEnded(router);
  await router.push(extra ? '/builder' : DOOR);
  await router.isReady();
  mounted = mount(Shell, {
    global: {
      plugins: [router],
      stubs: {
        MarketFrame: { template: '<div><slot /></div>' },
        DoorCodeScreen: true,
        ListFreshness: true,
        VendorDrawer: true,
      },
    },
    attachTo: document.body,
  });
  await flushPromises();
}

const menuSignOut = async (item = 'sign-out') => {
  await click('app-bar-account-button');
  await click(`app-bar-account-${item}`);
};
const sheetSignOut = async (row = 'sign-out') => {
  await click('app-bar-menu-button');
  await click(`app-bar-sheet-${row}`);
};
const stay = () => click('unsaved-work-cancel-button');
const dropIt = () => click('unsaved-work-drop-button');
async function saveIt() {
  await page().get('[data-testid="unsaved-work-window"] form').trigger('submit');
  await flushPromises();
}

beforeEach(() => {
  localStorage.setItem('user', JSON.stringify(ME));
  stored = { [NADIA]: KEPT, [OMAR]: KEPT };
  sent = [];
  signedOut = [];
  fault = () => null;
  api.defaults.adapter = server;
  vi.stubGlobal('fetch', async (url: string) => {
    signedOut.push(String(url));
    return new Response('{}');
  });
});

afterEach(() => {
  uninstall();
  mounted?.unmount();
  mounted = null;
  leaveQuestion.value?.answer(false);
  localStorage.clear();
  sessionStorage.clear();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('signing out with words not saved on a note', () => {
  it.each([
    ['the menu', menuSignOut],
    ["the phone's sheet", sheetSignOut],
  ])('asks first from %s: "Stay" signs nobody out', async (_from, signOut) => {
    await atTheDoor();
    await typeInRow(NADIA, TYPED);

    await signOut();

    expect(asking()).toBe(true);
    expect(title()).toBe('Your note on Ember Ceramics is not saved');
    expect(signedOut).toEqual([]);
    await stay();
    expect(signedOut).toEqual([]);
    expect(path()).toBe(DOOR);
    expect(localStorage.getItem('user')).not.toBeNull();
    expect(
      (byId(`attendance-notes-${NADIA}-note-input`).element as HTMLTextAreaElement).value,
    ).toBe(TYPED);
  });

  it.each([
    ['the menu', menuSignOut],
    ["the phone's sheet", sheetSignOut],
  ])('signs out on "Drop it" from %s, saying nothing of the note', async (_from, signOut) => {
    await atTheDoor();
    await typeInRow(NADIA, TYPED);
    await signOut();

    await dropIt();

    expect(signedOut).toHaveLength(1);
    expect(path()).toBe('/login');
    expect(linesShown()).toEqual([]);
    expect(noteWrites()).toEqual([]);
  });

  it('stores the note on "Save it", and then signs out', async () => {
    await atTheDoor();
    await typeInRow(NADIA, TYPED);
    await menuSignOut();

    await saveIt();

    expect(stored[NADIA]).toBe(TYPED);
    expect(signedOut).toHaveLength(1);
    expect(path()).toBe('/login');
    expect(linesShown()).toEqual([]);
  });

  it('asks about each note in turn, and one "Stay" signs nobody out and keeps both', async () => {
    await atTheDoor();
    await typeInRow(NADIA, TYPED);
    await typeInRow(OMAR, OTHER_WORDS);
    await menuSignOut();

    await dropIt();
    expect(title()).toBe('Your note on Kiln Works is not saved');
    await stay();

    expect(signedOut).toEqual([]);
    expect(
      (byId(`attendance-notes-${NADIA}-note-input`).element as HTMLTextAreaElement).value,
    ).toBe(TYPED);
  });

  it.each([
    ['the menu', () => menuSignOut('sign-out-everywhere')],
    ["the phone's sheet", () => sheetSignOut('sign-out-everywhere')],
  ])('asks before "Sign out everywhere" opens its dialog from %s', async (_from, everywhere) => {
    await atTheDoor();
    await typeInRow(NADIA, TYPED);

    await everywhere();

    expect(asking()).toBe(true);
    expect(byId('sign-out-everywhere-window').exists()).toBe(false);
    await stay();
    expect(byId('sign-out-everywhere-window').exists()).toBe(false);

    await everywhere();
    await dropIt();
    expect(byId('sign-out-everywhere-window').exists()).toBe(true);
    await click('sign-out-everywhere-cancel-button');
    expect(
      (byId(`attendance-notes-${NADIA}-note-input`).element as HTMLTextAreaElement).value,
    ).toBe(TYPED);

    await everywhere();
    await saveIt();
    await click('sign-out-everywhere-submit-button');
    expect(sent).toContain('post /logout-everywhere');
    expect(path()).toBe('/login');
    expect(linesShown()).toEqual([]);
  });

  it('asks nothing with nothing unsaved', async () => {
    await atTheDoor();
    await typeInRow(NADIA, KEPT);

    await menuSignOut();

    expect(asking()).toBe(false);
    expect(signedOut).toHaveLength(1);
    expect(path()).toBe('/login');
  });

  it('asks nothing for a screen that says a sentence, such as the form builder', async () => {
    const Builder = defineComponent({
      setup() {
        useUnsavedWork({ unsaved: () => true, sentence: 'Leave without saving?' });
        return () => h('div');
      },
    });
    await atTheDoor({ component: Builder });

    await menuSignOut();

    expect(asking()).toBe(false);
    expect(signedOut).toHaveLength(1);
    expect(path()).toBe('/login');
  });
});

describe('a session that ends with words not saved', () => {
  it('moves to sign-in, which names each note not saved and keeps no words anywhere', async () => {
    await atTheDoor();
    await typeInRow(NADIA, TYPED);
    await typeInRow(OMAR, OTHER_WORDS);
    fault = (request) => (request === 'get /markets/m1/anything' ? 401 : null);

    await expect(api.get('/markets/m1/anything')).rejects.toThrow();
    await flushPromises();

    expect(asking()).toBe(false);
    expect(path()).toBe('/login');
    expect(byId('login-session-ended').exists()).toBe(true);
    expect(linesShown()).toEqual([LINE('Ember Ceramics'), LINE('Kiln Works')]);
    for (const line of page().findAll('[data-testid="login-note-not-saved"]')) {
      expect(line.attributes('role')).toBe('status');
      expect(line.classes()).toContain('session-ended');
    }
    const kept = JSON.stringify([
      router.currentRoute.value.fullPath,
      { ...localStorage },
      { ...sessionStorage },
    ]);
    for (const secret of ['Ember', 'Kiln', TYPED, OTHER_WORDS]) expect(kept).not.toContain(secret);
  });

  it('forgets the lines once the sign-in page is left', async () => {
    await atTheDoor();
    await typeInRow(NADIA, TYPED);
    fault = (request) => (request === 'get /markets/m1/anything' ? 401 : null);
    await expect(api.get('/markets/m1/anything')).rejects.toThrow();
    await flushPromises();
    expect(linesShown()).toHaveLength(1);

    await router.push('/markets');
    await router.push({ path: '/login', query: { ended: '1' } });
    await flushPromises();

    expect(linesShown()).toEqual([]);
  });

  it('does the same when "Save it" is what the ended session refused, with no question left', async () => {
    await atTheDoor();
    await typeInRow(NADIA, TYPED);
    fault = (request) => (request.startsWith(`put ${NOTES}`) ? 401 : null);
    await menuSignOut();

    await saveIt();

    expect(asking()).toBe(false);
    expect(signedOut).toEqual([]);
    expect(path()).toBe('/login');
    expect(linesShown()).toEqual([LINE('Ember Ceramics')]);
  });

  it('says nothing of a note when nothing was unsaved', async () => {
    await atTheDoor();
    fault = (request) => (request === 'get /markets/m1/anything' ? 401 : null);

    await expect(api.get('/markets/m1/anything')).rejects.toThrow();
    await flushPromises();

    expect(byId('login-session-ended').exists()).toBe(true);
    expect(linesShown()).toEqual([]);
  });
});
