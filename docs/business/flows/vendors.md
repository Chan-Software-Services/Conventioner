---
layer: business
kind: flow
describes:
  - back-end/api/vendor_export.py
  - front-end/src/components/ColumnChecklist.vue
  - front-end/src/components/DiscordRoleReport.vue
  - front-end/src/components/ExportVendorsDialog.vue
  - front-end/src/components/ExportVendorsForm.vue
  - front-end/src/components/GiveRolesDialog.vue
  - front-end/src/utils/resultFilters.ts
  - front-end/src/utils/vendorExport.ts
  - front-end/src/views/VendorsView.vue
sources:
  - wayfinding/claims-and-room/04
  - wayfinding/rejection-visibility/02
  - E11/F04
  - E26/F05/S04
  - E35/F01/S01
  - E36/F02/S04
  - E36/F03/S01
  - bug/10
  - bug/33
  - E28/F02/S02
  - E42/F01/S01
  - E42/F01/S02
  - E42/F01/S03
  - E42/F01/S04
  - E41/F01/S01
  - E38/F08/S02
  - E46/F01/S03
  - E43/F01/S03
  - E46/F01/S05
  - E42/F01/S05
  - E46/F01/S04
---

# Vendors

**Who:** anyone who can read the market; placing and adding are an Editor's, and exporting is the Export CSV row's, a Viewer's by default, so the button shows only to someone it lets ([what each role may do](../rules/what-each-role-may-do.md)).
**Where they start:** the Vendors page, the Assignment tab's third page, or the Assignments page's "N unassigned".
**Serves:** [Every approved vendor gets a table by the market's rules](../intents/every-approved-vendor-gets-a-table-by-the-markets-rules.md).

The Vendors page ([`VendorsView.vue`](../../../front-end/src/views/VendorsView.vue)) lists every applicant of the market, one row each, and a row opens that vendor's [drawer](vendor-drawer.md), behind which it reads as selected ([a selected row](../../design-system.md#the-primitive-layer)); what the page counts is the vendors who need a table: the run's own, and the vendors added by hand.
The page fits a phone, so a vendor is looked up, paid and corrected from the door on market day (T180): the search takes its row with the filters, Export and Add a vendor beneath it, each row stacks the name over its chips, and the drawer, Add a vendor, Export and Give roles open inside the window ([the design language](../../design-system.md#layout)).
The Discord row keeps its order there, one line under another from the line's start: the filter, then "Checked 5 minutes ago", then "Check Discord" and "Give roles" side by side.
"Checked 5 minutes ago" takes a line of its own over the two buttons at 640px and under, since beside them it left "Give roles" alone on a line at 390, and it is an ordinary line there, the select it stands level with at a desk being a line above.
At 320 the longer "Checking Discord…" or "Giving roles…" takes the second button to a line of its own while it runs, inside the window.

## J11. Browse by vendor

**Status:** Works (re-walked live on 2026-10-03; every applicant listed, and the filters, read from the code as of E36/F02/S04 and E36/F03/S01: `vendors-and-limits.spec.ts`, `placing-someone-not-approved.spec.ts`).

1. "Search vendors" ("Filter by name or email…") finds a vendor by name or address, a name being the one they chose or the one on their identification, as its Export does; each row names the vendor, with their address beside.
   The box once read "Filter by email" and matched the address alone, which on a market of 232 vendors meant knowing someone's address to find them by name.
   The row the field stands in wraps, since which of its other controls are there, the show-only choices, Export and Add a vendor, depends on the market and the person.
   The field stays pinned with the frame on a desk, and its words are in the address as `search`, written with `router.replace` ([every market page has an address](../../implementation/conventions/every-market-page-has-an-address.md)), so a refresh and a link keep them, Back leaves the page rather than stepping through them, and Export opens on them.
   The Assignments page's search shares the key and neither travels to the other (`placeFilterQuery`), and the filter bar's "Clear all" leaves these words.
2. "N of M vendors assigned" counts the vendors who need a table, the approved applicants and the vendors added by hand, and never a rejected applicant (bug 10); a filter or search reads "N of M vendors shown".
   The line is in the muted ink and its counts in the brand green, each at AA on white; it once dimmed the whole line with opacity, which took the counts to 3.2:1 (T162 review).
3. Each row of a vendor who needs a table shows Assigned or Unassigned and "N of M dates", against the dates they could have had; a vendor added by hand needs a table on every market day, and shows "Added" beside it; a rejected applicant shows "Rejected".
   "Added" and every market day are read from where the vendor came from as the server serves it (`origin` `added`, [the application document](../../implementation/data/application-document.md#the-states-and-how-they-are-stored)), never from who added them: an added vendor whose answers arrived since, by an import or their own save, is an applicant, with no "Added" and their own dates within reach, while their drawer still says who added them (T277 P7).
4. "Unassigned only" lists the vendors who need a table and hold none, and with a date chosen those with none that day, a vendor added by hand included (E38/F08/S02); it and "Rejected only", shown when anyone was rejected, narrow the list, each cleared with its "×"; the Assignments page's filters (Date, Section, Tier, Table) narrow it to where vendors are placed, and are kept across the two pages.
   The choice of the two is in the address as `show` (`?show=unassigned`, `?show=rejected`), so a link opens the list narrowed.
   A vendor's row spans every date, so Section, Tier and Table must all hold of one placement, the chosen date's or any date's, and Table is the size of the seat they hold, not the size they asked for; a vendor with no placement drops out; with "Unassigned only" only Date is offered, since the others describe a placement, and a filter not offered draws no picker and no chip (`filtersBeside` in [`resultFilters.ts`](../../../front-end/src/utils/resultFilters.ts)).
   "Rejected only" reads the served review state (`review.state` `rejected`), so it lists every rejected application, a person's, a rule's and a stored spelling of the old offers flow alike, as the Applications tab's Rejected filter does; the chip's words stay the stored status's label.
5. The Assignments page's "N unassigned" link, and the Stats tab's "N vendors unassigned" ([the market's statistics](stats.md)), open this list filtered, as "Unassigned only", and count the same vendors.
6. The list draws 50 rows, with "Showing 50 of 120" above them while the cap leaves rows off and "Show 50 more" below, which hands the focus to the first new row ([a list frame](../../design-system.md#the-primitive-layer)).
   The line in step 2 counts the rest, so the frame says nothing once every row is drawn.
   The list has no height and no scroller of its own, so the page is what scrolls: a list that scrolled inside a body that scrolled had the wheel do different things by where the pointer was, the body moving 945px of content in 900px while the list moved 14,374px in 540px.
   New words or a filter go back to 50, and a change in the drawer or a read again holds the place.
   While a read again is out the list is hidden, not taken away, so it draws as many rows after the read as before it.
   A link to a vendor past the cap opens their drawer and leaves the list as it was, so their row is not drawn behind it.

When the server cannot say where vendors sit, the page shows its reason above the list and says nothing of who is placed: "N vendors", the whole list counted before a run or after, each row its verdict and no date count, and no "Unassigned only" or filter by where they sit, one in the address ignored and Export opening on neither; the names and the search by name still hold, from the applications (T123).

The page reads the market's vendors on arriving at each market, one keyed read ([`useServerRead`](../../../front-end/src/utils/useServerRead.ts), [reads keyed by market](../../implementation/modules/market-store.md#reads-keyed-by-market)): moved to another market, it says "Loading vendors…" at once, never the last market's rows, and an answer or a refusal for the market left never lands on this one (T421).
A first read that fails says why, or "The vendors could not be loaded." when the server gives no reason.
A re-read that fails keeps the vendors as last read and says "Could not update. The vendors are as they were last read.", until a read lands; while the next is out "Loading vendors…" takes the rows' place and the sentence is not shown.
With nobody signed in the page says "You must be signed in." in the same place and reads no vendors.
It looks for a sign-in again on arriving at each market and when the frame's Try again is chosen: one found since reads the market's vendors by the keyed read, and for someone signed in all along Try again reads the vendors again.
Each of these sentences is set `text-wrap: balance`, so where one wraps, as on a phone, its lines are even, not a full line and a word alone.

Before a run the page lists the vendors and says nothing is assigned yet.
Covered by:

- `lists-at-scale.spec.ts`, 120 vendors at 1280 and 390
- `placing-someone-not-approved.spec.ts`
- `the-drawer-reads-the-application-when-the-tables-cannot.spec.ts`, the refused read
- `the-market-on-a-phone.spec.ts`, on a phone and at a desk: the page, every tab of the drawer, a payment recorded and an Editor's Update info
- `the-open-vendor-reads-as-selected.spec.ts`, the open row's look
- `theVendorsListReadsTheServedState.test.ts`, "Added", the dates within reach and "Rejected only" read the served origin and state
- `vendorReadsBelongToTheirMarket.test.ts`, "Vendors never shows another market": the keyed read, the failed re-read's sentence and a sign-in found by Try again
- `vendors-and-limits.spec.ts`
- `vendors.spec.ts`

**Adding a vendor who never applied.**
From Assignment on, "Add a vendor" opens "Add a vendor": "For someone who never applied. They are added as approved, and you assign them on the Assignments page.", with Name and Email, each marked required; on a market whose price groups read questions of its own form, "Their price is set by these answers." and each of those questions, required, a checkbox's unticked state its answer; "Add vendor", offered once each is answered.
They are listed as "Added" and Unassigned until seated, offered under "Added by hand" in the place dialog ([J6](placing-by-hand.md#j6-place-a-vendor-in-an-empty-seat)), and never placed by a run until their answers arrive by an import or their own save ([adding a vendor who never applied](../rules/adding-a-vendor-who-never-applied.md)).
Once one is added the page reads the market again as well as the vendors, since the market's own facts count the new vendor too, the publish confirmation's counts (`publishOutcomes`) among them, and opens the new vendor's drawer when the vendors are read.
Covered by:

- `adding-a-vendor.spec.ts`
- `an-added-vendor-is-unassigned.spec.ts`
- `the-price-answers.spec.ts`

## J12. Find out why a vendor was not placed

**Status:** Works (walked live); a vendor at their date limit, or at the market's ceiling, is told so (bug 33).
On the drawer's Assignments tab each date the vendor did not get states why, in words: "Not available on this date", "Already has as many dates as they asked for", "Already has as many dates as the market allows per vendor", "No table at a tier they accept", "Every table they accept is taken", or "A table is free - they could be assigned".
Only the last offers "Assign them", which opens the Assignments page on that date, searched for them; a date stopped by a limit offers no placing.
Covered by:

- `vendors-and-limits.spec.ts`
- `vendors.spec.ts` ("an unplaced vendor is opened from the payoff screen and told why")

## J15. Export the vendors to a CSV

**Status:** Works (E42/F01/S01, `exporting-vendors.spec.ts`; the placement columns E42/F01/S02, `exporting-placements-by-date.spec.ts`; from the Applications tab E42/F01/S03, `exporting-from-the-applications-tab.spec.ts`; the money columns E42/F01/S04, `exporting-a-payment-reminder.spec.ts`; the Discord columns E42/F01/S05, `exporting-discord-columns.spec.ts`, against the stack's fake Discord).
For a Google Sheet and a mail merge such as YAMM: any of the market's vendors, filtered by what the app knows of them, with the columns chosen.

1. "Export", beside the show-only choices, opens "Export vendors" ([`ExportVendorsDialog.vue`](../../../front-end/src/components/ExportVendorsDialog.vue), drawn by [`ExportVendorsForm.vue`](../../../front-end/src/components/ExportVendorsForm.vue)) on what the page shows ([`vendorsPageSeed`](../../../front-end/src/utils/vendorExport.ts)): "Unassigned only" as the approved and added vendors not assigned, since an added vendor needs a table like anyone and the file holds who the page lists, on the page's date when one is chosen; "Rejected only" as the rejected; the page's date, section, tier and table size as the vendors assigned there; the page's Discord state, "Possible match" and "Check again" among them, as the vendors in it; and the search.
   The Applications tab's All view opens the same dialog on its status filter, Mine and its words ([the All view](review.md#the-all-view), `applicationsAllSeed`), its "Approved" opening on Approved and Added by hand, since the All view lists a vendor added by hand as approved.
2. The filters are folded behind one line, "Which vendors", with "Show the filters": "All vendors" with nothing narrowing, else each filter that narrows the file named in the order its field stands, so the line says what the page's filters brought and the count in the cart is already theirs ([`exportFiltersSummary`](../../../front-end/src/utils/vendorExport.ts)).
   It leaves out what the server does not narrow by: a seat's section, tier or size unless the vendors asked for are the assigned ones, a date while neither "Assigned" nor "Not assigned" is chosen, and a payment state the market does not offer.
   The dialog opens folded every time, its focus on that button.
   The filters arrive with the first preview's answer, so the dialog opens onto Cancel, its first control then, and focus moves to that button once it is drawn, unless the organizer has moved it off Cancel.
   Unfolded, in place in the body, every filter may be changed: the name or email searched, a name being the one a vendor chose or the one on their identification, and opened from the All view the business name too, as that view searches, the field then reading "Name, business name or email", as does the folded line when words are searched; "Payment", one of "Paid or not", "Owes", "Paid in full" and "Paid more than owed", as the vendor's Payment tab reads what they paid against what they owe (`balance_state` in [`payments.py`](../../../back-end/payments.py), [payments](../../implementation/data/payments.md)), a vendor owing nothing and having paid nothing being none of the three, and on a market with no prices offered only where some vendor owes, by an amount set by hand or a refund beyond what they paid, since an account owing nothing there is otherwise in none of them, as the Payments page offers its filters; assigned or not ("Assigned", "Assigned or not", "Not assigned"), on any date or on one; for the assigned, the seat's section, tier and size; the status, toggles of Open, Needs follow-up, Approved, Rejected and Added by hand, none pressed being any; "Mine: the follow-ups I own", a tick, the follow-ups whose owner is the one exporting, as the server reads who asks; once a Discord check has run, the Discord state as the Vendors page shows it, toggles of Has the role, In the server, Possible match, Not found, No username and Check again, none pressed being any; and each of the form's choice questions, a combobox drawing at most 50 of what its words find, whose answers show as chips, any of which the vendor chose.
   The two differ in shape on purpose: a vendor's payment is one state, so "Payment" is one choice, while the Discord states are pressed as Status is, so "Not found or No username" is one export.
   Enter in a filter's field or on the Mine tick does nothing, so nothing downloads while the organizer is still choosing; on a toggle it presses the toggle.
3. The columns are ticked under five headings ([`ColumnChecklist.vue`](../../../front-end/src/components/ColumnChecklist.vue)): "Vendor" (Name, the full name; Preferred name; Business name, the built-in question's answer as the organizer reads it, [essential fields](../../implementation/modules/essential-fields.md); Email; Status), "Answers" (each of the form's own questions), "Assignment", "Payment" and "Discord", each heading left out when it has no column.
   Name, Email and Status are ticked to begin with.
   "Find a column" narrows them as it is typed in, keeping a heading while it has a match, and says "Nothing matches" with the words typed, whichever it finds first brought into view; the words stay through every tick and every change in the cart, and through the answer each change brings, which replaces the columns offered, and go when the dialog closes.
   With a full cart the body is short, so the field can stand at the body's foot with what it finds below it, which is why the first found is brought into view.
   "Nothing matches" is said in a `role="status"` box that is in the page from the start, so a screen reader hears the words when they come.
   A label is one line with an ellipsis and its whole text on hover and in the cart, and at 640px wide or less, where nothing hovers, it wraps.
   Enter in the find field or on a tick does nothing, so nothing downloads while the organizer is still choosing.
4. "Assignment" holds, for each market date, where the vendor sits that day: "Wed 18 Nov - table", "- section", "- tier" and "- half or full" (Full table or Half table), empty on a date they hold no seat; then "Dates assigned", how many of the market's dates they hold one on.
   The seats are the stored placements the Assignments page draws, pins and seats moved by hand included, and a vendor added by hand exports theirs like anyone.
5. "Payment" holds "Price group", the price group each of their lines is priced by, a freed day's kept line included, once each and joined by ", " ("Everyone else" for a vendor in no group; empty where no line names a group, or for a vendor with no line); "Amount owed" and "Amount paid", the two totals of their Payment tab; and "Still owed", the amount owed less the amount paid, below zero where they paid more than owed ("-$15.00", a refund to issue).
   An amount is written as the Payment tab writes it, in the market's currency: "$35.00", "$15.01".
   So a payment reminder is one export: "Owes", with Name, Email and Still owed.
6. "Discord" holds what the market knows of each vendor there (E42/F01/S05): "Discord username", the answer to the Discord card's username question as updated, tidied as the check reads it (lowercase, with no leading `@` or old `#1234` tag, so a mail merge never quotes `'@name`), offered while the card names one of the form's text questions, and then listed here rather than under "Answers"; "Discord state", the vendor's state as the Vendors page shows it, in its words, "Possible match" and "Check again" included ([J16](#j16-see-who-is-in-the-discord-server)), empty for a vendor the last check did not read (one who applied since, or a waitlist application), offered once a check has run; and "Discord invite link", the card's link on every row, offered when it holds one.
   So "please fix your Discord username" is one export: "Not found" on the page, Export, and tick the username ([who is in the server](../../implementation/modules/discord.md#who-is-in-the-server)).
7. The dialog is 60rem wide and no taller than 80% of the window, and the filters and the columns scroll under a cart pinned above Cancel and "Download CSV", which scrolls a long order of its own.
   Inside that width the filters' fields stand four to a row, each 12rem at least, the answers' comboboxes two to a row, each 20rem at least, since a question's words are long and a list opens under its field, and the columns' ticks three to a row, each 16rem at least; on a phone each stands one to a row.
   Above 640px wide and 500px tall, the first rows stay in view beside a long order while it scrolls the cart, and the cart's line stays at its foot and covers the padding under it, so no row of the order shows below the line.
   "In the file, in this order" lists the ticked columns: a column ticked joins the end, and each is moved by dragging or with its up and down buttons, or taken out with its Remove, which also unticks it.
   That Remove is then gone, so the focus goes to the Remove of the column now in its place, else of the one before it, else into the dialog.
8. Beside the order, the cart shows the file's first three rows under its header in that order, and beneath them "N vendors, M columns"; all of it follows every change.
   The dialog asks the server again 250ms after the last change (`PREVIEW_DELAY_MS`), so typing asks once it pauses and not at every key.
   With no column chosen it says "Choose a column to export it." and "Download CSV" is disabled; with no vendor matching it says "No vendor matches these filters."; a preview that failed says so on the cart's line, in place of a count and rows it can no longer stand by; the order stays, and once an earlier answer has brought the columns "Download CSV" stays enabled, so the file can still be asked for.
   At 640px wide or less, or 500px tall or less, the cart folds to that line with "Show the file", so the choosing has the room and the buttons stay in view.
   Showing it scrolls the cart to the file's first rows, so they are read at once, and the order above them is a scroll away.
   It is folded again each time the dialog opens.
9. "Download CSV" saves one row per vendor, the header the columns as named, a multi-select answer one cell joined by ", ", a box Yes or No. The file is UTF-8 with a byte-order mark, so a spreadsheet reads accents, and is named for the market and the organizer's day, `<market>_vendors_<YYYY-MM-DD>.csv`, a day the dialog sends (`localDay`), since the organizer's evening is already the server's tomorrow.

The server builds the file and the preview from the filters the dialog sends, each a read sent as a POST for the filters it carries ([`vendor_export.py`](../../../back-end/api/vendor_export.py)), so what is exported is what the server holds, a seat is read from the stored placements the Assignments page draws, and a Discord state as the Vendors page shows it, worked out from what the last check kept on the market and the answers now (`shown_vendors`), so the file and the page agree.
The preview's answer also says which columns and filters the market offers, so the dialog offers what the server reads.
The dialog's first ask names no columns, and the server answers with its defaults, Name, Email and Status (`DEFAULT_COLUMNS`), which the dialog ticks; an ask with no column chosen names none either, for the count alone, since the server refuses a file of no column, and the dialog keeps the count and drops the rows, which are of columns nobody chose.
`ExportVendorsForm.vue` draws the dialog from what it is given and `ExportVendorsDialog.vue` asks the server: a field writes into the `filters` the form is handed, which the dialog watches deeply, and each change of the order is a new array.
A vendor's status is read by the review state's one rule (`state_of`, [the application document](../../implementation/data/application-document.md#the-states-and-how-they-are-stored)), so the file says what the screens say: "Added by hand" only for a vendor whose answers never arrived, an added vendor imported since reading "Approved", and every stored spelling as the state it stands for.
An answer an organizer updated is exported, and filtered on, as updated ([an update is kept beside the vendor's answer](../rules/an-update-is-kept-beside-the-vendors-answer.md)).
A filter or column the dialog could not have sent is refused with a 400 (`ExportInvalid`), while a key the export does not know is left alone, so a page may send what it holds.
An application the file cannot read is skipped, and the log names which one by its id, never its answers.
Every cell but an amount is written so a spreadsheet shows it as text: one beginning with `=`, `+`, `-`, `@`, a tab, a carriage return or a newline gains a leading quote, as the assignment's download does.
An amount is the server's own, written from whole cents, so it is left as it is: "-$15.00" reaches the spreadsheet as the number it is, where the quote would make it text and show.
Where a minus would lead a currency's letters, as "-A$15.00", "-US$15.00" or "-NZ$15.00" would, each a minus and a cell reference that Excel evaluates, the amount is written with the minus sign "−" (U+2212) instead, which no spreadsheet reads as a formula.
No column set is saved between exports yet.
Covered by:

- `back-end/tests/test_exporting_vendors.py`
- `back-end/tests/test_the_exports_money_columns.py`
- `exporting-a-payment-reminder.spec.ts` ("Owes" gives exactly the vendors whose Payment tab reads "Owes", with what it says they owe, and the Payments page's "Owes" list)
- `exporting-discord-columns.spec.ts` ("Not found" gives exactly the vendors the Vendors page shows as not found)
- `exporting-from-the-applications-tab.spec.ts`
- `exporting-placements-by-date.spec.ts`
- `exporting-vendors.spec.ts`
- `exportingVendors.test.ts`
- `the-export-dialogs-cart-stays-in-view.spec.ts`
- `the-export-dialogs-columns-find.spec.ts`
- `the-export-dialogs-filters-fold.spec.ts`

## J16. See who is in the Discord server

**Status:** Works against the stack's fake Discord (E46/F01/S03, `who-is-in-the-discord-server.spec.ts`, [the fake](../../implementation/modules/discord.md#the-values-and-a-deployment-without-them)); not yet walked against a real server.
On a market connected to a Discord server with a username question chosen ([the Discord connection](../../implementation/modules/discord.md#who-is-in-the-server)), the organizer finds who has joined, so they can ask the rest, by email, to join or to correct their username (T92 Q10).

1. "Check Discord", above the list, for an Admin or the owner (the table's "Connect Discord and give roles" row), reads the server's members and matches each vendor's username to theirs, by username alone, never a display name; it reads "Checking Discord…" while it runs.
2. Each row then shows the vendor's state: "Has the role", "In the server", "Not found" (not joined yet, or the username is wrong, which cannot be told apart) or "No username"; and two that say more: "Possible match", a vendor not found who was offered a member whose name looks like their username ([J20](#j20-answer-a-possible-discord-match)), and "Check again", a vendor whose username was updated after the check, which their state was not read for; the server works both out, so the page, the drawer and the export agree.
3. The "Discord" filter lists the vendors shown in one of those six, each with how many are in it; it stays in the address, so a link to "Not found" is the list of whom to email, and Export opens on it ([J15](#j15-export-the-vendors-to-a-csv)).
4. "Checked 5 minutes ago" says when the states were read; they change only when someone checks again.
   The words age as the page sits: it reads the time again every 10 seconds, so a turn of the minute shows within seconds of it.

The row reads filter, then actions: the "Discord" filter at the left, and "Checked 5 minutes ago", "Check Discord" and "Give roles" together at the far right.
The filter is laid out as the filter bar's pickers below it, its label over a select as wide as its options.
The two buttons are the standard height, the select's, not the compact one, so at a desk they stand level with it, and "Checked 5 minutes ago" is set on the select's line, not its label's.
Before the first check there is no filter and no "Checked", and the buttons stand at the far right all the same; someone the row refuses, once a check has run, reads the filter at the left and "Checked 5 minutes ago" at the far right, with no button.

Each row's columns keep their place down the list at every width: the Discord state, then Assigned, Unassigned or the verdict, then "Added" in a slot of its own while anyone listed was added by hand, then the date count (T137 review note 6: "Added" once stood before the badge and moved a vendor's Discord chip 63px left of every other row's).
Each of the three before the date count is a slot with a least width, the Discord state's (104px) as wide as "Possible match", the longest of its six, the next (92px) as wide as "Unassigned", and "Added"'s (52px) as wide as its chip, so the column after it starts at one place down the list.
The word stands centred in its slot above 720px, so "Assigned" sits in the middle of the slot "Unassigned" fills, and at the slot's start at 720px and under, where the row stacks the columns under the name and the date count keeps the right edge.
A vendor with no Discord state yet, one who applied after the check, keeps that slot empty.
The date count is in tabular figures (E15/F01/S03), right-aligned in a column at least 14ch wide, which holds "10 of 10 dates": Outfit's 0, 1 and 2 are of different widths, which moves a right-aligned count a pixel or two from row to row, and "1 of 1 date" and "2 of 2 dates" differ by a letter, which without the width moves where the column starts.

A check that cannot run says why on a row of its own under the actions: the market lost its username question ("Choose the username question again"), Discord cannot be reached, Discord took too long to list the server's members ("Check Discord again"), or the bot is no longer in the server.
Covered by:

- `back-end/tests/test_discord_connection.py`
- `giving-the-discord-role.spec.ts` (where the row's filter, actions and error stand at 1280, 390 and 320)
- `who-is-in-the-discord-server.spec.ts`
- `whoIsInTheDiscordServer.test.ts`

## J20. Answer a possible Discord match

**Status:** Works against the stack's fake Discord (E46/F01/S05, `possible-discord-matches.spec.ts`); not yet walked against a real server.
A vendor often writes a display name, a real name or a shop's name where the form asks for a Discord username, and the check, which matches by username alone, does not find them ([J16](#j16-see-who-is-in-the-discord-server)).
For such a vendor it offers the members whose username, display name or server nickname looks like what they wrote, and the organizer says which, if any, is them (T92 Q19: never by a display name alone).

1. "Possible match" on a row, or the "Discord" filter's "Possible match", finds them; their [drawer](vendor-drawer.md) opens on a "Discord" section: "No member of <server> has the username “<their answer>”. A member whose name looks like it may be them." (or "2 members whose names look like it may be them."), then each member offered, "Possible match: <their name> @<username>", at most five, then "And 3 more not shown." when more looked alike.
2. "Confirm…", for whoever the row "Update a vendor's info" allows, and the row "Update info the assignment or price reads" too where a price group reads the username question, opens "Use this Discord username?": what they wrote, what it reads now when an update already stands, and the member's username it updates to; "Save update" saves that username as an update of their answer, the ordinary one, kept beside what they wrote with who and when ([an update is kept beside the vendor's answer](../rules/an-update-is-kept-beside-the-vendors-answer.md)).
   The row then reads "Check again", and the next check finds them "In the server" or "Has the role".
3. "Not them", for the same people, declines the member: the vendor stays "Not found", or "Possible match" while another member is still offered, and that member is never offered to them again on this server.

Someone either row refuses reads the members offered with no control.
Both are in [the market's history](reading-the-markets-history.md) and the vendor's own: the update as every update is, and "said the Discord member @<username> is not <vendor>".
Covered by:

- `back-end/tests/test_discord_connection.py` (`TestPossibleMatches`, `TestWhatThePageShows`)
- `possible-discord-matches.spec.ts`
- `possibleDiscordMatches.test.ts`
- `whoMayAnswerADiscordMatch.test.ts`

## J18. Give the market's role to the assigned vendors

**Status:** Works against the stack's fake Discord (E46/F01/S04, `giving-the-discord-role.spec.ts`); not yet walked against a real server.
On a market connected to a Discord server, with a role and a username question chosen on the Discord card, the organizer gives the market's role to every vendor holding a seat who is in the server, in one run ([the Discord connection](../../implementation/modules/discord.md#giving-the-role)).
The card points here: its "Giving roles" block says what is still missing, and once nothing is, links to this page.

1. "Give roles", beside "Check Discord" at the row's far right, for an Admin or the owner (the same row), is offered once anyone holds a seat.
2. It confirms first ([`GiveRolesDialog.vue`](../../../front-end/src/components/GiveRolesDialog.vue)), by the role's name and how many vendors hold a seat on any date: "Give Vendor Nov 2026 to 54 assigned vendors?", saying that it never takes a role away.
   Where the page could not read where the vendors sit, it asks "Give Vendor Nov 2026 to every assigned vendor?".
3. The run reads the server's members as a check does, gives the role to each assigned vendor matched who does not hold it, and updates every vendor's Discord state; "Give roles" reads "Giving roles…" meanwhile, and neither it nor "Check Discord" is offered while the other runs.
   The confirmation is held until the run answers, and a second press starts no second run (T411).
   It asks Discord for under a minute: the vendors it had no time for are "Not given yet", and running it again gives them.
4. Its report ([`DiscordRoleReport.vue`](../../../front-end/src/components/DiscordRoleReport.vue)) stays above the list for everyone who reads the page: "Vendor Nov 2026, last run 5 minutes ago", how many ended in each group ("2 given, 1 already had it, 1 not found, 1 no username"), and "Show who" opens a dialog, titled with that same line, of each group's vendors, a failure's reason, or why the rest are not given yet, said once for the vendors it held back, so a long list never pushes the table down.
   The line says "last run", never "given", since a run may give nobody the role.
   Past 12 vendors the dialog opens on "Find by name or address" and shows 50 at a time, "Show N more" drawing the next, each group's outcome, whole count and reason standing over its first vendor shown, so the organizer of a market of every vendor finds one in it rather than reading down (T223); at 12 or fewer it reads with no field.
   A vendor the run did not find whom the check now offers a possible match ([J20](#j20-answer-a-possible-discord-match)) is counted beside "not found", as their row says it: "1 not found (1 possible match)", and the group says "1 has a possible match to confirm or decline."

**A run only gives**: a vendor who has lost their seat keeps the role they have (Daniel, T92 Q19).
A run that cannot start says why in the dialog: no role chosen, the username question gone, Discord out of reach, or the bot no longer in the server.
Covered by:

- `back-end/tests/test_discord_connection.py`
- `giving-the-discord-role.spec.ts` (the report and the rows' Discord states laid out at 390, "Show who" over a table that stays put, its body scrolling under its title, a report of 12 opened by a mouse on its body with no halo, its ways of closing, and it and Give roles inside the window there)
- `givingTheDiscordRole.test.ts`
- `lists-at-scale.spec.ts`, "The role report's dialog" (a run over 120 at 1280 and 390: 50 of 121 in their groups, the next 50 taking the focus, a vendor found by name and by address, the words gone with the dialog)
- `theRoleReportAtScale.test.ts`

## Superseded

- The page was to list only the vendors the run places, a rejected applicant leaving it, so that it and the Assignments page counted the same people by construction (wayfinding/claims-and-room/04, E26/F05/S04).
  It lists every applicant, so a rejected one can be found and seated by hand, and only its count was the run's vendors, the people the Assignments page counted (E36/F02/S04).
- A vendor added by hand was outside "Unassigned only" and the counts, as outside the run, so one with no table was missing from the list of who still needs one; they are counted as needing a table, apart from the run (E38/F08/S02).

## The rules it obeys

- [A seat only for an applicant](../rules/a-seat-only-for-an-applicant.md): every applicant is listed, and may be seated.
- [Adding a vendor who never applied](../rules/adding-a-vendor-who-never-applied.md).
- [Why a vendor was not placed](../rules/why-a-vendor-was-not-placed.md): the reasons a date was not given, and which one offers a seat.
- [The ceiling on dates per vendor](../rules/max-assignments-ceiling.md) and [tier filters, section prefers](../rules/tier-filters-section-prefers.md): the limits two of those reasons name.

Its gaps worth a spec are in [walking the flows](../../implementation/testing/walking-the-flows.md#coverage-map).
