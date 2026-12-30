---
layer: implementation
kind: testing
describes:
  - front-end/e2e/a-saved-sign-in-is-shared-and-renewed.spec.ts
  - front-end/e2e/date-display-timezone.spec.ts
  - front-end/e2e/every-select-draws-one-chevron.spec.ts
  - front-end/e2e/finding-a-market.spec.ts
  - front-end/e2e/fixtures.ts
  - front-end/e2e/global-setup.ts
  - front-end/e2e/helpers/addressBreaks.ts
  - front-end/e2e/helpers/approveOrganization.ts
  - front-end/e2e/helpers/browserSaid.ts
  - front-end/e2e/helpers/hideDevToolsPanel.ts
  - front-end/e2e/helpers/humanCheck.ts
  - front-end/e2e/helpers/marketScreens.ts
  - front-end/e2e/helpers/mongo.ts
  - front-end/e2e/helpers/mongoScript.ts
  - front-end/e2e/helpers/mongoSession.ts
  - front-end/e2e/helpers/networkSettles.ts
  - front-end/e2e/helpers/pagesThrew.ts
  - front-end/e2e/helpers/peopleAtScale.ts
  - front-end/e2e/helpers/phoneWindow.ts
  - front-end/e2e/helpers/savedSignIns.ts
  - front-end/e2e/helpers/seeds.ts#SEED_MARKET_DATE
  - front-end/e2e/helpers/seeds.ts#completePlan
  - front-end/e2e/helpers/settle.ts
  - front-end/e2e/helpers/settledPlanChanged.ts
  - front-end/e2e/helpers/signInLimits.ts
  - front-end/e2e/helpers/signInWindow.ts
  - front-end/e2e/helpers/stackLock.ts
  - front-end/e2e/helpers/stackReady.ts
  - front-end/e2e/helpers/uniqueName.ts
  - front-end/e2e/helpers/upcoming.ts
  - front-end/e2e/helpers/vendorSignIn.ts
  - front-end/e2e/helpers/withUser.ts
  - front-end/e2e/lists-at-scale.spec.ts
  - front-end/e2e/one-record-for-a-vendors-day.spec.ts
  - front-end/e2e/pages/
  - front-end/e2e/serialSpecs.ts
  - front-end/e2e/tables.spec.ts
  - front-end/e2e/the-app-bar.spec.ts
  - front-end/e2e/the-component-library-combobox.spec.ts
  - front-end/e2e/the-component-library-components.spec.ts
  - front-end/e2e/the-component-library-folds.spec.ts
  - front-end/e2e/the-component-library-list-frame.spec.ts
  - front-end/e2e/the-door-at-three-widths.spec.ts
  - front-end/e2e/the-door-checks-a-vendor-out.spec.ts
  - front-end/e2e/the-door-map-draws-its-floorplan-in-step.spec.ts
  - front-end/e2e/the-door-names-a-vendors-business.spec.ts
  - front-end/e2e/the-door-on-a-phone.spec.ts
  - front-end/e2e/the-door-reads-one-set-of-words.spec.ts
  - front-end/e2e/the-door-stays-fresh.spec.ts
  - front-end/e2e/the-export-dialogs-columns-find.spec.ts
  - front-end/e2e/the-export-dialogs-filters-fold.spec.ts
  - front-end/e2e/the-first-import-offers-the-reviewers.spec.ts
  - front-end/e2e/the-frame-stays-put.spec.ts
  - front-end/e2e/the-layout-draws-as-a-map.spec.ts
  - front-end/e2e/the-lists-read-cleanly.spec.ts
  - front-end/e2e/the-market-frame-holds-still.spec.ts
  - front-end/e2e/the-markets-history.spec.ts
  - front-end/e2e/the-organizations-default.spec.ts
  - front-end/e2e/the-payment-tab.spec.ts
  - front-end/e2e/the-payments-page.spec.ts
  - front-end/e2e/the-plan-saves-one-at-a-time.spec.ts
  - front-end/e2e/the-pricing-card.spec.ts
  - front-end/e2e/the-questions-come-from-the-file.spec.ts
  - front-end/e2e/the-result-knows-what-it-was-made-from.spec.ts
  - front-end/e2e/the-review-tools-hold-still.spec.ts
  - front-end/e2e/the-rules-table-lines-up.spec.ts
  - front-end/e2e/the-sideways-strips-shade-their-ends.spec.ts
  - front-end/e2e/the-sign-in-says-what-to-do-next.spec.ts
  - front-end/e2e/what-a-page-throws-is-kept.spec.ts
  - front-end/src/utils/utils.ts#getFormattedDate
sources:
  - E21/F02/S02
  - E22/F04/S02
  - E31/F01/S01
  - E33/F01
  - E33/F01/S02
  - E34/F01/S01
  - E06/F01/S01
  - E06/F01/S02
  - E33/F01/S01
  - E38/F05/S01
  - E38/F15/S03
  - E42/F01/S05
---

# E2E patterns

