---
layer: business
kind: flow
describes:
  - front-end/src/components/elements/ElementOrgSelect.vue
  - front-end/src/views/NewMarketOverlay.vue
sources:
  - E24/F03
  - E26/F08
  - E31/F03/S01
  - bug/42
  - bug/46
---

# Creating a market

**Who:** an organizer in at least one approved organization; whoever creates a market is its owner.
**Where they start:** the Markets list's "New market", which opens the create-market dialog, [`NewMarketOverlay.vue`](../../../front-end/src/views/NewMarketOverlay.vue).
**Serves:** [Vendors come in from the organizer's own Google Form](../intents/vendors-come-in-from-the-organizers-own-google-form.md) and [Vendors apply on the market's own page](../intents/vendors-apply-on-the-markets-own-page.md).

The dialog asks three things, and "Create market" stays disabled until all three are answered: **Organization**, **Market name**, and **How will vendors apply?**, which starts with nothing chosen.
The answer to the third puts the market on its path from its first screen ([intake mode decides how vendors arrive](../rules/intake-mode-decides-how-vendors-arrive.md)):

- "On this market's own page": "Plan the market and write its application form here; vendors apply on its page." It lands on Market Setup.
- "On my own Google Form": "You import its responses. Upload them now, and we'll set up the plan and the form from them." It lands on the upload step of the start from a Google Form ([G3](starting-from-a-google-form.md#g3-upload-and-the-year-question)).

The question once opened on "Start from scratch", which set nothing, so a new organizer was left on the CSV path, the server's default for a market with no mode ([intake mode decides how vendors arrive](../rules/intake-mode-decides-how-vendors-arrive.md#why)), without having chosen it (E31/F03/S01).
The answer stays changeable on Market Setup while the market is a draft ([E5](planning.md#e5-how-vendors-apply)).
The dialog sends these three answers and the day, and nothing else: everything else about the market starts empty, or at what its organization sets, and is set on the market's own screens ([a new market](../../implementation/data/market-document.md#a-new-market)).

## D1. Create a market from scratch

**Status:** Works (walked live; the path question read from the code as of E31/F03/S01 and `where-a-form-starts.spec.ts`).
**Task:** "Start a new market called Winter Market 2026."

1. `/markets`, "New market", drawn only when one of the reader's organizations is approved ([D7](#d7-no-approved-organization)).
2. The dialog "Create new market" asks for **Organization**, **Market name** and **How will vendors apply?**.
3. Enter a name, choose "On this market's own page", and choose "Create market" (Enter also submits).
4. Expect `/markets/<id>/setup` in Draft, with the market bar (Market Setup, Application Form, Applications, Assignment, Attendance, Tools, Stats) and the phase rail.

An empty name, or no answer to how vendors apply, keeps "Create market" disabled.
An organization holds at most 50 markets, so the 51st is refused under the name, "<organization> holds 50 markets, the most an organization may hold. Delete a market it no longer needs to make room." ([what an organization may hold](../rules/what-an-organization-may-hold.md)).
While the market is being created nothing closes the dialog and "Create market" is disabled, so a second press makes no second market; a refusal stands under the name until a field changes, and the next opening starts without it (T411).
On the Google Form path the same dialog ends on the upload step instead; "Cancel" there leaves a Google Form draft on Market Setup to plan by hand, and its form tab reads "Questions" ([P1](the-google-form-path.md#p1-csv-intake-form-built-by-hand)).
Covered by:

- `dialog-idiom.spec.ts`
- `market-owner.spec.ts`
- `new-market-org.spec.ts`
- `newMarketSendsWhatIsChosen.test.ts` (what it sends, one market for two presses, its closes refused while it creates, and a refusal gone on a change and on the next opening)
- `where-a-form-starts.spec.ts`

## D2. Create a market that starts from a Google Form

**Status:** Works (re-walked live on 2026-10-03, as P2; the choice's wording read from the code as of E31/F03/S01).
As D1, choosing "On my own Google Form"; lands on `/markets/<id>/start-from-csv` (flow [G](starting-from-a-google-form.md)).
Covered by:

- `where-a-form-starts.spec.ts`

## D3. Choose among several organizations

**Status:** Works (walked live).
With more than one approved organization the Organization field is a dropdown starting on "Select organization", and "Create market" stays disabled until one is chosen; with exactly one it is plain text.
[`ElementOrgSelect.vue`](../../../front-end/src/components/elements/ElementOrgSelect.vue) chooses that one for the organizer and names it, since a dropdown offering one option looks like a decision, is not one, and would still have to be operated before the dialog submits (E20/F01/S01).
It lists only the approved organizations ([only an approved organization creates markets](../rules/only-an-approved-organization-creates-markets.md)), so an unapproved one beside an approved one is not offered, and a person with one of each sees the plain text of the approved one.
"Organization" names the dropdown by `aria-labelledby` and is no `label`, since with one organization there is no control for a label to point to (T263).
Covered by:

- `dialog-idiom.spec.ts` ("with exactly one organization")
- `new-market-org.spec.ts`
- `newMarketNamesItsOrganization.test.ts`: every `label[for]` in the dialog points at an element, with one organization and with several

## D4. Create a market with no organization yet

**Status:** Works (walked live).
With none, the dialog says "No organizations available. Create an organization" and keeps "Create market" disabled.
The link goes to `/organizations` (the dialog and anything typed in it are lost); after creating an organization there, start again from "New market".
With organizations of which none is approved, it says "Only approved organizations create markets." in its place, with no link.
The Markets list says the same: create the organization under Organizations first (bug 42), and ask Conventioner to approve it ([D7](#d7-no-approved-organization)).
Covered by:

- `new-market-org.spec.ts` (the zero-organization user)

## D5. A name that is already someone's address

**Status:** Works (walked live): "Another market already uses the web address /pier-draft-market. Choose a name that is different in more than accents or punctuation."
The name becomes the public URL slug, so a name whose slug is taken is refused, look-alikes included ("Cafe Market" beside "Café Market"); see [the slug](../../implementation/data/market-document.md#the-slug).
The dialog says the server's sentence as it is: it once rewrote any refusal mentioning "market already" into "A market with this name already exists", which is false of a look-alike, a different name on the same address (E21/F03/S03).
Covered by:

- `public-address.spec.ts`

## D6. A name of at most 100 characters, on one line

**Status:** Works (T273; walked on a worktree stack).
"Market name" takes at most 100 characters: typing past them adds nothing.
The server holds the same rule whatever a client sends, counting the name without the spaces at its ends, and answers in the dialog under the name: "A market's name can be at most 100 characters.", "A market's name must be on one line." for a line break, a tab, any other control character or a Unicode line or paragraph separator, and "A market needs a name." for a blank one.
The name is stored as typed.
The rule is asked before the address rule (D5); a market named before it, longer or on two lines, still opens and lists, its card ending the name in an ellipsis.
Covered by:

- `a-market-name-fits-one-line.spec.ts`

Its gaps worth a spec are in [walking the flows](../../implementation/testing/walking-the-flows.md#coverage-map).

## D7. No approved organization

**Status:** Works (T832; walked on a worktree stack at 1440 and 390).
An account none of whose organizations is approved, or that has no organization at all, cannot create a market, so the Markets list draws no "New market" in its header.
In its place the list's opening lines say "Only approved organizations create markets." (`markets-only-approved`), and nothing after it: the "You have not set up a market yet" paragraph is not shown then, since its instruction to create an organization first would lead nowhere.
The markets the account already has are listed as always, above that line, and an account that once had a market and has none now still reads "No markets found" in the list's place.
While the organizations are still being read, or when that read failed, "New market" is drawn as before, since the server's refusal ("Only approved organizations create markets.", said under the name in the dialog like every refusal) says the same sentence.
An organization's card says whether it is approved ([B1](organizations.md#b1-create-an-organization)), and its History says each approval and revocation, one given as a site admin creates it included ([B7](organizations.md#b7-read-the-organizations-history)).
Covered by:

- [`marketsOnlyApproved.test.ts`](../../../front-end/src/__tests__/marketsOnlyApproved.test.ts) for the line, the missing button, the unapproved beside the approved, the read still out or failed, and the dialog's choice of only the approved
