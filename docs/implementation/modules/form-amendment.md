---
layer: implementation
kind: module
describes:
  - front-end/e2e/form-amendment.spec.ts
  - front-end/src/components/application/AmendFormDialog.vue
  - front-end/src/views/CsvImportView.vue#amendAvailability
  - front-end/src/views/CsvImportView.vue#readAmendForm
sources:
  - wayfinding/the-order-of-the-work/07
  - wayfinding/the-order-of-the-work/map
  - wayfinding/claims-and-room/map
  - wayfinding/claims-and-room/03
  - E20/F03
  - E20/F03/S01
  - E20
  - E38/F04/S01
  - E38/F02/S01
---

# The form amendment

[`AmendFormDialog.vue`](../../../front-end/src/components/application/AmendFormDialog.vue) fixes the application form from inside the import (E20/F03).
When the column mapping shows the form asked the wrong thing, the organizer used to follow printed instructions out of the import, losing their upload on the way; the dialog writes the form and the import keeps the file, the mapping and the step meanwhile.

## Sharp edges

**It writes through the one form writer**, `PUT /markets/:id/application-form` (`save_application_form`), the ordinary writer meeting the ordinary lock, so the D9 lock stays unbypassable ([the form locks at the first application](../../business/rules/the-form-locks-at-the-first-application.md)).
A Google Form market's first import runs while it is a draft ([ADR 0016](../../adr/0016-one-stage-for-applications-and-review.md)), the one phase the form is writable in, so no phase moves.
Once anything is imported the market is in Review and its questions are fixed; the import reads the lock the market read serves (`applicationFormLockReason`, `amendAvailability` in [`CsvImportView.vue`](../../../front-end/src/views/CsvImportView.vue)) and says it where the offer would have been, rather than offering and failing.

**It sends the revision of the form it read** (`formRevision`, which the view's `readAmendForm` reads with the form), as the form tab does, so a save from a copy older than the stored form is refused rather than replacing it ([the form's revision](market-write.md#the-forms-revision)).
On that refusal the dialog stays open on the server's sentence and emits `changed`, and the import reads the form again, so the dialog shows the questions as they now stand and its next save carries their revision.
Nothing closes it while it saves, and a save answered after it was closed and opened again, on another market, leaves the new opening alone: its write belongs to its opening, the market's id with `open` ([dialogs](../conventions/dialogs.md), T411).
The questions turned off follow the form read again too, with the one the import suggested turning off, so the next save never sends the refused copy's list over a colleague's change; the question being added is kept.
It says a save's refusal itself (`says: 'self'`), in its body under the form's own sentences and never in the shell's error line: the server is the authority on every refusal the dialog does not mirror, and its sentence is the one shown, "Could not save the form." where it gives none.

**It mirrors the one refusal an organizer can cause**: turning off every question the plan offers something for while adding none leaves a form that asks nothing, which could not enter Review (`FormHasFieldsGuard`), so the dialog says so before Save, naming the plan's questions that change turns off, never one the stored form turned off before ("Keep asking Section preference, or add a question.").
Save stays disabled for that change: the form write takes it, but the import would then refuse every row (`_asks_nothing` in [`application_write.py`](../../../back-end/application_write.py)), a dead end the dialog stops short of.
The first upload needs a date, so [`form-amendment.spec.ts`](../../../front-end/e2e/form-amendment.spec.ts) reaches that sentence by uploading onto an untiered plan of one date and taking the date away before the dialog opens, which reads the plan as it opens.
A form that asked nothing already, as stored (`alreadyAsksNothing`), is told so in the present tense while the change adds no question, in the warning's yellow rather than a refusal's red ([colour](../../design-system.md#colour)), and Save takes a change that leaves it so, as the form write does, since only the move into Review refuses such a form and the save leaves the import no worse.
It counts what the guard counts, `planDerivedAskedKeys` in [`essentialFields.ts`](../../../front-end/src/utils/essentialFields.ts), the mirror of `plan_derived_asked_keys`: the names and the business name, asked on every form, and the free request ask nothing, so counting them would keep the sentence from ever showing.
A stored form asks nothing when it has no question of its own and no essential question is left asked (`planDerivedAskedKeys`): the plan offers no dates and no tiers, and each ranking is either not offered (fewer than two sections, fewer than two table types) or was turned off before.
Either sentence shows only on a plan with no dates and no tiers, whose questions cannot be turned off, so the questions it names are the rankings alone: each one the plan offers, to ask again, on a form that asked nothing already, or only "add a question" where the plan offers none.

**It offers no key the save refuses**: it asks the builder's own key check (`fieldKeyError` in [`applicationForm.ts`](../../../front-end/src/utils/applicationForm.ts)), so a column headed "Submitted at" is told that `submitted_at` is the import's, before anything is sent (E38/F02).
The key follows the question's label until the organizer types in the key's field, as in the form builder (`updateLabel` in `FormFieldEditor.vue`), here cut at 40 characters, and here a key once typed in never follows the label again while the dialog is open, even when it is cleared.

**It answers both of the import's dead ends**: a column with nowhere to go, which adds a question for it, and a preference the Google Form never asked, which switches that question off.
It offers to switch off only a ranking or the request (`UNASKABLE_ESSENTIAL_KEYS`), and of those only what this market's plan asks ([what an import may leave unasked](../../business/rules/what-an-import-may-leave-unasked.md#why)).
After the save the import inspects the file again, so a new question is offered as a target and a switched-off one leaves the required list, and the organizer's own column choices and value decisions are put back.

**A jump through history closes it**, once the leave question the import asks over a mapping is answered Leave ([the CSV import](csv-import.md#sharp-edges)), as the router keeps the import's page for another market's import and `:market-id` follows the address while the form it holds does not, so a save would write the first market's form over the other's; the view's `watch(marketId, ...)` closes the dialog, and `openAmend` stops at an answer that comes after the jump.

**Its save records as the form builder's does**, one `change-form` entry of kind `form` in [the market's history](../data/history.md), since it is the same write.

## Why

- [The form locks at the first application](../../business/rules/the-form-locks-at-the-first-application.md): a form found wrong before the first import is fixed here, through the lock rather than around it.
- [What an import may leave unasked](../../business/rules/what-an-import-may-leave-unasked.md): switching off a ranking the Google Form never asked is the same save.

`front-end/e2e/form-amendment.spec.ts` pins it.

What the organizer does instead, when they leave the import to fix the form, is edit it on the form tab, which a draft allows ([F2](../../business/flows/form-tab.md#f2-custom-questions)).
The fix from inside the import, as the organizer meets it, is [H2e and H2f](../../business/flows/import.md#h2e-add-a-question-for-a-column-with-nowhere-to-go).

## Superseded

It was a back-end chain (`api/form_amendment.py`, E20/F03/S01) that walked a market from Import or Applications Closed down to draft, wrote the form and walked it back, with pre-flight over every hop and a resume for a walk that stalled between two; with one stage entered by the first import, no market reaches the import with no application except in draft, so the walk had nothing left to do (E38/F04/S01).

The glossary concept it serves: [Phase](../../business/concepts/phase.md).
