---
layer: business
kind: rule
describes:
  - back-end/api/markets.py#choose_reviewers
  - back-end/api/markets.py#reviewer_candidate_ids
  - back-end/review_team.py
  - back-end/review_team.py#deal_arrivals
  - back-end/review_team.py#deal_waiting
  - front-end/src/components/market/ReviewerName.vue
  - front-end/src/components/market/ReviewerPicker.vue
  - front-end/src/components/market/ReviewersPanel.vue
  - front-end/src/utils/personChoice.ts
  - front-end/src/utils/reviewTeam.ts
  - front-end/src/utils/reviewers.ts
sources:
  - E38/F07
  - E38/F07/S01
  - E38/F07/S02
  - E38/F07/S03
---

# The review is dealt among chosen reviewers

An Admin or the owner may choose who reviews a market's applications, and every open application is then dealt to one of them, so each reviewer has a share before anyone starts.
With no reviewers chosen, everyone reviews first come, first served, as before.

**Serves:** [Reviewing applications as a team](../intents/reviewing-applications-as-a-team.md).

## Why

A team of four starting on 200 applications had no way to say "these 50 are yours", and nobody could tell afterwards who was meant to decide which.
Dealing the open applications divides the work before anyone starts, and the record of whose share each was answers the question afterwards.

**The deal is round robin, in the order the applications arrived**, to the reviewers in the order their addresses sort, so the deal is the same whoever chose them and the team can predict it.
[`test_choosing_reviewers_deals_the_open_applications.py`](../../../back-end/tests/test_choosing_reviewers_deals_the_open_applications.py) stores its applications out of arrival order, so the deal is seen to sort them.
It never counts what each reviewer has left open: being quick earns nobody more (Daniel: "we don't want to punish our viewer for being fast").
Seven open applications among three reviewers deal three, two and two, the extra one to the first in address order.

