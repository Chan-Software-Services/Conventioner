---
layer: business
kind: rule
describes:
  - back-end/api/markets.py#follow_up_owner
  - back-end/api/permissions.py#follow_up_owners_for
  - back-end/api/permissions.py#people_with_market_role
  - back-end/application_status.py#deal_follow_up
  - back-end/application_status.py#hand_on_follow_up
  - back-end/guards.py#AllApplicationsReviewedGuard
  - front-end/e2e/needs-a-follow-up.spec.ts
  - front-end/src/assets/types/datatypes.ts#ApplicationStatus
  - front-end/src/components/application/FollowUpDialog.vue
sources:
  - brain-dump/2026-10-19#9
  - brain-dump/2026-10-19#21
  - brain-dump/2026-10-19#22
  - E34/F02
  - E34/F02/S01
  - decision/2026-10-22
  - E38/F06/S01
  - E38/F07/S02
  - E38/F07/S03
  - E38/F12/S01
---

# Needs follow-up

"Needs follow-up" is a stored status a reviewer gives an application that cannot be decided until someone reaches out to the vendor; it has an owner, and it blocks Begin assignment as an undecided application does.
It is marked like a verdict, by someone, and the application waits out of the review queue until it is approved or rejected.

The front end declares `ApplicationStatus` in [`datatypes.ts`](../../../front-end/src/assets/types/datatypes.ts).

**Serves:** [Reviewing applications as a team](../intents/reviewing-applications-as-a-team.md).

## Why

An application that needs a question answered cannot be approved or rejected yet; passed over, it is found again only by chance, and nobody knows whose it is to chase.
A follow-up is a decision that the application cannot be decided yet, so it is recorded with who marked it and who will reach out, and the market cannot be assigned while one is open.
"Next" still passes over a card and records nothing.

**The owner is whoever marked it, unless they name someone else**, and it can be handed on at any time to anyone with a role on the market, by [the role rule](what-each-role-may-do.md): the people Manage market lists, and the market's organization's owner, admins and members, who can all see the market to work on it.
An organization's admins run its markets, so they review them too; an owner drawn from the market's own roles alone would leave the admin reviewing silently replaced by the market's owner, and refused when choosing themselves.
Members are included, as an explicit Viewer is.
**Who is offered them depends on who asks** ([decision of 2026-10-22](../../records/DECISION_2026-10-22.md)): someone in the organization - its owner, an admin or a member - is offered everyone above, while an Editor from outside it, there by a role on the market alone, is offered only the people the market's roles name, so the organization's addresses never reach a volunteer given one market.
The server takes as owner only the people that requester is offered.
[`needs-a-follow-up.spec.ts`](../../../front-end/e2e/needs-a-follow-up.spec.ts) drives such an Editor on the stack: the dialog offers the market's people alone, and a follow-up an organization admin owns still names them on the card.
Nothing is sent to the owner; the All view's "Mine" filter is how they find their follow-ups.

**A follow-up owned by a reviewer who is removed goes to another reviewer** ([the review is dealt among chosen reviewers](the-review-is-dealt-among-chosen-reviewers.md)): it is dealt with the open applications and handed to the reviewer it goes to, still needing a follow-up, and the history names who held it before; one whose owner was never a reviewer stays with them.
A follow-up waiting for the deal, handed on or marked as its application arrived, stays with its owner while they hold any role on the market, whether or not they may be chosen to review, so the person an organizer picked keeps it; once its owner holds none, the deal hands it on to the next reviewer in turn (T277).

**It is not undecided to the automatic rejections**: a rule never judges a follow-up, since a person has looked at it and decided it needs more.

**The applicant reads "Submitted"**, as for every other status, until the results are out ([an applicant never reads a verdict early](an-applicant-never-reads-a-verdict-early.md)); entering `assignment` needs every follow-up resolved, so none is left when they are.

## Who may

An Editor marks one, hands it on and resolves it, as with every verdict, and so does a reviewer chosen for the review, a Viewer included ([the review is dealt among chosen reviewers](the-review-is-dealt-among-chosen-reviewers.md)); marking an application already approved or rejected as needing a follow-up changes its verdict, so that is the row "Change a verdict, or overturn an automatic rejection" (default Admin, [what each role may do](what-each-role-may-do.md), E38/F06/S01); it settles with the other verdicts on entering `assignment` ([verdicts settle on entering assignment](verdicts-settle-on-entering-assignment.md)).
They name as its owner one of the people they are offered: everyone with a role on the market if they are in its organization, only the people the market's roles name if not.

## Where it is kept

