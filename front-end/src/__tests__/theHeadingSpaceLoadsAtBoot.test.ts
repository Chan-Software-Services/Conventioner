// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadTheHeadingSpace } from '@/utils/headingSpace';
import { fontFaceRules, rangeAdmits } from './helpers/fontFiles';

const SPACE = 0x20;
const EVERY_CHARACTER = 'U+0-10FFFF';

interface DeclaredFace {
  family: string;
  unicodeRange: string;
  load: ReturnType<typeof vi.fn>;
}

function declaredFaces(quote: string = ''): DeclaredFace[] {
  const css = readFileSync(join(process.cwd(), 'src/assets/main.css'), 'utf8');
  return fontFaceRules(css).map((rule) => ({
    family: `${quote}${rule.family}${quote}`,
    unicodeRange: rule.unicodeRange ?? EVERY_CHARACTER,
    load: vi.fn().mockResolvedValue(undefined),
  }));
}

function withFonts(fonts: unknown): void {
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
}

function loaded(faces: DeclaredFace[]): DeclaredFace[] {
  return faces.filter((face) => face.load.mock.calls.length > 0);
}

afterEach(() => {
  Reflect.deleteProperty(document, 'fonts');
  vi.restoreAllMocks();
});

describe('the heading space loads at boot', () => {
  it('loads the one face the style sheet keeps for a space, and no other file', async () => {
    const faces = declaredFaces();
    withFonts(new Set(faces));
    await loadTheHeadingSpace();
    const asked = loaded(faces);
    expect(asked).toHaveLength(1);
    expect(asked[0].load).toHaveBeenCalledTimes(1);
    expect(rangeAdmits(asked[0].unicodeRange, SPACE)).toBe(true);
    expect(asked[0].unicodeRange).not.toBe(EVERY_CHARACTER);
  });

  it('finds that face where an engine reads the family back in quotes', async () => {
    const faces = declaredFaces('"');
    withFonts(new Set(faces));
    await loadTheHeadingSpace();
    expect(loaded(faces)).toHaveLength(1);
  });

  it('finds that face where an engine reads the range back in its short spelling', async () => {
    const faces = declaredFaces().map((face) => ({
      ...face,
      unicodeRange: face.unicodeRange.replace(/U\+0+(?=[0-9A-F])/gi, 'u+'),
    }));
    withFonts(new Set(faces));
    await loadTheHeadingSpace();
    expect(loaded(faces)).toHaveLength(1);
  });

  it('does nothing where the document keeps no fonts', async () => {
    withFonts(undefined);
    await expect(loadTheHeadingSpace()).resolves.toBeUndefined();
  });

  it('carries on when the face does not load', async () => {
    const faces = declaredFaces();
    for (const face of faces) {
      face.load.mockRejectedValue(new Error('the font file answered 404'));
    }
    withFonts(new Set(faces));
    await expect(loadTheHeadingSpace()).resolves.toBeUndefined();
    expect(loaded(faces)).toHaveLength(1);
  });

  it('is called once as the app boots', async () => {
    const load = vi.fn(() => new Promise<void>(() => {}));
    vi.resetModules();
    vi.doMock('@/App.vue', () => ({ default: { render: () => 'the app is mounted' } }));
    vi.doMock('@/router', () => ({ default: { install: vi.fn() } }));
    vi.doMock('@/utils/routerReady', () => ({ routerSettled: () => Promise.resolve() }));
    vi.doMock('@/utils/headingSpace', () => ({ loadTheHeadingSpace: load }));
    vi.doMock('@/utils/sessionEnded', () => ({ installSessionEnded: vi.fn() }));
    vi.doMock('@/stores/market', () => ({ installMarketChanged: vi.fn() }));
    vi.doMock('@/utils/pageFailed', () => ({ PAGE_FAILED: Symbol(), watchPageFailed: vi.fn() }));
    vi.doMock('@/utils/errorTracking', () => ({
      installErrorTracking: vi.fn(),
      loadErrorTrackingAfterFirstPaint: vi.fn(),
    }));
    document.body.innerHTML = '<div id="app"></div>';

    await import('@/main');

    await vi.waitFor(() =>
      expect(document.querySelector('#app')?.textContent).toBe('the app is mounted'),
    );
    expect(load).toHaveBeenCalledTimes(1);
  });
});
