import { describe, expect, it } from 'vitest';
import { requestCounts, requestRows } from '@/utils/marketRequests';
import type { VendorNoteEntry } from '@/utils/vendorNotes';

/** One vendor's entry as the server serves it, a request or none. */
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

const NAMES = {
  'zed@example.com': 'Zed Pottery',
  'amy@example.com': 'Amy Candles',
  'mia@example.com': 'Mia Soaps',
};

describe("a market's requests", () => {
  it('lists only vendors who asked for something', () => {
    const rows = requestRows(
      {
        'amy@example.com': entry({ request: 'An outlet' }),
        'mia@example.com': entry({ note: 'Knows the door' }),
        'zed@example.com': entry({ fromSheet: 'late' }),
      },
      NAMES,
    );
    expect(rows.map((row) => row.email)).toEqual(['amy@example.com']);
  });

  it('puts the outstanding first, each group by the vendor name', () => {
    const rows = requestRows(
      {
        'amy@example.com': entry({
          request: 'A chair',
          requestHandledAt: '2026-12-01T10:00:00Z',
          requestHandledBy: 'org@example.com',
        }),
        'zed@example.com': entry({ request: 'A table by the door' }),
        'mia@example.com': entry({ request: 'An outlet' }),
      },
      NAMES,
    );
    expect(rows.map((row) => [row.email, row.handled])).toEqual([
      ['mia@example.com', false],
      ['zed@example.com', false],
      ['amy@example.com', true],
    ]);
  });

  it('carries the note and who handled it', () => {
    const [row] = requestRows(
      {
        'amy@example.com': entry({
          request: 'A chair',
          note: 'Chair set aside',
          noteEditedBy: 'org@example.com',
          noteEditedAt: '2026-12-01T09:00:00Z',
          requestHandledAt: '2026-12-01T10:00:00Z',
          requestHandledBy: 'door@example.com',
        }),
      },
      NAMES,
    );
    expect(row).toMatchObject({
      email: 'amy@example.com',
      request: 'A chair',
      note: 'Chair set aside',
      handled: true,
      handledBy: 'door@example.com',
    });
  });

  it('names a vendor with no name by their address, and keeps ties in address order', () => {
    const rows = requestRows(
      {
        'b@example.com': entry({ request: 'x' }),
        'a@example.com': entry({ request: 'y' }),
      },
      {},
    );
    expect(rows.map((row) => row.email)).toEqual(['a@example.com', 'b@example.com']);
  });

  it('counts the outstanding and the handled', () => {
    const rows = requestRows(
      {
        'amy@example.com': entry({ request: 'A', requestHandledAt: '2026-12-01T10:00:00Z' }),
        'zed@example.com': entry({ request: 'B' }),
        'mia@example.com': entry({ request: 'C' }),
      },
      NAMES,
    );
    expect(requestCounts(rows)).toEqual({ outstanding: 2, handled: 1, all: 3 });
  });
});
