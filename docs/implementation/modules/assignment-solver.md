---
layer: implementation
kind: module
describes:
  - back-end/assignment/assignment.py
  - back-end/assignment/csv_output.py
  - back-end/assignment/invariants.py
  - back-end/assignment/vendor_input.py
  - front-end/src/assets/types/datatypes.ts#AssignmentStatistics
  - front-end/src/utils/datesWithinReach.ts
sources:
  - wayfinding/v0-1-0/map
  - wayfinding/v0-1-0/02
  - E02
  - E02/F01/S02
  - E02/F04
  - E01/F05
  - E27
  - bug/23
  - E41/F01/S02
---

# The assignment solver

The solver decides who sits at which table on which date, from the market's plan and its approved applications.
[`back-end/assignment/assignment.py`](../../../back-end/assignment/assignment.py) runs it; [`back-end/assignment/vendor_input.py`](../../../back-end/assignment/vendor_input.py) is what it reads; [`back-end/assignment/csv_output.py`](../../../back-end/assignment/csv_output.py) turns a stored assignment into the CSV an organizer downloads.
Storing a run, and every hand edit to one, is [placements](placements.md); what a run was made from is [made from](made-from.md).

## Its interface

- `assign_market(market, vendors=None, held=None)`: runs the solver over the market's own approved applications and returns the market with its `assignmentObject` filled; it stores nothing.
  It refuses an allocation that breaks one of the solver's rules: it raises `BrokenAllocationError` before it replaces the market's assignment ([every table allocation is checked](#sharp-edges), below).
  A caller may pass the vendors in (the behavioural suite does, to describe a scenario with no database), but no caller has to fetch anything first.
- `solver_vendors_for(market)`: the vendors the approved applications describe, or `IncompleteApplicationsError` naming every applicant whose answers are missing ([an incomplete application refuses the run](../../business/rules/an-incomplete-application-refuses-the-run.md)).
- `vendors_to_show(market)`: the same vendors for a read of the stored assignment, each approved application read as it stands, so a missing answer refuses nothing (`approved_solver_vendors(..., lenient=True)`).
- `solver_vendors_from_applications(applications, options, lenient)` (`vendor_input.py`): any applications read as the solver reads them; the Stats tab's room reads every application the review has not rejected through it, leniently, so the tables asked count the dates, tiers and table size a run would ([the market's statistics](../../business/flows/stats.md#n3-see-whether-there-is-room-for-those-asking)).
- `describe_stored_assignment(market, vendors=None)`: seats the stored rows and derives statistics without running `assign()`, over `vendors_to_show` when no vendors are passed; every read-only view goes through it ([placements](placements.md#what-a-read-shows)).
- `SolverVendor` (`vendor_input.py`): one vendor as the solver sees them, a frozen dataclass of what they asked for; `Vendor` (`assignment.py`) wraps it with one run's working state.
- `allocation_breaches(setup, vendors, pins, orphaned_pins, assignments)` ([`invariants.py`](../../../back-end/assignment/invariants.py)): every way an allocation breaks one of the solver's rules, as `Breach`es (the rule, the date, the table code and the application ids), ordered by rule, date, table and ids; empty when it is sound.
  It is pure: it reads the plan, the vendors and the rows it is given, and imports no database, no Flask and nothing from `api/`.
- `require_sound_allocation(...)`, with the same arguments: raises `BrokenAllocationError` (a `RuntimeError`) holding the breaches when there are any.

## Sharp edges

**There is no spreadsheet behind a market.**
E02 removed `source_data`, its endpoints and its collection, every `col_name`/`col_name_idx`/`col_names`/`col_values`/`col_include`, and `enum_priority_order` ([applications are the solver's only input](../../adr/0003-applications-are-the-solvers-only-input.md)).
The CSV export is built from the assignment itself, not from an upload kept for the purpose.
Only `migrate_to_uuid.py`, `mongo-init.js` and `reset_database.py` still name the old collection.

**The export has one row per placed vendor, in the order the assignment first names them, so a re-run of the same assignment writes the same file.**
Its columns are Name (the name the vendor chose), Full name (the name on their identification, beside the one they chose), Email and Approval (whether the review approved them, so a seat given by hand to someone it left out is said), then one column per market date.
A date cell is `<table code> - <table choice>` on a day the vendor is placed and blank otherwise.
The address is written beside the name, never instead of it: two vendors can share a name, while the address is unique, is what check-in matches on, and ties a row back to the vendor's application.
A vendor with no stored name gets a blank cell, not a placeholder.

**The export writes the applicant's own text as text.**
The Name, Full name and Email cells go through `as_text_cell`, which prefixes a single quote to a value beginning with `=`, `+`, `-`, `@`, tab, CR or LF, so a name such as `=1+1` is shown, not run, when the organizer opens the file (OWASP, CSV injection).
Every other value is written exactly as it is; the date cells are the organizer's plan and are not guarded (`tests/test_csv_formula_guard.py`).

**`assign_market` reads the market's own approved applications.**
Only `reviewer_approved` main applications feed it: a waitlist application stands beside a person's main one, so reading both would place one person twice, and nothing creates one yet.
A vendor added by hand does not feed it either while their origin is still `added` (`is_added`): they are seated by hand, until their answers arrive by an import or their own save ([adding a vendor who never applied](../../business/rules/adding-a-vendor-who-never-applied.md)).
Hand-placed rows on the stored assignment are seated first, and applicants outside the run who hold one are seated as held ([placements](placements.md#pins)).

**`vendor_input.py` is the one seam where application shape meets solver shape**, and the only place that knows both.
It lives in the solver package because the solver owns what it needs from an application, while [`api/applications.py`](../../../back-end/api/applications.py) owns storage and carries no solver knowledge ([the application document](../data/application-document.md)).
It is unit-testable with no database and no `MarketAssignment` (`tests/test_solver_vendor_input.py`).
It reads an application's answers through `effective_answers`, so an answer an organizer updated is the one the vendor is placed by, and the run after an update uses it ([an update is kept beside the vendor's answer](../../business/rules/an-update-is-kept-beside-the-vendors-answer.md)).
A typed record has a failure signal the old attribute bag lacked: a wrong name raises rather than reading as "the vendor answered nothing".
An answer naming something the offering no longer holds (a dropped tier, a removed date) is dropped, so the vendor may be unplaceable and reported unassigned; an answer that is absent refuses the run.
Which questions count as asked is `asked_essential_keys()` in [essential fields](essential-fields.md), never restated here.

**How `vendor_input.py` reads an answer.**
The vendor it replaced was a bag of attributes named after spreadsheet headings, read back with a defaulting `getattr`, so a renamed, mistyped or absent field read as `''`, "the vendor answered nothing", and the market assigned oddly with nothing logged and nothing raised.
`SolverVendor` is frozen, so a wrong name is an `AttributeError`; placement state, the dates a vendor has been given, belongs to one run's `Vendor`, never to the description of what they asked for.
The number of dates wanted is an `int` (`_whole_number`, which never reads `int(value[0])`, the old read of one character that made twelve dates one; a string is tolerance for an older document), and availability is a set of the plan's own spelling of each date, tested by membership and never parsed.
Which tiers a vendor accepts is per date (`accepted_tiers_by_date`, E01/F05): tier is a hard filter and sets the price, so one set for the whole application would place a vendor at a tier they offered on one day and charge it on another.
`accepts_tier_on` is set membership, not the CSV era's substring test, in which a tier named 'A' matched an answer of 'AB'.
A table with no tier constrains nothing, and a vendor who accepts no tier on a date belongs at no table that day: the applicant goes unassigned, not the market unassignable.
A vendor never asked, because the form froze before the market had tiers, accepts every tier (bug 23); one who was asked and answered nothing is incomplete, and the run refuses them rather than place them where they never agreed.
Requiredness is what the market asked: an empty table-type ranking is a complete answer, since the type is stubbed to one and requiring it would reject every application.
An application imported from a form that never asked "Number of dates you want" has `max_dates` None, no personal limit, which bounds the vendor by the dates they can attend and the market's ceiling (bug 24); only an imported row can carry it, since the online form requires the question.
A value the market no longer offers is dropped rather than refused: an organizer editing the plan after applications are in (dropping a tier, removing a day) is how one appears, the applicant did nothing wrong, and stopping the whole market until someone edits their answers would be out of proportion.
What refuses the run is an answer that is absent, an incomplete record rather than a stale one, which no plan edit can produce.
An `IncompleteApplication` is carried, never swallowed, so a caller can name the applicants: skipping them would give an assignment that looks complete with someone silently missing; its `missing` names the questions never answered, never one the market no longer offers.
`table_choice` is lower-cased as the form stores it, so an imported 'Half' reads as an answer; a table-share answer naming nobody is `None`, which says it more honestly than an empty string a caller has to remember to test; `table_share_also` holds the further addresses of that answer, the partner being the first of them all that belongs to an applicant (`table_share.py`).
`custom_answers` are read only through a priority rule that names one by key, so an unknown key is a rule the organizer has to fix, not a blank; `submitted_at` is the real submission time a first-come-first-served rule reads.
The strict reading is the run's; `lenient=True` is for a read of the stored assignment (T139), which places nobody, so a missing answer refuses nothing there.
The same leniency reads the holders of pins outside the run (`held_solver_vendors`: an applicant not approved, or a vendor added on the day, holds a seat only by a pin, E36/F02/S02, and the run must see them to keep anyone else out of that seat) and the place dialog's list of every applicant the run does not read, which warns why they are outside it; nothing about the run rests on their answers.
A vendor added by hand is seated by hand and never placed by the run (E36/F03/S01), since their answers may be missing and a missing answer refuses the run for everyone; one whose answers arrived since, by an import or their own save, is an applicant like any other (T277).

**A run seats the pins first, and works around them.**
Seating the hand-placed vendors before anyone else is the whole of "the solver works around pins": their seats are occupied and their vendors already placed, so the ordinary loop sees a floor with those tables taken and nothing else changes.
A pinned vendor counts against their own ceiling and the section's half-table share, since they occupy a real seat on a real date.
A whole table needs both seats and a half one, checked rather than assumed, since seating a full-table pin over a half-table occupant would evict them.
A re-run reads the pins already on the market's own stored assignment, so the guarantees the organizer made are kept and everyone else is placed around them; without it the solver recomputes wholesale and a pin lasts until the next press of Assign.
A pin the plan can no longer hold (the vendor is no longer applying, the section was deleted, the table count dropped below it, or the seat is taken) is kept, never dropped: the vendor keeps the date the pin claimed, seated nowhere, since placing them elsewhere would quietly answer the question the orphan asks, the organizer having promised this vendor that seat, and would leave the vendor two rows for one date.
Most are already among the rows, held by the vendor whose date they claimed; the rest belong to vendors the market no longer has or dates the plan no longer runs, and the run returns them with the others, which is why dropping one would lose it with nobody told; `NoOrphanedPinGuard` makes each a blocker before the next assignment ([placements](placements.md#pins)).
An applicant outside the run who holds a seat by hand is seated by their pins alone, so their seats are occupied, and is never in the loop or in the run's vendor counts.
Each date's vendors are a snapshot taken when its turn begins, so every vendor gets one turn on it, in priority order.

**Who fills a table is decided from the vendor outward.**
`get_valid_vendors` is handed the lead vendor, chosen by priority, and the table was chosen to suit them; picking the lead from the table is what made a vendor's own section ranking unable to influence anything.
It answers two for one vendor holding a whole table or for two halves, and one for the open half of a table someone already holds, since who they share with was decided when the other half was filled, or, at an empty table, for a vendor nobody can share with, whom `assign_table` gives both seats.
A table holding one vendor has one seat left, and suits anyone who did not ask for a whole table to themselves; only a pin makes that case, the ordinary loop filling both halves in one step, and leaving it out would strand the open half of every half-table pin for the whole run.
`assign_table` fills the seat left open beside someone already at the table by appending, on the side they did not take, never replacing, since the table's `assign` overwrites and would evict them.
Who each vendor's table-share request names, and who names each, is read once per run, since it is asked for every candidate of every table; the rule is `table_share`'s, the one the organizer's review screen reads.
A vendor is "spoken for" while their partner can still take the other half that day: filling a stranger's open half with them would break their pair, and a partner who cannot attend or is already seated leaves them free.

**The statistics count the plan, then what happened.**
The per-tier, per-section and per-date counts are seeded from the plan, not from what landed: a tier or section that took nobody is a row at zero, since "Gold: 0" says the run refused everyone who wanted Gold, where a missing Gold row says nothing at all.
The table-choice count is not plan-derived, it is what vendors asked for, so it tallies what happened; a placement at an untiered table counts under no tier (bug 23).
Satisfaction is how much of what vendors asked for they got, averaged over the vendors it can be said of, what a vendor could have had being every date they can attend, bounded by the global ceiling and the number of dates they asked for.
The screens count the same bound for a vendor ([`datesWithinReach.ts`](../../../front-end/src/utils/datesWithinReach.ts)).
It is none when nobody could be scored, no vendor at all or none with a date to attend, rather than 0.0, which would read as a run that satisfied nobody and put "0.0%" on an empty run; a vendor with no potential assignment is left out rather than counted as a zero, since the solver neither satisfied nor failed them, and counting them would understate every real run they appear in.

**Every read-only view describes the stored rows, and none runs the solver.**
`describe_stored_assignment` replaced a fresh run for each of the statistics, the tables grid and the CSV, which was harmless while the browser stored whatever it had been handed and is not now: `assignmentObject.vendorAssignments` is what check-in reads at the door and what an organizer edits one seat at a time, so a screen drawn from a fresh run is a picture of what would happen if they pressed Assign, and every seat they moved a vendor into would be a seat they had never seen.
One function describes a run whether the solver has just produced it or it was read back, which keeps the payoff screen, the grid and the CSV from disagreeing about one market.
`vendors_to_show` reads the approved applications as they stand, so a missing answer refuses nothing there, where `solver_vendors_for` refuses it for a run (T139).

**Placement is vendor-driven.**
`assign()` walks the dates in the plan's stored order ([dates fill one at a time, in the plan's order](../../business/rules/dates-fill-in-calendar-order.md)); on each date it sorts the vendors ([priority and tie-breaks](../../business/rules/priority-and-tie-breaks.md)) and gives each, in turn, the best table still open to them (`best_table_for`).
It was table-driven: each table asked which vendor it should take, which made a vendor's own section ranking unable to influence anything, and stopped a date at the first table nobody could fill ([tier filters, section prefers](../../business/rules/tier-filters-section-prefers.md)).
Who fills the other half of a table is `get_valid_vendors`: a whole-table vendor takes both halves, a table-share partner takes the other ([table-share pairing](../../business/rules/table-share-pairing.md)), an Either chooser takes a whole table once the section's half-table share is reached ([the half-table share](../../business/rules/half-table-share.md)), and otherwise the next vendor who accepts a half.
A vendor nobody may share with holds the whole table, both seats, as a Full chooser does, so nobody is put on its other half (`assign_table`).
A vendor stops being offered dates at the lower of the market's ceiling and their answer as the organizer reads it ([the ceiling on dates per vendor](../../business/rules/max-assignments-ceiling.md)).

**Every table allocation is checked before it is returned.**
`assign_market` calls `require_sound_allocation` with the run's plan, vendors, the pins it started from and the pins it orphaned, so an allocation that breaks a rule is never stored, never shown and never published (T253).
It exists because a greedy solver's defects are the kind no hand-written case thought of: one gave a vendor a whole table, recorded them in one seat, and later put a second vendor on the "free" half beside them, and nothing checked a result before it was stored.
The check judges only what the solver produced, from the plan, the vendors and the rows it is given, and the seeded random markets of the tests hold the solver to the same function, so the rules are written once and the check and its oracle cannot disagree.
A solver row is one the run made; a pin is a row with `hand_placed` true.
The rules, in the order the breaches are reported:

1. "a pin was not kept": every pin the run started from is among the rows, unchanged.
2. "a hand-placed row nobody placed": every row marked hand-placed is one of those pins.
3. "an assignment for someone outside the run": every solver row is for a run vendor; a held vendor holds pins only, and such a row is judged no further.
4. "a date the market does not run": every solver row's date is one of the plan's.
5. "a table the plan does not have": every solver row's table code is one the plan's sections make.
6. "an assignment that misdescribes its table": a solver row's section, tier and location are the plan's for its table, `""` where the section has none.
7. "a seat the table does not have": a solver row is assigned as "Full Table", "Half Table (Left)" or "Half Table (Right)".
8. "a day they cannot come": a solver row's date is one the vendor can attend.
9. "a tier they did not choose that day": the vendor accepts the table's tier on that date.
10. "a half for a vendor who asked for a whole table": a Full chooser's solver rows are all "Full Table".
11. "two assignments for one vendor on one day": no vendor holds two rows on one date where one is a solver row.
12. "more days than their limit": a vendor with a solver row holds no more of the plan's dates, pins and orphaned pins counted as the solver counts them (a pin on a date the plan no longer runs counts for nothing), than the lower of the market's ceiling and their answer as the organizer reads it.
13. "a seat taken twice": "Full Table" holds both seats and a half one, and no seat is held twice where one holder is a solver row, an orphaned pin holding no seat.

It does not judge the organizer's own decisions: pins among themselves, or a pin against its vendor's answers, since the placement write refuses a pin on a taken seat and [a pin that overrides an answer stands, and is marked](placements.md#pins).
One contradiction among pins still refuses the run: two pins for one vendor on one date, since the solver keeps one row per vendor per date and drops the other pin, which the check reports as "a pin was not kept"; no placement write makes such a pair, since a second placement on a date moves the vendor.
An orphaned pin holds no seat, so the solver may give that seat to someone else, as it always has.
Nor does it judge the soft rules (pairs together, the half-table share, the priority order, section ranking), which the greedy solver keeps where it can; the behaviour suite's cases pin them.
A breaking allocation is a solver defect, so the error is a builtin (a `RuntimeError`, not a `ValueError`, so no `except ValueError` meant for a library catches it, and not an `AssertionError`, which `python -O` removes) that escapes as the generic 500 ([an exception never reaches a client](../conventions/an-exception-never-reaches-a-client.md#the-types)); its message names each breach by rule, table, date and application ids (a breach about a vendor rather than a seat names no table, and the over-their-limit breach no date either; breaches are ordered by rule, then date, table as a person counts them, and application ids), the first 10 then "and N more", and never an address, a row for someone outside the run reading "outside the run".
Every test that runs the real solver is held to the same check, since it runs inside `assign_market`, and [`tests/test_assignment_invariants.py`](../../../back-end/tests/test_assignment_invariants.py) tests each rule on hand-built rows.
Its seeded random markets hold the solver to the same check over 1,000 generated markets, each run again around hand-placed assignments, some of them held by an applicant outside the run or past what the plan can hold ([the assignment behaviour suite](../testing/assignment-behaviour-suite.md#beside-it)).

**A placement is dated by the market date itself**, the string on `MarketDateObject.date`, and the solver keys its per-date state by that same string.
It used to be dated by the spreadsheet column heading, which is why check-in, the table rows and the statistics each built a map from headings back to dates; those maps are gone, and none is to be reintroduced.
`SolverVendor.available_dates` holds the plan's own spelling of each date for the same reason: parsing it would make a second representation of one identity.

**A section may have no tier and no location**, because the plan editor accepts both; an untiered table takes anyone, and its placement records no tier (bug 23).

**Table type is stubbed to one type**, so the table-type ranking is never asked and the solver never reads one (`STUB_TABLE_TYPE` in [essential fields](essential-fields.md)).

**A field added to `SolverVendor` changes every assignment fingerprint**, and every stored assignment then reads as out of date, unless `made_from._ADDED_SINCE_FINGERPRINTS` names it with the value that means "nothing" ([made from](made-from.md)).

**Change placement against the behavioural suite, not beside it** ([the assignment behaviour suite](../testing/assignment-behaviour-suite.md)).

The front end declares `AssignmentStatistics` in [`datatypes.ts`](../../../front-end/src/assets/types/datatypes.ts).

## Why

- [Applications are the solver's only input](../../adr/0003-applications-are-the-solvers-only-input.md), and [essential fields are exactly what the solver reads](../../adr/0001-essential-fields-are-the-solver-contract.md).
- [Priority and tie-breaks](../../business/rules/priority-and-tie-breaks.md), whose rule shape is [a priority rule names a target](../../adr/0004-a-priority-rule-names-a-target.md).
- [Tier filters, section prefers](../../business/rules/tier-filters-section-prefers.md).
- [Table-share pairing](../../business/rules/table-share-pairing.md) and [the half-table share](../../business/rules/half-table-share.md).
- [The ceiling on dates per vendor](../../business/rules/max-assignments-ceiling.md).
- [An incomplete application refuses the run](../../business/rules/an-incomplete-application-refuses-the-run.md), and [what an import may leave unasked](../../business/rules/what-an-import-may-leave-unasked.md).
- [Dates fill one at a time, in the plan's order](../../business/rules/dates-fill-in-calendar-order.md).
- [What a correct assignment is](../../business/rules/what-a-correct-assignment-is.md): a run breaking its second criterion, or seating two vendors at one seat, is refused by the check.

The organizer sets the rules and runs it in [the assignment and its result](../../business/flows/assignment-and-result.md).

The glossary concepts it serves: [Assignment](../../business/concepts/assignment.md) and [Table sharing](../../business/concepts/table-sharing.md).
