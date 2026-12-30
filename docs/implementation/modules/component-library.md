---
layer: implementation
kind: module
describes:
  - back-end/tests/fixtures/component_library_fixture.py
  - back-end/tests/test_component_library_fixture.py
  - front-end/e2e/helpers/componentLibrary.ts
  - front-end/e2e/the-component-library-components.spec.ts
  - front-end/e2e/the-component-library-human-check.spec.ts
  - front-end/eslint.config.ts
  - front-end/src/dev/
  - front-end/src/router/index.ts
  - front-end/vite.config.ts#noDevModules
---

# The component library

A page of the running app, at `/dev/components`, that shows every reusable component, existing and proposed, in its variants and states, on synthetic data the size of a real market, at a desk's width and a phone's.
It is where a component is looked at, critiqued and workshopped before a screen takes it: Daniel opens it on any local stack, the primary checkout's or a worktree's, with no sign-in and no seeded data.
It is a page of the app's own components, not a component library in [ADR 0015](../../adr/0015-the-app-owns-its-components.md)'s sense, an installed widget kit, which the app has none of.

## Where it lives

**Everything the library alone uses is under [`front-end/src/dev/`](../../../front-end/src/dev/), in `library/`**: the index view, the entry view and its side index, the entries, the parts the entries are drawn with, and the data.
The components it shows live in `front-end/src/components/` with the rest, since screens use them.

**The router registers its two routes only inside `if (import.meta.env.DEV)`** ([`front-end/src/router/index.ts`](../../../front-end/src/router/index.ts)): `/dev/components`, the index, and `/dev/components/:entry`, one entry, each a lazy `import()` of its view, with `meta: { public: true, fitsAPhone: true }`.
They read no API and no store, so they open signed out and on an empty database, and the shell lays them out on a phone.
An `:entry` the library has no entry for shows the app's "page not found".

## How it is kept out of production

**A production build emits nothing of `src/dev/`.**
`vite build` replaces `import.meta.env.DEV` with `false`, so the router's block is dead code and its `import()`s are dropped, and the views and the data are never emitted; in production `/dev/components` falls through to "page not found" as any unknown address does.
The docker stack's front end runs the Vite dev server, so the library is on every local stack and in CI's E2E stack.

**Two checks hold that.**
An ESLint `no-restricted-imports` rule ([`front-end/eslint.config.ts`](../../../front-end/eslint.config.ts), `app/dev-pages-stay-out`) refuses a static import of `src/dev/` from any file outside it but the router, by the `@/dev` alias or by a relative path through a `dev` folder (`src/dev/` is the only one).
And the build itself: `noDevModules`, a plugin in [`front-end/vite.config.ts`](../../../front-end/vite.config.ts), fails a production build when any module under `src/dev/` is in any chunk, naming each, so a dynamic import, a path the rule does not match or the router's block kept alive is caught too ([no development page in the build](../testing/ci-and-the-gate.md#no-development-page-in-the-build)).
`src/__tests__/theComponentLibraryNeverShips.test.ts` drives both through their seams: ESLint over each form of import, and a production build of a shipped module that imports the fixture or a part, refused; `src/__tests__/theComponentLibraryIsDevOnly.test.ts` resolves the two addresses with `DEV` true and false.

## The page

**The index lists every entry, written once and whole** in [`catalog.ts`](../../../front-end/src/dev/library/catalog.ts): its id (its address), its title, what it is, and the places it serves, by T191's survey numbers (C1-C15 for a choice among many, L1-L13 for a long list), a finding, or the screens.
An entry's file is under `entries/`, named for its id in PascalCase with `Entry` after it (`filter-toggles` is `FilterTogglesEntry.vue`), where `import.meta.glob` finds it; the index and the side index link every entry.

**An entry page** ([`LibraryEntryView.vue`](../../../front-end/src/dev/library/LibraryEntryView.vue)) draws the title and the "Serves" line from the catalog, then the entry's file; beside it a side index of every entry at a desk, and a native select of them on a phone, since the entries are a short, fixed set.
An entry is drawn from the parts in `parts/`:

