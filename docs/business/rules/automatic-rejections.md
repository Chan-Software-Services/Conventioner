---
layer: business
kind: rule
describes:
  - back-end/api/applications.py#judgeable_applications
  - back-end/api/markets.py#may_overturn
  - back-end/api/markets.py#rejection_rules_lock_reason
  - back-end/api/markets.py#save_rejection_rules
  - back-end/application_status.py#is_judgeable
  - back-end/rejection_rules.py
  - front-end/src/components/application/AutomaticRejections.vue
  - front-end/src/components/application/ChoiceConditions.vue
  - front-end/src/utils/rejectionRules.ts
sources:
  - wayfinding/november-2026-dry-run/map
  - wayfinding/rejection-visibility/map
  - brain-dump/2026-10-19#12
  - brain-dump/2026-10-19#24
  - E33/F03
  - E33/F03/S01
  - E33/F03/S02
  - E41/F01/S01
  - E38/F03/S02
  - E38/F06/S01
---

# Automatic rejections

An organizer may name answers that reject an application: an application that gives one arrives in review already rejected, with the answer as its reason, and an Admin or the owner may overturn it (the table's row "Change a verdict, or overturn an automatic rejection", [what each role may do](what-each-role-may-do.md)).
A rule's rejection is a real one, but it never touches a verdict a person gave, and its reason is the organizer's, never the applicant's.

**Serves:** [Reviewing applications as a team](../intents/reviewing-applications-as-a-team.md).

## Why

A real market rejects every applicant who will not agree to its no-show terms, or who is not one of the affiliations it accepts, and each of those was a manual rejection, one card at a time.
A rule does that work and says why on the card, so a reviewer spends their attention where judgement is needed and can still disagree.

**A rule names one choice question and the answers to it that reject.**
The question is one of the organizer's own selects, multi-selects or checkboxes, or an essential choice the market asks: the table choice, or the available dates.
A free-text answer has no fixed set of values, so no rule may name it; the tier preference is a grid of a tier per day, not one choice, so no rule names it either.
A checkbox's answers are "ticked" and "not ticked"; a question has one rule, naming every answer that rejects; a rule with no answer yet is kept and rejects nobody, so the organizer can pick the question first.
A question of 12 answers or fewer draws them as checkboxes, each one press and always in view; past 12 they are a field that finds them by typing, the chosen as chips, since "Keep all" on a large export leaves a question of over a hundred answers.

**A rule judges only what no person has decided**: the undecided applications, and those a rule rejected.
A person's verdict, an overturned rejection included, is never read, and neither is a follow-up.
An applicant's edit or a re-import that changes the answers under a person's verdict sends it back to undecided first, and the rules then judge it like any other; a rule's rejection stays one through changed answers, and the rules judge it again ([the transition table](../../implementation/data/application-document.md#the-transition-table)'s answers-changed columns, decision 9.1 of T277).
An application a rule meets is stored rejected, with the rule as its giver and the answer as its reason ("Answered “Half a table, shared” to “Table choice”", "Did not tick “I understand that no-shows”").
One a rule rejected that no rule meets any longer, because the rule or the answers changed, returns to undecided; once results are published it stands instead, since its applicant has read the outcome.
**Returning it overturns the rejection, so a person's write returns it only when the change row is theirs** (`may_overturn`, E38/F06/S01): someone the change row refuses (an Editor, by default) who narrows or removes a rule, takes a question off the form, updates a vendor's answer or imports leaves what the rules already rejected standing, with its rule and reason, and an Admin or the owner can overturn each one in the review.
An applicant's own save still returns it: they changed the answer the rule read, and nobody overturned a decision.
An applicant can change their answers only while applications are open, so a rejection that changing them undoes never reaches a seat.
An organizer may [update a vendor's answer](an-update-is-kept-beside-the-vendors-answer.md) in any phase, and the rules read the answers as updated, but an update is judged only while the review is open (`review_is_open`, the lock the rules' own save asks): from assignment on the rules have settled, so an update leaves a rule's rejection standing, since an application returned to undecided then is one no verdict could decide.

**A question the application holds no answer to meets no rule**: a checkbox added since it was written, or a column an import left out, is not an unticked box.

