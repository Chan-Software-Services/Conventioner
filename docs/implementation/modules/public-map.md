---
layer: implementation
kind: module
describes:
  - back-end/datatypes.py#PublicMapSettings
  - back-end/market_documents.py#public_map_is_open
  - back-end/market_documents.py#public_map_market_by_slug
  - back-end/public_answers.py
  - back-end/public_map.py
  - back-end/tests/test_a_layouts_stored_shapes.py
  - back-end/tests/test_public_answers.py
  - back-end/tests/test_the_public_map.py
  - back-end/tests/test_the_public_map_settings.py
  - front-end/e2e/the-public-map-card.spec.ts
  - front-end/src/__tests__/thePublicMapCard.test.ts
  - front-end/src/assets/types/datatypes.ts#PublicMapSettings
  - front-end/src/components/market/MarketPublicMapCard.vue
  - front-end/src/utils/historyReaders/publicMap.ts
  - front-end/src/utils/useCopyAddress.ts
---

# The public map

A market's public map shows anyone, with no sign-in, each market day's tables and who is at them, on the market page at the market's own address, `/<slug>`, while it is open ([ADR 0035](../../adr/0035-the-public-map-publishes-a-vendors-chosen-answers.md), [ADR 0039](../../adr/0039-a-markets-address-is-its-public-page.md)); `/<slug>/map` lands there.
[`back-end/public_map.py`](../../../back-end/public_map.py) holds its settings' write, its gate's own conditions, its read and its image; [`back-end/public_answers.py`](../../../back-end/public_answers.py) cleans the three answers it publishes.
The page that draws it, and Attendance's map beside the list, read what this answers.
How an Admin opens it and a visitor uses it is [the market's map](../../business/flows/the-markets-map.md).

## The settings

**`publicMap` on the market is the Public map card's**, `{enabled, nameQuestion, websiteQuestion, instagramQuestion}` (`PublicMapSettings` in [`datatypes.py`](../../../back-end/datatypes.py), [the market document](../data/market-document.md)), and only `save_settings` writes it, through `PUT /markets/<id>/public-map`, but for the operator's [business name migration](../../OPERATIONS.md#moving-a-markets-business-name-question-to-the-built-in-field), which names the built-in business name in `nameQuestion` where it named the market's own question it moves, so the map reads the same name for each vendor whose answer it copied (a none word, shown as written before, is no name after it).

- The body is a JSON object of any of the four; another key is refused 400 naming it, `enabled` must be a boolean, and a question null or a string, the key of a `text` question of the market's form ("Choose one of the form's short text questions."); an empty string clears it as null does.
- The name question alone may also be the built-in business name every form asks, `essential_business_name` (`name_questions`, the built-in first; [ADR 0042](../../adr/0042-every-form-asks-a-built-in-business-name.md), [essential fields](essential-fields.md)), so a form with no short text question can still name its map; as the website or the Instagram question it is refused as any key that is no `text` question (`offered_questions`).
- The settings as they would stand with the map on and no name question the form still asks are refused 400 ("Choose the question that holds each vendor's public name before turning the public map on."), so turning the map on, taking its name question away while on, and leaving it on with a name question the form lost are each refused.
- It asks the table's "Publish the map" row (`publish-map`, an Admin's by default, [the market's actions](market-actions.md), [what each role may do](../../business/rules/what-each-role-may-do.md)) and loads through `_market_change`, so an archived market refuses it 403 whoever asks.
- It writes the settings whole through [the market write](market-write.md), holding `publicMap` as read: a product-made market stores `publicMap: null`, under which no field can be created, and a change saved meanwhile in another tab, of another setting even, refuses it 409 rather than being written over.
- It answers 200 `{"publicMap": {...}}` as stored, and records a history entry through the asking `_market_change` returned, action `publish-map`, kind `public_map`, its detail the fields that changed, each question by its key and its label (`name_question` and `name_question_label`, and so for the website and Instagram; the built-in business name by its label, "Business name"), as Discord's question is ([the market's history](../data/history.md)); a write that changes nothing writes and records nothing.

The front end declares `PublicMapSettings` in [`datatypes.ts`](../../../front-end/src/assets/types/datatypes.ts).

## The card

**The Public map card stands on the Tools tab, after Discord's** ([`MarketPublicMapCard.vue`](../../../front-end/src/components/market/MarketPublicMapCard.vue), in [`ToolsView.vue`](../../../front-end/src/views/ToolsView.vue), [the market frame](market-frame.md)).
It says what the map shows and never shows, offers three pickers of the form's short text questions (`formTextQuestions`, the Discord card's own reading), "Public name", "Website" and "Instagram", each with "Not shown" first, and the switch "Show the public map", a checkbox with `role="switch"`.
The "Public name" picker alone offers "Business name (built in)" next, before the form's questions, the server's `name_questions`.
Past 12 choices a picker is a combobox whose list, which may be wider than its column, opens leftwards from the field's right edge; the first picker's opens rightwards instead, or it would pass the window's left edge, and at 640px and under each list is its field's width.

