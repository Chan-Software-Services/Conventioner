---
layer: business
kind: rule
describes:
  - back-end/api/vendor_info.py
  - front-end/src/components/AnswerUpdateNote.vue
  - front-end/src/components/UpdateInfoDialog.vue
  - front-end/src/components/UpdateInfoTheirs.vue
  - front-end/src/utils/answerUpdates.ts
sources:
  - E41/F01/S01
  - E41/F01/S02
  - E38/F06/S01
  - E43/F01/S03
---

# An update is kept beside the vendor's answer

An organizer may update a vendor's answer, and the update is kept beside what the vendor wrote, never over it: it reads in the answer's place wherever the organizer reads the application, says who made it, when and what the vendor wrote, and outlasts a re-import of the market's Google Form and the vendor's own edit.

**Serves:** [Reviewing applications as a team](../intents/reviewing-applications-as-a-team.md) and [Vendors come in from the organizer's own Google Form](../intents/vendors-come-in-from-the-organizers-own-google-form.md).

## Why

A vendor's answer can be misspelt, wrong or out of date, and the organizer is who finds out, often from the vendor by email.
An answer written over would last only until the next re-import, which writes the file's answers again (Daniel, T92 Q12: "fixes method should be generalized for any kind of info correction").
Kept beside it, the update stands, and when what the vendor wrote changes under it the organizer is told ("Their answer changed since your update."), with what they wrote now, and decides again (Q13).
They decide in Update info: "Use their answer" takes the update away, a new answer replaces it, and Save with the update left as it stands keeps it over what they wrote now ("Save keeps your update."), which clears the line and is recorded as kept, with what they wrote that it was kept over (Daniel, on T111's review note 2).
Where what they wrote now is the update itself (a re-import carrying the correction), Save takes the update away instead ("Their answer now matches your update. Save takes the update away."), as setting an answer back to theirs does.
Every update is confirmed before it is kept (Q13: "confirmation required for all edits too"): the dialog shows what the vendor wrote beside each answer changed, and Save is that confirmation (Q26).

## Who may

The row "Update a vendor's info", an Editor by default ([what each role may do](what-each-role-may-do.md)), in any phase until the market is archived ([an archived market is read-only](an-archived-market-is-read-only.md)).
An answer the assignment reads (the dates, how many of them, the tiers on each, the table choice, the table-share partner and the rankings, [essential fields](../../implementation/modules/essential-fields.md)) asks a row of its own as well, "Update info the assignment or price reads", an Admin by default (Q13: "fields assignment reads require admin privileges").
The front end's `ASSIGNMENT_READS` ([`answerUpdates.ts`](../../../front-end/src/utils/answerUpdates.ts)) mirrors the server's `SOLVER_RELEVANT_KEYS` by question key, the table-share question writing both the address and any further ones.
So does an answer to one of the market's own questions that a [price group](a-price-follows-the-table.md) reads (Q14: "student and club answers require admin"): the market read serves those questions as `priceReads`, the ones `Groups.keys` in [`back-end/pricing.py`](../../../back-end/pricing.py) names, and a market whose card has no group puts none of its own questions behind the row.
Declining a member a Discord check offered as the vendor's possible match asks the same rows of the username question, as confirming one, which is an update, does (E46/F01/S05).
The dialog shows those answers read-only to whoever that row refuses, with its sentence ("Only an Admin or the owner may update the answers this market's assignment or prices read."), above the market's own questions when one of them is locked and under the essential questions' heading: what the vendor wrote and who updated it still show, with no "Use their answer" and no offer to keep the update; the server refuses them before judging them.
"Number of dates you want" is marked required only where the answer as it reads and the vendor's own answer both hold a number; where either is empty an empty answer is accepted, so an update of a number over an imported no-limit row can be taken away.
The names and the request are [essential questions](../concepts/essential-question.md) the assignment never reads, and are any other answer's.

## How it works

- "Update info" in [the vendor drawer](../flows/vendor-drawer.md) opens a dialog of the market's own questions, each in its question's control, and below them the essential questions as the form asks them, with Save and Cancel ([`UpdateInfoDialog.vue`](../../../front-end/src/components/UpdateInfoDialog.vue)); Cancel and Escape change nothing.
- Save is held while it saves and sends once for two presses, and its write belongs to the vendor's application it was opened on ([dialogs](../../implementation/conventions/dialogs.md#the-rules), T411): one that lands after the drawer moved to another vendor is handed on as `refreshed`, which the drawer tells the screen without closing the next vendor's dialog.
- Each answer that differs from what the vendor wrote shows "They wrote: ..." beside it, with "Use their answer", which puts their answer back; saved, that takes the update away ([`UpdateInfoTheirs.vue`](../../../front-end/src/components/UpdateInfoTheirs.vue)).
  A question whose update the dialog leaves as it is says who updated it under it, "Updated by <address>, <when>.", and once what they wrote changed since, the line that says so and what Save does with the update; to whoever may not update that answer it says who updated it and "Their answer changed since your update.", with no word of Save.
  The day grid is one question, the dates and the tiers on each together, and the table-share question is answered in words, the address read out of them as the form reads it.
  An update of the dates or of the tiers is said under the day grid, the dates' where both hold one.
  On a market with no tiers the day grid is the dates alone; the stored empty tier map follows them, so ticking another day adds it without unticking the first.
  A table-share update is served and said under the words' key, which says what the vendor wrote as they wrote it.
  The dialog tells a change by comparing two answers as the server stores them (`sameAnswer`): blank is blank whatever its shape, an option list in its order, a number and its text alike, text without its surrounding space, and the tiers date by date.
  It keeps the dates and tiers in the market plan's order, so an answer ticked back to what it was reads as unchanged.
  An essential question counts as changed only once the organizer changed it in the dialog, and is said to differ from what the vendor wrote only then or where it holds an update, so a ranking the form fills in as it opens is not a change.
  A control of the market's own questions hands back the whole draft it was drawn with, so the dialog takes only that question's answer from it: the later of two controls changed before the dialog draws again still holds the draft as it was, and would put the earlier one's answer back.
  The essential form hands back all its answers at once, and the dialog takes them all.
- An answer is held to what the form holds the vendor's to, with the form's own message: a day ticked with no tiers is refused, judged with the answers the update leaves.
  Only what the update touches is judged, so an answer the vendor gave that the form would now refuse never blocks an update of another; the full name and the preferred name are judged apart, so updating one never demands the other.
  A business name updated to blank, or to a none word such as "N/A", is kept as an empty update over what the vendor wrote, and reads as none; blank over a vendor who gave none is their own answer ([essential fields](../../implementation/modules/essential-fields.md)).
- The [assignment solver](../../implementation/modules/assignment-solver.md) reads the answers as updated, so the next run places the vendor by them, and an assignment already made reads as [out of date](an-assignment-knows-when-it-is-out-of-date.md); the placement warnings, the empty-tier check, the [table-share notice](table-share-pairing.md) and the vendor's request beside the notes read them too.
- The price groups read them as updated as well, so a vendor's price follows an update of the answers it is set by.
- **An update keeps every verdict**, a person's, an added vendor's and a rule's, since the organizer made both: a vendor's own edit or a re-import that changes their answers sends a person's verdict back to review, an organizer's update never does (Daniel's decision 9.1 of T277; [the transition table](../../implementation/data/application-document.md#the-transition-table)'s answers-changed columns).
- While the review is open, the [automatic rejections](automatic-rejections.md) judge the answers as updated, as they judge a vendor's own save: an update past a rule returns the application to undecided, but only for someone who may overturn an automatic rejection (an Admin or the owner by default, E38/F06/S01; for anyone else the rejection stands), and one that meets a rule rejects it.
  From assignment on, the rules have settled with the verdicts ([verdicts settle on entering assignment](verdicts-settle-on-entering-assignment.md)), so an update stands and the verdict stays.
- The drawer and the review card say "Updated by <address>, <when>; they wrote <their answer>" under an updated answer ([`AnswerUpdateNote.vue`](../../../front-end/src/components/AnswerUpdateNote.vue)), and under it, once what they wrote changed since, "Their answer changed since your update.", or "Their answer now matches your update." where what they wrote now is the update itself, the first sentence of Update info's own line.
  The "Updated by" line takes `--mm-text-muted-on-beige`, a muted ink that reads on the review card's beige and on the drawer's white alike, and the line under it is black at weight 600, since it is something to act on.
- A [re-import](../../implementation/modules/csv-import.md) writes the file's answers as the vendor's own and leaves every update standing.
- An update, and taking one away, changes the answers a reviewer decides on, so it moves the answers' version a verdict is conditioned on (T270): a reviewer's verdict on a card opened before it is refused, "Its answers changed since you opened it.", and the card shows the answers as they stand ([the review](../flows/review.md)).
  The All view's drawer takes the application as saved at once, so an organizer who updates an answer there and then gives their own verdict is not refused.

## Where it is kept

The write is [`back-end/api/vendor_info.py`](../../../back-end/api/vendor_info.py), which answers the application as the organizer reads it, its [review state](../../implementation/data/application-document.md#the-served-review-state) included, sent by the drawer through `updateVendorInfo` in [`answerUpdates.ts`](../../../front-end/src/utils/answerUpdates.ts), which also holds the words above.
How an update is stored and the one reader of the answers: [the application document](../../implementation/data/application-document.md#an-organizers-update-of-an-answer).
What it records: [the market's history](../../implementation/data/history.md#what-each-write-records).
`back-end/tests/test_updating_vendor_info.py`, `back-end/tests/test_updating_answers_the_assignment_reads.py`, `back-end/tests/test_the_price_answers.py`, `front-end/src/__tests__/updatingVendorInfo.test.ts`, `front-end/src/__tests__/aVerdictAfterAnUpdateInTheDrawer.test.ts`, `front-end/e2e/updating-vendor-info.spec.ts`, `front-end/e2e/an-answer-update-moves-the-answers-version.spec.ts`, `front-end/e2e/updating-answers-the-assignment-reads.spec.ts` and `front-end/e2e/the-price-answers.spec.ts` pin it.
