---
layer: business
kind: flow
describes:
  - front-end/src/components/AssignmentHistoryDialog.vue
  - front-end/src/components/PlacementDialog.vue
  - front-end/src/components/ResultSeat.vue
  - front-end/src/components/SearchPicker.vue
  - front-end/src/utils/personChoice.ts
  - front-end/src/utils/placementChange.ts
sources:
  - brain-dump/2026-10-19#30
  - wayfinding/claims-and-room/05
  - wayfinding/readable-journey/08
  - wayfinding/rejection-visibility/02
  - E11/F02/S01
  - E11/F03/S01
  - E11/F04/S01
  - E40/F01/S04
  - E26/F05/S03
  - E35/F01/S02
  - E35/F03/S03
  - E36/F02
  - bug/1
  - bug/18
  - bug/31
  - bug/32
  - E36/F03/S01
  - E38/F08/S03
  - E38/F09/S01
  - E44/F01/S02
---

# Placing by hand

**Who:** the market's Editor, Admin or owner; a Viewer reads every seat and changes none ([what each role may do](../rules/what-each-role-may-do.md)).
**Where they start:** the Assignments page, in Assignment or Market Days; on an archived market every seat is a record.
**Serves:** [Every approved vendor gets a table by the market's rules](../intents/every-approved-vendor-gets-a-table-by-the-markets-rules.md).

Every seat on the Assignments page is a control ([`ResultSeat.vue`](../../../front-end/src/components/ResultSeat.vue)): a free seat opens the placement dialog to place someone ([`PlacementDialog.vue`](../../../front-end/src/components/PlacementDialog.vue)), and a held seat shows its occupant's name, a link at rest, which opens the [vendor drawer](vendor-drawer.md), and "Change" in its corner, which opens the dialog on that seat.
"Change" shows at rest, not on hover, since it is the only way to a held seat's dialog and a touch has no hover; a seat on a market that can no longer change loses its box and its "Change", and a held one's name still opens the drawer.
A held seat is two controls side by side in one box, the name and "Change", and not one button, since a button cannot hold another.
A seat that can change is bordered at rest and not only under the pointer, since a name with no box around it does not look like something to press; at rest that border is all the seat draws around its words, with no fill, since a day of twenty-four tables is forty-eight seats and a grid of that many controls drawn loudly at once is harder to read than a list, and under the pointer, or for a held seat with the focus inside it, the border turns green and the ground beige.
An empty seat's border is dashed and a held one's solid, so an opening is told from a person before any word is read, and a seat that cannot change shows no box, which is how it says so.
Every seat is one width, 20rem and never wider than its row: a button the row's width lights the whole row under the pointer, which reads as the table when a table holds two seats, and a seat sized to its occupant makes every box on the page a different width (bug 43).
Every seat is at least two lines tall, a name over an address, so an empty seat is as tall as a held one and a table's two halves line up.
The hint, "Assign someone" on a free seat and "Change" on a held one, stands in the seat's top right corner on the name's baseline, since beside the occupant it would move with the length of their address.
A free seat's hint waits for the pointer or the focus, since the whole seat is the button and "Vacant" or "Unassigned" is the whole message at rest, where the hint on every empty seat would be a wall of instructions; its room is kept always, so showing it never makes the row taller under the pointer.
A held seat's name is as wide as its words and not the seat's column, so the room beside it is the seat's and opens no drawer; the name of a vendor who holds the whole table is semibold, a whole table reading heavier than a half, and "Not approved" stands beneath the name on a line of its own, so the name and "Change" keep their places.
Before a run, where the server would take one (`assignRefusalReason`), the tables are drawn already, so a seat can be given first: "Anyone you assign below first keeps their table: allocating tables assigns everyone else around them."
A hand placement warns about every answer it overrides and never blocks on one; what it may not do is seat someone with no application, or two people in one seat ([a seat only for an applicant](../rules/a-seat-only-for-an-applicant.md)).
A placement never rewrites the answer it overrides, and the warning is said at the moment of the change; afterwards, for a vendor in the run, an applicant the review did not approve or a vendor added by hand, the vendor's date card in the drawer reports a date, a tier or a table size it overrode, or more dates than they asked for, and the seat itself is marked only "Not approved".
**Every answer a hand change can cross is said before it is made, and the list is grouped, never filtered**, so overriding an answer is always one pick away; a search narrows each group and hides none.
The two ceilings are separate sentences because they are separate promises: "This gives them 2 dates; they asked for at most 1." is the vendor's own answer, "…the market allows at most 1 per vendor." the organizer's rule for everyone.
A tier is warned only on a date the vendor offered, since a date they never offered carries no tier answer; a swap or a move warns each vendor only about the new seat's tier and size, because changing tables on one date never changes whether they are there or how many dates they hold.
Someone added by hand was never asked for their dates, so while they offer none, seating them does not warn that they did not offer the date, and says "Added by hand: they gave no answers to check this seat against." only when no table size is set either; a table size an organizer's update gave them is warned of as anyone's is, seating, moving or swapping; seating them still says the market's ceiling and the review's verdict, and their own number of dates once an update gave them one.
The date card marks them by the same rule (`overridden_placements`): never the date while they offer none, a table size and their number of dates whenever an update set one, and the date and a tier on it once an update gave them a date.
The warnings are worded by [`placementChange.ts`](../../../front-end/src/utils/placementChange.ts), which mirrors the server: its three seat names are `back-end/datatypes.py`'s, a vendor never asked for tiers accepts every one, as `SolverVendor.accepts_tier_on` reads them, and `seatWarnings` follows `placement_reasons._overrides_of` for tier and size.
A vendor fits a seat when placing them overrides nothing, and a sharing vendor fits a wholly free table, since the organizer can give them half of it.
The dialog's lists are searched by typing ([`SearchPicker.vue`](../../../front-end/src/components/SearchPicker.vue), E38/F08/S03): part of a name, a business or an address narrows its two vendor lists, by the same terms as the Assignments page's search, and "Swap them with" and "Seated elsewhere today" by the table the vendor sits at too, its code or its section; "Move them to" finds an empty seat by its table code, its section, its location or its tier (T208).
A row of a vendor list names the vendor and their address ([`personChoice.ts`](../../../front-end/src/utils/personChoice.ts)), and a line narrower than the address wraps it (T223).
The keyboard works them alone: the arrow keys move through the list, Enter takes the active choice, Escape closes the list and leaves the dialog open.
None of them passes the picker's `cap`, so each draws every choice it finds.
The dialog is the wide size, since a real name and address with a table and a side did not fit the standard one.
Its "What to do with them" and "Which seat" are each a `fieldset`'s `legend` with the browser's inline padding taken off, which would set it 2px right of the labels and fields around it.
On a phone the page and the dialog fit the window (T142): a held seat's "Change", each "What to do with them" choice and each "Which seat" choice are thumb's targets, and the dialog's buttons wrap onto a second row where three do not fit on one.

**After results are published, the dialog says what a change does to a vendor's page** (T316), in a note last in its body, above its actions (`placement-dialog-results-out`): on a held seat, "Results are published, so the vendor page of <occupant> tells them they have <table> on <date>. Freeing, moving or swapping them changes what it says, and nothing is sent to them.", the occupant as the dialog names them and the table in words ("Front 1, left half"); on an empty seat, "Results are published, so whoever you assign here reads this table on their vendor page at once, and nothing is sent to them."
The note stands last so that it is read just before the change is made, and it is drawn as the block the app draws a state that asks for care in, a `--mm-yellow` border on `--mm-chip-attention` as [`ReviewSetupDecision.vue`](../../../front-end/src/components/application/ReviewSetupDecision.vue) draws its own, not as a muted note: the vendor has been told, and it says what a change does to that.
The Assignments page tells the dialog from the served `allocation` (`published` or `changed_since_published`, [the assignment's lifecycle](../../implementation/modules/assignment-lifecycle.md)); before results there is no note.

Every change goes through [the one writer of placements](../../implementation/modules/placements.md), and each is recorded in [the market's history](../../implementation/data/history.md).

## J6. Place a vendor in an empty seat

**Status:** Works (walked live; who is offered read from the code as of E36/F02/S02, `placing-someone-not-approved.spec.ts`); check-in sends the vendor to the seat placed (bug 1, [K2](market-day-door.md#k2-a-vendor-scans-the-door-code-and-is-checked-in)).

1. Click a free seat ("Assign someone" shows on the pointer); the dialog is titled with the table, and names the date, section and tier.
2. "Who sits here" ("Search by name, business or email…"), grouped as "Fits this seat", "Would override their answers", "Not approved" and "Added by hand"; every applicant without a table on that date is offered; typing narrows each group, and one with nobody matching says "None match", and "Every vendor who applied already has a table on this date." when none is left.
   A last group, "Seated elsewhere today (moves them)", offers everyone seated at another table that date, which is a move ([J19](#j19-move-a-vendor-to-an-empty-seat)).
   It stands last and is named for what choosing from it does, so nobody is moved by someone who thinks they are placing a vendor with no table.
3. For a half table with both halves free, "Which seat": left or right.
4. Warnings name what the placement overrides: first the ["Not approved" warning](../rules/a-seat-only-for-an-applicant.md) for someone not approved, since that is the decision overridden above any answer, then not available that date, a tier they did not accept ("…which sets their price."), asked for a whole table, and their own date limit or the market's.
5. "Assign them here", which reads "Move them here" for someone chosen from "Seated elsewhere today".

A seat already taken is refused, naming its holder: "<email> already holds <table> (<size>) on <day>. Choose another seat, or swap the two vendors.", the day as the screens say it, "May 1, 2099" (bug 32).
A seat held by someone not approved is marked "Not approved" on the Assignments page and in the drawer, and the next run keeps them there.
Covered by:

- `adding-a-vendor.spec.ts`
- `override-warnings.spec.ts`
- `placement-edit.spec.ts`
- `placing-someone-not-approved.spec.ts`

## J7. Swap two vendors

**Status:** Works (walked live; the seat's Change and View vendor read from the code as of E35/F01/S02; the action choice as of T208).
"Change" on an occupied seat: "<name> holds this seat.", with "View vendor" beside it, which closes the dialog and opens the [drawer](vendor-drawer.md), so the organizer can read who holds the seat before deciding what to do with them.
"What to do with them" offers the taken seat's two actions, "Move to an empty seat" ([J19](#j19-move-a-vendor-to-an-empty-seat)) and "Swap with someone seated", the swap chosen already when no seat is empty that date; changing the action clears the other's choice.
The move comes first where it can be made, since it disturbs nobody else.
Swapping: "Swap them with" ("Search by name, business, email or table…") any other vendor seated that date, whatever the page's filters show, each named with where they sit, found by typing; "Swap seats"; both seats change at once.
"Nobody else holds a table on this date, so there is nobody to trade with." when nobody else is seated.
Each of the two takes the other's table, so each is warned about the seat they move into, its tier and its size (bugs 18 and 32), under their own name, and a vendor the swap overrides nothing for is not listed.
Covered by:

- `a-searchable-vendor-picker.spec.ts`
- `a-seat-and-an-entry-open-the-drawer.spec.ts`
- `override-warnings.spec.ts`
- `placement-edit.spec.ts`

## J19. Move a vendor to an empty seat

**Status:** Works from either end, the vendor's seat or the empty one (T208, `moving-a-vendor-to-an-empty-seat.spec.ts`).
A move is one action, one write, so the vendor never stands at no table between freeing one seat and filling another.

From the vendor's seat:

1. "Change" on the vendor's seat; "What to do with them" starts at "Move to an empty seat" when that date has an empty seat.
2. "Move them to" ("Search by table, section or tier…") lists every empty seat that date, whatever the page's filters show, the vendor's own table left out: one group per section in the plan's order, headed with the section and its tier ("Landing, Silver"), each table naming its free part ("The whole table", "The left half", "The right half").
   An empty seat is one row per table that date, so the list knows each choice by its table code.
   "Every table is taken on this date, so there is nowhere empty to move them." when there is none.
3. A wholly free table offers "Which seat", starting at the shape the vendor holds now: a whole table stays whole, a half stays a half, on the left; a half-taken table states its free side, "The right half - the other side is taken.".
4. Warnings name what the new seat overrides of their answers, its tier and its size only, never a date or a ceiling.
5. "Move them", disabled until a seat is chosen; Enter runs it through the same guard, and never reaches "Free this seat".

From the empty seat:

1. Click the free seat; "Who sits here" ends with "Seated elsewhere today (moves them)": everyone seated at another table that date, whoever seated them, anyone at this table left out, each naming the table they would leave ("Leaves North Wing 1, a whole table").
   Typing finds them by name, business or address, or by that table's code or section.
   "Every vendor who applied already has a table on this date. Choosing one moves them here." when nobody is left without a table but someone sits elsewhere.
2. Choosing one starts "Which seat", at a wholly free table, at the shape they hold now, as above, and warns only about this seat's tier and size.
3. "Move them here", where any other choice reads "Assign them here".

The vendor sits at the new table and their old seat is free, through the one write that places a vendor on a date ([placements](../../implementation/modules/placements.md)); the history records it as one entry, "Moved <vendor> from North Wing 1 to Landing 2 (Full Table)" ([J13](#j13-assignment-history)), and the day's line of what they owe follows the new table's price, unless an Admin set the amount by hand ([a price follows the table](../rules/a-price-follows-the-table.md)).
A seat taken by someone else meanwhile is refused with the server's reason in the dialog, which stays open to choose again: the page reads the tables again, so the refused seat leaves "Move them to" and is no longer chosen.
Any change to the tables, a placement, a move, a swap, a free or a run, that lands while someone else's change to them is being saved, or after the market moved on (archived, or, for a run, its results published), is refused with [the market write's one sentence](../../implementation/modules/market-write.md#what-it-answers), and none of it is saved ([placements](../../implementation/modules/placements.md)).
After either refusal the page reads the tables and the market again, and the seat's dialog stays open with the sentence, showing who sits where now.
While any change is being saved the dialog stays as it is: Cancel, its close control, Escape, the backdrop, "View vendor" and its other changes do nothing, and a second press saves nothing; an answer that comes back after the dialog was opened on another seat never closes it or speaks in it.
A move or a swap of a vendor who has checked in that day asks first, as a free does ([J8](#j8-free-a-seat)), with "Move anyway" or "Swap anyway"; a swap with both vendors here names both, "Alice checked in at table A3 and Bob at table A4 for May 1, 2099. Their check-ins stay recorded there." (T318).
Seating a vendor who holds no table that day asks nothing, one freed while here included.
Covered by:

- `a-change-after-results-says-so.spec.ts`
- `moving-a-vendor-to-an-empty-seat.spec.ts`
- `placement-edit.spec.ts`

## J8. Free a seat

**Status:** Works (walked live).
In the same dialog, "Free this seat" ("Freeing this seat leaves them with no table on this date until they are assigned again.").
Freeing never changes what they owe by itself: the day keeps its line on their [Payment tab](vendor-drawer.md), still owed.
Whoever may change the amount owed is also asked, naming what the day's line owes, "Also remove its $15.00 from what Alice owes? (Cancelled before the deadline: a refund may be due.)", unticked, and not asked where it owes nothing; ticked, the day owes $0 once freed, so a vendor who paid reads paid more than owed (E44/F01/S02).
That tick's words run to more lines than one, and its box stays beside the first.
The page reads what the line owes from the vendor's account as the seat's dialog opens; where that account cannot be read the question is not asked, so the free still frees and the line stays owed.
Freeing a vendor who has checked in that day asks first (T318), whoever's screen it is, since the server asks: the dialog's choices give way to the server's sentence, "Alice checked in at table A3 for May 1, 2099. Their check-in stays recorded there.", with "Free anyway" beside Cancel, focus on Cancel, and nothing freed yet.
"Free anyway" frees the seat, the deduction ticked included, and keeps the check-in, so the roster lists them under "Checked in, with no table on this date" ([the door](market-day-door.md)); Cancel closes the dialog, freeing nothing.
The sentence stands in place of the dialog's choices then, so it is drawn as the body's text, black at `--text-sm`, and not as one of the dialog's muted notes.
Enter never answers the question, only a press of its button: for a free, Enter would be the way a vendor who is here loses their table.
Covered by:

- `a-change-after-results-says-so.spec.ts`
- `a-vendor-who-is-here-is-asked-for.spec.ts`
- `changing-owed-and-paid.spec.ts`
- `placement-edit.spec.ts`

## J9. Allocate tables again, keeping hand assignments

**Status:** Works (walked live).
Every hand assignment is a pin; on the Settings page, "Allocate tables again" says "Keeps your N hand assignments; allocates tables for everyone else again." (or "Allocates tables for everyone again." with none) and seats pins first.
With pins only and no allocation run yet, the button reads "Allocate tables" and its line "Keeps your N hand assignments; allocates tables for everyone else." (T316).
Covered by:

- `placement-pins.spec.ts`
- `placing-someone-not-approved.spec.ts`
- `results-wait-for-the-allocation.spec.ts`

## J10. A pin the plan no longer holds

**Status:** Works (`placement-pins.spec.ts`, `orphaned-pin-in-assignment.spec.ts`; bug 31).
A pin whose seat the plan no longer has is orphaned, never deleted.
The setup settles on leaving Draft ([the setup settles on leaving draft](../rules/the-setup-settles-on-leaving-draft.md)), so a pin is orphaned only by changing a settled plan in the database, as these specs do.
It blocks Begin assignment ([I5](review.md#i5-begin-assignment)) until moved or freed.
In Assignment its table is marked "No longer in the plan - move or free this vendor", the vendor's drawer says "This table is no longer in the plan. Move them or free the seat before publishing.", and Publish market is refused until it is re-placed or freed.
Covered by:

- `orphaned-pin-in-assignment.spec.ts`
- `placement-pins.spec.ts`

## J13. Assignment history

**Status:** Works (E2E-walked by `the-assignment-history.spec.ts` as of T224; the drawer's tab as of E40/F01/S04, `the-vendors-history.spec.ts`).
"Assignment history" on the Assignments page opens [the market's history](reading-the-markets-history.md) narrowed to the Assignment kind of change, in a [dialog](../../implementation/conventions/dialogs.md) with its title pinned and only its body scrolling ([`AssignmentHistoryDialog.vue`](../../../front-end/src/components/AssignmentHistoryDialog.vue)).
It is read each time it opens, so a placement just made is there with no reload: the dialog mounts the list only while it is open.
It only reads, so it has a close control and nothing to confirm.
The button is on the results' action row before a run and after one, for whoever may read the market's history and nobody else ([what each role may do](../rules/what-each-role-may-do.md)).
`ResultSummary.vue` draws it as one element whether anything is assigned or not, so focus comes back to it when a re-read flips the result from one to the other while the dialog is open (T284).
Being that list, it reads what Manage market's History reads when narrowed to Assignment, in the same order: a table taken back and a change to the assignment rules as well as the placements, with "Before and after", the next 25 arriving as the body's end comes into view, and "Market day", "Who", "Vendor", "Changed from" and "Changed to" above the entries, scrolling away with the body.
It opens on the date the Assignments page is showing, focus on "Market day", which offers "Every market day" and each of the plan's days and can be changed or let go with "Clear filters"; with no date on the page, or one the plan does not hold, it opens on every market day.
A day holds its own changes and those about no one day, allocating tables and the assignment rules, and a day with nothing says "No change matches these filters."
A vendor's name leads to the Vendors page with their drawer open, and the dialog goes with the page it left.
With nothing filtered and nothing there it says "No assignments have been changed yet."
A vendor's drawer holds their placements on its History tab, among everything else the market's history holds about them ([the vendor drawer](vendor-drawer.md)).
Each entry leads with the market day it is about, "Every market day" on a run and on the rules, then says who made the change and what changed, naming each vendor by name with their email beside, and when: "e2e@example.com assigned <vendor> at Front 10 (Full Table)" (the table alone where no table choice was recorded), "e2e@example.com moved <vendor> from Back 1 to Front 10 (Full Table)" when they had a table that day, "e2e@example.com swapped <vendor> and <vendor> - now at Front 10 and Back 1", "e2e@example.com freed Back 1, leaving <vendor> with no table"; a solver run is one entry, "e2e@example.com allocated tables: N assignments written, M pins preserved", and names nobody, so it is in no vendor's tab.
A move recorded before the history kept the table left reads as an assignment.
A change made while results are published says so after the day: a free and a move add ", after results were published: their vendor page had shown Back 1", naming the table the vendor's page had shown, and an assignment of an empty seat and a swap add ", after results were published" (T316).
A free, a move or a swap made once asked about a vendor who had checked in adds ", while they were checked in" after the day, before any ", after results were published" (T318).
Covered by:

- `a-change-after-results-says-so.spec.ts`
- `the-assignment-history.spec.ts`
- `the-vendors-history.spec.ts`

## The rules it obeys

- [A seat only for an applicant](../rules/a-seat-only-for-an-applicant.md): anyone who applied may be seated, warned, and is held.
- [Adding a vendor who never applied](../rules/adding-a-vendor-who-never-applied.md): the "Added by hand" group.
- [Tier filters, section prefers](../rules/tier-filters-section-prefers.md): a tier they did not accept is warned about, since it sets their price.
- [An assignment knows when it is out of date](../rules/an-assignment-knows-when-it-is-out-of-date.md): a hand placement is not a change.
- [An archived market is read-only](../rules/an-archived-market-is-read-only.md).

Its gaps worth a spec are in [walking the flows](../../implementation/testing/walking-the-flows.md#coverage-map).

## Superseded

- A searchable picker was weighed for a market of two hundred and not taken, since a native select jumps to a name as it is typed (wayfinding/claims-and-room/05); both lists are searched by typing, by name, business, address and table (E38/F08/S03).
