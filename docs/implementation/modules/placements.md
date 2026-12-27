---
layer: implementation
kind: module
describes:
  - back-end/api/attendance.py#checked_in_on
  - back-end/api/markets.py#assignment_to_show
  - back-end/api/markets.py#derive_unassigned_tables_from_rows
  - back-end/api/placements.py
  - back-end/app.py#remove_placement
  - back-end/app.py#run_assignment
  - back-end/app.py#swap_placements
  - back-end/app.py#write_placement
  - back-end/assignment/assignment.py#MarketAssignment._seat_pins
  - back-end/assignment/assignment.py#describe_stored_assignment
  - back-end/assignment/assignment.py#held_vendors_for
  - back-end/assignment/assignment.py#vendors_to_show
  - back-end/assignment/vendor_input.py#held_solver_vendors
  - back-end/datatypes.py#AssignmentObject
  - back-end/datatypes.py#MarketTableRow
  - back-end/datatypes.py#VendorAssignmentResult
  - back-end/guards.py#NoOrphanedPinGuard
  - back-end/placement_reasons.py#orphaned_pins
  - back-end/placement_reasons.py#overridden_placements
  - back-end/tests/test_a_vendor_who_is_here_is_asked_for.py
  - front-end/src/components/PlacementDialog.vue
  - front-end/src/views/ResultView.vue#runPlacementChange
sources:
  - wayfinding/readable-journey/08
  - wayfinding/claims-and-room/map
  - wayfinding/readable-journey/04
  - E10/F03/S02
  - E11
  - E11/F01/S01
  - E11/F02/S01
  - E11/F02/S02
  - E11/F03/S01
  - E21/F03/S06
  - E31/F03/S05
  - E36/F02/S01
  - E36/F02/S02
  - E36/F04/S02
  - bug/31
  - E30/F01/S01
  - E44/F01/S01
  - E44/F01/S02
---

# Placements