- Each change is saved at once through the settings write, and the page reads the market again (`changed`), never patching it; a refusal is said on the card's error line and the picker or the switch goes back to what is stored, as Discord's card does.
- A stored question the form no longer asks as short text shows as "Not shown", as the server reads it (`chosen_question`); the built-in business name is never lost, and stored as the website or the Instagram question it shows as "Not shown" too.
- A form with no short text question still offers the built-in name, so its map can be turned on; the card then says "The form asks no short text question yet. Add one to show each vendor's website or Instagram handle.".
- Off with no public name chosen, the switch is disabled with "Choose the public name's question first." under it; on, it can always be turned off, even after the form lost the name's question.
- Someone the "Publish the map" row refuses reads the same controls, disabled, with the row's sentence; on an archived market the card says "An archived market's map is closed." in its place.
  While the map is on they still read its address, which is the market's to read and share.
- While on, it shows the address, the market page's `/<slug>` under the app's origin (`marketPagePath`), built as the rail builds its two addresses, with "Copy link" (`useCopyAddress`, "Copied" for two seconds) and "Open the map", a new tab with `rel="noopener noreferrer"`.
  The address stands on a line of its own under its label, and a long slug breaks anywhere rather than running off a phone.
  [`useCopyAddress`](../../../front-end/src/utils/useCopyAddress.ts) also copies the rail's addresses, the vendor page's address in Publish results and the Approvals page's link: `copied` holds the address last copied, so two addresses on one screen do not share one "Copied", and since a browser can refuse the clipboard, each of those places also shows the address or links it, so copying is never the only way to get it.
- It says the first thing the map still lacks, the archived market's sentence above first, then: "Lay out a location first: the map draws the market's layouts." with "Open the layout", while no location is laid out as `mapped_locations` reads it (a scale, and a table numbered in one of the location's sections); then "The map opens once results are published." until `vendorsWereTold` ([`vendorPage.ts`](../../../front-end/src/utils/vendorPage.ts), the server's `results_are_out`).

The market's history reads each change in words ([the market's history](../data/history.md), [`historyReaders/publicMap.ts`](../../../front-end/src/utils/historyReaders/publicMap.ts)).

## The gate

**`public_map_market_by_slug`, in [`back-end/market_documents.py`](../../../back-end/market_documents.py) beside the vendor page's lookup, is the one gate** of the read and the image ([a gated market answers as absent](../../business/rules/a-gated-market-answers-as-absent.md)).
The market is found by its slug as the vendor page finds it (`vendor_page_market_by_slug`), and `public_map_is_open` holds of its document: its results are out (`results_are_out`), it is not archived, it reads as a `Market`, and `is_open` holds: the switch on, its name question the built-in business name or still a `text` question of the form (`chosen_question`, which reads a key the form lost as not chosen), and at least one location the map draws (`mapped_locations`).
The results check is the gate's own: a form market's vendor page opens before its results do, so the lookup alone would let its map open early.
The vendor page's read answers `public_map_is_open` as `mapOpen`, which is how the market page chooses the map, so the two can never disagree; `test_the_vendor_page.py` closes the map one condition at a time and asserts `mapOpen` is whether the map's read answers 200.
A location is drawn when its layout has a scale and at least one table in one of the location's sections with a number.
A market that fails answers 404 with the vendor page's own not-found body, byte for byte as a slug naming no market, and both routes are classed "the public map" in `test_every_route_asks.py` and listed with the public vendor endpoints in `test_a_google_form_markets_page.py`.

## The read

**`GET /public/markets/<slug>/map` answers an allowlist, built key by key** (`public_map`), with `Cache-Control: public, max-age=60`:

