# Modules

Part of the [knowledge graph](../../README.md), implementation layer.
Every file here but this one is a node of kind `module`, named in kebab-case.

A module node says what one module or cohesive set of files does, its interface, and its sharp edges as short bold-led paragraphs.
It ends with `## Why`, linking up to the rules and concepts it implements.
`describes` is required.

## Nodes

One line per node, sorted by file name.

- [The app bar](app-bar.md) - `AppBar`: the way between the organizer's places, one fixed 44px band, which place is current, a market's name in the logo's place, the account menu, the one `signOut`
- [The assignment's lifecycle](assignment-lifecycle.md) - `lifecycle.py`: the stored `none | pinned | run`, the served `allocation`, every transition and the one write of the rows, Publish results' need for a run, the migration
- [The assignment solver](assignment-solver.md) - `assign_market` over the approved applications, the one seam `vendor_input.py`, vendor-driven placement
- [Attendance and the door](attendance-and-door.md) - the roster off the stored assignment, the two doors that check a vendor in, the phone-sized door among the organizer market screens
- [The component library](component-library.md) - `/dev/components`, a development build's page of every reusable component on synthetic data at real sizes; kept out of production by the router's `DEV` block, an import rule and a build that refuses its modules
- [Connected apps](connected-apps.md) - `connected_apps/`: the connector's switch (`API_URL`), its authorization server's metadata, a client's document fetched with care and cached, and the fake that stands for it on a local stack
- [The CSV import](csv-import.md) - a Google Form's responses as applications: the CSV path's in Draft and Review, one row per applicant, one mapping format
- [The CSV proposal and start](csv-proposal-and-start.md) - a draft started from its Google Form's responses: a proposal that writes nothing, a confirm that writes all or nothing
- [The Discord connection](discord.md) - a market connected to a server through Discord's approval screen: one bot, REST only, the card editable until archived, who is in the server and giving its role, optional values
- [Error tracking](error-tracking.md) - `error_tracking.py`, `errorTracking.ts` and its client chunk: both sides' errors and the browser's policy violations to Sentry only with a DSN, each event built from ADR 0049's allowlist; the back end flushes before the response and on a boot refusal, the browser loads its client after the first paint; no DSN, no SDK
- [Essential fields](essential-fields.md) - the questions every form asks: asked, required, the offering and its freeze, the reserved prefix
- [A location's layout](floorplan-placement.md) - its page, its drawing, its editor and Fill an area, its save, its routes and who may use them; geometry, not AI; no `pyckingsolver` in production
- [The form amendment](form-amendment.md) - fixing the form from inside the first import through the one form writer, in draft; the phase walk is gone
- [The guards and the phase move](guards.md) - `guards.py`: every precondition, the validated registry, the one stage's two ways in, the one phase writer
- [Invitations](invitations.md) - `invitations.py`: the one owner of `invitations`, one per address and target by a unique upsert, its 14 days and TTL, the market's invite, list and withdrawal, its email and its two limits
- [What an assignment was made from](made-from.md) - `madeFrom` fingerprints: the one place they are computed, written only by a run
- [The market's actions](market-actions.md) - `market_actions.py`: the table of who may do what, one row per action, every check asking a row, each route's row
- [Market deletion, and the deletion trail](market-deletion.md) - every record a market keeps goes with it by either door; the trail written before anything is destroyed
- [The market frame](market-frame.md) - `MarketFrame` and `MarketBar`: the seven tabs, the sticky top, the arrival states, the one width
- [The market guide](market-guide.md) - `marketGuide.ts`, the one table of what each screen says per phase and path
- [The market store](market-store.md) - `stores/market.ts`, `refresh()`, `useOpenMarket` and the `lastMarketId` pointer
- [The market write](market-write.md) - `write_market`: the one judged write to a market, holding its phase and what the rule read, `MarketChanged` and its one sentence, the guard over every markets write
- [Organization approval](organization-approval.md) - `organization_approval.py`, `site_admin.py` and the `/site-admin/` routes: the writer of `approval` after creation, the gate in `create_owned_market`, the site admin named by `SITE_ADMIN_EMAILS`, the migration for the organizations that existed
- [The autosave of the plan, a layout, the review lists and the form tab](plan-autosave.md) - `useAutosave`, one phase moved by one table, and Market Setup on it: one save out at a time, the newest copy when it answers, "Plan saved" only once the server holds the last edit, the hold, the flush
- [The phase rail](phase-rail.md) - the lifecycle band: no before the click, the derived spine, the menu, where a move lands
- [The phase record](phase-record.md) - `phaseHistory`: every phase a market entered, `phases_reached()`, and what an older market can prove
- [The organization's people](organization-people.md) - `organization_people.py`: the one writer of an organization's people map, its table, one conditional write holding the places it judged, the map alone, the 409
- [Placements](placements.md) - the one writer of `assignmentObject`: four EDITOR doors, pins, the held seat, orphans, what a read shows
- [The public map page](public-map-page.md) - `PublicMapView` and `components/publicmap/`, shown at `/<slug>` on the market page while the map is open: one sheet filling the window, the day, location, table and half in the query, the bubble at a desk and the card over the panel on a phone, the vendor search
- [The public map](public-map.md) - `public_map.py`: the Public map card's settings, one gate beside the vendor page's, an allowlisted read and its image, `public_answers.py`'s cleaning
- [The connector](the-connector.md) - `/mcp`, the MCP server an organizer's AI app calls: built once on its first request behind a2wsgi, a bearer checked and challenged (401, 403 `insufficient_scope`, the call limit), and each tool the app's own request made in process as the organizer
- [Usage limits](usage-limits.md) - `usage_limits.py`: every number and sentence of what an organization or account may hold, how each is counted, the `DISABLE_USAGE_LIMITS` switch, the races and orphaned images accepted
- [Vendor notes](vendor-notes.md) - `vendor_notes.py`: the organizer's note, the sheet's line and the handled mark, in a collection no applicant endpoint reads
