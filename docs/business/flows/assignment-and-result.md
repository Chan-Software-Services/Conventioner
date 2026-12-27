---
layer: business
kind: flow
describes:
  - front-end/src/components/NothingAssigned.vue
  - front-end/src/components/ResultFilterBar.vue
  - front-end/src/components/ResultStatistics.vue
  - front-end/src/components/ResultSummary.vue
  - front-end/src/components/application/PublishResults.vue
  - front-end/src/components/market/MarketAssignmentTab.vue
  - front-end/src/utils/download.ts
  - front-end/src/utils/resultFilters.ts
  - front-end/src/utils/resultStatistics.ts
  - front-end/src/utils/satisfactionPercent.ts
  - front-end/src/utils/useResultFilters.ts
  - front-end/src/views/ResultView.vue
sources:
  - brain-dump/2026-10-19#16
  - brain-dump/2026-10-19#18
  - wayfinding/the-assignment-tab/01
  - wayfinding/the-assignment-tab/02
  - wayfinding/the-assignment-tab/map
  - E12
  - E22/F02
  - E22/F03
  - E31/F03/S05
  - E27
  - E34/F05/S01
  - E35/F02/S01
  - E35/F03
  - E36/F02/S03
  - E36/F04
  - bug/7
  - bug/23
  - bug/39
  - bug/42
  - E09/F02/S01
  - E28/F02
  - E28/F02/S01
  - E35/F03/S01
  - E35/F03/S02
  - E38/F08/S01
  - E38/F08/S02
  - E38/F05/S01
  - E38/F15/S04
---

# The assignment and its result

