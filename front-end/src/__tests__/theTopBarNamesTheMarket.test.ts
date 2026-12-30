// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config as mountDefaults, flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';
import { createPinia, setActivePinia, type Pinia } from 'pinia';
import { computed, defineComponent, h, ref } from 'vue';
import { useRoute } from 'vue-router';
import router from '@/router';
import AppBar from '@/components/AppBar.vue';
import MarketFrame from '@/components/MarketFrame.vue';
import { MarketPhase, type Market } from '@/assets/types/datatypes';
import { useMarketStore } from '@/stores/market';
import { api } from '@/utils/api';

vi.mock('@/views/VendorPage.vue', async () =>
  (await import('./support/stubbedView')).stubbedView('vendor-page'),
);
vi.mock('@/views/MarketsView.vue', async () =>
  (await import('./support/stubbedView')).stubbedView('markets-view'),
);
vi.mock('@/views/OrganizationsView.vue', async () =>
  (await import('./support/stubbedView')).stubbedView('organizations-view'),
);
vi.mock('@/views/MarketSetupView.vue', async () =>
  (await import('./support/stubbedView')).stubbedView('market-setup-view'),
);
vi.mock('@/views/StatsView.vue', async () =>
  (await import('./support/stubbedView')).stubbedView('stats-view'),
);

const ORGANIZER = 'organizer@example.com';
const HARBOUR = { id: 'm1', name: 'Harbour Makers', phase: MarketPhase.Applications } as Market;
const LANTERN = { id: 'm2', name: 'Lantern Night', phase: MarketPhase.Applications } as Market;
const GUILD = { organizationName: 'Harbour Guild', colour: null, logoVersion: 'v1' };
const HARBOUR_WITH_LOGO = { ...HARBOUR, organizationLook: GUILD };
const LOGO_PATH = '/markets/m1/organization-logo?v=v1';

const config = { headers: {} } as InternalAxiosRequestConfig;

function answered(status: number): AxiosError {
  const response = { data: {}, status, statusText: '', headers: {}, config } as AxiosResponse;
  return new AxiosError('Request failed', 'ERR_BAD_RESPONSE', config, {}, response);
}

type Answer = Market | AxiosError | Promise<Market>;
let answers: Record<string, Answer> = {};
let logoAnswer: Blob | AxiosError | Promise<Blob>;
let pinia: Pinia;
let wrapper: VueWrapper | null = null;
const frames = ref<string[]>([]);
const framesStayAnywhere = ref(false);

const Workspace = defineComponent({
  setup() {
    const store = useMarketStore();
    const route = useRoute();
    const onAMarket = computed(() => framesStayAnywhere.value || Boolean(route.params.marketId));
    return () => [
      h(AppBar),
      ...(onAMarket.value ? frames.value : []).map((key) =>
        h(MarketFrame, { key, market: store.market }),
      ),
    ];
  },
});

async function open(path: string, user: string | null = ORGANIZER): Promise<void> {
  if (user) localStorage.setItem('user', JSON.stringify({ email: user }));
  await router.push(path);
  wrapper = mount(Workspace, {
    global: {
      plugins: [router, pinia],
      provide: { user: ref(user) },
      stubs: { MarketBar: true, PhaseRail: true, MarketPages: true },
    },
  });
  await flushPromises();
}

async function read(id: string): Promise<void> {
  void useMarketStore().open(id);
  await flushPromises();
}

const part = (id: string) => wrapper!.find(`[data-testid="${id}"]`);
const keepsItsOwnGreen = () => part('app-bar').classes().includes('app-bar-outside-market');

function expectTheName(name: string) {
  expect(part('market-bar-title').text()).toBe(name);
  expect(part('app-bar-back').exists()).toBe(true);
  expect(part('market-bar-loading').exists()).toBe(false);
  expect(part('app-bar-logo').exists()).toBe(false);
}

function expectTheLogo() {
  expect(part('app-bar-logo').exists()).toBe(true);
  expect(part('market-bar-title').exists()).toBe(false);
  expect(part('market-bar-loading').exists()).toBe(false);
  expect(part('app-bar-back').exists()).toBe(false);
}

function expectTheRead() {
  expect(part('market-bar-loading').exists()).toBe(true);
  expect(part('app-bar-back').exists()).toBe(true);
  expect(part('market-bar-title').exists()).toBe(false);
  expect(part('app-bar-logo').exists()).toBe(false);
}

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  answers = { m1: HARBOUR, m2: LANTERN };
  logoAnswer = new Blob(['png'], { type: 'image/png' });
  frames.value = ['first'];
  framesStayAnywhere.value = false;
  vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    if (url === LOGO_PATH) {
      if (logoAnswer instanceof AxiosError) throw logoAnswer;
      return { data: await logoAnswer };
    }
    const id = /^\/markets\/([^/]+)$/.exec(url)?.[1];
    if (!id) return { data: [] };
    const answer = answers[id] ?? answered(404);
    if (answer instanceof AxiosError) throw answer;
    return { data: { market: await answer } };
  });
});

