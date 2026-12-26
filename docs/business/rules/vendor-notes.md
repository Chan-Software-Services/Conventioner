---
layer: business
kind: rule
describes:
  - back-end/api/markets.py#get_vendor_notes
  - back-end/api/markets.py#mark_vendor_request_handled
  - back-end/api/markets.py#save_vendor_note
  - back-end/essential_fields.py#REQUEST_KEY
sources:
  - wayfinding/what-to-show-and-when/03
  - wayfinding/what-to-show-and-when/map
  - E31/F04
  - E41/F01/S02
---

# Vendor notes

What a vendor needs beyond their table, and what the organizer knows and did about a vendor, are two kinds of note kept apart: the vendor's own request, and the organizer's note.
Neither is one field with two authors, and the vendor never sees the organizer's.

**Serves:** [Reviewing applications as a team](../intents/reviewing-applications-as-a-team.md) and [The door on market day](../intents/the-door-on-market-day.md).

## The two kinds

- **The vendor's request** is a built-in question on the application, "Anything else you need from us?" (`REQUEST_KEY` in [`back-end/essential_fields.py`](../../../back-end/essential_fields.py)).
  It is asked by default, never required, and the organizer can switch it off as they can the other essential questions the plan asks ([the form tab](../flows/form-tab.md)).
  On the Google Form path it is an import target, so a Google Form's own "anything else" column maps onto it.
  It is the vendor's answer: they see it, and the organizer reads it; an organizer who updates it in Update info has the update kept beside it, never written over it, and the vendor still sees their own.
- **The organizer's note** is one editable text per vendor, shared by everyone who works on the market, carrying who last edited it and when.
  A save replaces only the note it was edited from: one over a note saved since the page last read it is refused and says so, unless that note already reads the same words.
  Words typed are never replaced by a note read again: the newer note is shown above them, with who changed it and when, and saving waits until the person chooses "Keep my words" or "Use theirs".
  A blank note is no note.
  Words typed and not saved are never dropped unasked: leaving them, acting on a card over them, or signing out, asks first whether to stay, drop them or, unless a newer note is waiting for a choice, save them.
  A session that ends by itself cannot save them, so the sign-in page names each note that was not saved.
- **A sheet's own column**, the notes an organizer kept beside the responses in their spreadsheet, can be mapped on import to a third, read-only line, "From your sheet".
  Each import replaces every vendor's line, a vendor the file no longer has a line for loses theirs, and it never touches the note written in the product.
  It is never a verdict: a review decided in the sheet does not come in as approvals.
- **A request can be marked handled**, so the door can tell "needs a chair" from "already got one" without reading every note; the mark can be taken back, since a wrong tick at a busy door must be undoable.

## Where they show

The review card, the vendor drawer (opened from Vendors, Assignments, Attendance and the review's All view) and the door's roster show both kinds, each under its own label: "Request" (or "Request handled"), "Your note" and "From your sheet".
A compact marker says when anything is there, and the roster draws the notes only under a vendor who has some, with the request as outstanding or handled.
The organizer's note is written wherever it is shown ([reviewing applications](../flows/review.md), [the vendor drawer](../flows/vendor-drawer.md), [the door on market day](../flows/market-day-door.md)).
It is written only once the notes have been read: until then no box is offered, so a note is not written over from a box that opened empty because the notes were unread.

## Why

"Extra chair arranged" is one current fact, so the organizer's side is one text and not a dated log, which would make the reader hunt for the latest line.
The two kinds are kept apart because their authors and readers differ: the vendor writes and reads their request; only the market's people read the note.
The sheet's line is its own, so a re-import neither clobbers the note written in the product nor ignores what the sheet says.

## Who may

Every role on the market reads both kinds; whoever the row "Write vendor notes" allows writes the note and marks a request handled, an EDITOR and up unless the organization's default table or the market's own says otherwise, which a door volunteer with EDITOR meets by default ([what each role may do](what-each-role-may-do.md)).
An archived market refuses both writes ([an archived market is read-only](an-archived-market-is-read-only.md)).
The vendor, who has no role, never reads the organizer's side.

## Where it is kept

- [Vendor notes](../../implementation/modules/vendor-notes.md) is the module: the `vendor_notes` collection that holds the organizer's side, and why it is a collection of its own.
- The three endpoints are `get_vendor_notes`, `save_vendor_note` and `mark_vendor_request_handled` in [`back-end/api/markets.py`](../../../back-end/api/markets.py); the read joins each vendor's request in from their application, as the organizer reads it (`effective_answers`: an organizer's update of the request reads in its place, [an update is kept beside the vendor's answer](an-update-is-kept-beside-the-vendors-answer.md)), so every page reads both kinds from one place.
- Each change of an organizer's note or of a handled mark is recorded in [the market's history](../../implementation/data/history.md) (`note`, `request_handled`); the history is read only by the market's readers, so a vendor never reads a note there either.
