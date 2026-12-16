/**
 * What the Requests page lists (T874): every vendor's answer to "Anything else you need from us?",
 * read from the market's vendor notes (`useVendorNotes`), the ones still to handle first.
 *
 * A request is the vendor's own words; the organizer's note on the vendor and the mark that it was
 * handled sit beside it, never in it ([vendor notes](../../../docs/business/rules/vendor-notes.md)).
 * A vendor with a note and no request is not listed: the page is about what was asked.
 */
import { vendorHeadline, vendorMatches, type VendorNames } from '@/utils/vendorIdentity';
import { requestOutstanding, type VendorNoteEntry } from '@/utils/vendorNotes';

/** One vendor's request, with what the organizer has on it. */
export interface MarketRequest {
  /** The vendor's address, lowercased, as the notes key them. */
  email: string;
  request: string;
  note: string;
  noteEditedBy: string | null;
  noteEditedAt: string | null;
  handledAt: string | null;
  handledBy: string | null;
}

export interface MarketRequests {
  /** Still to handle, by the name each is called by. */
  outstanding: MarketRequest[];
  /** Handled, the latest first. */
  handled: MarketRequest[];
}

/** The market's requests, from its notes by address, split into what is still to do and what is done. */
export function requestsOf(
  notes: Readonly<Record<string, VendorNoteEntry>>,
  names: VendorNames,
): MarketRequests {
  const asked: MarketRequest[] = Object.entries(notes)
    .filter(([, entry]) => !!entry.request.trim())
    .map(([email, entry]) => ({
      email,
      request: entry.request,
      note: entry.note,
      noteEditedBy: entry.noteEditedBy,
      noteEditedAt: entry.noteEditedAt,
      handledAt: entry.requestHandledAt,
      handledBy: entry.requestHandledBy,
    }));
  const label = (r: MarketRequest) => vendorHeadline(r.email, names).toLowerCase();
  const byVendor = (a: MarketRequest, b: MarketRequest) => label(a).localeCompare(label(b));
  const outstanding = asked.filter((r) => requestOutstanding(notes[r.email])).sort(byVendor);
  const handled = asked
    .filter((r) => !requestOutstanding(notes[r.email]))
    .sort(
      (a, b) => Date.parse(b.handledAt ?? '') - Date.parse(a.handledAt ?? '') || byVendor(a, b),
    );
  return { outstanding, handled };
}

/** The requests the words find: by the vendor (name or address), the request or the note. */
export function requestsShown(
  requests: readonly MarketRequest[],
  words: string,
  names: VendorNames,
  legalNames: VendorNames,
): MarketRequest[] {
  const needle = words.trim().toLowerCase();
  if (!needle) return [...requests];
  return requests.filter(
    (r) =>
      vendorMatches(needle, r.email, names, legalNames) ||
      r.request.toLowerCase().includes(needle) ||
      r.note.toLowerCase().includes(needle),
  );
}