afterEach(async () => {
  wrapper?.unmount();
  wrapper = null;
  vi.restoreAllMocks();
  localStorage.clear();
  await router.push('/login');
});

describe("in a market's workspace", () => {
  it("names the market in the page's one heading of its rank, whole in its title", async () => {
    await open('/markets/m1/setup');
    await read('m1');

    expectTheName('Harbour Makers');
    expect(wrapper!.findAll('h1')).toHaveLength(1);
    expect(part('market-bar-title').element.tagName).toBe('H1');
    expect(keepsItsOwnGreen()).toBe(false);
    expect(part('market-bar-title').attributes('title')).toBe('Harbour Makers');
    expect(part('app-bar').element.contains(part('market-bar-title').element)).toBe(true);
  });

  it('puts a link named "Back to Markets" before the name', async () => {
    await open('/markets/m1/setup');
    await read('m1');

    const back = part('app-bar-back');
    expect(back.element.tagName).toBe('A');
    expect(back.attributes('href')).toBe('/markets');
    expect(back.attributes('aria-label')).toBe('Back to Markets');
    expect(back.element.nextElementSibling).toBe(part('market-bar-title').element);
  });

  it('opens the Markets list from the arrow, with the logo back in the bar', async () => {
    await open('/markets/m1/setup');
    await read('m1');

    await part('app-bar-back').trigger('click');

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/markets'), {
      timeout: 10_000,
    });
    await flushPromises();
    expectTheLogo();
  });

  it('holds the place of the name while the market is read', async () => {
    answers.m1 = new Promise(() => {});
    await open('/markets/m1/setup');
    expectTheRead();

    await read('m1');
    expectTheRead();
  });

  it.each([
    ['is missing', 404],
    ['is not theirs', 403],
    ['could not be read', 500],
  ])('keeps the logo for a market that %s', async (_name, status) => {
    answers.m1 = answered(status);
    await open('/markets/m1/setup');
    await read('m1');

    expect(['missing', 'failed']).toContain(useMarketStore().status);
    expectTheLogo();
  });
});

const logo = () => part('app-bar').find('[data-testid="organization-logo"]');
const logoReads = () =>
  vi.mocked(api.get).mock.calls.filter(([url]) => url.includes('organization-logo'));

async function openWithALogo(market: Market = HARBOUR_WITH_LOGO): Promise<void> {
  answers.m1 = market;
  await open('/markets/m1/setup');
  await read('m1');
  await vi.dynamicImportSettled();
  await flushPromises();
}