Who sits where, stored once on the market and written by one module.
[`back-end/api/placements.py`](../../../back-end/api/placements.py) holds the only doors that change the seats of `assignmentObject` ([the market document](../data/market-document.md)), the stored assignment that check-in reads at the door and the organizer edits one seat at a time.
Each writes through `store`, the one write of the rows, in [the assignment's lifecycle](assignment-lifecycle.md), which also stores the assignment's state (`none`, `pinned` or `run`) beside them; Publish results' `publishedRevision` and the migration's state are that module's too.
The organizer edits it on the Assignments page, which fits a phone (`meta.fitsAPhone`, [the design language](../../design-system.md#layout)): the vendor drawer's "Change assignment" at the door leads there, so a seat can be changed on the phone it was tapped on (T142).
Its routes are in [`back-end/app.py`](../../../back-end/app.py).

## The four doors

| Route                               | Function           | Does                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /markets/:id/assignment`      | `run_assignment`   | runs the solver over the approved applications and stores what it produced, with [what it was made from](made-from.md), the review the verdicts were given in among it; every vendor-day it seats takes back its freed line, and every vendor-day held before it and not after is dropped, with any amount an Admin set for it ([payments](../data/payments.md#the-owed-days-state))                                 |
| `PUT /markets/:id/placements`       | `write_placement`  | places one vendor in one seat on one date, replacing whatever they held that date, so it is also the move to an empty seat, from either end of the dialog: the vendor's seat or the empty one (T208); the day takes back that vendor's freed line, and the $0 a free's deduction set on it ([payments](../data/payments.md#the-owed-days-state))                                                                     |
| `DELETE /markets/:id/placements`    | `remove_placement` | frees the seat one vendor holds on one date, first keeping the seat's line of what they owe for it, which freeing never changes ([payments](../data/payments.md)), unless `deductOwed` asks that it owe $0, which asks the row "Change the amount owed" too, before anything is freed; freeing a seat nobody holds is not an error, and with `deductOwed` sets that $0 on a freed line holding no amount set by hand |
| `POST /markets/:id/placements/swap` | `swap_placements`  | trades two vendors' seats on one date in one document update: both change or neither does; both days forget any freed record a stopped free left on them                                                                                                                                                                                                                                                             |

**A run whose allocation breaks the solver's rules is refused before the store.**
`assign_market` raises `BrokenAllocationError` before `run_assignment` stores anything ([the assignment solver](assignment-solver.md#sharp-edges)), so nothing is written, no history entry is recorded and no payment changes; the organizer reads the generic failure line.

**A free writes what the vendor owes before the seat, in one write.**
`remove_placement`, for a seat held, writes in this order ([payments](../data/payments.md#the-amount-owed-per-table-day)):

1. One write on the day's owed record, through its one writer and holding the record as read, keeps the freed line and, when `deductOwed` asked it, the free's $0 (`PaymentsApi.keep_freed_line`, the `freed` or `freed_with_deduction` event).
   A record that keeps changing under it is refused, 409, with nothing written.
2. The seat is freed (`lifecycle.store`).
3. When step 2 is refused by the revision, the record goes back as it was read (`undo()`), only while it still holds the revision step 1 wrote, and the error goes on.
   When it raises anything else, which may come after the store reached the database, the record goes back that way only while the stored assignment still seats the vendor that day; when that cannot be read, the line stays, since a held seat reads its own price over it.
4. The freed entry is recorded, and with the deduction an "owed set" entry from what the line owed as the request read it, while the seat was held, to 0.

So no stop after the seat leaves it free and its full amount owed, no seat write that landed before its error loses the day's line, and no seat write refused, or failed with the seat read as still held, leaves a freed record behind; one that failed with the seat unread leaves its line, read over by the held seat until the next write of the day forgets it.

**Every write of the assignment tells each owed day it moved, after its store** (`PaymentsApi.assignment_written(asked, *, seated, held_before, dropped)`, `asked` the write's Assign asking, whose person the owner's writes name).
It hands the rows it seats as `seated`, the rows of the assignment it read that it moved as `held_before`, and the days it dropped as `dropped`:

- a placement seats its vendor's day, with the seat the vendor left that day as held before, and drops none;
- a swap seats its two vendors' day, both held before, and drops none;
- a run seats every row it wrote, hands the whole assignment it read as held before, and drops every vendor-day held there and not in the one it wrote;
- a free never calls it: it writes its own day first (above).

Each seated day takes the `seated` event: a freed record on a day held before is one a stopped free left, tidied with no history entry, and only a day not held before, which really read as freed, records "owed taken back".
Each dropped day takes `dropped_by_run`, and an amount an Admin set for it goes with it, recorded as `owed_dropped` under the run's row by whoever allocated tables (Daniel's choice, T335, [payments](../data/payments.md#the-owed-days-state)); so is an Admin's amount a day seated afresh finds there, which no line showed, marked `held_no_table`.

**A run is also held to the organization's day**: `run_assignment` asks `MarketsApi.assignment_run_refusal` after the phase check and before the setup is read, so a run that then fails still counts, and `get_assigned_market` (the `GET` that computes without storing) asks it too when its asker may allocate tables, and counts against the same day.
Past 50 a day the organization is answered 429 with `Retry-After`, and `app.answered` sends that response as it is where it would otherwise jsonify a body ([usage limits](usage-limits.md#the-daily-caps), [assign runs only in assignment](../../business/rules/assign-runs-only-in-assignment.md#the-days-cap)).

**All four ask the table's Assignment row** ([the market's actions](market-actions.md)), whose default is Editor, as [the doors section](#what-the-doors-refuse-and-why) explains.
Each loads its market through `_market_change`, so an archived market is refused, and records through the Assign asking it returned: the history's placement writers and `assignment_written` are handed it, and a free's deduction is recorded through the free's own asking of "Change the amount owed".
Only the run is held to a phase: a placement, a free and a swap are taken in any phase until the market is archived.
A placement that names no seat the plan has is a `PlacementError` (400); a seat someone else holds is a `SeatTakenError` (409), naming the occupant, the seat and the day as the screens say it (`_said_day`, "May 1, 2099"), and offering another seat or the swap; a run outside its phase is an `AssignPhaseError` (409); a free, a move or a swap of a vendor who has checked in that day is a `VendorIsHere` (409), below; a change that would land over another, or on a market that changed since the change read it, is a `MarketChanged` (409), below.
After a 409 from a change, the Assignments page (`runPlacementChange` in [`ResultView.vue`](../../../front-end/src/views/ResultView.vue)) keeps the dialog open on the refusal and reads the tables again, so a seat taken meanwhile leaves the dialog's choices ([J19](../../business/flows/placing-by-hand.md#j19-move-a-vendor-to-an-empty-seat)); a `VendorIsHere` it asks about instead, and reads nothing again.
Each change goes through the seat dialog's submission (`useDialogSubmit`, [dialogs](../conventions/dialogs.md), T411), opened on the seat the dialog was opened for, so the dialog holds until the answer lands, its Cancel, "View vendor" and other changes disabled with the shell's closes, and a second press sends nothing; a 409's re-read is inside the hold, while a success closes the dialog before its re-read.
An answer that lands after the dialog was opened on another seat, or on the same seat again, since each opening is a seat object of its own, never closes or speaks in it: a late success reads the tables and the market again, and a late refusal is dropped.
The dialog draws its own footer in the shell's `actions` slot, since a held seat has a destructive action, "Free this seat", beside the primary one: the primary alone is `type="submit"`, so Enter reaches it through the form and nothing else there, and Enter is never the way a vendor loses their table; a question has no submit at all, so its button goes ahead only when pressed.
The page mounts the dialog with the seat that opened it, so the watch that sets the dialog's choices to that seat is `immediate`: a watch that waited for a change would not run for that opening and would leave the seat at its default, and the free half of a shared table would read "The whole table - the other side is taken.".
After a change lands the page reads the tables again, with the vendors' details once they have been read, and the market through the store, so every screen reading [the market store](market-store.md) follows (`rereadAfterAChange`); it never patches its grid from the change's answer.
Each is a [client error](../conventions/an-exception-never-reaches-a-client.md) carrying that status.
The routes catch nothing: each refusal reaches the handler with its own status and copy, and anything else answers the generic 500.
Each reads its body with `json_object` ([a body that is not an object is refused in words](../conventions/an-exception-never-reaches-a-client.md)): a body that is not a JSON object answers `A JSON object is required`, 400, a placement with no body or an empty one `No data provided`, 400, and a swap or a freed seat with none is read as empty and refused by the API in its own words; a swap whose `emails` is not a list names no vendor, and is refused as such.

**There is no other door.**
The whole-market PUT that once let a stale client copy move vendors on market day is deleted ([ADR 0008](../../adr/0008-each-write-names-what-it-changes.md)).
`seedAssignedMarket` stores an assignment through `POST /markets/:id/assignment` too, after walking the market to `assignment` ([assign runs only in assignment](../../business/rules/assign-runs-only-in-assignment.md)); only `seedStoredAssignment`, for the phase machine's specs, writes rows straight into Mongo, since those specs are about the phase machine rather than placement.

**No change displaces an occupant.**
A move into an empty seat displaces nobody, so it is allowed, as one write: `write_placement` replaces the seat the vendor held that date, and its history entry names the table left.
Placing into a taken seat is still refused while the organizer can see both vendors, and trading two seated vendors is still the swap, which says out loud that two people are changing places.
Putting a vendor into a held seat would unassign its holder without a word, so a free is a control of its own on a held seat, never the side effect of a placement, a move or a swap.
A swap is atomic because three separate operations invite a half-finished state, and the half-finished state is a vendor standing at no table on market day.

**A vendor who is here is asked about first** (T318).
`write_placement` when it moves a vendor to another table, `remove_placement` when it frees a seat held, and `swap_placements` for either vendor, each read the vendor's check-in on that date (`checked_in_on` in [`back-end/api/attendance.py`](../../../back-end/api/attendance.py), by the normalised address) before anything is written, a free before it keeps the day's line.
Without `whileHere: true` in the body, one found is refused with `VendorIsHere`, 409, `{"error": <sentence>, "code": "vendor_is_here"}`, writing nothing: no seat, no history entry, no owed line.
The sentence names the vendor by `display_name`, or their address when the application gave no name, the table the check-in was made at (a record from before check-ins kept a table, as made at the seat held now), and the day as `_said_day` says it: "Alice checked in at table A3 for May 1, 2099. Their check-in stays recorded there."; a swap with both here names both, "... and Bob at table A4 for ...", ending "Their check-ins stay recorded there."; each "table <code>" is one run joined by no-break spaces (`_table_run`), so a narrow dialog never leaves the code's last word on a line alone.
With `whileHere: true` the change goes ahead as before, and the check-in is left where it was made: it records an arrival, and [the roster's states](attendance-and-door.md) show where the vendor stands since.
Seating a vendor who holds no table that day asks nothing, one freed while here included: it moves nobody, and gives them the table the roster says they lack.
The server asks, not only the screen, so a second organizer whose roster had not caught up with the door is asked too.
The seat's dialog ([`PlacementDialog.vue`](../../../front-end/src/components/PlacementDialog.vue)) is told this 409 apart by its `code` (`isVendorHere` in [`front-end/src/utils/api.ts`](../../../front-end/src/utils/api.ts)) and asks with the server's sentence, its address drawn by `EmailAddress` as the dialog's other names and notes are ([placing by hand](../../business/flows/placing-by-hand.md)); confirming sends the same request again with `whileHere: true`, a free's `deductOwed` with it.
`EmailAddress` draws the text around an address as it is given, so the sentence's no-break runs stay.
The page sends a placement and a move as the one request, and the server asks first only of a move, so that request's question is always worded as a move's, "Move anyway".
[`test_a_vendor_who_is_here_is_asked_for.py`](../../../back-end/tests/test_a_vendor_who_is_here_is_asked_for.py) holds each door's question through the routes: its sentence, that nothing is written, the free's deduction, the history's `while_here`, and the vendor not here, the check-in on another day and the seatless vendor seated again, none of them asked.

**No change lands over another.**
Each of the four reads the whole assignment and writes it back whole through `store` in [`back-end/assignment/lifecycle.py`](../../../back-end/assignment/lifecycle.py), so two changes at once would each store the assignment as it was before the other, and one would be lost without a word: two organizers moving two vendors into one empty seat both got a 200, and only one was seated, while the history recorded both moves.
So the write goes through [the market write](market-write.md), `store` taking the market as the change read it: it lands only while the market is in the phase it was read in and `assignmentObject.revision` is still the one read (taken from the stored document, which a run's solver never touches), and counts the revision one more.
A run also holds `resultsPublished` as read, so an allocation never lands after Publish results told applicants the one before it; and since the phase is held, no placement, free or swap lands on a market archived a moment before.
Otherwise the change is refused with the market write's `MarketChanged` (409) and [its one sentence](market-write.md#what-it-answers), before any history or payments line is recorded.
An assignment stored before the count existed has none, and reads as 0.
On the Assignments page (`runPlacementChange` in [`front-end/src/views/ResultView.vue`](../../../front-end/src/views/ResultView.vue)) a change refused this way reads the tables, and the vendors' details once they have been read, again as a success does, and the sentence stands in the seat dialog's error line; the market itself is read again by the market-changed interceptor, as for every refused write, and by the page after any other 409.
A free refused this way puts back what it kept for the seat, its line and any $0 it set, unless a free of the same seat landed meanwhile and kept its own ([payments](../data/payments.md)).

**A seat goes only to an applicant.**
`write_placement` writes the applicant's normalised address, and a placement or a swap naming someone the market has no application for is refused (`has_applied`, `_applicant_address`): [a seat only for an applicant](../../business/rules/a-seat-only-for-an-applicant.md).
A vendor who never applied is first [added by hand](../../business/rules/adding-a-vendor-who-never-applied.md), which gives them an application.

## What the doors refuse, and why

A placement's section and tier are read from the plan (`_seat_section`), never taken from the request, so a placement can never name a tier the organizer did not give that table: the tier sets the price.
The seat a placement names is taken when anyone else holds it: a whole table needs both seats, so any occupant is in the way, a half needs the side it names, and the vendor's own row never counts, since a placement replaces whatever they held that date.
A market an old run stored may hold two rows for one vendor on one date, and a placement leaves that vendor one.
Two vendors pinned to the same seat on the same date are a contradiction rather than a preference the solver can weigh, so the moment to refuse it is the pin, while the organizer can see both, and the refusal names the occupant, since "that seat is taken" leaves them hunting.
`PlacementError` is a type of its own and not a `ValueError`, because anything else escaping a placement write is a bug, and reporting a bug to the client as a bad request would hide it; `SeatTakenError` and `AssignPhaseError` are conflicts rather than malformed requests, since the seat describes a real seat that would have been written a moment earlier and the run is right one transition earlier or later.
Freeing a seat nobody holds is not an error, since the caller asked for the seat to be empty and it is; it is also how an orphaned pin is cleared when the organizer decides not to re-place it.
A swap keeps each vendor's own row and trades the whole seat between them (`table_code`, `table_choice`, `section`, `tier`, `location`), flags both rows hand-placed since it is two deliberate placements, and records one history entry, since a trade recorded as two placements reads as two unrelated decisions a week later.
A run over no vendor to seat is refused, 400 `NOTHING_TO_ASSIGN`, as `get_assigned_market` refuses it, since a run over nobody shows a screen indistinguishable from a run that failed; a run with an incomplete application is refused with the applicants and where each is, since the organizer has to go and fix something; and a run answers the same shape as `GET /markets/:id/assignment`, the organization's display name included, because the browser replaces the market it holds with the response and the summary card reads it.
The Assignment row's default is Editor, the same as Change Market Setup's, and deliberately not stricter: an Editor can already rewrite the tiers, sections and table counts the whole assignment is computed from, so withholding "move one vendor between two seats" protects nothing.
`assignmentObject.vendorAssignments` is what check-in reads at the door, so only these doors change it, each through the assignment's lifecycle (T316), which stores the assignment's state beside the rows.

## Pins

**A pin is a placement row**, a `VendorAssignmentResult` flagged `hand_placed` ([ADR 0002](../../adr/0002-a-pin-is-a-placement-row.md)); every hand placement and both sides of a swap are flagged.
`assign_market` reads the market's own stored flagged rows and seats them first (`MarketAssignment._seat_pins` in [`back-end/assignment/assignment.py`](../../../back-end/assignment/assignment.py)), so the ordinary loop sees those tables occupied.
A pinned vendor counts against their own ceiling and the section's half-table share, because they occupy a real seat on a real date.

**An applicant outside the run is seated as held.**
A pin for someone the run does not place (an applicant the review did not approve, or a vendor added by hand) is seated from `held_vendors_for` (`held_solver_vendors` in [`back-end/assignment/vendor_input.py`](../../../back-end/assignment/vendor_input.py)), read leniently since no answer of theirs decides anything.
The seat is occupied, they are placed nowhere else, and the solver never counts them among the run's vendors; the statistics the Assignments page reads then count a vendor added by hand among the vendors who need a table, seated or not, and never a not-approved one (`count_outside_vendors_who_need_tables` in [`back-end/api/markets.py`](../../../back-end/api/markets.py), [adding a vendor who never applied](../../business/rules/adding-a-vendor-who-never-applied.md)).

**A pin that overrides an answer stands, and is marked.**
An organizer may place a vendor against their answers, for a sponsor, a late deal or an accessibility need, and the mark means a date, tier or table size the vendor did not answer, or more dates than they asked for, is not silent for a vendor in the run, an applicant the review did not approve or a vendor added by hand.
`overridden_placements` in [`back-end/placement_reasons.py`](../../../back-end/placement_reasons.py) compares every hand placement of those three with the vendor's answers as the organizer reads them (an organizer's update included) when the statistics are read, never when the pin is made: someone the review left out of the run first, then a date they did not offer, a tier they did not accept on a date they did offer (the one that costs money, since tier sets the price), a table size they did not ask for, and last the number of dates, when they hold more than they asked for.
A vendor added by hand (`added_by_hand`, the applications `was_added_by_hand` holds of) was never asked for their dates, tiers, table size or number of dates, so theirs are those an organizer's update gave them, and while they offer no date the date is not compared (`was_asked_their_dates`), as the place dialog does not warn of it (`offersNoDateUnasked` in [`placementChange.ts`](../../../front-end/src/utils/placementChange.ts)); their table size and their number of dates are compared whenever one is set, and one the review then rejected is marked not approved first, as any applicant.
So the card and the dialog compare them by one rule, whether the dialog seats, moves or swaps them.
A hand placement of anyone else outside the run is compared with nothing and never marked.
The dates a vendor holds are the distinct dates of all their placements, the run's included, and every hand placement of a compared vendor past their own number is marked, since no one of them is the extra one; so a vendor who asked for one date, given one by the run and a second by hand, is marked on the second alone.
A vendor who set no number is never marked for it, and neither is one past the market's own ceiling on dates per vendor, which is the organizer's rule and not the vendor's answer.
A solver row is never compared, since the run never contradicts an answer.
The statistics serve the list as `overriddenPlacements`, and it is the second of the vendor date card's three states ([why a vendor was not placed](../../business/rules/why-a-vendor-was-not-placed.md)).

**A pin the plan can no longer hold is orphaned, never deleted.**
Deleting the section a pinned seat belongs to, or dropping its table count below the pin, leaves the row in place (`orphaned_pins` in [`back-end/placement_reasons.py`](../../../back-end/placement_reasons.py)).
Only the seat is judged: a pin whose vendor has withdrawn is another problem, and reporting it as the plan's would send the organizer to the plan editor for something that is not wrong there.
A solver row at a seat the plan no longer holds is not orphaned: the next run recomputes it.
`NoOrphanedPinGuard` in [`back-end/guards.py`](../../../back-end/guards.py) refuses the moves into `assignment` and into `market_days` until the seat is restored to the plan or the vendor is moved or freed, naming each vendor and seat.
Deleting the pin would lose the guarantee with nobody told, and refusing the plan edit would make pins a lock on the floor plan that an organizer rearranging their room should not meet, so the pin is orphaned and the reckoning waits for the next move into assignment, the moment they were going to look anyway.
The market read serves the same list as `orphanedPins`, for the Assignments page and the vendor's panel to mark (bug 31).
The solver keeps an orphaned pin's vendor on the date it claimed, at that pin and nowhere else, rather than quietly placing them elsewhere; the pin stays their seat for the statistics, the Vendors list and the export alike.

**A placement always names a side.**
A table holds two seats, so a row is assigned as one of three seats, in one spelling for the solver, its check and the placement routes (`TABLE_CHOICES`): `Full Table`, `Half Table (Left)` or `Half Table (Right)`; "the vendor at Front Row 1" is not an address anyone can stand at.

## What a read shows

**Read-only views describe the stored assignment, and only that.**
`assignment_to_show` in [`back-end/api/markets.py`](../../../back-end/api/markets.py) is `describe_stored_assignment`, which seats the stored rows and derives statistics without running the solver.
The statistics, the tables grid, the CSV and the Stats tab's placement headlines all go through it, which is what keeps them describing the same market.
They read the approved applications with `vendors_to_show`, never the run's `solver_vendors_for`: a read places nobody, so an approved application missing an answer refuses nothing, and is counted and seated as stored (T139).
Only a run, and the preview below, refuse it ([an incomplete application refuses the run](../../business/rules/an-incomplete-application-refuses-the-run.md)).
The Assignments page's strip and the Stats tab's placement headlines are one count, `counted_assignment` in the same file, with `table_days_free` beside it counting the grid's "Empty" rows ([the market's statistics](../../business/flows/stats.md#n1-see-the-markets-state-at-a-glance)); the Stats tab's How full counts the same rows per section and date, a row with anyone at it used ([how full](../../business/flows/stats.md#n4-see-how-full-the-market-is)).
A market with nothing stored is shown nobody placed, never the run it would get (E31/F03/S05): that preview once read "197 of 197 vendors assigned" before anyone pressed Assign.
`GET /markets/:id/assignment` is the one preview: VIEWER, it computes a run over the approved applications and stores nothing, with the stored rows (and so the pins) left out.
That it recomputes while every other read serves the stored assignment is deliberate: a preview answers "what would Assign give me", and the point of `assignment_to_show` is that nothing else recomputes.
No screen calls it; `section-preference.spec.ts` does.
It and the run's own response dump the whole market, less every answer `exampleColumns` keeps for an option to offer (`leave_out_every_answer`, [ADR 0023](../../adr/0023-every-answer-for-an-option-to-offer.md)).

**`MarketTableRow.assignment` is the occupants and nothing else.**
Its length is what `derive_unassigned_tables_from_rows` reads to count spare capacity.
Which side of a table is free lives in `assignment_slots` (`[left, right]`, None for vacant), because one address in a list of one says somebody is there, not which half they sit at.
Do not conflate them; see `MarketTableRow` in [`back-end/datatypes.py`](../../../back-end/datatypes.py), beside `VendorAssignmentResult` and `AssignmentObject`.

**Statistics are never stored.**
A write sets `vendorAssignments`, `assignmentDate`, `state` and, for a run alone, `madeFrom`, counts `assignmentObject.revision` one up, and clears `assignmentStatistics`, so a stale copy is never resurrected.

**A table's seats are read seat by seat.**
`assignment` on a table is the occupants and nothing else, so its length is how many seats are taken, and `assignment_slots` is the same table as `[left, right]`, `None` for vacant, because which side is free is a fact the occupant list cannot carry: one email in a list of one says somebody is here, not which half they sit at.
Nothing could put a vendor on the right with the left empty until pins could (E11), and then the grid drew them on the left.

## What a read sends beside the rows

A market as the create dialog leaves it has no plan, so no table to place anyone at: the read answers an empty assignment, not an error, which Result and Vendors answered 500 for (E30/F01/S01).
Everyone outside the run is read once (`outside_the_run`), the one read of them that the statistics, the not-approved marks and the place dialog share, so the three cannot drift, and it is called through this module's own name for `outside_solver_vendors`, which the tests patch.
`not_approved_vendors` are the applicants outside the run whom the review did not approve (E36/F02/S03): a seat given to one by hand is marked "not approved" wherever the other overrides show.
Unassigned vendors are a list of bare addresses, so the payload carries `vendorNames` for the payoff screen to name them, and a vendor with no stored name has no entry.
The same `vendorNames` ride with the rows rather than being fetched separately, so the grid and its occupants' names can never be a request apart.
`vendorSearch` is what the page's search finds each vendor by beyond their address (E35/F02/S01): every vendor at a table, and every one the place dialog offers, whose picker searches by the same terms (E38/F08/S03).
`vendors` (the route's `placeable`) is who may be put in a seat and what they asked for, sent with the grid because the view has to warn, before the change and not after, when a placement would alter a vendor's table choice away from their own answer (E11/F03/S01): every applicant, those outside the run with why (E36/F02/S02), since an organizer may seat anyone by hand, warned, and the run's own come first.
`_placeable` gives one such vendor: what they answered and whether the run reads them; for an applicant outside it whom the review did not approve, their status, who gave it and when, a rule's reason, and whether the review left them `undecided`, from which the dialog writes its "Not approved" warning; and whether an applicant outside the run was added by hand.
Each carries `acceptedTiersByDate` (empty when never asked, which accepts any) and how many dates they want (none for no personal limit), the two answers a hand change could override without a word (bugs 18 and 32).

## The trail

Every change here is recorded in [the market's history](../data/history.md), under the `assign` action: a placement, a freed seat, a swap, and a solver run as one entry, with how many placements it wrote and how many pins it kept.
A placement, a free or a swap made while results are published (`Lifecycle.results_published`) records `after_results` in its entry, since that vendor's page had already told them where they sit.
A free, a move or a swap of a vendor who had checked in that day, made once asked, records `while_here` in its entry (T318).

## Why

- [Assign runs only in assignment](../../business/rules/assign-runs-only-in-assignment.md): `assign_phase_refusal`, and after results are published, as [the assignment's lifecycle](assignment-lifecycle.md) reads them, `assign_refusal`, served as `assignRefusalReason`.
- [A seat only for an applicant](../../business/rules/a-seat-only-for-an-applicant.md), and anyone may be pinned, warned.
- [Adding a vendor who never applied](../../business/rules/adding-a-vendor-who-never-applied.md): seated here, by hand, as a held pin.
- [An assignment knows when it is out of date](../../business/rules/an-assignment-knows-when-it-is-out-of-date.md): only a run records what it was made from ([made from](made-from.md)).
- [A pin is a placement row](../../adr/0002-a-pin-is-a-placement-row.md).
- [Verdicts settle on entering assignment](../../business/rules/verdicts-settle-on-entering-assignment.md): from then on a seat placed or freed here, not a verdict, is how a review's mistake is fixed.
- [An incomplete application refuses the run](../../business/rules/an-incomplete-application-refuses-the-run.md): `run_assignment` answers it with the applicants and what each lacks.
- [The half-table share](../../business/rules/half-table-share.md): a pin on half a table counts against it.
- [Why a vendor was not placed](../../business/rules/why-a-vendor-was-not-placed.md): each date with no table says why, read off the placements stored here, and a pin that overrides an answer is marked.

The organizer places, moves, swaps and frees seats through these doors in [placing by hand](../../business/flows/placing-by-hand.md).

The glossary concepts it serves: [Assignment](../../business/concepts/assignment.md) and [Placement and pin](../../business/concepts/placement-and-pin.md).
