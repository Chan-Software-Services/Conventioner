---
layer: implementation
kind: module
describes:
  - front-end/e2e/sign-out-everywhere.spec.ts
  - front-end/e2e/the-app-bar.spec.ts
  - front-end/index.html
  - front-end/src/App.vue
  - front-end/src/__tests__/signingOutEverywhere.test.ts
  - front-end/src/__tests__/theAppBarsApprovalsLink.test.ts
  - front-end/src/__tests__/theAppBarsVendorLink.test.ts
  - front-end/src/__tests__/theBarsCurrentPlace.test.ts
  - front-end/src/__tests__/theTopBarNamesTheMarket.test.ts
  - front-end/src/components/AppBar.vue
  - front-end/src/components/PageNotFound.vue
  - front-end/src/components/SignOutEverywhereDialog.vue
  - front-end/src/components/icons/IconBack.vue
  - front-end/src/utils/currentPlace.ts
  - front-end/src/utils/sessionEnded.ts#endTheSessionOnTheServer
  - front-end/src/utils/sessionEnded.ts#forgetTheSession
  - front-end/src/utils/sessionEnded.ts#signOut
  - front-end/src/utils/sessionEnded.ts#signOutEverywhere
  - front-end/src/utils/signedIn.ts
  - front-end/src/utils/siteAdmin.ts
  - front-end/src/views/ConnectedAppsView.vue
  - front-end/src/views/PasswordResetRequestView.vue
  - front-end/src/views/PasswordResetView.vue
---

# The app bar

