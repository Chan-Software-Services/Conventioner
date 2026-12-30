---
layer: business
kind: flow
describes:
  - front-end/src/components/MarketSummaryCard.vue
  - front-end/src/utils/marketList.ts
  - front-end/src/views/MarketsView.vue
sources:
  - wayfinding/readable-journey/07
  - E21/F02/S02
  - E22/F04/S02
  - E25/F01/S01
  - E31/F02/S02
  - E21/F02/S05
  - bug/14
  - bug/42
  - E14/F01/S02
  - E39/F01/S04
  - E38/F08/S01
  - E38/F15/S03
---

# Finding and opening markets

**Who:** a signed-in organizer.
**Where they start:** the Markets list, where sign-in lands.
**Serves:** [The market's phase says what to do next](../intents/the-markets-phase-says-what-to-do-next.md).

Every market page has its own address, built from the market's id, so a link to any page of a market opens that page ([every market page has an address](../../implementation/conventions/every-market-page-has-an-address.md)).

## What a market's row says

A market is one row on the Markets list, drawn by [`MarketSummaryCard.vue`](../../../front-end/src/components/MarketSummaryCard.vue): its name, its phase badge, its dates, and its organization.
A market whose organization is gone says "No longer available" there rather than dropping the line, which kept the rows from lining up.

- **Dates, not when it was created**: an organizer knows a market by when it runs.
- **The phase**: it is the market's state, and without it a running market looked exactly like a draft on the one screen that shows them all.
- **Not the reader's role**: that is permission detail on a list used to get somewhere, and Manage market says what each role may do there.
- **No progress counts**: the list does not carry them, and each would cost a query per row on a list that grows.

**The row itself opens the market**, on its own pages, in every phase, and on the keyboard its name is the button that does; Manage is the one control beside it, visible rather than behind a menu, since renaming, sharing and deleting a market are what an owner looks for there.
Manage is offered to whoever may read the market, since Manage market is where everyone reads what each role may do on it, and each control inside asks its own row of the table ([the market's actions](../../implementation/modules/market-actions.md#what-the-screens-read)).
Opening never leads to the market's public page: a Google Form market has none before its results are published or it reaches its market days; opening a published one by its public page once answered "Page not found" for every market of the first release, and what an organizer wants of a published market, its check-in address, is on its rail ([the market lifecycle](lifecycle.md#where-the-check-in-address-lives)).

## C1. Signing in lands on Markets

**Status:** Works (`the-app-bar.spec.ts`).
**Task:** "Get back to the market you were working on."

Signing in lands on the Markets list, or on the page the address carried in `next` ([A2](accounts.md#a2-sign-in-and-sign-out)); "Previously opened" on the list is the way back to the market last opened ([C2](#c2-the-markets-list)).
`/` and `/dashboard`, which an older bookmark may hold, forward to it, by way of sign-in for someone signed out, and for someone signed in the logo in [the app bar](../../implementation/modules/app-bar.md) leads there from every page.
It fits a phone, since sign-in lands there on the way to the door (T148): at 390px nothing scrolls sideways or zooms out, whether or not the markets answer has arrived.
Covered by:

- `sign-in-fits-a-phone.spec.ts`
- `the-app-bar.spec.ts`

## C2. The markets list

**Status:** Works (walked live; the finder read from the code and `finding-a-market.spec.ts`).
`/markets` ([`MarketsView.vue`](../../../front-end/src/views/MarketsView.vue)) lists every market whose own page opens for the organizer ([what each role may do](../rules/what-each-role-may-do.md)), with its phase badge, dates ("Nov 17-21, 2025 (5 days)"; two separate days are named both, "Oct 3 and 10, 2026") and organization; a long name is cut with an ellipsis rather than wrapped (bug 14).
Above the list a finder narrows it: "Search" by market name as it is typed (case and accents do not count), "Organization", "Sort by" ("Market date", "Name", "Created") and a "Phase" toggle per stage the phase rail draws, in its order, so no "Offers", which nothing moves a market into (E38/F15/S03), several at once, and none pressed means every phase; once narrowed the count says "N of M markets", and when nothing matches the page says "No markets match these filters" and offers "Clear filters".
The Applications stage's toggle reads "Applications / Review", since the list holds markets of both intake paths and that stage is Review on a Google Form market.
The finder is a view over the one answer of the list endpoint, which holds every market the organizer can reach, not a query to the server ([`marketList.ts`](../../../front-end/src/utils/marketList.ts)).
By market date, upcoming markets come first and past ones after, divided on the viewer's own calendar day, and market dates are compared as calendar days, never through a timezone.
A market is placed by its next date, today or later, since that is what its organizer is waiting on, so one that ran yesterday and runs again next week stands among the upcoming; one with no date ahead is placed by its last, the most recent first, and one with no date at all stands after both.
"Search" is drawn only once the account has more than 12 markets, the length past which every list has its find field ([the list frame](../../design-system.md)), or while the address holds words, so they can always be cleared; once it has the focus it stays until a read changes the listed markets with the focus elsewhere, so clearing it never drops the caret and nothing moves under the press that took the focus away (T223).
The list shows 50 markets at a time under the finder, "Showing 50 of 120" under the count and "Show 50 more" after the 50th, which hands the focus to the first new card; a change to the search, a filter or the order goes back to the first 50, and closing a dialog, which reads the list again, keeps the place.
"Loading markets…" is said only while no market is listed, so that read keeps the list and the finder on screen, and with them the control the organizer was using.
The finder's choices are held in the page's address; a value there that no longer means anything (an organization the organizer has left, a phase the finder does not offer, `offers` included) is dropped, so an old bookmark opens onto markets.
Back from an opened market returns to the same narrowed list, since the address holds it.
The page works from one copy of those choices, and the address follows it: each change is one `router.replace` built from the copy, never from the address, since a replace resolves a tick later and a second change in the same tick, built from the address, would write back what the first had just cleared.
The copy takes the address's choices again whenever they come to differ from its own: on Back, a link or a reload, or once the organizations are known and a stale one is dropped.
While the organizer's organizations are not known, still loading or failed, the address's organization is kept, so a passing error does not erase a bookmarked filter.
The markets and the organizations are read together, so the list is not drawn before the page can judge the address's organization; a failed read of the organizations fails nothing else, so the markets are still listed.
Clicking a card opens the market; "Manage", shown to anyone who may read the market, opens the Manage market dialog ([L3 to L5](ending-and-managing-a-market.md#l3-manage-who-has-access)), where each control asks its own row and everyone reads [who may do what](ending-and-managing-a-market.md#l3a-set-who-may-do-what) (E39/F01/S04).
The list fits a phone, since an organizer at the door finds the market there first (T142): at 390px nothing scrolls sideways, every control is a 44px target, and Manage market and the create-market dialog open inside the window.

**What it says first** is about the account, asked of the server, and arrives with the list, so nothing moves when the answer lands.
`localStorage` knows only what this browser opened, so a missing pointer never says the account has no market; only the server's list does.

- **Invitations waiting:** above every other line, "You have an invitation waiting." or "You have 3 invitations waiting.", with "See invitations" linking to the Invitations page ([answering an invitation](answering-an-invitation.md)).
  The invitations are read beside the markets and again with them, the newest read's answer the one shown; when none wait, or they cannot be read, nothing is said there, and the markets load as before (T538).
- **Previously opened:** one line above the finder names the market this browser last opened ([its pointer](../../implementation/modules/market-store.md)), with its phase badge at a desk, and at 640px and below the name keeps the room.
  The whole line is one 44px control that opens the market, on the keyboard too, and a long name is cut with an ellipsis.
  It shows when that market is among the account's markets and the account has more than one, and it is not a result of the finder, so filters do not hide it and it wears a control's edge, not a card's.
- **The market gone:** in its place, "The market you last opened is no longer available. Your other markets are still here.", or "The market you last opened is no longer available, and there are no others." when the account has none.
  With none left it takes the place of the first-time words and of "No markets found", since the first-time words would be false for someone who had a market.
  It is said once, on the page's first successful read, and then forgotten, so the next visit is silent.
  A later read that keeps the list on screen keeps the note too, its words following the list, so nothing moves under the organizer.
  A failed read says nothing and forgets nothing, since it has learned nothing about the account.
  Deleting that market in Manage on this page drops the line and forgets the market, with no note then or on the next visit.
- **No market yet:** with no market and nothing remembered, "You have not set up a market yet. Every market belongs to an organization - if you are not in one yet, create it under Organizations first.", "Organizations" being a link and "New market" in the page's header the step ([D4](creating-a-market.md#d4-create-a-market-with-no-organization-yet)).
  An account whose last market was deleted on this page reads "No markets found".
- **No approved organization:** when none of the account's organizations is approved, or it has none, "New market" is not drawn, and the line "Only approved organizations create markets." is said after the invitations' line, in the place of the no-market-yet paragraph ([D7](creating-a-market.md#d7-no-approved-organization)).
  While the organizations are read, or when that read failed, "New market" is drawn as before.

Covered by:

- `access-control.spec.ts`
- `finding-a-market.spec.ts`, whose user owns 13 markets so its search is drawn
- `markets-opening-words.spec.ts`
- [`marketsOnlyApproved.test.ts`](../../../front-end/src/__tests__/marketsOnlyApproved.test.ts) for the line said with no approved organization
- [`marketsOpeningWords.test.ts`](../../../front-end/src/__tests__/marketsOpeningWords.test.ts) for the invitations' line
- [`theMarketsAndOrganizationsAtScale.test.ts`](../../../front-end/src/__tests__/theMarketsAndOrganizationsAtScale.test.ts) for the search at 12 and 13 and the first 50 of 51

## C3. Open a market by its address

**Status:** Works (walked live).

1. `/markets/<id>` lands on the page the market is worked on in its phase (see [the lifecycle](lifecycle.md#the-phases)).
2. Every page has its own address: `/markets/<id>/setup`, `/form`, `/applications`, `/settings`, `/assignments`, `/vendors`, `/attendance`, `/stats`, plus the `/import` and `/start-from-csv` flows and a location's `/layout/<location>`.
3. Two old names forward, each with its query: `/markets/<id>/assignment` to `/settings` and `/markets/<id>/result` to `/assignments`; the floorplan beta's `/markets/<id>/floorplan` forwards to `/layout`, the market's first location's layout.
   Nothing older forwards: its address answers "Page not found", and `setup?tab=<page>` opens the plan ([old addresses](../../implementation/conventions/every-market-page-has-an-address.md#old-addresses)).
4. An id you cannot reach shows "This market does not exist, or you do not have access to it." with "Choose a market".

Covered by:

- `every-market-page-has-an-address.spec.ts`
- `one-market-from-the-server.spec.ts`
- `the-frame-stays-put.spec.ts`

## C4. The navigation menu

**Status:** Works (walked live).
At a desk [the app bar](../../implementation/modules/app-bar.md) holds the logo, or in a market's workspace the organization's logo where it has one and the market's name in the logo's place, then Markets and Organizations as links, the current one marked, and an account menu showing the address and holding Connected apps ([connecting an app](connecting-an-app.md#q6-the-connected-apps-page)), Change password ([A4a](accounts.md#a4a-change-a-password-while-signed-in)), Sign out and Sign out everywhere ([A2](accounts.md#a2-sign-in-and-sign-out)).
At 640px and below the bar is the logo, or in a market's workspace an arrow back to Markets, the organization's logo where it has one, and the market's name, and a menu button at its right, which opens a sheet under the bar holding Markets and Organizations, the current one marked, the address, Connected apps, Change password, Sign out and Sign out everywhere; choosing a row, Escape or a press outside it closes it.
Sign out everywhere asks first, in a dialog, from either.
Every organizer account has the same links and account menu in it, whatever their role, on every page but a market's own public pages, "Page not found" included, and Conventioner's site admin an Approvals link too; someone not signed in sees the logo alone but on a market page.
A market's market page and vendor page are the vendors' and the shoppers', so they show their own bar to an organizer who opens them too (T260): the vendor page the logo alone, with no link, and the market page, the map included (T422), the logo and "Vendor sign-in" to the vendor page ([ADR 0039](../../adr/0039-a-markets-address-is-its-public-page.md)); a market address that answers "Page not found", a draft's among them, keeps the organizer's full bar.
Covered by:

- `sign-out-everywhere.spec.ts`
- `the-app-bar.spec.ts`
- `the-way-in-lines-up.spec.ts`

The rule on who sees which markets is [what each role may do](../rules/what-each-role-may-do.md); its gaps worth a spec are in [walking the flows](../../implementation/testing/walking-the-flows.md#coverage-map).