How a Playwright spec under `front-end/e2e/` is written.
How to run the suite is [TESTING.md](../../TESTING.md#end-to-end-e2e-tests); the helpers that put a market in a given state are [the E2E seeds](e2e-seeds.md); which spec to extend is [the market journey spec](the-market-journey-spec.md).

## Every E2E test says why it is one

An E2E test costs CI about a second before it tests anything, on every run that includes it.
A pull request's run into `dev` includes it when [the test map names its spec](ci-and-the-gate.md#what-a-pull-requests-e2e-run-runs) or the whole suite runs, and every queued merge, pull request into `main`, push to `main`, push to `dev` [the queue did not test](ci-and-the-gate.md#which-suite-a-run-runs) and nightly or hand-started run that makes the test map runs every spec.
So a test is E2E only when a cheaper test cannot prove it: a Vitest test in `front-end/src/__tests__/` (happy-dom, `@vue/test-utils`, a real `vue-router` where routing matters), or a pytest in `back-end/tests/`.

A test must be E2E when what it proves needs one of these:

- **layout**: a real box, width, scroll, overflow, clip, paint or contrast (happy-dom lays nothing out);
- **a browser behaviour happy-dom does not model**: real focus and Tab order, `:focus-visible`, a pointer or touch gesture, a native control's keys, `beforeunload`, the clipboard, a download, print, an `IntersectionObserver` in a real scroller, the History API across reloads;
- **the session**: a real cookie, sign-in, sign-out or session end;
- **the stack together**: what the server stores or refuses, reached through the page, where the unit tests mock one side.

A rule the page computes (which words, which items, which order, which keys do what) is a unit test, and the E2E test, when one is needed at all, proves only the wiring, once.

Every test a change adds, to a new file or an existing one, is listed in the pull request's body under **New E2E tests**, one line each, `<file>:<line> <title> - <the reason it needs>`; a test that runs once per window size says what it measures at each size, or runs at one size.
A test a change adds that a unit or component test could prove is written as that test instead.

## Selectors and page objects

**Every selector is a `data-testid`, named `viewname-element`** (`login-email-input`, `markets-create-button`), so a spec never depends on a CSS class or on the words on screen.
Adding a `data-testid` changes no behaviour; a view gains them as specs need them.
**The lint refuses a `locator()` whose selector starts with a class** (`locator('.some-class')`, `app/e2e-finds-by-what-a-person-sees`, [why](ci-and-the-gate.md#the-constructs-reviews-kept-finding)).
Find the element by its `data-testid`, or by a `data-*` attribute for a state it shows (`data-open` on an open vendor row, `data-forward` on a forward phase button, `data-status` on a table's row, `data-active` on a picker's active option), and by role or name only where that node's exceptions say.
A part a spec reads in many places has a helper in [`e2e/helpers/`](../../../front-end/e2e/helpers/), such as [`pickerParts.ts`](../../../front-end/e2e/helpers/pickerParts.ts) for a picker's option, chip and group labels.
**The one exception is a location's layout** (T257): its map's tables are found by their accessible names ("Gold row 5, Standard 6 ft"), and its toolbar's tools, its menus' items, its location links and its sections' swatches by role and name ([`LayoutPage.ts`](../../../front-end/e2e/pages/LayoutPage.ts)), since what its specs prove is what a screen reader hears: a table's code and type are read back from its name, as the spec of the layout asks.
A layout's day map (T422) is found the same way, on the public map ([`PublicMapPage.ts`](../../../front-end/e2e/pages/PublicMapPage.ts)) and on Attendance's map ([`AttendanceStatusPage.ts`](../../../front-end/e2e/pages/AttendanceStatusPage.ts)): a table, or a half of a shared one, by the start of its name ("Aisle A 3, Standard 6 ft, left half"); Attendance chooses its location with its toolbar's select (`locationSelect`), by the option's label (T466).
Attendance's `tone(code, half)` reads how a table or half is drawn off its fill: `filled`, `checkedOut` (a section's `-out` token, T501), `outlined` or `free`.
The map's box, its border round the drawing, is `mapFrame` (`day-map-frame`), so a spec measures where the map stands without its class.
Everything else on the page is found by its `data-testid`.

**A page object wraps one screen** ([`front-end/e2e/pages/`](../../../front-end/e2e/pages/)): it holds `getByTestId()` locators and exposes action methods, and a spec calls those methods rather than reaching for locators of its own.
`LoginPage.login` opens a bare `/login` first; `signIn` signs in on the page as it stands, so a spec about where signing in returns to keeps the address's `next`.
`waitForMarkets` waits for where signing in lands by the path, since `/login?next=/markets` ends in `/markets` too and a glob would be met before the sign-in had happened; a spec asserts a landing the same way.
A move on the phase rail shows the new phase before it lands on that phase's page, so a spec that uses the rail again after a move first waits for the page the move lands on to draw: a menu opened in between is gone once the landing draws its page, as [`phase-state-machine.spec.ts`](../../../front-end/e2e/phase-state-machine.spec.ts)'s full walk waits for the door after publishing.
`signInToMarkets`, the form sign-in of the `pageSignedInByTheForm` fixture and of the worker's saved sign-in when it signs an account in, returns only once Markets has the answers to its three reads, the account's markets, its organizations and the invitations waiting for it ([a seed's sign-in ends the page's](#sharp-edges)).
Its waits for those reads start before the submit and their rejection is held, so a sign-in that never lands fails on the landing, which says so, rather than on the reads.
A new page follows the existing ones (`LoginPage`, `MarketsPage`, `NewMarketPage`, `MarketSetupPage`, `ResultPage`, `OrganizationsPage`, `ManageMarketPage`); TESTING.md lists them all.
`OrganizationsPage.waitForManageOverlay` waits for the window and, in an owner's or an admin's dialog, for the dialog's own read, since its Admins and Members list nobody until that answers ([the organization's people](../modules/organization-people.md#manage-organization-reads-it-as-it-opens)); a spec that holds the read waits for `manageWindow` alone, and each of the sweeps' states in it waits for the read too, one opened by `at`'s clicks through `manageOrgAt`.
`MarketSetupPage` holds more than the plan: the market's tabs and the phase rail are there too, because every market page stands in the same frame, and `publishResults`, which a walk into market days takes on either path.
Its `gotoAssignment` clicks the market's tab rather than calling `goto`, since the plan edit a page sends as it reloads goes without Playwright's emulated User-Agent and the session protection refuses it, and its Review setup choices wait for their write to be answered before going on, since a navigation may cancel a request in flight.
`VendorPage` is the one object for a market's vendor page, `/<slug>/vendor`, signed out and in, the application form on it included, with a refused save's box (`formError`) and the Reload a changed form offers there (`reloadButton`, T507); `MarketPage` is the one for the market page, `/<slug>`, its application call and its notice, and `PublicMapPage` for the map it shows while open.
The back end keeps a sign-in code hashed, so a spec cannot read one from the database: it plants a known one with `createApplicantLoginChallenge()` and types it through `VendorPage` ([the seed helpers](e2e-seeds.md#the-seed-helpers)).
`VendorPage.renderedText` answers the whole page with the typed slug masked out, since a market with no vendor page must read exactly as a slug that names nothing ([a gated market answers as absent](../../business/rules/a-gated-market-answers-as-absent.md)).
A spec asserts `VendorPage.dateLabel` whole, with `toHaveText`: `toContainText` would pass a second year appended to the date.
`MarketSetupPage.decideOnReviewSetup` follows the rail's "Decide what reviewers read first" to Review setup and chooses "Nothing leads the card" and "No automatic rejections", so a walk that opens Review through the screens decides as an organizer does ([review waits on the review setup](../../business/rules/review-waits-on-the-review-setup.md)).
`ManageMarketPage.scrollHistoryToEnd` scrolls the dialog to the History's box before it scrolls the box to its end, since a list's end inside a box still below the dialog's fold is not in view and asks for no next page.
The review queue's next card is the server's to hand out and arrives a round trip after the click (E34/F03/S02), so `ApplicationMonitorPage.nextCard` waits for the card to change.
`NewMarketPage.selectFirstOrg` first waits for the organizations to load, since the dropdown is drawn disabled until they have and becomes the organization's name when there is only one, and it chooses nothing for a member of exactly one.
`AttendanceStatusPage.goto(marketId, date)` names the day in the door's address, so a spec that runs past midnight between its seed and a visit still opens the day it seeded ([checking a vendor in](e2e-seeds.md#checking-a-vendor-in)).
On a form of essential questions alone the rail offers the form first (T260), so `decideOnReviewSetupAskingNothingOfTheirOwn` waits for that offer by its name, opens Review setup as the form tab's last step and decides the same way.
A dialog that more than one screen opens has an object of its own (`FollowUpDialog`, opened from One by one's card and from the All view's drawer), so a test id renamed in it is one line to change for every spec that drives the dialog through the object.
A picker of people is one too: [`PersonChooser`](../../../front-end/e2e/pages/PersonChooser.ts) wraps a `SearchPicker` by its test id, its rows found by address, and `AttendanceStatusPage.mapSearch` is one, Attendance's map search (T466).

**The Application Form tab is a sequence of steps** (E33/F01): the builder, the preview and the highlights are never all on screen.
A spec opens the step it asserts on, with `ApplicationFormPage.openStep(step)`, whose header is `form-step-<step>` and whose body is `form-step-body-<step>`.
Each step can show before the form's own read has answered, the copy the market holds under "Loading the application form…", so a spec that sweeps a step waits for `ApplicationFormPage.loading` to be hidden first, as the walked states do with `formAt` (T315).

## Fixtures

[`front-end/e2e/fixtures.ts`](../../../front-end/e2e/fixtures.ts) is what a spec imports `test` and `expect` from.
It provides `TEST_USER` (`e2e@example.com`) and `NO_ORG_USER` (`e2e-noorg@example.com`, in no organization), the `authenticatedPage` fixture (signed in as `TEST_USER` from the worker's saved sign-in, on `about:blank`) and the `pageSignedInByTheForm` fixture (signed in through the login page, landing on Markets), `BACKEND_URL` (the `BACKEND_URL` variable, else `stack().backendURL`) for direct API calls from a request context of their own, `APP_API` (`/api`, the address the app's pages call the API at) for calls made with a page's cookies (`page.request`), and re-exports of the page objects.
A spec that needs several people at once drives each in a browser context of its own with `withUser()` ([`front-end/e2e/helpers/withUser.ts`](../../../front-end/e2e/helpers/withUser.ts)), so no two share a session cookie.

`authenticatedPage` and `withUser()` sign in from the worker's saved sign-in ([`helpers/savedSignIns.ts`](../../../front-end/e2e/helpers/savedSignIns.ts)), so a test no longer walks the login form (T905).
Each Playwright worker signs an account in through the form once per browser string, in a browser context of its own, and keeps that sign-in's storage state in memory only, so no run reads another's and a restarted worker starts with none.
Every later test of the worker gets the state applied to its context, then one `GET /api/check-session` through `page.request`, which no `page.route` or request count of a test sees, asks whether that sign-in is still alive.
When none is saved or the check is not a 200, the worker signs in through the form again, saves that and checks again, so a test that ends the shared sign-in (Sign out, a seed's `loginViaApi` on `page.request`, Sign out everywhere, a reset, an account made again) costs the next test one form sign-in and never fails it; two calls that miss on one key at once share one form sign-in.
The key is the address lowercased and `navigator.userAgent`, since a sign-in is held to its browser string ([ADR 0030](../../adr/0030-an-organizers-session-is-held-to-the-browser.md)), so a `withUser()` phone gets a sign-in of its own.
A test handed a saved sign-in starts on a blank page, signed in, and goes where it needs, Markets included.
A test whose subject is signing in, signing out or a sign-in ending takes `pageSignedInByTheForm`, which walks the form and lands on Markets, or opens a context and uses `LoginPage`; a test that needs two pages of one account with separate sign-ins does the same.
[`a-saved-sign-in-is-shared-and-renewed.spec.ts`](../../../front-end/e2e/a-saved-sign-in-is-shared-and-renewed.spec.ts) proves the saving is not lost (two tests in a row hold one session cookie), the recovery from a sign-out, a phone's own sign-in that the desk's does not overwrite, and the shared form sign-in of two people at once; run it as a file, never with `--repeat-each`, since its tests read each other's cookie.
Only an approved organization creates a market, and the site admin, `TEST_USER`, makes approved ones: a spec that makes an organization as any other account and creates a market in it calls [`approveOrganization(orgId)`](../../../front-end/e2e/helpers/approveOrganization.ts) between the two ([when, and what it does](e2e-seeds.md#markets-require-an-organization)); a spec that signs in as another account to see an ordinary organizer's app bar or screens gets no "Approvals" link, which `TEST_USER` has.
Every `page`, and the page `withUser()` opens, is watched by [`helpers/browserSaid.ts`](../../../front-end/e2e/helpers/browserSaid.ts) so that a failing test carries what the browser said (console errors, page errors, crashes, failed requests other than a navigation's aborts), since the suite has failed on pages that never painted with nothing in the stack's logs to say why.
One such cause: a tab can run out of network resources on the dev server's unbundled modules (`net::ERR_INSUFFICIENT_RESOURCES`), its route's chunk then fails to import, and the app mounts with no page.
The fixture's page attaches it when the test fails, and a `withUser()` page when its sign-in or body throws, headed with whose page it was; when the form sign-in behind a saved sign-in fails, its own context attaches what it said, headed "the saved sign-in of <email>", for `authenticatedPage` and `withUser()` alike; [`a-stalled-helper-says-why.spec.ts`](../../../front-end/e2e/a-stalled-helper-says-why.spec.ts) shows the `withUser()` page's attachment and the people-at-scale wait for quiet naming each API request still open and its age.
That wait ([`helpers/peopleAtScale.ts`](../../../front-end/e2e/helpers/peopleAtScale.ts), `requestsWhile`) lets go of the requests the old page still had out when a reload or a `goto` inside it brings a new page, since Playwright reports neither their end nor their failure, and still waits for the new page's own.
It fails after 15 seconds, or after the `within` its caller gives: the self-test gives it 2, since its stall is certain.
Every test, passing or failing, also carries the errors its pages threw, attached to its result as `what the pages threw`, which CI's `e2e-results-shard-*` artifacts keep.
**An error that is the app's fails its test** (T1134): an `uncaught`, `logged` or `crash` entry fails it once its body has ended, naming the error and, where it has them, its page and its first stack frame (a crash has no frame), and a test that had already failed keeps its own error first.
A `caught` entry fails nothing, nor does a warning or a plain line a page printed, so a `catch` block that logs an error puts words before it: a bare one is `logged` and fails the test.
An attempt whose failed requests hold `net::ERR_NETWORK_CHANGED` does not fail for what its pages threw, since [the host's network changed under it](#sharp-edges); any other failed request, `net::ERR_INSUFFICIENT_RESOURCES` included, excuses nothing.
A spec that causes an error on purpose allows it with the option `mayThrow`, an object from the reason to the pattern the error matches, set by `test.use` in that spec and never in a list shared by specs: `test.use({ mayThrow: { 'the spec aborts the read': /fixture: read/ } })`.
The automatic fixture `whatThePagesThrew` ([`helpers/pagesThrew.ts`](../../../front-end/e2e/helpers/pagesThrew.ts)) hears every context of the test's browser, those the test opens itself included, until the test's own context has closed, and returns what it has heard so far to a test that asks.
The fixture's page fails the test as it ends, while its context is still open, so the attempt keeps its trace and video and attaches, as `what the browser said`, whatever that page said; the automatic fixture fails it for what was heard after that, or when the test takes no `page`, and neither names an error the other has.
Each entry is `uncaught` (no code handled it), `logged` (printed bare with `console.error`), `caught` (printed after words) or `crash`, with its words, its first stack frames, its page's path and how many times it came.
Beside the entries are Vue's unhandled-error warnings, the requests that failed and the ones aborted.
The record holds 20 distinct errors (and, when none of them would fail the test, the first past them that would), 10 warnings, 10 aborted requests and 10 failed ones (the first `net::ERR_NETWORK_CHANGED` beyond them too), so a full list may have had more.
A test whose pages threw nothing attaches nothing, whatever its requests did.
Three places are not heard: the browser [`helpers/classicBars.ts`](../../../front-end/e2e/helpers/classicBars.ts) launches for itself, [`helpers/stackReady.ts`](../../../front-end/e2e/helpers/stackReady.ts), which runs before any test, and a page while a `beforeAll` or an `afterAll` runs, since the fixture listens only during a test.
[`what-a-page-throws-is-kept.spec.ts`](../../../front-end/e2e/what-a-page-throws-is-kept.spec.ts) is its self-test: the errors it throws say `fixture:`, and the one it provokes by aborting a view's request is the app's own `The first navigation failed`.
Its tests marked `test.fail()` prove that an error nothing allows fails a test, and a later test reads the message from their results, since a failing `afterAll` behind an expected failure is swallowed with it, so run the spec as a file, never that test alone.
`expectAccessible(state)` runs axe over the page as it stands and fails on any WCAG A or AA violation, one line per element as `rule (impact) target`; its configuration and why `color-contrast` is off are [the design language's](../../design-system.md#what-keeps-this-true).
`settle(page)` ([`helpers/settle.ts`](../../../front-end/e2e/helpers/settle.ts)) waits, bounded, for CSS transitions to end, since a control mid-transition reports its passing paint rather than its own; every sweep calls it before it looks.
It goes on when that wait runs out, since a spinner is a legitimately perpetual animation, and a sweep that hung on one would be worse than one that measured beside it.
The screen sweeps' tests are registered by `sweepTheScreens()`, so Playwright reports each under [`helpers/screenSweeps.ts`](../../../front-end/e2e/helpers/screenSweeps.ts), the line of its `test()` call, never the group's spec file; the describe title names the group, a screen's test runs each check as a step, `<check> at <width>x<height>`, and `npx playwright test e2e/screen-sweeps- --grep '<screen>'` runs the checks of the screens whose names match alone.
So does `expectInside`, the window check of the phone journeys ([`helpers/phoneWindow.ts`](../../../front-end/e2e/helpers/phoneWindow.ts)), since a box read in a slide's last frames stands a fraction of a thousandth of a pixel past where it rests, enough to fail an exact comparison with the window's edge.
The phone of those journeys is a phone's own emulation, not a narrow window: touch, device scaling and a phone's reading of the page's viewport meta, which a plain 390px window has none of.
`expectWholeAddress` ([`helpers/addressBreaks.ts`](../../../front-end/e2e/helpers/addressBreaks.ts)) holds a long email address to breaking only at its `@` or a dot, and its `narrow` mode first makes the line, the content box, too narrow for the address, since a dialog's title keeps room for the close at its right.
The same fixture hides the Vue DevTools floating panel (`#__vue-devtools-container__`) that the dev server injects, in every tab of its context: it overlays the app and intercepts clicks aimed at it, so a test failed on a click that hit that button instead of its own target.
A context a test opens itself with `browser.newContext()` is outside the fixture, so it calls [`hideDevToolsPanel`](../../../front-end/e2e/helpers/hideDevToolsPanel.ts), as `withUser()` does: a click there may otherwise wait on the panel until the test times out, as the vendor's Send code did on the Google Form market's page.
A spec that asserts the panel is hidden reads its `display`, since its box is 0 tall with the panel drawn inside it, so Playwright calls it hidden either way, as [`remember-me-on-the-vendor-page.spec.ts`](../../../front-end/e2e/remember-me-on-the-vendor-page.spec.ts) does in its second tab.
With `TEST_MAP_OUT` set to a directory, as CI's shards set it on [the nightly Test run](ci-and-the-gate.md#the-nightly-test-map) alone, or one started by hand, `test` also records what each test's pages loaded and called and the API calls the Node helpers made for it, each worker to a file of its own there, for [the test map](the-test-map.md) ([`helpers/testMap.ts`](../../../front-end/e2e/helpers/testMap.ts)); with it unset, no fixture of it is added.

## Opening a market, and shelling into Mongo

**A spec opens a market by URL**, the way a bookmark would: `marketSetupPath(id, page)` and `marketScreenPath(id, screen)` in [`helpers/marketScreens.ts`](../../../front-end/e2e/helpers/marketScreens.ts) build the addresses of [every market page](../conventions/every-market-page-has-an-address.md).
The market page's own address, `/<slug>`, is built there too, as the specs' twin of `marketPagePath` in `src/utils/market.ts`, since the E2E helpers import nothing from `src/`.
The Applications page opens on the review's All view, so a spec that walks the one-by-one queue opens it by `oneByOnePath(id)` (`?view=one`), or `ApplicationMonitorPage`'s `goto` or `switchTo` after a move lands there.
Specs no longer plant a market in `localStorage`; nothing about a market is stored in the browser.

**A spec shells into Mongo through `mongoEval`** ([`helpers/mongo.ts`](../../../front-end/e2e/helpers/mongo.ts)), never its own `docker exec`: the container, the address and the flags were once copied into fifteen files.
Each process of the suite runs its scripts in one mongosh in the stack's Mongo container, held by a worker thread ([`helpers/mongoSession.ts`](../../../front-end/e2e/helpers/mongoSession.ts)) and kept from one script to the next, and `mongoEval` blocks until its script has run.
Each script once had a `docker exec` and a fresh mongosh of its own, and on a loaded CI runner one such start took longer than the script's 10 seconds, failing a spec whose retry then passed.
A script is in mongosh's own dialect, loaded as a file ([`helpers/mongoScript.ts`](../../../front-end/e2e/helpers/mongoScript.ts)), and answers what `mongosh --eval` printed: what it printed, and the value of its last statement when that is an expression.
The file keeps the value and the session's loop prints it after the load, since `load()` prints nothing and returns `true`.
Its `const`s and `let`s are its own, so two scripts may each declare a `market`.
Each answer ends with a line naming the session's nonce and how the script ended, which is how `readAnswer` tells one from the next.
An idle session waits for its next script without polling, since it runs in the Mongo container, whose CPU a loaded CI runner starves: mongosh leaves its stdin non-blocking, where a read with nothing to read fails at once, so `sessionLoop` opens `/dev/stdin` again and its read blocks.
The `mongoSession` worker fixture in `fixtures.ts` starts the session before a worker process's first test, so that first start, given 60 seconds to connect, is not counted against a test.
The session ends with its process: mongosh reads to the end of its stdin, which closes as the process exits.
Node runs `mongoSession.ts` itself, as a worker thread outside Playwright's loader, so it imports only Node's modules, `typescript` and `.ts` files named with their extension.
It is for what no endpoint does: a document shaped as an older build wrote it, a token only an email carries, a state a rule now forbids reaching.
The container name comes from `helpers/containerNames.ts` (`E2E_MONGO_CONTAINER` overrides it), resolved from [the stack's identity](ci-and-the-gate.md#stack-identity).

**The session outlives its mongosh, and says why it cannot run.**
A script that runs out its time has its session's `docker exec` killed, since whether the script still runs is unknown, and the next gets a fresh mongosh.
A mongosh seen to have exited between two scripts, as when the Mongo container restarts, is replaced before the next is written, while a script written to one that is gone before its exit is seen is answered with an error, and the script after it gets a fresh one.
A session thread that dies while the main thread is free to hear it is dropped on its `error` or `exit`, so the next `mongoEval` starts another, and the `error` listener keeps the death from ending the test process; one that dies under a blocked `mongoEval` leaves that call to wait out its whole wait.
A thread that cannot load `mongoScript.ts`, which `mongoSession.ts` takes by `import()`, still answers each request at once with why; unanswered, the run's first script, in its global setup, would wait out its whole wait and fail saying only that the thread did not answer.

**The session's unit tests need no stack.**
`aMongoSessionOutlivesItsMongosh.test.ts` drives the session thread with a stand-in `docker` on the `PATH`: one that closes its stdin before it says `ready`, so that the first script's write fails while the process lingers and no exit has been seen, and one whose `error` line is not JSON, which throws in the thread and ends it.
`aMongoScriptKeepsItsLastValue.test.ts` runs `sessionLoop` by plain Node, with `print`, `load` and `sleep` stood in for, and checks that the stdin the loop was given is non-blocking and that it called no `sleep` in the pause before its script.
That stdin is a FIFO, a pipe as `docker exec -i` gives mongosh, where Node would give a child a socket; the test opens its read end first, without waiting, so that the open for writing finds a reader, and closes the write end only after `ready`, since the loop's own open of `/dev/stdin` waits for a writer.

**Discord stands outside the stack**, so a spec that needs it runs the back end's own check against a fake Discord server it writes with [`helpers/fakeDiscord.ts`](../../../front-end/e2e/helpers/fakeDiscord.ts) ([a fake Discord](../../TESTING.md#a-fake-discord), [the Discord connection](../modules/discord.md#who-is-in-the-server)).

## Market dates and plans

**A market that opens applications needs a complete plan with dates still to come** (E31/F01/S01), since [the setup settles on leaving draft](../../business/rules/the-setup-settles-on-leaving-draft.md) and leaving draft needs it.
[`helpers/seeds.ts`](../../../front-end/e2e/helpers/seeds.ts) exports `completePlan()` (a date, a location, a Gold tier with five tables in one section) and `SEED_MARKET_DATE`, a date in 2099 every seeded vendor can attend; a plan whose date differs from the vendors' silently assigns nobody.
The door takes no check-in on a day that has not begun, so a spec that checks a vendor in at the door seeds on `calendarToday()` ([checking a vendor in](e2e-seeds.md#checking-a-vendor-in)).
A spec that seeds a day already over among a market's dates reckons its days, and opens its pages, at UTC+14 (`Pacific/Kiritimati`, as [`the-door-reads-one-set-of-words.spec.ts`](../../../front-end/e2e/the-door-reads-one-set-of-words.spec.ts) does).
Leaving draft refuses a date once it has passed even at UTC-12, so a yesterday reckoned on the runner's clock is refused from noon UTC, while a yesterday at UTC+14 has not yet passed at UTC-12 at any hour.
A spec that picks dates on the calendar uses `upcomingSaturday()` ([`helpers/upcoming.ts`](../../../front-end/e2e/helpers/upcoming.ts)), dates a couple of months ahead of whenever it runs, since the calendar steps a month at a time.

**A plan cannot change after draft, so a spec seeds the room it wants**: `seedAssignedMarket({ tables })` for a smaller one.
Only a spec about a market older than that rule rewrites a settled plan, straight into Mongo with `changeASettledPlan()` ([`helpers/settledPlanChanged.ts`](../../../front-end/e2e/helpers/settledPlanChanged.ts)): an orphaned pin (`placement-pins`, `orphaned-pin-in-assignment`), and the frozen offering that protects such a market's applicants (`essential-fields`).

**A market a spec imports into is `intakeMode: 'csv'`**; a market whose vendors apply on its page says `'form'` ([intake mode fails closed](../../adr/0006-intake-mode-fails-closed.md)).
A `csv` market enters `applications` only holding an application, so a spec that moves one there inserts its applications first, or imports from draft ([ADR 0016](../../adr/0016-one-stage-for-applications-and-review.md)).

**Market dates are calendar days, not instants**: a stored `YYYY-MM-DD` renders as the same day for every viewer, wherever they are.
[`getFormattedDate`](../../../front-end/src/utils/utils.ts) formats with pure UTC arithmetic; never parse a market date through `new Date()` with an offset.
[`date-display-timezone.spec.ts`](../../../front-end/e2e/date-display-timezone.spec.ts) pins it in Honolulu and Tokyo, one zone each side of UTC, through Playwright's `timezoneId`; a zone at a fixed offset between them fails only as one of the two does; neither changes its offset, so daylight saving is [`utils.test.ts`](../../../front-end/src/__tests__/utils.test.ts)'s, which loops its zones, `America/Anchorage` and `America/Los_Angeles` among them, over the formatters themselves.
The spec asserts the calendar's month and the day a click picks in each timezone too, since a calendar does month arithmetic, where a local `new Date()` would slip a day or a month.

## Specs that need the stack to themselves

CI's shards run their hand in two passes ([CI and the gate](ci-and-the-gate.md#ci)): first the spec files of the serial list, [`e2e/serialSpecs.ts`](../../../front-end/e2e/serialSpecs.ts), at one worker, then the rest at the config's workers.
A spec file joins the list when one of its tests needs state that every test shares to stay as it left it between two of its steps.
That is when it counts every caller's reads of a collection (the profiler), asserts that a shared counter reaches its limit or needs the counters it cleared, ends or counts `TEST_USER`'s or `NO_ORG_USER`'s sessions, reads `TEST_USER`'s whole market or organization list, or empties or drops a collection other specs write.
A spec that changes the host's network, as [the key screens'](the-key-screens-pictures.md#the-container) does when its browser's container starts and goes, joins it too, since every other browser on the machine loses its requests to that change.
A spec that only writes documents of its own (its own market, account, address or fake Discord server), or only clears a counter to make room, stays parallel.
Two workers may seed the same shared state at once, so a seed step that reads state every spec file shares and then writes what it found missing is made safe for a second first caller, and its spec stays parallel.
A fixed account is safe at its source: `ensureVerifiedUser()` runs `create_test_user.py` once more when the unique email index refuses a second insert, and passes on its "already exists".
Any other such step runs under the stack's lock, `withStackLock` ([`helpers/stackLock.ts`](../../../front-end/e2e/helpers/stackLock.ts)), and reads inside it, so a second worker that reaches it at once waits, then finds the state made and writes nothing: `seedTheScreens()` takes it around the screens' organization, its admin's and member's places and its two invitations sent only when none waits, `ensureTestOrgAuthenticated()` around its create, `ensureTestOrgs()` around its read of the user's organizations and its create of the rest, and `seedPeopleAtScale()` around its `create_test_user.py --bulk` run, whose addresses every spec that seeds people at scale shares.
The lock is a directory under the OS temp dir, in one directory per stack, keyed by its back end's own address (`BACKEND_URL`) whichever address a caller reaches the stack by.
A holder makes its lock whole under another name and renames it into place, which either lands or fails, at once, for every process on the machine, since a directory never replaces one that holds a file.
A lock is judged by its holder, never by its age: a waiter takes it over once the holder's process is gone, as when a hook timed out inside the step and Playwright replaced its worker, so a retry waits only for the old worker to exit; a takeover removes the lock only when it still names the holder judged gone, and a release only when it names the releaser, so no waiter removes a lock another has just made.
A live holder is waited on for a minute, then the waiter fails naming the lock, and [`global-setup.ts`](../../../front-end/e2e/global-setup.ts) clears the stack's locks before any worker of a run starts.
A release and a takeover first rename the lock aside and remove it under that name: Node's recursive removal takes the `owner` file and then the directory by its name, and a waiter's rename would land on the empty directory left between the two.
The lock is a directory, so [`stackLock.test.ts`](../../../front-end/src/__tests__/stackLock.test.ts) drives it against a real one under the OS temp dir, in Node, and its `node:fs` mock puts another waiter's step between the lock's own file calls, which two waiters left to run would not time.
Its takeover of a gone holder's lock polls a minute apart, so a waiter that waited even once would outsleep the test's timeout.
Where another waiter holds the takeover, it asserts the waiter's own message, since a file error of the takeover would name the lock too.
A seed of a spec's own documents needs neither.
Each entry's `shares` field names the kind of shared state that puts it there; today's are four: the profiler's database-wide read counts, the sign-in counters, the fixture organizer's whole market list, and the host's network.
The sign-in counters' limits are of two kinds, an address's and a caller's ([sharp edges](#sharp-edges)): every test of a pass reaches the stack as the same callers and shares their counts, in both passes, and a spec that clears the counters to make room empties them for every address, so a spec that asserts a limit is reached, or needs the counters it cleared, is serial.
A spec that fails only beside another, as `people-at-scale-organization.spec.ts` did in `T509`, joins the list rather than gains a wait.
Only the shard script keeps the list's files apart: a plain `npx playwright test` with `E2E_WORKERS` above one runs them beside the rest ([TESTING.md](../../TESTING.md#end-to-end-e2e-tests)).
[`serialSpecs.test.ts`](../../../front-end/src/__tests__/serialSpecs.test.ts) fails when an entry names no spec file in `e2e/`, so a rename never moves a file into the parallel pass in silence.
It also fails when the list names a file twice, or when its expression matches another file's path, which would take that file out of the parallel pass.

**A spec counts the database's reads of `users` with `usersReadsWhile`** ([`helpers/peopleAtScale.ts`](../../../front-end/e2e/helpers/peopleAtScale.ts)), which turns MongoDB's profiler on for that collection alone while its `act` runs, and off however `act` ends.
A read the page still has out when it starts, such as the one Markets makes on signing in, is counted too, so start it once the page has shown what it read and the API is quiet, as `requestsWhile(page, {}, …)` waits.
Turning it off also unsets the filter, since a filter outlives the level and decides, in place of `slowms`, which operations the slow-query log writes.
`readsMade` leaves out each `getmore`, the rest of a cursor's answer past its first batch and no new read, so a read per person, whatever its filter, shows as one more per person.
[`people-at-scale-market.spec.ts`](../../../front-end/e2e/people-at-scale-market.spec.ts) holds the count of an opening's reads against the same opening of a one-person market, whose read names no one but its reader, so the batch is the one read the people add.
An organization's opening reads every organization its viewer is in, so a one-person organization of the same owner is no measure of its database reads, and [`people-at-scale-organization.spec.ts`](../../../front-end/e2e/people-at-scale-organization.spec.ts) holds them under 10 instead.

## Sharp edges

**Identity comes from the session cookie alone**: the helpers authenticate by logging in, and no spec or seed sends an identity header.
That, the self-signed certificate and the other suite-wide traps are TESTING.md's [testing gotchas](../../TESTING.md#testing-gotchas).

**The count pills' colours are written out in [`tables.spec.ts`](../../../front-end/e2e/tables.spec.ts)** as the browser reports them, each in a constant named for its token, rather than read from the page, so a token that quietly changes value fails the spec instead of agreeing with it.

**A seed's own market name is made by `uniqueMarketName(prefix)`** ([`helpers/uniqueName.ts`](../../../front-end/e2e/helpers/uniqueName.ts)), the formless phase seed aside, which takes a `randomUUID`: a market's name is its public address, unique across markets, and a name of `Date.now()` alone was made twice when two parallel workers seeded in the same millisecond, so that the second creation was refused.
It adds four random digits to the time, all digits, so that a spec matching `\d+` after the prefix still reads it.

**A vendor's code request asks the human check** ([every code request asks the human check](../../business/rules/a-vendor-signs-in-before-applying.md#where-it-is-kept)): the stack has no site key, so its screens send the placeholder token, and its back end, with `DISABLE_CAPTCHA`, passes any token and refuses a request that sends none, as production does.
An API helper or spec that asks `applicant-login/request-code` for a code, the refusal's own spec (`a-vendors-code-request-carries-the-human-check.spec.ts`) aside, sends `captcha_token: HUMAN_CHECK_TOKEN` from [`helpers/humanCheck.ts`](../../../front-end/e2e/helpers/humanCheck.ts), the one constant, and the vendor's sign-in helpers ([`helpers/vendorSignIn.ts`](../../../front-end/e2e/helpers/vendorSignIn.ts)) send it with the code too, as the screen does.
**Applicant sign-in is rate limited** ([sign-in is bounded](../../business/rules/a-vendor-signs-in-before-applying.md#sign-in-is-bounded)): the run reaches the stack as two callers, its pages and a spec's `page.request` calls to `APP_API` through the dev server's proxy and a spec's own requests to `BACKEND_URL` directly, so the `request-code:*` and `verify-code:*` counts of those two callers, and of each address, whose numbers are in [the one table of limits](../data/users-and-email.md#the-sign-in-is-bounded), are shared by a whole pass; a right code takes its try back.
A spec that fills a count per caller and address with requests over the API and meets the refusal on the screen sends them to `APP_API` with `page.request`, as `sign-in-is-bounded.spec.ts` does, so both are one caller.
[`global-setup.ts`](../../../front-end/e2e/global-setup.ts) clears the counters at the start of every run, so each of a shard's two passes starts with them clear; a spec that signs the same address in more than those counts allow within one run trips the limit, so a spec that spends a code's five tries uses an address of its own.
Clearing them, and the seed locks, assumes one run at a time on a stack: a second run would clear the first one's.
CI retries a failed test twice in the same run, on the same counters, so a constant address its tests ask codes for can pass its limit on a retry; a spec like that takes addresses of its own from `anApplicantEmail()` ([`seedApplicantMarket.ts`](../../../front-end/e2e/helpers/seedApplicantMarket.ts)).
**A spec that needs an address past its own count fills the counter** rather than sending the tries: an address's own count of wrong codes or passwords, past which a try asks the human check, is only reached from many callers.
[`helpers/signInLimits.ts`](../../../front-end/e2e/helpers/signInLimits.ts) names such a limit and fills it for an address in the current window (`fillSignInLimit`), through `mongoEval`, by the key `sign_in_limits.py` computes, after `waitForRoomInWindow`, and reads its count back (`signInLimitCount`), as `a-vendor-signs-in-past-others-wrong-codes.spec.ts` and `an-organizer-signs-in-past-others-wrong-tries.spec.ts` do.
A spec that fills an organizer's count signs in with an account of its own (`ensureVerifiedUser`), so no other spec's sign-in as `TEST_USER` meets the check.
**The organizer's password and code sign-ins are rate limited too**, each per caller and address, per address from all callers before a try asks the human check, and per caller, by the `password:*` and `organizer-code:*` counts in [the one table of limits](../data/users-and-email.md#the-sign-in-is-bounded).
A try that signs in takes its count back, so the suite's hundreds of fixture sign-ins cost nothing; wrong passwords and codes share the caller's counts across a whole pass, so a spec that goes past a limit, or tries many wrong ones, clears the counters in its `finally` (`db.sign_in_attempts.deleteMany({})`), as [`the-sign-in-says-what-to-do-next.spec.ts`](../../../front-end/e2e/the-sign-in-says-what-to-do-next.spec.ts) does.
Its wrong-code test sends no email: the request for a code is answered by the spec, and the code is set where the server keeps it (`plantSignInCode`), so the code it types is wrong whatever ran before.
Asking for an organizer's code, a reset link or a verification link, and signing up, take nothing back: each is counted per caller, per caller and address by the quarter hour and by the hour, and per address in the hour, so a spec that goes past one clears the counters in its `finally` too.
**The counts are kept in fixed quarter hours on the clock** (`back-end/sign_in_limits.py`), so tries that straddle a quarter hour's end are counted in two windows: a spec that fills a limit and then meets it calls `waitForRoomInWindow` ([`helpers/signInWindow.ts`](../../../front-end/e2e/helpers/signInWindow.ts)) first, which waits out a window with less than a minute left, or the try past the limit can land in a fresh window and be allowed.
Every signed-out vendor page, and every vendor request that finds its tab's sign-in ended, also asks to resume a remembered sign-in, counted per caller (`resume:caller`); a refused resume draws the sign-in as no cookie does, so only a spec that needs a resume to pass clears the counters first, as `remember-me-on-the-vendor-page.spec.ts` does.

**A run starts once the stack is ready.**
A stack's interfaces keep changing for a while after `up` returns: each takes an IPv6 address within a second, and changes link state again about 15 seconds later, and Chromium fails whatever it has in flight with `net::ERR_NETWORK_CHANGED` at each change, so the first spec after a stack started lost a module and failed.
`global-setup.ts` waits until the host's newest container interface (`veth`, `br-` or `docker`, aged by its `/sys/class/net` entry) is 20 seconds old ([`networkSettles.ts`](../../../front-end/e2e/helpers/networkSettles.ts)), and prints how long; a settled host, or one with no such interface, waits for nothing.
An interface gone between the listing and the look, as a stopping stack's is, is left out, and a host with no `/sys/class/net` waits for nothing.
Then it waits for the stack itself ([`stackReady.ts`](../../../front-end/e2e/helpers/stackReady.ts)), since `up` returns once the back end's and the dev server's containers run, neither having a health check: for `/api/healthz` to answer 200 through the dev server's proxy, for at most 60 seconds, and then for the sign-in page to draw its email field in a browser of its own, for at most 120 seconds.
It prints `e2e: the stack was ready in <n>s` when that took over 2 seconds, and a stack that never gets ready fails the run with the part that did not, the back end with its last answer or the sign-in page, rather than its first spec.
Another stack starting or stopping during a run can still abort a request: [CI and the gate](ci-and-the-gate.md#the-no-mistakes-gate) has the lock that keeps two gate runs apart.
A test that fails after its browser, the fixture's page or a `withUser` page, saw `net::ERR_NETWORK_CHANGED` gains the annotation "network changed", which says so, beside what the browser said ([`browserSaid.ts`](../../../front-end/e2e/helpers/browserSaid.ts)); such a failure is the machine's, so run the test again rather than chase it.
Playwright cannot stage that error (`route.abort` has no such code), so no spec stages it, and the annotation goes by the browser's own words.
E2E stays on the dev server rather than a built front end, though a build makes fewer requests per page: an API request fails on a network change all the same, a build goes stale at every source edit, so a spec run after a change would test the old code, and the dev-only component library's specs need the dev server.

**A spec finds a market or an organization by name through the page's search, never by scanning the cards.**
Markets and Organizations show 50 cards at a time, Markets in date order unless the address asks otherwise and Organizations in the order the server answers them, which nothing sorts, and the shared test user gathers hundreds of markets over runs on one stack, so a card made in the spec can be past the first page.
`MarketsPage.narrowTo(name)` and `OrganizationsPage.findCard(name)` fill the search when the page draws it and use nothing when it does not, since the page then holds 12 or fewer and shows them all.
[`the-lists-read-cleanly.spec.ts`](../../../front-end/e2e/the-lists-read-cleanly.spec.ts) searches its two cards by the stamp their names share, so the two it compares are those, whatever else the account holds.
Markets' search is drawn only past 12 markets or while the address holds words, so a spec that types into it gives its user 13 markets of its own, as [`finding-a-market.spec.ts`](../../../front-end/e2e/finding-a-market.spec.ts) does, or brings its words in the address (T223).
A spec that only needs a control every Markets page draws takes a phase toggle instead, as [`the-app-bar.spec.ts`](../../../front-end/e2e/the-app-bar.spec.ts) does.

**A test reads nothing an earlier test of its file left behind.**
A failed test ends its worker, so its retry and the tests after it run in a new one, whose `beforeAll` seeds afresh, without what the earlier tests published or moved: a test that read it fails there on every try, as it does when run alone.
Such a test seeds what it reads itself.
In [`phase-rail.spec.ts`](../../../front-end/e2e/phase-rail.spec.ts)'s "The phase rail", the tests of the two addresses, a CSV market's chips and archiving each seed a published market with `seedPublishedMarket`.
Prefer that to making the describe `serial`, which chains every test in it: one failure skips those after it, and a retry runs them all again.
[`the-organizations-default.spec.ts`](../../../front-end/e2e/the-organizations-default.spec.ts) is `serial`, since its tests change one organization's setting in turn, and the test that resets to it runs last, as it takes back the row that the earlier tests set.

**A spec ends an organizer's session on the server**: `mongoEval` unsets the user's `login_id`, so the cookie names a login no account holds and the next request answers 401, as after a password reset; the next sign-in gives the account a new one.
`context.clearCookies()` ends it only in the browser: the stack keeps its sessions on disk, where it stays until it lapses.
A spec that ends it to have a press find it ended ends it as the press's request is sent, from that request's route, as [`a-failure-says-what-to-do.spec.ts`](../../../front-end/e2e/a-failure-says-what-to-do.spec.ts)'s "a session that ends mid-review" does, on an account of its own, since ending `TEST_USER`'s ends every worker's saved sign-in and the pages in flight on it: ended before the press, a read the page sent on its own, such as a drawer's on opening, can find it ended first and take the page to sign in, and the press then waits out the test on a control that is gone.

**A call made with a page's cookies goes to `APP_API`, as the page's own calls do** (E38/F14/S01).
`APP_API` is the address the app's pages call the API at, through the dev server's proxy, so such a call reaches the back end the way the page's do.
Until T318 a `page.request` at `BACKEND_URL` was refused as signed out, since the back end held a session to the client's address as well as its browser; it holds it to the browser string alone now ([the cookies](../conventions/security-invariants.md#the-cookies)), so one there is taken too, but no spec relies on that.
A seed that signs in with a page's cookies (`loginViaApi` on `page.request`) ends the page's own sign-in first, as every sign-in ends the one its browser held, so a read the page still has out answers 401 and the page goes to sign in; `pageSignedInByTheForm`'s sign-in therefore waits for Markets' reads before the test starts, since a fixture account's sign-in, hashed at bcrypt's lowest cost, takes a few milliseconds and lands among them, and `authenticatedPage` starts on a blank page with no read out.
The same seed ends the worker's saved sign-in too, which the next test's check finds dead and renews through the form.
That wait covers only a seed made before the test opens anything, so a spec seeds before it opens a page, as [`phase-rail.spec.ts`](../../../front-end/e2e/phase-rail.spec.ts)'s "a CSV market carries the market's chips" seeds its two markets; a seed made with a page's cookies needs no sign-in of its own, since `page.request` carries the page's session to `ensureTestOrgAuthenticated` and to the spec's own calls to the API, as [`dialog-idiom.spec.ts`](../../../front-end/e2e/dialog-idiom.spec.ts)'s "the name field reads as a field" seeds, before it opens the dialog.
A page of another browser context (`withUser()`'s) is a page too; a request context of its own (the `request` fixture, `playwright.request.newContext()`) is a client of its own, and may call either.
A request with no cookie at all answers 401; [`a-failure-says-what-to-do.spec.ts`](../../../front-end/e2e/a-failure-says-what-to-do.spec.ts) holds that, from a page of the app's origin that runs none of its code.

**A request a page sends from `pagehide` goes with the browser's own User-Agent**, not the Desktop Chrome device's, which Playwright sets through DevTools for the page alone, so the same session protection refuses it with a 401 (T271).
Playwright's `page.on('request')` does not report it either, and as the page closes or leaves, neither a route nor a wait for its response sees it; read what it did from the server.
A spec that has to wait for the answer dispatches `pagehide` on a page that stays, as [`a-layout-tab-closes-with-its-save-out.spec.ts`](../../../front-end/e2e/a-layout-tab-closes-with-its-save-out.spec.ts)'s "leaves another tab's save standing when that one landed first" does.
A spec of a write on the way out of the page uses the browser's User-Agent for its context, as [`the-plan-saves-one-at-a-time.spec.ts`](../../../front-end/e2e/the-plan-saves-one-at-a-time.spec.ts)'s "The plan on the way out of the page" does, with `userAgent` read from `Browser.getVersion` over a browser CDP session.

**Focus an amount field before you `fill` it once it holds an amount** ([an amount field](../../business/rules/an-amount-reads-to-the-cent.md#an-amount-field)).
Such a field rewrites its text on focus, "$50.00" to "50.00", and `fill` selects the text before it focuses the field, so the rewrite drops the selection and what is filled lands after the number ("50.003x").
`await field.focus()` first, as a person focuses it, and `fill` then selects the plain number and replaces it ([`the-pricing-card.spec.ts`](../../../front-end/e2e/the-pricing-card.spec.ts)).
[`one-record-for-a-vendors-day.spec.ts`](../../../front-end/e2e/one-record-for-a-vendors-day.spec.ts) focuses a payment's amount the same way.
Likewise `selectOption` leaves the focus where it was, so focus a select first where a field must have been left.

**`waitForURL` returns when the route changes, not when the new page has loaded.**
An element assertion made straight after it spends its budget on the page's own fetch, which under a full suite's contention sometimes takes longer: the applicant form's spec failed one full run in two this way, on "Loading application form…", while passing alone every time.
Wait for the page to have finished loading, either way, then assert what it shows ([`essential-fields.spec.ts`](../../../front-end/e2e/essential-fields.spec.ts) waits for the signed-in vendor page or its load-failed state, `vendor-page-signed-in-as` or `vendor-page-load-failed`, and takes the retry the page offers).
The spec takes that retry as a workaround, not a fix: under a full suite's load the vendor page's read has sometimes hung past its 15 seconds instead of answering, and the cause of that stall is not known (`E06/F01/S02`).

**An app request reaches the network a little after the code that made it**, since axios (1.21 on) awaits the XSRF cookie from the browser's Cookie Store before it sends each same-origin XHR, where the browser has one (Chromium does), and a stack's API is same-origin, through the front end's `/api` proxy.
So a `page.route` set just before a `goto`, or a `waitForResponse` set just after a click, can catch a request the page before, or the action before, had made and not yet sent.
A route that must fail the screen's own read fails every matching request until the test unroutes it, as [`a-failure-says-what-to-do.spec.ts`](../../../front-end/e2e/a-failure-says-what-to-do.spec.ts)'s `failUntilCleared` does, and a response wait matches what the request carries, as [`automatic-rejections.spec.ts`](../../../front-end/e2e/automatic-rejections.spec.ts)'s `addRule` matches the PUT that ticks the answer.

**A spec takes the browser offline only once the page it stands on has loaded**, as [`a-failure-says-what-to-do.spec.ts`](../../../front-end/e2e/a-failure-says-what-to-do.spec.ts)'s "says the connection, and Try again opens it" does: a lazy import that page still has out fails too, and Try again may then open that page instead of the one the spec's press names.

**A spec that waits on a file chooser listens for it from before the page loads.**
`page.waitForEvent('filechooser')` turns on Playwright's catching of choosers as it is called, without waiting for the browser to agree, so a chooser opened by the very next key press can slip past it and the wait times out with focus still on the input: [`the-upload-steps-are-one.spec.ts`](../../../front-end/e2e/the-upload-steps-are-one.spec.ts) missed its first Enter in 4 runs of 20 this way.
It adds `page.on('filechooser', () => {})` before it opens the page, then waits for each chooser as before.

**A wait on one of the page's own timers runs on `page.clock`, never in real time.**
The spec calls `page.clock.install()` before the page loads and `runFor` the timer's span, as [`the-door-stays-fresh.spec.ts`](../../../front-end/e2e/the-door-stays-fresh.spec.ts) and [`the-door-as-a-map.spec.ts`](../../../front-end/e2e/the-door-as-a-map.spec.ts) run the roster's 15-second re-read.
To prove that nothing happens in a quiet, it stops the clock with `pauseAt` once the action's answers have landed, runs the quiet with `runFor`, and reads a state the page would still hold had it acted: [`plan-saves-once.spec.ts`](../../../front-end/e2e/plan-saves-once.spec.ts) reads the save line, which a save made in the quiet leaves lit ("Saving…" or "Plan saved"), since the timer that clears "Plan saved" never fires on the stopped clock.
A request's own timeout, an axios `timeout`, is the XHR's and runs on no clock a test moves, so a spec meets a failed read through a route instead, and the bound itself is a unit test's ([`applicantReads.test.ts`](../../../front-end/src/__tests__/applicantReads.test.ts)).

**Under a clock that stands still, as `setFixedTime` holds it, a Vue listener may never hear an event a child's Vue listener heard first.**
Vue stamps the event with the time and skips a listener attached at that same time or later.
So a component that only needs to notice what happens inside it, with listeners above it to hear the same event, adds its own with `addEventListener`, as [`ScrollBox.vue`](../../../front-end/src/components/ScrollBox.vue) does: [`the-public-map-phone-card.spec.ts`](../../../front-end/e2e/the-public-map-phone-card.spec.ts) fails without it.

**A jump of the clock runs every timer that came due, the screen's own re-read among them.**
On a screen that re-reads its list on a timer, a spec that jumps a minute to age the words for when the list was last read also sends that re-read, whose answer stamps the list read just now, sometimes before the spec has read the aged words.
[`the-review-tools-hold-still.spec.ts`](../../../front-end/e2e/the-review-tools-hold-still.spec.ts) keeps that re-read out, never continuing its route, and waits until it was sent before it reads them.

**A spec of an emailed link stubs no `/check-session`.**
The signed-out link tests of [`account-links.spec.ts`](../../../front-end/e2e/account-links.spec.ts) and the password-reset test of [`auth.spec.ts`](../../../front-end/e2e/auth.spec.ts) open the link's page as a reader with no session does, and the page is public, so the shell asks nothing there.
A stub answering that the reader is signed in would hide a page that asked again and sent them to sign-in, as such a stub once hid [bug 22](../../records/MVP_BUGS.md#bug-22).

**A press on an `aria-disabled` option is forced, after the option is centred.**
Playwright does not press what is `aria-disabled`, and a person can, so the spec passes `force: true`, as [`the-component-library-combobox.spec.ts`](../../../front-end/e2e/the-component-library-combobox.spec.ts) does on a taken target.
A forced click still lands on whatever lies over the point, and a press on the sticky chrome is a press outside an open list, which closes it, so [`choices-at-scale.spec.ts`](../../../front-end/e2e/choices-at-scale.spec.ts) scrolls the row to the middle of the window first and checks that the point is the row's own.
To show that a press on a disabled menu item does nothing, [`the-component-library-components.spec.ts`](../../../front-end/e2e/the-component-library-components.spec.ts) sends it the click with `dispatchEvent`, since Playwright waits on an `aria-disabled` item, as [`the-layout-draws-as-a-map.spec.ts`](../../../front-end/e2e/the-layout-draws-as-a-map.spec.ts) does too.

**A list that a press must leave open is read after the timer the press sets.**
[`SearchPicker`](../../../front-end/src/components/SearchPicker.vue) closes on a timer it sets at the press's `mouseup`, so a list that is closing still reads as open until that timer has run.
The spec sets a timer of its own after the press and awaits it before it asserts the list is visible.

**What a sweep reads depends on where the page and the pointer stand.**
[`choices-at-scale.spec.ts`](../../../front-end/e2e/choices-at-scale.spec.ts) scrolls to the top before axe reads an automatic rejection's rule with its list open, since axe reads a tick that has passed under the pinned bar as too near the bar's logo.
It also moves the pointer to the window's corner before it sweeps a question in error: the submit press leaves the pointer on the button, whose hover darkens its fill, and a phone has no pointer to leave there.
[`lists-at-scale.spec.ts`](../../../front-end/e2e/lists-at-scale.spec.ts) moves it there before it reads a list's text at AA, since what it last pressed would still show its hover, a look of its own.

**A spec that checks no letter is lost while the address catches up types the search key by key** (`pressSequentially`), since `fill` sets the whole value at once and would not show it, as [`lists-at-scale.spec.ts`](../../../front-end/e2e/lists-at-scale.spec.ts) types its first search on Applications and on Vendors, for a name past the first page; its other searches use `fill`.

**A spec counts a wrapped flex item's lines by measuring a range over its text** (`range.selectNodeContents`, then `range.getClientRects()`), as [`the-component-library-folds.spec.ts`](../../../front-end/e2e/the-component-library-folds.spec.ts) does: the item's own client rects stay one however its text wraps.

**A spec that must see a brief "Loading…" line settles a promise from a `MutationObserver` once the line says it**, as [`the-component-library-list-frame.spec.ts`](../../../front-end/e2e/the-component-library-list-frame.spec.ts) does, so a short read cannot pass before a poll sees it.

**A spec that reads a whole row's box scrolls the row to the window's middle**: brought only as far as its edge, a row rested a fraction of a pixel past the window's foot, as [`the-door-at-three-widths.spec.ts`](../../../front-end/e2e/the-door-at-three-widths.spec.ts), [`the-door-checks-a-vendor-out.spec.ts`](../../../front-end/e2e/the-door-checks-a-vendor-out.spec.ts) and [`the-door-names-a-vendors-business.spec.ts`](../../../front-end/e2e/the-door-names-a-vendors-business.spec.ts) guard against.

**A test of what the browser caches routes no requests**: Playwright turns the browser's cache off while `page.route` is in place, so the reload test of [`the-door-map-draws-its-floorplan-in-step.spec.ts`](../../../front-end/e2e/the-door-map-draws-its-floorplan-in-step.spec.ts) uses none.

**A computed size is compared to a tenth of a pixel.**
CI's layout can read a 36px box as 36.00003, which is a flake and no difference ([`every-select-draws-one-chevron.spec.ts`](../../../front-end/e2e/every-select-draws-one-chevron.spec.ts)).

**A spec whose subject is a whole list signs in as a user of its own**, so the list holds only the markets it seeded and not what the shared test user gathers from every other spec.
[`finding-a-market.spec.ts`](../../../front-end/e2e/finding-a-market.spec.ts) gives its nine spare markets an organization of their own and no dates, so they come last in the date order and stay out of every list it narrows.

**A section of the Assignments page draws only its first 20 tables** until unfolded, and a page object's locator reaches only the tables drawn.
`ResultPage.placementsFor` reads it unfolded, since a seat that is not drawn would read as no placement, and `TablesPage.unfoldTo` presses "Show all" for a row that is not drawn: a started plan's sections are 200 tables long (`finishStartedPlan`).

**A wait for the read a save sets off is set before the act**, so a read that answers quickly is not missed.
A refused save sets off none, so `ToolsPage.savePublicMap` leaves that wait to time out unheard and returns once the save is answered.

**A spec waits for each write a press sets off before it navigates**, since a navigation with one in flight reads a market a press behind: [`review-highlights.spec.ts`](../../../front-end/e2e/review-highlights.spec.ts) awaits each highlight tick, which is its own PUT.

**A follow-up's save goes on to hand the next card over**, a round trip after the dialog shuts, and holds the card's verdicts until it has.
A spec takes the follow-ups into the walk only once the save is done, when Approve is enabled again: taking them in before then asks for the hand-out again, and a late answer can put another card up after the walk has reached the one the spec wants ([`people-at-scale-reviewers.spec.ts`](../../../front-end/e2e/people-at-scale-reviewers.spec.ts)).

**A spec ends a vendor's tab sign-in by spoiling its token** in `sessionStorage`: the server refuses an ended token and a spoilt one alike (`verify_application_token`), and no endpoint hands out an ended one.

**A spec that measures that a press moves nothing scrolls the opener into view first**, since a click scrolls an opener below the fold into view, and that scroll would move what is measured between the two reads.

**A press at a scroller's foot goes through the mouse**, as `VendorExportDialog.pressAtTheBodysFoot` does: it scrolls until the control just shows at the body's foot, as a person does, and presses that point with `page.mouse`, which scrolls nothing, where a locator's `click` may scroll the control first.
[`the-export-dialogs-columns-find.spec.ts`](../../../front-end/e2e/the-export-dialogs-columns-find.spec.ts) presses its find field the same way.

**A spec that shows a key asks for no download first waits for an answer asked for after the key**, since that answer comes after any download the key would have asked for.
[`the-export-dialogs-columns-find.spec.ts`](../../../front-end/e2e/the-export-dialogs-columns-find.spec.ts)'s "Enter in the find field or on a tick does nothing" presses Space, waits for the summary to say so, reads the count, and then presses Enter on Download CSV, which downloads, so the counting is known to see one.
[`the-export-dialogs-filters-fold.spec.ts`](../../../front-end/e2e/the-export-dialogs-filters-fold.spec.ts) waits for the summary of the words it typed in the same way.

**Headless Chromium hides scrollbars**, so a width that a scrollbar would change does not show there.
[`the-market-frame-holds-still.spec.ts`](../../../front-end/e2e/the-market-frame-holds-still.spec.ts) asserts the rule that prevents it, `scrollbar-gutter: stable` on the root element, since the boxes it compares from page to page would match without it.

**A window centred across the browser's window is measured against the box a fixed element is laid out in**, by putting one there, as [`the-payment-tab.spec.ts`](../../../front-end/e2e/the-payment-tab.spec.ts) does: headless Chromium's scroll bar gutter takes 15px from that box which `clientWidth` still counts.

**A drag inside a drawer waits for the drawer to be done sliding in** (`toBeInViewport({ ratio: 1 })`), or its middle lies past the window's edge, as [`the-door-on-a-phone.spec.ts`](../../../front-end/e2e/the-door-on-a-phone.spec.ts) does before its touch scroll.

**A spec that looks for a word on the page reads the page's text one text node a line**, since `textContent` runs neighbouring elements together: "Table A 1" then "Not yet" read "1Not yet", where the word does not stand alone.
[`the-door-reads-one-set-of-words.spec.ts`](../../../front-end/e2e/the-door-reads-one-set-of-words.spec.ts) reads it so, the printed roster's hidden sheet with it.

**One wheel does not always carry on at a fractional box height**: a box can stop a fraction short of its end, and the first wheel spends itself there, so [`the-markets-history.spec.ts`](../../../front-end/e2e/the-markets-history.spec.ts) repeats the wheel in `toPass` until the dialog's body scrolls.

**A spec that scrolls a market screen to its foot scrolls again on each poll**, since the phase rail shows before a tab's own rows arrive: a scroll made while Applications still waits on its list finds a page shorter than the window and moves nothing.
[`the-frame-stays-put.spec.ts`](../../../front-end/e2e/the-frame-stays-put.spec.ts)'s `scrollToBottom` bounds that wait, since a screen shorter than the window does not scroll, and its caller says whether this one must.

**Nothing inside a market screen scrolls or clips on its own**: the page is the scroller, so a box whose content is taller than it, with any overflow but `visible`, is a nested scroller or a clip.
[`the-frame-stays-put.spec.ts`](../../../front-end/e2e/the-frame-stays-put.spec.ts) reads ten of the market's screens for one, `.visually-hidden` excepted, which clips by design.
Its Assignment options card once cut its second option off by 30px inside a scroller nobody could see.
It runs one test a window size, since each opens all ten screens and both sizes in one test took two thirds of its 30 seconds.

**An import dialog that a jump between markets closed stays hidden while the frame draws the other market**, so [`the-first-import-offers-the-reviewers.spec.ts`](../../../front-end/e2e/the-first-import-offers-the-reviewers.spec.ts) asserts the fresh Upload step first, then waits two frames for an answer just in to draw what it would, and only then that no dialog shows.

**A box scrolled up by a fraction of a pixel rounds to -0, which `toBe` tells from 0**, so [`the-payments-page.spec.ts`](../../../front-end/e2e/the-payments-page.spec.ts) rounds each edge it pins as `Math.round(...) || 0`.

**A width that words must fit is read with `getBoundingClientRect`**, since `clientWidth` rounds and words can be cut by a fraction of a pixel, as [`the-rules-table-lines-up.spec.ts`](../../../front-end/e2e/the-rules-table-lines-up.spec.ts) reads a select's.

**A change that must show as one does not land on the value already saved**: the fixture market's max-per-vendor is clamped to its one date, so changing it can give the value it had, and [`the-result-knows-what-it-was-made-from.spec.ts`](../../../front-end/e2e/the-result-knows-what-it-was-made-from.spec.ts) changes the half-table proportion instead.

**Behind an open dialog the page is `inert`, which hit-testing passes through**, so a probe of what is painted on top lifts the marks, calls `elementFromPoint` and puts them back, as [`the-review-tools-hold-still.spec.ts`](../../../front-end/e2e/the-review-tools-hold-still.spec.ts) does.

**A control that must answer to the keyboard is reached with Tab**, not by a script's `focus()`, as [`the-sideways-strips-shade-their-ends.spec.ts`](../../../front-end/e2e/the-sideways-strips-shade-their-ends.spec.ts) walks to the strip's last tab.

**A screen or a state the walk of the screens never draws is checked in the spec that draws it.**
No walk of every control sees a market started from a file, so [`the-questions-come-from-the-file.spec.ts`](../../../front-end/e2e/the-questions-come-from-the-file.spec.ts) asks `namelessControls` of its Questions step, whose new controls are named by the words they show.
No walk reaches a question long enough to fold, and `expectAccessible` leaves contrast out, so the same spec sweeps the fold's text for AA.
It measures that list at a phone's width in a plain window: the Questions tab keeps the desk's 1000px floor in a phone's window (`fitsAPhone`), so the page scrolls sideways there, list or no list, and a phone's own emulation widens its layout to that floor.
A plain window of that width measures the same column, where the list must add nothing to the page's width.

## Chasing a flake

A flake is chased the same way every time, so its report says what was tried; [when a test fails](../../TESTING.md#when-a-test-fails) is where each attempt's trace lands.

**The load.** `stress-ng --cpu <n> --timeout <minutes>m`, always with `--timeout` so it ends by itself, with `<n>` chosen so `uptime` reads a load average of one to one and a half times the machine's cores once it runs, counting what already runs there.
Start it only while `uptime` reads below that band, never push it past the band's top, run one at a time, and stop it by its own timeout or the process id it started with.
Where the load cannot be raised (a session not allowed to start `stress-ng`), run at the load the machine has.
Note `uptime` before and during each run in the report, and report a run that ran below the band as below it.

**A cold stack**, for a flake seen on a stack's first spec: stop the worktree's stack and start it again (a team worker with `team-stack stop` and `team-stack up`), then run the spec as the first thing after it is up.

**The run.** From `front-end/`, `npx playwright test <files> --retries=0 --repeat-each=<k> --output=<a new directory>`, with `<k>` 20 for a single test or file; a fresh `--output` per run keeps each run's traces apart, since a rerun empties the last one's, and holds only the failed attempts' output, since a local run removes a passing attempt's ([when a test fails](../../TESTING.md#when-a-test-fails)).
Before a fix the run must fail at least once; one that does not fail in 20 repeats under load, and 3 cold starts where a cold stack applies, is reported with what was tried, not fixed and not called fixed.
After the fix the same run passes 30 of 30 under the same load.

**A held route makes a race certain.** A `page.route` handler that awaits a promise the test releases holds one read while the page goes on, which turns a suspected race into a yes or no, as the second test of [`undoing-a-verdict.spec.ts`](../../../front-end/e2e/undoing-a-verdict.spec.ts) does.
Never unroute it with a request still held: unrouting lets the held request go on, and the test's later release then throws "Route is already handled".
A hold takes whichever matching read comes next, so a spec first waits for the matching read of the change before it to have come, as [`lists-at-scale.spec.ts`](../../../front-end/e2e/lists-at-scale.spec.ts) waits for the Place button to be enabled, in a dialog that opens only once the tables have been read again, before it holds the read of the tables that the press makes.

**A timeout in a long loop of actions may be its count of actions, not the page.** Every Playwright action is at least one round trip to the browser, and each takes longer as the machine's load rises, so a loop of hundreds of them outgrows the 30-second default on a busy machine though the page's own script, layout and style add little to each.
To tell which it is, read the page's CDP `Performance.getMetrics` (from `page.context().newCDPSession(page)`, after `Performance.enable`) before and after the loop, and time each pass of it.
Where `ScriptDuration`, `LayoutDuration` and `RecalcStyleDuration` stay small next to the loop's time, and the time per pass stays flat from the first passes to the last, the loop is a fixed count of actions whose cost follows the load, and the fix is a budget sized for it with `test.setTimeout`, as [`choices-at-scale.spec.ts`](../../../front-end/e2e/choices-at-scale.spec.ts)'s "finds a fix by typing among 129" has for its 140 values keyed one by one (T337).
There `TaskDuration`, the main thread's tasks of every kind, still took about 80% of the loop, so a small `ScriptDuration` alone does not show the main thread idle: read `TaskDuration` and the flat time per pass with it, and attribute the tasks with a trace before calling them the round trips.
A time per pass that grows along the loop is the page's own, and a budget would only hide it.
An action the next one already does, such as a `focus()` before a locator's `press`, which focuses the element itself, can go too, but it is no fix by itself: dropping that `focus()` from the same loop saved no time that could be told from the load's noise.