- `LibrarySection`: one part of the entry, an `h2` and a line saying what it is, its panels in a grid that is one column on a phone;
- `LibraryPanel`: one variant or state in a labelled box, a region named by its label;
- `TodayAndProposed`: how a place looks today beside how it would look, two columns at a desk, stacked on a phone;
- `ReadOut`: the line under a live demo that reads out its value ("Chosen: North Wing"), so a choice is seen to land;
- `ChoicesForYou`: the note that ends an entry with choices left for Daniel, one item per choice; an entry whose choices are all answered has none.

An entry's own parts sit beside these in `parts/`, such as `PagedApplicationRows` and `SeatRow`.
`ApplicationRow` is one application as Applications All draws it for someone who decides, without who gave the verdict, who follows it up or who has it open, drawn by both today's every-row list and the frame, so a row looks the same in both; `SeatRow` is one table of the Assignments page.
Each copies the look of its screen (`ApplicationsAll.vue`, `ResultView.vue`) rather than sharing it, since no screen changes for the library, and what would open a drawer or a dialog there is read out here, `SeatRow`'s under the row pressed, since a page of sections has no one place that would be in view.
On a phone alone `ApplicationRow`'s tick takes a target's width, since at a desk that 24px square would push every row 11px right.
`PagedApplicationRows` unfolds each applicant in a native `details`, which keeps its own fold, so a row left open is seen to stay open as a page lands beneath it, and each heading is a Tab stop, as a history entry's control is.
`PeopleChecklist` draws no scroller of its own, so the dialog it is in is what scrolls.
A reviewer in the `list-frame` entry's rows and its "Assigned to", and in the `summaries` entry's L4 panel, is their address, as on the screens, since an account holds an address and no name.
The `combobox` entry draws [`ChoiceField`](../../../front-end/src/components/ChoiceField.vue) too: the real `ValueFixes` at 12 answers, a select, and at 13, a field, C1's long list of values through `ChoiceField`, which keeps no typed words, its "Ignore this value" one of `leads`, C2, "Maps to" as the import builds it, with two targets taken, and C12, "Add an answer", a choice that adds, and C13, the role on the Discord card, a choice that may go back to none.
Its long list of values to fix shows every value still waiting, since they are the work, and stops those already decided at 6 and "Show all", as `ValueFixes` does, by Daniel's choice.

The `list-frame` entry draws [`ListFrame`](../../../front-end/src/components/ListFrame.vue) on the survey's two worst lists: L2, Applications All, on every fixture application, with its status toggles and an "Assigned to" combobox (C6), its own rows in the `rows` slot and Select all in `aboveRows`, on the rows `drawn` says are on screen, as the screen does (T223), and a switch to today's every-row list on the same filters; and L1, the 150 people with access, a role select a row in the `row` slot.
Then a panel a state, among them L10's list read whole by asking, the import's real refused rows.
Only the chosen view of L2 is mounted, so the first paint draws the frame's first page and never every row; nothing there is a read, the failed and loading panels being the frame told so.
The `list-frame` entry draws [`PagedList`](../../../front-end/src/components/PagedList.vue) beside `ListFrame`: a box of its own, a page that fails once until "Try again" brings it, and a body-scroll dialog whose body is the box, each with a `ReadOut` of how many it has read.
Each pages the fixture's 359 applications 25 at a time, as the history's pages are, through `pagedRead`, a short timer in the entry in place of a request, so a page is seen to land with no endpoint and no store.
The `dialog` entry's save in flight writes as a dialog does, through [`useDialogSubmit`](../../../front-end/src/utils/useDialogSubmit.ts) over a send that its "Let the save land" resolves, so the hold it shows is the shell's, for as long as it is looked at.
Its short list, six of the fixture's export columns as ticks, passes `fitsContentOnAPhone`, so on a phone it is as tall as its ticks, where its other dialogs whose body scrolls keep a phone's height by Daniel's choice 22 ([dialogs](../conventions/dialogs.md#the-rules)).
Its dialog titled "Manage market" copies the invite row of [`ManageMarketOverlay.vue`](../../../front-end/src/views/ManageMarketOverlay.vue), the button, the row's fields and buttons and the hint beneath, with their words written out again in the entry, the role names aside, which both take from `getRoleDisplayName`, so a change to any other of those words, or to how the row lays out its field and role, has to be made in the sample too; the sample sends nothing, and reads out whom it invited and as what.
The `charts` entry draws the Stats tab's charts on the fixture, in the tab's order (T201): its 359 applications over time as a `ColumnChart`, a column for each of the 22 days from an opening two days before the first response to a close three days after the last, and a column a week over an intake opened eight weeks earlier, past the 42 days that turn a column into a week, each with its sentence read out under it, the openings and closes being the entry's own, since the fixture holds when each applied and not when the market opened or closed; the review's states as a `SplitBar`, and again with Needs follow-up at zero, told but not linked; the room as a `MeterBar` a row, the four dates' tables asked against their 59 tables, the three tiers' table-days (Bronze with no table), and the dates' tables alone, as before anyone applies; how full as a `FillGrid`, the fixture's seats with every table of both sections taken on the four dates, the same seats partway placed so a cell stands at each step, and over nine days, which scrolls in its box on a phone; and the question of 228 answers as `BarLedger` passes it on the tab, folded past 8, in a card of at most 40rem, about a lone card's width on the tab at a desk, where each answer is one line, in a card narrower than 32rem, where each stacks, and on a question of five answers, with no button.