[`AppBar`](../../../front-end/src/components/AppBar.vue) is the way between the organizer's places, always in sight; in a market's workspace it says which market, too.
`App.vue` renders it once, in its sticky `header`; the [market bar](market-frame.md), the black band beneath it on a market screen, is the market's own navigation and stays separate.
The header is sticky, not fixed, so it keeps its place in the flow and no screen pads for it, and it is in reach at any scroll position (E17/F04/S01).
It sticks only while the page is what scrolls, so the shell grows past the window rather than taking a viewport height ([layout](../../design-system.md#layout)), and no ancestor of the header may clip or scroll.
The routed view is wrapped in the app's one `main` landmark, on every route, apart from the bar: a wrapper in `App.vue`, not each view's root, so no view has to remember to be it.

## What it holds

**A fixed 44px white band with a thin line under it and no shadow.**
`--banner-h` is `44px` at every window size, and everything sticky reads the token, so nothing measures the bar.
Its `--space-4` of side padding lines what stands first in it up with the market frame's card edge and the phone's gutter.
On a phone a market screen pins this bar and the tabs under it, 44 + 44 = 88px, inside the layout sweep's 150px limit.

**In a market's workspace the market's name stands where the logo does everywhere else** ([below](#the-markets-name)).

**The whole logo, 26px tall, leads to Markets.**
Signed in, it is a link named "Conventioner, Markets"; signed out, it is an image with no link.
On Markets the link says nothing of being current, `aria-current-value="false"`, so a screen reader hears the current page once, on the place's own link.

**Markets and Organizations are links in a `nav` named "Main", and Approvals a third for Conventioner's site admin alone.**
Each is the band's full height; the current one is `--brand-words`, semibold, with a 2px underline over the band's line, and carries `aria-current="page"`.
In a market's workspace `--brand-words` is [its organization's colour](../../design-system.md#an-organizations-colour), when it has one; everywhere else the bar sets the token back to the green on itself (`.app-bar-outside-market`).
Every link holds its heavier words' width open, so moving between the places never nudges the link beside it.
A link's words take `line-height: normal`, the line box `main.css` gives a control, so they stand level with the account button's words.

**Which place is current is one pure function of the route**, [`currentPlace`](../../../front-end/src/utils/currentPlace.ts): a route with a `marketId` param or named `markets` is Markets, `organizations` is Organizations, `approvals` is the Approvals page's place, and any other route has none.
A new market screen needs nothing there; [`theBarsCurrentPlace.test.ts`](../../../front-end/src/__tests__/theBarsCurrentPlace.test.ts) reads it off the router's own routes.

**The account menu is `RowMenu` with its `trigger` slot.**
The button shows the address and a chevron, 32px tall and at most 260px wide; the address gives way first when the window is short of room, cut with an ellipsis, with its whole value as a `title` on the words, down to 120px beside a market's name, which is cut only after that.
The words name the button, as [every control is named](../conventions/every-control-is-named.md#the-rules) asks, so `RowMenu`'s `label` then names the open menu alone.
It holds Connected apps, first, which opens [`ConnectedAppsView`](../../../front-end/src/views/ConnectedAppsView.vue) ([the page](../../business/flows/connecting-an-app.md#q6-the-connected-apps-page)), then Change password, Sign out and [Sign out everywhere](#sign-out-everywhere).

## The market's name

**On every screen in the market frame the bar shows the market's name in the logo's place, the page's one `h1`** (`market-bar-title`; the door code's full screen, a dialog over the page, has its own), in Merge One at `--text-lg`, on one line, its whole value as a `title`.
A market's own screens are where a person works longest, so the bar's best place says which market they are in, and the bar under it is left to the tabs.

**At a desk the name stands before Markets and Organizations, with no arrow**: Markets is the way back to the list.
When the row is short the account's address gives way first, to 120px, then the name, with an ellipsis; a link is never cut.
`the-app-bar.spec.ts` holds that with a 60-character name at 1280, 1000 and 641.

**On a phone an arrow stands before the name, a link named "Back to Markets"** (`app-bar-back`), since Markets is behind the menu button there.
Its target is 44px square from the window's edge, and the arrow's own line ([`IconBack`](../../../front-end/src/components/icons/IconBack.vue)) starts on the 16px gutter, where the logo starts elsewhere.
A long name gives way between the arrow and the menu button and pushes neither out, at 390 and at 320.
The arrow and the Markets link both go through the router, so [unsaved work asks](../conventions/unsaved-work-asks-before-it-is-dropped.md) as it does for any link.

**Before the name stands the logo of the market's organization, when it has one** (T1118): [`OrganizationLogo`](../../../front-end/src/components/OrganizationLogo.vue) without its tile, 32px and contained, `--space-2` before the name, after the arrow on a phone, its text alternative the organization's name.
It neither shrinks nor wraps, so a long name is what gives way.
The bar loads the logo's component only once a frame has told it of a logo, so a visitor, and an organizer in the market of an organization with none, load nothing more.
A space of the logo's size holds its place while the component and then the picture arrive, so the name does not move.
A logo that cannot be read gives the place up, and so does a component that cannot be loaded.
[`the-workspace-wears-the-look.spec.ts`](../../../front-end/e2e/the-workspace-wears-the-look.spec.ts) holds the top of a market's workspace, logo and [colour](../../design-system.md#an-organizations-colour), at a desk, at 1000px and on a phone.

**The frame tells the bar its market; the bar never imports the market store**, which would put the store in the code every page loads first.
[`MarketFrame`](../../../front-end/src/components/MarketFrame.vue) calls `marketShown` in [`currentPlace.ts`](../../../front-end/src/utils/currentPlace.ts) with a symbol of its own, the route's market id, the name, or no name while the market is read, and its organization's logo, or none, and the bar draws what `shownMarketFor` answers for the route it is on.
The bar asks for a logo at `/markets/<id>/organization-logo` with the logo's version in the query, so a replaced logo is read afresh.
A frame takes back only what it told, since the next screen's frame mounts before the last one unmounts: were it one shared value, the leaving frame would clear the name the arriving one had just given.

**While the market is read a muted block holds the name's place** (`market-bar-loading`), the arrow before it on a phone.
A market that is missing or failed to load has the logo, and so has every page outside the frame, a market's [vendor pages](#who-sees-what) included.
[`theTopBarNamesTheMarket.test.ts`](../../../front-end/src/__tests__/theTopBarNamesTheMarket.test.ts) holds each of those over the frame and the bar mounted together.

## Who sees what

**One rule: a known signed-in organizer gets the full bar, on every route but a market's market page and vendor page, and nobody else gets more than the logo, but for the market page's link to the vendor page.**
There is no list by role, since a role belongs to a market or an organization and not to the account.
So a Viewer's bar is an Owner's, an organizer with no organization has Organizations to make one in, sign-in shows a vendor the logo alone, and an organizer who opens "Page not found" keeps the full bar, with no place marked current.

**A market's two public pages stand apart from the organizer app, to everyone** (T260): the market page at `/<market>`, which shows the [public map](public-map-page.md) while it is open (T422), and the vendor page at `/<market>/vendor` ([ADR 0039](../../adr/0039-a-markets-address-is-its-public-page.md)).
They are the vendors' and the shoppers' pages, so an organizer who opens their own market's reads it as a vendor would, with neither the places nor the account menu.
The routes say so with `meta.vendorFacing`, which [`isVendorFacing`](../../../front-end/src/utils/currentPlace.ts) reads, and [`theBarsCurrentPlace.test.ts`](../../../front-end/src/__tests__/theBarsCurrentPlace.test.ts) holds that `market-page` and `vendor-page` are the only routes that set it.
The vendor page shows the logo alone, with no link.

**The market page's bar carries one link, to the vendor page**, at the end of the logo's row, once the page has answered found (the call, a notice or the map): "Vendor sign-in", or "Your vendor page" for a tab signed in for that market (the application store's `isAuthenticatedFor`, which the market page reads), to `vendorPagePath(slug)`, `app-bar-vendor-link`, 44px tall on a phone, so the map's own design needs no vendor control.
Its words end on the gutter's edge, as the logo starts on the other: a negative right margin takes back the link's own 12px of side padding.
The market page tells the bar its slug answered found (`marketPageAnswered`), with whether the tab is signed in for it, again as a sign-in starts or ends there, and takes that back as it goes or moves to another slug; `vendorLinkFor`, which the bar reads, names the slug and that sign-in only on `market-page`, for the slug that answered found, while the bar stands apart.
The market page holds the vendor's sign-in, so the bar, in the entry chunk every page loads, never imports the application store: importing it put about 9.9 KB more on every first paint, past [the bundle budget](../testing/ci-and-the-gate.md#the-bundle-budget).
So the link never shows while the page is loading, after a failed read, or once the page, or the map under it, answered "Page not found": an unknown slug's page reads as it did.
What a visitor reads in the bar over the map is [the market's map](../../business/flows/the-markets-map.md#k8-a-visitor-finds-a-vendor).
[`theAppBarsVendorLink.test.ts`](../../../front-end/src/__tests__/theAppBarsVendorLink.test.ts) mounts the bar over the app's router view in each state, and `the-app-bar.spec.ts` reads the link signed out, as a signed-in vendor and as the organizer, at a desk and on a phone.

The market page and the map under it tell the bar their slug answered absent as the vendor page does, below.
Each route also answers "Page not found" itself, for a slug naming no market (`/<slug>` and `/<slug>/vendor` alike) and for a gated market's pages, a draft's even to its own organizer ([a gated market answers as absent](../../business/rules/a-gated-market-answers-as-absent.md)).
That is no vendor's page, so [`VendorPage`](../../../front-end/src/views/VendorPage.vue), [`MarketPublicView`](../../../front-end/src/views/MarketPublicView.vue) and `PublicMapView` each tell the bar its slug answered absent (`vendorPageAnswered`) and, when the page goes, takes that back for the slug it answered for, since by then the route is already the next page's; and [`standsApart`](../../../front-end/src/utils/currentPlace.ts), which the bar reads, then gives the organizer the full bar there as at any deeper unknown address.
While the page is still reading its market, and when the read failed, the bar stands apart.
`VendorPage.test.ts` makes its fake route's params reactive, as the router's are, and moves them on before unmounting, so a page that took back whatever slug the route then held would fail it.

**The bar's reading of who is signed in is one, the shell's.**
[`App.vue`](../../../front-end/src/App.vue)'s `user` starts from the stored user ([`signedInEmail`](../../../front-end/src/utils/signedIn.ts)) and is read again after every navigation, so each way a session starts or ends (signing in, Sign out, `endSession`, a 401) only changes what is stored and moves, without telling the shell.
It is read again on a `storage` event too, for what makes no navigation here: another tab signing out or in as someone else, and `forgetTheSession`, which raises that event in its own tab, since a tab hears only another's change.
So a finished reset drops the bar at once, 2 seconds before the page moves on, and a tab left open never goes on naming an account that has gone, an open sheet closing with it; what that tab already shows stays until its next read, which answers as whoever the shared cookie now is.
The session probe corrects the stored address when it answers, and `user` is provided to the bar and to "Page not found".
So the bar stands before the probe answers, with the account menu in it from the first paint.
A person can then sign out under the probe, so its answer counts only if the stored user is still the one it asked about: a late answer brings back neither the bar nor a note that the session ended.
That guard reads this tab's copy of what is stored, which can lag a sign-out in another tab, so the probe writes only a correction: an answer repeating the stored user writes nothing, and cannot put back a user that sign-out took away.
The router's `requireSignIn` and the Assignments page read the stored user through `signedInEmail` as well, so to them too a stored value that is not an address is nobody signed in, and the guard never throws on one.
The stored address is only this browser's copy, for showing people themselves (the account menu, "(you)" beside their name, Mine in the review) and for choosing what the client opens or draws (`requireSignIn`, a screen's signed-out state); who they are is the server's to know, from the session.
`rememberSignedIn` in [`signedIn.ts`](../../../front-end/src/utils/signedIn.ts) stores it as a JSON string, and `signedInEmail` also reads an object holding an `email`, the shape unit tests store.

**The shell makes no probe on a public page**, so a stale stored user on "Page not found" or a password page shows a full bar.
That says nothing about any market, and its links lead to sign-in, since the first read of the page they open answers 401 ([a session that ends mid-work](../conventions/an-exception-never-reaches-a-client.md)).

**Approvals is drawn only while `siteAdmin` is true, and is the last place** (T832), in the nav and in the sheet alike, to [the site admin's page](../../business/flows/approving-an-organization.md).
[`siteAdmin`](../../../front-end/src/utils/siteAdmin.ts) is one module-level ref, set from the session probe's answer (`/check-session` says `siteAdmin`) and, for a sign-in, by `readSiteAdmin` before the next page opens (the sign-in page is public, so no probe ran there), and cleared when the session goes, so the bar needs nothing but the stored user to start with: it draws the full bar before the probe answers, and Approvals joins when it does.
A probe is made only on a page that is not public, and sign-in is public, so the sign-in page asks `/check-session` itself (`readSiteAdmin`) before it opens the next page.
Signing out clears it, a stored user turning to nobody clears it, and `forgetTheSession` clears it, so the next person on a shared browser never sees the link.
The ref only decides whether the link is drawn; the page's routes and the server hold the rule, so a stale `true` shows a link that answers "Only Conventioner's site admin does this.".
[`theAppBarsApprovalsLink.test.ts`](../../../front-end/src/__tests__/theAppBarsApprovalsLink.test.ts) holds each of those.

**["Page not found"](../../../front-end/src/components/PageNotFound.vue) offers Markets to a signed-in organizer and Sign in to anyone else.**
It decides on the person alone, never on the address, so a gated market and a missing one read identically to each ([a gated market answers as absent](../../business/rules/a-gated-market-answers-as-absent.md)).
It offers that one way onward because the product has no public landing page, and its words stay generic because one way to it is a stranger guessing addresses at a market that takes its vendors by import: a page that told a gated market from a missing one would confirm which addresses are real.
Its words stand at the bar's own 16px inset, on the logo's left edge, at a desk as on a phone.

## The sheet, on a phone

**At 640px and below the links and the account menu stand aside for a menu button**, a 44px square at the band's right named "Open menu" or "Close menu", with `aria-expanded` and `aria-controls`; its icon is the menu's, or the close icon while open.
Its box runs 12px into the gutter, so its icon, not its box, stands by the gutter's edge.
It keeps a transparent 1px bottom border and clips its background to its padding box, so its hover tint stops short of the band's line, which the row stands over.

**The button opens a sheet hanging from the bar**, the window's width, white with `--shadow-card`, over a `--mm-scrim` (`rgba(0, 0, 0, 0.5)`) scrim that fills the window below the bar.
The scrim and the sheet start under the bar, so the button that closes the sheet stays in sight and in reach.
It holds the same things as the desk's bar, in 44px rows: Markets and Organizations in a `nav` named "Main", a line, the address in `--mm-text-muted`, then Connected apps, Change password, Sign out and Sign out everywhere.
The current row is `--brand-words`, semibold, and carries `aria-current="page"`; a row's words stand on the 16px gutter, under the logo's left edge or the arrow's.
Each row is filled white and the sheet's whole width, as a menu's item is, so the whole row is the target and its focus mark runs its width.
A long address wraps whole, since a `title` is no use to a thumb, and the row grows with it.
The address's row is not a control, so it keeps its white ground under the pointer.
Taller than the window, the sheet scrolls within itself, in a [`ScrollBox`](../../design-system.md#the-primitive-layer) that shades the edge with more beyond it.
Its height is capped at `100dvh` less the bar's, since a phone's browser bar would otherwise cover its last row.

**It behaves as a modal, without being a dialog.**
It is a list of places and not a form in a window, so it is not an `AppDialog`, but it keeps a modal's contract ([dialogs](../conventions/dialogs.md)): `useInertBehind` holds the page out, the logo or the arrow and the market's name with it, with the sheet, the scrim and the menu button as its parts, since the button is how it closes, and holds the page's scroll while the sheet is open.
The bar redraws what stands at its left when a market lands or goes, so it names its market to `useInertBehind`, and a name or a logo that lands behind an open sheet is held out as well.
Focus moves to its first row on opening; Escape, a press on the scrim and the button close it and return focus to the button (`useEscapeToClose`, `useFocusGoesBack`).
Opening it focuses the menu button first, since a tap does not focus a button in every browser, and `useFocusGoesBack` gives focus back to what held it on opening.
Choosing a row closes it, as does any route change, and a window that widens past the break, since the button is gone there and nothing would be left to close it with.
[`modalsHoldThePageInert.test.ts`](../../../front-end/src/__tests__/modalsHoldThePageInert.test.ts) reads a full-window cover by its CSS and this scrim starts under the bar, so [`modal-inert.spec.ts`](../../../front-end/e2e/modal-inert.spec.ts) holds its wiring.

## Change password

**Change password leads to the emailed reset page, `/reset-password-request`, with no page and no server change of its own.**
[The page](../../../front-end/src/views/PasswordResetRequestView.vue) fills its email field from the shell's `user`, so the address is in no URL, and the field stays editable; signed out, it is empty.
The rest is [the reset everyone uses](../../business/flows/accounts.md#a4-reset-a-forgotten-password).

**The two password pages say only what is true of the person reading them.**
To someone signed in, the request page does not ask for an address it already holds, and its link and the reset page's read "Back to Markets" and go there, since `/login` would only forward them.

**Setting the new password ends the session it is set in.**
`reset_password` gives the account a new login id, which ends every session of it, so [the reset page](../../../front-end/src/views/PasswordResetView.vue) calls `forgetTheSession`, and its link goes back to reading "Back to sign in".
Without that the stored user would turn the page's move to `/login` into a move to a page that answers 401, and sign-in would say "Your session has ended", when ending it is what they just did.
The answer does not say whose link it was, so a link for another account forgets this browser's stored user too, and the page also posts `/logout` through `endTheSessionOnTheServer`, `signOut`'s own call, so the session this browser held is over and not only forgotten.
Another tab here drops to the logo at once, as above, and its next write answers 401 and lands on sign-in saying the session ended.
For the person's own link the post answers 401 and changes nothing, and the page moves on only once the post has been answered.
A failed reset forgets nothing.

## Sign out

**[`signOut`](../../../front-end/src/utils/sessionEnded.ts) is the one sign-out**, the account menu's and the sheet's, beside `endSession`.
The bar calls it only once [`mayEndTheSession`](../conventions/unsaved-work-asks-before-it-is-dropped.md#signing-out-and-a-session-that-ends) has answered true, so work a screen can still save is asked about first, and a "Stay" sends nothing.
From the sheet, focus goes to the menu button before the sheet closes, so the question gives focus back there.
It posts `/logout` (`endTheSessionOnTheServer`, which a finished reset uses too), then forgets `localStorage` and the market store (`forgetTheSession`) and goes to `/login`, whether or not the post succeeded, so a sign-out that failed on the wire still leaves this browser signed out; a post that never reaches the server is logged and goes no further.
It uses `fetch`, not the app's `axios`, so a 401 from `/logout`, which is a session already over, is not told as a session that ended under the organizer.

## Sign out everywhere

**Sign out everywhere, the account menu's and the sheet's last entry, ends every sign-in of the account, on every device and browser, this one too** (T311).
Unsaved work is asked about before the dialog opens, by the same `mayEndTheSession` as [Sign out](#sign-out), and a "Stay" opens nothing.
It opens [`SignOutEverywhereDialog`](../../../front-end/src/components/SignOutEverywhereDialog.vue), a narrow destructive [dialog](../conventions/dialogs.md) on `AppDialog`, "Sign out everywhere?", saying "This signs out every device and browser, including this one, and disconnects every connected app.", with Cancel and "Sign out everywhere", opening on Cancel, since a stray press would sign out the laptop at the door mid-market.
The bar teleports it to the body, so it stands over the page as any dialog does.
From the sheet, focus goes to the menu button before the sheet closes, so the dialog gives focus back there; from the account menu, `RowMenu` has already put it on the account button.

**[`signOutEverywhere`](../../../front-end/src/utils/sessionEnded.ts) posts `/logout-everywhere` through the app's `api`**, which replaces the account's login id, ends every record of its sign-ins and every connection of a connected app, and signs this browser out ([what ends a sign-in](../data/users-and-email.md#a-sign-in-is-kept-on-the-server)).
Done, it forgets the session (`forgetTheSession`) and goes to `/login?everywhere=1`, where sign-in says "You are signed out on every device." in the place of "Your session has ended" (`loginAddress`'s `everywhere`).
Unlike `signOut` it goes through `api`, so a 401 is a session already over, which ends as any organizer request's 401 does, saying it ended.
Any other failure forgets nothing, since every other browser is still signed in: the dialog holds through the request (by its submission, T411, its confirm reading "Signing out…") and stays open saying "Could not sign out everywhere. Try again.".
`signOutEverywhere` catches a failed request and answers `'ended'` for a 401 and `'failed'` for any other, so the dialog throws on `'failed'` for its submission to read as a refusal, and closes on `'done'` and `'ended'`.
The dialog's sentence takes `text-wrap: balance`, so where it wraps its lines are even, with no short last one.
The dialog closes too when the stored user changes under it, as the sheet does.

## Sharp edges

**The break is the market frame's, `width <= 640px`, in CSS**, so the two layouts never disagree with the frame's.

**The bar is the window's width on a screen keeping the desktop floor.**
`.app-container` keeps a 1000px floor there, so the band itself is as wide as the page, its line running on under a page scrolled sideways, and what it holds is a fixed row of the window's width, less a scroll bar, which stays put as the page scrolls.
A sticky row needs a width of its own, and `100vw` counts the scroll bar's gutter, so at a desk's 800px it ran 15px past the window.

**`minimum-scale=1.0` in [`index.html`](../../../front-end/index.html) is what lets that row hold on a phone.**
Without it a phone's browser answers a page wider than the window by widening the layout viewport to the page, 1001px at a 390px window, and a thumb then pans the window over a page that does not scroll: `scrollX` stays 0, so nothing sticky or fixed stays in view, and a fixed box runs the page's whole width.
With it the layout viewport stays the window's and the page scrolls sideways, as [the market frame](market-frame.md#sharp-edges) says it does, and a fixed box, a dialog's scrim among them, is the window's width.
The cost is that a person can no longer pinch such a screen out to see all of it; zooming in is untouched.
This is measured in Chromium's phone emulation only; Safari on an iPhone has not been tried.

**The links that fill the band or the scrolling sheet wear `--focus-halo-inset`, since those edges would cut a halo off.**
On a phone the logo's link and the arrow are the band's height, a thumb's target, so they wear the inset halo too.
The menu button and the sheet's Sign out and Sign out everywhere are buttons, so they draw the [grey border](../../design-system.md), which lies inside the edge already.

**The bar does not print**: `App.vue` hides its `header` under `@media print`.
So a printed market screen names no market, but for the two made for paper, the door's roster and the door code's poster, which each [print the name themselves](attendance-and-door.md).

**Tests drive it as a person does**: [`the-app-bar.spec.ts`](../../../front-end/e2e/the-app-bar.spec.ts) at 1280 and under a phone's own emulation (where signing in lands, and the shell probing no session on a public page, at 1280 alone, since neither follows the window), dragging a floored screen sideways with a synthesized gesture, since `window.scrollTo` moves the layout viewport and says nothing of a thumb; `helpers/screens.ts` walks the account menu, the sheet and Sign out everywhere's dialog, opened from each, through the layout, contrast, focus and accessibility sweeps.
Its tests of signing out and of a sign-in ending, and where a signed-in visit to sign-in lands, take `pageSignedInByTheForm`, which walks the form; its other signed-in tests start signed in from the worker's saved sign-in, on a blank page ([E2E patterns](../testing/e2e-patterns.md)).
Its test of a stale stored user waits for the network to go idle before it clears the cookies, since a read still in flight then would answer 401, which ends the session in the browser too and drops the stored user the test is about.
[`sign-out-everywhere.spec.ts`](../../../front-end/e2e/sign-out-everywhere.spec.ts), at a desk and on a phone, on an account of its own (ending every sign-in of the shared fixture organizer would sign out every other worker's pages), signs in a second browser with "Remember me", asks and cancels, then confirms, and finds the second browser's next page on sign-in saying its session ended, a copy of its cookies and its remember cookie alone answering 401, and an aborted request leaving the dialog saying so with both browsers signed in; [`signingOutEverywhere.test.ts`](../../../front-end/src/__tests__/signingOutEverywhere.test.ts) holds each outcome of `signOutEverywhere` and the dialog's hold, failure and 401.

## Why

The organizer's two places were hidden behind a hamburger, and nothing on screen said which one they were in; [finding a market](../../business/flows/finding-a-market.md) is what the bar is for.
`RowMenu` carries the account menu rather than a new component since the app owns its components ([ADR 0015](../../adr/0015-the-app-owns-its-components.md)) and `RowMenu` already holds the keyboard contract.
The token, and how the market frame pins under it, are in [the design language](../../design-system.md).
