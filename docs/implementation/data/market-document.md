---
layer: implementation
kind: data
describes:
  - back-end/api/markets.py#_normalized_application_form
  - back-end/api/markets.py#_readable_market
  - back-end/api/markets.py#_stamp_effective_market_state
  - back-end/api/markets.py#create_market
  - back-end/api/markets.py#load_market_context
  - back-end/api/markets.py#new_market
  - back-end/api/markets.py#public_address_refusal
  - back-end/datatypes.py#FloorplanObject
  - back-end/datatypes.py#FloorplanZone
  - back-end/datatypes.py#Market
  - back-end/datatypes.py#MarketPermission
  - back-end/datatypes.py#MarketPhase
  - back-end/datatypes.py#MarketSchemaContract
  - back-end/datatypes.py#PublicMapSettings
  - back-end/datatypes.py#SetupObject
  - back-end/datatypes.py#TableTypeObject
  - back-end/datatypes.py#applications_stopped_from_market_document
  - back-end/datatypes.py#fill_plan_ids
  - back-end/datatypes.py#intake_mode_from_market_document
  - back-end/datatypes.py#market_name_slug
  - back-end/datatypes.py#phase_from_market_document
  - back-end/db_config.py#get_mongodb_client
  - back-end/market_documents.py
  - back-end/migrations/migrate_is_draft_consistency.py
  - back-end/migrations/migrate_layouts.py
  - back-end/migrations/migrate_market_keys.py
  - back-end/migrations/migrate_phase.py
  - back-end/migrations/migrate_publishing_to_market_days.py
  - back-end/tests/test_db_config.py
  - back-end/tests/test_the_market_create_body_is_an_allow_list.py
  - docs/schema.d.ts
  - front-end/src/assets/types/datatypes.ts#FloorplanObject
  - front-end/src/assets/types/datatypes.ts#FloorplanTable
  - front-end/src/assets/types/datatypes.ts#FloorplanZone
  - front-end/src/assets/types/datatypes.ts#LocationObject
  - front-end/src/assets/types/datatypes.ts#Market
  - front-end/src/assets/types/datatypes.ts#SectionObject
  - front-end/src/assets/types/datatypes.ts#SectionStyle
  - front-end/src/assets/types/datatypes.ts#SetupObject
  - front-end/src/assets/types/datatypes.ts#StartingCount
sources:
  - E02
  - E03/F03
  - E21/F03/S03
  - E21/F03/S06
  - E26/F06/S03
  - E01/F06
  - E38/F02/S01
  - E39/F01/S03
  - E39/F02/S01
  - E43/F01/S01
  - E38/F07/S02
  - E46/F01/S02
  - E46/F01/S05
  - E46/F01/S04
---

# The market document

One document per market in the `markets` collection, holding the market's plan, its form, its stored assignment and its lifecycle.
[`back-end/market_documents.py`](../../../back-end/market_documents.py) owns its canonical form and every raw read of it; the model is `Market` in [`back-end/datatypes.py`](../../../back-end/datatypes.py), and the writes are in [`back-end/api/markets.py`](../../../back-end/api/markets.py) and the modules it names.
Applications, check-ins, the market's history and vendor notes are their own collections, keyed by `market_id`; see [the application document](application-document.md) and [the market's history](history.md), and [market deletion](../modules/market-deletion.md) for how they go with the market.

The glossary concepts: [Market](../../business/concepts/market.md), [Phase](../../business/concepts/phase.md), [Intake mode](../../business/concepts/intake-mode.md), [Essential question](../../business/concepts/essential-question.md), [Review highlight](../../business/concepts/review-highlight.md) and [Layout](../../business/concepts/layout.md).

## Key spelling

**Market documents are stored camelCase, and that is the only spelling reads may name.**
Every write camel-cases the whole document (`convert_keys_to_camel_case` in [`back-end/assignment/utils.py`](../../../back-end/assignment/utils.py), called by `create_market` and every named write), so `organization_id` is persisted as `organizationId`, and a hand-written filter on `organization_id` matches nothing.
Anything touching a raw document or a Mongo filter goes through `market_documents.py`: `market_doc_key`, `market_doc_field`, `market_doc_filter`, `market_doc_projection` and `market_from_document`, so the spelling is decided in one place.

**Do not add a read-time fallback that accepts both spellings.**
Writes only refresh the camelCase key, so a legacy snake_case key holds a value that is stale for ever, and any filter matching it acts on data no write has refreshed since.
[`front-end/e2e/access-control.spec.ts`](../../../front-end/e2e/access-control.spec.ts) pins the visibility that depends on this: a snake_case filter in the organization-scoped market query is exactly the bug that once hid every member's markets, and the spec's positive assertions catch it.

The other collections differ: applications and the placement trail are stored snake_case, and an organization's keys are single words, so no spelling question arises there.

## The fields that matter

