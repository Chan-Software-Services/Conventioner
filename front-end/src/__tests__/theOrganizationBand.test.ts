import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrganizationLook } from '@/assets/types/datatypes';
import OrganizationBand from '@/components/OrganizationBand.vue';
import OrganizationLogo from '@/components/OrganizationLogo.vue';
import { api } from '@/utils/api';

vi.mock('@/utils/api', () => ({
  api: { get: vi.fn() },
  getApiErrorMessage: (_error: unknown, fallback: string) => fallback,
}));

const get = vi.mocked(api.get);
const bytes = (name: string) => new Blob([name], { type: 'image/png' });
const madeFrom = new Map<string, Blob>();
const letGo: string[] = [];

beforeEach(() => {
  get.mockReset();
  madeFrom.clear();
  letGo.length = 0;
  URL.createObjectURL = vi.fn((blob: Blob) => {
    const url = `blob:logo-${madeFrom.size + 1}`;
    madeFrom.set(url, blob);
    return url;
  });
  URL.revokeObjectURL = vi.fn((url: string) => letGo.push(url));
});

const logo = (props: { source: string | Blob; alt?: string; tile?: boolean }) =>
  mount(OrganizationLogo, { props: { alt: '', ...props } });

describe('an organization’s logo', () => {
  it('asks for its bytes through the api and draws them from an object URL', async () => {
    const answered = bytes('red');
    get.mockResolvedValue({ data: answered });

    const wrapper = logo({ source: '/markets/m1/organization-logo?v=abc', alt: 'Night Market Co' });
    await flushPromises();

    expect(get).toHaveBeenCalledWith('/markets/m1/organization-logo?v=abc', {
      responseType: 'blob',
    });
    const image = wrapper.get('img');
    expect(madeFrom.get(image.attributes('src')!)).toBe(answered);
    expect(image.attributes('alt')).toBe('Night Market Co');
  });

  it('holds its place while the bytes are read', () => {
    get.mockReturnValue(new Promise(() => {}));

    const wrapper = logo({ source: '/a' });

    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.find('[data-testid="organization-logo"]').exists()).toBe(true);
  });

  it('draws nothing, not even its tile, when the logo cannot be read', async () => {
    get.mockRejectedValue(new Error('gone'));

    const wrapper = logo({ source: '/a', tile: true });
    await flushPromises();

    expect(wrapper.find('[data-testid="organization-logo"]').exists()).toBe(false);
    expect(wrapper.text()).toBe('');
  });

  it('draws nothing when the bytes are no picture', async () => {
    get.mockResolvedValue({ data: bytes('not a picture') });
    const wrapper = logo({ source: '/a', tile: true });
    await flushPromises();

    await wrapper.get('img').trigger('error');

    expect(wrapper.find('[data-testid="organization-logo"]').exists()).toBe(false);
  });

  it('lets the old URL go when the logo changes, and the last one when the page goes', async () => {
    get.mockImplementation(async (path: string) => ({ data: bytes(path) }));
    const wrapper = logo({ source: '/a' });
    await flushPromises();

    await wrapper.setProps({ source: '/b' });
    await flushPromises();

    expect(letGo).toEqual(['blob:logo-1']);
    expect(wrapper.get('img').attributes('src')).toBe('blob:logo-2');

    wrapper.unmount();

    expect(letGo).toEqual(['blob:logo-1', 'blob:logo-2']);
  });

  it('draws the next logo after one that could not be read', async () => {
    get.mockRejectedValueOnce(new Error('gone'));
    get.mockResolvedValue({ data: bytes('b') });
    const wrapper = logo({ source: '/a' });
    await flushPromises();

    await wrapper.setProps({ source: '/b' });
    await flushPromises();

    expect(wrapper.find('img').exists()).toBe(true);
  });

  it('draws a file chosen on this computer without asking the server', async () => {
    const chosen = bytes('chosen');

    const wrapper = logo({ source: chosen });
    await flushPromises();

    expect(madeFrom.get(wrapper.get('img').attributes('src')!)).toBe(chosen);
    expect(get).not.toHaveBeenCalled();
  });

  it('stands on a tile only when asked to', () => {
    get.mockReturnValue(new Promise(() => {}));

    expect(logo({ source: '/a', tile: true }).classes()).toContain('organization-logo--tile');
    expect(logo({ source: '/a' }).classes()).not.toContain('organization-logo--tile');
  });
});

