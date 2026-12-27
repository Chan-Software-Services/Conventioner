---
layer: implementation
kind: module
describes:
  - back-end/api/markets.py#apply_phase_transition
  - back-end/api/markets.py#create_owned_market
  - back-end/api/markets.py#finalization_update
  - back-end/api/markets.py#take_move
  - back-end/app.py#transition_market
  - back-end/guards.py
  - front-end/src/assets/types/datatypes.ts#PreconditionResult
  - front-end/src/components/BlockerPanel.vue
  - front-end/src/utils/blockerLink.ts
sources:
  - wayfinding/readable-journey/01
  - E03/F03
  - E14/F01/S03
  - E26/F06/S03
  - E31/F02/S01
  - E32/F01/S02
  - E32/F02/S01
  - E05
  - E32/F03/S03
  - E36/F04/S02
  - E38/F04/S01
---

# The guards and the phase move

[`back-end/guards.py`](../../../back-end/guards.py) holds the phase machine: which moves exist, every precondition on each, and the one judgement a move and the rail both make.
A market is moved by [`take_move`](../../../back-end/api/markets.py) (judge, then walk) and its phase written by `apply_phase_transition` beside it; `POST /markets/:id/transition` ([`transition_market`](../../../back-end/app.py)) is the organizer's door to both.

## Its interface

