---
layer: business
kind: flow
describes:
  - front-end/src/components/VendorDiscordOffer.vue
  - front-end/src/components/VendorDrawer.vue
  - front-end/src/components/VendorNameButton.vue
  - front-end/src/components/VendorPaymentTab.vue
  - front-end/src/utils/vendorDetails.ts
  - front-end/src/utils/vendorDrawer.ts
  - front-end/src/utils/verdicts.ts#verdictLine
sources:
  - brain-dump/2026-10-19#13
  - brain-dump/2026-10-19#14
  - brain-dump/2026-10-19#15
  - brain-dump/2026-10-19#16
  - brain-dump/2026-10-19#25
  - brain-dump/2026-10-19#30
  - E31/F04/S04
  - E34/F04/S01
  - E35/F01
  - E35/F02/S02
  - E36/F02/S03
  - E36/F03/S01
  - E35/F01/S01
  - E35/F01/S02
  - E43/F01/S01
  - E41/F01/S01
  - E41/F01/S02
  - E40/F01/S04
  - E38/F06/S01
  - E38/F07/S02
  - E44/F01/S01
  - E44/F01/S02
  - E46/F01/S05
  - E38/F13/S01
---

# The vendor drawer

**Who:** anyone who can read the market; notes, placing and recording a payment are an Editor's, and a market that is read-only shows them without the controls ([what each role may do](../rules/what-each-role-may-do.md)).
**Where they start:** wherever a vendor appears: a row on the Vendors page ([J11](vendors.md#j11-browse-by-vendor)), a row on the Payments page, which opens it on the Payment tab ([J17](payments.md#j17-read-the-markets-money-and-find-who-owes-and-whose-refund-is-due)), a name on a seat or "View vendor" in the placement dialog ([J7](placing-by-hand.md#j7-swap-two-vendors)), a name on Attendance ([K5](market-day-door.md#k5-watch-attendance)), and a row of the review's All view ([the All view](review.md#the-all-view)).
**Serves:** [Every approved vendor gets a table by the market's rules](../intents/every-approved-vendor-gets-a-table-by-the-markets-rules.md), [Reviewing applications as a team](../intents/reviewing-applications-as-a-team.md) and [The door on market day](../intents/the-door-on-market-day.md).

One drawer opens over the page from the side, the same on every one of those pages ([`VendorDrawer.vue`](../../../front-end/src/components/VendorDrawer.vue)).
On a phone, over a page that fits one, it opens inside the window, 92% of its width, and so do its tabs, Update info and the payment dialogs ([the design language](../../design-system.md#layout), T180).
Its panel is `100dvh` tall, since a phone's browser bar would otherwise cover its foot, with `100vh` declared first for a browser that has no `dvh`.
The open vendor and tab are kept in the address (`?vendor=<email>&vendorTab=assignments`), so a reload or a shared link opens the same drawer ([`vendorDrawer.ts`](../../../front-end/src/utils/vendorDrawer.ts)).
Closed, it stays in the page and is hidden once it has slid out, so nothing of it, its shadow included, is drawn down the window's right edge ([the design language](../../design-system.md#the-primitive-layer)).
For a person who asked their device for reduced motion it does not slide: it opens in place, the page behind dims with no fade, and closed it is hidden at once.

On a seat of the Assignments page and on a row at the door the way in is the vendor's name, a button that opens the drawer and does nothing else ([`VendorNameButton.vue`](../../../front-end/src/components/VendorNameButton.vue)), so the seat's "Change" and the door's check-in stay controls of their own beside it.
Its name line reads as a link at rest, in the link ink and underlined: underlined only under the pointer it read as plain text, and on a phone at the door nothing is pointed at.
The business name, where the screen gives one, and the address under the name stay quiet lines.

**Status:** Works (read from the code as of E35/F01: `the-vendor-drawer.spec.ts`, `a-seat-and-an-entry-open-the-drawer.spec.ts`; the History tab as of E40/F01/S04, `the-vendors-history.spec.ts`; Back as of E38/F13/S01, `back-closes-the-drawer.spec.ts`).

1. Click a vendor where they appear; the drawer opens on its Application tab, or on Payment from the Payments page, and the page behind it holds still and cannot be reached.
2. The head, which stays while everything under it scrolls, a shade at each edge with more beyond it: the vendor's name, their address beneath it when they have a name, and their verdict with who gave it ("Approved by <email>, <date and time>"), or "Added by <email>, …" for a vendor added by hand, read from who added them (`addedBy`), so it stays once their answers arrive by an import or their own save and the Vendors list reads them as an applicant ([J11](vendors.md#j11-browse-by-vendor)).
   A verdict stored before its giver was recorded reads as the verdict alone, such as "Approved" (`verdictLine` in [`verdicts.ts`](../../../front-end/src/utils/verdicts.ts)).
   A vendor's business name stands under their name and before their address, whole, wrapping where the head ends, wherever the drawer opens; a vendor with none, or whose business name an organizer removed, has no such line (T502).
   Attendance's row cuts a long one, so the drawer is where it is read in full ([attendance and the door](../../implementation/modules/attendance-and-door.md#sharp-edges)).
   The head stands outside the box that scrolls, so the top shade starts at the head's foot, on the body's white, rather than on the head's dark ground.
   Opened from the review's All view, the application's status sits under the head, with whose share it is while reviewers are chosen and who holds it open, and Reject, Needs follow-up and Approve beside it while the review is open, under a warning when it is dealt to another reviewer and not in the reader's share ([the All view](review.md#the-all-view)); everywhere else the verdict and its giver only read.
   On an application already approved or rejected those are a change, offered only to someone the row "Change a verdict, or overturn an automatic rejection" lets change one, and a reviewer it refuses reads its sentence in their place (E38/F06/S01).
   The drawer offers verdicts on the server's answers, the verdicts row's, the change row's and `verdictsSettledReason`, never on a list of phases of its own, so it and the review cannot disagree.
3. The vendor's notes, pinned above the tabs and shown on every one: their request ("Request", or "Request handled" once ticked), "Your note", and "From your sheet" for a note an import brought in; a vendor with no notes shows none to someone who may not write them, on a read-only market or under the row "Write vendor notes", so no empty band stands there.
   Until the notes have been read, "Your note" offers no box to someone who may write notes: "Loading…" while they are on their way, and when they could not be read, what went wrong with "Try again"; anyone else sees no notes until then.
   The notes are read again each time the drawer opens from closed.
   A save over a note someone else changed meanwhile to words other than the typed ones is refused, their note shows above the words typed, and "Save note" waits for "Keep my words" or "Use theirs" ([vendor notes](../rules/vendor-notes.md)).
   With words not saved, closing the drawer, Back, the scrim, Escape and a vendor named in History first ask "Your note on <name> is not saved", with "Stay", "Drop it" and, unless a newer note is waiting for a choice, "Save it"; changing tab asks nothing ([vendor notes](../../implementation/modules/vendor-notes.md#leaving-words-not-saved)).
   The drawer hands the notes it holds to the screen that opened it (`writing`, `loadNotes`, `notesUnread`): the review's All view writes its follow-up's note through the words the drawer holds and has the drawer read the notes again once the follow-up's write is answered ([I1](review.md#i1-work-through-the-queue)).
   A note is refused past 10,000 characters after it is trimmed, with its sentence ([what an organization may hold](../rules/what-an-organization-may-hold.md)).
4. Four tabs, moved between with the arrow keys; History is held only for whoever the row "Read the market's history" allows, a row of its own that may be raised above a role that still opens the drawer, and an address asking for it opens on Application for anyone else:
   - **Application:** a table-share request that needs attention; then "Discord" ([`VendorDiscordOffer.vue`](../../../front-end/src/components/VendorDiscordOffer.vue)), when the last "Check Discord" asks something about the vendor ([J20](vendors.md#j20-answer-a-possible-discord-match), [possible matches](../../implementation/modules/discord.md#possible-matches)): how many members look alike, then each offered as a possible match, at most five, "Possible match: <their name> @<username>" with "Confirm…" and "Not them" for whoever may update the vendor's info (the row for an answer a price reads too, where a price group reads the username question), and "And 3 more not shown." past five, or, once their username was updated after the check, "Their username was updated after the last check. Check Discord again to see whether they are in the server."; then "Submission", the vendor's answers to the market's own questions, the essential ones left out ("This market asks no questions of its own." when it asks none).
     An answer an organizer updated reads as updated, with "Updated by <address>, <when>; they wrote <their answer>" under it, and "Their answer changed since your update." once a re-import or their own edit changed what they wrote, or "Their answer now matches your update." where what they wrote now is the update itself.
     "Update info", at the end of the Submission heading for whoever the row "Update a vendor's info" allows, opens a dialog of their answers, each in its question's own control, with Save and Cancel: an answer that differs from what they wrote shows it beside it, with "Use their answer"; below them the essential questions, as the form asks them; those the assignment reads, and the market's own questions a price group reads, are read-only to whoever the row "Update info the assignment or price reads" refuses ([an update is kept beside the vendor's answer](../rules/an-update-is-kept-beside-the-vendors-answer.md)).
     Moving the drawer to another vendor closes Update info and the Discord offer's confirmation, and a save of the last vendor's that lands after it is told to the screen and the answers read again, closing nothing the next vendor has open (T411).
     Escape closes the dialog alone; once it saves, the drawer reads the market's vendors again, which the Vendors list shares, and the review's All view behind it reads its list again.
     Where a Discord check has run on the market, a saved update reads the market again too, since the market read holds what the check now shows of the vendor, "Check again" once their username changed ([possible matches](../../implementation/modules/discord.md#possible-matches)).
   - **Assignments:** one card per market date: where they sit, with "Change assignment", or why they were not placed ([J12](vendors.md#j12-find-out-why-a-vendor-was-not-placed)); a placement that overrides their answers or that the plan no longer holds says so.
     Where the market prices its tables, an assigned date says what the table costs that day, "Gold, full table, $35.00", or with the vendor's price group where the card has groups, "Gold, full table, Example College student + club member, $12.00" ([a price follows the table](../rules/a-price-follows-the-table.md)).
     The group is the Pricing card's row that set the price, as the tables read serves it for each occupant: a group's name, "Everyone else" for a vendor in none of them, and no group on a card without groups; an unpriced seat has no price line.
     "Change assignment" opens the Assignments page showing only that vendor's table on that date: it sets the date and searches for their whole address, which matches that vendor alone, rather than naming the vendor, which would open the drawer again over the table it was meant to show.
     The drawer hands a card no such link for someone the row "Allocate tables, change the assignment rules, and assign, swap or free seats" refuses, so "Change assignment" stands only where a seat can be changed.
   - **Payment:** what they owe and what they paid ([payments](../../implementation/data/payments.md)), for the organizers alone (Q20.2).
     The totals, "Table-days" and "Payments" each stand in a card of their own, and inside them each table-day and each payment in a box of its own, even when it is the only one, so its "..." menu sits with it rather than loose beside the heading (Daniel's release walk, T467).
     Each card is flat, a 1px edge and no shadow, as [a card that informs](../../design-system.md#elevation) is ([`VendorPaymentTab.vue`](../../../front-end/src/components/VendorPaymentTab.vue)).
     A date, a table-day's or the day a payment was paid, moves to a line of its own whole and, where even that line is too narrow, breaks only after its weekday, so "November 17, 2026" never parts; a box too narrow for its words beside its amount and "..." puts the two under the words, at its end, by the box's own room rather than the window's (as on a phone), so the words never run past their column; beside the words or under them, the amount and "..." share one midline.
     In a box the words keep 13rem, room for a whole date such as "Wednesday, September 30, 2099", or their widest unbroken run where that is wider, before the amount and "..." go under them.
     A time, "Oct 30, 2026 at 3:27 PM", and the day a table was freed each stay on one line, since "PM" alone on a line reads as a stray word.
     The amount and "..." are centred on each other since the "..." is 44px tall at 640px and under, 24px above, and its dots would stand well below an amount set at its top; the menu there is a flex box (`.payment-end > .row-menu`), so no line's descent under its button lowers that midline.
     Both totals head it, "Owed" and "Paid", with how the two compare, since they are what an organizer opens the tab to read: "Owes $27.00", "Paid in full", "Paid $15.00 more than owed" (the case where a refund is to be issued by hand), or "Nothing owed"; on a market with no prices a payment by someone owing nothing reads what was paid, "Paid $35.00", since they owe nothing to pay more than, while an amount owed set by hand there reads as anywhere, and a refund beyond what was paid reads as owed back, "Owes $15.00".
     Then a line per table-day, its date, table, tier and size, and what is owed for it: the price of the seat they hold that day, following the seat when it moves; a market with no prices reads "No price".
     A day whose table was freed keeps its line, still owed, and says so beside the seat it prices: "North Wing 1, Gold, full table - table freed Oct 30, 2026", so every number says where it came from; freeing a table changes neither amount by itself (Daniel, T92 Q26).
     Then each payment, the last recorded first: its amount, e-transfer or cash, the day it was paid, its note, and who recorded it and when.
     "Record payment", at the end of the Payments heading for whoever the row "Record a payment" allows, opens a dialog of the amount (reading as currency once left, "$35.00", and the plain number while focused, "35.00", as [every amount field](../rules/an-amount-reads-to-the-cent.md#an-amount-field) does), e-transfer or cash, the day paid (today to begin with) and an optional note; once recorded, the tab reads the account the server answers.
     For whoever the row "Change the amount owed" allows, each line has a "..." menu: "Change the amount owed" opens a dialog that says the change before "Set amount owed" ("Friday, May 8, 2099 will owe $0.00 instead of $15.00."), $0 waiving it; a line set by hand shows the calculated price struck beside it, "Set by <address>, <when>", or "Removed when the table was freed, by <address>, <when>" for the $0 a free's deduction set, which seating the day again takes back, the day then owing the amount an Admin had set by hand before the free, or else the calculated price, and its menu adds "Use the calculated price", confirmed first.
     For whoever the row "Adjust the amount paid" allows, "Record refund" sits beside "Record payment", for money given back ("-$15.00", "Refund by e-transfer, given …"), and each entry has a "..." menu: "Edit" opens the same dialog filled in, and "Remove", confirmed first, takes it out of what they paid and leaves it listed, struck; an edited or removed entry keeps "Recorded by …", with "Edited by …" or "Removed by …" under it ([payments](../../implementation/data/payments.md)).
     The two buttons stand at the end of the heading, as "Update info" stands at the end of the Submission's; a card too narrow for the heading with the buttons beside it puts them under the heading, still at its end, in one row where the card has room for both.
     A removed entry has no menu, and for whoever sees the menus an empty box as wide as one keeps its amount in line with the other entries'.
   - **History:** everything [the market's history](reading-the-markets-history.md) holds about them, newest first, scrolling with the drawer's body, the next 25 arriving as the end of the list comes into view: applying and editing their application, being added by hand, verdicts and follow-ups, the application dealt to a reviewer, notes, tables assigned, moved, swapped and freed ([J13](placing-by-hand.md#j13-assignment-history)), check-ins, their info updated, a Discord member said not to be them, and their payments, refunds and amounts owed changed.
     Each entry reads as in Manage market's History section, opening to its before and after; the vendor reads by name alone, as text, since the head shows their address, and any other vendor an entry names links to their own drawer, by name and address: on the Vendors page it opens in this drawer, a change of vendor that adds no step to Back, and on any other page it leads to Vendors.
     A run of the assignment names nobody, so it is not in a vendor's list.
     There are no filters: it is already one vendor's.
5. Close with "×", on the name's first line, as a dialog's close is on its title's ([dialogs](../../implementation/conventions/dialogs.md)), Escape, a click outside it, or Back (a phone's back gesture, the browser's button); the address loses the vendor and the page stays as it was, its filter and scroll included.
   Opening the drawer is a step of the browser's history and closing it takes that step back, so Back after closing goes to the page before, however the drawer was closed; changing its tab or vendor is no step, so one Back closes it.
   A close steps back only when the entry before is this page without the drawer, compared as path and query rather than as text, since the browser may spell an address otherwise than the router (`%20` for `+`); otherwise it replaces the address.
   While that step back is still on its way a second close does nothing: the browser answers it later, and until then the entry is still the drawer's, so a second step would leave the page.
   A reload keeps the entry it reloaded, so the drawer closes as it would have before the reload.
   A drawer reached by a link or a reload closes onto the page too, never out of the site ([every market page has an address](../../implementation/conventions/every-market-page-has-an-address.md#a-pages-own-state-is-replaced-the-drawers-opening-is-pushed)).
   The drawer opens with focus on "×", and takes it there again when it shows another vendor in place, such as one its History tab names; closing gives focus back to what opened it, a row, a name or a button ([dialogs](../../implementation/conventions/dialogs.md)).
   A control that goes with what it did, as a payment entry's "..." menu does once the entry is removed, leaves focus inside the drawer: on the next control after where it stood that is not destructive, else on the nearest such control before it, and on "×" when there is none.
   A screen reader meets it as a dialog named by its title, the vendor's name or else their address, a second-level heading over the third-level headings of its notes and tabs.

On Attendance, opening the drawer never checks anyone in, and a first note added there appears under the vendor's row.
A market's vendors are read once, for the Vendors list and the drawer alike (`useVendorDetails` in [`front-end/src/utils/vendorDetails.ts`](../../../front-end/src/utils/vendorDetails.ts)): every application, decided or not, with its seats, reasons and overrides, since the drawer opens on an applicant still in review; a placement changed on the Assignments page reads them again.
It is one keyed read (`useServerRead`), so a move to another market drops what was held at once, and an answer for the market left, or one a newer read overtook, never lands.
The read waits until asked (`lazy`, true by default), as the drawer asks on opening, while Vendors and Payments, which list the vendors, read on arriving at each market.
A re-read that fails keeps the vendors as last read, and says they could not be updated rather than that they were not loaded.
Whether a vendor needs a table is the server's to say, on the tables read, which serves every applicant (`needs_a_table` in [`api/markets.py`](../../../back-end/api/markets.py)): the run's own and every approved vendor outside it, so a vendor added by hand, out of the run and unassigned until seated, is one.
The dates a vendor could have had (`reachableDateCount`) are those their own answers reach within the market's ceiling, every market day for a vendor added by hand, and never fewer than the dates they hold, since a hand placement can give more than they asked for and the list must not read "3 of 2".
Each row carries the served review state and origin (`review.state`, `origin`), which the list's "Rejected only", its "Added" and the dates within reach read, beside the stored status, whose label the row shows.
The applications stand on their own read, so a refused applications read fails the whole read, while the two reads of where vendors sit fail together and alone: when the server cannot say where vendors sit, the drawer still shows the answers, says why in red on every tab, as the Vendors page says its own read failed (a refusal's own sentence, or which kind of failure it was), and offers no date cards, and the Vendors list says nothing of who is placed ([J11](vendors.md#j11-browse-by-vendor)); every vendor keeps their name, read from their application (T123).
Where the tables read names a vendor too, its name wins (`vendorNames`).
Covered by:

- `a-closed-side-panel-draws-nothing.spec.ts`, closed, on a browser that draws classic scroll bars, and opening and closing with reduced motion on and off
- `a-note-names-what-it-was-edited-from.spec.ts`
- `a-note-not-saved-is-asked-about.spec.ts`
- `a-seat-and-an-entry-open-the-drawer.spec.ts`
- `a-stored-assignment-reads-with-an-answer-missing.spec.ts`
- `back-closes-the-drawer.spec.ts`
- `change-placement-shows-the-table.spec.ts`
- `changing-a-verdict-is-its-own-row.spec.ts`
- `changing-owed-and-paid.spec.ts`
- `possible-discord-matches.spec.ts`
- `the-all-view.spec.ts`
- `the-door-names-a-vendors-business.spec.ts`, the business name in the head
- `the-door-on-a-phone.spec.ts`, on a phone
- `the-drawer-reads-the-application-when-the-tables-cannot.spec.ts`
- `the-market-on-a-phone.spec.ts`, on a phone and at a desk
- `the-payment-tab.spec.ts`
- `the-vendor-drawer.spec.ts`, from the Vendors page and the review
- `the-vendors-history.spec.ts`
- `updating-answers-the-assignment-reads.spec.ts`
- `updating-vendor-info.spec.ts`
- `vendor-notes.spec.ts`
- `vendors.spec.ts` ("while the vendor drawer is open, nothing behind it can be tabbed to")

## The rules it obeys

- [A seat only for an applicant](../rules/a-seat-only-for-an-applicant.md): a seat held by someone not approved is marked here too.
- [Adding a vendor who never applied](../rules/adding-a-vendor-who-never-applied.md): who added them, in place of a verdict.
- [Verdicts settle on entering assignment](../rules/verdicts-settle-on-entering-assignment.md): the All view's verdicts leave the drawer when the review closes.
- [An archived market is read-only](../rules/an-archived-market-is-read-only.md).
- [A vendor is called by their chosen name](../rules/a-vendor-is-called-by-their-chosen-name.md#why): the head keeps their address under their name, since two vendors can share a name and the address is what ties the panel to a check-in, an export's row and an application.
- [Vendor notes](../rules/vendor-notes.md): the request, the note and the sheet's line, each under its own label.
- [An update is kept beside the vendor's answer](../rules/an-update-is-kept-beside-the-vendors-answer.md): "Update info", and what an updated answer says.

Its gaps worth a spec are in [walking the flows](../../implementation/testing/walking-the-flows.md#coverage-map).