**Each application that arrives open is dealt to the next reviewer in turn**: an applicant's submission, every import ([the CSV import](../../implementation/modules/csv-import.md)), and an application the [automatic rejections](automatic-rejections.md) return to open when the rules are saved, the form is saved or a vendor's info is updated.
**Every application that comes back into open or, by an undo, back into a follow-up, and every follow-up handed on, waits for the deal too** (T277): a verdict undone by its giver, an approval a re-import sends back to review, and a follow-up handed on, as well as a rule's rejection returned to open.
The deal keeps it with its reviewer while they may still review here, or a follow-up with its owner while they may still own one here (anyone with a role on the market, whether or not they may be chosen to review); otherwise it deals it to the next reviewer in turn, and hands a follow-up on to them as its owner and its reviewer.
So a verdict undone after the reviewers were chosen, or after its reviewer was removed, is dealt as an arrival is, and no open application is left in nobody's share while someone may review.
Which change moves an application where is [the application document's review state](../../implementation/data/application-document.md#the-review-state), and how the deal marks, holds the market and writes is [the deal](../../implementation/data/application-document.md#the-deal).
An application a rule rejects as it arrives is decided, so it is not dealt until the rules return it to open.
The turn carries on from the last deal, so after seven applications among three reviewers the eighth goes to the second reviewer; however a change of reviewers and arrivals interleave, each is dealt in turn and no reviewer is skipped, since one deal at a time holds the market, while each deal keeps its hold.
A waiting application's deal is recorded under the write that moved it, never the one dealing, and a change of reviewers records what it deals under whoever chose them, so the history never names a vendor as dealing another's.
**A reviewer's next card deals what waits** (T270): a deal or a request the host ended part way can leave applications waiting, and a quiet spell brings no deal to take them ([waiting for the deal](../../implementation/data/application-document.md#waiting-for-the-deal)), so every card One by one asks for, whoever asks, first deals each application so left, and a chosen reviewer on their share alone is handed the last arrivals before a quiet spell.
Each is recorded as dealt by the write it arrived by, never by the reviewer who asked; while another deal is under way, the card is handed out at once and that deal deals them; the All view's list deals nothing, since a read changes nothing.
The card's answer says how many the deal dealt, and when it dealt any, One by one reads its list again once the card is up, so an application dealt beside the card reads as dealt, and a share holding two counts both.

**Any change of reviewers deals every open application again**, so a newcomer gets an even share and nothing is stranded with someone removed.
A decided application stays with whoever had it, as the record of whose share it was, and so does a follow-up, unless its owner is a reviewer removed by the change.
**A removed reviewer's follow-ups go back into the pool**, dealt in arrival order with the open applications: each keeps its status and is handed to the reviewer it is dealt to, as its owner and its reviewer, so someone still reaches out, and the history says who held it before.
A follow-up handed to someone who was never a reviewer stays theirs.
Saving the same people again, once the last change finished, changes nothing and records nothing; choosing no one returns every open application to first come, first served, and leaves every follow-up with its owner.
**Saving the same people again finishes a change that stopped half way** (T270): a change whose request failed or was ended while it dealt has stored its reviewers and dealt part of the pool, so the same choice deals what it left, the follow-ups of the reviewers it removed included, records that deal, and records no second change of reviewers.
Choosing different people over a change that stopped is a change of its own, and it hands on the follow-ups of the reviewers the stopped change removed too, unless they are chosen again.
A change that finds another deal holding the market for longer than it waits, or that another deal takes the market from once its own hold has run out, is refused with "The reviewers are being dealt applications right now. Try again in a moment."; refused before it stores the reviewers, it changes nothing, and refused after, the same choice again finishes it ([a deal holds the market](../../implementation/data/application-document.md#a-deal-holds-the-market)).

**A chosen reviewer who no longer holds a role on the market can no longer review here**: their role taken in Manage market, or their place in the organization gone, or their role one the table's row "Be chosen as a reviewer, and then give verdicts and follow-ups" no longer reaches.
Every deal skips them, the panel marks them "Can no longer review here" and never folds them out of sight, naming them first in its one line and saying how many more of them are folded, the dialog that changes the reviewers marks them on their chips, as Open applications and the first import do (`unableReviewers`), and their share stays theirs until an Admin removes them, which deals it again as any removal does; nothing removes them silently.
With nobody able, nothing is dealt, and what came into open meanwhile waits: the next deal once someone may review again, a reviewer's next card at the latest, deals it (T277).

**Being dealt an application is never a lock**: the hold of [ADR 0014](../../adr/0014-reviewers-claim-and-a-verdict-is-a-conditional-write.md) is who is looking at a card now, the reviewer is whose share it is, and a deal never moves a hold.

**A follow-up is in its owner's share too** (E38/F07/S04): marking a follow-up never moves its reviewer, and a follow-up stays with whoever holds it, so reaching out is its owner's work.
A reviewer's share is therefore the applications dealt to them and the follow-ups they own, wherever those were dealt, and one follow-up can be in two shares: the share it was dealt to and its owner's.
Every reader of a share counts it so: the All view's "Assigned to" filter for anyone's share, whoever reads it; the card's and drawer's warning, which its owner is not shown; and One by one's share, its count and what it hands out first.
Each reads the share the server serves, never the stored reviewer and owner: an open application whose reviewer was removed, or a follow-up whose owner holds no role on the market and whose reviewer is not chosen, is in no share at all, though it may still carry their address, and every row and card says "Reviewer: not dealt yet" and warns of no one until the next deal deals it.
A follow-up whose owner holds no role but whose reviewer is chosen stays in that reviewer's share while it waits, and every row and card names them.
A row, a card and the warning name the first of that share (`reviewerLine` and `dealtElsewhere` in [`reviewers.ts`](../../../front-end/src/utils/reviewers.ts)): on an undecided application the reviewer while they are chosen, else the follow-up's owner, so a follow-up whose reviewer was removed names the owner it stays with, and on a decided one the reviewer it was dealt to.

## Who may

Choosing is the row "Choose reviewers" of [what each role may do](what-each-role-may-do.md) (default Admin), open from draft through the stage where applications are reviewed, and refused once the review has closed on entering Assignment, with "The review is closed, so its reviewers no longer change." and why it closed ([verdicts settle on entering assignment](verdicts-settle-on-entering-assignment.md#what-a-closed-review-says)), and on [an archived market](an-archived-market-is-read-only.md).
A reviewer is chosen from the people the chooser may hand a follow-up to ([needs follow-up](needs-follow-up.md)): everyone with a role on the market to someone in its organization, and only the people the market's roles name to anyone else, so the organization's addresses never reach someone outside it.
Only those whose role reaches the row "Be chosen as a reviewer, and then give verdicts and follow-ups" (default Viewer, so anyone with a role) are offered.
Anyone else's address is refused by name; a current reviewer the chooser is not offered may stay.

**A chosen reviewer decides, whatever their role** (E38/F07/S03): being chosen lets them take the row "Give verdicts and follow-ups", so a chosen Viewer approves, rejects and marks follow-ups on any application, as an Editor does, and changes no verdict already given, which stays the change row's ([what each role may do](what-each-role-may-do.md)).
The owner raising who may be chosen to Editor takes it from the chosen Viewers on that market; a Viewer who is not chosen reads the review and decides nothing.

**Deciding someone else's share is allowed, after a warning** (E38/F07/S03): the server refuses no one who may give verdicts, chosen or not, and the screen says whose it is.
With reviewers chosen, every row and card of an application in someone's share names its reviewer, and an open application or a follow-up dealt to someone other than the reader and not in the reader's share says so above its verdict buttons, on every such card and never as a dialog to click through, so helping a reviewer who is behind stays easy; a selection's confirmation counts the ticked ones dealt to others and not in the reader's share.
A decided application carries no such warning, since deciding it again changes a verdict rather than taking someone's share.
A follow-up the reader owns is in their share ([a follow-up is in its owner's share too](#why)), so it is neither warned of nor counted, wherever it was dealt.

**Each reviewer lands on their own share** (E38/F07/S04): with reviewers chosen, the All view opens a chosen reviewer on their share, and anyone else, an Admin overseeing the review among them, on every application; anyone's share is a choice of its "Assigned to" filter away ([reviewing applications](../flows/review.md#the-all-view)).
The filter's choice is kept in the address as `?reviewer=`: `me`, `anyone` or a chosen reviewer's address.
It offers "Me", only to a chosen reviewer, "Anyone", and each other reviewer by address, an address naming nobody it offers reads as the default, and with no reviewers chosen it is not there (`assignedToOptions` and `assignedTo`).
`isChosen` counts a chosen reviewer whether or not they may still review here, so the All view offers them "Me" and opens on it, while One by one hands a share first only to one who may also decide.
One by one hands a chosen reviewer their own share first, and once it is done says how many applications are left outside it, every one "Help with the others" then walks, and offers to help with them; anyone else walks the whole queue, first come, first served ([reviewing applications](../flows/review.md#i1-work-through-the-queue)).
What is counted as left outside the share is those dealt to others, the follow-ups others own once the follow-ups are taken in, and any dealt to nobody (`othersLeftLine`).
Someone who is not chosen has no share in One by one, though a follow-up they own is in their share elsewhere (`myShare`).

**The review is dealt and worked from a phone too** (T180): the Applications page fits a phone, so an organizer chooses the reviewers there, the picker's field and each person's row a 44px target, and a chosen reviewer reads their share and decides it at the phone's own width ([reviewing applications](../flows/review.md)).

## Where it is kept

- The team, and how far the deal has gone, are `reviewTeam` on [the market document](../../implementation/data/market-document.md); whose share an application is, `reviewer` on [the application document](../../implementation/data/application-document.md); [ADR 0020](../../adr/0020-an-application-is-dealt-to-one-reviewer.md) records why.
  Every application an organizer reads is served whose share it is in, reviewer first, and whether it waits for the deal, by this rule (`share_of` and `is_waiting` in [`back-end/review_team.py`](../../../back-end/review_team.py), [the served review state](../../implementation/data/application-document.md#the-served-review-state)): an open one waits once its reviewer is not one of the chosen reviewers, and a follow-up once its owner holds no role on the market.
- `PUT /markets/:id/reviewers` (`choose_reviewers` in [`back-end/api/markets.py`](../../../back-end/api/markets.py)) is the one write of the team, asking [the market's actions](../../implementation/modules/market-actions.md) row `choose-reviewers`; [`back-end/review_team.py`](../../../back-end/review_team.py) deals and writes the turn, each application's reviewer written by [`back-end/application_status.py`](../../../back-end/application_status.py) only when called from there, and nothing else writes either field.
- The market read serves every reader the reviewers, each with whether they may still review here, and serves whom the reader may choose only to someone who may choose, while the review is open ([one market, from the server](../../implementation/conventions/one-market-from-the-server.md)).
- A choice and the deal it made are entries of [the market's history](../../implementation/data/history.md), worded on Manage market's History and, for one vendor, in their drawer ([reading the market's history](../flows/reading-the-markets-history.md)).
- The Reviewers panel on the Applications tab ([`ReviewersPanel.vue`](../../../front-end/src/components/market/ReviewersPanel.vue)) says the reviewers in one line ([`NameList.vue`](../../../front-end/src/components/NameList.vue), each reviewer drawn by [`ReviewerName.vue`](../../../front-end/src/components/market/ReviewerName.vue)), whose "and N more" opens the whole list, and changes them, through one picker, a `SearchPicker` of several choices, its people from [`front-end/src/utils/personChoice.ts`](../../../front-end/src/utils/personChoice.ts) ([`ReviewerPicker.vue`](../../../front-end/src/components/market/ReviewerPicker.vue)), and the words [`front-end/src/utils/reviewTeam.ts`](../../../front-end/src/utils/reviewTeam.ts) holds ([reviewing applications](../flows/review.md#dividing-the-review)).
  Its Change dialog holds by its submission through the save and the market's re-read (T411).
  A change starts from the team being written, else the team last written over the market object held, else what that market says (`teamToChange`): a read that fails or is overtaken leaves the old market held, and starting from what it says would offer the team before the write, which saving writes back and deals again.
  That team is kept in `reviewTeam.ts` and not on a screen, since a tab switch remounts the panel with the same market still held, and a second try at the first import or at opening applications starts over on it.
  It is remembered over the object the store holds when the write answers, not the one the panel was given, since a remounted panel's own read can land a new object from before the write committed.
  `reviewersPanel.test.ts` therefore mounts the cases that hold this on the market the store holds, as every screen's is, and where one saves twice it counts two writes before reading the last one's body, so it never reads the first's.
  Whose share each application is, and the warning on deciding another's, are worded by [`front-end/src/utils/reviewers.ts`](../../../front-end/src/utils/reviewers.ts) for the All view's rows, its drawer, a selection's confirmation and One by one's card, so they say them alike, and the same file decides what the All view's "Assigned to" filter offers and opens on, and which of One by one's queue is the reader's share, by one test of whose share an application is (`inShareOf`), which reads the served share ([reviewing applications](../flows/review.md#dividing-the-review), [ADR 0037](../../adr/0037-an-applications-review-state-has-one-owner.md)).
  The reviewer line and the warning come back as parts ([`addressParts.ts`](../../../front-end/src/utils/addressParts.ts)), so the screen draws the address through `EmailAddress.vue` and a narrow line wraps it (T181).
  `POST /markets/:id/review/next` hands a chosen reviewer their share first, and with `mineOnly` nothing else (`claim_next_for_review` and `_in_share_of` in [`back-end/api/applications.py`](../../../back-end/api/applications.py)).
  The same picker is offered as an own-form market opens applications, in the phase rail's dialog ([the phase rail](../../implementation/modules/phase-rail.md), [taking applications](../flows/taking-applications.md#h1-open-applications)), and on a Google Form market's first import, in its preview step ([`CsvImportView.vue`](../../../front-end/src/views/CsvImportView.vue), [the import](../flows/import.md#h2a-first-import-everything-maps)).