- `marketName`, and `dates`, the market dates in calendar order;
- `tableTypes`, each `{id, name, widthMm, depthMm}`;
- `locations`, the drawn ones in the plan's order, each `{id, name, sections, layout}`: `sections` the location's, `{id, name}`, in the plan's order; `layout` its `{id, locationId, imageWidth, imageHeight, scalePxPerUnit, hasImage}`, its `tables` (only those in one of its sections with a number, `{id, sectionId, number, tableTypeId, xMm, yMm, rotation}`), its `zones` (`{id, label, xMm, yMm, widthMm, depthMm, rotation}`) and its `sectionStyles` of its own sections (`{sectionId, color, labelAt}`, `labelAt` `{xMm, yMm}` or null);
- `seats`, one for each stored placement on a market date at a listed table, matched by `table_code_for(section name, number)`, each `{date, tableId, half, name, website, instagram}`: `half` `whole`, `left` or `right` from "Full Table", "Half Table (Left)" and "Half Table (Right)", ordered by date, the locations' order, the table's code as a person counts and left before right.

A seat's three answers are its vendor's, read as the organizer reads them (`vendor_answers_for_market`, which reads `effective_answers` off a projection of the chosen keys alone) at the chosen questions, each cleaned by `public_answers`; a question not chosen, or one the form no longer asks as text, gives null.
Where the name question is the built-in business name, the name is read through `essential_fields.business_name` of those answers, so an organizer's blank update of it, which stands over the vendor's answer, is no name, and the seat has no name.
A vendor's address joins a seat to its answers here and is never in the answer.

**The cleaning is `public_answers.py`, pure, with a table of inputs for each value**:

- `public_name`: trimmed, inner whitespace made one space, cut at 80 characters, and null when empty, when it has nothing to see in it or when an email address stands anywhere in it;
  five characters that draw as blank count as spaces in it (U+115F, U+1160, U+2800, U+3164 and U+FFA0), so a name spelled with one between two words reads with a space there, and an address spelled with one is withheld as one spelled with a space is;
  a name has nothing to see in it when, after the cut, every character left shows nothing (`_shows_nothing`): a space, a control or format character (the joiner of an emoji is one), a mark (a variation selector, a combining mark) or a code point no font draws (`_NEVER_DRAWN`: the unassigned ones Unicode says to ignore, U+2065, U+FFF0 to U+FFF8 and those of U+E0000 to U+E0FFF, and the object replacement character, U+FFFC); any other character Python's Unicode tables do not know still counts as something to see, since a newer emoji is one;
  the address is looked for in the name as written and again without those characters (`_without_what_shows_nothing`), every run of blank space read as one space, and either finding withholds it, so an address with a joiner, a variation selector or a combining mark after its at sign or inside its domain is withheld as the plain one is, and a name that holds one rightly is served with it;
  the `_NEVER_DRAWN` code points, the joiner, the variation selectors, U+034F and two Khmer vowel signs (U+17B4, U+17B5) are what Chromium draws nothing for after an at sign, of the characters the address pattern reads as neither blank space nor part of a word; most other marks draw ink, and are left out of the search all the same, since a mark on a letter of an address leaves it read as one, which withholds a name such as `jane@` with an accent on the `e` of `example.org`;
  its control and format characters are left out (a control, a zero-width space, a direction override; the joiner of an emoji stays), and an address written with spaces round its at sign, with a look-alike at sign or with a literal host in brackets reads as an email address too;
  markup is kept as written, since the page renders it as text, never as HTML, and the cut comes before the trim, so no name ends in a space;
- `public_website`: trimmed, a bare domain (letters, digits, dots and hyphens, a dot, a top-level label of 2 letters or more, an optional path) given `https://`, and kept only as an `http` or `https` address with a host and no user part, of at most 200 characters with no whitespace;
  it holds no control or format character either, and no email address in its path, query or fragment, which the link would publish, each read decoded and by that same search, so a percent-encoded joiner or blank hides none; a user part is refused since it is an address hidden in a link, and a password in one is worse;
  an at sign that starts a profile's path is no address;
- `instagram_handle`: `@name`, `name`, or an `instagram.com/name` address with or without its scheme, `www.`, a trailing slash or a query, kept as `name` when it is 1 to 30 letters, digits, dots and underscores.
  A handle has a letter or a digit among them, and a page of Instagram's own (`p`, `explore`, `reels` and the like) is none.

Every search in it runs in time linear in the answer, since no limit holds a short text answer's length and the map is read by anyone.

## The image

