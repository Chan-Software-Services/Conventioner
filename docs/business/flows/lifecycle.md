---
layer: business
kind: flow
sources:
  - wayfinding/readable-journey/06
  - wayfinding/the-order-of-the-work/01
  - wayfinding/the-order-of-the-work/map
  - wayfinding/what-to-show-and-when/01
  - wayfinding/what-to-show-and-when/02
  - wayfinding/what-to-show-and-when/map
  - brain-dump/2026-10-19#1
  - brain-dump/2026-10-19#2
  - brain-dump/2026-10-19#3
  - brain-dump/2026-10-19#19
  - brain-dump/2026-10-19#20
  - E03
  - E26
  - E31/F01/S01
  - E31/F02
  - E32/F01
  - E32/F02/S01
  - E34/F02/S01
  - E36/F04/S02
  - E18
  - E30/F01/S04
  - E38/F04
  - E38/F15/S04
---

# The market lifecycle at a glance

**Who:** the organizer, as the market's Admin or owner; anyone below Admin sees where the market stands and is offered no move ([what each role may do](../rules/what-each-role-may-do.md)).
**Where:** the phase rail, under the market bar on every market screen.
**Serves:** [The market's phase says what to do next](../intents/the-markets-phase-says-what-to-do-next.md).

A market is always in exactly one phase, and the phases are the same on both intake paths: Draft, one stage where applications arrive and are reviewed at once, Assignment, Market Days, Archived.
The stage is stored as `applications` and named by the path ([ADR 0016](../../adr/0016-one-stage-for-applications-and-review.md)): a market whose vendors apply on its own page (the online path) reads Draft, Applications, Assignment, Market Days, Archived; a market whose vendors apply on the organizer's own Google Form (the Google Form path) reads Draft, Review, Assignment, Market Days, Archived.
The online path enters the stage by opening applications; the Google Form path by its first import, confirmed and written, which takes the move itself.

The rail offers the one next step as its main button, and every other move behind "More…".
A move the server would refuse is drawn disabled before the click, with its first blocker beside the move in the menu, and as the rail's sentence for someone who may put it right.
When that blocker names a page that fixes it, the main button becomes the fix ("Add a location") and leads there, with the move beside it as the step after.
The fix is offered only to someone the market's table lets take the remedy's action ([what each role may do](../rules/what-each-role-may-do.md), T142), and only while the server would take it: no Allocate tables where a run is refused, and no Publish results while results wait (T316).
A move that loses a race with another change still answers with a red "Cannot proceed:" panel under the rail.
Every move lands on the page where the new phase's work is done, forward or back.
Every rule about moving a market lives with [the guards](../../implementation/modules/guards.md); how the rail draws it is [the phase rail](../../implementation/modules/phase-rail.md).

**Status:** Works (read from the code and specs as of T207: `back-end/guards.py`, `front-end/src/utils/marketGuide.ts`; `phase-rail.spec.ts`, `every-move-lands.spec.ts`, `a-blocked-step-offers-its-fix.spec.ts`, `what-to-show-and-when.spec.ts`, `market-journey.spec.ts`, `back-to-review.spec.ts`).

```mermaid
stateDiagram-v2
    [*] --> draft : Create market
    draft --> applications : Open applications / the first import
    applications --> draft : Reopen for editing
    applications --> assignment : Begin assignment
    assignment --> applications : Back to review, until results are published
    assignment --> market_days : Publish market
    assignment --> offers : Send offers (planned, E05)
    offers --> market_days : Publish market
    market_days --> archived : Archive market
    note right of archived : Every phase except archived can go straight to Archive market
```

On the Google Form path the move into Review waits on an import, so the rail's main button in Draft is the fix "Import responses", with "Begin review" disabled beside it; the import takes the move once its rows are written ([review needs an import](../rules/review-needs-an-import.md)).
Inside the stage, More… also offers what is not a move: "Redo import" on the Google Form path, and "Stop taking applications" or "Take applications again" on the online path ([taking applications](taking-applications.md)).

From Assignment, More… offers "Back to review" until results are published ([ADR 0021](../../adr/0021-the-review-reopens-until-results-are-published.md)).
It asks first, in a dialog that says what it does: the review opens again, its verdicts and automatic rejections can change, the tables allocated so far are kept but must be allocated again before results are published, a seat placed by hand stays even for a vendor then rejected, and on the online path applications stay closed.
Confirmed, the market is back in the stage on the Applications tab, with the review open again; on the online path the vendor page takes no applications until the organizer chooses "Take applications again".
The review stays closed while the market sits in Assignment ([verdicts settle on entering assignment](../rules/verdicts-settle-on-entering-assignment.md)).

## The phases

| Phase (online path / Google Form path) | What happens here                                                                            | Page it opens on                                  | Forward step                                                      | More…                                                                                                 |
| -------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Draft / Draft                          | Plan the market, build the form                                                              | Market Setup                                      | Open applications / Import responses (the fix), then Begin review | Archive market                                                                                        |
| Applications / Review                  | Online applications arrive and are reviewed as they do / every imported response is reviewed | Applications                                      | Begin assignment                                                  | Stop taking applications or Take applications again / Redo import; Reopen for editing, Archive market |
| Assignment / Assignment                | Set the rules, run, adjust by hand; on the online path, publish results                      | Settings, then Assignments once run               | Publish market                                                    | Back to review (disabled once results are published), Archive market                                  |
| Offers (planned)                       | Vendors accept or refuse                                                                     | Assignments once one is assigned, else Settings   | Publish market                                                    | Archive market                                                                                        |
| Market Days / Market Days              | Vendors check in                                                                             | Attendance                                        | Archive market, once every date has passed                        | Archive market, until then                                                                            |
| Archived / Archived                    | Read only                                                                                    | Assignments if it was assigned, else Market Setup | none                                                              | none                                                                                                  |

That a stored market is in one of these phases, or in a retired one the app still reads, is one of [the integrity invariants](../../implementation/data/integrity-invariants.md#markets).

"Send offers" is never offered: Offers is a planned phase off the rail, which draws it only for a market actually in it.

## What the rail says

One sentence per phase and path names the one next step and, for someone who may take its action, links to the page where it is done ([the market guide](../../implementation/modules/market-guide.md), [what each role may do](../rules/what-each-role-may-do.md)).
When the server would refuse that step, the sentence is its first blocker for someone who may put it right, or for everyone when it is a plain fact, such as "There are no applications for this market.", so the organizer reads what is wrong before trying.
In Draft the form comes before Review setup: while the form has none of the organizer's own questions, it was not started from a Google Form's responses, and Review setup's decision is what the step waits on, the sentence says "Your form asks only the essential questions so far." and leads to drafting from the Google Form's responses or to Your questions, then names the open decision (T260).

| Phase                         | Online path                                                                                                                                                                             | Google Form path                                                                                                        |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Draft                         | "Plan the market and its application form, then open applications."                                                                                                                     | "To begin review: Nothing has been imported yet. Import your Google Form's responses first.", once the plan is complete |
| Applications / Review         | "Applications are open on your vendor page: review them as they arrive. Every application is decided: Begin assignment.", or, stopped, "Your vendor page is not taking applications. …" | "Every imported response is here. Every application is decided: Begin assignment."                                      |
| Assignment, nothing run       | "Set the rules and allocate tables.", and with tables assigned by hand alone "Set the rules and allocate tables. The tables you assigned by hand are kept."                             | as the online path                                                                                                      |
| Assignment, run               | "Check the assignments, then publish the market: that opens check-in on Attendance, and cannot be undone."                                                                              | as the online path                                                                                                      |
| Assignment, results published | "Results are published, so the assignments are settled. Publish the market to open check-in on Attendance; that cannot be undone."                                                      | as the online path                                                                                                      |
| Market Days                   | "Print each day's roster, then check vendors in at the door.", and once every date has passed "The market has run. Archive it to keep it as the record of what happened."               | as the online path                                                                                                      |
| Archived                      | "Archived: the record of what happened stays on its vendor page." for a market that ran, else "Archived: this market is the record of what happened."                                   | as the online path                                                                                                      |

Someone whose role the step is not reads instead what they may do there, and is led to it: a Viewer in Draft reads "The market is being planned. Read its plan on Market Setup.", in the stage what the stage is and "Read where each application stands." (on the Google Form path, "each response"), in Assignment that tables are not allocated yet or are, or that results are published, at the door "Follow who has checked in at the door.", and once every date has passed "The market has run. Who came is on Attendance." (E38/F15/S04).
This holds while the step is refused too: what would refuse it, such as an application still waiting or a form market's results not yet published, is told only to someone who may put it right, save a plain fact that asks nobody to do anything.
An Editor in Assignment before results are published may change the seats but publish neither the results nor the market, so reads "Check the assignments; the results are published by whoever may publish them.", on both paths.
It never says what they may not: the line under the rail says that once.
Each sentence, word for word, is in [the market guide](../../implementation/modules/market-guide.md).

Every tab stays on the bar from Draft to the end, on both paths.
A tab whose page has no work yet says when it will: Applications in Draft ("Applications arrive here once they open.", or on the Google Form path "Responses arrive here with your first import, which begins review."), and Attendance until the market is published ("Opens when the market is published.").
The note stands in for the tab's pages only, never for a flow it holds, so the first import opens from Draft.
Assignments, Vendors and Payments say "Nothing assigned yet." until a table is assigned, by a run or by hand ([the assignment and its result](assignment-and-result.md)).
The setup, the form and the assignment rules each say they are settled where they are edited, in the server's own words.

## What refuses a move

Each refusal is a blocker line under the rail and beside the move, before the click.

| Move                                                | Refused when                                                                                                                               | It says                                                                                                                                                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Leaving Draft (Open applications, the first import) | The plan has no dates, or a date has passed                                                                                                | "This market has no market dates. Pick them on Market Setup's calendar." / "N of this market's dates have already passed: …"                                                                          |
| Leaving Draft                                       | The plan has no location                                                                                                                   | "This market has no location. Add one on Market Setup."                                                                                                                                               |
| Leaving Draft                                       | The plan has no tables, or a tier has none                                                                                                 | "This market has no tables yet. Add a section with tables on Market Setup." / "Tier X has no tables. …"                                                                                               |
| Leaving Draft                                       | A location's layout has tables in no section                                                                                               | "Upper Hall's layout has 3 tables in no section. Put them in a section or remove them."                                                                                                               |
| Leaving Draft                                       | The form asks nothing: no custom field, and the plan offers no dates, no tiers and fewer than 2 sections                                   | "The application form asks nothing. …"                                                                                                                                                                |
| Leaving Draft                                       | Nothing says what a reviewer reads first: no answer the market asks is marked to lead the card, and "Nothing leads the card" is not chosen | "Nothing says what a reviewer reads first. On Review setup, tick the answers that lead the card, or choose Nothing leads the card."                                                                   |
| Leaving Draft                                       | The automatic rejections are not decided: no rule rejects an answer, and "No automatic rejections" is not chosen                           | "The automatic rejections are not decided. On Review setup, add a rule that rejects an answer, or choose No automatic rejections."                                                                    |
| Leaving Draft, on the Google Form path              | Nothing has been imported: the first import, written, is the way in                                                                        | "Nothing has been imported yet. Import your Google Form's responses first."                                                                                                                           |
| The stage → Draft                                   | Any application exists, imported or applied                                                                                                | "N applications are already in, so this market cannot return to draft. …"                                                                                                                             |
| Assignment → the stage (Back to review)             | Results are published                                                                                                                      | "Results are published: applicants have read whether they have a table, so the review cannot reopen. To change who has a table, place or free a seat on Assignments."                                 |
| The stage → Assignment                              | Any application still Open, Under review or needing a follow-up; or none at all                                                            | "N applications are still open…" / "N applications need a follow-up…" / "There are no applications for this market. …"                                                                                |
| The stage → Assignment                              | An approved applicant named a tier that has no tables                                                                                      | Names the tier and the applicants                                                                                                                                                                     |
| The stage → Assignment, and into Market Days        | A hand placement names a seat the plan no longer has                                                                                       | Names the vendor, table and date                                                                                                                                                                      |
| Assignment → Offers                                 | Any application is still Approved (always true today: M1)                                                                                  | "N applications are still approved but not yet assigned or unassigned. …"                                                                                                                             |
| Into Market Days                                    | No assignment is stored                                                                                                                    | "No tables have been allocated for this market, so its vendor page could not tell anyone where to stand. Allocate tables first."                                                                      |
| Into Market Days                                    | Only tables assigned by hand are stored                                                                                                    | "Only tables assigned by hand are stored, so every other approved vendor would read that they did not get one. Allocate tables first: allocating keeps the tables you assigned."                      |
| Into Market Days                                    | Results are published and every seat has been freed                                                                                        | "Nobody has a table, so this market's vendor page could not tell anyone where to stand. Results are published, so tables are not allocated again: assign each one by hand."                           |
| Offers → Market Days                                | Nobody has a table                                                                                                                         | "Nobody has a table, so this market's vendor page could not tell anyone where to stand. The table allocation for this market is settled, so tables are not allocated again: assign each one by hand." |
| Into Market Days, on either path                    | Results are not published                                                                                                                  | "Vendors have not been told whether they have a table. Publish the results before the market goes live."                                                                                              |

Moves that cannot be undone (Publish market, Archive market) open a confirmation dialog focused on Cancel, and so does Back to review, which can be undone but costs the allocation.
On the online path, Open applications first offers the reviewers to someone who may choose them.
Every other move fires on one click.
Covered by:

- `back-to-review.spec.ts`
- `phase-state-machine.spec.ts`

## Where the check-in address lives

Once a market has a vendor page, the rail carries the market's two addresses as chips between the spine and the moves, each with Copy: "Market page", the market's own address, `/<market>`, for anyone, and "Vendor page", `/<market>/vendor`, the address vendors use, from applying or their result to checking in with the door code where the market lets them.
The chips stay on an archived market that ran, whose vendor page stays up as its record ([an archived market that ran stays a record](../rules/an-archived-market-that-ran-stays-a-record.md)); a Google Form market has none before its results are published or it reaches its market days, since they would lead to pages that do not exist yet.
A form market has them from the first phase after Draft ([a gated market answers as absent](../rules/a-gated-market-answers-as-absent.md)).

The spine, the addresses and the moves share one row at the organizer's screen width; where the row cannot hold them, the addresses and the moves take a second row together ([the phase rail](../../implementation/modules/phase-rail.md)).
A market that leaves the spine freezes it at the furthest phase it reached and says in words what became of it, such as "It was published and ran its market days.": a struck-through spine alone reads as stopped, not as archived.
Covered by:

- `market-remembers-phases.spec.ts`
- `the-rail-addresses.spec.ts`

## Why the phases are the order of the work

The phases are the order in which a market is built and run, and the rail reads that order from the phase machine rather than from a list of its own ([the phase rail](../../implementation/modules/phase-rail.md)).
The screens follow the phase rather than standing beside it as peers: a move lands on its phase's page, the bar's dot marks the tab the market is worked on now, and a tab out of its phase says when it will matter.
The market's state is the phase alone; a tab is a place to look, never a state.

`draft` holds two stages, in order: the plan, then the form built from it.
The form's essential questions offer exactly what the plan holds, so the form has nothing to ask until the plan does; no phase sits between the two, because both are the organizer's own work before anyone applies, and Market Setup shows the order instead ([planning the market](planning.md)).
The assignment rules (priority and options) and Assign belong to the Assignment tab, not to Market Setup: a priority rule names a question of the form, so it cannot be written before the form exists, and Assign runs only in `assignment` ([assign runs only in assignment](../rules/assign-runs-only-in-assignment.md)).

## Superseded

- Every earlier stage was to stay editable in later phases, the plan included (wayfinding/the-order-of-the-work/01); the setup settles on leaving draft instead ([the setup settles on leaving draft](../rules/the-setup-settles-on-leaving-draft.md), E31/F01).
- The Google Form path was to say "Start Collecting" and "Done Collecting" and stop in Applications Open and Applications Closed, with Import still open in both (wayfinding/what-to-show-and-when/02); it then stopped in Import, left Draft with "Import responses" and stepped through Applications Closed into Review (E32/F02/S01).
- Applications Open, Applications Closed and Review were three phases, with Close applications, Begin review, Reopen applications and Import more responses between them; they are one stage, closing applications is a fact about the form, and a late export is a Redo import (E38/F04, [ADR 0016](../../adr/0016-one-stage-for-applications-and-review.md)).
- Every tab out of its phase was to carry a read-only line of its own, such as "Fixed when applications opened" on Market Setup and "Decided; the assignment works from these" on Applications (wayfinding/what-to-show-and-when/02); the phase alone gives a line only to Applications and Attendance, and the locks the server owns say so where they apply.

## The rules it obeys

- [The setup settles on leaving draft](../rules/the-setup-settles-on-leaving-draft.md): the three blockers on leaving Draft.
- [Review waits on the review setup](../rules/review-waits-on-the-review-setup.md): the two Review setup decisions leaving Draft asks for, each "none" one click.
- [The form locks at the first application](../rules/the-form-locks-at-the-first-application.md): the way back to Draft closes at the first application.
- [Intake mode decides how vendors arrive](../rules/intake-mode-decides-how-vendors-arrive.md): which path, and so which names and moves.
- [Verdicts settle on entering assignment](../rules/verdicts-settle-on-entering-assignment.md).
- [Publish results waits for the allocation](../rules/publish-results-waits-for-the-allocation.md): the last blocker into Market Days; where the allocation stands is [the assignment's lifecycle](../../implementation/modules/assignment-lifecycle.md).
- [An archived market is read-only](../rules/an-archived-market-is-read-only.md), and [an archived market that ran stays a record](../rules/an-archived-market-that-ran-stays-a-record.md).

The paths that walk this lifecycle are [the Google Form path](the-google-form-path.md), [the online path](the-online-path.md) and [the mixed path](the-mixed-path.md); its gaps worth a spec are in [walking the flows](../../implementation/testing/walking-the-flows.md#coverage-map).