| Field (stored)                                 | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                           | a UUID, the primary key; the name is a mutable display field                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `name`                                         | the market's name; it decides the slug, so it may change only while the market is a draft; a create and a rename refuse one over `MARKET_NAME_MAX` (100) characters or holding a control character or a line or paragraph separator (`market_name_refusal`, [D6](../../business/flows/creating-a-market.md#d6-a-name-of-at-most-100-characters-on-one-line)), and a name stored before that rule is read as it is                                                                                                                                                                                                                                                                                                                                                                 |
| `slug`                                         | derived from the name, persisted and uniquely indexed (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `organizationId`                               | the one organization the market belongs to, fixed at creation; see [the organization document](organization-document.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `roles`                                        | a map from user id to `owner`, `admin`, `editor` or `viewer`, with exactly one `owner`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `phase`                                        | the lifecycle, one of the six `MarketPhase` values; the single source of truth ([ADR 0005](../../adr/0005-phase-is-the-only-lifecycle-state.md)), written only by [the phase move](../modules/guards.md); an `archived` market is [read-only](../../business/rules/an-archived-market-is-read-only.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `isDraft`                                      | a persisted view of `phase`, kept only as its fallback (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `phaseHistory`                                 | every phase the market entered, `{phase, enteredAt, by}`, written in the update that moves it ([`back-end/phase_record.py`](../../../back-end/phase_record.py))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `permissions`                                  | the rows of [the table](../modules/market-actions.md#a-markets-own-rows) this market differs on: a map from action id to `{role, source}`, `source` being `market` or `organization`; a row it does not hold reads its built-in default, so absent or `{}` is the built-in table and needs no migration; a new market starts with [its organization's default rows](organization-document.md#its-default-table), each `source: "organization"`, or `{}` when it has no organization or the organization sets none; after that only its owner's writes change it, copying the organization's default again among them ([ADR 0019](../../adr/0019-a-markets-permissions-are-a-table.md))                                                                                            |
| `intakeMode`                                   | `csv` or `form`; absence means `csv` ([ADR 0006](../../adr/0006-intake-mode-fails-closed.md)); it [decides how vendors arrive](../../business/rules/intake-mode-decides-how-vendors-arrive.md), and a market it gates [answers as absent](../../business/rules/a-gated-market-answers-as-absent.md) through `vendor_page_market_by_slug` (the vendor page) and `applicant_intake_market_by_slug` (applying)                                                                                                                                                                                                                                                                                                                                                                       |
| `setupObject`                                  | the plan: dates, tiers, locations, sections, priority rules, assignment options, floorplans (each [a location's layout](#a-locations-layout)), `tableTypes` and `pricing`; null on a market whose plan was never saved                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `applicationForm`                              | the custom fields, `publishedAt`, the frozen `essentialOptions` and `unaskedEssentials`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `formRevision`                                 | how many times the form's questions were written: a form save carries the revision its copy was read at and is refused when the stored one moved, so two people saving the form never replace each other's questions ([the form's revision](../modules/market-write.md#the-forms-revision)); counted by the form write, the CSV start and the operator's business name migration, held by Open applications, 0 at creation and never set by a body; absent is 0, so no migration, and the read and the form read serve it                                                                                                                                                                                                                                                         |
| `planRevision`                                 | how many times the plan was written: a plan save carries the revision its copy was read at and is refused when the stored one moved, so two people planning one market never erase each other's edits ([the plan's revision](../modules/market-write.md#the-plans-revision)); counted by the plan write, the CSV start, the floorplan save, the table types write and the operator's location rename and swap scripts, held by Open applications, 0 at creation and never set by a body; absent is 0, so no migration, and the market read serves it, 0 when absent                                                                                                                                                                                                               |
| `assignmentObject`                             | the stored assignment: `vendorAssignments` (each a seat on a date, `handPlaced` for a pin), `assignmentDate`, `state` (`none`, `pinned` or `run`), `madeFrom` (what the run read, required on a run), `revision` (how many times its rows were written, which each write is conditional on) and `publishedRevision` (the revision Publish results stood on); its statistics are derived on every read and never stored; its one writer is [the assignment's lifecycle](../modules/assignment-lifecycle.md), which [placements](../modules/placements.md) write the seats through                                                                                                                                                                                                  |
| `importMapping`                                | the CSV import's saved column mapping, server-owned, in [the import's one format](../modules/csv-import.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `exampleColumns`                               | what [the start from a Google Form's responses](../modules/csv-proposal-and-start.md) kept of each question and left-out column of its file: label, key, the options at least 3 applicants gave that name nobody and, unless its answers are mostly different, every answer less what `_names_someone` catches (`answers`, [ADR 0023](../../adr/0023-every-answer-for-an-option-to-offer.md)), which the read serves only to someone who may change the form while it can still change; server-owned, absent on any other market, so [the market guide](../modules/market-guide.md) reads a list, an empty one included, as the start having run                                                                                                                                  |
| `reviewHighlights`, `rejectionRules`           | which answers a reviewer reads first ([review highlights](../../business/rules/review-highlights.md)), and which answers reject automatically; on the market, not the form, so they stay editable after the form locks, the rules only while the review is open (`review_is_open`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `nothingLeadsTheCard`, `noAutomaticRejections` | whether the organizer chose that nothing leads the card, and that no answer rejects (T206), each beside its list because an absent and an empty list both mean nothing is marked and neither says anyone chose it; true only while its list is empty, written only by its list's own write ([review highlights](../../business/rules/review-highlights.md#where-it-is-kept), [automatic rejections](../../business/rules/automatic-rejections.md#where-it-is-kept)), false at creation and never set by a create body; absent is false, so no migration, and the read serves both                                                                                                                                                                                                 |
| `resultsPublished`                             | whether the results are published, which lets vendors read their outcome, on either path ([Publish results waits for the allocation](../../business/rules/publish-results-waits-for-the-allocation.md)); on a `csv` market it also opens the vendor page (`vendor_page_market_by_slug`), and one that reached its market days serves outcomes without it (`results_are_out`)                                                                                                                                                                                                                                                                                                                                                                                                      |
| `discord`                                      | the Discord server the market is connected to; see [the Discord connection is `discord`](#the-discord-connection-is-discord)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `publicMap`                                    | the public map's settings; see [the public map's settings are `publicMap`](#the-public-maps-settings-are-publicmap)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `applicationsStopped`                          | whether the organizer has stopped taking applications inside the stage (E38/F04/S02), a fact about the form; absent is false; written by `set_applications_stopped`, and by the phase move into the stage (`taking_applications_update`), which clears it on entering draft or the stage from draft, and sets it on a form market back from Assignment                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `reviewTeam`                                   | the reviewers chosen for the review, `{reviewers: [{userId, email}], turn}`, in the order they are dealt to (by address), and how many applications were dealt since they last changed, and while a deal runs `dealing` (`{by, until}`), the lease by which every deal holds the market, so the turn has one writer at a time ([ADR 0020](../../adr/0020-an-application-is-dealt-to-one-reviewer.md)); absent is none chosen, so no migration; written only by [`back-end/review_team.py`](../../../back-end/review_team.py), null at creation, and never by a market update body ([the review is dealt among chosen reviewers](../../business/rules/the-review-is-dealt-among-chosen-reviewers.md)); the read serves every reader `{reviewers: [{email, able}]}`, never the turn |
| `vendorSelfCheckIn`                            | the market's [self check-in switch](../modules/attendance-and-door.md#sharp-edges), whether its vendors check themselves in and out on their vendor page (T496); absent is false, which is every market until someone turns it on; server-owned, written only by `set_self_check_in` in `api/door.py`, and read off a stored document through `vendor_self_check_in_from_market_document` (the vendor's four routes and the public vendor-page read) and off the model's `vendor_self_check_in` elsewhere (the door code's read, the switch's write and the market's served shape)                                                                                                                                                                                                |
| `doorCode`                                     | the market's live [door code](../modules/attendance-and-door.md#sharp-edges), `{code, madeAt, madeBy}`; absent before the first; written only by `api/door.py`, and never served by a market read (`leave_out_what_no_read_serves`, which takes `NEVER_SERVED_FIELDS` off the read and every Markets list entry)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `creationDate`, `modificationList`             | carried on every market; `modificationList` is always empty                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

Each field's own rules are with the module that writes it; this node is the document's shape and the rules about the document itself.

**The prices are `setupObject.pricing`**, null on a market never priced: `currency` (`CAD` unless the organizer picked another of `PRICING_CURRENCIES`), `halfTablePercent` (a whole number from 0 to 100, 50 unless changed), `groups`, the organizer's price groups, each `{name, conditions: [{key, answers}], prices}` with `prices` shaped as `everyoneElse` (absent on a card saved before there were groups, which has none), and `everyoneElse`, a list of `{tier, cents}`, each a full table's price for one day in whole cents.
A list rather than a map keyed by tier name, because every write camel-cases the document's keys and a tier's name is the organizer's text; a half price rounds half up to the cent.
What they mean and how an assignment is priced is [a price follows the table](../../business/rules/a-price-follows-the-table.md).

<a id="a-locations-layout"></a>
**A location's layout is a floorplan of `setupObject.floorplans`**, one per location (T257); "layout" is what the organizer reads, "floorplan" what the code and routes say.
Lengths are millimetres, angles degrees clockwise, positions from the floorplan image's top-left corner at the floorplan's scale:

- every location and section has an `id`, a UUID string stable across renames, since a layout names its location and a table its section by it; every other reader, the solver and the form's offering among them, still matches sections and locations by name
  - Section setup and Location setup mint one as they add a row (`crypto.randomUUID()`), and every parse of a plan fills a missing one (`fill_plan_ids` in `datatypes.py`), so the CSV start and the seeds need nothing of their own
  - a missing id is derived from the row's names and its place among rows of the same names (a UUID version 5 in `PLAN_ID_NAMESPACE`), never drawn at random, so a market stored before ids parses with the same ids every time; a Market Setup tab is served such rows with no id and writes them back so, and the write derives the same id for each whose names and place are unchanged
  - a section's copy of its location carries that location's id: its own, when it names one of the plan's locations by id, else the id of the location of its name, set on every parse
  - a plan write sending a row with no id, as a page of the bundle before ids does, is refused (409, `PAGE_FROM_BEFORE_IDS` in `api/markets.py`) on a market with a layout when that row would read with an id the market does not hold, since the layout's location or a table's section would be written away
- a floorplan (`FloorplanObject`): its `id`, `locationId`, `revision`, `saveId` (the id its last save was sent under, held for [the next save's check](../../adr/0056-a-last-write-names-the-save-it-follows.md) and served by no read; one that is not text reads as none), the image (`imageGridfsId`, `imageWidth`, `imageHeight`, `pdfPage`), the scale (`scalePxPerUnit`, image pixels per millimetre, and the reference line it was drawn from), and:
  - `tables`, each `{id, sectionId, number, tableTypeId, xMm, yMm, rotation}`, `xMm` and `yMm` its centre, `sectionId` and `number` null on a table in no section; numbers run 1 to N in each section, or, on a layout that follows the plan, once each from 1 to the section's count with gaps allowed, so `table_code_for(section.name, number)` names the same table everywhere
  - `zones`, the no-table zones, each `{id, label, xMm, yMm, widthMm, depthMm, rotation}` from its top-left corner, `rotation` its turn about its centre, clockwise, stored from 0 up to 360 (a finite turn is read into that range as it parses, one a whisker short of a whole circle stored as 0, one that is not finite refused by the floorplan's bounds), 0 when absent; the layout page adds a zone turned as its draft was (T422, item 19), and a save that turns a zone counts it as a changed zone in the layout's history
  - `sectionStyles`, each `{sectionId, color, labelAt}`, `color` an index 1 to 8 of the section palette and `labelAt` null where the drawing places the label
  - `startingCounts`, each `{sectionId, count}`, what Section setup had when the layout began
  - `followsPlan`, whether the layout was started after Draft and so draws the seats the plan settled rather than deciding them ([ADR 0034](../../adr/0034-a-layout-started-after-draft-follows-the-plan.md), [the public map](../modules/public-map.md)); server-owned, true on a layout started past Draft and false on one started in Draft, kept on every later save whatever the body sends, and false when absent; its location's sections keep their typed `count`, never derived from its tables
- `setupObject.tableTypes`: the market's table types, each `{id, name, widthMm, depthMm}`, with no colour, since the section colours a table; the form and the solver do not read them yet ([essential fields](../modules/essential-fields.md))

The model reads leniently, as stored models do: every new field has a default, and the floorplan beta's fields (`walls`, `obstacles`, `placedTables`, `sections`, a floorplan's own `tableTypes`, `scaleUnit`) are dropped as a stored one parses, so a floorplan the beta saved reads as one of no location (`locationId` null), shown nowhere and counted by no section.
The market read serves the stored document, so such a floorplan's stored keys, and a stored row with no id, reach the front end as stored until a write or the migration rewrites them.
A laid-out location's sections store the count of their layout's tables, derived on every write, and only the layout's own writes change `floorplans` and `tableTypes`; how is [a location's layout](../modules/floorplan-placement.md#sharp-edges).

**A change of reviewers is unfinished while `reviewTeam.unfinishedChoice` stands** (T270): its team write sets it to `{removed: [address]}`, the reviewers the change removed, and its last write, the turn's, unsets it, so the same choice again finishes a change that stopped between them and hands on those reviewers' follow-ups too, and a different choice over it counts them removed beside those it removes itself, unless it chooses them ([the review is dealt among chosen reviewers](../../business/rules/the-review-is-dealt-among-chosen-reviewers.md)).
Like `dealing`, it is beside the team on the document and not on the `ReviewTeam` model, and the read never serves it.
How a deal holds the lease, and what a lapsed one leaves, is [a deal holds the market](application-document.md#a-deal-holds-the-market) in the application document.

<a id="the-discord-connection-is-discord"></a>
**The Discord connection is `discord`**; absent is not connected.
Each list here is in the order `DiscordConnection` (`datatypes.py`) declares its subfields, so a new subfield is one line in its place in each list it belongs in ([two features never share a line](../conventions/two-features-never-share-a-line.md)):

- the Discord server the market is connected to and what [its card](../modules/discord.md) chose:
  - `guildId`
  - `guildName`
  - `roleId`
  - `roleName`
  - `usernameQuestion`
  - `inviteLink`
- what ["Check Discord"](../modules/discord.md#who-is-in-the-server) last found:
  - `checkedAt`
  - `vendorStates`, each `applicationId` with:
    - its `state`
    - the `answer` it was read for
    - for a vendor not found, the `possibleMatches` offered and `moreMatches`, how many more looked alike
- the last ["Give roles"](../modules/discord.md#giving-the-role) run's report, `roleRun`:
  - `ranAt`
  - `roleName`
  - `outcomes`, each `applicationId` with its `outcome` and, for a failure or a vendor not given it yet, its `reason`
- the members declined as a vendor's possible match, `declinedMatches`: member usernames by application id, [possible matches](../modules/discord.md#possible-matches)

It is written only by these routes, who connected it and when being the history's:

- the card's
- the check's
- the run's
- the decline's

A market disconnected keeps only `usernameQuestion`, and one connected to another server forgets:

- its role
- its invite link
- its check
- its run
- what was declined

Choosing another username question forgets:

- its check
- its run

The `discordGuildId` and `discordWebhookUrl` some old documents carry are E18/F05's removed fields, read by nothing.

<a id="the-public-maps-settings-are-publicmap"></a>
**The public map's settings are `publicMap`**; absent or null is off with nothing chosen, so no migration.
Each list here is in the order `PublicMapSettings` (`datatypes.py`) declares its subfields ([two features never share a line](../conventions/two-features-never-share-a-line.md)):

- whether the map is open, `enabled`
- the short text questions whose answers it shows, each a question's key or null:
  - `nameQuestion`, which may also be the built-in business name, `essential_business_name` ([ADR 0042](../../adr/0042-every-form-asks-a-built-in-business-name.md))
  - `websiteQuestion`
  - `instagramQuestion`

It is server-owned: written only by [the Public map card's write](../modules/public-map.md#the-settings), and by the operator's [business name migration](../../OPERATIONS.md#moving-a-markets-business-name-question-to-the-built-in-field), which names the built-in key in `nameQuestion` where it named the question it moved; null at creation and never set by a create body, and the read serves it as stored.

**A business name is no question of the form.**
Every form asks the built-in one, an essential question whose answer is stored on each application, absent when none was given ([the application document](application-document.md)).
A market whose form asks one as a short text question of its own keeps its answers under that question's key until the operator's [business name migration](../../OPERATIONS.md#moving-a-markets-business-name-question-to-the-built-in-field) moves them, takes the question off `applicationForm.fields`, and moves what named it with it: `publicMap.nameQuestion`, its place in `reviewHighlights`, its target and resolutions in `importMapping`, its entry in `exampleColumns`, and `assignmentObject.madeFrom.applications`.

**The application form is stored as one validator returns it.**
Every writer of `applicationForm` passes it through `_normalized_application_form` (`api/markets.py`), so a stored form never differs from the form that was checked; the writes on an existing market go through `prepared_application_form`, which asks [the form lock](../../business/rules/the-form-locks-at-the-first-application.md) first, but for the operator's [business name migration](../../OPERATIONS.md#moving-a-markets-business-name-question-to-the-built-in-field) (`migrations/migrate_business_name.py`), which takes a market's own business name question off its form past the lock once its answers are under the built-in key, counting `formRevision` as a form save does:

- A field's `key` is non-blank, unique in the form, matches `^[a-z0-9_]+$` (it becomes a key inside an application's answers) and does not start with the reserved `essential_` or name one of the import's own targets (`applicant_email`, `submitted_at`, `sheet_note`, which would hold the wrong column).
- Its `label` is non-blank, and its `type` is one of `text`, `number`, `select`, `multi_select`, `checkbox`, `date` and `email`.
- A `select` or `multi_select` has at least one option, each trimmed, non-blank and unique, since options are the stored answers; every other type's options are emptied.
- `order` is rewritten to the field's position in the list.
- `publishedAt` and `essentialOptions` are the server's, carried over from the stored form whatever the payload says; `unaskedEssentials` is the organizer's, and may name only a ranking or the request.
  `publishedAt` is stamped when the market moves from `draft` to `applications` and cleared when it returns to `draft`, in the update that moves the phase; `essentialOptions` is frozen by the first application's answers.
- A form with no custom fields is a form: whether it asks enough to open applications is the phase guard's question, counting the essential questions too.

[`front-end/src/utils/applicationForm.ts`](../../../front-end/src/utils/applicationForm.ts) (`applicationFormError`) mirrors these rules so the builder refuses a save before sending it; the back end is the authority.
The `owner` entry of `roles` changes only by transferring the market's ownership: `hand_on_market` sets `roles.<owner>` to `admin` and `roles.<new>` to `owner` in one write holding both keys as read, while a role write refuses to change the owner's role, to take the only owner or to give a second ([the market's actions](../modules/market-actions.md#transfer-ownership-hand-on-market)).

**What the model's shapes keep, field by field** (the code holds no comment saying so):

- **A location's and a section's `id` is stable across renames**: a layout names its location by it, and a layout's table names its section by it (T257).
  Every other reader, the solver and the form's offering among them, still matches sections by name.
  A section's copy of its location that names a location by its id keeps that location, whatever name the copy still carries (two locations' names swapped); one with no such id is matched by its name.
  `fill_plan_ids` derives a missing id in the fixed namespace `PLAN_ID_NAMESPACE`, so a market stored before ids parses with the same id every time until a write stores it.
- **A table's name is `table_code_for(section, n)`, the one function**: the solver and the tables endpoint each built `section.name + str(n)`, which reads "Front Row1" wherever a table is named, and the code is the key the two sides match on, so a separator changed in one place would silently unassign every table.
  `table_code_sort_key` orders codes the way a person counts: a trailing number sorts as a number (so table 2 comes before 10), and a code with no number sorts by its text, ahead of any numbered code with that same text, rather than raising.
  The digits are split off the end of the code, so "Hall 2 10" is table 10 of "Hall 2".
- **`max_assignments_per_vendor` null means the organizer named no ceiling**: each vendor is bounded by their own answer and by how many dates they can attend, and there is no hidden default standing in for the four-day constant it replaced.
- **`PRICING_CURRENCIES` is the currencies the Pricing card offers, as ISO 4217 codes**, and `front-end/src/utils/pricing.ts` lists the same; one per market, `CAD` unless the organizer picks another.
- **`FORM_FIELD_KEY_PATTERN` is the slug charset a field key is held to**: keys become document keys inside an application's `form_data`, where a dot or a leading `$` cannot be addressed by Mongo update operators.
  The form write holds a field to it, and the plan write holds a price group's condition to it, since its key reaches a projection (`pricing.pricing_refusal`).
- **`floorplans` has one layout per location that has one (T257), written only by `POST /floorplans/save-to-market`**: the plan write keeps the stored ones whatever its body carries, and keeps the stored `tableTypes` the same way.
  A null `pricing` is a market never priced, which shows no price anywhere.
- **`reviewHighlights` and `rejectionRules` are on the market, never on the form**: the form freezes at the first application, and an organizer learns which answers they needed while reviewing, after that moment, so a flag on a form field would freeze exactly when it becomes knowable and could never mark the essential answers, which are derived from the plan.
  Highlights are a list of answer keys, so they name both kinds uniformly; absent marks nothing, which renders the card as it did before, so there was no migration.
  `nothingLeadsTheCard` is true only while the highlights list holds nothing, written only by `save_review_highlights`; `noAutomaticRejections` is the same for `save_rejection_rules`, true only while there is no rule.
  Rejection rules stay editable after the form locks, while the review is open (`review_is_open`); `rejection_rules.py` owns what a rule may say.
- **`resultsPublished` is the organizer-controlled gate**: once flipped, each applicant's outcome (a table or none, with seats) is readable, never a verdict.
- **`applicationsStopped` is a fact about the applicant form, not a phase** (ADR 0005, [ADR 0016](../../adr/0016-one-stage-for-applications-and-review.md)): reviewing goes on, only `set_applications_stopped` writes it, and entering assignment closes the form whatever it says.
- **`importMapping` is server-owned**: written only by the CSV import endpoint, never by a market update body, and by `migrations/migrate_business_name.py`, which moves a question's target to the built-in key.
  `exampleColumns` is written only by the start from a Google Form's responses (`csv_start`), so the Questions tab can offer what the example file said without the file; it is absent on any other market, and the same migration removes the column of a question it moves.
- **`intakeMode` is organizer-settable while the market is a draft, through the plan write**; fixed once it is not.
- **`BetaTableType`, the floorplan beta's table type, is the shape its wizard sent** (a width, a height and a capacity): a placement request still carries it, as Fill an area sends it, and so does a floorplan template saved by the beta, whose height "Use saved types" reads as the depth.
  It is never the market's types (`TableTypeObject`), which have no colour, since the section colours a table.
  `WallSegment` and `ObstacleZone` are an Auto-Place request's walls and obstacles; a floorplan stores none, and keeps its zones as `FloorplanZone`.
- **A no-table zone's `rotation` is stored from 0 up to 360**: a finite one is read into that range as it parses (the modulo rounding a whisker short of a whole circle up to 360 is stored as 0), so -30 is stored as 330; one that is not finite is kept as sent, for the floorplan's bounds to refuse (`floorplan_limits.measurement_refusal`).
- **A layout is reshaped additively and leniently, as stored models are (T272)**: every field has a default, and the beta's fields the model no longer reads (`walls`, `obstacles`, `placed_tables`, `sections`, `table_types`, `scale_unit`) are dropped as a stored one parses, so a floorplan the beta saved reads as one of no location, shown nowhere and counted by no section, until `migrations/migrate_layouts.py` removes it.

## The stored form

Every writer of `Market.application_form` goes through `_normalized_application_form`, so no form reaches storage unvalidated, and validation and normalization are one step, so a stored value can never differ from the value that was checked.
Field keys are the primary key of every applicant's answers: each must be present, unique and addressable as a Mongo document key.
`order` is renormalized to the array position, which is the display order every writer already implies, so the builder and the applicant's form can never disagree about it.
`_normalized_select_options` holds options to the same burden: they are the persisted answer values in an application's form data, so a duplicate is an ambiguous answer, a blank is an unselectable row in the applicant's form, and stray whitespace would ride along into every answer.
`published_at`, which the lock reads (D9), is taken from the server's stored form and any value in a payload is discarded, so a client can never forge it; `essential_options`, the frozen offering of the essential questions, is server-owned for the same reason and stamped by the first recorded applicant answer.
The unasked essentials are the organizer's to set, so they are validated rather than discarded: only a ranking or the request may be declared unasked: a ranking is a preference the solver never filters on, and the solver never reads the request.
`MarketContext` is a stored market with everything a permission check needs of it: its model, none when the stored document fails validation, and the raw document, still returned so callers can tell that case apart from a missing market.

## A new market

**A new market takes from its create body only the fields a person chooses at creation**, `MARKET_CREATE_FIELDS` in [`back-end/api/markets.py`](../../../back-end/api/markets.py): `name`, `creationDate`, `organizationId`, `intakeMode`, `setupObject` and `applicationForm`.
`new_market` builds the market from those alone, and every other field starts at its default, so a field added to `Market` is the server's until someone lists it, as the plan write reads only the plan (`PLAN_WRITE_FIELDS`).
A key outside the list is dropped, not refused, since a tab still open on an earlier build sends the whole new-market object.
A plan in the body is made as the plan write makes one, against a market holding no plan yet: its floorplans and table types are dropped, since only a layout's own write passes them ([a location's layout](../modules/floorplan-placement.md)), and the rest is refused as the plan write refuses it (`_plan_refusal`: the half-table share's bounds and the prices).
The server writes the rest itself: a new `id`, `roles` holding the creator alone as owner ([the organization document](organization-document.md#roles-on-a-market)), the dated `draft` entry of `phaseHistory` ([the phase record](../modules/phase-record.md)), and `permissions` copied from the organization's default.
[`back-end/tests/test_the_market_create_body_is_an_allow_list.py`](../../../back-end/tests/test_the_market_create_body_is_an_allow_list.py) posts a value for every field of `Market` and fails on a field it has no value for.

## The slug

**`Market.slug` is a computed field**, derived from the name by `market_name_slug` (`datatypes.py`), the same rule the front end builds its links from (`marketNameToKebabSlug` in [`front-end/src/utils/marketSlug.ts`](../../../front-end/src/utils/marketSlug.ts)): accents folded, anything else to `-`.
It is persisted and indexed (`market_slug`, **unique** over non-empty slugs) so the public slug lookup (`market_by_slug`, beneath the vendor page's and applying's gates) is one indexed query rather than a decode of every market on every unauthenticated request.
It is never independently writable: no request body can name it, and every write recomputes it from the name.
A slug that could be written would let one market hold another's address in the unique index, though `market_by_slug` would not serve it there.
The stored slug narrows the query but does not decide it: `market_by_slug` re-checks each candidate's name against `market_name_slug`.
`market_by_slug` decides on the one read of each candidate, so a market changed between two reads is never served by a decision made about its earlier version.
It does not find a document that holds no stored slug, and no read-time fallback may, since that would put a decode of every market back on the path of a miss, which anyone can take without signing in.

**One address, one market.**
Creation and rename both ask `public_address_refusal()` (`api/markets.py`), so "Cafe Market" is refused beside "Café Market"; uniqueness on the exact name alone let two markets share a public URL.
The unique index is the database's refusal of the same thing, for two creations that race past the check.
A rename (`rename_market`) is allowed only while the market is a draft, since the name decides the slug and the slug is the public address: after draft a rename would move an address that has already been handed out.
Decoupling the slug from the name was considered and held back (the market frame's ticket 04), since it would add a second stored identity to every public lookup for a need nobody has yet.
The rename is its own write, carrying only the name, and holds the phase it was judged at (`MarketChanged` when a rename lands after the market left draft), and a rename that raced another write to the same address is refused by the unique index.
The organizer meets it as the create-market dialog's refusal ([a name that is already someone's address](../../business/flows/creating-a-market.md#d5-a-name-that-is-already-someones-address)).

A second copy of the rule that skipped the accent fold would compute `caf-market` where the link says `cafe-market`, and every lookup behind that link would answer 404; so there is one copy, `market_name_slug`, and every public slug lookup goes through it (NFKD, then combining marks dropped).
It lives in `datatypes.py` beside the model because `Market.slug` is derived from it, and a stored value derived by any other rule would be a market nobody can reach.

## Being deleted

**A market being deleted carries `deleting: {at, by, trail_id}`, and reads as absent while it does** ([the tombstone](../modules/market-deletion.md#the-tombstone)).
Its deletion sets it first, by one conditional write, and deletes the document last; a market without the key is live, so no stored market needed a migration.
Every request's read and write of a market passes its filter through `live` in [`back-end/tombstone.py`](../../../back-end/tombstone.py), which adds `deleting: {"$exists": false}`, and a guard test fails one that does not, unless its site says why.
So a raw read of a market by id writes `markets_collection.find_one(live({"id": market_id}))`, never the bare filter.
A market being deleted still holds its slug in the unique index until it is gone, so `public_address_refusal` reads it too.

## The phase, and `isDraft`

**`phase` is the single source of truth for the market lifecycle; `is_draft` is derived from it.**
`Market.is_draft` is a Pydantic `@computed_field` (true iff `phase == draft`) and is never independently writable: no request body can set it, and it is recomputed from the stored phase on every write.
Nothing reads the stored value for a market whose `phase` this build understands.
It is still persisted, and every writer keeps it in agreement with `phase`: `create_market` writes both as a draft, the transition endpoint sets both in one atomic update, and no other write touches either.
It is kept only because it is the fallback `phase_from_market_document()` drops to when `phase` is missing or unrecognized, and a fallback that contradicted the phase would answer confidently and wrongly.
**Do not delete `is_draft` from the model, and do not make it writable again.**
The two endpoints that serve a raw document rather than a parsed `Market`, the market read and the market list, re-stamp `isDraft` from the effective phase before responding (`_stamp_effective_market_state`).
They stamp `phase` and `intakeMode` the same way, so a document that names no intake mode, or one this build does not recognize, is served `csv`, never verbatim.
Served as stored, an unrecognized mode would come back in a client's next plan save, which refuses it with a 400 even when the edit was to something else.

**No Mongo condition can answer "is this market published?"**
`{"phase": {"$ne": "draft"}}` also matches a document with no `phase`, which is exactly what a legacy draft looks like, so a filter like that would put an unpublished market on a public check-in URL.
The public slug lookup prunes with `non_draft_market_prefilter()` and makes the draft decision in Python through `phase_from_market_document()`.
The prefilter prunes; it does not judge.
Keep it that way.

## Parsing a stored market

**Parse stored markets with `market_from_document()`, never `Market(**snake_dict)`.**
`Market.phase` defaults to `draft`, so a raw parse silently mislabels every market written before the field existed.
`phase_from_market_document()` (`datatypes.py`) is the one source of truth for that mapping: a document with no `phase`, or one this build does not recognize, reads as `draft` when `isDraft` (or the older `is_draft`) is true or absent and `archived` when it is false.
The fallback stays `archived` though the old build's publishing meant a running market: redefining it as `market_days` would contradict `migrate_phase.py` and `migrate_is_draft_consistency.py`, which define a legacy published market as `archived` too, so one definition is kept and [`migrate_publishing_to_market_days.py`](../../../back-end/migrations/migrate_publishing_to_market_days.py) does the moving.
Until it runs, such a market reads as finished: it takes no check-in, and reads as a market that ran, its vendor page the record, only once someone has checked in there ([an archived market that ran stays a record](../../business/rules/an-archived-market-that-ran-stays-a-record.md)).
For one release it also reads the three phases E38/F04 folded into `applications` (`LEGACY_STAGE_PHASES`) as `migrate_to_one_stage.py` would leave them: `applications`, or `draft` for a Google Form market that imported nothing; and `applications_stopped_from_market_document()` reads a form market still stored in `applications_closed` or `review` as stopped, unless `applicationsStopped` says otherwise ([ADR 0016](../../adr/0016-one-stage-for-applications-and-review.md)).
`market_from_document()` takes `applications_stopped` from it, and nothing is written back; a later release drops the aliases.
`load_market_context()` (`api/markets.py`) is the shared market, organization and permission load nearly every endpoint uses; the market's own Delete reads the document whatever its state instead, to resume from its tombstone ([market deletion](../modules/market-deletion.md#the-tombstone)).
**A document the model refuses is served to no one**: the read and the Markets list both parse it through `_readable_market`, which logs the market's id and why (`_log_unreadable_market`, never what the document held); the read answers it 404 and the list leaves it out and lists the rest ([the organization document](organization-document.md#what-a-person-may-do-on-a-market), T181).

**`market_from_document()` withholds `phase` and `intake_mode` from the Pydantic parse** and takes both from their document readers, `phase_from_market_document()` and `intake_mode_from_market_document()`.
Pydantic validates an enum on construction, before any later assignment can degrade it, so a stored value this build does not recognize used to raise, taking down every list that included that one market.
Do not "simplify" this by letting the model parse either field.
The intake mode reads only `intakeMode`, absent or unrecognized meaning `csv`.
A stored setup that still carries the removed spreadsheet fields (`col_names`, `col_values`, `col_include`, `enum_priority_order` and the column indexes) parses, since Pydantic ignores a key the model does not name.
A priority rule parses with its `id` alone: a half-built rule is a normal state in Market Setup, not an error.

**`market_from_document()` keeps the document it parsed on the `Market`**, as the private attribute `_stored_document`, which `model_copy` carries and no dump serves.
It is what a write judged on that market holds: `write_market` holds the stored `phase` and whatever else its rule read, and a write over a market that changed since stores nothing and raises `MarketChanged`, a 409 ([the market write](../modules/market-write.md)).
It is the document itself, not a copy, so a caller never changes a document a loader handed it.

## The boot refusal and the migration

**The back end refuses to boot** unless [`back-end/migrations/migrate_market_keys.py`](../../../back-end/migrations/migrate_market_keys.py) has recorded every marker in `MARKET_MIGRATION_IDS` (`market_document_keys`, `market_slugs`, `market_slugs_unique`) in the `schema_migrations` collection (`assert_market_key_migration_recorded`, run from `app.py` at import).
Each marker is one document read by `_id`, with an `appliedAt` time, through a connection whose server selection gives up after three seconds (`MIGRATION_PROBE_TIMEOUT_MS` in [`back-end/db_config.py`](../../../back-end/db_config.py)), so a database blip cannot hang the boot; it keeps every other bound below.
The migration establishes a market document's canonical form: camelCase keys (no legacy snake_case, the camelCase value winning where a document has both), a stored slug derived from the name, and a UNIQUE slug index.
There are several markers because the canonical form grew; one run records them all, and the refusal names every missing one at once, so the operator never discovers them one restart at a time.
A database migrated by an older build carries only the earlier markers, which is the state the check exists to catch.
When stored markets already share a public address, the migration stops and names them, since which of them keeps it is the operator's call.
Its `--dry-run` rewrites, builds and records nothing, so a preview never tells the app the database is safe to serve.
A marker that cannot be read at all refuses too: an unknown migration state is not a migrated one.
That refusal names the failed read by its type and code only, since a library's message may quote what it was given and the refusal is logged and sent to the error tracker whole.
It and the refusal that names a missing marker each end with the command that clears them.
**Do not "fix" either refusal by softening the check**: it fails closed because an unmigrated market is invisible, not broken - missing from check-in, from its public URL and from organization lists, with nothing logged.
The operator's fix is in [Operations](../../OPERATIONS.md#when-the-back-end-refuses-to-boot).

A fresh database needs no migration: [`back-end/mongo-init.js`](../../../back-end/mongo-init.js) (a new Docker volume) and [`back-end/init_database.py`](../../../back-end/init_database.py) build the slug index and record every marker, there being nothing to rewrite; `init_database.py` records them only when no market needs rewriting.
Keep `mongo-init.js`'s options for the slug index identical to `ensure_market_slug_index`'s in [`back-end/market_documents.py`](../../../back-end/market_documents.py), since Mongo refuses to build an index of a name that already stands with other options.
`mongo-init.js` records the markers in JavaScript, so only [`test_market_document_keys.py`](../../../back-end/tests/test_market_document_keys.py) ties it to `MARKET_MIGRATION_IDS` and holds it to the slug index: a marker it misses leaves a new stack refusing to boot, and a missing index is a collection scan on every public URL that nothing reports.

The other market migrations carry no boot marker, because what they repair fails visibly:

- [`migrate_phase.py`](../../../back-end/migrations/migrate_phase.py) backfills `phase` onto documents written before it existed, with the mapping `phase_from_market_document()` applies on read, so a market behaves the same before and after.
- [`migrate_is_draft_consistency.py`](../../../back-end/migrations/migrate_is_draft_consistency.py) repairs documents whose `isDraft` and `phase` disagree, in _opposite_ directions depending on which build wrote them.
  A market the old build published (`phase: "draft"` with `isDraft: false`) reads back as a draft, since `draft` is a phase this build takes at face value; its `isDraft` was the only publish signal it ever had, so its **phase** is advanced to `archived`, because confirming it as a draft would take a live market's public check-in URL off the air.
  A market with a non-draft `phase` and a stale `isDraft: true` has its `isDraft` recomputed.
  Documents with **no** `phase` are left alone; they are `migrate_phase.py`'s to backfill.
  For them `isDraft` is the only lifecycle state there is, so setting it false would archive a draft with no transition out of `archived`.
  Every repair is a conditioned `$set` whose filter Mongo re-checks as it writes, so a market the live app moves mid-run is not written back to its old state.
- [`migrate_publishing_to_market_days.py`](../../../back-end/migrations/migrate_publishing_to_market_days.py) moves markets published by the old `draft -> archived` path on to `market_days`, telling published from abandoned by whether an assignment is stored; run it after `migrate_phase.py`.
- `migrate_table_code_separator.py` brought older table codes to today's spelling, `migrate_to_uuid.py` older documents to UUID ids, and `migrate_roles.py` removed the role lists the roles map replaced ([repairs on no release's list](../../RELEASING.md#repairs-on-no-releases-list)).
- [`migrate_layouts.py`](../../../back-end/migrations/migrate_layouts.py) brings every plan to [the layout's shape](#a-locations-layout) (T257): every section and location without an id given the one `fill_plan_ids` derives, the one every read already serves, and each section's copy of its location that location's id, every floorplan with no `locationId` (each the beta saved) removed, and every file in the `floorplan_images` bucket no floorplan names deleted, read again from every market just before it deletes, but one uploaded after the run began, and none on a run that met a market changed under it; each market is written conditional on the plan it read, `--dry-run` writes and deletes nothing, and a run with no market changed under it records `layouts_v1` in `schema_migrations`.
  It runs after the deploy, since the build reads an unmigrated market without failing, so the marker is not a boot refusal.

## What the module's constants and reads keep

- **The third marker has a reason.**
  `market_slugs_unique` is its own marker because a database migrated before the slug index was unique carries the first two over a non-unique index, and possibly over two markets sharing one public address; without its own marker that database would boot without ever being checked for a clash.
- **The refusal is cheap enough to fail closed on**: each marker is one document read by `_id`, a couple of indexed lookups and no scan of the markets.
  A build rolled back still finds the markers it knows.
- **Nothing runs the migration of its own accord.**
  Rewriting stored documents is a deliberate operator action, and serving unmigrated data would hide markets from the vendor page, from the applicant's public URL and from organization-scoped lists with no error anywhere; a loud refusal at startup is the only failure that cannot be deployed by accident.
- **The migration may be run again**: a database already in canonical form has nothing to rewrite, the index build is a no-op when the index is there, and the markers are upserted either way.
- **A name with nothing sluggable in it has no public address**, and any number of markets may share that absence, so the unique index covers real addresses only (`MARKET_SLUG_INDEX_FILTER`, a slug above the empty string).
  A stored market whose name slugs to nothing is never looked up, since no lookup can ask for the empty slug.
- **The slug index was once non-unique**, on the grounds that refusing a creation over a URL clash was not the index's call.
  A clash is what the public URL cannot survive, and creation already refused a duplicate name, so the index is unique.
  Mongo will not change an index's options in place, so `ensure_market_slug_index` replaces an older non-unique index of the same name, and builds nothing while stored markets clash.
  `MarketSlugCollisionError` names every clash: which of them keeps the address is an organizer's decision, not a migration's, so renaming all but one of each group and running the migration again is the whole remedy.
- **`market_doc_key` names a model field.**
  `MONGO_ID_KEY`, Mongo's own `_id`, is the one key it is not valid to hand, and `normalize_market_document` leaves it exactly as it is.
- **Where a document carries both spellings of a field, the canonical one wins**, since it is the only one any write has refreshed and the snake_case value is stale by definition.
  The slug is derived from the name, not carried over, which is what backfills documents written before the field existed and repairs any hand-edited out of step; a market with no name slugs to the empty string.
- **No market read serves `NEVER_SERVED_FIELDS`**, the door code (`door_code`) and `theme`, to any role, and `leave_out_what_no_read_serves` takes them, and each layout's `saveId`, off a raw document about to be served.
  Only the door code's own endpoints serve it, to whoever may check vendors in ([ADR 0022](../../adr/0022-the-vendor-page-is-signed-in.md)).
  `theme` is no field of a market any more: one made before it was removed may still store it, and it is read by nothing ([the look is the organization's](../../adr/0058-an-organizations-look-lives-on-the-organization-alone.md)).
- **A caller's projection is unioned with what a lookup reads of a candidate itself.**
  `market_by_slug` adds `_SLUG_LOOKUP_FIELDS` (the name it re-checks the slug against and the two fields the draft test is decided from), the applicant gate adds `intake_mode`, and the vendor page's gate adds `_VENDOR_PAGE_GATE_FIELDS` (the intake mode, the results flag, the id and the phase record).
  A projection that dropped one would not make the lookup cheaper but make it answer a different question, wrongly: a market with no `phase` in hand reads as a draft, and one with no intake mode in hand reads as CSV, so every form market would look gated.
- **A lookup that names the `fields` it reads keeps the document bounded.**
  A market document carries its `setupObject`, `assignmentObject` and `modificationList`, which for a market with a full assignment is megabytes, and decoding the rest is work a stranger gets for free at a public surface; a caller that needs the whole document, as the public map's lookup does for its plan, form and seats, names no fields.
- **`results_are_out` asks whether applicants were told**, which is the published flag, or whether the market reached its market days, which a form market cannot do unpublished.
  Where the assignment itself stands, published or changed since, is the lifecycle owner's (`assignment.lifecycle.allocation`).
- **`market_id_at_slug` answers in any phase, a draft included, and is never a public answer.**
  It only names a cookie the browser already holds, so a remembered sign-in on a vendor page the gate no longer serves can still be cleared and signed out (`remembered_sign_ins`).
- **`market_serves_applicants` states the intake-mode question once**: the applying gate asks it, and so does the vendor's own read, to leave out a Google Form market's answers.
  The applying gate is a function of its own rather than a flag on the vendor page's, because that page is every vendor's, however they entered the market, and one function rather than a check in each endpoint that serves applicants, so no endpoint can forget it.

## The database client's bounds

Every client the back end builds, through `get_mongodb_client` in [`back-end/db_config.py`](../../../back-end/db_config.py), carries five bounds, module constants in that file, each value's reason in the table:

| Option                     | Value                          | Why                                                                                                                                                                                         |
| -------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `serverSelectionTimeoutMS` | 5 seconds (the boot probe's 3) | finds a healthy Atlas server many times over and fails a blip fast, where the driver's default held a request 30 seconds on a database that is not there                                    |
| `connectTimeoutMS`         | 5 seconds                      | a new connection's handshake, not the driver's default 20                                                                                                                                   |
| `socketTimeoutMS`          | 30 seconds                     | any one wait on the server's reply (a find, a batch of an import's bulk write, an index build at boot), far above what any takes on today's sizes and far below the host's 300-second limit |
| `maxPoolSize`              | 20                             | well above one instance's concurrent use, and bounds the Flex cluster's 500 connections at about 19 saturated instances rather than the default 100's five                                  |
| `maxIdleTimeMS`            | 60 seconds                     | an instance a burst grew gives its connections back                                                                                                                                         |

They are passed as keywords, which PyMongo lets win over the same option in `MONGODB_URI`, so the code is the one place they are set: a URI carrying `maxPoolSize=100` still gets 20.

**The client reads `MONGODB_URI` first (the Atlas string, preferred on Vercel), and without one builds `mongodb://user:password@host:port/auth_database` from `MONGODB_HOST`, `MONGODB_PORT`, `MONGODB_USER`, `MONGODB_PASSWORD` and `MONGODB_AUTH_DB`, which default to `127.0.0.1`, `27017`, `admin`, `secret` and `admin`.**
A caller's `server_selection_timeout_ms` replaces the 5 seconds, and is the only bound a caller may change.

**`get_database` makes the default client once per process and reuses it.**
A `MongoClient` is a connection pool with its own background monitoring threads, and it is never closed, so building one per request leaks a pool and its threads for the life of the process: forty applicant requests, each building one, grew MongoDB's open connection count, where forty requests to an endpoint whose module builds one client at import did not move it.
Memoizing in `get_database` rather than hoisting each caller's call to module level keeps `get_database` the seam the applicant tests patch, and makes the leak structurally impossible instead of fixed at the call sites someone can add another to.
A caller that passes `server_selection_timeout_ms` asks for a handle on its own terms and gets a fresh client: the startup migration probe (`get_migration_probe_database`), which is short-lived and time-bounded and runs once.

**There is no client-wide `timeoutMS`, and `None` is passed for it, turning off one a URI carries.**
In PyMongo 4.18 that operation timeout replaces `serverSelectionTimeoutMS`, so server selection waits out whatever is left of it: with `timeoutMS=30000`, a find at a closed port failed after 30.1 seconds, and the boot probe too, rather than after 5 and 3 (T273).
So a hung reply fails after 30 seconds, but a whole operation of several round trips has no overall deadline.
A caller that needs one wraps its operations in `pymongo.timeout`, as `/healthz` does: its ping runs inside `pymongo.timeout(5)`, so a server that is found but does not answer fails the check within about 5 seconds too.
A timed-out operation raises a `PyMongoError`, which a route answers as any other failure ([an exception never reaches a client](../conventions/an-exception-never-reaches-a-client.md)).

[`test_db_config.py`](../../../back-end/tests/test_db_config.py) reads the bounds from the real driver's `options` and times a find at a closed loopback port; [`test_healthz.py`](../../../back-end/tests/test_healthz.py) times `/healthz` there and reads the ping's deadline.

## The schema contract

[`docs/schema.d.ts`](../../schema.d.ts) is the market as the front end receives it, as TypeScript, generated from `MarketSchemaContract` in `datatypes.py`.
It has no `userRole`: the read names no role, and a screen reads what the person may do from `actionRefusals` ([what the screens read](../modules/market-actions.md#what-the-screens-read)).
After changing a contract model, regenerate it from `back-end/` with `python generate_market_schema.py --output ../docs/schema.d.ts` ([`back-end/generate_market_schema.py`](../../../back-end/generate_market_schema.py)); `tests/test_generate_market_schema.py` fails while the checked-in file differs.
Do not pass `--input`: that infers the declaration from the sample markets in [`docs/market-schema-input.example.json`](../../market-schema-input.example.json), which still carry the removed spreadsheet fields, and produces a different file.
The front end's own types are [`front-end/src/assets/types/datatypes.ts`](../../../front-end/src/assets/types/datatypes.ts).
