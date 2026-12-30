---
layer: business
kind: flow
describes:
  - back-end/api/payments.py#market_payments
  - back-end/payments.py#market_summary
  - front-end/e2e/exporting-a-payment-reminder.spec.ts
  - front-end/src/utils/paymentsPage.ts
  - front-end/src/views/PaymentsView.vue
sources:
  - E44/F02/S01
---

# Payments

**Who:** anyone who can read the market, a Viewer included; the page changes nothing itself, and recording or changing a payment is done in the vendor's drawer, on the rows that allow it ([what each role may do](../rules/what-each-role-may-do.md)).
**Where they start:** the Payments page, the Assignment tab's fourth page, beside Settings, Assignments and Vendors ([the market frame](../../implementation/modules/market-frame.md)), at `/markets/<id>/payments` ([every market page has an address](../../implementation/conventions/every-market-page-has-an-address.md)).
**Serves:** [Every approved vendor gets a table by the market's rules](../intents/every-approved-vendor-gets-a-table-by-the-markets-rules.md).

The Payments page ([`PaymentsView.vue`](../../../front-end/src/views/PaymentsView.vue)) is the market's money at a glance, who has yet to pay, and whose refund is to be issued (Daniel, T92 Q16, Q26).
Money lives here and in [the vendor drawer](vendor-drawer.md)'s Payment tab only; the Vendors page shows none of it (Q17).
The server counts all of it in one answer (`GET /markets/<id>/payments`, `market_payments` in [`back-end/api/payments.py`](../../../back-end/api/payments.py)), each vendor's account read as their Payment tab reads it ([payments, and what a vendor owes](../../implementation/data/payments.md)), so the page and the tab never disagree; [`market_summary` in `back-end/payments.py`](../../../back-end/payments.py) adds them up, and [`paymentsPage.ts`](../../../front-end/src/utils/paymentsPage.ts) keeps the list's filter, search and sort.

## J17. Read the market's money, and find who owes and whose refund is due

**Status:** Works (read from the code as of E44/F02/S01: `the-payments-page.spec.ts`).

1. "The market's money" heads the page with four figures: Owed, the sum of every table-day line, a freed table's kept line included; Paid, the sum of every payment and refund still standing; Still owed, what the vendors who have not paid in full owe between them; and Paid more than owed, what vendors paid beyond what they owe, the refunds to issue.
2. "By tier" and "By date" give the same four figures per tier, in the market's order, and per market day.
   A payment is a vendor's, not a day's, so what each vendor paid is shared across their table-days by what each owes (evenly where they owe nothing), to the cent; what a vendor holding no table paid stands on a row of its own, "No table".
   Each breakdown adds up to the four figures, and the page says how a payment is shared under them.
   The four figures and both breakdowns are drawn as the server counted them, never summed on the page from the rows.
   The two stand side by side where each has 34rem, room for a date and its four headings on one line, and one under the other where they have not: side by side at the 1000px floor, their headings wrapped onto two lines.
3. "Vendors" lists every vendor with a table-day line or a payment, a vendor whose table was freed included, by name with their address beneath: Owed, Paid, and the Difference in the Payment tab's words, "Owes $35.00", "Paid in full", "Paid $7.50 more than owed" or "Nothing owed".
   The list is drawn once the vendors' names are read, saying "Loading vendors…" until then, so it is drawn in its order by name and never re-sorts under the reader; the figures above it do not wait, since none reads a name (T284).
   A failed read of the names leaves it drawn by address.
   The payments and the names are each one keyed read ([`useServerRead`](../../../front-end/src/utils/useServerRead.ts)): moved to another market, the page says "Loading payments…" at once and waits for that market's names, and an answer for the market left never lands on this one (T421).
   A failed read of the payments says "The payments could not be loaded." in the list's place, unless the failure says more.
   A failed re-read says it too, and while the next re-read is out the list is drawn again without the sentence.
   The page asks who is signed in on arriving at each market and on the frame's "Try again", and while nobody is it reads neither the payments nor the names.
   "Try again" reads the payments and the names again, unless it finds the sign-in changed: someone signed in since starts both reads by that change, and with nobody signed in any more neither is read.
   The Vendor column takes the spare width, so Owed, Paid and the Difference stand together at the right, not spread across a wide window: at 1440px Paid and the Difference stood 500px apart.
4. "Owes", "Paid in full" and "Paid more than owed" each narrow the list to the vendors in that state, with how many there are; "Paid in full" is every vendor who is square and owed something, so a vendor who owes nothing and paid nothing, "Nothing owed", is in none of the three, and is listed only unfiltered; pressed again, a filter is cleared.
   The states are the server's, served with each vendor and never worked out on the page, the ones the export's "Payment" filter reads ([J15](vendors.md#j15-export-the-vendors-to-a-csv)), so the page's "Owes" and an export of "Owes" agree on which applicants owe.
   The page lists whoever holds a line or a payment and the file lists applications, so only a vendor who applied can be in both.
   "Search vendors" finds a vendor by name or address within it, a name being the one they chose or the one on their identification, and "N of M vendors shown" counts what is left.
5. Each column's heading sorts the list by it, pressed again the other way: the vendor A to Z to begin with, an amount largest first; the Difference sorts who owes most first, and paid more than owed last.
   On a phone the headings give way to a "Sort by" list of the same four columns, with a button beside it that says "Ascending" or "Descending" and turns the order.
6. The filter, the search and the sort are in the address (`show`, `search`, `sort` and `order`), so a reload or a shared link shows the same list.
7. A row opens the vendor's drawer on its Payment tab, the filter kept under it; a payment recorded or an amount changed there is read on the page again at once, also when its answer comes after the drawer moved to another vendor or was closed (T421).
   The vendor's name or address is the row's one keyboard stop, a button as wide as its words, so its focus border hugs them in the wide Vendor column; a click anywhere on the row opens the drawer too.
8. The table draws 50 rows, with "Showing 50 of 120" above them while the cap leaves rows off and "Show 50 more" below, which hands the focus to the first new row ([a list frame](../../design-system.md#the-primitive-layer)).
   The toolbar's line counts the rest, so the frame says nothing once every row is drawn, and the four figures, their breakdowns and each filter's count count every vendor, not the rows on screen.
   A filter, new words or a new sort go back to 50, since a new sort's first rows are the point of it, and a payment recorded in the drawer, with the read again it brings, holds the place.
   A link to a vendor past the cap opens their drawer and leaves the list as it was, so their row is not drawn behind it.

The page fits a phone, so who still owes is read at the door on market day (T180): each table's row reads as a block there, every value beside its column's heading, and the drawer opens inside the window ([the design language](../../design-system.md#layout)).

A market that sets no prices says "Pricing is off for this market, so nobody owes anything for a table." with a link to Market Setup, whose Pricing card sets them ([a price follows the table](../rules/a-price-follows-the-table.md)); its vendors are still listed, with what they owe and what they paid.
There a table owes nothing but an amount someone set by hand, so the reading follows each vendor's account, not the market (T153 review findings 8, 10 and 14):

- a vendor owing nothing is in no payment state, and a payment of theirs is never "more than owed": its Difference reads what was paid, "Paid $35.00", untoned, as their Payment tab does;
- a vendor owing an amount set by hand reads, tones and filters as on a priced market: "Owes $10.00", or "Paid $15.00 more than owed", a refund to issue;
- a vendor owing nothing who was refunded beyond what they paid (a $10 payment and a $25 refund) owes the difference back to the market, so reads, tones and filters as owing: "Owes $15.00".

Where nobody owes, which the server says (`offersPaymentStates`), the page shows no figures, since nothing is owed to compare what was paid with, and offers no filter, since whoever paid would all be "Paid more than owed" and the refunds filter would be everyone (Daniel, T153 review finding 3), and a filter in the address narrows nothing; the search and the sort stay.
Where the figures are drawn and someone who owes nothing on a market without prices has paid, a line under them says that "Paid" includes it, never as paid more than owed.
Where someone owes, by an amount set by hand or a refund beyond what they paid, the note says "Pricing is off for this market, so a vendor owes only an amount set by hand on their Payment tab, or a refund beyond what they paid." and the three filters are offered, each listing the vendors in that state.
"The market's money" is drawn there too, summed by the same rule as the rows (T153 review finding 12): what a vendor owing nothing paid counts toward Paid, in the totals and each tier's and date's share, but never toward Paid more than owed.
So Paid less Owed need not equal Paid more than owed less Still owed there; where some vendor owing nothing paid, a caption under the figures says "\"Paid\" includes what vendors who owe nothing paid; only a vendor who owes can pay more than owed.", and where every vendor who paid owes, it is not drawn (finding 15).
The vendor export does the same: its "Payment" filter is offered only where the page's are, the server ignores one sent where nobody owes, and applies it by the same state where someone does ([J15, export the vendors](vendors.md#j15-export-the-vendors-to-a-csv)).
Before a run, with nobody seated and nothing paid, the page says nothing is assigned yet, as the Vendors page does.

What a vendor owes for a day and what they paid are changed in the drawer ([payments, and what a vendor owes](../../implementation/data/payments.md)), and the page reads each change:

- A run that leaves a vendor without a table on a day whose amount an Admin set drops that amount with the day (Daniel's choice, T335), so the page never counts an amount no line shows, and the market's history says so, naming the amount and who set it; seated that day again, the vendor owes the new seat's price.
- Two Admins changing one payment at once land the first change, and the second is refused, saying the payment changed, or was removed, while it was being saved, with the vendor's payments as they now read shown behind the dialog; a removal meeting another change is refused the same way, its confirmation kept open.

Covered by:

- `back-end/tests/test_a_payment_entry_holds_what_it_read.py` (an edit or a removal meeting another change refused, and two edits at once on a real MongoDB landing one)
- `back-end/tests/test_an_owed_day_has_one_state.py` (an Admin's $0 dropped with the day a run drops, its history entry, and the day seated again owing the new seat's price)
- `back-end/tests/test_the_payments_page.py` (the sums, the sharing by tier and by date, a refund beyond what was paid owed back, each vendor's served state as their tab's, `offersPaymentStates`, and who may read it)
- [`exporting-a-payment-reminder.spec.ts`](../../../front-end/e2e/exporting-a-payment-reminder.spec.ts) (the page's "Owes" against the export's)
- `front-end/src/__tests__/paymentsPage.test.ts` (the filters, the sort, the search and when the caption is drawn, each read off the served values)
- `front-end/src/__tests__/thePaymentsPageAtScale.test.ts` (the cap, what folds back and what holds, and every figure counting all 120)
- `lists-at-scale.spec.ts` (120 vendors who paid, at 1280 and 390, and, with the names read held, the list waiting for them and row 50 keeping the focus after "Show 50 more")
- `the-market-on-a-phone.spec.ts` (the page, its tables' headings and cells as a screen reader reads them, and the drawer of a vendor who owes, on a phone and at a desk)
- `the-payments-page.spec.ts` (the totals against the sum of the vendors' Payment tabs, each filter and a reload, a vendor freed with the seat taken off what they owe in no filter, the sort in the address, a Viewer, a market with no prices and no filter, its payments reading "Paid $35.00" on the page and the Payment tab and its export offering no payment filter, then an amount set by hand reading "Paid $15.00 more than owed" with the filters back on the page and the export, and the market's money drawn with Paid more than owed $15.00 alone and the caption, which goes once every vendor who paid owes)

Its gaps worth a spec are in [walking the flows](../../implementation/testing/walking-the-flows.md#coverage-map).
