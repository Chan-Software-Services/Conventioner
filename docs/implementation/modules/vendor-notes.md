---
layer: implementation
kind: module
describes:
  - back-end/app.py#get_vendor_notes
  - back-end/app.py#mark_vendor_request_handled
  - back-end/app.py#save_vendor_note
  - back-end/vendor_notes.py
  - front-end/src/components/VendorNotes.vue
  - front-end/src/utils/retryFocus.ts
  - front-end/src/utils/vendorNotes.ts
sources:
  - wayfinding/what-to-show-and-when/03
  - E31/F04
  - E31/F04/S03
---

# Vendor notes

[`back-end/vendor_notes.py`](../../../back-end/vendor_notes.py) is the single owner of the `vendor_notes` collection: the organizer's side of [vendor notes](../../business/rules/vendor-notes.md).
One document per vendor per market holds the organizer's note (`note`, `note_edited_by`, `note_edited_at`), the "From your sheet" line (`from_sheet`), and the mark that the vendor's request was handled (`request_handled_at`, `request_handled_by`).
The vendor's request itself is not here: it is their answer on the application, `essential_request` ([essential fields](essential-fields.md)).

## Its interface

| Function                                                     | What it does                                                                                                                    |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `write_note(market_id, vendor_email, text, by)`              | replaces the organizer's note, stamping who and when, and returns the note as it was and as it is                               |
| `mark_request_handled(market_id, vendor_email, handled, by)` | sets the mark, or clears it, and returns whether it was set                                                                     |
| `replace_sheet_notes(market_id, by_vendor)`                  | the import's write: every vendor's "From your sheet" line replaced, and a vendor the file no longer has a line for loses theirs |
| `notes_for_market(market_id)`                                | every vendor's entry on one market, by lowercased address, camelCased for the wire                                              |
| `delete_for_market(market_id)`                               | the market's notes, taken with the market ([market deletion](market-deletion.md))                                               |

`write_note` refuses a note past 10,000 characters, 400, before it writes.

Three routes in [`back-end/app.py`](../../../back-end/app.py) serve it: `GET /markets/:id/vendor-notes` (VIEWER), `PUT /markets/:id/vendor-notes/:email` with `{note}` and `PUT .../request-handled` with `{handled}` (both EDITOR, through the change loader, so an archived market refuses them).
The read joins each vendor's request in from their application, so the screens get both kinds by address, each under its own key.

On the front end, [`front-end/src/utils/vendorNotes.ts`](../../../front-end/src/utils/vendorNotes.ts) reads a market's notes as a page opens on it and re-reads after every write, never patching, as every market write does.
The read is one keyed read ([reads keyed by market](market-store.md#reads-keyed-by-market)), so a page moved to another market drops the last market's notes in the same tick, and an answer for the market left never lands on this market's rows, where a vendor who sells at both would carry the other market's note (T421).
[`front-end/src/components/VendorNotes.vue`](../../../front-end/src/components/VendorNotes.vue) is the one disclosure every page draws, its summary marked when anything is inside and at least `--target-min` each way, a thumb's 44px on a phone, since "Notes" alone is narrower.
It is drawn for a vendor with anything noted, and for one with nothing noted to whoever may write notes, who needs the box; the door's roster gives it `onlyWhenNoted`, which leaves the second out, so a long roster carries no empty disclosure on each row.
The review card turns its request off (`showRequest`), since the card shows the request among the answers already.
Its labels take `--mm-text-muted-on-beige`, the muted ink that holds AA on the review card's beige as well as on white.

## Sharp edges

**The vendor never sees any of it, so it is a collection of its own.**
Applicant endpoints return the application, and a field on it would leak by being forgotten in a strip; a collection no applicant endpoint reads cannot (`test_no_applicant_endpoint_reads_the_notes`).

**Stored as `applications` and `attendance` are**: snake_case, the market's `market_id`, and the vendor's address lowercased, keyed by the two together ([lookup indexes](../data/lookup-indexes.md)); every reader and writer goes through this module.

**The import's line never touches the note.**
`csv_import.py` maps an organizer's own column to the `sheet_note` target, "From your sheet (your own notes)", and after the rows are written calls `replace_sheet_notes` with each imported vendor's latest line ([the CSV import](csv-import.md)).

**A page that cannot read the notes still does its job, and offers no box to write one.**
Notes are beside a page's work, never its subject, so a failed first read shows the page without them, and a failed re-read keeps the notes last read.
`useVendorNotes` says whether the notes have been read: its `unread` is `null` once a read has landed, and until then says the read is still out (`waiting`) or failed, with the failure's sentence.
A box opened before then would open empty and be saved over a note nobody was shown, so to someone who may write notes `VendorNotes.vue` and [`FollowUpDialog.vue`](../../../front-end/src/components/application/FollowUpDialog.vue) put "Loading…" in the box's place, or the sentence with "Try again" ([`ReadFailed.vue`](../../../front-end/src/components/ReadFailed.vue)), which reads the notes again.
"Try again" leaves with the read, so focus waits on the notes' own part of the page, which takes no typing, and goes to the box once it stands, or to the new "Try again" when the read fails again ([`front-end/src/utils/retryFocus.ts`](../../../front-end/src/utils/retryFocus.ts), the one rule both use).
A reviewer who has pressed a key, put focus elsewhere or moved to another vendor since is left where they are, so a word being typed or a card key never lands in the box.
A row that shows its notes only once there are some (`onlyWhenNoted`, the door's roster) shows nothing until they are read.
A failed re-read says nothing: the box stays, on the note last read.
Words typed and not saved are the vendor's they were typed for: when the block is shown another vendor, as One by one does from card to card, the box opens on that vendor's note.
So is the line of a save that failed, "The note did not save.": it is kept with the vendor and the market the save was for, so the block shown another vendor does not draw it, whether the save failed before the move or after it, and draws it again when it is back on that vendor, unless the block has started another save since, for any vendor.
`front-end/src/__tests__/anUnreadNoteIsNeverWrittenOver.test.ts` pins each of these.

`back-end/tests/test_vendor_notes.py` pins the writes, the roles, the archive and the deletion; `front-end/e2e/vendor-notes.spec.ts` walks a request and a note from Vendors to the door, where it is handled.

**A note that changes, and a handled mark that changes, record into [the market's history](../data/history.md)** (`note`, `request_handled`) with the value each replaced, which `write_note` and `mark_request_handled` return; an import's sheet lines record nothing of their own, as part of the import's one entry.

## Why

- [Vendor notes](../../business/rules/vendor-notes.md): two kinds kept apart, the organizer's never shown to the vendor.

The glossary concept it serves: [Application](../../business/concepts/application.md).