describe("its organization's logo", () => {
  it('stands before the name, under the name of the organization', async () => {
    await openWithALogo();

    expect(logo().find('img').attributes('alt')).toBe('Harbour Guild');
    expect(
      logo().element.compareDocumentPosition(part('market-bar-title').element) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    expectTheName('Harbour Makers');
  });

  it('is not there, nor read, for an organization with a colour and no logo', async () => {
    const colourAlone = { ...GUILD, colour: '#b00020', logoVersion: null };
    await openWithALogo({ ...HARBOUR, organizationLook: colourAlone });

    expect(logo().exists()).toBe(false);
    expect(logoReads()).toEqual([]);
    expectTheName('Harbour Makers');
  });

  it('has its place held while it is read', async () => {
    logoAnswer = new Promise(() => {});
    await openWithALogo();

    expect(logo().exists()).toBe(true);
    expect(logo().find('img').exists()).toBe(false);
  });

  it('gives its place up when it cannot be read', async () => {
    logoAnswer = answered(404);
    await openWithALogo();

    expect(logo().exists()).toBe(false);
    expectTheName('Harbour Makers');
  });

  it('stays from one screen of the market to the next, read once', async () => {
    await openWithALogo();

    frames.value = ['second'];
    await router.push('/markets/m1/stats');
    await read('m1');

    expect(logo().find('img').exists()).toBe(true);
    expect(logoReads()).toHaveLength(1);
  });

  it('goes with the move to a market of an organization that has none', async () => {
    await openWithALogo();

    await router.push('/markets/m2/setup');
    expect(logo().exists()).toBe(false);
    await read('m2');

    expect(logo().exists()).toBe(false);
    expectTheName('Lantern Night');
  });

  it('goes with the move to Markets', async () => {
    await openWithALogo();

    await router.push('/markets');
    await flushPromises();

    expect(logo().exists()).toBe(false);
    expectTheLogo();
  });
});

const LOGO_COMPONENT = '@/components/OrganizationLogo.vue';
const logoPlace = () => part('app-bar').find('.app-bar-logo-place');

describe("the code that draws its organization's logo", () => {
  afterEach(() => {
    vi.doUnmock(LOGO_COMPONENT);
    delete mountDefaults.global.config.errorHandler;
  });

  it('is not loaded for a market with no logo', async () => {
    const load = vi.fn(() => ({ __esModule: true, default: { render: () => null } }));
    vi.doMock(LOGO_COMPONENT, load);

    await openWithALogo(HARBOUR);
    expect(load).not.toHaveBeenCalled();

    wrapper!.unmount();
    await openWithALogo();
    expect(load).toHaveBeenCalled();
  });

  it('has the place held while it loads', async () => {
    vi.doMock(LOGO_COMPONENT, () => new Promise(() => {}));
    answers.m1 = HARBOUR_WITH_LOGO;
    await open('/markets/m1/setup');
    await read('m1');

    expect(logoPlace().exists()).toBe(true);
    expect(part('market-bar-title').text()).toBe('Harbour Makers');
  });

  it('gives the place up when it cannot be loaded', async () => {
    const reported = vi.fn();
    mountDefaults.global.config.errorHandler = reported;
    vi.doMock(LOGO_COMPONENT, () => {
      throw new Error('the chunk is gone');
    });

    await openWithALogo();

    expect(logoPlace().exists()).toBe(false);
    expect(logo().exists()).toBe(false);
    expect(part('market-bar-title').text()).toBe('Harbour Makers');
    expect(reported).toHaveBeenCalled();
  });
});

describe('from one screen to the next', () => {
  it('keeps the name while the next screen reads the same market again', async () => {
    await open('/markets/m1/setup');
    await read('m1');

    answers.m1 = new Promise(() => {});
    void useMarketStore().open('m1');
    frames.value = ['second'];
    await router.push('/markets/m1/stats');
    expectTheName('Harbour Makers');
    await flushPromises();

    expect(useMarketStore().status).toBe('refreshing');
    expectTheName('Harbour Makers');
  });

  it('keeps the name when the next frame is mounted before the last one goes', async () => {
    await open('/markets/m1/setup');
    await read('m1');

    frames.value = ['first', 'second'];
    await flushPromises();
    frames.value = ['second'];
    await flushPromises();

    expectTheName('Harbour Makers');
  });

  it('never names the last market, nor shows the logo, on the way to another', async () => {
    let land: (market: Market) => void = () => {};
    answers.m2 = new Promise((done) => (land = done));
    await open('/markets/m1/setup');
    await read('m1');

    await router.push('/markets/m2/setup');
    expectTheRead();
    await read('m2');
    expectTheRead();

    land(LANTERN);
    await flushPromises();
    expectTheName('Lantern Night');
  });
});

describe('behind the sheet of links', () => {
  it.each([
    ['the name', () => HARBOUR, 'market-bar-title'],
    ['the logo', () => answered(500), 'app-bar-logo'],
    ["the organization's logo", () => HARBOUR_WITH_LOGO, 'organization-logo'],
  ])('holds %s out of reach when it lands with the sheet open', async (_part, answer, testid) => {
    let land: () => void = () => {};
    answers.m1 = new Promise((done, fail) => {
      land = () => {
        const landed = answer();
        if (landed instanceof AxiosError) fail(landed);
        else done(landed);
      };
    });
    await open('/markets/m1/setup');
    await read('m1');
    await part('app-bar-menu-button').trigger('click');
    await flushPromises();
    expect(part('market-bar-loading').element.closest('[inert]')).not.toBeNull();

    land();
    await flushPromises();
    await vi.dynamicImportSettled();
    await flushPromises();

    expect(part(testid).element.closest('[inert]')).not.toBeNull();
    expect(part('app-bar-menu-button').element.closest('[inert]')).toBeNull();
  });
});

describe('everywhere else', () => {
  it('has the logo once the address has left the market whose frame still stands', async () => {
    await open('/markets/m1/setup');
    await read('m1');
    expectTheName('Harbour Makers');

    framesStayAnywhere.value = true;
    await router.push('/organizations');
    await flushPromises();

    expect(wrapper!.findComponent(MarketFrame).exists()).toBe(true);
    expectTheLogo();
  });

  it.each(['/markets', '/organizations'])('has the logo on %s', async (path) => {
    await open(path);
    await read('m1');

    expectTheLogo();
    expect(keepsItsOwnGreen()).toBe(true);
  });

  it("has the logo on a vendor's page, a signed-in organizer's too", async () => {
    await open('/spring-market/vendor');

    expectTheLogo();
    expect(keepsItsOwnGreen()).toBe(true);
  });
});

describe('where the bar hears of the market', () => {
  it.each(['components/AppBar.vue', 'utils/currentPlace.ts'])(
    'is never the market store, which %s does not read',
    (file) => {
      expect(readFileSync(resolve(__dirname, '..', file), 'utf8')).not.toContain('stores/market');
    },
  );
});
