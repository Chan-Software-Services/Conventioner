---
layer: implementation
kind: module
describes:
  - front-end/src/components/MarketArrival.vue
  - front-end/src/components/MarketBar.vue
  - front-end/src/components/MarketFrame.vue
  - front-end/src/components/MarketPages.vue
  - front-end/src/utils/marketPage.ts
  - front-end/src/views/PaymentsView.vue
  - front-end/src/views/ToolsView.vue
sources:
  - wayfinding/the-market-frame/map
  - wayfinding/the-market-frame/01
  - wayfinding/the-order-of-the-work/map
  - wayfinding/the-assignment-tab/02
  - E21/F04
  - E22/F04/S01
  - E22/F04/S02
  - E22/F04/S03
  - E26/F10/S01
  - E31/F03/S02
  - E21/F04/S01
  - E21/F04/S02
  - E45/F01/S01
  - E38/F01/S01
  - E38/F08/S01
  - E46/F01/S02
  - E44/F02/S01
  - E38/F15/S04
---

# The market frame

Every market screen stands in [`MarketFrame`](../../../front-end/src/components/MarketFrame.vue): a card whose top, the market's bar and the whole [phase rail](phase-rail.md), sticks under the app bar while the page scrolls from 1024px; up to 1023px, a phone or a portrait tablet, only the bar does.
On a desk three layers are pinned, [the app bar](app-bar.md), the market bar and the rail, 176px on a draft market with its line of blockers, at 1280x800 and 1920x1080 alike, a cost accepted for always seeing where the market is; and every screen that carries the rail carries the frame, since a frame pinned on one market screen and scrolling away on the next is the inconsistency it exists to remove.
The import, start-from-CSV and layout flows stand in it too.
A screen hands it the market from [the market store](market-store.md) and renders its own content in the frame's slot.

## What it draws

