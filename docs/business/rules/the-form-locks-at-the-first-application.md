---
layer: business
kind: rule
describes:
  - back-end/api/markets.py#ApplicationFormLockedError
  - back-end/api/markets.py#application_form_lock_reason
  - back-end/api/markets.py#prepared_application_form
  - back-end/api/markets.py#save_application_form
  - back-end/guards.py#NoApplicationsYetGuard
  - front-end/e2e/helpers/seedApplication.ts
sources:
  - wayfinding/real-market-readiness/05
  - wayfinding/the-order-of-the-work/07
  - E03/F04
  - E20/F03
  - E21/F02/S03
  - E21/F03/S06
  - E31/F03/S02
  - E20
---

# The form locks at the first application

A market's application form may be edited only while the market is a draft and nobody has applied to it; once one application exists, by an applicant or by import, the form is fixed for good (the decision called D9).
The one exception is an operator's, never an organizer's: the [business name migration](../../OPERATIONS.md#moving-a-markets-business-name-question-to-the-built-in-field) takes a market's own business name question off its form once its answers are under the built-in key, and waits for the applications stage to be over where vendors apply on the market's page, since until its last step is done a vendor's save reads a moved answer as changed; a save from a page opened before it, which sends the old question, is refused, as [a vendor's save is held to the form they saw](a-vendors-save-is-held-to-the-form-they-saw.md) says.

**Serves:** [Vendors come in from the organizer's own Google Form](../intents/vendors-come-in-from-the-organizers-own-google-form.md) and [Vendors apply on the market's own page](../intents/vendors-apply-on-the-markets-own-page.md).

## Why

An applicant answers the form as it stands; a question that moved after they answered would leave their answer meaning something they never said, or a required answer they were never asked.
The form is editable in `draft` alone, and the way back to draft (`applications -> draft`) is open only while no application exists (`NoApplicationsYetGuard`).
That guard is not redundant with the lock: the lock runs when the form is written, the guard when the market moves, and applicant submission is gated to `applications`, so a count of zero is stable in `draft` and a race while applications are open; gating the going back is what makes the lock race-free.
A form found wrong after leaving draft, while nobody has applied, is fixed by Reopen for editing; after the first application nothing changes it.
A Google Form market's first import runs in draft, so the import fixes its form there through [the form amendment](../../implementation/modules/form-amendment.md), before the first application, and moves no phase to do it.
Writing a question in place from the import, while applications are open, was rejected: it carries the same race, and it would be a second writer of the form.

## Where it is kept

- **`application_form_lock_reason()`** in [`back-end/api/markets.py`](../../../back-end/api/markets.py) is the one source of truth: the archived reason on an archived market, the path's own words outside `draft` (a CSV market's form is "the questions" its imports are mapped onto), and the count of applications in `draft`.
  It rides on the market read as `applicationFormLockReason`, so the form builder reads the lock from the market it holds.
- **`Market.application_form` is written through one judgement, `prepared_application_form`**: the lock, then the validator ([the market document](../../implementation/data/market-document.md#the-fields-that-matter)).
  `PUT /markets/:id/application-form` (`save_application_form`) writes it alone, answering a lock with a 409 (`ApplicationFormLockedError`, a `ConflictError`), and [the CSV start](../../implementation/modules/csv-proposal-and-start.md)'s confirm writes it in one update with the plan and the mapping.
  The save writes the questions and the unasked essentials alone and holds the phase, the frozen offering and the form's revision as it read them, so a save judged before the first application, or before Open applications, that lands after it is refused with the market changed rather than changing the questions under an applicant ([the form's revision](../../implementation/modules/market-write.md#the-forms-revision)).
  That shared judgement is what makes the lock unbypassable; do not add a writer that skips it (the whole-market PUT that did is deleted, E21/F03/S06).
  `POST /markets` may carry a form, which runs through the same validator; `prepared_plan` is the plan write's equivalent.
- `write_application_form` judges and stores the form on a market the caller loaded and asked, and answers it as stored with what the rules decided against it and the form's revision now; the caller records it.
  A stored form that is not a form fails the market's parse, so the model has one exactly when the stored document does.
- `parsed_application_form` is the one parse of a proposed form, answering a 400 that names each field a request body gets wrong.
- `get_application_form` answers the form with its lock state (`editable` and `lock_reason`), so the builder renders read-only before an organizer invests work in a locked form, and `essential_options`: the frozen snapshot once one exists, otherwise the market plan as it stands.
- **The count is of the market's applications by `market_id`**, through `back-end/api/applications.py`, their single owner; a writer storing the market reference under any other key would make the count 0 and silently disable the lock ([the application document](../../implementation/data/application-document.md#key-spelling)).
- `NoApplicationsYetGuard` in [`back-end/guards.py`](../../../back-end/guards.py), kept by [the guards](../../implementation/modules/guards.md).
- **E2E reaches the locked state with `seedApplication()`** ([`front-end/e2e/helpers/seedApplication.ts`](../../../front-end/e2e/helpers/seedApplication.ts)), which writes the application document straight into Mongo through `mongoEval`, snake_case as `api/applications.py` stores it.
  It is how a spec puts an application on a market without signing in as an applicant, and works in any phase ([the E2E seeds](../../implementation/testing/e2e-seeds.md)).
- `back-end/tests/test_the_lock_rides_on_the_market.py` pins the reasons, and `front-end/e2e/application-form.spec.ts` the builder under the lock.

## Superseded

The way back to draft was first paired with a dead end in the import: a column the organizer wanted to keep said it had nowhere to go and told them to return the market to draft themselves, the price accepted for one writer and no race (wayfinding/real-market-readiness/05).
The form amendment then took that walk for them from inside the import, writing the form only in draft (E20/F03); since the first import runs in draft, it writes the form there with no walk at all (E38/F04/S01).
