---
layer: implementation
kind: module
describes:
  - back-end/app.py#get_vendor_notes
  - back-end/app.py#mark_vendor_request_handled
  - back-end/app.py#save_vendor_note
  - back-end/vendor_notes.py
  - front-end/src/components/NewerNote.vue
  - front-end/src/components/VendorNotes.vue
  - front-end/src/utils/api.ts#isNoteChanged
  - front-end/src/utils/noteDraft.ts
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

| Function                                                          | What it does                                                                                                                         |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `write_note(market_id, vendor_email, text, by, edited_from=None)` | replaces the organizer's note where it still reads `edited_from`, stamping who and when, and returns the note as it was and as it is |
| `mark_request_handled(market_id, vendor_email, handled, by)`      | sets the mark, or clears it, and returns whether it was set                                                                          |
| `replace_sheet_notes(market_id, by_vendor)`                       | the import's write: every vendor's "From your sheet" line replaced, and a vendor the file no longer has a line for loses theirs      |
| `notes_for_market(market_id)`                                     | every vendor's entry on one market, by lowercased address, camelCased for the wire                                                   |
| `delete_for_market(market_id)`                                    | the market's notes, taken with the market ([market deletion](market-deletion.md))                                                    |

`write_note` refuses a note past 10,000 characters, 400, before it writes.

Three routes in [`back-end/app.py`](../../../back-end/app.py) serve it: `GET /markets/:id/vendor-notes` (VIEWER), `PUT /markets/:id/vendor-notes/:email` with `{note, editedFrom}` and `PUT .../request-handled` with `{handled}` (both EDITOR, through the change loader, so an archived market refuses them).
The read joins each vendor's request in from their application, so the screens get both kinds by address, each under its own key.

## A save names the note it was edited from

`editedFrom` is the note's text as the read served it, `""` for a vendor with none.
The write is one `find_one_and_update` filtered on the stored note still reading that text, so the server judges and writes in one step and a save never replaces a note other than the one it names ([ADR 0024](../../adr/0024-a-market-write-holds-what-it-read.md)).
An empty or missing `editedFrom` matches a note that is missing, null or empty.

A write whose filter matches nothing reads the record once:

- where the stored note already reads the words sent, trimmed, the save answers 200 and writes and records nothing, so a save sent again after its answer was lost does not refuse itself;
- otherwise it is refused, `NoteChanged`, 409 with `code: "note_changed"` and "This note changed while you were writing, so yours was not saved.";
- a request with no `editedFrom` at all, or null, comes from a page loaded before the app named it, so its refusal reads "This page is older than the app, so your note was not saved. Copy your words, then reload the page.", under the same code.

An `editedFrom` that is neither text nor null answers 400, "editedFrom must be text".

The text itself is what is named, not a time or a counter: it needs no new field, no migration and no index, a record written by any earlier release is judged as it stands, and two saves of the same words are no conflict.

