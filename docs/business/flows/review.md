---
layer: business
kind: flow
describes:
  - front-end/src/components/ListFreshness.vue
  - front-end/src/components/application/ApplicationMonitor.vue
  - front-end/src/components/application/ApplicationsAll.vue
  - front-end/src/components/application/VerdictUndoLine.vue
  - front-end/src/components/application/reviewViewTools.ts
  - front-end/src/components/market/MarketApplicationsTab.vue
  - front-end/src/components/market/ReviewerName.vue
  - front-end/src/components/market/ReviewersPanel.vue
  - front-end/src/utils/reviewQueue.ts
  - front-end/src/utils/verdictActions.ts
  - front-end/src/utils/verdictUndo.ts
  - front-end/src/utils/verdicts.ts
sources:
  - wayfinding/v0-1-0/map
  - wayfinding/v0-1-0/08
  - wayfinding/real-market-readiness/04
  - wayfinding/claims-and-room/map
  - wayfinding/readable-journey/map
  - brain-dump/2026-10-19#9
  - brain-dump/2026-10-19#10
  - brain-dump/2026-10-19#11
  - brain-dump/2026-10-19#23
  - brain-dump/2026-10-19#29
  - E19/F03
  - E31/F04/S04
  - E32/F01/S01
  - E32/F02
  - E33/F03/S02
  - E34/F01/S01
  - E34/F02/S01
  - E34/F03
  - E34/F04
  - E36/F01/S01
  - E27/F01/S03
  - bug/42
  - E42/F01/S03
  - bug/43
  - E08/F04
  - E30/F01/S05
  - E32/F01/S02
  - E34/F03/S02
  - E34/F04/S01
  - E34/F04/S02
  - E38/F05/S01
  - E38/F05/S02
  - E38/F05/S03
  - E38/F04/S01
  - E38/F06/S01
  - E38/F07/S04
  - E38/F07/S02
  - E38/F07/S03
  - E38/F10/S01
---

# Reviewing applications

**Who:** the market's Editor, Admin or owner gives verdicts, and so does a reviewer chosen for the review whatever their role, a Viewer included, unless the market's owner raised who may be chosen; a Viewer who is not chosen reads the queue with Next and decides nothing; changing a verdict already given and moving the market (I4 to I6) are an Admin's ([what each role may do](../rules/what-each-role-may-do.md)).
**Where they start:** the Applications page.
**Serves:** [Reviewing applications as a team](../intents/reviewing-applications-as-a-team.md).

