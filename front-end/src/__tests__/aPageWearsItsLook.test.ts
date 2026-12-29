// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia, type Pinia } from 'pinia';
import { computed, defineComponent, h } from 'vue';
import { MarketPhase, type Market, type OrganizationLook } from '@/assets/types/datatypes';
import { useMarketStore } from '@/stores/market';
import { api } from '@/utils/api';
import { useOpenMarket } from '@/utils/openMarket';
import { sourceFiles } from './helpers/componentSources';

const lookOf = (colour: string | null, logoVersion: string | null = null): OrganizationLook => ({
  organizationName: 'Harbour Guild',
  colour,
  logoVersion,
});

const marketWith = (id: string, organizationLook: OrganizationLook | null) =>
  ({ id, name: id, phase: MarketPhase.Applications, organizationLook }) as Market;

const RED = marketWith('red', lookOf('#c8102e'));
const NAVY = marketWith('navy', lookOf('#1d3557'));
const LOGO_ALONE = marketWith('logo', lookOf(null, '2'));
const PLAIN = marketWith('plain', null);

let answers: Record<string, Market | Promise<Market>> = {};
let pinia: Pinia;
const mounted: VueWrapper[] = [];

const Screen = defineComponent({
  props: { marketId: { type: String, required: true } },
  setup(props) {
    useOpenMarket(computed(() => props.marketId));
    return () => h('div');
  },
});

async function show(marketId: string): Promise<VueWrapper<InstanceType<typeof Screen>>> {
  const wrapper = mount(Screen, { props: { marketId }, global: { plugins: [pinia] } });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}

const worn = (token: string) => document.documentElement.style.getPropertyValue(token);
const tokensOnRoot = () => Array.from(document.documentElement.style).filter((p) => p[0] === '-');

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  answers = { red: RED, navy: NAVY, logo: LOGO_ALONE, plain: PLAIN };
  vi.spyOn(api, 'get').mockImplementation(async (url: string) => {
    const id = url.match(/^\/markets\/([^/]+)$/)?.[1];
    return { data: id ? { market: await answers[id] } : [] };
  });
});

afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.documentElement.removeAttribute('style');
  vi.restoreAllMocks();
});

describe('a market’s page wears its organization’s colour', () => {
  it('sets the look’s tokens on the document’s root once the market is read', async () => {
    await show('red');

    expect(worn('--brand-fill')).toBe('#c8102e');
    expect(worn('--brand-ink')).toBe('#ffffff');
    expect(worn('--look-ground')).toBe('#fbeef0');
  });

  it.each([
    ['no look', 'plain'],
    ['a logo alone', 'logo'],
  ])('sets no token with %s', async (_name, id) => {
    await show(id);

    expect(tokensOnRoot()).toEqual([]);
  });

  it('takes every token off again when the page goes', async () => {
    const screen = await show('red');
    screen.unmount();

    expect(tokensOnRoot()).toEqual([]);
  });

  it('takes them off when the look is taken away while the page stands', async () => {
    await show('red');
    answers.red = marketWith('red', null);
    await useMarketStore().refresh();
    await flushPromises();

    expect(tokensOnRoot()).toEqual([]);
  });

  it('leaves them to a next page that was set up before the last one is torn down', async () => {
    const first = await show('red');
    await show('red');
    first.unmount();

    expect(worn('--brand-fill')).toBe('#c8102e');
  });

  it('never leaves the root between two screens of one market while it is read again', async () => {
    const first = await show('red');
    const removed = vi.spyOn(document.documentElement.style, 'removeProperty');
    answers.red = new Promise<Market>(() => {});

    await show('red');
    first.unmount();

    expect(removed).not.toHaveBeenCalled();
    expect(worn('--brand-fill')).toBe('#c8102e');
  });

  it('shows Conventioner’s colours while another market’s first read is out', async () => {
    const first = await show('red');
    answers.navy = new Promise<Market>(() => {});

    await show('navy');
    first.unmount();

    expect(tokensOnRoot()).toEqual([]);
  });

  it('changes to the next market’s colour on a screen that stays', async () => {
    const screen = await show('red');
    await screen.setProps({ marketId: 'navy' });
    await flushPromises();

    expect(worn('--brand-fill')).toBe('#1d3557');
  });

  it('is put on by the one composable a workspace screen opens its market through', () => {
    const openers = sourceFiles(resolve(process.cwd(), 'src'), ['.vue'])
      .map((file) => ({ file, source: readFileSync(file, 'utf8') }))
      .filter(({ source }) => source.includes('useOpenMarket('));
    expect(openers.length).toBeGreaterThan(5);
    expect(openers.filter(({ source }) => source.includes('useOrganizationLook'))).toEqual([]);
  });
});