The `primitives` entry draws the buttons, signs, buttons that read as links, menu rows, tabs, standard-height fields, chip tones, add row, drag handle, link, note and cards of [`primitives.css`](../../../front-end/src/assets/primitives.css), its live controls answering the pointer and the keyboard as the product's do.
It is the page that lint's message sends a builder to when a button wears [no shared style](../conventions/every-button-wears-a-shared-style.md); that rule leaves `src/dev/` alone, since an entry may draw a proposal.

The `organization-look` entry draws [an organization's look](../../design-system.md#an-organizations-colour) in red, navy, yellow, white and with no colour, and with a logo alone, each a panel holding the real [`OrganizationBand`](../../../front-end/src/components/OrganizationBand.vue) at both its heights and a primary button, with the colour's tokens from `lookTokens` set on the panel alone, so every look stands on one page; after them it draws [`BandedPage`](../../../front-end/src/components/BandedPage.vue), the vendor's page under its band, in red and with a logo alone, then a long market name, and [`OrganizationLogo`](../../../front-end/src/components/OrganizationLogo.vue) on its tile and bare.

The `folds` entry draws L11's answer bars, folded past 10 beside every bar unfolded, as the Stats tab drew them before it folded past 8, and L7's tables on the Assignments page by date and section, each section folded past 20 under one "Show all" for the page, on real `ResultSeat`s, each row reading out its own presses.
The unfolded bars sit in a box of their own, or the rest of the page would lie 228 bars below them, and the label says so.

The `summaries` entry draws what stands in for a list that unfolds above the work: L4's reviewers, one line whose "and 9 more" opens the rest, as the real panel of their screen; L3's "Show N reviewed", as One by one has it, a dialog holding the frame over every reviewed application, whose body scrolls and needs nothing else for the frame, and which keeps no words in the address, since they would outlive the dialog; and L9, the Discord report's "Show who", the real report on the fixture's approved vendors, its groups standing over the frame's rows (T223).
L3's button and rows copy what `ApplicationMonitor.vue` draws, without who gave the verdict or the button that changes it, and its list is in the order the applications arrived, since the fixture keeps no verdict's time.

The `proposals` entry draws the later targets of T200's component review: the chip's five tones with a small step beside the one-off badges each would replace, a `.data-table` on 30 fixture applications, as the review asks, wide enough to scroll sideways, and the `SidePanel` shell on a fixture application.

The `components` entry draws the reusable components its line in `catalog.ts` names, each the real one; a section names the component and the screens that use it, a panel names the variant, saying when it is a state (failed, empty, disabled, waiting), and most sections read out what a press did.
Its narrow boxes are deliberate: one narrower than the fixture's longest address, so an address has to break, and a column as wide as a phone leaves a vendor beside the row's button.
[`MoveButtons`](../../../front-end/src/components/MoveButtons.vue), an item's Move up and Move down, is drawn between two items, first and last.
[`ListFreshness`](../../../front-end/src/components/ListFreshness.vue), which says when a list was last read beside Refresh, is drawn never read, just read, read five minutes before, refreshing and failed, with a `ReadOut` of the reads asked for (T318).
Its [`InvitationsWaiting`](../../../front-end/src/components/InvitationsWaiting.vue), Manage market's and Manage organization's "Invited", is drawn over the real read of [`useInvitationsWaiting`](../../../front-end/src/utils/useInvitationsWaiting.ts), its fetch and its withdrawal, by the invitation's id, answered in the entry from the fixture's people: a market's three, each withdrawn, an organization's 60, paged and found, an admin withdrawing members only, and a failed read; and [`InvitationSent`](../../../front-end/src/components/InvitationSent.vue), the line under an invite row, sent, sent with no email, in the warning's yellow, and empty (T597).
Its [`NewerNote`](../../../front-end/src/components/NewerNote.vue), the band over a [vendor's note](vendor-notes.md) box when the note changed under the words being typed, shows a colleague's note, one changed again, an emptied one with no address on record, and one whose choices a save holds.
Its [`RowMenu`](../../../front-end/src/components/RowMenu.vue) is drawn as the Payments tab's two menus and the app bar's account menu, and as the layout map's Floorplan menu, choices that stay chosen opening above their button, the second and third disabled while the first is unticked (T422).
A fifth menu, `held`, is drawn as a [table type's](floorplan-placement.md) is while a write of the types is out.

The `toolbars` entry draws the parts Attendance's and Applications' toolbars are built from (T466): a [`ToolRow`](../../../front-end/src/components/ToolRow.vue) with the fixture's market days in a `.field--compact` select at its start and, at its end, three [`ToolGroup`](../../../front-end/src/components/ToolGroup.vue)s, a [`SegmentedControl`](../../../front-end/src/components/SegmentedControl.vue) of List and Map, Print roster with Door code, and a `ListFreshness` with no time; a second row whose search takes the room its count leaves; the All view's five statuses as a segmented control that wraps on a phone; and a [`PinnedTools`](../../../front-end/src/components/PinnedTools.vue) over the fixture's first 60 applicants in a `ScrollBox`, which gives the box no banner or frame height so the block pins at its top from 1024px wide; each panel spans its section, as a toolbar spans its card, and every press is read out.

The `human-check` entry draws [`HumanCheck`](../../../front-end/src/components/HumanCheck.vue), the one renderer of Cloudflare Turnstile ([ADR 0045](../../adr/0045-turnstile-is-the-one-human-check.md)), above a form's Create account button with Cloudflare's published test site keys, which work on any host: `1x00000000000000000000AA` passes unseen and `3x00000000000000000000FF` always asks for the tick, each in a form a desk's sign-in card wide (536px, `flexible`) and a 320-pixel phone's (224px, `compact`); the button asks the check for a token through `withHumanCheck`, as a form does, and a `ReadOut` says what it got.
Below them, the two sentences a person is told, in `SignInMessage`'s line: the check did not load, and it could not confirm a person after the automatic retry (T539).
Its spec, [`the-component-library-human-check.spec.ts`](../../../front-end/e2e/the-component-library-human-check.spec.ts), plays Cloudflare's script with a stand-in served at its address, so it measures the app's layout (no room above the button while the check is unseen, 12px once it draws) and never depends on Cloudflare; the entry with Cloudflare's own script is judged by eye.

The page uses only the design tokens, the primitives and the app's components; Stylelint holds its files as it holds every file but `base.css` and `primitives.css`, so a raw colour, size or spacing is an error there.
A state the pointer or the keyboard makes (hover, held down, focus) is drawn held beside the live control by a class of the entry's own that copies what `primitives.css`, or the component it mounts, draws for it (`FileDropZone`'s focus halo); the live control is the one to trust.
A state its component draws from an attribute of its own needs no copy: the entry passes the attribute, as `FileDropZone`'s panel "A file over it, held" passes `data-dragging`, so the component's own rule draws it.
What a proposal would replace is listed by its file and left in its screen rather than copied, as the `proposals` entry lists its one-off badges, five tables.

## Its data

**[`fixture.json`](../../../front-end/src/dev/library/fixture.json) is a market at a real market's sizes, every value synthetic**, typed by `fixture.ts`.
[`component_library_fixture.py`](../../../back-end/tests/fixtures/component_library_fixture.py) writes it from the committed synthetic Google Form exports ([test data](../testing/test-data.md)) with the product's own readers: the files through `csv_import.parse_csv`, each application's time from the column the proposal reads as when it arrived, by `normalized_submitted_at`, as the import stores it, a choice column's answers split and counted by `csv_proposal.proposal`, and the export's columns and answer filters from `api.vendor_export`'s `offered_columns` and `offered_questions` for a market `csv_start` starts from the four-day grid in memory, with Discord connected, so the export offers its Discord columns, and every answer to the question kept, and each vendor's answers to that market's questions from their row, as the import reads a cell.
The applicant's name and address columns are the ones the proposal reads, since a file may hold two "Email Address" columns.
The export's sections and tiers are those the fixture's seats are drawn in, since the started market has set no sections yet, and its payment states are `payments.BALANCE_STATES`.
The deriver makes the whole file's bytes before it opens the committed file, so a failure leaves the committed file as it was.
The room is `market_stats.count_room` of that market, its plan given the two sections below, over each application's answers as `csv_import` reads its row through the mapping the start saved, with the status dealt it.
How full is `market_stats.fill_of` over the rows `derive_market_table_rows` draws for that plan with the seats stored, as the Stats tab counts a stored assignment.
What no file holds (each application's status and reviewer, each person's role, who reviews, who sits where, each vendor's Discord state and what they have paid) is dealt from a seeded draw in counts the deriver states.
Each application's `review` is the review state the server would serve it ([the served review state](../data/application-document.md#the-served-review-state)), written by `review_team.review_of` over a `ReviewView` of the 12 chosen reviewers in which everyone holds a role, each follow-up owned by its reviewer, so nothing waits for the deal; the entries read it wherever they decide a state (the filters' counts, the split bar, whose share a row is, the approved vendors, the export's status), as the screens do, and read `status` only for its label.
Each application's time is read from the file's Timestamp column as the import stores it, spread over 17 days with none empty.
A cell the question does not offer is kept as an answer, as an import may keep it, and no filter finds it; every one of the 228 answers is some vendor's, so a filter on any of them finds someone.

It holds 359 applications (every applicant of the four-day grid with a full name and an address), 150 people with access (the five-day grid's first distinct applicants), 12 reviewers among those who may decide, the question "What kinds of work will you sell?" with its 228 answers and their counts, the 43 answers of the five-day grid the question does not offer, the approved applications seated over four dates in "North Wing" (31 tables, the Gold tier) and "South Wing" (28, Silver), the Stats tab's room for that plan (the 295 applications not rejected asking 166.5 to 190 tables a date of 59), how full those seats leave it (every table, each date), and what the export's preview offers: its 43 columns in its five groups, its default columns, its statuses, dates, sections, tiers, payment and Discord states, and its 6 answer filters.
Each application's `export` holds what those columns and filters read of a vendor, which the `export-vendors` entry reads: there [`exportVendors.ts`](../../../front-end/src/dev/library/exportVendors.ts) answers as the product's server would, so [`ExportVendorsForm.vue`](../../../front-end/src/components/ExportVendorsForm.vue), the dialog that ships, mounted there on the fixture, follows its filters with no endpoint, and its Download only reads out what it would export.
It differs from the server where the fixture cannot follow it: the vendors come in the fixture's order, not newest first, every approval reads as approved, since no vendor was added by hand, every seat is a whole one, and a follow-up's owner is the reviewer it is dealt to.
It previews 3 rows, as the server's `PREVIEW_ROWS` does, and escapes every cell but an amount, as the server does.
Each application's payment is as a file writes it, its state null where nothing is owed and nothing paid.
The `summaries` entry reads only each approved vendor's Discord state from it, as the outcome of L9's role run.
The `layout-map` entry reads none of it: its halls are made in [`layoutFixture.ts`](../../../front-end/src/dev/library/layoutFixture.ts), a hall of four sections and 49 tables as the layout's prototype drew it, one of nine sections, a row each, so the palette's eight colours are all drawn and the ninth section takes the first again, with two square tables in no section and the third section's name placed by hand at the east wall, and one of 400 tables dealt from a seeded mulberry32 draw, each over a floorplan drawn there as an SVG, and [`LayoutMap`](floorplan-placement.md#the-drawing) draws them in each of its modes, at four zooms and panned, the frames of the pan read out (T257).
The `day-map` entry reads none of it either: `marketDay` in the same file gives a market day of Upper Hall and a Lower Hall of two sections and a stage turned 30 degrees, its seats dealt from seed 422 (63 tables; 8 free; 13 shared, 5 of them with a half free; 33 seats filled, 12 in the out shade and 18 outlined, Attendance's checked in, checked out and not checked in (T501), each vendor named from two word lists, never a person's name), which [`DayMap`](floorplan-placement.md#the-day-map) draws as Attendance would, with a search's mark, as the public map would, and in a box a phone's width, each press read out (T422).
`marketDay` takes one draw for each seat's tone, so a change to the tones leaves the deal of tables and names as it was.
Its last section, "Filling its box, as the public map draws it", draws it with `fills` in a desk's box and in one a phone's width, its legend slot holding a two-item legend, so the legend and the zoom are seen over the map's bottom corners and in a row under it (T465).

**Never edit it by hand**: change the deriver and run `python tests/fixtures/component_library_fixture.py` from `back-end/`.
[`test_component_library_fixture.py`](../../../back-end/tests/test_component_library_fixture.py) fails when the committed file is not exactly its output, and pins every count above, since the library exists to judge a pattern at the size it must work at.
Prettier leaves the file alone (`.prettierignore`), so the bytes stay the deriver's.

## Adding an entry

1. Add its line to `ENTRIES` and write `entries/<Id>Entry.vue` from the parts above, ending with `ChoicesForYou` for what it leaves to choose; the index links it with no other change.
2. Write its spec, `front-end/e2e/the-component-library-<id>.spec.ts`, with [`helpers/componentLibrary.ts`](../../../front-end/e2e/helpers/componentLibrary.ts): `eachWindow` declares its tests at a desk and on a phone, `openEntry` opens it, and `expectLaidOut` holds it to the window's width and to the layout detectors' gating findings.
   It needs no seed and no sign-in.
   An entry that mounts an existing component as it is shows that component's faults too: its spec may leave out a finding the component brings, by name and with why, and fail on every other ([`the-component-library-components.spec.ts`](../../../front-end/e2e/the-component-library-components.spec.ts) leaves out `StepHeader`'s 32px steps, whose one screen is built for a desk).

**A new reusable component gets an entry**, or a panel in the entry its kind belongs to, in the same pull request.

## Why

The library is where T191's large-list patterns are tried on realistic data before any screen converts to them, so a choice is made where it matters: at 359 applications, 150 people and 228 answers.
A page in the app, rather than static pages beside a walk's report, renders the app's own components, styles and tokens faithfully, and once merged it is on Daniel's primary checkout's stack.
It shows the app's own components, which the app owns rather than installs ([ADR 0015](../../adr/0015-the-app-owns-its-components.md)), and the [design language](../../design-system.md#the-primitive-layer) they are drawn in.