| Name                                               | What it is                                                                                                                                                                                                                                                                  |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VALID_TRANSITIONS`                                | every edge `(from, to)` of the machine; a move not in it answers 400                                                                                                                                                                                                        |
| `TRANSITION_GUARDS`                                | the guards on each edge, keyed by edge because a precondition can belong to one route                                                                                                                                                                                       |
| `PHASE_ENTRY_INVARIANTS`                           | the guards every edge into a phase must carry, whatever route reaches it                                                                                                                                                                                                    |
| `PreconditionResult`                               | the wire shape: `id`, `passed`, `message`, and an optional `resolutionLink` (a page of the market, never a redirect) with its `resolutionLabel` and its `resolutionAction` (the row of [the market's actions](market-actions.md) table the remedy takes), all three or none |
| `route_between(a, b)`                              | the shortest route between two phases, archiving excluded since it is terminal and a route through it ends the market, by a breadth-first walk of the table                                                                                                                 |
| `moves_from(phase)`                                | every move open from a phase: one edge of the table each                                                                                                                                                                                                                    |
| `evaluate_transition(market, to, db, leaving_out)` | every guard on the move's edge, less any the caller satisfies itself; failures only                                                                                                                                                                                         |
| `transition_verdicts(market, db)`                  | every move open from the market's phase, with its blockers; served on the market read as `transitionBlockers`                                                                                                                                                               |

A blocker that offers no link serves `resolutionLink`, `resolutionLabel` and `resolutionAction` as null rather than leaving them out, since `PreconditionResult.payload` serves the whole dataclass.

The front end declares `PreconditionResult` in [`datatypes.ts`](../../../front-end/src/assets/types/datatypes.ts).

## Sharp edges

**Every precondition for every phase transition lives in `guards.py`.**
Adding or removing one is a one-file edit: append a guard to an edge's list, or delete it.
Guards are plain classes with no abstract base, no rules engine and no DSL, and they are stateless, so one instance of each is shared by every edge that carries it.
The transition endpoint and the front end's [`BlockerPanel.vue`](../../../front-end/src/components/BlockerPanel.vue) are generic over `PreconditionResult` and must stay that way; the panel renders each blocker's message, and its link only where following it leads somewhere other than the page the organizer is on, and only for someone the table lets take the blocker's `resolutionAction`.
The second rule is `blockerLink` in [`front-end/src/utils/blockerLink.ts`](../../../front-end/src/utils/blockerLink.ts), so every list of blockers decides it alike; the first is `isHere` in `front-end/src/utils/market.ts`, by which [the phase rail](phase-rail.md) judges its own links, so a link to `applications` is not offered on One by one (`applications?view=one`).
The rail carries the panel onto the market's screens, the one holding the fix among them, and a link to the page it is on looks like a control and does nothing when pressed, which reads as a broken panel and not as being where the fix is; so the link is left out there and the blocker is still said.
A link to work the reader may not take is left out too, since it would lead them to a page that refuses it.
`BlockerPanel.test.ts` mounts the panel on a real router, not a `RouterLinkStub`, since whether a link is offered depends on the page the panel is read from, which a stub cannot answer; it finds the `RouterLink` itself, since a real router renders a real `href`, which alone does not tell the link from a plain anchor.
The panel is headed "Cannot proceed:" unless its caller gives a heading: the import's refusal gives "Before its first import, this market needs:" ([the CSV import](csv-import.md)).

**Every remedy names the action it takes.**
A guard that sets a `resolution_link` sets the `resolution_action` its remedy takes, so [the phase rail](phase-rail.md) and its panel offer the remedy only to whoever the table's answer for that row lets take it ([what each role may do](../../business/rules/what-each-role-may-do.md)):

| Remedy                                                                                                        | Page                   | Action                |
| ------------------------------------------------------------------------------------------------------------- | ---------------------- | --------------------- |
| Pick market dates, Change the dates, Add a location, Add tables, Give every tier tables, Fix the price groups | `setup`                | `change-setup`        |
| Add sections                                                                                                  | `setup`                | `change-setup`        |
| Open the layout                                                                                               | `layout/<location id>` | `change-setup`        |
| Allocate tables (`AssignmentComputedGuard`, `AssignmentNotBeforeReviewGuard`, `NoApprovedApplicationsGuard`)  | `settings`             | `assign`              |
| Assign tables (`AssignmentComputedGuard`, nobody seated where a run is refused)                               | `assignments`          | `assign`              |
| Publish results                                                                                               | `applications`         | `publish-results`     |
| Finish deciding                                                                                               | `applications`         | `give-verdicts`       |
| Import responses                                                                                              | `import`               | `import-applications` |
| Decide what reviewers read first                                                                              | `form?step=review`     | `change-form`         |
| Decide the automatic rejections                                                                               | `form?step=review`     | `change-form`         |

"Open the layout" is the one link that names which of a market's pages of a kind it leads to: the layout of the location whose tables are in no section (`LayoutTablesHaveSectionsGuard`), or of the location holding a section of a tier without tables (`EveryTierHasTablesGuard`), never the market's bare `layout`, which redirects to its first location's.
A laid-out location's sections count its layout's tables, and Market Setup shows their counts read-only, so when the plan's first tier without tables has a section there, `EveryTierHasTablesGuard` says that tier alone, naming its first such section and its location, and leads to that layout (T315); otherwise its Market Setup line, "Give every tier tables", names only the tiers with no section in a laid-out location, the others said once those are fixed; and a market with no tables at all whose sections lie in one is sent to the first such section's layout too.
A market none of whose sections has a table is told one of three things (T422):

- when a layout holds tables and the plan has a section on such a layout, "No table is in a section yet. Put the <location> layout's tables in its sections.", leading to the layout of the plan's first such section;
- when layouts hold tables but no section is on any of them, "This market's tables are in no section yet. Add sections on Market Setup's Section setup card, then put the tables in them on the layout.", its remedy "Add sections" leading to Market Setup;
- when no layout holds a table, "This market has no tables yet.", leading to the layout of its first section in a laid-out location as above, else "Add tables" on Market Setup.

A layout that follows the plan, started after Draft, is no laid-out location to `EveryTierHasTablesGuard` (T422): its sections keep the counts typed on Section setup, so on a market back in Draft its tiers, and its tables, are sent to Market Setup, never to that layout.

A link without an action, or an action without a link, is refused at construction; so is a label without a link, since words never come without a link to lead to.
The label is what following the link does, in a few words ("Add a location"), which the rail draws as its main button while the move waits on this guard.
A link is never a redirect, since the panel compares it with the current location to decide whether it leads anywhere and cannot follow a hop.
It is `None` when the remedy spans two pages, since the panel would rather say nothing than send the organizer to one of two, the message naming both: an application form that asks nothing (the plan on Market Setup, or a custom field on Application Form), a tier with no tables that an approved applicant waits on (a section on Market Setup, or a rejection on Applications) and an orphaned pin (the seat in the plan, or the vendor on Assignments).
That the action is a row of the table is held by `TestEveryRemedyNamesTheActionItTakes` in [`back-end/tests/test_guards.py`](../../../back-end/tests/test_guards.py), not at construction, so a renamed row fails the build rather than answering the organizer with a 500.
That each `resolution_link` is a literal naming one of the market's pages, or `layout/` followed by one interpolated value, and never a redirect or an absolute path, is held by `TestEveryResolutionLinkPointsAtItsFix`, which reads the source of `guards.py`, keyword and positional arguments alike, so a guard added later is covered without a test of its own.
It is a test and not a check at construction, so a mistyped link fails the build rather than answering the organizer with a 500.

**`_validate_registry()` runs at import and refuses tables that disagree**, so a misspelled phase or a dropped entry invariant is a startup error, not a silent no-op.
It refuses an edge naming a phase `MarketPhase` lacks, guards on an edge that is not in `VALID_TRANSITIONS`, entry invariants for a phase no edge enters, and an edge into a phase that does not carry all of that phase's entry invariants.
An entry invariant is what makes a rule hold of every market in the phase rather than only on the route its author thought of, so a second route added later cannot bypass it: `market_days` requires a table allocation with someone seated (tables assigned by hand alone are none), no orphaned pin, no run made before the review was last reopened and published results, on both paths ([ADR 0022](../../adr/0022-the-vendor-page-is-signed-in.md)), on both edges into it.
Publishing puts the market's vendor page on the air, so a market with no computed assignment would serve a page that tells nobody where to stand, and with applicants still reading "Submitted" it would put check-in on the air.
A market need not re-enter assignment before it goes live, since only Back to review takes it back there, so an orphaned pin made in assignment, a seat dropped from the plan after the run, met no guard and was published (bug 31), which is why `NoOrphanedPinGuard` is an invariant of `market_days` and not only of `assignment`.

**A guard reads the market's state, never its phase.**
`test_no_guard_reads_the_phase` ([`back-end/tests/test_guards.py`](../../../back-end/tests/test_guards.py)) pins it, so a judgement made before a write, as the first import's below, means what it says.

**One stage, two ways in** ([ADR 0016](../../adr/0016-one-stage-for-applications-and-review.md)).
`draft -> applications` carries the setup's five (`SetupHasDatesGuard`, `SetupHasALocationGuard`, `EveryTierHasTablesGuard`, `LayoutTablesHaveSectionsGuard`, `PriceGroupsStandGuard`), then `FormHasFieldsGuard`, `ReviewHighlightsDecidedGuard`, `RejectionRulesDecidedGuard` and `ResponsesImportedGuard`, in that order, so the rail offers each in the order the organizer works through them, and before the import, whose first run judges this edge less its own guard before it writes; `FormHasFieldsGuard` and `ResponsesImportedGuard` are its phase's entry invariants.
`ReviewHighlightsDecidedGuard` and `RejectionRulesDecidedGuard` are the edge's own and deliberately no entry invariants, so no other way into Review is ever refused them ([review waits on the review setup](../../business/rules/review-waits-on-the-review-setup.md)).
`ResponsesImportedGuard` passes a form market and refuses a Google Form market with nothing imported, its fix "Import responses" leading to the import ([review needs an import](../../business/rules/review-needs-an-import.md)).
That market's first import judges the edge less that guard (`first_import_blockers` in [the CSV import](csv-import.md)) before it reads a row, and takes the move through `take_move` once the rows are written, so nothing moves unjudged and a market left mid-import stays a draft.
Every move is one edge of the table; [the phase rail](phase-rail.md) draws the moves as the keys of `transitionBlockers`, so the browser keeps no copy of them.

**Back to review is the one way back past the stage** ([ADR 0021](../../adr/0021-the-review-reopens-until-results-are-published.md)).
`assignment -> applications` carries the stage's two entry invariants, which pass on any market past draft, and `ResultsNotPublishedGuard`, which refuses once results are published and offers no way back, since no page reopens the review; its message names the seat to change instead.
It holds on both paths, since a Google Form market publishes results too ([ADR 0022](../../adr/0022-the-vendor-page-is-signed-in.md)).
Taking it, the phase writer sets a form market's `applicationsStopped` (`taking_applications_update`), so applying stays closed; Reopen for editing and entering the stage from `draft` clear it.
The stored run is kept, and out of date by the `review` group of [what it was made from](made-from.md) until tables are allocated again.
`AssignmentNotBeforeReviewGuard` (`assignment_after_review`), an entry invariant on `market_days` ahead of `ResultsPublishedGuard`, refuses going live on that run, its fix "Allocate tables"; it reads only the `review` group, never the approved applications.
Publish results already waits on any out-of-date run, so a market meets it only before publishing, where it names the fix that comes first: allocate tables, then publish them.

**The read and the move cannot disagree about a move.**
`transition_verdicts` calls `evaluate_transition`, the function the endpoint runs, so the rail disables a refused move and names its first blocker before the click.
The endpoint's 409 stays, for a market that changed between the read and the click.

**A market is created only through `create_owned_market` and moved only through `take_move`.**
`POST /markets` creates through the one and the transition endpoint moves through the other, and the operator's seeder ([`back-end/seed_test_markets.py`](../../../back-end/seed_test_markets.py)) calls both, so nothing makes a market someone else owns or takes a move unjudged.
`create_owned_market` also holds the one gate on creating a market: it refuses an organization that is not approved before it writes anything, so the route, the seeder and every later caller meet it ([organization approval](organization-approval.md#the-gate), [only an approved organization creates markets](../../business/rules/only-an-approved-organization-creates-markets.md)).
A Google Form market's first import moves it through `take_move` too (`csv_import.enter_review`).
`take_move` asks nothing about who is moving the market: the endpoint, and the seeder, ask the table's Move the phase row first, and the import's endpoints its Import applications row ([the market's actions](market-actions.md)).
It records the move through the recorder its caller passes: the endpoint's asking of Move the phase, or the unasked recorder the first import and the seeder open, each with its reason ([the market's history](../data/history.md)).

**A rule about phases that is not about a move does not belong here.**
The registry is validated against the transition table and is for transitions, so the phases an organization cannot be deleted in are `BLOCKING_PHASES` in `api/organizations.py` ([when an organization may be deleted](../../business/rules/when-an-organization-may-be-deleted.md)), and the phases the import runs in are `IMPORT_PHASES` in [the CSV import](csv-import.md).

**`Market.phase` is server-owned.**
A new market starts at `draft` ([a new market](../data/market-document.md#a-new-market)), and `apply_phase_transition` is the only writer on an existing market: one update through [the market write](market-write.md), which holds the stored phase as read, that sets `phase`, `isDraft`, the form's `publishedAt` (`finalization_update`) and whether applications are stopped (`taking_applications_update`), and pushes the [phase record](phase-record.md)'s entry.
The market write's refusal, `MarketChanged`, is answered in the rail's terms from the market it carries: a request that finds the market moved under it gets `PhaseChangedUnderRequest`, a `ConflictError` whose `body()` is the endpoint's 409: `phase_changed`, the phase it is in now, the phase asked for, and one blocker telling the organizer to reload.
A move whose guard read a fact another write changes without moving the phase holds that fact at its value as read too (`_what_the_move_stood_on` names the keys): Back to review holds `resultsPublished`, which its guard read unset, since Publish results writes it in place ([ADR 0021](../../adr/0021-the-review-reopens-until-results-are-published.md)), and Open applications holds the form's revision, `formRevision`, and the plan's, `planRevision`, since its guards judged the form and the plan as read and a form or a plan save writes them without moving the phase ([the form's revision](market-write.md#the-forms-revision), [the plan's revision](market-write.md#the-plans-revision)).
When the phase stayed and that fact changed, the request gets `MoveBlockedUnderRequest`, a 409 shaped as the guards' own, `preconditions_not_met` with the blockers the move meets now, or, when they all pass on the market as it now stands, one blocker `market_changed` saying the market changed and to reload, so the rail never shows a refusal with no reason.
The endpoint catches nothing: that 409, `MoveUnavailable`'s 400 and a market deleted under it (404) reach the [registered handler](../conventions/an-exception-never-reaches-a-client.md#the-handlers), and only the guards' own 409 is built by the endpoint.
Do not add a second copy of that write: the endpoint carried one until E26, which is how stamps drift.

**Leaving draft finalizes the form.**
`draft -> applications` stamps `applicationForm.publishedAt` (giving a market with no stored form one with no custom fields), and a return to `draft` clears it; `draft -> archived`, abandoning a draft, does not stamp, so `publishedAt` says whether the form ever opened, which `phase` alone cannot.

**`offers` is deadlocked, and kept.**
`assignment -> offers` waits on `NoApprovedApplicationsGuard`, and nothing writes the statuses that would clear it; it is a post-MVP phase off the rail's spine, and `market_days` is reached from `assignment` directly.
Its entry invariant is the warning `AssignmentComputedGuard` heeds: a guard must wait on something the product actually writes.

**The assignment's guards ask its lifecycle owner.**
`AssignmentComputedGuard` asks the assignment's lifecycle owner ([`back-end/assignment/lifecycle.py`](../../../back-end/assignment/lifecycle.py), [the assignment's lifecycle](assignment-lifecycle.md)) where the allocation stands, as `ResultsPublishedGuard` and `ResultsNotPublishedGuard` ask it whether results are out, without judging whether a run is out of date, so no guard reads the phase: it refuses nothing allocated, tables assigned by hand alone, and an allocation with no row (T316).
A market published before T316 on tables assigned by hand alone still passes while it holds a row, since `allocation` reads its results as out whatever made its rows, so the rule moved nothing in a running market.
With no row where a run is refused, once results are out or in a market left in Offers, its remedy is "Assign tables" on `assignments`, where a seat is still given by hand.
Its words and remedy are the lifecycle owner's (`assignment/lifecycle.py#unallocated_refusal`), which reads the phase so that no guard does; its verdict is the same in every phase.
The three entry invariants on `market_days` about the assignment (`assignment_computed`, `assignment_after_review`, `results_published`) stay one guard per condition, so the rail names the one that stands; together they pass exactly when the owner's `may_go_live` holds, which `back-end/tests/test_the_allocation_table.py` checks over every allocation.

