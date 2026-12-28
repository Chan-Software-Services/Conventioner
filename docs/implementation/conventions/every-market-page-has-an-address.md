---
layer: implementation
kind: convention
describes:
  - front-end/e2e/every-market-page-has-an-address.spec.ts
  - front-end/src/router/index.ts
  - front-end/src/utils/market.ts#isHere
  - front-end/src/utils/market.ts#layoutPath
  - front-end/src/utils/market.ts#marketPagePath
  - front-end/src/utils/market.ts#marketPath
  - front-end/src/utils/market.ts#openMarket
  - front-end/src/utils/market.ts#resolutionPath
  - front-end/src/utils/market.ts#vendorPagePath
  - front-end/src/utils/routeQuery.ts
  - front-end/src/utils/vendorDrawer.ts
  - front-end/src/views/MarketLanding.vue
sources:
  - wayfinding/readable-journey/map
  - wayfinding/the-assignment-tab/01
  - wayfinding/the-market-frame/03
  - wayfinding/the-assignment-tab/02
  - wayfinding/the-assignment-tab/map
  - E21/F02/S02
  - E22/F04/S02
  - E21/F02
  - E21/F02/S04
  - E45/F01/S01
  - E38/F08/S01
  - E46/F01/S02
  - E44/F02/S01
  - E38/F13/S01
---

# Every market page has an address

**Every market page has its own address, and every market screen is addressed by the market's id.**
A link to any of them, bookmarked, shared or opened in a second browser tab, opens that page of that market; nothing about which market is open lives anywhere but the URL and [the market store](../modules/market-store.md).

The glossary concept: [Market](../../business/concepts/market.md).

## The addresses

The routes are in [`front-end/src/router/index.ts`](../../../front-end/src/router/index.ts):