Applications arrive and are reviewed in one phase, shown as Review on a Google Form market and Applications on one whose vendors apply on its page ([ADR 0016](../../adr/0016-one-stage-for-applications-and-review.md)).
Verdicts are open from the first application until the market enters Assignment, and reopen when Back to review takes the market back to the review, until results are published, so reviewing starts as soon as applications arrive and must be finished before Begin assignment ([verdicts settle on entering assignment](../rules/verdicts-settle-on-entering-assignment.md)).
While applications are open, a line under the review's tools says where the market stands, in words: on a market's own form, what arrives ("This market is open for applications. New ones keep arriving here." or "This market is not taking applications. No new ones will arrive."), while on a Google Form market the rail's sentence just above says it ("Every imported response is here.") and the page adds no line of its own.
From Assignment on the page says no such line (T466): the review's controls are gone, the rail says where the market stands, and a review write that still reaches the server is refused in the words of why the review closed ([what a closed review says](../rules/verdicts-settle-on-entering-assignment.md#what-a-closed-review-says)).
How many are left to decide is the rail's to say, as the blocker on Begin assignment.
The page offers no import on either path ([review needs an import](../rules/review-needs-an-import.md)).
The page has two views ([`MarketApplicationsTab.vue`](../../../front-end/src/components/market/MarketApplicationsTab.vue)), chosen at the start of the page's toolbar as one joined control, named "How do you want to review?" and described, for a screen reader, by a hidden line on what each is: "All" ([`ApplicationsAll.vue`](../../../front-end/src/components/application/ApplicationsAll.vue)), first and the default, and "One by one" ([`ApplicationMonitor.vue`](../../../front-end/src/components/application/ApplicationMonitor.vue)).
Publish results follows the views from the assignment on ([I7](assignment-and-result.md#i7-publish-results)), and the toolbar's end holds the open view's read time and Refresh, then, on All, Export, Refresh first in the order the Tab key meets them.
From 1024px wide the toolbar is pinned under the market's frame from the start, so it never moves as the list scrolls, not by a fraction of a pixel, a failed refresh's line shown or not; on a narrower window it scrolls with the page (`the-review-tools-hold-still.spec.ts`, T466).
On All, Refresh and Export stand where they did before the first read, after it, as its "Updated ..." words age and as a failed refresh's line comes, on a phone and at a desk while the end fits beside the toolbar's start (`the-review-tools-hold-still.spec.ts`): at a desk the end stands at the toolbar's end and the time and the line lead the buttons, growing leftward; on a phone the end starts its own line, Refresh and then Export lead it, and the time and the line follow them, on their line where they fit and under them where they do not.
While applications are open, the line on where the market stands and the reviewers line follow under the toolbar, first over the All view's rows and first in One by one, so the tools stand in the same place in every stage.
Once the review is over, the block that held those two lines is not drawn, so it takes no gap (`.applications-lead:empty`).
One by one's panel (`.monitor-panel`) pads its top and bottom, so its first line stands clear of the rule the toolbar draws under itself ([`ToolRow.vue`](../../../front-end/src/components/ToolRow.vue)).
Switching views keeps the focus on the switch, since the toolbar is the page's and stays where it is (`theReviewToolbar.test.ts`).
The choice is kept in the address: no `view` is All, and a saved `?view=all` still opens it; One by one is `?view=one`, and so is a link to one application (`?application=<id>`, as the Assignment tab's refusal links to it), which opens on its card.
Choosing All drops both `view` and `application`.
A link to an open application asks the hand-out for that card first, so a reviewer holds it unless someone else has it open, and one already decided opens in the reviewed dialog ([I2](#i2-change-a-decision)), so the organizer lands on the application rather than hunting for it (bug 42, `showNamed` in `ApplicationMonitor.vue`).
A link to a follow-up ticks "Include the N follow-ups" and opens its card as a link to an open application does.
Both views say when their list was last read from the server, "Updated just now" or "Updated N minutes ago", ageing on screen, with "Refresh" beside it to read it again at once ([`ListFreshness.vue`](../../../front-end/src/components/ListFreshness.vue)), which draws its time, then a failed refresh's line, then Refresh, and leaves out its time when a screen that says it elsewhere gives `showTime` false (T466).
The page draws them in its toolbar from the read state the open view exposes (`ReviewViewTools`, [`reviewViewTools.ts`](../../../front-end/src/components/application/reviewViewTools.ts)): each view keeps its own read, which every verdict holds, so the toolbar only shows it and asks for another, and Refresh waits while a verdict is being written or its own read is out; One by one's Refresh stands from the first read's landing on.
A unit test that mounts a view alone has no toolbar, so it presses Refresh through what the view exposes and then waits a tick, as a click does ([`support/reviewViewTools.ts`](../../../front-end/src/__tests__/support/reviewViewTools.ts)).
A refresh is a re-read, not a reset: the All view keeps the ticks of rows still shown, One by one keeps the card up while it is still to decide and moves on from one decided elsewhere, and a refresh that fails says "Could not refresh. The list is as it was last read." and keeps the list.
One by one's refresh keeps the card that stood as the list was replaced, read once the fetch has answered, since a hand-out answering during the read may have moved the reviewer on; it leaves a refused card and its words as they are, and clears any other error once its read lands.
The page fits a phone, in every phase it is shown in, as the plan, the form and Settings do not ([the design language](../../design-system.md#layout), T180): on a phone the All view's row reads down, the name and address, the leading answers, then the status lines, each row's tick a 44px square, and the vendor drawer and Update info open inside the window; One by one's card is the window less its gutters, its verdict buttons wrapping inside it, "Include the N follow-ups", "Show N reviewed" and "Choose what leads the card" are 44px targets, and the reviewed applications, what leads the card, the follow-up, reviewers, Open applications and Publish results dialogs open inside the window (`the-market-on-a-phone.spec.ts`).
A first read that fails says what went wrong (the connection, the server, or the server's own reason), with "Try again" to read it once more ([`ReadFailed.vue`](../../../front-end/src/components/ReadFailed.vue)).
The All view counts nothing under a failed read, since "0 of 0" would claim the market has no applications.
One by one says "No applications received yet." only of a list that was read, never under a failed read, which leaves nothing to say it of.
Both views give verdicts and mark follow-ups through one composable ([`front-end/src/utils/verdictActions.ts`](../../../front-end/src/utils/verdictActions.ts)), so they cannot treat one differently.
A verdict is written only on what the reviewer saw, and a written one, and one refused because the application changed since it was seen, are each followed by a re-read of the market, so the rail's count moves.
The answer goes into the view's own list, or to an adopter called with the market the verdict was given on (`VerdictList`), as the All view's keyed read takes it, so there an answer landing after a move to another market changes nothing (T421).
It is merged over the application's row rather than put in its place, since a single application's answer carries none of what only the list derives, such as the table-share notice, which is read against every other application (E27/F01/S03); `mergeApplication` returns a new list and leaves the one given as it was.
Every verdict records who gave it and when, and the review shows it: "Approved by <email>, <date and time>", or "Rejected automatically: <reason>" for one an [automatic rejection](form-tab.md#f3-what-a-reviewer-reads-first) gave as the application arrived, the reason in the server's words, for a reviewer to weigh before overturning it.
An application decided before verdicts recorded their giver shows no such line (`verdictGiverLine` in [`verdicts.ts`](../../../front-end/src/utils/verdicts.ts)).
The date and time read in the reader's own time zone.

**Task:** "Go through the applications and decide who gets in."

## I1. Work through the queue

**Status:** Works (walked live; follow-ups, held cards and the giver read from the code as of E34/F01 to E34/F03: `needs-a-follow-up.spec.ts`, `a-reviewer-holds-what-they-look-at.spec.ts`, `reviewers-do-not-collide.spec.ts`, `a-verdict-says-who.spec.ts`; the card's reviewer and warning as of E38/F07/S03: `rowsNameTheirReviewer.test.ts`; a chosen reviewer's share first as of E38/F07/S04: `one-by-one-hands-out-my-share-first.spec.ts`).

The queue is triage: one application at a time, carrying every answer it holds, decided from the keyboard, with progress counted, so each verdict is given on a person rather than on a population.

1. "1 of N open" (with no card up, "N open"), a tally ("N reviewed · A approved · R rejected") with "Show N reviewed" beside it ([I2](#i2-change-a-decision)), and one card at a time, in the order the applications arrived.
   The queue walks them earliest first, though the server lists the newest first, one with no arrival time last ([`reviewQueue.ts`](../../../front-end/src/utils/reviewQueue.ts)).
   With the follow-ups taken in, the count takes its word from what it counts: "1 of N open or needing a follow-up" (with no card up, "N open or needing a follow-up"), or "1 of N needing a follow-up" once only follow-ups are left.
   A chosen reviewer is handed their own share first, counted as "1 of N in your share" ([dividing the review](#dividing-the-review)).
2. A card's top line names the applicant (the name they chose, else the one on their identification) then their email, its status and submitted date; under it the highlighted answers first, then "N more answers" (or "This application carries no answers."); a web address in an answer is a link that opens in a new tab.
   The card's address breaks, on a narrow screen, before its "@" or a dot ([`EmailAddress.vue`](../../../front-end/src/components/EmailAddress.vue)), and inside a piece only where that piece alone outruns the line.
   A table-share request that needs attention shows above the answers, so it is never inside the "N more answers" disclosure, and the vendor's notes below them.
   The name, else the email, is the card's heading, so a screen reader's outline files the notes under the applicant, as it does in the vendor drawer.
   The heading keeps its line's type: no heading margin, and an address at its regular weight.
   "N more answers" stays open from card to card once a reviewer opens it ([review highlights](../rules/review-highlights.md#why)).
   With reviewers chosen, "Reviewer: <email>" (or "Reviewer: you") under the status says whose share it is, and "Reviewer: not dealt yet" one in nobody's share, which waits for the next deal ([dividing the review](#dividing-the-review)).
   An answer an organizer updated reads as updated, with "Updated by <address>, <when>; they wrote <their answer>" under it ([an update is kept beside the vendor's answer](../rules/an-update-is-kept-beside-the-vendors-answer.md)).
3. "Reject" (R), "Needs follow-up" (S), "Next" (N), "Approve" (A); the keyboard letters work.
   A, R and S are a verdict giver's, N moves anyone walking the queue on, and Z undoes the verdict on offer with a card up or with none left (`onKey` in `ApplicationMonitor.vue`).
   `ApplicationMonitor.vue` listens for those keys on the window while it is mounted, so a test that presses keys unmounts the monitor it mounted.
   The next card shows as a verdict is answered, a moment before the server hands it over, and the buttons wait for that.
   A verdict key or Z pressed in that moment waits too: a verdict lands on the card it was pressed on once the newest hand-out hands that card over, and Z undoes once the hand-out answers.
   A verdict key pressed while a newer hand-out is still out, after the verdict has answered, waits the same way.
   The last key pressed wins, so a Z pressed after a waiting verdict key drops that key, and an A, R or Z pressed on the card still being written is dropped with no word, since that card is already being answered (`holdKey`).
   N pressed after either lets it go with no word: no verdict is written, nothing is undone, and the undo stays on offer on its line.
   A waiting Z is not played after N, since it would bring the undone card back over the one N moved to.
   If another card comes up, or the hand-out fails, nothing is decided and the screen says "That key did not count. Press it again on this card.", or "That key did not count." alone with no card up; a failed hand-out's own words stand before it.
   A key held down counts as one press, for A, R and Z, since a long press would decide card after card, unseen.
   After a verdict or a follow-up on an open application or a follow-up, a line under the counts and above the next card says what was decided, "Rejected Jane Doe (jane@example.com).", "Approved …" or "Marked … for follow-up.", with "Undo" (Z), for 2 minutes or until the next verdict ([undoing a verdict just given](#undoing-a-verdict-just-given)).
   Above them, on an open application or a follow-up dealt to another reviewer and not in the reader's share, so never on a follow-up the reader owns ([a follow-up is in its owner's share too](../rules/the-review-is-dealt-among-chosen-reviewers.md#why)), someone who may decide it reads "This application is dealt to <email>. If you decide it, its history will say you decided it for them."
4. "Needs follow-up" opens "Needs a follow-up": "<email>'s application waits until someone reaches out.", "Who will follow up" (found by typing part of an address, anyone with a role on the market, the organization's owner, admins and members included, or, to a reviewer from outside the organization, only the people the market's roles name; the reviewer unless they choose another; nothing is sent to them) and, to someone who may write vendor notes, "Their notes: what is needed (optional)"; "Mark for follow-up".
   A chosen Viewer, who writes no notes, marks the follow-up without that box.
   The box is the vendor's note being written on that page: it opens on the words typed in the card's or the drawer's notes, or else on the note as it stands; a changed note is saved before the status, an emptied box saving an empty note, and a note that cannot be saved leaves the application unmarked (`markFollowUp`).
   A note someone else has since changed to words other than the typed ones is never replaced unseen: the dialog says the mark was refused, or the page's read brings their note while it is open, and either way it is shown above the typed words, "Mark for follow-up" held until "Keep my words" or "Use theirs" ([a newer note](../../implementation/modules/vendor-notes.md#a-newer-note)).
   Cancel, the close, Escape and the scrim drop nothing: the typed words are in the notes block, unsaved.
   With words on the card not saved, Next, "Back to the queue", a verdict, Undo, a change on the card's own row in the reviewed list, unticking the follow-ups on a follow-up, the All view and leaving the review, by button or by key, first ask "Your note on <name> is not saved" ([vendor notes](../../implementation/modules/vendor-notes.md#leaving-words-not-saved)).
   "Stay" does none of it, "Drop it" and "Save it" carry it out once, and no card key acts while the question is open.
   A save still out is waited for first, the card's buttons disabled.
   A "Refresh" that would take such a card off, decided elsewhere, keeps it up with "This application changed since you opened it.".
   Until the vendor's notes have been read the box is not offered: "Loading…" stands in its place while they are on their way, and when they could not be read, what went wrong with "Try again".
   A follow-up marked then saves no note, and once the notes arrive the box opens on the note as it stands.
   Nothing closes it while it marks, and a refusal is said in it; leaving the review, or the All view's drawer going to another vendor, closes it, and an answer landing after says nothing in the next opening (T411, [dialogs](../../implementation/conventions/dialogs.md)).
   In the All view the dialog's closing, its refusal, the drawer's words that the application changed since and the re-read of the vendors' details belong to the opening the follow-up was sent from: the drawer reads the vendor's notes again, and the row takes the application, whichever opening the answer lands in, while the market it was given on is open (`markFollowUp` in [`ApplicationsAll.vue`](../../../front-end/src/components/application/ApplicationsAll.vue)).
   A follow-up waits out of the queue, and "Include the N follow-ups" brings them back; on its card "Followed up by" hands it to someone else.
   Taken in, the follow-ups are counted after the open applications, and someone who gives no verdicts walks them in that order; the server hands a verdict giver both kinds together, in arrival order, a chosen reviewer's own share first.
   The field names the recorded owner, or the person just chosen while a hand-over is being saved, and someone who gives no verdicts reads the owner as plain text, since the people a follow-up can be handed to are a verdict giver's list ([needs follow-up](../rules/needs-follow-up.md#where-it-is-kept)).
5. When the queue is empty: "All N reviewed", "Nothing left to review." (or "Nothing else to review; N need a follow-up.").
6. When a chosen reviewer's share is empty and others' are not: "Your share is done.", "N applications are left outside your share. You can help with them; each one's history will say you decided it." ("1 application is left outside your share. You can help with it; its history will say you decided it.") and "Help with the others", which goes on through the rest of the queue, "1 of N open", its word following what the rest holds as in step 1, each card dealt to another reviewer carrying the warning; an application dealt to them meanwhile is still handed to them first.
   Entering the review again forgets "Help with the others", so the reviewer starts on their own share.
   The N of "N applications are left outside your share" counts every application the queue holds outside their share, which is what "Help with the others" walks: those dealt to others, the follow-ups others own once the follow-ups are taken in, and any dealt to nobody.
   A card up outside their share while the share still holds some, as a verdict they undid comes back up dealt to another reviewer, is counted over the whole queue, "<its place> of N open" with N the rail's count, not the number outside the share.
   With the follow-ups taken in, that N adds them to the open applications and its word follows what the queue holds, "<its place> of N open or needing a follow-up", as in step 1.

Two reviewers at once are never handed the same card: the card a reviewer has open is held for them while they work on it, until they have been idle for five minutes and its lease runs out, and another reviewer reads "<email> is looking at this." on it; when every card left is open with someone else, "Every application left is open with another reviewer: …" with "Look again".
Leaving the review lets the held card go at once, not five minutes later.
A verdict on a card someone else changed since it was opened is refused on the card, naming them: "<email> approved this application since you opened it.", with "Back to the queue" ([ADR 0014](../../adr/0014-reviewers-claim-and-a-verdict-is-a-conditional-write.md)).
Beside it is what they decided, "Approved by <email>, <when>.", and the market is read again, so the rail's count already holds their verdict.
The refusal's words are wrapped as one item of that band, since an address's pieces (`EmailAddress`) would each be a flex item of their own.
The refused application stays on the card, as it now stands, until the reviewer decides it again or moves on, though it may have left the queue: the reviewer is owed the sight of what happened to it (`refusedOn`).
A verdict on a card whose answers changed since it was opened, by the vendor's own edit, a re-import or an organizer's update ([an update is kept beside the vendor's answer](../rules/an-update-is-kept-beside-the-vendors-answer.md)), is refused the same way, "Its answers changed since you opened it.", and the card shows the answers as they stand.
If they approved or rejected it, the card offers a verdict only to someone who may change one (below), and tells a reviewer it refuses the row's sentence instead.
A verdict on the card hands out the one after it in arrival order, even when Next had moved the reviewer ahead.
Someone who gives no verdicts walks the queue with Next and holds nothing, and is told when the card on screen is open with someone else.
Next is disabled while a verdict, an undo or a follow-up is saving, and otherwise only when no other card is left to walk to.
A reader's Next, alone under the card, stays a button's width at the card's end rather than a bar across it.
The card on screen is always the one the newest Next, verdict, refresh or load handed over, found by its id, even when the list read since does not hold it: an answer that comes back late, after a later one was asked for, never puts its card up (the Next race, E38/F07/S04), and a card decided between the server's read of the queue and its claim is never handed (T277 P4).
A card taken from the queue's place instead, when the list did not hold the handed one, would let a verdict land on an application nobody had handed over (T277 P4).
Taking the follow-ups in or out while a hand-out is on its way asks again of the walk as it is now, so a card marked for follow-up and taken straight back in comes up again, not "Every application left is open with another reviewer." (T151).
With no hand-out on its way, taking them in or out asks for the next card only when no card is up, or when the card held is one the queue now leaves out.
One by one keeps its list in step from each answer and does not read it again after a verdict, which would read every application once for each verdict of a session; it reads the list again on Refresh, when the reviewers are saved, and when nothing can be handed out, to say who holds what.
A hand-out whose deal dealt applications since the list was read has the list read again once its card is up, so a second arrival dealt to this reviewer, or to another, reads as dealt (T270); a card that read does not hold is still the card handed and stays up, and a failed read there leaves the list as it was.
`oneByOneHandsOutMyShareFirst.test.ts` holds that second read open, so the card it sees meanwhile is the one put up before the read answered.
The review loads its list when it comes into view or another market opens, never on the store's re-read of the same market, which follows every write, a verdict and a highlight's tick included: loading on each would put the reviewer back on the first card (`ApplicationMonitor.vue` watches `visible` and the market's id, each on its own).
An advisory appears when the form asks only the essential questions, since every card then reads alike; essential questions alone are still a form, so this is not the question of whether the market has one.
It always ends "The form is frozen for this market, so nothing can be added to it now.", with no check: it shows only once the list holds an application, and [the form locks at the first application](../rules/the-form-locks-at-the-first-application.md).
Covered by:

- `a-chosen-reviewer-decides.spec.ts`
- `a-note-names-what-it-was-edited-from.spec.ts` ("a colleague’s note saved while the follow-up dialog was open holds the mark")
- `a-note-not-saved-is-asked-about.spec.ts`
- `a-reviewer-holds-what-they-look-at.spec.ts`
- `a-verdict-says-who.spec.ts`
- `market-journey.spec.ts`
- `needs-a-follow-up.spec.ts`
- `one-by-one-hands-out-my-share-first.spec.ts`
- `result-and-review-read-cleanly.spec.ts`
- `reviewers-do-not-collide.spec.ts`
- `the-list-says-when-it-was-read.spec.ts`

## Undoing a verdict just given

**Status:** Works (read from the code as of E38/F10/S01: `undoing-a-verdict.spec.ts`, `undoingAVerdict.test.ts`, `undoingAVerdictInTheAllView.test.ts`, `test_undoing_a_verdict.py`).
The rule is [what each role may do](../rules/what-each-role-may-do.md#why): whoever gave a verdict takes it back within 2 minutes, whatever their role, while they may still give verdicts.
Both views offer it through one composable, [`front-end/src/utils/verdictUndo.ts`](../../../front-end/src/utils/verdictUndo.ts), and a row's and One by one's line is [`VerdictUndoLine.vue`](../../../front-end/src/components/application/VerdictUndoLine.vue).

1. One by one: the line under the counts, above the next card, is a polite live region, so a screen reader hears the verdict land without being interrupted, "<Approved|Rejected> <name> (<email>)." or "Marked <name> (<email>) for follow-up." (the email alone when they gave no name), with "Undo" and its key, Z.
   It stays for the window the server's answer gives (`undoSeconds`, the client keeping no copy of the window; a selection's answer carries it only when it wrote a verdict), or until the next verdict, which offers its own; a change from the reviewed applications offers none, and takes the one on offer away.
   The server gives a window only for a verdict on an application awaiting one: a verdict that changed one is put right with "Approve instead" or "Reject instead" ([I2](#i2-change-a-decision)).
2. "Undo" returns the application to what the server kept of it when the verdict landed, open, or needs follow-up marked and owned as it was, and puts it up as the card, held for the reviewer.
   With reviewers chosen it stays dealt to whom it was dealt while they may still review here, and is dealt to the next reviewer in turn otherwise, as a verdict undone after the reviewers were chosen or after its reviewer was removed is ([the review is dealt among chosen reviewers](../rules/the-review-is-dealt-among-chosen-reviewers.md), `an-undone-verdict-is-dealt-again.spec.ts`); the card says whose it is now.
   The undo's entry is recorded before the deal it waited for, so the history reads the undo first, and the answer reads the application after the deal, so its share is what the deal left.
   A follow-up whose owner the reviewer may no longer hand one to is not brought back: the owner has lost their role since, or, to a reviewer from outside the market's organization, is not named in its roles.
   The line says "This verdict can no longer be undone here: the follow-up it closed would come back to an owner you cannot see on this market. An Admin or the market's owner can change it.", in place of the review route's two refusals of an owner ("A follow-up's owner must have a role on this market." and "You can hand a follow-up only to someone named in this market's roles."), since an undo hands the follow-up to nobody.
3. A refused undo says why on the line in place of the button: "This verdict can no longer be undone here. An Admin or the owner can change it." past the window or on someone else's verdict, or who changed it since ("<email> approved this application since you opened it.").
4. The All view offers the same: a row's verdict in its drawer, on the line above its verdicts, and over the list once the drawer is closed; a selection's on its answer, "N applications approved." with "Undo", which reads "N applications undone; K skipped:" and each skipped one with why.
   A selection that changed any verdict already given offers no undo: the server answers no window for it.
   Nor does one where the All view's list no longer holds one of the applications it wrote.
   The selection's undo is offered once the re-read that ends its write has settled, so it holds each application as that read shows it.
   A row's and One by one's line is drawn as a notice, in the informational tint with a blue edge: it stands over the All view's rows and must not read as one of them.
   An undo of one verdict, done or refused as changed since, hands the application the server answered with to the view with the market the undo was sent on, so a view keyed by market takes it only while that market is open (T421).
   The screen reads the last action only: a row's verdict takes a selection's answer away.
5. The market's history records the undo as its own entry, after the verdict's: "<email> undid their verdict on <vendor>: Rejected back to Open" ([reading the market's history](reading-the-markets-history.md)).

The screens offer no undo after the window, and none of someone else's verdict: [I2](#i2-change-a-decision) is the way, for whoever the change row lets change one.
The story asked the line and the reviewed list to name the applicant's business too; they name the applicant and their email, as the All view and the import preview do (E38/F03/S01), and not the business name every form now asks: a verdict is given on a person.

## I2. Change a decision

**Status:** Works (walked live; the giver read from the code as of E34/F01/S01; who may change one as of E38/F06/S01: `changing-a-verdict-is-its-own-row.spec.ts`; the list's order and rows as of E38/F10/S01: `undoing-a-verdict.spec.ts`; the dialog as of T217 and its held order as of T262: `the-reviewed-list-opens-as-a-dialog.spec.ts`).
"Show N reviewed", beside the tally above the card, opens the "Reviewed applications" dialog over the card, which does not move.
It stands beside the counts so a past verdict is found without a scroll (E38/F10/S01), and the dialog is drawn beside the card, not in it, so a card that goes while it is open takes nothing with it.
It lists the decided applications, newest verdict first as it opens (those with no verdict time last, in arrival order), each by name then email with its verdict and who gave it, either address breaking as the history's addresses do ([reading the market's history](reading-the-markets-history.md#l6-read-the-markets-history)), and "Approve instead" on a rejection or "Reject instead" on an approval.
It shows 50 rows and "Show N more", and past 12 rows a field finds one by name or address, the dialog's top holding as the rows go; the words go when it closes.
The words are kept in the dialog and never in the address, which they would outlive.
"Approve instead" and "Reject instead" are quiet buttons beside the verdict, and never what the dialog opens on, which one stray Enter would press ([dialogs](../../implementation/conventions/dialogs.md#the-rules)).
**Changing a verdict is its own row of the table**, "Change a verdict, or overturn an automatic rejection" (default Admin), on top of giving one ([what each role may do](../rules/what-each-role-may-do.md)): "Approve instead" and "Reject instead", an automatic rejection's included, are offered only to someone it lets change one, and a reviewer it refuses reads its sentence once, above the list in the dialog: "Only an Admin or the owner may change a verdict or overturn an automatic rejection on this market."
A verdict is approved or rejected: deciding a follow-up is giving one, while sending an approved or rejected application back to needs follow-up is changing one, so the change row asks it too (E38/F06/S01).
A follow-up is not listed here: it is decided from its own card, or from All.
From Assignment on the list only reads.

A verdict changed in the dialog leaves it open, with the rows shown as they were and focus on that row's new button, the row keeping its place so the reviewer keeps theirs.
The pressed button goes with the old status, so focus waits on the row while the change is out and lands on the row's new button; left on the button it would fall to the page's body, with Tab starting over from the dialog's top (`changeVerdict`).
When the answer takes the row out of the list, as when someone reopened the application meanwhile, focus goes inside the dialog (`focusInside`), and a dialog closed meanwhile leaves focus where its closing gave it.
The order holds while the dialog is open: a changed row goes to the head of the list, as the newest verdict, at the next opening, and a row a re-read brings while it is open goes first.
What the server refuses is said in the dialog, and the card and the Undo line behind stay as they are.
Nothing closes the dialog while a change is out (T411), and the next opening starts clean.
Leaving the review or the market with the answer still out takes the card and the dialog away with it, so that answer is said nowhere, and the review reads its list again on coming back.
`changeVerdict` still hands `useDialogSubmit` a `late` handler, for a refusal answered after the dialog closed under it with the monitor still drawn: it would say "<email> was not changed: <why>" beside the card, naming the application since the card up is another one, and it is a defensive path: `MarketApplicationsTab.vue` draws the monitor only in One by one, the page draws that tab only while it is the active one, and `MarketFrame.vue` draws its slot only with a market, so leaving any of them unmounts the monitor.
An address in the refusal on the card that names who changed it, and beside it what they decided, breaks the same way.
A change that is written takes the undo on offer away ([undoing a verdict just given](#undoing-a-verdict-just-given)), and lets go a refused card only when it is that card's own application; any other card stays as it is.
While the dialog is open A, R, S, N and Z do nothing, it closes when the view stops being visible or another market opens, and closing gives focus back to "Show N reviewed" with the same application up.
A link opens it with no button pressed, so the dialog has nothing to give focus back to, and the close hands a focus left on the page's body to "Show N reviewed", where it would have started (`stopShowingReviewed`).
A link naming a reviewed application, as a refused assignment's does, opens the dialog with the words set to its address and its row marked, however far down the list it lies; closing clears the words.
Covered by:

- `automatic-rejections.spec.ts` ("the preview lists the rows a rule will reject, an import rejects them, and a reviewer overturns one")
- `changing-a-verdict-is-its-own-row.spec.ts`
- `the-all-view.spec.ts` ("a verdict changes while the review is open, then the drawer only shows it")
- `the-reviewed-list-opens-as-a-dialog.spec.ts`

## The All view

**Status:** Works (read from the code as of E34/F04 and E38/F05: `the-all-view.spec.ts`, `the-list-says-when-it-was-read.spec.ts`; Export, E42/F01/S03: `exporting-from-the-applications-tab.spec.ts`; the reviewer and the warning, E38/F07/S03: `rows-name-their-reviewer.spec.ts`; "Assigned to", E38/F07/S04: `the-all-view-opens-on-my-share.spec.ts`; the search and the pages, T223: `lists-at-scale.spec.ts`).

1. "All" lists every application by name and email, its highlighted answers on one line, its status, who gave the verdict, with reviewers chosen whose share it is ("Reviewer: <email>", "Reviewer: you", or "Reviewer: not dealt yet" for one in nobody's share), "Followed up by <email>" and who has it open.
   The highlighted answers and the status lines share the row's room; with no highlighted answer in any listed row, the rows hold no column for them, so the status lines take that room rather than wrap beside an empty band (`theAllViewsRowsUseTheirRoom.test.ts`).
   With one, every row keeps the column, so the rows line up; the highlighted answers shorten to one line with an ellipsis.
   On a window wider than 640px the name's column takes a third of the row, or up to 14rem where that is wider, so a long name keeps one line at a desk (`the-all-view.spec.ts`), the highlighted answers never take less than 8rem, and the status lines never less than 22rem or two fifths of the row, whichever is narrower.
   The search, the statuses, Mine and "Assigned to" stand on one compact line with a rule under it, pinned flush under the toolbar from 1024px, so neither moves as the rows scroll; on a phone it scrolls with the page and the statuses wrap a small step apart (T466).
   Past 12 applications the search stands first on that line, its placeholder "Find by name or address", the same words as its label, which only a screen reader hears, finding by the legal name, the preferred name, the business name or the address, capitals aside, within what the filters leave; its words are [in the address](../../implementation/conventions/every-market-page-has-an-address.md) as `?search=`, so a refresh and a link keep them and Back leaves the page rather than stepping through them.
   The list is a [list frame](../../design-system.md): 50 rows, then "Show 50 more", which hands the focus to the first new row, and a line saying how much is shown, "Showing 50 of 110 (359 in all)", or "110 of 359 applications" with every row drawn, small and 4px over the first row, reading as the list's; with no line of the open review's and no Select all over it, it stands 12px under the line's rule.
   A filter or new words fold it back to 50; a verdict, the half-minute re-read and Refresh hold the place.
   With no row to show it says "No applications received yet." on a market with none, and "No application matches." where the filters or the words leave none: All is the view the tab opens on, so nothing having come in is said apart from nothing matching (E38/F05/S01).
2. The statuses, one joined control named "Filter" for a screen reader: "Any status", "Open" (every application not decided yet, `?status=undecided` in the address, which it had under its earlier name "To review"), "Needs follow-up", "Approved", "Rejected"; then "Mine: the follow-ups I own"; what Open and Needs follow-up mean is the statuses' description, read by a screen reader, not shown.
   Each filter but "Any status" is decided by the served review state alone, so the Stats tab counts them from the server's counts by state.
   With reviewers chosen, "Assigned to" beside them narrows the rows to one reviewer's share, decided applications included: "Me" (offered only to a chosen reviewer) and "Anyone" lead its list, and the other reviewers follow under "Reviewers", kept in the address as `?reviewer=me`, `anyone` or the address.
   It is a field that finds a reviewer by typing part of their address, "Me" by the reader's own address too, its list laid over the rows; words only search, so the rows stay the chosen share until another is taken, and the arrow keys move, Enter takes and Escape names the choice again.
   With none in the address it is "Me" for a chosen reviewer, who lands on their own share, and "Anyone" for everyone else, an Admin overseeing the review among them; an address naming nobody chosen reads as that default, and the reader's own address as "Me".
   Taking the choice it already holds writes nothing, so a default stays out of the address.
   A share holds the follow-ups its reviewer owns on another's share too ([a follow-up is in its owner's share too](../rules/the-review-is-dealt-among-chosen-reviewers.md#why)), so "Me" with Mine lists every follow-up the reader owns (`allViewApplications` in [`front-end/src/utils/reviewQueue.ts`](../../../front-end/src/utils/reviewQueue.ts)).
   It narrows together with the status filter and Mine, so the count line, Select all and the ticks follow what it shows; with no reviewers chosen it is not there and every application shows (`assignedTo` in [`front-end/src/utils/reviewers.ts`](../../../front-end/src/utils/reviewers.ts)).
3. A row opens the [vendor drawer](vendor-drawer.md) with the application's status and Reject, Needs follow-up and Approve above its tabs; on an application already approved or rejected, only for someone who may change a verdict, and a reviewer the change row refuses reads its sentence there instead.
   A verdict or follow-up given there is written although another reviewer has the card open, and lets their hold go, since a claim never refuses a verdict ([ADR 0014](../../adr/0014-reviewers-claim-and-a-verdict-is-a-conditional-write.md)), while a selection (item 4) leaves such a row out.
   The drawer names the application's reviewer as its row does, and on an open application or a follow-up dealt to another reviewer and not in the reader's share warns someone who may decide it above the verdicts, as One by one's card does (I1).
   Its "Update info" updates the vendor's answers: the row takes the application as saved at once, so a verdict given in the drawer next is on the answers just saved, and the list is read again (T270).
   When a re-read was already out as the update was saved, taking the saved application into the list has overtaken it and asked again, so the view asks no second one (`useServerRead`'s `adopt`).
   A verdict the server refuses is said in the drawer, above its verdicts; where someone decided the application first, or its answers changed, the row and the drawer take the application as it stands, with its status and who gave the verdict (E34/F03/S01).
4. Tick rows and give one verdict to the selection: "N applications selected", then Reject, Needs follow-up or Approve, confirmed by count ("Approve N applications?"): "Each is written only if it is still as you see it here; any that another reviewer has changed or has open is skipped, and said so."
   "Select all" ticks every row on screen, and none the filter, Mine, the words or the cap leave off, reading "Select all 50 shown" while the cap leaves some; it leaves the rows another reviewer has open, and says so ("N applications not selected: another reviewer has them open."), counting only the rows on screen.
   For someone who may not change a verdict it leaves the rows already approved or rejected too, in a clause of their own: "N applications not selected: another reviewer has K open, and M already have a verdict, which only an Admin or the owner may change.", naming whoever the market's table lets change one (`notSelectedLine` in [`front-end/src/utils/reviewQueue.ts`](../../../front-end/src/utils/reviewQueue.ts)).
   A row another reviewer has open that is also approved or rejected is counted once, among those open (`selectAll`).
   What it says it left out is dropped at the next tick, at Clear, and at a change of the filter, Mine, "Assigned to" or the words, since it was said of the rows then shown; and it never counts more than the rows on screen still held or decided, so a re-read that shows a row let go, or gone, says fewer (E38/F05/S02).
   A row another reviewer has open cannot be ticked, nor, by someone who may not change a verdict, one already approved or rejected, whose reason the list shows once above its rows, unless what Select all left out says it already, and which each such row's tick gives a screen reader as its name; a filter or words that hide a ticked row untick it, as does a fold back past it, and so, for someone who may not change a verdict, does a re-read that shows it decided meanwhile, since deciding it is a change now.
   A follow-up given to a selection is owned by the reviewer who gave it.
   Nothing closes the confirmation while it decides, and a second press decides nothing more; a refusal is said in it and gone at the next opening, and another market's list closes it (T411).
   When any ticked row is an open application or a follow-up dealt to another reviewer and not in the reader's share ([a follow-up is in its owner's share too](../rules/the-review-is-dealt-among-chosen-reviewers.md#why)), the confirmation adds "K of them are dealt to other reviewers; their history will say you decided them." (or "1 of them is dealt to another reviewer; its history will say you decided it.").
5. The answer: "N applications approved; K skipped:" and each skipped one with why ("<email> has it open.", "Already approved.", who changed it, or the change row's sentence for one already decided).
6. "Export", at the toolbar's end after Refresh, opens the vendor export on the filter, Mine and the words, never on "Assigned to" ([J15](vendors.md#j15-export-the-vendors-to-a-csv)), in every phase the view shows: "Open" as Open, a verdict as its status, "Approved" with Added by hand too, since the All view lists a vendor added by hand as approved, and Mine as the follow-ups the one exporting owns.
   Its search reads business names as the view's does, so a vendor the words found by the name they trade under is in the file.
   So the review's lists (approved, rejected, needs follow-up) leave as a CSV before assignment as well as after.
   Export is the table's Export CSV row (E39/F01/S02), so the toolbar shows the button only to someone that row lets.

A selection is only ever the rows ticked, one by one or by Select all, which ticks the rows on screen: each is in front of the reviewer and counted in the confirmation, and nothing past them is decided.
The rows on screen are the pages drawn so far, which `ListFrame` hands the view at each draw (`drawn`) and which Select all, what it says it left out and the ticks all read, so a row past the cap is neither ticked nor decided until the reviewer has asked for it.
Nothing approves every match past what is on screen, since the solver finds seats only for vendors whose applications are approved (`approved_solver_vendors` in `back-end/assignment/vendor_input.py`).
The list is read again every 30 seconds while the tab is in view, which moves its "Updated" time too, and not while a verdict is being written or a read is already out, which it would only overtake; every verdict given from it, and every Refresh whose read of the list lands, re-reads the market, so the rail's count moves.
The half-minute re-read is there so that who holds what and what others decided show without a reload: a selection's verdict skips a row someone else has open, but the row should not offer the tick in the first place (E34/F03/S02).
A re-read that fails, the half minute's as well as Refresh's, keeps the list and says "Could not refresh. The list is as it was last read." beside Refresh until a read lands.
A first read of a market that fails, after a move to it as on opening it, has no list to keep: the page says why, with "Try again", and draws no rows and holds no ticks.
The list is one keyed read ([`useServerRead`](../../../front-end/src/utils/useServerRead.ts)): moved to another market, it says "Loading applications…" at once, never the last market's rows, and an answer or a refusal for the market left never lands on this one.
Each verdict, follow-up, selection's verdict and undo holds the list while it is written, so a re-read asked before or during it never shows the application as it was, and each ends in one re-read of the list; one answering after a move to another market says and offers nothing there, and a move withdraws the Undo and the selection's done line the last market's verdict offered (`aVerdictIsNeverUndoneByAnOlderRead.test.ts`, T421).
The Undo is withdrawn because one pressed after the move would be sent to the market now open; the move closes the confirmation and clears those lines on the change of the list's key, and asks no read of its own.
A verdict written from the drawer also reads the vendor's details again (`useVendorDetails`), which asks for the applications too, so that test counts two reads of the applications for one such verdict.
The test answers each read with what the server held when the read was asked, so a held read answers stale, as one the server served before a write does.

## Dividing the review

**Status:** Works (read from the code as of E38/F07/S04: `choosing-reviewers-deals-the-open-applications.spec.ts`, `removing-a-reviewer.spec.ts`, `each-arrival-is-dealt.spec.ts`, `a-chosen-reviewer-decides.spec.ts`, `rows-name-their-reviewer.spec.ts`, `the-all-view-opens-on-my-share.spec.ts`, `one-by-one-hands-out-my-share-first.spec.ts`; the served share and "not dealt yet" as of T452: `a-card-in-nobodys-share-waits-to-be-dealt.spec.ts`, `reviewers.test.ts`).
The rule is [the review is dealt among chosen reviewers](../rules/the-review-is-dealt-among-chosen-reviewers.md).

1. A "Reviewers" panel sits under the line on where the market stands, under the review's tools, while the review is open, and is gone from Assignment on ([`ReviewersPanel.vue`](../../../front-end/src/components/market/ReviewersPanel.vue)).
   It says the chosen reviewers in one line, "12 reviewers: a, b, c and 9 more" ([`NameList.vue`](../../../front-end/src/components/NameList.vue)), "(you)" beside the reader's own address ([`ReviewerName.vue`](../../../front-end/src/components/market/ReviewerName.vue)); with three or fewer it names them all and has no button, and with none it says "No reviewers chosen. Everyone reviews first come, first served."
   A reviewer who no longer holds a role on the market, or whose role the market's table no longer lets be chosen, is never folded out of sight: such reviewers are named first, each marked "Can no longer review here", and when more of them are folded the line ends with how many ("2 more can no longer review here").
   Those who can no longer review here come first and the rest after, each in the order they are dealt to.
   The panel's title is an `h2`: the page's `h1` is the market's name in the app bar, and the tab has no heading over the panel.
2. Someone who may choose reviewers (an Admin or the owner, by default) is offered "Choose reviewers", or "Change reviewers" once some are chosen; anyone else reads the panel without it.
   "and 9 more" opens that same dialog for someone who may choose, whose chips are every reviewer, each who can no longer review here saying so; for anyone else it opens a read-only "Reviewers" dialog listing every reviewer, in the line's order, with "(you)" and the mark, closed by Close or Escape, focus going back to the button.
3. It opens a dialog: "Saving deals every open application again among the reviewers you choose. Decided applications stay where they are, and so do follow-ups, unless their owner is no longer a reviewer.", then the current reviewers as chips above a field that finds anyone else the reader may choose by typing part of their address (the reader's own reads "(you)" on its chip and "You" in the list, and a reviewer who can no longer review here says so on both), and the hint "Choose no one and everyone reviews first come, first served. You can choose reviewers later from the Applications tab." ([`ReviewerPicker.vue`](../../../front-end/src/components/market/ReviewerPicker.vue)).
   A chip's remove button or Backspace in the empty field takes someone off; opened past 50 matches, the list draws the chosen first, then the rest up to 50, and says how many more there are.
   The current reviewers are offered and chosen even when the reader is not offered them, so saving without touching one keeps them, and nothing else is chosen by default.
   Addresses compare case-folded, so each is offered and shown in one spelling and one person never stands twice.
4. "Save reviewers" deals every open application among the chosen people, re-reads the market, closes, and re-reads the open view's list; a refused save keeps the dialog open with its error.
   The tab counts the saves and hands the count to the open view (`dealt`).
   The All view reads its list again as it moves: its re-read overtakes one already out, so the list reads whose share each application is in as the deal left it, and while a verdict given in its drawer is being written it asks none, since that write ends in a re-read of its own.
   One by one reads its list again too, unless a refresh of its own is out or a verdict, an undo or a follow-up is saving.
   Until the market's re-read answers the dialog says "Saving…", with Cancel and its close control disabled, and no close takes it, so no press behind it can open the dialog on the team before this save, which a further save would write back.
   A re-read that fails in transit closes the dialog too, since the save landed; the line behind it still says the team before, until a read lands, and until then the dialog opens on the team saved, through a tab switch too.
   Browser history can still take the panel from under an unanswered write, and the write goes on: a panel drawn before it answers puts the dialog back on "Saving…", on the team being written, and closes it or shows the refusal as the first would have.
   A refusal that answers with no panel drawn is shown to no one, and the line still says the team before.
   A save from "and 9 more" that leaves three or fewer takes that button away, so focus goes to "Change reviewers" or, with none left, "Choose reviewers".
   A dialog put back was opened by no button on the page, so closing it moves focus there too.
5. The people offered are those whose role the row "Be chosen as a reviewer, and then give verdicts and follow-ups" lets be chosen (any role, by default); once chosen, they give verdicts and follow-ups on any application, a Viewer included, and the frame no longer says the market is read-only to them.
6. The same picker is offered as an own-form market opens applications, and in a Google Form market's first import, on its preview step, so the reviewers can be chosen before the first application arrives ([taking applications](taking-applications.md#h1-open-applications), [the import](import.md#h2a-first-import-everything-maps)).
7. Deciding someone else's share is not refused, to anyone who may give verdicts: every row and card of an application in someone's share names its reviewer, and an open application or follow-up dealt to someone else and not in the reader's share carries the warning on its card, in its drawer and in a selection's confirmation, every time and never as a dialog to click through (I1, [the All view](#the-all-view)); the words are [`front-end/src/utils/reviewers.ts`](../../../front-end/src/utils/reviewers.ts)'s.
   A reader who decides nothing sees the reviewer's name only, and with no reviewers chosen none of it shows.
   One in nobody's share reads "Reviewer: not dealt yet" and warns of no one, though it may still carry the address of a reviewer since removed: an open one dealt to a reviewer taken off the team, or that arrived while nobody chosen could review, and a follow-up whose owner holds no role on the market and whose reviewer is not chosen (`a-card-in-nobodys-share-waits-to-be-dealt.spec.ts`).
   A follow-up whose owner holds no role but whose reviewer is chosen waits for the deal too, yet is still that reviewer's share, so it names them and warns of them (`reviewers.test.ts`).
   The line names the first address of the share the server serves, as the warning does, so a follow-up whose reviewer was removed names the owner it stays with, never the removed reviewer.
   A chosen reviewer who can no longer review here keeps their share, named as before, until an Admin takes them off.
   The reviewer's address in the warning and in "Reviewer: <email>" breaks as the history's addresses do ([reading the market's history](reading-the-markets-history.md#l6-read-the-markets-history)).
8. Each chosen reviewer lands on their own share: the All view opens on "Assigned to: Me", and anyone else's share, or everyone's, is a choice of the same filter away ([the All view](#the-all-view)).
9. One by one hands a chosen reviewer who decides their own share first, in arrival order, and once it is empty says so and offers the rest with "Help with the others" (I1); when what is left of it is open with someone else, it says that instead, under "N in your share": "Every application left in your share is open with another reviewer: …".
   Anyone else, or everyone with no reviewers chosen, walks the whole queue.
10. Every screen of the review reads whose share an application is in, whether it is decided and whether it waits for the deal from the review state the server serves on it, never from its stored status ([the served review state](../../implementation/data/application-document.md#the-served-review-state)): the queue, the follow-ups and the reviewed list, the tally's approved and rejected counts, the All view's filters and "Assigned to", the reviewer lines and the warnings, so an application stored at an old spelling of open, or at a status the old offers flow left behind, is counted where the server reads it.

## I3. Choose what leads the card

**Status:** Works (walked live).
"Choose what leads the card" on a card opens a dialog of the highlights ([F3](form-tab.md#f3-what-a-reviewer-reads-first)) over the card, where they used to unfold between its answers and its verdict buttons (T217).
Each tick is saved as it is made, so the dialog has one Done and no Cancel, which would promise an undo the ticks do not have.
On a phone the dialog is as tall as its ticks need, up to the window less its gutter, with its title and Done pinned and the ticks scrolling between them, rather than the window's height every other long dialog takes ([dialogs](../../implementation/conventions/dialogs.md#the-rules)).
A tick that cannot be saved is taken back and said in the dialog, or on the page if the dialog has closed by the time it fails, beside whatever the card already says, such as who decided it first.
The page says it once, however many ticks fail that way (`sayBesideTheCard`), and closing the dialog forgets what a failed tick said in it, so the next opening starts clean.
Done, the close, Escape and the backdrop each close the dialog, with focus back on the button and the same application up: a tick changes what the card leads with, never which application it is.
With the dialog open, A, R, S, N and Z do nothing to the card, and a key held for a card still arriving does not play behind it: a verdict says it did not count, and a Z leaves the undo on offer.
The dialog closes when the view stops showing, when another market opens, and when the person may no longer change the form.
Left open, it would come back with the view and keep the keys from a card it no longer lies over.
It is drawn beside the card and not in it, so a card that goes while it is open takes nothing with it.
The button is quiet, small underlined text under the notes: a reviewer comes to the queue to judge applications and reaches for this once.
Covered by:

- `choosingWhatLeadsTheCard.test.ts`
- `review-highlights.spec.ts`
- `the-market-on-a-phone.spec.ts`

## I4. Enter the review

**Status:** Works (read from the code as of E38/F04/S01 and E38/F07/S02: `market-journey.spec.ts`, `every-move-lands.spec.ts`, `open-applications-offers-the-reviewers.spec.ts`, `the-first-import-offers-the-reviewers.spec.ts`).
An own-form market enters by "Open applications", which offers someone who may choose reviewers the choice in the same step, so the review is divided from the first application ([taking applications](taking-applications.md#h1-open-applications)); a Google Form market by its first import, confirmed and written, whose preview step offers the same choice of reviewers ([the import](import.md#h2a-first-import-everything-maps)), and which takes the move itself, so the import's done step reads "This market is now in Review: …" and leads to the review with "Go to the review" ([review needs an import](../rules/review-needs-an-import.md)).
Covered by:

- `every-move-lands.spec.ts`
- `market-journey.spec.ts`
- `open-applications-offers-the-reviewers.spec.ts`
- `the-first-import-offers-the-reviewers.spec.ts`

## I5. Begin assignment

**Status:** Works (walked live; the follow-up blocker read from the code as of E34/F02/S01).
From Review or Applications, "Begin assignment", disabled before the click with the rail naming the first blocker:

- any application undecided or needing a follow-up: "N applications are still open and N applications need a follow-up. Every application must be approved or rejected before the market can enter Assignment.", with "Finish deciding" leading back to the review;
- none at all: "There are no applications for this market. …";
- an approved applicant named a tier with no tables, naming the tier and the applicants;
- a hand placement names a seat the plan no longer has ([J10](placing-by-hand.md#j10-a-pin-the-plan-no-longer-holds)).

It lands on the Assignment tab's Settings page, and the verdicts settle there; an own-form market's application page closes with it.
Covered by:

- `needs-a-follow-up.spec.ts`
- `phase-state-machine.spec.ts`
- `placement-pins.spec.ts`

## I6. Bring in a late export

**Status:** Works (read from the code as of E38/F04/S03: `a-late-export.spec.ts`).
On the Google Form path, More…, "Redo import": the import reads the whole responses file again, and the market stays in Review ([H2j](import.md#h2j-import-after-review-has-begun)).
Covered by:

- `a-late-export.spec.ts`

Publishing the results, I7, is a step of the assignment: [the assignment and its result](assignment-and-result.md#i7-publish-results).

## The rules it obeys

- [Verdicts settle on entering assignment](../rules/verdicts-settle-on-entering-assignment.md).
- [Needs follow-up](../rules/needs-follow-up.md): the third verdict, with an owner.
- [The review is dealt among chosen reviewers](../rules/the-review-is-dealt-among-chosen-reviewers.md): each open application in one reviewer's share, once reviewers are chosen.
- [Automatic rejections](../rules/automatic-rejections.md): the applications a rule rejected arrive decided, with the reason.
- [Review needs an import](../rules/review-needs-an-import.md): on the Google Form path, the first import and Redo import.
- [What each role may do](../rules/what-each-role-may-do.md): verdicts and follow-ups are an Editor's, moves an Admin's.
- [An applicant never reads a verdict early](../rules/an-applicant-never-reads-a-verdict-early.md): nothing decided here reaches the applicant until the results are out.
- [An archived market is read-only](../rules/an-archived-market-is-read-only.md).
- [Vendor notes](../rules/vendor-notes.md): the card shows the vendor's request among their answers and the notes below them.
- [An update is kept beside the vendor's answer](../rules/an-update-is-kept-beside-the-vendors-answer.md): the card and the All view read an updated answer in its place.

Its gaps worth a spec are in [walking the flows](../../implementation/testing/walking-the-flows.md#coverage-map).

## Superseded

- Imported applications were first to be approved with a bulk-approve action in the old monitor (wayfinding/v0-1-0/map), and how it should look was asked (wayfinding/v0-1-0/08).
  A walk of a real 232-row export showed the card carried nothing to decide on, so the question was closed unanswered and replaced by what a reviewer must see (wayfinding/real-market-readiness/04).
- That answer chose triage with no bulk action at all, so no application could be approved without being looked at (wayfinding/real-market-readiness/04), and bulk approve was ruled out again, twice (wayfinding/readable-journey/map, wayfinding/claims-and-room/map).
  The organizers asked for bulk verdicts, and the All view gives them, on ticked rows only, confirmed by count and written only where each is as the reviewer saw it (brain-dump/2026-10-19#10, E34/F04).
  On the 2026-10-29 walk Daniel chose to add "Select all", which ticks the rows the filter shows under that same count and conditional write (E38/F05/S02).
- Its third verdict, Skip, became "Needs follow-up", a stored status with an owner, beside "Next", which passes over a card and decides nothing (brain-dump/2026-10-19#9, E34/F02/S01).
  A card passed over stays in the queue, so the count of what is left to decide stays true.
