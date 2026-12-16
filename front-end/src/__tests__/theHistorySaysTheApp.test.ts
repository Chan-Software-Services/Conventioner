/**
 * An entry a connected app made for its organizer (T847) names the app after the person: "<person>,
 * through <app>". An entry made in the app reads as it always has.
 */
import { describe, expect, it } from 'vitest';
import { entryParts, type MarketHistoryEntry, type MarketHistoryPart } from '@/utils/marketHistory';

function entry(overrides: Partial<MarketHistoryEntry>): MarketHistoryEntry {
  return {
    id: 'e1',
    actor: 'dana@ember.test',
    at: '2026-11-01T10:00:00+00:00',
    action: 'change-setup',
    kind: 'renamed',
    vendors: [],
    subject: {},
    detail: { before: { name: 'Spring Fair' }, after: { name: 'Autumn Fair' } },
    ...overrides,
  };
}

function said(parts: MarketHistoryPart[]): string {
  return parts.map((part) => (part.kind === 'text' ? part.text : part.name || part.email)).join('');
}

const VIA = { app: 'Claude', connection: 'connection-1' };

describe('the history says the app that made a change', () => {
  it('reads an entry made through an app as "<person>, through <app>"', () => {
    const through = said(entryParts(entry({ via: VIA })));

    expect(through.startsWith('dana@ember.test, through Claude')).toBe(true);
  });

  it('reads the same words after the person as an entry made in the app does', () => {
    const inTheApp = said(entryParts(entry({})));
    const through = said(entryParts(entry({ via: VIA })));

    expect(through.replace(', through Claude, ', ' ')).toBe(inTheApp);
  });

  it('reads an entry with no via as it always has', () => {
    expect(said(entryParts(entry({})))).not.toContain('through');
    expect(said(entryParts(entry({ via: null })))).not.toContain('through');
  });

  it('names the app on an entry no reader has words for, and on one with no person', () => {
    const unknown = entry({ action: 'a-row-nobody-words', kind: null, via: VIA });

    expect(said(entryParts(unknown))).toContain('dana@ember.test, through Claude');
    expect(said(entryParts({ ...unknown, actor: null }))).toContain('Someone, through Claude');
  });
});
