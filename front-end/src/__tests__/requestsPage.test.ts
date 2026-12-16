import { describe, expect, it } from 'vitest';
import { requestsOf, requestsShown } from '@/utils/requestsPage';
import type { VendorNoteEntry } from '@/utils/vendorNotes';

/**
 * A market's requests as the Requests page lists them (T874): every vendor whose application
 * answered "Anything else you need from us?", the ones still to handle first, each beside the
 * organizer's note on them and who handled it.
 */
function entry(over: Partial<VendorNoteEntry> = {}): VendorNoteEntry {
  return {
    request: '',
    note: '',
    noteEditedBy: null,
    noteEditedAt: null,
    fromSheet: null,
    requestHandledAt: null,
    requestHandledBy: null,
    ...over,
  };
}

const NAMES = { 'ana@example.com': 'Ana Birch', 'bo@example.com': 'Bo Cedar' };

describe('the requests of a market', () => {
  it('lists only vendors who asked for something', () => {
    const { outstanding, handled } = requestsOf(
      {
        'ana@example.com': entry({ request: 'A chair' }),
        'bo@example.com': entry({ note: 'Knows the venue' }),
        'cy@example.com': entry({ fromSheet: 'Regular' }),
      },
      NAMES,
    );
    expect(outstanding.map((r) => r.email)).toEqual(['ana@example.com']);
    expect(handled).toEqual([]);
  });

  it('puts the unhandled first and the handled after, the newest handled first', () => {
    const { outstanding, handled } = requestsOf(
      {
        'bo@example.com': entry({
          request: 'Power',
          requestHandledAt: '2026-11-02T10:00:00+00:00',
        }),
        'ana@example.com': entry({ request: 'A chair' }),
        'cy@example.com': entry({
          request: 'Shade',
          requestHandledAt: '2026-11-03T10:00:00+00:00',
        }),
        'di@example.com': entry({ request: 'A ramp' }),
      },
      NAMES,
    );
    // Outstanding by the name they are called by, the address for a vendor with none.
    expect(outstanding.map((r) => r.email)).toEqual(['ana@example.com', 'di@example.com']);
    expect(handled.map((r) => r.email)).toEqual(['cy@example.com', 'bo@example.com']);
  });

  it('carries the note, who handled it and when', () => {
    const { handled } = requestsOf(
      {
        'ana@example.com': entry({
          request: 'A chair',
          note: 'Chair by the door',
          noteEditedBy: 'org@example.com',
          noteEditedAt: '2026-11-01T09:00:00+00:00',
          requestHandledAt: '2026-11-02T10:00:00+00:00',
          requestHandledBy: 'org@example.com',
        }),
      },
      NAMES,
    );
    expect(handled[0]).toMatchObject({
      email: 'ana@example.com',
      request: 'A chair',
      note: 'Chair by the door',
      noteEditedBy: 'org@example.com',
      handledAt: '2026-11-02T10:00:00+00:00',
      handledBy: 'org@example.com',
    });
  });

  it('is nothing with no notes at all', () => {
    expect(requestsOf({}, NAMES)).toEqual({ outstanding: [], handled: [] });
  });
});

describe('the requests a search leaves', () => {
  const all = requestsOf(
    {
      'ana@example.com': entry({ request: 'A chair, please', note: 'Set aside' }),
      'bo@example.com': entry({ request: 'Near the power' }),
    },
    NAMES,
  );

  it('keeps every request for no words', () => {
    expect(requestsShown(all.outstanding, '  ', NAMES, {})).toHaveLength(2);
  });

  it('finds by the vendor, the request or the note', () => {
    const found = (words: string) =>
      requestsShown(all.outstanding, words, NAMES, {}).map((r) => r.email);
    expect(found('birch')).toEqual(['ana@example.com']);
    expect(found('bo@')).toEqual(['bo@example.com']);
    expect(found('POWER')).toEqual(['bo@example.com']);
    expect(found('aside')).toEqual(['ana@example.com']);
    expect(found('nothing like it')).toEqual([]);
  });
});