**Who:** the market's Editor, Admin or owner sets the rules and runs the assignment; publishing results is an Admin's ([what each role may do](../rules/what-each-role-may-do.md)).
**Where they start:** the Assignment tab, which [Begin assignment](review.md#i5-begin-assignment) lands on.
**Serves:** [Every approved vendor gets a table by the market's rules](../intents/every-approved-vendor-gets-a-table-by-the-markets-rules.md) and [Results go out once, and settle the allocation](../intents/results-go-out-once-and-settle-the-allocation.md).

The Assignment tab holds four pages: Settings (the rules and the run, headed "Assignment settings", [`MarketAssignmentTab.vue`](../../../front-end/src/components/market/MarketAssignmentTab.vue)), Assignments ([`ResultView.vue`](../../../front-end/src/views/ResultView.vue), by table, under its summary, [`ResultSummary.vue`](../../../front-end/src/components/ResultSummary.vue)), Vendors (by vendor, [vendors](vendors.md)) and Payments (what the seats are owed and who has paid, [payments](payments.md)).
What the rail says before a run and after it, to whoever may take the step, to an Editor who may change the seats but not publish, and to a Viewer, is in [the lifecycle's table and the lines under it](lifecycle.md#what-the-rail-says) (E38/F15/S04).
**Setting the rules and running them is one page; reading and changing what they produced is another.**
The tab is called Assignment because that is the organizers' word for the whole job, and its pages are named for what they hold: Settings sets the assignment rules, and what the solver produces is the table allocation, read on Assignments as assignments ([Assignment](../concepts/assignment.md)).
Its heading says "Assignment settings", so it is not taken for the market's own settings on Market Setup.
The rules and the run sit on this tab rather than in the plan: a priority rule names a form question, which the plan comes before, and is most meaningful once applications are in, and the server refuses a run outside Assignment, so in the plan the button would stand disabled on the market's earliest page.
An organizer's result is who sits where, which is the tables; so Assignments is the tables, with every seat editable in place, under a summary strip of the figures that sum them up, and the old Tables screen is Assignments (its address redirects there, and the old Assignment and Result pages' addresses redirect to Settings and Assignments, [every market page has an address](../../implementation/conventions/every-market-page-has-an-address.md#old-addresses)).
Assignments fits a phone, since the vendor drawer's "Change assignment" at the door leads there: its figures stack, its filters wrap, a half table's two seats stand one under the other, and every seat's control is a thumb's target (T142).
There each figure of the strip is a row a thumb's target tall, so the unassigned link is a target among rows of its own height, its count and word kept on one baseline by a span of their own, and the actions wrap under the figures.
The search takes a row of its own there and each picker grows to fill its row, two sharing one where both fit, as Tier and Table do, while a date or a section's name takes a row to itself; a filter's chip is a thumb's target tall.
Allocating tables lands on Assignments.
Allocating tables again asks nothing: every hand assignment is kept as a pin, the button says so before the click ([J9](placing-by-hand.md#j9-allocate-tables-again-keeping-hand-assignments)), and in Assignment nothing has yet been sent to anyone.
Before the first run Assignments, Vendors and Payments say "Nothing assigned yet." with a link, "Set the rules and allocate tables", or, where the server refuses a run, why, in its words (`assignRefusalReason`); where a run can still happen the tables are drawn below it, so a seat can be given first.
The three say it through one component ([`NothingAssigned.vue`](../../../front-end/src/components/NothingAssigned.vue)), so each says it once and in the same words, and after a refusal the link reads "Set the rules".
The refusal's sentence is drawn with a space after it inside its own interpolation, since Vue condenses away the whitespace a template leaves after it, which would run the sentence's full stop into the link.
Where the server refuses a run and nothing is stored, no tables are drawn, since a grid of empty tables would read as an assignment that came out empty (E31/F03/S05); the two settled markets below are the exception, for whoever may assign.
Once results are published and every seat has been freed, Assignments says instead "Nobody has a table. Results are published, so tables are not allocated again: assign each one below by hand." and draws the tables for whoever may assign (without the last clause, and no tables, for anyone else).
A market left in Offers with nothing stored reads the same with "The table allocation for this market is settled, so tables are not allocated again" in place of the results' clause (`marketPage.ts#settledBy`, T316), since the server's refusal there points at Assignments itself.
That the allocation is settled is the server's word, not the phase's: the page reads it off the served going-live blocker, `assignment_computed`, whose remedy there is "Assign tables" on Assignments rather than "Allocate tables" on Settings.
Neither of these two settled lines offers a link: the server's refusal points at the page the organizer is already on, and once results are published "Set the rules" would offer rules that are settled.

How the solver assigns vendors is [the assignment solver](../../implementation/modules/assignment-solver.md); changing a seat by hand is [placing by hand](placing-by-hand.md).

**Task:** "Give each approved vendor their tables, putting current students first, and no vendor more than 3 days."

## J1. Priority rules

**Status:** Works (walked live; a multi-select and a blank answer read from the code as of E34/F05/S01).
Under "Assignment priority", "Add a rule", choose a question (form questions with a fixed set of answers, "When the application arrived", "Application type"), then add answers best first; unlisted answers sort last, or where "<All others>" is placed.
A question that measures (a date, a number) asks which end comes first instead of a list of answers.
An applicant who chose several answers is placed by their best; one who answered nothing sorts behind everyone who did.
Rules apply in order; "×" (a button named "Remove rule N") removes one.
The full order of turns is [priority and tie-breaks](../rules/priority-and-tie-breaks.md).
Covered by:

- `market-pipeline.spec.ts`
- `the-assignment-tabs-pages.spec.ts`
- `the-rules-table-lines-up.spec.ts`

## J2. Assignment options

**Status:** Works (walked live; the blank share read from the code as of E27, `assignment-options.spec.ts`).
Under "Assignment options", "Max assignments per vendor" ("The most dates any one vendor can be given. Leave blank for no ceiling.", at most the number of market dates) and "Max half table proportion per section (%)" (0 to 100; "Leave blank for 30%, the default.").
"Allocate tables" stays disabled only while a value is out of range: "Correct the assignment rules above to allocate tables."
Covered by:

- `assignment-options.spec.ts`

### J2a. No ceiling on dates

**Status:** Works (re-walked live on 2026-10-03; bug 7).
Leave "Max assignments per vendor" blank ("No ceiling") and run with no limit ([the ceiling on dates per vendor](../rules/max-assignments-ceiling.md)).
A ceiling was once required, which kept "Allocate tables" disabled on every market that left it blank, one started from a Google Form whose proposal said "No limit" among them (bug 7).
Covered by:

- `assignment-options.spec.ts`

## J3. Allocate tables

**Status:** Works (re-walked live on 2026-10-03, with and without tiers; bug 23).
"Allocate tables" lands on Assignments.
A rule edit not yet saved is saved first, and one that did not save stops the run, whose error says "The tables were not allocated, because the plan did not save. " and the reason, so the run never reads older rules ([the plan's autosave](../../implementation/modules/plan-autosave.md), T271).
Dates fill one at a time, in the order the plan holds them, so later days can end up nearly empty; that is known behaviour, kept as it is (bug 39, [dates fill one at a time, in the plan's order](../rules/dates-fill-in-calendar-order.md)).
An allocation that would break a vendor's answers or seat two vendors at one seat is never kept: the run is refused with the generic failure line, "Something went wrong on our side. Try again in a moment.", and the stored assignments stay as they were ([what a correct assignment is](../rules/what-a-correct-assignment-is.md#where-it-is-kept)).
Covered by:

- `market-pipeline.spec.ts`
- `the-result-page.spec.ts`
- `untiered-plans-assign.spec.ts`

### J3a. Refused: an approved application is incomplete

**Status:** Works (walked live; the links read from the code as of bug 42's fix).
The whole run is refused: "N approved applications cannot be assigned until their answers are complete:", naming each applicant, each name a link to their application ([an incomplete application refuses the run](../rules/an-incomplete-application-refuses-the-run.md)).
Only the run is: an assignment already stored still shows on Assignments, its summary and grid, and each vendor's drawer, and before one exists the drawer reads nobody placed (T139).
The page once left this refusal unhandled, so the button did nothing and the page said nothing.
Covered by:

- `a-refused-run-says-who-and-where.spec.ts`
- `a-stored-assignment-reads-with-an-answer-missing.spec.ts`

### J3b. Refused outside the Assignment phase

**Status:** Works (code; the published case read from the code as of E36/F04/S02).
The button is disabled with the reason; the server refuses too, in every phase but Assignment and in Assignment once results are published ([assign runs only in assignment](../rules/assign-runs-only-in-assignment.md)).
That reason stands in place of the line about the two assignment options, since a market that may not be assigned at all is not waiting on them.
Whether a run may happen is the server's word alone, the served answer for the assign action (`actionRefusals`) and then the served `assignRefusalReason`, and never read from the phase, so Settings offers nothing to press before the market is read.

## J4. Read the result

**Status:** Works (walked live; the search, the statistics, the download and the marks read from the code as of E35/F02/S01, E35/F03 and E36/F02/S03).

1. Summary: "N of M approved applicants assigned" (M every approved applicant, the vendors added by hand included, N those of them with an assignment), "N of M table-days used", "N unassigned" (those of them with none, a vendor added by hand included; links to Vendors filtered to the same vendors), "N% satisfaction"; under it, "A table-day is one table on one market date. Satisfaction is the share of the dates vendors asked for, and could have had, that they got."
   Satisfaction is a whole percent rounded down ([`satisfactionPercent.ts`](../../../front-end/src/utils/satisfactionPercent.ts)), since rounding to the nearest showed a run that missed one date in 210 as "100%"; a small nudge before the rounding keeps a score that is a whole percent, but lands a hair below it in floating point, from losing that percent.
   Where no vendor could be scored the server sends no score ([the assignment solver](../../implementation/modules/assignment-solver.md)), and the strip says "Not applicable" rather than "0%", which would read as a run that satisfied nobody; until the statistics arrive every figure of the strip, satisfaction among them, reads "…".
   The strip asks for its statistics when the market's stored assignment or plan changes, not whenever the store replaces the market object, which it does on every re-read: a re-read that changes neither asks nothing and repaints nothing, and a seat change or a run changes the stored assignment, so the store's re-read after it is all the strip needs to follow.
2. "Statistics" opens a panel under the strip, closed by default and held in the address, rather than a dialog, since it is reading and not a job: a card per question (per date, section, tier and table size), each answer a row with its count, its share of all assignments and a bar against the largest in its card, every row a filter of the tables.
   The panel ([`ResultStatistics.vue`](../../../front-end/src/components/ResultStatistics.vue)) leaves the tables it describes in view beneath it; being in the address, it is still open after a refresh, and a row is a link that sets its filter there and keeps the page's others, so Back undoes it.
   The counts are the server's; the two halves of a shared table are counted as one table size, as the Table filter knows them ([`resultStatistics.ts`](../../../front-end/src/utils/resultStatistics.ts)).
   "Assignment history" ([J13](placing-by-hand.md#j13-assignment-history)), for whoever may read the market's history, and "Download CSV" ([`download.ts`](../../../front-end/src/utils/download.ts)), whose columns are Name (the name the vendor chose, else their full name), Full name, Email and Approval ("Approved", or "Not approved" for a seat given by hand to someone the review did not approve), then one per date holding "<table> - <table choice>" where they sit that day.
   The history is offered before a run as after one, since a hand placement made before the first run is history too and reading it changes nothing.
   While nothing is assigned the row holds "Assignment history" alone, under "Nothing assigned yet.", and it is the same button there as in the strip, so a hand placement landing while the history is open still gives the focus back to it on the close.
3. "Search" ("Name, business, email or table") keeps the tables whose label matches, or that seat a vendor matching by address, by either name, by their business name, or by a short answer (80 characters or fewer) to one of the form's text or email questions, such as a business name, a business email or a handle; a choice, a number or a date is shared by many and finds nobody.
   A whole address matches that vendor alone, and the search is kept in the address as typed (`?search=`).
   Filters by Date, Section, Tier and Table, shown as removable chips with "Clear all"; "N of M tables" and counts of assigned, partial and empty tables, each a filter of its own and each counting what the search and every filter but the status itself keep ([`resultFilters.ts`](../../../front-end/src/utils/resultFilters.ts)).
   A count leaves out the status filter so that choosing "empty" does not turn the assigned and partial counts to 0.
   One bar draws the pickers and the chips on Assignments and on Vendors ([`ResultFilterBar.vue`](../../../front-end/src/components/ResultFilterBar.vue)), and the search on Assignments alone, Vendors' search being a field of its own under the same address key; a date, section, tier or table size set on one page is still set on the other through the page row's links (`placeFilterQuery`); each page says which filters the bar offers (`filtersBeside`), and one it does not offer draws neither a picker nor a chip in it, so nothing in the bar claims to narrow a list it does not.
   A market planned without tiers has nothing to filter by tier, so the bar draws no Tier picker there (bug 23).
   A filter's chip is a button, which removes the filter, so the bar draws it by a rule of its own and not as the `.chip` primitive, which is a label.
   Choosing a count filters to its tables and choosing it again lets go; a chosen count is ticked, its words bold, since its fill already says which status it is.
   A count of zero is drawn in the empty count's neutral fill, whichever status it counts, and cannot be chosen unless it is the filter in force, which it lets go: a zero is nothing to act on, the partial count's amber at zero drew the eye to a problem that was not there (E14/F02/S03), and "0 assigned" in the green that says done would mislead the same way.
   Its words stay `--mm-black`: a count is quietened by its fill, never by a lighter ink, since the muted ink falls short of AA on the beige ([the contrast contract](../../design-system.md#the-contrast-contract)).
   Each count carries a 1px border, in its own fill where it needs none, so the three are one height.
   "N of M tables" and the three counts are in tabular figures (E15/F01/S03), since Outfit's 0, 1 and 2 are of different widths.
   The table search and the placement dialog's vendor lists ask the same test of a vendor (`vendorFound`), so the same words find the same vendors on each.
   Assignments and Vendors read and write their filters in the address ([`useResultFilters.ts`](../../../front-end/src/utils/useResultFilters.ts)), so a filtered view is a link: a filter is set by replacing the query, never held in a ref beside it.
   "Clear all" drops the filters, the Assignments page's search among them, and nothing else the address holds, an open vendor say, and on Vendors, whose search is a field of its own, it keeps the search.
   There is no list of the free tables: the grid's empty filter shows them where they are.
4. Tables by date then section; each seat shows its occupant's name, or "Vacant" (half a table) / "Unassigned" (a whole free table); a seat held by someone not approved is marked "Not approved".
   A seat is drawn on the side the server's read gives it, so a lone occupant of the right half is drawn on the right.
   A table someone sits at is badged with its table size, and an empty table with none, since an empty one was once badged "FULL TABLE" (bug 43).
   Sections are ordered by tier, as the plan orders its tiers, then as the plan lists its sections, one the plan does not name following by name, and tables by number, "A 2" before "A 10"; the placement dialog's lists read the same order.
   By name alone a date led with "Courtyard", a Bronze section, ahead of the sections of the higher tiers (E30/F01/S05).
   A name opens the [vendor drawer](vendor-drawer.md).
   A section shows its first 20 tables and "Show all 31 in Gold Hall", which unfolds it in place, and one "Show all 59 tables" above the groups, drawn only while a section on the page passes 20, unfolds them all, so a day can be scanned and still be read whole or searched with the browser's find.
   A fold stays through a placement, a swap, a re-read and a filter, and lasts until the page is left, and a re-read leaves the tables up until the new ones come, so a placement keeps the page where it was, and until they come a seat's press opens nothing; a filter that leaves a section 20 tables or fewer shows every match and no button.
   The tables up through a re-read are the ones read before it, so a dialog opened on one then would act on who held the seat as last read.
   Moved to another market, the page says "Loading tables…" at once and never shows the last market's tables.
   A re-read that fails keeps the tables as last read and says "Could not update. The tables are as they were last read." above them, with "Try again", until the next read is asked.
   That line takes no margin of its own, so the page's gap alone sets it as near the tables as the summary above it, and its sentence wraps in even lines (`text-wrap: balance`) on a phone, rather than leave one word alone on the last.

Covered by:

- `a-search-on-the-results.spec.ts`
- `lists-at-scale.spec.ts`, sections of 31 and 28 tables at 1280, 390 and 320
- `tables.spec.ts`
- `the-result-page.spec.ts`
- `tier2.spec.ts` (CSV export)

## J5. The result is out of date

**Status:** Works (walked live; what can still change read from the code as of E31/F01 and E36/F01).
When the rules, the plan or the approved applications change after a run, a note on the Assignments page says which: "Your rules changed since tables were allocated. Allocate tables again to bring the result up to date." ([an assignment knows when it is out of date](../rules/an-assignment-knows-when-it-is-out-of-date.md)).
Changing an input does not unassign anyone until the run is repeated, and a hand placement is not a change.
The note is a fact and not an error, so it has no dismiss: allocating tables again clears it, as does putting back what changed, unless the review was reopened.
The plan settles on leaving Draft and the verdicts on entering Assignment, so in Assignment it is the rules an organizer changes; the plan changes after a run only in the database, as specs do.
The approved applications change after a run when the organizer goes Back to review and changes a verdict; going back says so in a sentence of its own, "The review was reopened after tables were allocated.", whether or not a verdict changed, and results and going live wait for tables allocated again ([ADR 0021](../../adr/0021-the-review-reopens-until-results-are-published.md)).
The note shows only in Assignment, where running again is possible, and exactly when the served `allocation` is `stale`, the word Publish results is refused on ([the assignment's lifecycle](../../implementation/modules/assignment-lifecycle.md)).
Covered by:

- `a-reopened-review-waits-for-a-new-run.spec.ts`
- `the-result-knows-what-it-was-made-from.spec.ts`

## J14. The rules close with the assignment

**Status:** Works (walked live; the published case read from the code as of E36/F04/S02).
Once the market can no longer return to Assignment, or its results are published, the priority and options are read only and the page says why ("The table allocation for this market is settled. …", or "Results are published, so the table allocation is settled: …"); "Allocate tables" is gone.
A person who may change nothing reads the rules read only too, with no Assign, and is told why once, above the page; the page's own line says only the rules' lock (T15).
Changing the rules asks both the Market Setup row and the Assignment row, since they ride in the plan, and Allocate tables asks the Assignment row alone, so on a market whose owner set the two apart a person may be offered Allocate tables with the rules read only (E39/F01/S03).
Pressing it writes a pending plan edit first only for someone who may change the plan; to anyone else the rules are read only and nothing of theirs is waiting, so the press goes straight to the run, which the plan's write would otherwise refuse.
Once the rules are settled, or for a person the Assignment row refuses, Settings draws no Allocate button at all, rather than a disabled one.
Covered by:

- `the-assignment-rules-close.spec.ts`

## I7. Publish results

**Status:** Works (re-walked live on 2026-10-03; where and when it is offered, and what a vendor reads, changed since, read from the code as of E36/F04 and E36/F05: `back-end/api/applicants.py`, `results-wait-for-the-allocation.spec.ts`).
On both paths, from the Applications page, in the review's toolbar after the view switch, over both of the review's views ([`PublishResults.vue`](../../../front-end/src/components/application/PublishResults.vue), T466); on a Google Form market it is also what opens the vendor page ([a gated market answers as absent](../rules/a-gated-market-answers-as-absent.md)).
It is a step for the market, not for one view: the rail's "Publish results" leads to the Applications page, which opens on All, so a button in the one by one review alone would be missing where the rail leads.

1. "Publish results", beside "Vendors read whether they have a table on the market's vendor page. No email is sent.", is shown from Assignment on, and offered once a current run is stored; until then it is disabled and says why ("Allocate tables first: …", with tables assigned by hand alone "Only tables assigned by hand are stored. Allocate tables first: allocating keeps them and assigns every other approved vendor, …", "The table allocation is out of date. Allocate tables again before publishing, …").
   Before Assignment the Applications page shows no Publish results at all, not even a disabled one, which would stand with its reason over a review it has nothing to do with.
   In Assignment the rail leads there: Publish market is disabled with "Vendors have not been told whether they have a table. Publish the results before the market goes live." and "Publish results" as the main button.
2. "Publish results" asks first: 'N vendors will read "You have a table". M will read "You did not get assigned".', "Vendors read their result on the market's vendor page. No email is sent, so share the page's address with them.", the vendor page's address, `/<market-slug>/vendor` under the app's origin, with Copy ([ADR 0022](../../adr/0022-the-vendor-page-is-signed-in.md)), and "Publishing cannot be undone, and tables cannot be allocated again after it: assignments change only by hand."
   While it publishes nothing closes it and its confirm reads "Publishing…"; a refusal is said in it, and the next opening starts with none (T411).
3. Confirm: the button gives way to a quiet status, a green dot and "Results published · vendors can see them", through Assignment and Offers, and to nothing in Market Days, where results are out by definition; the run and the rules are settled (J3b, J14), and the market can be published (K1).
4. Each vendor reads their outcome on the market's vendor page ([H3c](applying-online.md#h3c-a-vendor-checks-their-application)); a Google Form market's imported vendor signs in there with the address their response gave ([the Google Form path](the-google-form-path.md#p3-an-imported-vendor-reads-their-table)).

The Applications page fits a phone, so on one the button is a 44px target and its dialog opens inside the window (T180).

Covered by:

- `a-google-form-markets-vendor-page.spec.ts`, on a Google Form market
- `results-wait-for-the-allocation.spec.ts`
- `the-market-on-a-phone.spec.ts`
- `vendors-see-their-application-after-close.spec.ts`

## The rules it obeys

- [Assign runs only in assignment](../rules/assign-runs-only-in-assignment.md).
- [Priority and tie-breaks](../rules/priority-and-tie-breaks.md), [the half-table share](../rules/half-table-share.md), [the ceiling on dates per vendor](../rules/max-assignments-ceiling.md), [tier filters, section prefers](../rules/tier-filters-section-prefers.md), [table-share pairing](../rules/table-share-pairing.md) and [dates fill one at a time](../rules/dates-fill-in-calendar-order.md): how the run assigns.
- [An incomplete application refuses the run](../rules/an-incomplete-application-refuses-the-run.md).
- [An assignment knows when it is out of date](../rules/an-assignment-knows-when-it-is-out-of-date.md).
- [The assignment rules close with the assignment](../rules/the-assignment-rules-close-with-the-assignment.md).
- [Publish results waits for the allocation](../rules/publish-results-waits-for-the-allocation.md), and [an applicant never reads a verdict early](../rules/an-applicant-never-reads-a-verdict-early.md).

What a run records of its inputs is [what an assignment was made from](../../implementation/modules/made-from.md).
Its gaps worth a spec are in [walking the flows](../../implementation/testing/walking-the-flows.md#coverage-map).

## Superseded

- The pages read Assignment and Result: the first named for the whole job, the second for what the run produced (wayfinding/the-assignment-tab/02); they read Settings and Assignments, named for what they hold, and the old addresses redirect (E38/F08/S01).