**`take_move` records the move in [the market's history](../data/history.md)** once it is taken (`move-phase`, the phase before and after, by its recorder's actor); the phase history stays the state the guards read.

## A move that is not taken

`_what_changed_under_the_move` gives the blockers a move meets on the market as it now stands, its phase unmoved: what its guards say now or, when they pass, that the market changed under it, so the rail still says why the move was not taken and to reload.
When a step after the move fails, the error is logged by its type and frames and never its message, since a database error's message can quote a document it touched.
The move's own entry is recorded after the sweep, so it counts the offers it turned to refusals: no entry of their own says who refused those vendors.

## Why

The guards are where the product's rules about moving a market are kept:

- [The setup settles on leaving draft](../../business/rules/the-setup-settles-on-leaving-draft.md): the three guards on `draft -> applications`.
- [The layout](floorplan-placement.md#the-editor): `LayoutTablesHaveSectionsGuard` keeps a draft whose layout has tables in no section, which no section counts and no vendor can be given, in draft; a table's section settles with the rest of the setup on leaving draft, so this is the last moment it can be put in one or removed (T257).
- [A price follows the table](../../business/rules/a-price-follows-the-table.md#price-groups): `PriceGroupsStandGuard` keeps a price group with a broken condition in draft.
- [Review waits on the review setup](../../business/rules/review-waits-on-the-review-setup.md): `ReviewHighlightsDecidedGuard` and `RejectionRulesDecidedGuard` keep a draft whose organizer has not decided what a reviewer reads first, or the automatic rejections, out of Review.
- [Verdicts settle on entering assignment](../../business/rules/verdicts-settle-on-entering-assignment.md): `route_between` decides whether Assignment still lies ahead, which is when the review is open; `ResultsNotPublishedGuard` keeps the way back to it closed once results are published.
- [Publish results waits for the allocation](../../business/rules/publish-results-waits-for-the-allocation.md): `ResultsPublishedGuard`, and `AssignmentNotBeforeReviewGuard` ahead of it, entry invariants on `market_days`.
- [The form locks at the first application](../../business/rules/the-form-locks-at-the-first-application.md): `NoApplicationsYetGuard` keeps the way back to draft from being a hole in the lock; its message says "already in" and "applied or been imported", words true of both paths, since an imported row was never submitted here.
- [An archived market is read-only](../../business/rules/an-archived-market-is-read-only.md): no edge leaves `archived`.
- [Why a vendor was not placed](../../business/rules/why-a-vendor-was-not-placed.md): `NoAskedForTierWithoutTablesGuard` refuses `applications -> assignment` while an approved applicant waits on a tier with no tables.
- [Needs follow-up](../../business/rules/needs-follow-up.md): `AllApplicationsReviewedGuard` refuses `applications -> assignment` while any application is open or needs a follow-up, naming the two counts apart, its fix "Finish deciding".
  It counts with the review state's owner (`undecided_counts`, [the application document](../data/application-document.md#the-states-and-how-they-are-stored)), whatever spelling an application is stored by, so one stored with no status, or `under_review`, holds it as any open one does.

[ADR 0005](../../adr/0005-phase-is-the-only-lifecycle-state.md) records why the phase is the market's only lifecycle state, and [ADR 0016](../../adr/0016-one-stage-for-applications-and-review.md) why applications and review are one stage.

What the organizer meets of the guards, phase by phase and path by path, is [the market lifecycle](../../business/flows/lifecycle.md).

The glossary concept it serves: [Phase](../../business/concepts/phase.md).
