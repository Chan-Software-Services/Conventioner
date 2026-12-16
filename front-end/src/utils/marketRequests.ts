/**
 * The Requests page's list: every vendor's request on a market, outstanding first.
 *
 * A request is the vendor's answer to "Anything else you need from us?"; the server joins it into
 * `GET /markets/:id/vendor-notes` beside the organizer's note and the mark that it was handled
 * (`utils/vendorNotes.ts`), so the page reads one place and lists each vendor who asked.
 */
import { vendorHeadline, type VendorNames } from '@/utils/vendorIdentity';
import { requestOutstanding, type VendorNoteEntry } from '@/utils/vendorNotes';

export interface RequestRow {
  /** The vendor's address, lowercased, as the notes are keyed. */
  email: string;
  request: string;
  note: string;
  noteEditedBy: string | null;
  noteEditedAt: string | null;
  handled: boolean;
  handledAt: string | null;
  handledBy: string | null;
}

/**
 * Every vendor with a request, the ones still outstanding first and each group by the name the
 * vendors are known by (their address where they have none), so a reload reads in the same order.
 */
export function requestRows(
  notes: Readonly<Record<string, VendorNoteEntry>>,
  names: VendorNames,
): RequestRow[] {
  return Object.entries(notes)
    .filter(([, entry]) => !!entry.request)
    .map(([email, entry]) => ({
      email,
      request: entry.request,
      note: entry.note,
      noteEditedBy: entry.noteEditedBy,
      noteEditedAt: entry.noteEditedAt,
      handled: !requestOutstanding(entry),
      handledAt: entry.requestHandledAt,
      handledBy: entry.requestHandledBy,
    }))
    .sort(
      (a, b) =>
        Number(a.handled) - Number(b.handled) ||
        vendorHeadline(a.email, names).localeCompare(vendorHeadline(b.email, names)) ||
        a.email.localeCompare(b.email),
    );
}

/** How many requests wait, and how many are handled. */
export function requestCounts(rows: readonly RequestRow[]): {
  outstanding: number;
  handled: number;
  all: number;
} {
  const handled = rows.filter((row) => row.handled).length;
  return { outstanding: rows.length - handled, handled, all: rows.length };
}