- The status `needs_follow_up`, its giver in `verdict_by` and its owner in `follow_up_owner` are on [the application document](../../implementation/data/application-document.md#the-review-state); a person's verdict writes the owner with the status, and every other status clears it ([the transition table](../../implementation/data/application-document.md#the-transition-table)).
- It is marked through the verdict endpoint, and `PUT /markets/:id/applications/:id/follow-up-owner` hands it on (`hand_on_follow_up` in [`back-end/application_status.py`](../../../back-end/application_status.py), written only while the application still needs one); an owner must be someone `follow_up_owner` in [`back-end/api/markets.py`](../../../back-end/api/markets.py) finds among the people that requester is offered, the very list the market read serves them, and anyone else answers 400: "A follow-up's owner must have a role on this market.", or, to someone outside the organization, "You can hand a follow-up only to someone named in this market's roles." whoever the address belongs to, so the answer never tells them an organization address from a stranger's.
- The read of one market serves those people's addresses as `peopleOnMarket`, a fact [derived on the market](../../implementation/conventions/one-market-from-the-server.md) (`follow_up_owners_for` in [`back-end/api/permissions.py`](../../../back-end/api/permissions.py): to someone in the organization, `people_with_market_role`, the market's roles and then its organization's people, each once; to anyone else, the market's roles alone), and serves it only to someone who may give a verdict - an Editor or above, or a chosen reviewer, by the verdict's own gate - so a Viewer who is not chosen reads an empty list; Manage market lists everyone with access from its own key, `peopleWithAccess`, read through the same accounts, each looked up once ([managing who has access](../flows/ending-and-managing-a-market.md#l3-manage-who-has-access), E38/F12/S01).
- `AllApplicationsReviewedGuard` in [`back-end/guards.py`](../../../back-end/guards.py) ([the guards](../../implementation/modules/guards.md)) counts follow-ups apart from the open ones, both by the review state's owner (`undecided_counts`, whatever spelling an application is stored by), so Begin assignment's reason names them beside what is still open: "1 application is still open and 1 application needs a follow-up."
- [`FollowUpDialog.vue`](../../../front-end/src/components/application/FollowUpDialog.vue) asks who follows up, a [`SearchPicker`](../../../front-end/src/components/SearchPicker.vue) of one choice over `peopleOnMarket` (read through `verdictActions.ts`), found by typing part of an address and capped at 50 rows, with the reviewer chosen when they are among them, and what is needed; words that choose no one hold "Mark for follow-up" back, so a follow-up never goes to someone the field does not name (T204); the box of what is needed is [the vendor's note](vendor-notes.md) being written on that page, so it opens on words typed in the notes block, and is saved only when changed.
  When the read offers no one, the field offers the reviewer alone, so it names the owner that would be sent.
  The picker's label is drawn as the box's label below it is, in its size and ink and as far above its field, so the dialog's two questions read alike.
  Until the vendor's notes have been read (`unread` from `useVendorNotes`) the box is not offered: "Loading…" stands in its place while the read is out, and the failure's sentence with "Try again" when it failed.
  A follow-up marked then sends no note, and once the notes arrive the box opens on the note as it stands.
  It keeps the notes block's rules ([the words being written](../../implementation/modules/vendor-notes.md#the-words-being-written)): a box nobody typed in follows a note read again, and typed words stay; where a colleague has changed the note to words other than the typed ones, theirs shows above them and "Mark for follow-up" is held until the reviewer chooses.
  "Mark for follow-up" saves unsaved words first and marks nothing when they did not save, saying why.
  Cancel, the close, Escape and the scrim drop nothing: the words stay, unsaved, in the notes block.
  Its parent marks the follow-up and hands it the write's submission, so it holds while it marks and an answer after it was closed stays out of the next opening (T411).
  The box is offered only to someone the row "Write vendor notes" lets write them (`writesNotes` from `verdictActions.ts`): a chosen Viewer marks the follow-up without it, and no note is written, rather than being refused on the note after confirming (E38/F07/S03).
- On the review card's "Followed up by" (`ApplicationMonitor.vue`) anyone who may give verdicts gets the same chooser to hand it on, which writes as soon as someone is taken; a Viewer who is not chosen - whose `peopleOnMarket` is empty - reads the recorded owner as plain text (the address, or a dash when the application records none) instead of an empty control.
  The field always names the recorded owner: when they are not among the people this reader is offered - an organization admin with no market role owns it, and an Editor from outside the organization opens the card - they lead the list as its current choice, so the field never reads blank, and taking them again hands it to no one new.
  Words typed and let go hand it to no one, and a hand-on the server refuses says so while the field names the owner again (T204).
- Two reviewers marking one card at once meet [ADR 0014](../../adr/0014-reviewers-claim-and-a-verdict-is-a-conditional-write.md); a selection marked at once is owned by the reviewer.
- How it looks in the review is [I1 and the All view](../flows/review.md#i1-work-through-the-queue).

## Superseded

- The review's third verdict was Skip (wayfinding/real-market-readiness/04); it became this status, beside "Next" (brain-dump/2026-10-19#9, E34/F02/S01).
- The applicant was to read "under review" while a follow-up was open (brain-dump/2026-10-19#9); every applicant reads "Submitted" until the results are out, so nothing a reviewer or a rule does shows early (E36/F05/S01).
