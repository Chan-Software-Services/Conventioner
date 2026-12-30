---
layer: business
kind: flow
describes:
  - front-end/e2e/an-address-breaks-only-before-its-at.spec.ts
  - front-end/e2e/the-markets-history.spec.ts
  - front-end/src/components/AssignmentHistoryDialog.vue
  - front-end/src/components/EmailAddress.vue
  - front-end/src/components/HistoryEntries.vue
  - front-end/src/components/HistorySection.vue
  - front-end/src/components/MarketHistory.vue
  - front-end/src/components/PagedList.vue
  - front-end/src/utils/addressParts.ts
  - front-end/src/utils/historyReaders/
  - front-end/src/utils/marketHistory.ts
  - front-end/src/utils/personChoice.ts
  - front-end/src/utils/useHistoryPages.ts
sources:
  - E40/F01/S03
  - E40/F01/S04
  - E41/F01/S02
  - E38/F06/S01
  - E38/F07/S02
  - E38/F07/S03
  - E39/F02/S01
  - E44/F01/S02
  - E46/F01/S03
  - E38/F10/S01
  - E46/F01/S05
  - E46/F01/S04
  - E38/F13/S01
---

# Reading the market's history

**Who:** anyone who may read the market's history, its row "Read the market's history", Viewer by default ([what each role may do](../rules/what-each-role-may-do.md)).
**Where they start:** the Markets list's "Manage", whose "Manage market" dialog holds the History section after "Users with access" ([managing a market](ending-and-managing-a-market.md#l3-manage-who-has-access)); the section is [`MarketHistory.vue`](../../../front-end/src/components/MarketHistory.vue), its heading [`HistorySection.vue`](../../../front-end/src/components/HistorySection.vue) and its list of changes [`HistoryEntries.vue`](../../../front-end/src/components/HistoryEntries.vue), both shared with Manage organization's History ([B7](organizations.md#b7-read-the-organizations-history)), and each sentence is worded by [`marketHistory.ts`](../../../front-end/src/utils/marketHistory.ts) from each area's own file under [`historyReaders/`](../../../front-end/src/utils/historyReaders/).

Every change on a market is recorded once, in one history: who, what, when, and what it was before and after ([the market's history](../../implementation/data/history.md)).
An organizer reads it to investigate a problem or a mistake, which is why it lives in Manage market, a step away from the market's daily running (Daniel, T92 Q24 and Q25).

## L6. Read the market's history

**Status:** Works (E2E-walked by `the-markets-history.spec.ts`; not yet walked live).

1. "Manage" on the market's row opens "Manage market", where "History" is a heading with a chevron, closed, so the sections after it stay in reach (Daniel, on T110's review).
   Opening it reads the newest 25 changes, newest first, in a box of its own under the filters; closing it and opening it again keeps what it read and its filters, until the dialog closes, and a closed section reads no further.
   It reads a page at a time so that a market with thousands of changes opens as quickly as one with ten ([reading it](../../implementation/data/history.md#reading-it)).
2. Each change is one sentence and its time.
   An address in it, who made the change, a vendor's beside their name or whose share a verdict was, breaks as an address in the table does (step 4).
   A vendor's address beside their name is smaller and muted, so the line still reads as a sentence.
   Its examples are one kind a line, in the order of the blocks of [what each write records](../../implementation/data/history.md#what-each-write-records), so a new kind's example is one line in its block's place ([two features never share a line](../../implementation/conventions/two-features-never-share-a-line.md#reading-the-markets-history)):
   - "e2e@example.com changed Market Setup: sections"
   - "e2e@example.com changed the prices: price groups" (a change of the Pricing card, naming what on it changed in the card's order, and opening to each field in the card's words and the market's money, "Gold $36.00, Silver $30.00", a row for each price group that changed (one added reads "not on the card" before it, one taken away "removed" after it): its prices, then each condition on its own line in the card's words, its question's label and the answers ticked quoted as the automatic rejections' reasons quote them (“Table choice” includes “Half a table, shared”), read from the market's own questions, and its stored key and value only for what the form no longer has, a wrapped condition hanging under its own line; each group's row headed by its name in the same quotes (Group “Example College student only”); where the groups stand in another order than they did, a row "Order of the groups" gives their names in each order (each added group judged by its own place among the kept ones: a group added last, or standing in a removed one's place, as a group renamed where it stands does, has not moved, unless two or more were taken away and two or more added in one place, when which became which cannot be told), beside any group that changed in the same write, so a move or a group added between others says where it went, since the card's order decides which group a price names when two price a vendor alike; a value keeps its line breaks, so a vendor note or an Update info answer of several lines reads as the drawer shows it)
   - "e2e@example.com saved a floorplan to the market" (an entry the floorplan beta's wizard wrote before the layout took its place, which no screen reaches now: opening to the plan's fields it changed, then what the saved floorplan holds, counted in the wizard's words, Tables, Walls, Obstacle zones and Table types, then "Layout", "as saved before" and "changed" when it moved, or "none" and "drawn" for a floorplan saved for the first time, never the floorplan itself)
   - "e2e@example.com added 12 tables to Silver aisle in Upper Hall and moved 3 tables in Upper Hall" (a save of a location's layout, each clause naming the location: started, replaced the floorplan image, calibrated or recalibrated to the metres across, added and removed per section, moved, turned, changed the type of, renumbered, marked, changed and removed no-table zones, a section's colour or label; opening to "Metres across" before and after when the scale changed, read to as many decimals as tell the two apart)
   - "e2e@example.com removed Upper Hall's layout of 20 tables with its location" (a location removed on Market Setup, taking its layout and its image)
   - "e2e@example.com changed the table types: added Square 4 ft (122 x 122 cm)" (also "removed", "renamed Long to Long 8 ft" and "resized Square 4 ft to 120 x 120 cm", opening to the types before and after, each its name and size)
   - "e2e@example.com set Ana Rivera to Approved"
   - "e2e@example.com undid their verdict on Ana Rivera: Rejected back to Open" (its giver taking it back within the window, an entry after the verdict's, E38/F10/S01)
   - "e2e@example.com changed Ana Rivera from Approved to Rejected" (a verdict already given, changed, E38/F06/S01)
   - "e2e@example.com moved the market from Review to Assignment" (a phase named as that market's other screens name it: its one stage is "Review" on a Google Form market and "Applications" on one whose vendors apply on its page)
   - "e2e@example.com stopped taking applications" and "e2e@example.com took applications again"
   - A vendor added by hand reads "e2e@example.com added Walk-in Wares as a vendor", opening to the name and status given and then each price answer under its question's label, in the form's order (the answers sit under `answers` in the detail, so a question keyed `name` or `status` never collides with them).
   - An organizer's update of a vendor's answers reads "e2e@example.com updated the info of Ana Rivera", and a save that only kept updates over answers the vendor changed since reads "e2e@example.com kept their update to the info of Ana Rivera", opening to each answer kept under its question's label as the form asks it, "Kept: Are you a student?", and under each a row "They wrote: Are you a student?" with what the vendor wrote that it was kept over, or "left it blank"; an entry from before that was recorded has the kept rows alone.
     An update taken away because the vendor's answer now matches it opens to "Their answer now matches: <the question's label>".
   - A possible Discord match declined reads "e2e@example.com said the Discord member @fern_studio_42 is not Ana Rivera", opening to the member, by username and the names that looked alike, and the username on file it was offered for ([possible matches](../../implementation/modules/discord.md#possible-matches)); one confirmed is the update of their info it saved.
   - "e2e@example.com assigned Ana Rivera at B7 (Full Table) on Nov 19, 2026"
   - A placement reads the same in [the assignment history](placing-by-hand.md#j13-assignment-history), which is this list, but for its day, which leads the entry there: a move names the table left and the table taken, "e2e@example.com moved Ana Rivera from A3 to B7 (Full Table) on Nov 19, 2026", and allocating tables reads "allocated tables: 40 assignments written, 3 pins preserved".
   - A placement made while results are published says so after its day (T316): "e2e@example.com freed B7, leaving Ana Rivera with no table on Nov 19, 2026, after results were published: their vendor page had shown B7", a move naming the table left the same way, and an assignment of an empty seat or a swap ending ", after results were published".
   - A free, a move or a swap of a vendor who had checked in, made once asked, says so after its day (T318): "e2e@example.com freed B7, leaving Ana Rivera with no table on Nov 19, 2026, while they were checked in", before any ", after results were published".
   - A vendor's money reads in the market's currency ([payments](../../implementation/data/payments.md)), each opening to its amount, how it was paid, the day and the note, or the amount owed, in the Payment tab's words:
     - "… seated Ana Rivera again on May 8, 2099, taking back the $0.00 set when the table was freed"
     - "… allocated tables, leaving Ana Rivera without a table on May 8, 2099, so the $0.00 admin@example.com set for that day was dropped", and the owed day's migration's or a seating's that found such an amount, naming no one as dropping it, "Ana Rivera held no table on May 8, 2099, so the $0.00 admin@example.com set for that day was dropped"
     - "e2e@example.com recorded a payment of $50.00 from Ana Rivera"
     - "… set what Ana Rivera owes on May 8, 2099 to $0.00" and "… back to the calculated price"
     - "… recorded a refund of $15.00 to Ana Rivera"
     - "… changed a payment from Ana Rivera"
     - "… removed a refund to Ana Rivera"
   - The door reads "e2e@example.com checked Ana Rivera in on Nov 19, 2026", a vendor's own check-in "Ana Rivera checked in with the door code on Nov 19, 2026" and its undo "Ana Rivera undid their check-in on their vendor page on Nov 19, 2026", and a door code "e2e@example.com made the door code", or "… made a new door code, which ended the old one and every poster of it", never naming the code ([the door on market day](market-day-door.md#k2-a-vendor-scans-the-door-code-and-is-checked-in)).
   - A check-out reads "e2e@example.com checked Ana Rivera out on Nov 19, 2026" and its undo "… undid the check-out of Ana Rivera on Nov 19, 2026", a vendor's own "Ana Rivera checked out with the door code on Nov 19, 2026" and "Ana Rivera undid their check-out on their vendor page on Nov 19, 2026", and the self check-in switch "e2e@example.com let vendors check themselves in and out" or "… stopped vendors checking themselves in and out" ([checking a vendor out](market-day-door.md#k10-check-a-vendor-out)).
   - The Discord card reads "e2e@example.com connected the market to the Discord server “Riverside Makers”", "… disconnected the market from the Discord server “Riverside Makers”" and "… changed the Discord card: role and invite link", opening to the server's and the role's names and the username question's label, never Discord's ids or the question's key; a question the entry recorded without its label reads by the form's label, or as its key "(no longer on the form)".
   - "Check Discord" reads "e2e@example.com checked who is in the Discord server: 1 has the role, 2 in the server, 1 not found", opening to each vendor whose state it changed, before ("not checked" the first time) and after, and how many it found in each state ([the Discord connection](../../implementation/modules/discord.md#who-is-in-the-server)).
   - "Give roles" reads "e2e@example.com gave the Discord role “Vendor Nov 2026”: 2 given, 1 already had it, 1 not found", opening to each vendor it gave the role ("Given the role") or whose state it changed, before and after, and how many ended in each group ([giving the role](../../implementation/modules/discord.md#giving-the-role)).
   - The Public map card reads "e2e@example.com turned the public map on", "… turned the public map off", "… set the public map’s name to “Business name”" (and its website, its Instagram) and "… stopped showing the website on the public map" (names, Instagram), a change of several in one sentence, opening to "Show the public map" and each question's row, "Public name", "Website" and "Instagram", by its label or "Not shown", never its key; a question the entry recorded without its label reads by the form's label, or as its key "(no longer on the form)" (T422).
   - "e2e@example.com changed priya@example.com from Viewer to Editor"
   - "e2e@example.com changed Check vendors in from Editor to Admin" (a row of the market's own permission table, named by its label)
   - "e2e@example.com set Check vendors in back to its default, Editor"
   - "e2e@example.com reset Check vendors in and Move the phase to their built-in defaults" (the whole table reset, naming each row it returned)
   - "e2e@example.com copied the organization's defaults, changing Check vendors in" (the organization's default copied again, naming each row it changed)
   - An approval to create markets, in the organization's History alone ([B7](organizations.md#b7-read-the-organizations-history)): "Conventioner approved the organization to create markets", "Conventioner approved the organization as it was made", "… for its test markets", "The organization was approved to create markets when approvals began", "Conventioner withdrew the organization's approval to create markets", and "e2e@example.com approved the organization to create markets with an approval link"; only the last names a person, and the others say "Conventioner" even when an entry holds an address
   - A change an organizer's AI app made as them reads with the app named after the person, "e2e@example.com, through Claude, renamed the market from …"; an entry the app made, in the market's or the organization's History alike, holds `via` with the app's name, and one made in the app itself reads as before
   - "Ana Rivera applied"
   - Both "applied" and an update of the info open to each answer under its question as the form asks it, in the form's order (the essential questions first, then the organizer's own), each read as the Application tab reads it, dates and tiers in words, the table-share question as one answer in the vendor's words, and an answer that reads the same on both sides left out.

   A change the screen has no sentence for yet reads through the deliberate fallback "made a change: <row label>, about <vendor>"; one whose action no row of the table names reads "made a change", never the action's id.
   A row is named by the label the market's own table gives it, which the screen holding the section hands it as `rowLabels`, over the labels of the first page's groups, since the table names the Reading rows too and the groups leave them out.

3. A vendor named in a change is a link to the market's Vendors page with their drawer open (`?vendor=`, [the vendor drawer](vendor-drawer.md)); the dialog closes as the page changes.
4. "Before and after" under a change opens a table of each field it changed, as it was and as it is, and what else it recorded (a count, a date, where it was made), with what the automatic rejections did as a save or an import landed (whether they rejected or returned the application, or how many of the import's rows) shown only when they did something; a phase reads as that market's other screens name it, a status and a role as the screens name them, an essential question's answer as the review card shows it, under the question's label; the table-share answer reads as one row, in the vendor's own words ([an update is kept beside the vendor's answer](../rules/an-update-is-kept-beside-the-vendors-answer.md)), and where a permission row came from as "Built in", "The organization’s default" or "This market"; a reset of the whole table opens to each row it returned, and a copy of the organization's defaults to each row it changed, by its label, as its role and where it came from ("Admin, This market" to "Editor, Built in").
   A deal of many applications ([the review is dealt among chosen reviewers](../rules/the-review-is-dealt-among-chosen-reviewers.md)) opens to one row per vendor, by their address, with their reviewer before and after, "none" for an application first come, first served.
   A verdict given to, changed on or undone on a selection of applications opens to one row per vendor, by their address, as a deal's rows do, with their verdict before and after, and "Needs follow-up (<address>)" naming a follow-up's owner.
   The Field column is one width down the whole list, as wide as the widest name of any table open, a name counted at 12rem at most, the column, its padding and border included, at most a third of the table (a longer name wraps), so Before and After, halves of the rest, line up from one change to the next; a change whose every Before is "none" draws one column instead, "Answer" for an applicant's own answers and "After" for anything else, an arrival's reviewer included; an address wraps where a column is too narrow for it, in the Field column as in the values, never running over the next column (T137 review note 7, T181); every address of the history is drawn by [`EmailAddress.vue`](../../../front-end/src/components/EmailAddress.vue) from [`addressParts.ts`](../../../front-end/src/utils/addressParts.ts)'s parts (an address there never ends on a full stop and holds no colon, so a sentence's full stop, or the colon after a vendor in a list of their reviewers, stays words), so its accessible name keeps it one word ([`an-address-breaks-only-before-its-at.spec.ts`](../../../front-end/e2e/an-address-breaks-only-before-its-at.spec.ts)), and the review's warnings and reviewer lines ([dividing the review](review.md#dividing-the-review)) Manage organization's rows ([its people](organizations.md#b2-invite-an-admin-or-a-member)), the review list's rows and the seat's dialog, its warnings aside, draw theirs with it, as does [`VendorIdentity.vue`](../../../front-end/src/components/VendorIdentity.vue), which names a vendor over their address ([a vendor is called by their chosen name](../rules/a-vendor-is-called-by-their-chosen-name.md#where-it-is-kept), T318); a team of reviewers reads one address a line.
   Each piece of an address is an inline span, and a place it may break is a zero-width space drawn by CSS before the piece with empty alternative text, a plain `content` first for a browser that reads no alternative text, so nothing is added between the pieces, nothing is hidden and a copy of the address is the address; a `<wbr>` or an inline-block piece would each read as a space in Chrome's accessible name.
   Each piece after an address's first starts at the "@" or at a dot, so an address may break before its "@" and before each dot but the ending's.
   The ending (".com", or two parts as ".co.uk": `ac`, `co`, `com`, `edu`, `gov`, `net` or `org` and two letters) is held on one line with the character before it, so neither a line of its own nor a break inside it leaves it alone.
   An address breaks inside a piece only when the piece alone is wider than its line, and a run of hyphens with the character after it is held on one line.
   A name's width is measured from its text in its own font, whatever its column has wrapped it to, and from its box where nothing can measure text, as in a test's DOM; the Field column falls back to 22% of the table where no name has a measured width.
   A value keeps its line breaks, in the table and in what else a change recorded: a price group's prices and each of its conditions, a vendor note's lines, and an Update info answer of several lines with what the vendor wrote under it; runs of spaces still collapse.
5. The box ([`PagedList`](../../../front-end/src/components/PagedList.vue), read through [`useHistoryPages`](../../../front-end/src/utils/useHistoryPages.ts)) is at most `min(28rem, 45dvh)` tall, so a short history is only as tall as it is, and a long one keeps the sections after it close.
   Its bar is hidden, as every scroller's is, and a shade at an edge says more lies beyond it.
   The next 25 arrive beneath the same entries as the end of the list comes into view, with nothing to press: scrolling or tabbing through the entries brings them, a page too short to fill the box leads on to the next, what was read stays put, an open "Before and after" stays open, and focus stays on its control.
   A list's end inside a box still below the dialog's fold is not in view, so it asks nothing until the dialog is scrolled to it, and a scroll past the end of the box carries on to the dialog.
   While a later page comes the list ends in "Loading…", which a screen reader hears.
   A first page that fails says so in its place, "The history could not be loaded." unless the failure says more, with "Try again", which reads it again ([`ReadFailed`](../../../front-end/src/components/ReadFailed.vue)).
   A later page that fails ends the list in what failed, "Older changes could not be loaded." unless the failure says more, and "Try again", which brings it and moves focus to the first control of what landed.
   Until then the end of the list coming back into view asks for nothing, so a failed page waits for the reader.
   A reader already at the end of the rows is shown that line, which lands below them; a reader still above the end keeps their place, and neither has their focus moved.
   There is no count of the entries, since a server page cannot know one cheaply, and no line for the list's end: the bottom shade going away says it.
   Each screen gives `useHistoryPages` its own read, which holds the screen's filters where it has any, and the hook drops a page that answers after something newer was asked for.
   Its `firstPage` callback runs even for such an overtaken first page, since what `MarketHistory` takes from it, the market's vendors and people, holds whatever narrowed the page, and its `nextPage` callback never runs for an overtaken one.
   So a page asked for before a filter changed still tells the filters who they may name, and a vendor typed while the first page was on its way is found once it lands; a vendor's own history, which draws no filter, is the one read whose page names only the vendors its entries hold.
   `firstPages` counts the first pages that landed, and `MarketHistory` keys its entries by it, so a new first page draws them with every "Before and after" closed.
   A change made in the dialog (a person given, changed or taken a role, the market's ownership transferred, a rename, a row of the permission table) reads the first page again, under the filters as they are, so it shows without reopening the dialog.
6. The filters above the list narrow it, and stay set while the dialog is open: "Who" (a field that finds anyone who changed something as an organizer by typing part of their address, "Anyone" first; its list lies over the filters below it, the arrow keys move, Enter takes, Escape closes the list before the dialog, and the words only search, so the list of changes stays narrowed as it was until another is taken), "Kind of change" (the table's groups: Market Setup, Applications, Lifecycle, Vendors, Assignment, Payments, The door, Discord, Public map, People; a seat filled again that takes back the $0 a free set reads under both Assignment and Payments), "Vendor" (a field that finds, by a name or part of an address, the market's vendors who gave a name and every address a loaded change names, each row the name beside the address ([`personChoice.ts`](../../../front-end/src/utils/personChoice.ts)) and at most 50 drawn before "N more, type to narrow"; its list lies over the filters below it and looks the same on every browser, the words narrow as they are typed and stay as typed on leaving unless they are a vendor's whole address or label, when the field names that vendor, one match narrows to that vendor, and choosing a row narrows to them and the field names them; while the words match several it says "2 vendors match. Keep typing, or choose one.", words that match nobody narrow the list to nothing, and an address typed whole that no loaded change names is asked for all the same), and "Changed from" and "Changed to" (when the change was made, calendar days in the reader's timezone, both kept).
   They stay above the box, and in a window about 800px tall or more they stay in sight beside the whole of it; a change of filter starts the list again from its newest entry, at the top of the box.
   The box is drawn only with entries to stand in it, so it goes while a first page is read and the new first page starts it at its top.
   Words in "Vendor" that match nobody ask the server nothing: the list is emptied where it stands.
   The filters stand two to a row, "Vendor" across both, and "Who"'s list is as wide as both columns with the gap between them, so a phone reads an address on one line; where "Who" stands in the second column, in Assignment history, its list keeps its right edge on the field's and runs left over the first.
   "Clear filters" sets them all back; with nothing to show the list says "No change matches these filters.", or "Nothing has changed on this market yet." when unfiltered.

Someone below the row is shown no History section, and the server refuses them the read in the row's words.
Someone who may read it and never opens the section asks nothing of the server.
An archived market's history is still read: reading it is not a change ([an archived market is read-only](../rules/an-archived-market-is-read-only.md)).

## One vendor's history

A vendor's drawer reads the same history narrowed to that vendor on its History tab: the same component given the vendor, so the same sentences, "Before and after" and paging, with no filters, and the vendor named by name alone ([the vendor drawer](vendor-drawer.md)).
The drawer's own vendor is drawn there as text, not as a link, their name in bold (a vendor with no name is drawn by their address, at the usual weight), since the drawer's head names them with their address and a link would lead where the reader already is.
The list has no box of its own there: its entries scroll with the drawer's body, and the next 25 arrive as their end comes into view.
There, on the Vendors page, another vendor a change names opens in the same drawer, as the page's own vendor would, rather than following the link, so one Back still closes the drawer (E38/F13/S01); on any other page, and opened in a new tab, it is the link to Vendors.
The name stays a link there: a plain click is caught on its way down, before the link's own handler, and prevented, which the router's link does not follow, and a click with another button or a modifier key held is left to the link.
A deal of many applications reads there as that vendor's own line, "dealt the application to <address>", and opens to their reviewer alone, before and after (the market's History opens to every vendor's, as step 4 says); in the market's History it reads "chose the reviewers: …", "changed the reviewers: added …, removed …" or "removed every reviewer", and "dealt N open applications among M reviewers", or "dealt the application of <vendor> to <address>" when it moved one, and a removed reviewer's follow-up "dealt the follow-up of <vendor> from <address> to <address>"; a verdict on someone else's share ends ", dealt to <address>", and in a selection's sentence each such vendor is followed by "(dealt to <address>)"; an applicant's own arrival reads "The application of <vendor> was dealt to <address> as it arrived", in their drawer "The application was dealt to <address> as it arrived".
An application an operator's migration found waiting for the deal, dealt by the next deal, reads "The application of <vendor> was dealt to <address>, having waited for the deal" (a follow-up "The follow-up of <vendor> was dealt to <address>, having waited for the deal"), in their drawer "The application was dealt to <address>, having waited for the deal", and several "N open applications and K follow-ups were dealt among M reviewers, having waited for the deal", since some were in nobody's share and a follow-up whose owner left the market in its chosen reviewer's; it reads under Applications in "Kind of change".
A verdict given to, changed on or undone on a selection of applications reads there as that vendor's own line too, "set the application and 49 others to Approved" or "undid their verdicts on the application and 49 others: Approved back to Open", with ", dealt to <address>" when their application was someone else's share, and opens to their verdict alone, before and after; no other vendor of the selection is named there, while the market's History keeps the selection's whole sentence, each vendor named, with its rows as step 4 says.
A Discord check reads there as that vendor's own line, "checked who is in the Discord server: Not found", and opens to their state alone, before and after; a check that left their state as it was names them not, and is not in their list.
A "Give roles" run reads "gave the Discord role “Vendor Nov 2026”" in the drawer of a vendor it gave the role, and "… to the assigned vendors: Not found" in that of a vendor whose state it changed otherwise.
The server narrows it to the changes that name the vendor, so a run of the assignment, which names nobody, is in no vendor's list, and each of a selection, a deal, a Discord check or a "Give roles" run whose applications it can tell apart to the vendor's own part, so it sends none of their other vendors, nor their names ([`?own=`](../../implementation/data/history.md#reading-it)); Manage market's "Vendor" filter reads each whole, as its sentences name every vendor of it.
Someone below the row is shown no History tab, as no History section.

"Assignment history" on the Assignments page reads the same history narrowed to the Assignment kind of change ([J13](placing-by-hand.md#j13-assignment-history)): the same component, in [`AssignmentHistoryDialog.vue`](../../../front-end/src/components/AssignmentHistoryDialog.vue), asking `group=Assignment` on every read, so the same sentences, in the same order, "Before and after" and paging.
The dialog asks for all of it with one prop, `assignment`, the plan's days and the day to open on, since no part of it means anything apart.
It draws no "Kind of change", and that kind does not count as a filter, so "Clear filters" shows only once another filter is set; with nothing filtered and nothing there it says "No assignments have been changed yet."
"Market day" stands first among its filters: "Every market day", then each of the plan's days, opened on the date the Assignments page is showing when the plan holds it, and asking `day=` so a change about another day is left out while allocating tables and the assignment rules, about no one day, stay.
On a phone "Market day" and "Who" each take a row, since "Every market day" does not fit half of that dialog.
It counts as a filter, so "Clear filters" lets it go, and a day with nothing says "No change matches these filters."
The market day leads each entry there, on a line above its sentence, or "Every market day" on a run and on the rules, and the sentence does not say it again; everywhere else the day stays after the sentence, with no such line.
The list has no box of its own there either: the dialog's body is the one scroller, and the filters scroll away with it.
A vendor's name leads to the Vendors page with their drawer open, as in Manage market.

## The rules it obeys

- [What each role may do](../rules/what-each-role-may-do.md): the row "Read the market's history".
- [An archived market is read-only](../rules/an-archived-market-is-read-only.md): it still reads.

Covered by:

- `a-verdict-names-whom-it-was-dealt-to.spec.ts`
- `assignmentHistory.test.ts` for the Assignment history's filters, the paging and the words
- `manageMarketHistory.test.ts` for the filters, the paging and the words
- `marketHistory.test.ts` for the filters, the paging and the words
  Where it checks that a vendor's own history of a selection names no other vendor, kai@ makes the selection, not dana@, whose address ends in ana@'s, which it looks for.
- `people-at-scale-market.spec.ts` for "Who", at a desk and at 390 and 320 wide
- [`the-assignment-history.spec.ts`](../../../front-end/e2e/the-assignment-history.spec.ts)
- [`the-markets-history.spec.ts`](../../../front-end/e2e/the-markets-history.spec.ts)
- `the-vendors-history.spec.ts` for one vendor's
- `theDrawersHistory.test.ts` for the filters, the paging and the words

Its gaps worth a spec are in [walking the flows](../../implementation/testing/walking-the-flows.md#coverage-map).
