// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { createMemoryHistory, createRouter, type Router } from 'vue-router';
import { OFFLINE_MESSAGE } from '@/utils/api';
import { PAGE_NOT_OPENED_MESSAGE, openAfresh, watchPageFailed } from '@/utils/pageFailed';

const Page = { template: '<div />' };
let fetchable = false;

let router: Router;

beforeEach(async () => {
  fetchable = false;
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/markets', component: Page },
      {
        path: '/organizations',
        component: () =>
          fetchable
            ? Promise.resolve(Page)
            : Promise.reject(new TypeError('Failed to fetch dynamically imported module')),
      },
      {
        path: '/:anything(.*)*',
        component: () =>
          Promise.reject(new TypeError('Failed to fetch dynamically imported module')),
      },
    ],
  });
  await router.push('/markets');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a page that could not be opened', () => {
  it('says so, and where it was going', async () => {
    const failed = watchPageFailed(router);

    await router.push('/organizations').catch(() => {});
    await flushPromises();

    expect(router.currentRoute.value.path).toBe('/markets');
    expect(failed.value).toEqual({ to: '/organizations', message: PAGE_NOT_OPENED_MESSAGE });
  });

  it('says the connection when the browser is offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const failed = watchPageFailed(router);

    await router.push('/organizations').catch(() => {});
    await flushPromises();

    expect(failed.value?.message).toBe(OFFLINE_MESSAGE);
  });

  it('says nothing once a page opens', async () => {
    const failed = watchPageFailed(router);
    await router.push('/organizations').catch(() => {});
    await flushPromises();

    fetchable = true;
    await router.push('/organizations');

    expect(failed.value).toBeNull();
  });
});

describe('Try again', () => {
  const browser = () => ({ assign: vi.fn(), reload: vi.fn() });

  it('loads the page the navigation was going to', async () => {
    const failed = watchPageFailed(router);
    await router.push('/organizations?tab=people').catch(() => {});
    await flushPromises();
    const location = browser();

    openAfresh(failed.value!.to, location);

    expect(location.assign).toHaveBeenCalledWith('/organizations?tab=people');
  });

  it.each(['//evil.example/x', '/\\evil.example/x'])(
    'never leaves this app for %s',
    async (address) => {
      const failed = watchPageFailed(router);
      await router.push(address).catch(() => {});
      await flushPromises();
      expect(failed.value).not.toBeNull();
      const location = browser();

      openAfresh(failed.value!.to, location);

      expect(location.assign).not.toHaveBeenCalled();
      expect(location.reload).toHaveBeenCalled();
    },
  );
});