- `/markets/:marketId/{setup,form,applications,settings}` are the pages of one view, `MarketSetupView` (`SETUP_VIEW_PAGES`); `settings` is the Assignment tab's Settings page, apart from `setup`, Market Setup's plan.
- The Application Form tab keeps its step in its query, `form?step=<essentials|questions|preview|review>`, so a blocker's fix, a bookmark or a shared link opens Review setup as `form?step=review` (T206); no step, an unknown one, or one the path lacks (`preview` on a Google Form market) opens the step the tab opens with none ([building the application form](../../business/flows/form-tab.md)).
- `/markets/:marketId/assignments`, `/vendors`, `/payments`, `/attendance`, `/tools` and `/stats` are views of their own; the Payments page keeps its filter, search and sort in its query ([payments](../../business/flows/payments.md)), and the Vendors page its search beside its filters, as `search` ([vendors](../../business/flows/vendors.md)).
- Applications All keeps its filter, Mine, "Assigned to" and search in its query beside the view, as `status`, `mine`, `reviewer` and `search` ([reviewing applications](../../business/flows/review.md#the-all-view)).
- `/markets/:marketId/import`, `/start-from-csv` and `/layout/:locationId` are flows, entered from a tab rather than places to go; each stands under one tab, the import under Applications and the other two under Market Setup (see [the market frame](../modules/market-frame.md)).
  `/markets/:marketId/layout` alone opens the market's first named location's layout, and its address is built by `layoutPath(marketId, locationId)` beside `marketPath()` ([the layout page](../modules/floorplan-placement.md#the-layout-page), T257).
- `/dev/components` and `/dev/components/:entry` are not market pages either: they are the [component library](../modules/component-library.md), registered only in a development build, so in production they are "page not found" as any unknown address is.
- `/connect/:requestId` and `/connect/refused` are not market pages: they are where an app sends the organizer to allow it, the first signed in and named by the request's id, the second public and saying why the app was not trusted ([connecting an app](../../business/flows/connecting-an-app.md)).
- `/account/connected-apps` is not a market page: it is the account's own, where an organizer sees the apps connected to them and disconnects one, reached from the first row of the account menu ([the Connected apps page](../../business/flows/connecting-an-app.md#q6-the-connected-apps-page)).
- `/discord/connected` is not a market page: it is where Discord's approval screen sends the organizer back, its market named by the state it carries, in the tab Connect Discord opened; it says the outcome and links to that market's Tools ([the Discord connection](../modules/discord.md)).
- `/organizations/approvals` and `/organizations/approval` are not market pages either: the site admin's Approvals page, and the page an approval link opens, public and carrying its token in the address's fragment, which it moves out at once ([approving an organization](../../business/flows/approving-an-organization.md)).
- `/:marketSlug` alone is the market page (`market-page`, [ADR 0039](../../adr/0039-a-markets-address-is-its-public-page.md)), [`MarketPublicView`](../../../front-end/src/views/MarketPublicView.vue), for anyone in every stage: the market's [public map](../modules/public-map-page.md), [`PublicMapView`](../../../front-end/src/views/PublicMapView.vue), while it is open, the application call while the market takes applications, and otherwise a notice of where it stands.
  The map keeps its day, location and table in the query, `?date=<YYYY-MM-DD>&location=<id>&table=<id>`, with `router.replace`, so a printed link or QR code opens one table on one day.
- `/:marketSlug/vendor` is the vendor page (`vendor-page`), [`VendorPage`](../../../front-end/src/views/VendorPage.vue), where a vendor signs in and reads their application, result and seats ([ADR 0022](../../adr/0022-the-vendor-page-is-signed-in.md)).
- Both are public and flagged `meta.vendorFacing`, so the app bar shows them the vendors' way to everyone, an organizer included.
  A slug naming no market, or a gated market's (a draft's included), answers "Page not found" alike on both routes, and the organizer keeps the full bar there ([the app bar](../modules/app-bar.md)).
  A deeper address under a slug (`/<slug>/vendor/<anything>`, `/<slug>/apply`) falls to the catch-all, "Page not found", keeping the address, whoever is signed in ([`theMarketsTwoAddresses.test.ts`](../../../front-end/src/__tests__/theMarketsTwoAddresses.test.ts)).
- `/markets/:marketId` alone is [`MarketLanding`](../../../front-end/src/views/MarketLanding.vue), which opens the market, shows the frame's arrival, and then replaces itself with the page the market is worked on in its phase: `currentPage` in [the market guide](../modules/market-guide.md), a reading of the guide's table.
  Opening a market from the list, its "Previously opened" line or a new market all come through it ([`openMarket`](../../../front-end/src/utils/market.ts)), so none of them has to know which page a phase belongs to.

**A move to another page opens at its top**, directly under the pinned frame, wherever the last one was scrolled to, a move on the market bar's rail within one view included (E21/F04/S01, E32/F01/S01).
Back and Forward return to where the reader was, and a change of the query alone, such as a filter, leaves the page where it is (the router's `scrollBehavior`).

Which of these routes fit a phone, and why, is [the design language](../../design-system.md#layout).

**Every address is built with [`marketPath()`](../../../front-end/src/utils/market.ts)**, and the market page's and the vendor page's with `marketPagePath()` and `vendorPagePath()` beside it, each slug encoded; nothing spells a market path by hand.
The E2E specs build the two public ones with the twins of the same name in `front-end/e2e/helpers/marketScreens.ts`, but for `intake-mode.spec.ts`, which walks the two as the slug and a suffix, to compare a gated market's with an unknown slug's.

## A page's own state is replaced, the drawer's opening is pushed

A page's filter, view or date kept in its query changes with `router.replace`, so a link and a refresh agree with what is on screen and Back leaves the page rather than stepping through them.
A page that clears a filter or closes a panel kept in its address drops that key from the query, so a link, a refresh and Back agree with that too; `withoutQueryKey` ([`routeQuery.ts`](../../../front-end/src/utils/routeQuery.ts)) gives a query without one key.
The [vendor drawer](../../business/flows/vendor-drawer.md) is the one part of a page whose opening is a step of its own ([`useVendorDrawer`](../../../front-end/src/utils/vendorDrawer.ts), E38/F13/S01): opening it from closed pushes `?vendor=` with `vendorDrawer: true` in the entry's `history.state`, and closing it goes `router.back()` when that entry is the drawer's own and the one before it is the same page without the drawer, so Back (a phone's back gesture, the browser's button) closes it and stays on the page, its filter and scroll as they were.
Its tab and another vendor while it is open replace the entry, a vendor its History tab names on the Vendors page included, so one Back closes it; a drawer reached by a link has no step of its own to take back, and closing it replaces the address instead, so it never leaves the site.
A browser answers Back later, with a `popstate`, so the entry is still the drawer's until then: a second close before it lands takes no second step, and `backClosesTheVendorDrawer.test.ts` makes `history.go` answer late and waits past that answer, so a second step would have landed too.
"The same page" is the path and the query's values as the router resolves them, not the addresses as text, since the browser holds an address as it was typed, with `%20` where the router writes `+`.

## Old addresses

Two old names of a market's pages forward, each with its query: `/markets/:marketId/assignment` to `settings` and `/markets/:marketId/result` to `assignments`.
The Assignment and Result pages took those names ([the assignment and its result](../../business/flows/assignment-and-result.md)) after the release of 2026-10-18, which served the old ones, so those are what organizers bookmarked until v1.1.0 (2026-11-08), the first release with the new names; the two forwards can go after a release or two.
`/dashboard`, where signing in landed until Markets took over, and `/` forward to `/markets`.
`/markets/:marketId/floorplan`, the floorplan beta's wizard, forwards to `/markets/:marketId/layout`, which opens the market's first location's layout, since a location's layout took the beta's place (T257).
`/:marketSlug/map`, the public map's address before T469, forwards to `/:marketSlug` with its query and hash, so a shared link opens the same day, location and table.
`/:marketSlug?door=<code>`, which a door poster printed while the market's address was the vendor page holds, forwards to `/:marketSlug/vendor?door=<code>`, on the way in (the route's `beforeEnter`) and on a second scan in an open tab (the market page's watch of the query).

Nothing else is kept for an old link, since nothing links to it:

- `/init`, `/register`, `/vendors`, `/market-setup`, `/import-applications`, `/assignment-results` and `/floorplan-editor` fall to `/:marketSlug`, so each answers as a market that does not exist, and a market may hold the name.
  [`every-market-page-has-an-address.spec.ts`](../../../front-end/e2e/every-market-page-has-an-address.spec.ts) opens them while no market holds the name, and again as the names of markets that do.
- `/markets/:marketId/tables` falls to the catch-all, "Page not found".
- `setup?tab=<page>` opens the plan: nothing reads `tab`.

## A guard names a page

A transition guard's `resolution_link` (in [`back-end/guards.py`](../../../back-end/guards.py)) names a page of the market relative to its own pages, such as `applications` or `setup`, perhaps with a query, and never which market or a redirect.
[`resolutionPath()`](../../../front-end/src/utils/market.ts) is the one reading of it, for the rail's fix and the blocker panel alike.
Neither offers a link to the page the reader is on.
The rail and the blocker panel both ask [`isHere()`](../../../front-end/src/utils/market.ts): the same path, and every query value the link names, so `form?step=review` is offered from Your questions and not on Review setup, and `applications` is not offered on `applications?view=one`.

## What breaks it

- A screen that reads its market from anything but the route's id.
- A link built by string concatenation instead of `marketPath()`, `marketPagePath()` or `vendorPagePath()`.
- A `resolution_link` naming an old address: it would be followed through a forward, or to "Page not found".
- A new market page added without its route, so it cannot be bookmarked.

What an organizer sees of the addresses, from the Markets list to an old bookmark, is [finding and opening markets](../../business/flows/finding-a-market.md).

## Superseded

- Addressing market screens by the market's id was ruled out of scope, with a guard on the screens that read no market instead (wayfinding/readable-journey/map); every market screen is addressed by its id (wayfinding/the-market-frame/03, E21/F02/S02).