**`GET /public/markets/<slug>/map/image/<location_id>` answers the floorplan image of a location the map draws** (`public_map_image`), with its content type as the image route detects it (`detect_mimetype` in `api/floorplans.py`) and `Cache-Control: public, max-age=300`, and no `ETag`: its tag would be the image's id, which this route never shows, unlike the signed-in image's ([ADR 0041](../../adr/0041-a-signed-in-floorplan-image-is-cached-by-the-browser-alone.md)).
It is behind the same gate, and answers the same 404 for a location the map does not draw, a layout with no image, an image stored for another market or gone from the store.
It reads the image by the layout it found, never by an id the request names.

## What a layout stores for it

A no-table zone stores its turn, `rotation`, as [the market document](../data/market-document.md) sets out the zone's shape.
A layout stores `followsPlan`, whether it was started after Draft: true on one started past Draft ([ADR 0034](../../adr/0034-a-layout-started-after-draft-follows-the-plan.md)), false on one started in Draft, and kept on every later save whatever the body sends ([`back-end/api/floorplans_save.py`](../../../back-end/api/floorplans_save.py)).
[`back-end/tests/test_a_layouts_stored_shapes.py`](../../../back-end/tests/test_a_layouts_stored_shapes.py) saves both through the layout's own route.

## Tests

- [`back-end/tests/test_the_public_map.py`](../../../back-end/tests/test_the_public_map.py): the answer's key set at every level, exactly; a marker for an email, a full name, a preferred name, another answer and a note, none of them anywhere in the answer's text; a name that is an email withheld, and one whose address a character that draws nothing hides; the organizer's update of a name answered; each gate condition answering byte for byte as an unknown slug, for the read and the image; a map named by the built-in business name, its seats' names read, cleaned, cut and withheld as any, an organizer's update and blank update of it, open on a form with no short text question and closed for the same reasons; the image's type and cache header; and the answer the same bytes before a check-in, after it and after a check-out, since the map shows who sits where, never who came or left (T496).
- [`back-end/tests/test_the_public_map_settings.py`](../../../back-end/tests/test_the_public_map_settings.py): the write and its refusals one by one, its history entry, a write that changes nothing, and the built-in business name taken as the name question on a form with no short text question, refused as the website and the Instagram question, and recorded by its label.
- [`back-end/tests/test_public_answers.py`](../../../back-end/tests/test_public_answers.py): the cleaning's table for each value, hostile inputs included.
- The walks every write joins hold it too: it records (`test_every_write_records.py`), names its row (`test_every_check_names_an_action.py`), is refused on an archived market (`test_an_archive_is_read_only.py`), and is refused on a changed market against a real MongoDB (`test_every_held_write_is_refused_on_a_changed_market.py`).
- [`front-end/src/__tests__/thePublicMapCard.test.ts`](../../../front-end/src/__tests__/thePublicMapCard.test.ts): the card's text and pickers, the built-in business name offered first for the name alone and on a form with no short text question, each save and its refusal, the switch's reason, a refused person and an archived market, the address and its copy, and what is still missing, case by case; `historyReaders.test.ts` holds the history's words.
- [`front-end/e2e/the-public-map-card.spec.ts`](../../../front-end/e2e/the-public-map-card.spec.ts), on the seam's market: an Admin chooses the three questions and turns the map on, a signed-out read then answers a vendor's public name and the card's address opens the map, and turned off it answers 404; an Editor reads the card disabled with the row's sentence; the card fits a phone; each state passes the accessibility check.
- [`front-end/e2e/a-market-past-draft-gets-a-public-map.spec.ts`](../../../front-end/e2e/a-market-past-draft-gets-a-public-map.spec.ts), the journey: on a market in Assignment with no layout, the organizer starts North Wing's layout and places Aisle A with Row of tables, chooses the questions and turns the map on, which waits for the results while the market page reads "Applications are closed.", publishes them, and a signed-out visitor on a phone opens the market's address, presses a vendor's table and reads it, which Attendance's map then draws as that vendor's.
- The four sweeps walk the public map before a pick, with a shared table picked and with one half of it picked, Attendance's map and the card turned on (`SCREENS` in [`front-end/e2e/helpers/screens.ts`](../../../front-end/e2e/helpers/screens.ts)).
- [`front-end/e2e/helpers/seedMarketDayMap.ts`](../../../front-end/e2e/helpers/seedMarketDayMap.ts) seeds a market on its days with a map to draw, for every spec of the map ([E2E seeds](../testing/e2e-seeds.md)).
