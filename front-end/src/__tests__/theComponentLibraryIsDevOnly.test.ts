import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitsAPhone } from '@/utils/fitsAPhone';
import { loadedRoute } from './support/loadedRoute';

async function freshRouter() {
  vi.resetModules();
  return (await import('@/router')).default;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('in a development build', () => {
  it.each(['/dev/components', '/dev/components/primitives'])(
    '%s is a library page, public and fitting a phone',
    async (path) => {
      const route = loadedRoute(await freshRouter(), path);
      expect(route.name).toMatch(/^component-library/);
      expect(route.matched.every((record) => record.meta.public === true)).toBe(true);
      expect(fitsAPhone(route)).toBe(true);
    },
  );
});

describe('in a production build', () => {
  it.each(['/dev/components', '/dev/components/primitives'])('%s is no page', async (path) => {
    vi.stubEnv('DEV', false);
    expect((await freshRouter()).resolve(path).name).toBe('not-found');
  });
});
