---
layer: business
kind: flow
describes:
  - front-end/src/components/application/ApplicationFormFields.vue
  - front-end/src/components/vendorPage/VendorApplication.vue
  - front-end/src/components/vendorPage/VendorApplicationForm.vue
  - front-end/src/components/vendorPage/VendorSignIn.vue
  - front-end/src/components/vendorPage/VendorStatus.vue
  - front-end/src/stores/application.ts
  - front-end/src/utils/applicantApi.ts
  - front-end/src/utils/vendorPage.ts
  - front-end/src/views/MarketPublicView.vue
  - front-end/src/views/VendorPage.vue
sources:
  - E26/F07
  - E32/F03/S01
  - E32/F03/S02
  - E36/F05
  - bug/6
  - bug/20
  - bug/21
  - bug/36
  - E06/F01/S01
---

# Applying online

**Who:** a vendor, with no account; they sign in to one market with a code sent to their email.
**Where they start:** the market page, `/<market-slug>`, whose application call leads to the vendor page, or the vendor page itself, `/<market-slug>/vendor`; the organizer shares each from the rail, "Market page" and "Vendor page" ([H1](taking-applications.md#h1-open-applications)).
The vendor page is the one page a vendor uses at the market ([ADR 0022](../../adr/0022-the-vendor-page-is-signed-in.md)), and the market page is the market's own address for anyone ([ADR 0039](../../adr/0039-a-markets-address-is-its-public-page.md)).
**Serves:** [Vendors apply on the market's own page](../intents/vendors-apply-on-the-markets-own-page.md) and [Results go out once, and settle the allocation](../intents/results-go-out-once-and-settle-the-allocation.md).

A market has these pages only after Draft (`hasVendorPage` in [`vendorPage.ts`](../../../front-end/src/utils/vendorPage.ts)): one whose vendors apply on its own page ("Vendors apply on this market's page", chosen in Draft) in every later phase, and a Google Form market once its results are published or it has reached its market days ([H3e](#h3e-a-google-form-markets-public-pages)).
Applying and changing answers are open only at the first kind, and only while applications are open ([intake mode decides how vendors arrive](../rules/intake-mode-decides-how-vendors-arrive.md)).
A vendor signs in before anything about them is known, and the first valid save creates their application ([a vendor signs in before they have applied](../rules/a-vendor-signs-in-before-applying.md)).

`hasVendorPage` states the server's gate, `vendor_page_market_by_slug`, for the organizer's screens.
The rail offers the two addresses (`sharesVendorPage`) while the market has the pages, and once it is archived only for a market that ran, whose vendor page is then the record of where its vendors sat.
The public map opens only once vendors have been told, so the organizer's map card asks `vendorsWereTold`, the server's `results_are_out`: results published, or the market has reached its market days, which covers a Google Form market that was live before it could publish.
Before anyone signs in, the vendor page's read (`fetchVendorPage`) also says `ended`, archived after it ran; `rememberUntil`, the date "Remember me" would end, `null` once the market's last date has passed; and `mapOpen`, whether the public map's read would answer now.
It says `look` too, the organization's colour and logo or null ([a market serves it](../../implementation/data/organization-document.md#a-market-serves-it)).
What a signed-in vendor is shown in each state of the market is decided in `vendorPage.ts`: the application's section by `applicationSection` (apply, edit, read-only answers, closed, or none at a Google Form market) and the door's by `checkInSection` ([the door](market-day-door.md)).

The market page ([`MarketPublicView.vue`](../../../front-end/src/views/MarketPublicView.vue)) makes the vendor page's read itself and keeps the answer in the view, not in the store, which it asks only whether this tab is signed in for the market.
The app's one `RouterView` is unkeyed (ADR 0036 rejected keying it), so a move in the app from one market's page to another's keeps the market page: it takes back what it told the bar, forgets the first market and reads the second afresh, dropping a read that answers for the first, and a move off the page reads nothing.

Both pages draw their head through [`BandedPage`](../../../front-end/src/components/BandedPage.vue), so that a vendor meets the organizer's look before anything else ([an organization's colour](../../design-system.md#an-organizations-colour)).
With a colour or a logo, a band holds the logo where there is one, the market's name, the organization's name and, on the market page, the dates.
The vendor page's band is lower, and its dates, its link to the map and who is signed in stand under it.
With a colour the page under the band takes the pale ground and its content stands on one white card; a logo alone brings neither.
With neither colour nor logo both pages name no organization.
A page that is first loading, failed or not found has no band.
The vendor page keeps its head, the market's name and dates, in the band where the look draws one, while it reads the vendor's answers after they sign in on it.
The market page draws the public map with no band and no colour.
The main buttons take the colour ([an organization's colour](../../design-system.md#an-organizations-colour)).

## H3. Vendors apply online

**Status:** Works (re-walked live on 2026-10-03; the sign-in and what a vendor reads read from the code as of T202: `front-end/src/views/VendorPage.vue`, `front-end/src/utils/vendorPage.ts`, `front-end/src/utils/applicantOutcome.ts`).
Each case below is one of its branches.
Covered by:

- `a-first-time-vendor-applies.spec.ts`
- `a-vendors-answers-survive.spec.ts`
- `applicant.spec.ts`
- `essential-fields.spec.ts`
- `intake-mode.spec.ts`
- `results-wait-for-the-allocation.spec.ts`
- `returning-vendors-edit-their-answers.spec.ts`
- `the-market-page.spec.ts`
- `the-vendor-page.spec.ts`
- `the-ways-between-the-two-pages.spec.ts`
- `vendors-see-their-application-after-close.spec.ts`

### H3a. A new vendor applies

**Status:** Works (re-walked live on 2026-10-03 on a phone-sized window, bug 6; the form on the vendor page itself read from the code as of T202).
**Task (vendor):** "Apply to this market."

1. The vendor opens the shared link.
   At the market page, `/<market-slug>`, the application call names the market and its dates, says "Applications are open." and offers "Apply" and "Already applied? Sign in", both to the vendor page.
   The vendor page, `/<market-slug>/vendor`, names the market and its dates over "Sign in": "Enter your email address. We'll send you a code to sign in with."
2. They enter their email and "Send code"; the page says "We've sent a code to <email>. Only the newest one works." whatever the address, and the code is sent before the page answers (E32/F03/S02); its email links back to the vendor page, "your page for <market>".
3. The code arrives; they enter it under "Sign-in code" and choose "Sign in".
   Each press sends one request, the page moves to the code step on that request's own answer, and "Use a different email" is disabled while one is out, so a late answer never lands on the email step ([dialogs](../../implementation/conventions/dialogs.md), T411).
4. The page ([`VendorApplication.vue`](../../../front-end/src/components/vendorPage/VendorApplication.vue)) reads "You have not applied to this market yet." with "Apply", which opens the form in its place, on the same page and address: "Apply", the essential questions, then "More questions" (the custom ones); "Save application" and "Cancel".
   Focus lands on the form's heading, since the button pressed is gone.
5. Saved, the form closes on "Your answers" with "Edit", and the page scrolls to its top, where it reads "Submitted" (H3c).

A save the server refuses says why above "Save application", and every answer typed stays; a required answer left blank is named under its question before anything is sent.
Every answer typed and not yet saved is kept in the tab as it is typed, as the sign-in is, so nothing of it outlives the tab (T271).
A reload, or a phone discarding the tab, opens the form again by itself on those answers, with "Your unsaved answers are back. They reach the market when you save." above the first question.
That note is drawn in the informational tint and border of the "You have not applied to this market yet." note.
[`VendorApplicationForm.vue`](../../../front-end/src/components/vendorPage/VendorApplicationForm.vue) keeps the answers only while they differ from what the form opened on, compared in any key order with an empty answer the same as none, so a name typed and cleared again leaves nothing kept.
What the form opened on is taken once it is mounted, after the essential questions have seeded their defaults and before the kept answers go over them, so they are compared with the application's and not with themselves.
A save the server takes, "Cancel", "Sign out" and another address signing in to the market on that tab drop them; answers kept for one address never open for another.
The tab keeps one set of answers at a time, for one market and one address, so they never open at another market.
"Sign out" drops them before it asks the server anything, so on a shared device they go even when signing out fails.
It drops them again once the server has accepted the sign-out, since a save that was out and is refused meanwhile because the sign-in has ended keeps its answers to be saved after the next sign-in.
Once the market no longer takes applications, kept answers are dropped and the page reads as it would without them.
A save that meets a sign-in that has ended, when the device cannot sign them straight back in, keeps the answers it sent in the tab, and the page asks for sign-in again, saying "Your session has expired. Sign in again, and your answers will be saved."
Signed in again as the same address, the form opens on those answers and, where the page's own checks pass, sends the save once by itself, carrying the form version they were first sent with; a save the server takes closes the form as any save does, and a refusal says why above "Save application", every answer kept.
`takeSaveAfterSignIn` clears the held flag before that save is out, so a reload while it waits does not send it again.
A save from a page drawn from an older form, the market taken back to draft and its form or plan changed while the page was open, is refused, storing nothing: "This form changed since you opened it. Reload to continue." above "Save application", with "Reload" beside it ([a vendor's save is held to the form they saw](../rules/a-vendors-save-is-held-to-the-form-they-saw.md)).
Reload reloads the page, which opens the form again by itself on the answers typed, with the note above, drawn as the form now asks: an answer to a question it still asks is there, a question taken away is gone, and a new one is blank.
A browser that keeps no site data loses the typed answers on that reload, as on any reload.
A one-choice answer the form no longer offers counts as blank there, since its control shows nothing chosen: a required one is named, and an optional one is sent unanswered (`answersToSend` in [`applicationForm.ts`](../../../front-end/src/utils/applicationForm.ts)), so the server does not refuse it with a list of every option.
A question of more than 12 options is a field they type in to find an answer, one choice or several as chips; words they typed and did not choose clear when they leave the field ([the design language](../../design-system.md)).
The market's own questions are drawn by [`ApplicationFormFields.vue`](../../../front-end/src/components/application/ApplicationFormFields.vue), the one rendering an answer is typed into, of every field type the form builder can produce, with no question drawn specially: the vendor page's form and the organizer's Add vendor and Update info dialogs all mount it, so a field type added to the builder is added there once for the three, and once more in the Preview step's own disabled drawing ([`FormPreview.vue`](../../../front-end/src/components/application/FormPreview.vue)).
Two copies of the type switch would drift, and a type only one copy knew would draw in the other as its label over "Unknown field type: <type>", with no control, where a required one blocks the save with an error no control can clear.
Update info hands it the answers this person may not update as `locked`, and it draws them read-only ([an update is kept beside the vendor's answer](../rules/an-update-is-kept-beside-the-vendors-answer.md)).
A question's words are its control's `label`, but for two kinds, where they are a `span`: a question of more than 12 options, whose field takes the words as its own name, and a `multi_select` of 12 or fewer, whose words name its group of checkboxes by `aria-labelledby`, since no label's `for` can point to a group.
A checkbox question's box carries the control's id, so the question's own label names it too: with its inner label alone it was named only "Yes" (bug 44).
The vendor page reads the form and the saved application together before it draws; when either does not load within 15 seconds, or the request fails, it says "This page could not be loaded" with "Try again", never that the market is not open and never an endless "Loading…" (E06/F01/S01).
One bound, `APPLICANT_READ_TIMEOUT_MS` in [`applicantApi.ts`](../../../front-end/src/utils/applicantApi.ts), holds every read the page waits on: a phone on a bad connection is the normal case, but an unbounded read leaves the page loading for ever, and signed in the page waits on the application and the form at once, so bounding one alone was not enough.
The application and the form are read together before the page draws so the form opens on what the vendor answered (bug 21): the form's own defaults fill only what they never answered, and never race their answers.
A form read that says the market no longer has the page, one taken back to draft, reads "Page not found", as it would to a stranger.
The read before sign-in says the same for a 404, a market that is not there and one with no vendor page alike, and takes any other failure for one that could not be loaded.
Covered by:

- `a-first-time-vendor-applies.spec.ts`
- `a-save-from-an-older-form-is-refused.spec.ts`
- `a-vendors-answers-survive.spec.ts`
- `choices-at-scale.spec.ts`
- `essential-fields.spec.ts`

### H3b. A returning vendor edits their application

**Status:** Works (re-walked live on 2026-10-03; the form on the vendor page itself read from the code as of T202), while applications are open.
Sign in as H3a steps 1 to 3 with an address that already has an application; the vendor page shows "Your answers" with "Edit".
"Edit" opens the form in their place, "Edit your answers", filled with their saved answers (bug 21); they change what they need and "Save application", and the form closes on the answers as saved; "Cancel" closes it and changes nothing.
A change typed and not saved is kept in the tab as in H3a, so a reload opens "Edit your answers" again on it, over the rest as saved.
A reload or a direct link in the same tab keeps them signed in; a new tab asks them to sign in again, unless the device is remembered (bug 36).
The first applicant save of any kind freezes the essential questions' offering ([F1](form-tab.md#f1-the-essential-questions)).
Covered by:

- `a-vendors-answers-survive.spec.ts`
- `returning-vendors-edit-their-answers.spec.ts`

### H3c. A vendor checks their application

**Status:** Works (re-walked live on 2026-10-03, before and after applications closed, bug 20; what a vendor reads changed since, read from the code as of E36/F05).
Signed in, the vendor page shows the market, "Signed in as" their name and address, the outcome, "Submitted <date>", "Your answers" with "Edit" while applications are open, and "Sign out", which asks for an email address again.
"Submitted <date>" is shown only where vendors apply on the market's page ([`VendorStatus.vue`](../../../front-end/src/components/vendorPage/VendorStatus.vue)): a Google Form market's vendor submitted nothing on it, and a row imported with no timestamp from its form is dated when the import stored it.
The seats are read off the stored assignment on every read, so a vendor moved by hand reads their new table.
"Sign out" ends this device's remembered sign-in on the server, then the tab's; when that request fails the vendor stays signed in and reads "You could not be signed out. Check your connection and try again.", since a remembered sign-in left standing would sign them straight back in.
A sign-in that has ended asks for one too, saying "Your session has expired. Please sign in again." (or, met by a save, that the answers will be saved, H3a), unless the device is remembered, when the page signs them straight back in and goes on; a read that never answers says "This page could not be loaded" with "Try again".
Until the results are published ([I7](assignment-and-result.md#i7-publish-results)) every vendor reads "Submitted", whatever their verdict, and an automatic rejection says nothing either.
After, exactly one of "You have a table", with each date's table and location listed, or "You did not get assigned"; never a verdict and never a reason ([an applicant never reads a verdict early](../rules/an-applicant-never-reads-a-verdict-early.md)).
A vendor can sign in and read their application in every phase after Draft; applying and changing answers stop when the organizer stops taking applications, and an address with no application then reads "You have no application at this market, and it is not taking applications."
Covered by:

- `a-first-time-vendor-applies.spec.ts` ("a vendor a rule rejects as they apply reads "Submitted", as anyone would")
- `results-wait-for-the-allocation.spec.ts`
- `the-vendor-page.spec.ts`
- `vendors-see-their-application-after-close.spec.ts`

### H3d. Codes that fail

**Status:** Works (code).
A code lasts ten minutes and takes five tries ([a vendor signs in before they have applied](../rules/a-vendor-signs-in-before-applying.md)).
A wrong code reads "That code isn't right. Check you typed the newest code and try again.", and the field clears for another.
After the fifth wrong try, or once the code has expired or been replaced, the step reads "That code no longer works. Send yourself a new code.", the field and "Sign in" go, and "Send a new code" is its one action.
"Code already sent - retry in Ns", "Resend code in 60s" and "Send a new code in Ns" pace requests; neither refusal reveals whether an address applied.
A refused code request or sign-in reaches the sign-in step in that request's own answer (`CodeAnswer`): the sentence, for a code tried where the code stands (`codeState`), and whether the server asked for the human check, which the step answers once with a new token.
The step ([`VendorSignIn.vue`](../../../front-end/src/components/vendorPage/VendorSignIn.vue)) shows the store's `error` only until its first send, since another read may write it while a request is out.
Until then it is how a vendor whose sign-in ended reads why they are asked again.
Both steps are one native form (E20/F01/S03), so Enter runs a step's handler only while its button can be pressed, and the human check above the button stays mounted from one step to the next, reset for a new token after each send.
A sign-in reply with no token is a failure, "Sign-in did not complete. Please request a new code and try again.", since every successful sign-in carries one, applied or not (bug 6).
Covered by:

- `a-sign-in-code-takes-five-tries.spec.ts`
- `applicant.spec.ts`

### H3e. A Google Form market's public pages

**Status:** Works (walked live; the vendor page read from the code as of T202).
Before its results are published or it reaches its market days, `/<slug>` and `/<slug>/vendor` of a market whose vendors apply on the organizer's own Google Form answer exactly as for a market that does not exist; both say the page does not exist, and the vendor page never takes an address ([a gated market answers as absent](../rules/a-gated-market-answers-as-absent.md)).
From then its vendors sign in at the vendor page ([the Google Form path](the-google-form-path.md)).
The page reads no application form for such a market (`loadVendorRead` asks for one only where `intakeMode` is `form`), since nobody fills one in there.
A signed-in address with no response on that form reads "There's no application from this address at <market>. Use the address you gave on the market's form, or ask the organizer." (`noVendorAtThisAddress`), since that market's vendors are the organizer's form responses.
It is drawn as the application section's note that a vendor has none, in the informational tint.
Covered by:

- `intake-mode.spec.ts`

## How the page keeps a sign-in

The store holds a sign-in as one value (`session` in [`application.ts`](../../../front-end/src/stores/application.ts)), whole or not at all, so signing out leaves no address or token behind; `marketId`, `marketSlug`, `applicantEmail` and `token` are computed from it, and nothing writes them (T421).
It is kept in the tab's `sessionStorage`, so it survives a reload, a new tab starts without it and closing the tab ends it; where that storage is unavailable it lasts only as long as the page, and the token itself expires after 30 minutes.
Held in memory alone it would not survive a reload of a half-filled form, which would sign the vendor out and cost them a new code (bug 36).
"Remember me" changes none of that: it is an HttpOnly cookie of the server's that this code never reads, through which the page asks the server to sign the vendor in again and keeps the token it gets.

The store's `epoch` moves when the tab's sign-in is cleared, when a sign-in with a code is held, unless the same vendor is already signed in for that market, and when a remembered sign-in of another vendor, or for another market, is held over one still standing.
Each signed-in request notes it and writes nothing if it answers after it has moved, so nothing lands for the next vendor on a shared door device.
The store keeps no shared loading flag, since one would turn false when any request answered: the form holds its own "Saving…" until its save answers.

`resume` answers true when it has signed a remembered device back in.
The page asks it on load when the tab holds no sign-in for this market, before it draws the sign-in, and `withRenewal` asks it when a signed-in request is answered 401, as when the 30 minutes end while a vendor waits at the door.
No remembered sign-in, an ended one and no answer are all false and say nothing.
A renewal names the vendor it renews, and another vendor's remembered sign-in is refused and held nowhere, since the device remembers one vendor per market, not per tab.
A renewal of the same vendor leaves `epoch` alone, so the request made again lands; where none is remembered, the first refusal stands as it came.
A request whose sign-in ended in the tab before its 401 came asks for no renewal, and one whose sign-in ends while the renewal is out is not made again.
`resume` notes `epoch` as it asks, and whether the tab holds a sign-in for this market: an answer that comes after `epoch` moved, or after a sign-in for this market came to stand where none stood, is false and held nowhere.
So a vendor who signs out while a renewal is out stays signed out in that tab, whatever it answers, and for one market a page's older asking on load never replaces the sign-in a later asking, or a code, put in place.
A sign-in with a code that moved `epoch` is the one kept too when the asking of a market's page the vendor left answers after it.
A code that lands while the same vendor is already signed in for that market leaves `epoch` alone, so the page's read that is out still lands and the page shows their application.

`fetchApplication` answers theirs, none or failed, and reports no failed read as none but a 401, which signs the tab out, since a vendor told they had not applied would save an empty form over their answers; one answering after the sign-out writes nothing.

[`VendorPage.vue`](../../../front-end/src/views/VendorPage.vue) reads the vendor's own page when a vendor comes to be signed in for its market, by a watch of the address the store's sign-in holds, not on an event from the sign-in section: signing in takes that section out of the page, and an event from a section already gone is never heard.
A renewal of the same vendor's sign-in changes no address, so the page reads nothing again and keeps what was typed.
When another vendor's sign-in comes to stand while the page is drawn or its own read is out, the page goes back to loading before it draws again, so nothing of the earlier vendor stays on screen, and reads again; of two such reads out, the later alone settles what the page shows.
A move to another market's vendor page takes back what the page told the app bar of the market left, clears the messages it showed for that market, goes back to loading and reads the second market afresh, dropping an answer for the first.
A sign-out still under way when the page moves settles only the market it left: its draft and session go only while they are that market's, and the page the move reaches neither waits on that request nor shows its failure.
Its "Signed in as" line puts the space before the bracketed address inside the interpolation, since the template's own whitespace there is condensed away.

## The rules it obeys

- [Intake mode decides how vendors arrive](../rules/intake-mode-decides-how-vendors-arrive.md).
- [A gated market answers as absent](../rules/a-gated-market-answers-as-absent.md).
- [A vendor signs in before they have applied](../rules/a-vendor-signs-in-before-applying.md).
- [A vendor's save is held to the form they saw](../rules/a-vendors-save-is-held-to-the-form-they-saw.md).
- [An applicant never reads a verdict early](../rules/an-applicant-never-reads-a-verdict-early.md).
- [The form locks at the first application](../rules/the-form-locks-at-the-first-application.md).

Its gaps worth a spec are in [walking the flows](../../implementation/testing/walking-the-flows.md#coverage-map).