const look = (changes: Partial<OrganizationLook> = {}): OrganizationLook => ({
  organizationName: 'Night Market Co',
  colour: '#b3261e',
  logoVersion: null,
  ...changes,
});

const band = (props: Partial<InstanceType<typeof OrganizationBand>['$props']> = {}) =>
  mount(OrganizationBand, {
    props: { look: look(), marketName: 'Spring Fair', logo: null, ...props },
    slots: { default: '<p class="dates">May 2</p>' },
  });

describe('an organization’s band on a vendor’s page', () => {
  it('names the market in the one heading, then the organization, then what the page adds', () => {
    const wrapper = band();

    expect(wrapper.findAll('h1, h2, h3, h4, h5, h6').map((found) => found.text())).toEqual([
      'Spring Fair',
    ]);
    expect(wrapper.text()).toMatch(/Spring Fair\s*Night Market Co\s*May 2/);
  });

  it('wears the colour, with no tile when there is no logo', () => {
    const wrapper = band();

    expect(wrapper.classes()).toContain('organization-band--coloured');
    expect(wrapper.find('[data-testid="organization-logo"]').exists()).toBe(false);
  });

  it('puts the logo on its tile above the name, its words being beside it', async () => {
    get.mockResolvedValue({ data: bytes('red') });

    const wrapper = band({ logo: '/public/markets/spring-fair/logo?v=abc' });
    await flushPromises();

    const tile = wrapper.get('[data-testid="organization-logo"]');
    expect(tile.classes()).toContain('organization-logo--tile');
    expect(tile.get('img').attributes('alt')).toBe('');
    expect(wrapper.element.firstElementChild).toBe(tile.element);
  });

  it('is white, with the logo and the organization’s name, when there is a logo alone', () => {
    get.mockReturnValue(new Promise(() => {}));

    const wrapper = band({ look: look({ colour: null }), logo: '/a' });

    expect(wrapper.classes()).toContain('organization-band--white');
    expect(wrapper.classes()).not.toContain('organization-band--coloured');
    expect(wrapper.text()).toContain('Night Market Co');
    expect(wrapper.find('[data-testid="organization-logo"]').exists()).toBe(true);
  });

  it.each([
    ['nothing is read yet', null],
    ['the organization has neither a colour nor a logo', look({ colour: null })],
  ])('is the market’s name alone when %s', (_why, served) => {
    const wrapper = band({ look: served });

    expect(wrapper.classes()).toEqual(['organization-band']);
    expect(wrapper.text()).toMatch(/^Spring Fair\s*May 2$/);
  });

  it('keeps the names and the colour when the logo cannot be read', async () => {
    get.mockRejectedValue(new Error('gone'));

    const wrapper = band({ logo: '/a' });
    await flushPromises();

    expect(wrapper.find('[data-testid="organization-logo"]').exists()).toBe(false);
    expect(wrapper.classes()).toContain('organization-band--coloured');
    expect(wrapper.text()).toContain('Night Market Co');
  });

  it('is the lower band when asked to be', () => {
    expect(band({ lower: true }).classes()).toContain('organization-band--lower');
    expect(band().classes()).not.toContain('organization-band--lower');
  });

  it('can name the market in a paragraph, where the page has its heading already', () => {
    const wrapper = band({ nameTag: 'p' });

    expect(wrapper.find('h1').exists()).toBe(false);
    expect(wrapper.get('.organization-band__name').element.tagName).toBe('P');
  });
});