- **The bar**, [`MarketBar`](../../../front-end/src/components/MarketBar.vue): the market's seven tabs and nothing else, 44px high at every width, Market Setup, Application Form, Applications, Assignment, Attendance, Tools and Stats.
  It is rendered once, by the frame; a screen draws no title or Back button of its own.
  The market's name and its organization's logo stand in [the app bar](app-bar.md#the-markets-name) above it, which the frame tells the market it shows.
  The market bar's ground and its marks, and the rail's phase line under it, wear [the organization's colour](../../design-system.md#an-organizations-colour) when it has one.
  The underline is the tab being looked at, and the dot the tab the market is worked on in its phase; a tab opens the page carrying the dot when it holds it, else its first page.
  A CSV market's form tab is called "Questions".
- **The rail**, under the bar, once the market is in hand.
- **The page row**, [`MarketPages`](../../../front-end/src/components/MarketPages.vue), only for a tab with more than one page: the Assignment tab's Settings, Assignments, Vendors and Payments ([`PaymentsView.vue`](../../../front-end/src/views/PaymentsView.vue), [payments](../../business/flows/payments.md)).
  It stands under the rail and pins with the frame from 1024px, and a dot after a page's label marks the page the market is worked on in its phase (`currentPage`), as the bar's does for a tab.
  Between Assignments and Vendors a link keeps the day, section, tier and table size in the address (`placeFilterQuery`), so going from who is at which table to who is where keeps the question asked.
  It is a quieter row than the bar's tabs, small muted pills on white, since its links are pages of one tab and not places of their own.
- **A `pinned` slot** for a screen's own control that must stay in view with the frame from 1024px, such as the vendor search; below that it scrolls away with the rail.
- **The tab's note in place of the page** while the tab is out of its phase (`tabNote` in [the market guide](market-guide.md)), or **the screen's content**.
  The note stands in for a tab's pages only, never for a flow the tab holds: a Google Form market's first import is the work its draft Applications tab is waiting on (E38/F04/S01).
- **Why the person looking may change nothing**, the market read's `readOnlyReason`, once, under the rail and above the page, on every page of the market ([what each role may do](../../business/rules/what-each-role-may-do.md)).
  The server sets it when the market is archived or none of the table's changing actions is the person's ([the market's actions](market-actions.md#what-the-screens-read)); the frame decides nothing about who may.
  Not on an archived market, which the rail says ([an archived market is read-only](../../business/rules/an-archived-market-is-read-only.md)), and not under a tab's note.
  **A tab's note replaces the read-only line along with the page**, by design: the note says the one thing the page would say, so a Viewer on Attendance before Market Days reads "Opens when the market is published." and no read-only line, which is not the line missing.
  At the door, in Market Days, the page is there, and so is the line: under the built-in table a Viewer reads it above the roster and is offered no Check in and no Undo, at a phone's width as at a desk's (`a-viewer-at-the-door-reads-why.spec.ts`, E38/F15/S04).

These are the frame's words: the market bar, a tab, the phase rail and a phase; "Market Setup" names a tab, never the page, and the plan is what it edits, each card of it a plan card.
A tab is a place to look and never a state: the market's state is its phase, on the rail alone.

**Every tab stays on the bar for the market's whole life**, Attendance included: `tabsFor()` returns all seven in every phase, and a tab out of its phase says when it matters rather than disappearing.
Stats, last, has no phase of its own and no note: it reads the market from its first application to its archive, and says "Nobody has applied yet." until someone has.
Tools, just left of it, has none either: it holds the manual tools an organizer runs whenever they choose, each a card of a `.card-grid` on the page's inset, two cards today: the [Discord card](discord.md), then the [Public map card](public-map.md#the-card) ([`ToolsView.vue`](../../../front-end/src/views/ToolsView.vue)).
A tool is run in any phase until the market is archived, where a part of the plan settles on leaving draft; who may use one is its own row of the table, and someone the row refuses reads its card and can change nothing on it.
A tool added later is one more card of the grid and decides nothing else ([the design language](../../design-system.md#layout)).

[`front-end/src/utils/marketPage.ts`](../../../front-end/src/utils/marketPage.ts) says which tab holds which page (`TAB_PAGES`), which tab a flow stands under (import under Applications, start-from-CSV and a location's layout under Market Setup), and which page a route is (`pageOfRoute`), the one reading of it so the bar and the page row can never disagree.
`hasAssignment` is the one statement of "an assignment is stored", read by the pages that ask whether there are rows to show: Assignments, Vendors, Payments, the run button on Settings and the Discord card.
The dot, the tab's page and the landing read the served `allocation` instead (`currentPage` and `pageForTab` in [the market guide](market-guide.md)), since tables assigned by hand alone store rows but are no table allocation.

## Sharp edges

**The frame places itself and says what shows until the market arrives.**
The page gutter (on three sides; the card hangs from the app bar), the card's width, corners and white ground, and the loading, missing and failed states are the frame's own.
The card's corners are square at the top, where it meets the app bar, and `--radius-card` at the bottom.
While the market is on its way the bar holds its place with no tabs, and the app bar above it draws a muted block where the name will be (`market-bar-loading`); a market that failed to arrive or is missing draws no bar.
Until the market is in hand [`MarketArrival`](../../../front-end/src/components/MarketArrival.vue) says "Loading market…", that the market could not be loaded with a retry, or the one message for a market that is missing or not this organizer's.
A screen's content is rendered only once its market is in hand, and `@retry` lets a screen refetch its own data beside the market.
`MarketSetupView` keeps its frame at the top of the page (`justify-content: flex-start` on its root), never centred down it: under `safe center` the whole card, bar and rail with it, floated to the middle of the window on a page shorter than the window, so the market's bar moved as the organizer changed tabs (E21/F01/S02).

**A failed re-read of the market is said once, by the frame.**
While [the market store](market-store.md#interface)'s `rereadFailed` holds (a re-read failed, other than a 404 or 403, and none has landed since, the next one's `refreshing` included), the card says "Could not update the market. It is shown as it was last read." with Try again, right under the pinned block and above the tab note or the read-only note, on every market screen (T421).
The line is there because the screen keeps the market as last read, so without it a dropped connection leaves the organizer reading an old market as the server's.
It is `--mm-red` at `--text-sm` with `role="alert"`, Try again a `btn btn--secondary btn--compact` after the sentence where it fits and under it where it does not; testids `market-reread-failed` and `market-reread-retry`.
It is inset as the read-only note is, the phone's `--space-4` only on a screen that fits a phone, and not pinned, so on a phone it scrolls with the page.
Try again is the arrival's `retry`: it re-reads the market and emits `retry` to the screen.
A market that failed to arrive, or is missing, says only the arrival's words, never this line; `aFailedMarketRereadIsSaidOnce.test.ts` holds each case.
A screen that pads itself or renders its own arrival is how one market's pages came to put the frame in four different places.
A page inside the card insets its content `--space-6`, the rail's inset, so what the frame says above a page (`market-read-only`) lines up with it; Market Setup's tabs were 40px in until T15, and [the import](../../business/flows/import.md) 32px until T181.
The bar's row is inset `--space-6` too, so the first tab's box and the rail's first stage line up.

**Sticky, never a scroller.**
From 1024px the bar, the rail and everything the rail grows (a refused move's blockers, an error, the archived note) stick together at `top: var(--banner-h)`, the app bar's height as a token, a fixed 44px.
Never give a frame screen an `overflow` scroller of its own: a sticky element inside an `overflow` ancestor silently stops sticking.
The height of what is pinned under the app bar is measured (a `ResizeObserver`) and published as `--market-frame-h` on the card, so a screen's own sticky column sits at `top: calc(var(--banner-h) + var(--market-frame-h))`: the frame's block from 1024px, the bar up to 1023px.
The height is the unrounded one, `getBoundingClientRect().height`, as [`PinnedTools`](../../../front-end/src/components/PinnedTools.vue)' is, since a rounded `offsetHeight` would let a row pinned under the frame rise by the fraction it rounded away.
The pinned block is at `z-index` 20, over the page it pins over and under the app bar (30) and the vendor drawer (50 and 60).

**Up to 1023px only the bar pins, as on a phone.**
At 1023px and below the frame's wrapper gives up its box (`display: contents`) and the bar takes `position: sticky` at `top: var(--banner-h)` itself, since a sticky element sticks only inside its parent and the bar must stick against the card.
The rail, the page row and the `pinned` slot are then the card's own children, in the page's flow, and scroll away with it; what the rail grows grows in that flow, under the rail.
The observer cannot measure a box-less element, so there it measures the bar.
It observes the bar as well as the frame, and takes up each new bar as the market arrives and measures again, since a box-less frame's observer reports nothing when the bar comes or goes.
The bar, pinned alone there, is at `z-index` 21, over the rail's menu (20), which scrolls under it.
The layout sweep fails on any phone market screen whose app bar and pinned bar reach lower than 150px of the window ([the design language](../../design-system.md#what-keeps-this-true)); at 390x844 the two end at 88px, against 409 at the door when the whole block pinned.
The break is the frame's own, not the app's phone break at 640px: between them the frame's gutters and every phone rule at 640px stay off, and only the pinning is the phone's.
At 720x900 the whole block and Payments' toolbar pinned 459px, half a portrait tablet's window (T180's check, T263).
`the-payments-page.spec.ts` ("up to 1023px only the market bar pins ...") scrolls Payments at 390, 720, 1023, 1024 and 1280: up to 1023 the rail and the toolbar move with the page and what is pinned, and `--market-frame-h`, end at the bar; from 1024 the rail and the toolbar stay and the pinned block ends under the toolbar.

**The phone's gutter follows the screen's layout, not the window.**
A screen that keeps the 1000px desktop floor (every market screen but those [the design language](../../design-system.md#layout) lists as fitting a phone) is a desk's layout scrolled sideways in a phone's window, so its page keeps the desk's 24px inset there.
The frame's own insets follow it: the card takes `market-fits-a-phone` only where the screen fits a phone by its route's `meta.fitsAPhone` (`fitsAPhone` in [`utils/fitsAPhone.ts`](../../../front-end/src/utils/fitsAPhone.ts), as `App.vue` lifts the floor by), and the phone's 16px gutter of the bar's row, the rail, the page row, the read-only note, the failed re-read line and a tab's note is scoped to it.
A draft market's Attendance, its tab's note in place of the page, stood that note's words at x 40 under a rail at 32 on a phone, until the note took the gutter too; `a-draft-market-lines-up-on-a-phone.spec.ts` holds the note's words on the rail's first step at 390 and at 1440.
`meta.fitsAPhone` is `true` for every page of a route, or the list of the `page` values that fit on a route that is several pages: Market Setup's view carries `['applications']`, so its Applications page fits a phone and its plan, form and Settings do not, and `MarketSetupView` lifts its own 1000px floor by the same `fitsAPhone` answer (T180).
The meta is typed (a `RouteMeta` augmentation in `fitsAPhone.ts`), so a misspelt page fails the type check.
Scoped to the window instead, at 390 on Payments, while it kept the floor, the bar, the rail, the page row's labels and the read-only note stood 8px left of the page's own notes and titles (T153 review finding 7).
Only the gutters are scoped: the pinned bar, the rail's sideways spine and its wrapping end follow the window, since the window's height is what they spare.
`the-payments-page.spec.ts` ("in a phone-sized window, a page that keeps the desktop floor ...") measures both at 390x844: on Settings the frame stands on the page's inset, and on Payments and Assignments on the phone's.
The card is at least the height of the window under the app bar, so a short page fills it.

**A page says only its own lock; the frame says the person's.**
The plan says why its setup settled (`setupLockReason`), the form's steps why the form locked, and the Settings page why its rules settled; each disables a control on the table's answer for the action it takes (`mayTake`, [the market store](market-store.md#where-a-screens-permission-comes-from)), but none repeats `readOnlyReason`, or a Viewer reads the same sentence twice on one page.
A location's layout offers nothing to upload or calibrate on the person's lock and says only the setup's; past Draft, on the setup's lock alone, it offers the upload, since a layout started then follows the plan ([ADR 0034](../../adr/0034-a-layout-started-after-draft-follows-the-plan.md)).

**Every market screen is `--workspace-max` wide, and the frame sets it.**
A screen in the frame sets no width of its own, or moving between a market's screens makes the frame jump.

**Where the bar is too narrow for the tabs, they scroll inside it.**
Where the bar is narrower than the tabs (`@container market-bar (width < 49rem)`), they scroll sideways rather than widening the page, since seven tabs are wider than a phone; among the market screens only those that fit a phone reach that width (`meta.fitsAPhone`; see [attendance and the door](attendance-and-door.md)), on a phone or a tablet, since at the desktop floor the bar is 968px wide.
The 49rem, 784px, is just over the tabs' own 731px and the row's two 24px insets, 779px.
It is the bar's own width, not the window's, that decides, and `the-market-on-a-phone.spec.ts` ("between a phone and a desk") holds each market place that fits a phone at 720 and 768.
The strips that scroll there bring the tab and the page being looked at into sight, as the phase rail's spine does the current phase ([a `ScrollBox`'s `data-keep-in-sight`](../../design-system.md#the-primitive-layer)), which `the-sideways-strips-shade-their-ends.spec.ts` holds for the tabs and the spine.
The page row there scrolls away with the rail, each page's link a one-line 44px target by its line's height, so its current mark keeps its place.
On a phone (640px and below), on a screen that fits one, the links touch, each label on the phone's 16px gutter with its pill reaching into it, so the Assignment tab's four pages fit a 390 phone; a narrower one scrolls the row sideways inside itself, as the bar's tabs do, never the page.
The row's own `--space-2` of padding there keeps a link's focus halo inside the scroller.
Both strips stand in a [`ScrollBox`](../../../front-end/src/components/ScrollBox.vue) with `axis="x"`, so no bar is drawn and a shade says which end has more, the bar's with `tone="bar"` for its own ground (T217); `the-sideways-strips-shade-their-ends.spec.ts` drags each at 390 and 320 and finds the shades come and go.
Where a strip fits, it sets `--scroll-box-overflow: visible` on the root, so it scrolls only where its own rule asks: at a desk it is no scroller, clips no page link's outer halo and draws no shade, and the bar's and the page row's links stand where they did.
The `nav` holding the links stands inside the box, so the test ids `market-bar-tabs` and `market-pages` name the scroller, and the page row's border and ground are on the box's root.
The fourth page, Payments, ran past the card at 390 and squeezed Assignments onto two lines until then (E44/F02/S01); `the-assignment-tabs-pages.spec.ts` measures the row at 390 and 320, and the layout sweep's Assignments states at 390 find a link outside the row.
A focused tab wears the white halo for the dark bar, drawn inside the tab at every width: a tab is as tall as the bar, so outside it the app bar and the card would hide the halo's top and bottom, and the scroller would clip it ([the design language](../../design-system.md#the-primitive-layer)).
[`the-stats-tab.spec.ts`](../../../front-end/e2e/the-stats-tab.spec.ts) measures each width: at 1280 and at 1000 the seven tabs hold one row under a 60-character name on the form path, whose "Application Form" is the widest bar; at 390, on Stats, the tabs scroll inside the bar and the page does not scroll sideways.

**The bar's two marks are an underline and a dot.**
The underline already says which tab is open, so where the market is worked on is a dot after that tab's label and never a second underline: two treatments for two ideas on one control stop a bar being readable.
The dot is 5px, inline in the label's own run of text and raised by `vertical-align: calc(0.5cap - 2.5px)`, so its centre is the middle of the label's capitals at any type size; `vertical-align: middle` centred it on the lower-case letters, and a flex item of the tab would be centred on the tab instead.
The page row's dot is the same 5px mark, raised the same way.

## Why

The bar and the whole rail pin as one block on a desk, whatever the rail grows, because the two alternatives prototyped each lost something the frame exists for: condensing on scroll hid every stage but the current one, which is the rail's reason to exist, and made the frame jump as it changed size; pinning one line and letting the blockers float laid "add market dates" over the very Dates card it asked the organizer to fix.

On a phone the same block cost half the screen: at 390x844 the app bar and the pinned frame took 409px at the door and on Tools in market days, 442 with an application page on the rail and 280 in draft, so the check-in list scrolled in the lower half of the window (T142).
Pinning the rail costs a desk 150px for always seeing where the market is; a phone, and a portrait tablet since T263, keeps that through the bar's dot, which says where the market is worked on, and the rail is one scroll up.
Letting the rail scroll away loses neither of what the condensed rails lost, the spine or a still frame: it only moves the rail into the page.

Four tabs, with the Assignment tab's pages in a row under the rail, won over two other navigations prototyped on every market screen: a flat bar of six tabs put Vendors and Attendance on it with nothing to show before an assignment, and only just fit beside a long name at 1280; the market's screens listed down the frame's left side cost 200px of every market screen and looked like nothing else in the product.
The bar holds seven tabs since Attendance stayed on it for the market's whole life (E31/F03/S02), Stats joined it (E45/F01/S01) and Tools joined it (E46/F01/S02), while Vendors stays a page of the Assignment tab; Stats is a tab rather than a page under Applications because the figures planned for it, seats and money among them, would sit oddly under the applications (Daniel's choice in T92's planning).
Seven tabs fit under any name, since the name stands in the bar above them and the tabs' row is theirs alone.
Tools is a tab of its own, immediately left of Stats, by Daniel's hand walk of E46/F01/S02: a tool runs in any phase, while the plan it used to stand beneath settles on leaving draft.
The page row names each page for what it holds: Settings the rules and the run, headed "Assignment settings" so it is not taken for the market's own settings on Market Setup, Assignments and Vendors beside each other the assignment by table and by vendor, and Payments the money the seats are owed, beside the seats it is for rather than on Stats, which reads and does not chase (Daniel, T92 Q16; E44/F02/S01).

The layout decisions behind the frame (two widths, the frame stays put, the frame places itself) are in [the design language](../../design-system.md#layout).
Tables, Vendors and Attendance used to draw a title of their own with no tabs, so moving between a market's screens was two kinds of navigation; addresses are [every market page has an address](../conventions/every-market-page-has-an-address.md).

The glossary concept it serves: [Market](../../business/concepts/market.md).

## Superseded

- The market's name stood in the market bar beside its tabs, and on its own line over them where the bar was under 59rem, so a phone pinned 138px and the bar was 50px at a desk (T1118 moved the name to the app bar).
- The Assignment tab's first page shared the tab's name, and the page row was what made it read as "the tab, and its first page"; its second was Result.
  They read Settings and Assignments, named for what they hold (E38/F08/S01).
- Only Market Setup said why a person could change nothing, so a Viewer met the Assignments page's seats as plain text and took the page for broken; the frame says it on every page, and Market Setup's plan says only its own lock (T15).

- Attendance was to join the bar once the market was published, so the bar grew with the market (wayfinding/the-assignment-tab/02); every tab stays on the bar for the market's whole life, and a tab out of its phase says when it matters (E31/F03/S02).
- The market's page was "the market workspace" and its white container "the settings panel" (wayfinding/the-order-of-the-work/map); the page is the market frame's card, which every market screen shares (E21/F04).
- The list screens' Back rows sat in a `footer` slot of the frame, pinned to the bottom of the window so they stayed reachable at any scroll (E21/F04/S02); the frame has no footer, and a screen draws no Back button, since every page is reached from a tab or the page row (wayfinding/the-assignment-tab/02).