**The rules judge when something they read changes**: when the list is saved (every judgeable application of the market), when an applicant saves online (that application), when an organizer updates a vendor's info while the review is open (that application), and at the end of an import (the market, after any verdict the import sent back to review), whose result says how many the rules rejected.
Before an import writes anything, its preview judges the file's rows the same way and lists every row they will newly reject, with its reason, so an organizer checks the rules before they reject anyone ([importing a Google Form's responses](../flows/import.md#h2a-first-import-everything-maps)).
Every write is conditioned on the application being as it was read, so a reviewer's verdict that lands in between is never overwritten ([ADR 0014](../../adr/0014-reviewers-claim-and-a-verdict-is-a-conditional-write.md)).

**The reason is the organizer's.**
The review says "Rejected automatically: <reason>", and "Approve instead", offered to whoever the change row lets overturn it, overturns it, the verdict becoming theirs; the applicant reads "Submitted" whatever a rule decided ([an applicant never reads a verdict early](an-applicant-never-reads-a-verdict-early.md)), since a rule judges an application in the request that saves it, and anything more would tell them the moment they submitted.

**Choosing that no answer rejects is a decision of its own** (T206): an absent list and an empty one both mean no rule, and neither says anyone chose it, so the market keeps `noAutomaticRejections` beside the list ([the market document](../../implementation/data/market-document.md#the-fields-that-matter)), true only while there is no rule at all (one with no answer yet included, so a write never drops a rule it was not sent), and set false by any write that does not ask for it, so adding a rule replaces it.
A draft does not enter Review until the rules are decided, a rule that rejects an answer or "No automatic rejections" ([review waits on the review setup](review-waits-on-the-review-setup.md)): Review setup says the section is not decided and offers "No automatic rejections" as one click while no rule rejects an answer, which sends the empty list and so clears, in plain sight, a rule with no answer ticked, one that rejected nobody.

**The rules are served as they stand against the current form**: a rule on a question the form no longer asks, or an answer it no longer offers, is left out of what the market read serves and of the next save, so a form change never makes the list unsavable.

## Who may

An Editor writes the list (`PUT /markets/:id/rejection-rules`, the whole list at once), while the review is open, before Assignment and again after Back to review; from `assignment` on the rules are shown fixed, settling with the verdicts ([verdicts settle on entering assignment](verdicts-settle-on-entering-assignment.md)), and an archived market refuses anyone.
The fixed rules say why in the review's words, in their own subject: in Assignment before publishing, "The automatic rejections are closed while tables are allocated. To change a rule, choose Back to review under More… on the phase rail; tables are then allocated again."; once results are published, "The automatic rejections closed when results were published. To change who has a table, place or free a seat on Assignments."; on a Google Form market that went live, "The automatic rejections closed when the market went live." with the same way to change who has a table.
They are not gated by the form's lock: the form freezes at the first application, and the rules are worth most once applications are arriving.
Overturning what a rule rejected, whether by a verdict or by a save that returns it, is the row "Change a verdict, or overturn an automatic rejection" (default Admin), so an Editor's save changes what the rules reject next, never what they already rejected.
The form tab's line and the import's done line name who may overturn from the market's own table (`whoMayTake` in [`front-end/src/utils/permissionTable.ts`](../../../front-end/src/utils/permissionTable.ts)): "an Admin or the owner" until its owner changes the row.

## Where it is kept

- [`back-end/rejection_rules.py`](../../../back-end/rejection_rules.py) is the one statement of what a rule may say and how it judges: `Rulebook` builds the questions a rule may name and the rules as they stand, `prepared` refuses a write in the organizer's words (a 400 [client error](../../implementation/conventions/an-exception-never-reaches-a-client.md)), `rejecting` finds the first rule an application meets and words its reason, and `judge` applies them, returning a rule's rejection to undecided only when its caller says the writer may overturn one (`overturns`).
  `rulesDecide` in [`rejectionRules.ts`](../../../front-end/src/utils/rejectionRules.ts) is the front end's mirror of the rules half of `Rulebook.decided`, its caller asking `noAutomaticRejections` beside it: a rule decides only on a question the form still asks, naming an answer it still offers.
- `is_judgeable` in [`back-end/application_status.py`](../../../back-end/application_status.py) is which applications a rule may judge, and `judgeable_applications` in [`back-end/api/applications.py`](../../../back-end/api/applications.py) lists a market's; the giver (`{kind: rule, rule}`) and `verdict_reason` are stored on [the application document](../../implementation/data/application-document.md#the-review-state), and the reason is served to the organizer as `verdictReason` and never in an applicant's response.
- `save_rejection_rules` and `rejection_rules_lock_reason` in [`back-end/api/markets.py`](../../../back-end/api/markets.py); the lock takes the market and asks why the review is closed (`_why_the_review_is_closed`), as the verdicts' `review_closed_reason` does, and the market read serves `rejectionQuestions`, `rejectionRules` and `rejectionRulesLockReason`, so the step offers exactly what the write takes.
- The same write is the one writer of `noAutomaticRejections`: `{rules: [], noAutomaticRejections: true}` decides that none rejects, under the same lock; a flag that is not a JSON boolean is refused, and so is the flag beside a rule, in the organizer's words; it answers `{rejectionRules, noAutomaticRejections}` as stored, and the market read serves the flag, false when absent (`back-end/tests/test_the_review_setup_decisions.py`).
  `NO_REJECTIONS_BESIDE_A_RULE` is the refusal of "No automatic rejections" beside a rule (T206), one with no answer yet included: it is a rule the organizer is building, which the "none" would silently discard.
- Saving the rules judges every undecided application, and every one a rule rejected, again (E33/F03/S02), and what the rules returned to open waits for the deal (E38/F07/S03).
- A form write judges the rules against the form as it now is (E33/F03/S02): a question taken away judges nobody, and what it rejected is judged again.
  The write's history detail carries what the rules decided as it landed (`verdicts.counts`), and a write that changed nothing stays unrecorded, as the rules judged nothing new.
- The import judges at its end, and its preview judges without writing ([the CSV import](../../implementation/modules/csv-import.md)).
- Review setup saves them as it saves the highlights, through one composable (`useSavedOnTheMarket`, `front-end/src/utils/savedOnTheMarket.ts`).
- The write holds the phase it was judged on ([the market write](../../implementation/modules/market-write.md)): a save judged on an open review that lands after the review closed, or after an archive, is refused with [the market write's one sentence](../../implementation/modules/market-write.md#what-it-answers), stores no rule, judges no application and records nothing; the step then shows the rules the market holds.
- The organizer sets them on the form tab's Review setup ([F3](../flows/form-tab.md#f3-what-a-reviewer-reads-first), [`AutomaticRejections.vue`](../../../front-end/src/components/application/AutomaticRejections.vue)), and reads and overturns them in [the review](../flows/review.md#i2-change-a-decision).
  Review setup's decision ([review waits on the Review setup](review-waits-on-the-review-setup.md)) is drawn inside it through its `decision` slot, under the help, which explains the rules below it; once "No automatic rejections" is read back there (`noneReadBack`), a fixed empty list's "No answer rejects automatically." is not said a second time.
- A rule is drawn by [`ChoiceConditions.vue`](../../../front-end/src/components/application/ChoiceConditions.vue), the one condition builder, comparing the answers its question offers with `COMBOBOX_PAST`: past it a `SearchPicker` of several capped at 50, and where the rule is shown fixed only its answers, as chips in the picker's look with nothing to remove them, or "No answer chosen", with no field under them (T263), and an answer the form no longer offers a chip of its own words, named by the line under it; "Add a rule on" is a [`ChoiceField`](../../../front-end/src/components/ChoiceField.vue) counting every question the rules may name.
  It compares the count the question offers, never the count chosen, so a choice never turns the checkboxes into the field or back.
  A fixed condition past that count draws no field because a disabled one is an empty box that takes nothing, and its gone answer's chip looks like every other, so the line under it is what names it (`goneLine`).
  A condition whose question the form no longer asks stands under "A question no longer on the form": the question's label went with it, and its key is a slug nobody wrote to be read.
  Each long question's options are built once for a given `questions` (`answerGroups`), so a re-render hands its picker the list it already had, and the chips are keyed by the answer's value, since two chosen answers can read alike.
  Vue warns of a duplicate key only while it patches a list, past the items that match at its head and tail, so `automaticRejections.test.ts` draws the chips again, all new, before it looks for the warning.
  A ticked answer's checkbox is lined red on the rejections, where it rejects (`rejects`), and grey, as every chosen thing is, on a price group, where it meets the condition; one the form no longer offers is lined dashed and red on both.
  The Pricing card draws one builder per price group and passes each its `owner` ("in" and the group's label), read after the words of its Remove and Add buttons and of a long question's answers field, so two groups' are not named alike; the choice of the question to add ("Add a <noun> on") and the answers' checkboxes do not carry it.
  It is the builder a price group's conditions use too ([a price follows the table](a-price-follows-the-table.md#price-groups)); `Rulebook.met` judges a rule and a group's condition alike, and `Rulebook.broken` says a group's condition names a question or an answer the form no longer has, and the group keeps it, shown broken, where a rule's gone question or answer is simply left out.
- A save that changes the rules or `no_automatic_rejections` is recorded in [the market's history](../../implementation/data/history.md) (`rejection_rules`), counting the applications they rejected and returned, and said "decided no automatic rejections" when the flag turned true; a rule's verdict is never an entry of its own, so the write that judged counts it: the form, an applicant's save, an organizer's update of a vendor's info, an import.

## Evidence

The real November 2026 export is not in the repository, so the import's case is held by `test_an_import_writes_its_rows` and the preview's `TestThePreviewSaysWhoTheyWillReject` (`back-end/tests/test_the_rules_reject.py`) and `front-end/e2e/automatic-rejections.spec.ts` on a rule over the table choice, and the no-show checkbox by `test_an_unticked_agreement`.