On the front end, [`front-end/src/utils/vendorNotes.ts`](../../../front-end/src/utils/vendorNotes.ts) reads a market's notes as a page opens on it and re-reads after every write, never patching, as every market write does.
The read is one keyed read ([reads keyed by market](market-store.md#reads-keyed-by-market)), so a page moved to another market drops the last market's notes in the same tick, and an answer for the market left never lands on this market's rows, where a vendor who sells at both would carry the other market's note (T421).
[`front-end/src/components/VendorNotes.vue`](../../../front-end/src/components/VendorNotes.vue) is the one disclosure every page draws, its summary marked when anything is inside and at least `--target-min` each way, a thumb's 44px on a phone, since "Notes" alone is narrower.
It is drawn for a vendor with anything noted, and for one with nothing noted to whoever may write notes, who needs the box; the door's roster gives it `onlyWhenNoted`, which leaves the second out, so a long roster carries no empty disclosure on each row.
The review card turns its request off (`showRequest`), since the card shows the request among the answers already.
Its labels take `--mm-text-muted-on-beige`, the muted ink that holds AA on the review card's beige as well as on white.

## The words being written

`useVendorNotes` holds what is being written by vendor, not in the block on screen, for as long as the page that uses it stands, and hands a block its vendor's `writing(email)`: the words, the newer note if one stands, the refusal, whether a save is out, and `type`, `save`, `keep`, `take` and `drop`.
A box calls `type` from its `input` event and binds the words with `:value`, never `v-model`, which holds back the words an input method is composing: the draft would then start late, naming a note read meanwhile as the one edited from.
So words typed under a row at the door are there after a search hides the row and is cleared, and words on a card that a hand-out replaced are there when One by one comes back to it.
A page moved to another market drops them all, and a save answering after the move changes nothing.
The drawer over Attendance reads the notes apart from the rows under it, so each holds its own words: a save in the drawer reaches the rows' unsaved words as a newer note.
The follow-up dialog's box ([needs follow-up](../../business/rules/needs-follow-up.md), [the review](../../business/flows/review.md#i1-work-through-the-queue)) is the same vendor's words, handed to it as `writing`, so what is typed in either place is in both, and closing the dialog drops nothing.
"Mark for follow-up" calls `save()` first, for someone who may write notes, and marks nothing when it answers false (`markFollowUp` in [`front-end/src/utils/verdictActions.ts`](../../../front-end/src/utils/verdictActions.ts)).

What happens to a vendor's words is one pure function, `noteStep` in [`front-end/src/utils/noteDraft.ts`](../../../front-end/src/utils/noteDraft.ts).
Each vendor holds the words and the note they were edited from, or nothing while the box only shows the stored note:

- a read with nothing typed: the box follows the note read;
- a read that brings the words in the box, or the note edited from: there is no newer note, and the words stay as typed, a space or new line at their end included;
- a read that differs from the words only by the space around them: that note is the one edited from, since the server trims what it stores;
- any other note read over unsaved words stands as the newer note, the words kept;
- a save that landed: the words sent, trimmed, are the note edited from, so the next save is not refused though the re-read fails;
- "Keep my words" takes the newer note as the one edited from, and "Use theirs" drops the words for it.

`save()` answers true at once with nothing unsaved, false while a newer note stands, and the save already out when there is one.
It answers as soon as the server does, never waiting for a re-read.
After a save that landed, and after a `note_changed` refusal (`isNoteChanged` in [`front-end/src/utils/api.ts`](../../../front-end/src/utils/api.ts)), the notes are read again and `options.changed` is called, by which the drawer tells the screen under it.
A save unanswered after 15 seconds fails, the words kept.

A block opens itself when its vendor has unsaved words or a newer note it did not have before, and never closes itself.
Words changed in the follow-up dialog are ones it did not have, so a block shut over unsaved words opens again for them.
A row that shows its notes only once there are some (`onlyWhenNoted`) keeps its block after a choice, though the note is now empty, so nothing is removed from under the person's hands.

## Leaving words not saved

`useVendorNotes` registers a [leave guard](../conventions/unsaved-work-asks-before-it-is-dropped.md) for the words it holds and returns `mayLeave(email?)`.
At the door the rows and the drawer over them hold their own words, so each has its guard.
It first waits for a save that is out, then asks about each vendor whose words are not saved, or the one named, one after another, and answers false at the first "Stay".
The words "Drop it" gave up are dropped only as the act or the move goes ahead, so a "Stay" at any question, a sibling guard's included, loses none.
Signing out asks the same questions first, and a session that ends by itself names each vendor whose words were not saved on the sign-in page, by the name `options.nameFor` gives, else the address ([signing out, and a session that ends](../conventions/unsaved-work-asks-before-it-is-dropped.md#signing-out-and-a-session-that-ends)).

The question is "Your note on <name> is not saved", "Going on without saving drops the words you typed.", with "Stay", "Drop it" and "Save it".
`options.nameFor` gives the name the page calls the vendor, "" for one with none, which reads as their address, and null for a vendor the page no longer has, whose question says so and shows the words.
The words are shown too wherever the vendor's box is not on the screen: a block holds its box (`writing(email).holdBox`) while the textarea is mounted, and says whether it is open.
While a newer note stands there is no "Save it", and, for a vendor still on the page, the sentence says who changed the note and "Stay to choose which words to keep.".

What counts as leaving is each screen's:

- [the drawer](../../business/flows/vendor-drawer.md), `options.leaves`: a move that takes `?vendor=` off its vendor, by its close, the scrim, Escape, Back or a vendor named in History; a tab of the drawer is none;
- One by one, `options.leaves`: a move to the All view; and its own acts, which are no move, ask through `mayLeave` first and are carried out only when it answers true with the same card still up (`overWords` in [`ApplicationMonitor.vue`](../../../front-end/src/components/application/ApplicationMonitor.vue));
- [Attendance](../../business/flows/market-day-door.md): only leaving the page, since a search, a filter, the date, the map and the roster's re-read keep the words.

## A newer note

[`front-end/src/components/NewerNote.vue`](../../../front-end/src/components/NewerNote.vue) is drawn above the box, in the notes block and in the follow-up dialog, while a newer note stands: who changed it ("You changed this note somewhere else while you were writing." for the person's own address), the note or "The note is now empty.", when it was edited, "Keep my words" and "Use theirs", and "Saving waits until you choose.", which describes the held button, "Save note" or the dialog's "Mark for follow-up".
Its look is the review card's `.changed-since` band.
A visually hidden status line stands beside the box before any newer note and only changes its words, so a screen reader hears the first one.
A note that takes the place of one already shown reads "changed this note again", and both choices are held for a second after the swap, so a press aimed at the one before never covers a note not read.
Both are held too while a save is out, so a choice is never made on an answer still coming.
Either choice puts focus in the box, and in the dialog clears the refusal it showed.
In the notes block, the line naming the last editor is hidden while the newer note stands, since it would name that note.

## Sharp edges

**The vendor never sees any of it, so it is a collection of its own.**
Applicant endpoints return the application, and a field on it would leak by being forgotten in a strip; a collection no applicant endpoint reads cannot (`test_no_applicant_endpoint_reads_the_notes`).

**Stored as `applications` and `attendance` are**: snake_case, the market's `market_id`, and the vendor's address lowercased, keyed by the two together ([lookup indexes](../data/lookup-indexes.md)); every reader and writer goes through this module.

**One record a vendor is held by its `_id`, not by an index.**
Every upsert sets `_id` to `<market_id>:<lowercased address>` in `$setOnInsert`, so of two first writes at once the server refuses the second record, and that writer runs its update again on the record now there, without the upsert.
The note's own write is never an upsert, since a filter on the note's text would make a second record of every refused save; a save naming no note makes the record first, by an upsert that sets nothing but the `_id`.
A record stored before this, under an ObjectId `_id`, is still found by the market and the address, which every write filters on.

**The import's line never touches the note.**
`csv_import.py` maps an organizer's own column to the `sheet_note` target, "From your sheet (your own notes)", and after the rows are written calls `replace_sheet_notes` with each imported vendor's latest line ([the CSV import](csv-import.md)).

**A page that cannot read the notes still does its job, and offers no box to write one.**
Notes are beside a page's work, never its subject, so a failed first read shows the page without them, and a failed re-read keeps the notes last read.
`useVendorNotes` says whether the notes have been read: its `unread` is `null` once a read has landed, and until then says the read is still out (`waiting`) or failed, with the failure's sentence.
A box opened before then would open empty and be saved over a note nobody was shown, so to someone who may write notes `VendorNotes.vue` and [`FollowUpDialog.vue`](../../../front-end/src/components/application/FollowUpDialog.vue) put "Loading…" in the box's place, or the sentence with "Try again" ([`ReadFailed.vue`](../../../front-end/src/components/ReadFailed.vue)), which reads the notes again.
"Try again" leaves with the read, so focus waits on the notes' own part of the page, which takes no typing, and goes to the box once it stands, or to the new "Try again" when the read fails again ([`front-end/src/utils/retryFocus.ts`](../../../front-end/src/utils/retryFocus.ts), the one rule both use).
A reviewer who has pressed a key, put focus elsewhere or moved to another vendor since is left where they are, so a word being typed or a card key never lands in the box.
A row that shows its notes only once there are some (`onlyWhenNoted`, the door's roster) shows nothing until they are read.
A failed re-read says nothing: the box keeps the words in it, and a refusal keeps its sentence.
Words typed and not saved are the vendor's they were typed for: a block shown another vendor opens on that vendor's note or words.
So is the line of a save that failed, the server's sentence or "The note did not save.": it is drawn only on the vendor the save was for, until that vendor's words are saved or dropped, or a read ends the difference or brings a newer note.
A handled mark that did not save has a line of its own, kept with the vendor and the market it was for, until the block starts another mark.
`front-end/src/__tests__/anUnreadNoteIsNeverWrittenOver.test.ts` pins what an unread note offers and the follow-up dialog's box on both of its screens, `aNoteBeingWritten.test.ts` each row of `noteStep`, and `aNewerNoteIsNeverReplacedUnseen.test.ts` the block.

`back-end/tests/test_vendor_notes.py` pins the writes, the roles, the archive and the deletion; `back-end/tests/real_mongo/test_a_note_names_what_it_was_edited_from_on_the_server.py` races the writes on a server ([the real MongoDB suite](../testing/real-mongo-suite.md)); `front-end/e2e/vendor-notes.spec.ts` walks a request and a note from Vendors to the door, where it is handled, and `front-end/e2e/a-note-names-what-it-was-edited-from.spec.ts` a colleague's note saved while the drawer or the follow-up dialog was open.

**A note that changes, and a handled mark that changes, record into [the market's history](../data/history.md)** (`note`, `request_handled`) with the value each replaced, which `write_note` and `mark_request_handled` return; an import's sheet lines record nothing of their own, as part of the import's one entry.

## Why

- [Vendor notes](../../business/rules/vendor-notes.md): two kinds kept apart, the organizer's never shown to the vendor.

The glossary concept it serves: [Application](../../business/concepts/application.md).
