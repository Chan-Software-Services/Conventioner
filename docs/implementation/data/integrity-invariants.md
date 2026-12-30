---
layer: implementation
kind: data
describes:
  - back-end/integrity/invariants.json
  - back-end/tests/integrity_invariants.py
  - back-end/tests/test_the_integrity_invariants_file.py
---

# The integrity invariants

[`back-end/integrity/invariants.json`](../../../back-end/integrity/invariants.json) lists the facts the stored documents keep at rest, each as a pipeline that finds the documents breaking it.
The app never reads the file.
The production integrity check does: a read-only tool kept outside this repository, which reads the file at a commit or a branch, runs each pipeline on the data, and names what breaks a rule by the rule's name and the documents' ids, with nothing else of them.

An invariant is a fact a page of this graph already states, and its line below names that page.
What a person may do or see at a moment is no invariant, since no stored document shows it broken.
Where a page and the code disagree there is none either, until they agree: one held to the wrong side would raise a false alarm about real data.

## The form

The file is `{"version": 1, "invariants": [...]}`, with at most 50 invariants, and each holds four keys and no other:

- `name`: 1 to 64 lowercase letters, digits and hyphens, one invariant's alone
- `description`: the rule in one line of at most 200 characters
- `collection`: the collection the pipeline starts on
- `pipeline`: 1 to 48 stages, in MongoDB Extended JSON

A pipeline only reads, and [`integrity_invariants.py`](../../../back-end/tests/integrity_invariants.py) lists the stages it may use and the operators refused anywhere in it, as the check does.
Each document it ends with is one violation, of which the check keeps `_id` and `id` alone.
So a pipeline never ends in a count or a group: one that groups carries each document's `_id` and `id` through the group and ends as those documents again, since a group's own key could be an address.

## What a pipeline passes over

- **A field the document does not have.**
  A field that is absent or null breaks no rule about its value, because a document may be older than the field; a rule names a missing field only where another field of the document says it must be there, or where the field says what the document belongs to (its market, its target, its subject) or which role an invitation gives.
- **A value of a shape the pipeline does not expect.**
  It raises no error, so one odd document never hides the others.
- **Letters outside ASCII in an address.**
  MongoDB lowercases ASCII alone, so an address with another letter in capitals is missed, never named wrongly.

## The invariants

One list per collection, each in the file's order, so a new invariant is one line in its place ([two features never share a line](../conventions/two-features-never-share-a-line.md)).
Each line says what the pipeline names, then the page the rule comes from.

### `users`

- `user-email-unique`: each account whose address another account holds too, [one address is one account](users-and-email.md#one-address-is-one-account)
- `user-email-normalized`: an account whose address is not lowercased and trimmed, [one address is one account](users-and-email.md#one-address-is-one-account)

### `markets`

- `market-slug-unique`: each market whose slug another market holds too, markets with no slug apart, [the slug](market-document.md#the-slug)
- `market-organization-exists`: a market naming an organization that is not stored, while one that names none passes, [a market's organization](organization-document.md#a-markets-organization)
- `market-one-owner`: a market whose roles hold no owner, or more than one, [roles on a market](organization-document.md#roles-on-a-market)
- `market-roles-known`: a market with a role other than owner, admin, editor and viewer, [roles on a market](organization-document.md#roles-on-a-market)
- `market-phase-known`: a market in a phase that is neither one of the six nor a retired one the app still reads, [the phases](../../business/flows/lifecycle.md#the-phases) and, for the retired ones, [ADR 0016](../../adr/0016-one-stage-for-applications-and-review.md#context)
- `market-is-draft-agrees-with-phase`: a market that stores both and whose `isDraft` is not true in draft alone, [the phase, and `isDraft`](market-document.md#the-phase-and-isdraft)
- `market-intake-mode-known`: a market whose intake mode is neither `csv` nor `form`, one not chosen yet apart, [the fields that matter](market-document.md#the-fields-that-matter)
- `market-nothing-leads-the-card-has-no-highlights`: a market saying nothing leads the review card that has highlights, [the fields that matter](market-document.md#the-fields-that-matter)
- `market-no-automatic-rejections-has-no-rules`: a market saying it rejects nothing automatically that has rejection rules, [the fields that matter](market-document.md#the-fields-that-matter)
- `market-draft-form-unpublished`: a market in draft whose application form says when it was published, [the fields that matter](market-document.md#the-fields-that-matter)
- `market-form-field-keys`: a market whose form has two fields of one key, or a key of more than lowercase letters, digits and underscores, [the stored form](market-document.md#the-stored-form)
- `market-prices-in-form`: a market whose half table price is not a whole percent from 0 to 100, whose currency is not one offered, or with a price that is not whole cents up to $100,000, [the amounts](../../business/rules/a-price-follows-the-table.md#the-amounts)
- `market-half-table-share-whole-percent`: a market whose half-table share is not a whole percent from 0 to 100, [the half-table share](../../business/rules/half-table-share.md#where-it-is-kept)

### `organizations`

An organization stored before the people map breaks none of these.

- `organization-one-owner`: an organization whose people hold no owner, or more than one, [one map of people](organization-document.md#one-map-of-people)
- `organization-roles-known`: an organization with a person who is not its owner, an admin or a member, [one map of people](organization-document.md#one-map-of-people)
- `organization-people-have-accounts`: an organization with a person who has no account, [deleting an account](users-and-email.md#deleting-an-account)

### `applications`

- `application-unique`: each application whose market, address and type another application holds too, [the application's indexes](application-document.md#indexes)
- `application-market-exists`: an application of a market that is not stored, [with its market](application-document.md#with-its-market)
- `application-email-normalized`: an application whose address is not lowercased and trimmed, [one address is one account](users-and-email.md#one-address-is-one-account)
- `application-status-known`: an application whose status is not one the app stores or still reads, none apart, [the states, and how they are stored](application-document.md#the-states-and-how-they-are-stored)
- `application-type-known`: an application that is neither `main` nor `waitlist`, [the fields that matter](application-document.md#the-fields-that-matter)
- `application-origin-known`: an application whose origin is not `applied`, `imported` or `added`, [the fields that matter](application-document.md#the-fields-that-matter)
- `application-follow-up-owner-only-in-follow-up`: an application that names who follows up and needs no follow-up; the other way is no fault, since an older follow-up may name nobody, [the states, and how they are stored](application-document.md#the-states-and-how-they-are-stored)
- `application-rule-verdict-is-a-rejection`: an application whose verdict a rule gave and which is neither rejected nor cancelled, [the states, and how they are stored](application-document.md#the-states-and-how-they-are-stored)
- `application-added-says-who-and-when`: an application added by hand that lacks who added it or when, [added vendors, and what is recorded](application-document.md#added-vendors-and-what-is-recorded)

### `payments`

- `payment-request-key-unique`: each payment whose market and request key another payment holds too, [a payment is recorded once per press](payments.md#a-payment-is-recorded-once-per-press)
- `payment-market-exists`: a payment of a market that is not stored, [the stored shape](payments.md#the-stored-shape)
- `payment-email-normalized`: a payment whose vendor's address is not lowercased and trimmed, [the stored shape](payments.md#the-stored-shape)
- `payment-cents-follow-kind`: a payment that is not whole cents from 1 cent to $100,000, a refund that is not the same below zero, or a kind that is neither, [the stored shape](payments.md#the-stored-shape)
- `payment-method-known`: a payment made neither by e-transfer nor in cash, [the stored shape](payments.md#the-stored-shape)
- `payment-paid-on-is-a-day`: a payment whose day is not written YYYY-MM-DD, [the stored shape](payments.md#the-stored-shape)
- `payment-removal-says-who-and-when`: a payment with who removed it and not when, or when and not who, [the stored shape](payments.md#the-stored-shape)

### `amounts_owed`

- `amount-owed-unique`: each owed record whose market, vendor and day another holds too, [one vendor's day is one owed record](payments.md#one-vendors-day-is-one-owed-record-by-the-database)
- `amount-owed-market-exists`: an owed record of a market that is not stored, [the stored shape](payments.md#the-stored-shape)
- `amount-owed-email-normalized`: an owed record whose vendor's address is not lowercased and trimmed, [the stored shape](payments.md#the-stored-shape)
- `amount-owed-state-holds-its-parts`: an owed record whose state is of no known kind or lacks a part its kind has, one with no state apart, [the owed day's state](payments.md#the-owed-days-state)

### `attendance`

- `attendance-unique`: each attendance record whose market, vendor and day another holds too, [one vendor's day is one record](../modules/attendance-and-door.md#one-vendors-day-is-one-record-by-the-database)
- `attendance-market-exists`: an attendance record of a market that is not stored, [the collection](../modules/attendance-and-door.md#the-collection)
- `attendance-email-normalized`: an attendance record whose vendor's address is not lowercased and trimmed, [the collection](../modules/attendance-and-door.md#the-collection)
- `attendance-check-out-follows-check-in`: a check-out with no check-in, or one that says who or how and not when, [the collection](../modules/attendance-and-door.md#the-collection)

### `invitations`

- `invitation-unique`: each invitation whose target and address another holds too, [the store](../modules/invitations.md#the-store)
- `invitation-target-exists`: an invitation to a market or an organization that is not stored, [the store](../modules/invitations.md#the-store)
- `invitation-role-can-be-given`: an invitation to a role its target does not have, or to be its owner, [the store](../modules/invitations.md#the-store)

### `approval_links`

- `approval-link-token-unique`: each approval link whose token's hash another holds too, [the unique indexes](lookup-indexes.md#what-is-not-here)

### `history`

- `history-subject-exists`: an entry about a market or an organization that is not stored, [an entry](history.md#an-entry)

## Reading a violation

A violation is not always a new fault.
Production's database was begun on 2026-10-18 ([starting a database](../../OPERATIONS.md#starting-a-database-and-migrations)), after the two changes dated below, so there neither explains one; in an older database these three may name an old leftover:

- `application-market-exists` and `attendance-market-exists`: until 2026-10-01 (`877c358fc`) deleting a market left its applications and check-ins stored
- `organization-people-have-accounts`: until 2026-09-14 (`1fe242353`) an organization's owner could delete their account and the organization stayed; and wherever `migrations/cleanup_unverified_users.py` is run, it deletes an account and leaves its place in an organization

A request already past its read when its market is deleted can leave its one payment, owed record or history entry behind ([the tombstone](../modules/market-deletion.md#the-tombstone)), so `payment-market-exists`, `amount-owed-market-exists` and `history-subject-exists` may name one that is no new fault.
An application or a check-in written so is taken back.
A market's deletion under way raises none, since its records go before the market does.
An account's deletion removes the account before its places in organizations, so `organization-people-have-accounts` may name an organization while one is under way.

## What has no invariant

These stored shapes on this folder's pages have none, sorted by collection:

- any collection's `id`: a UUID the app makes for the document, never one a person gives
- amounts owed, the `date`: the page gives it no form
- amounts owed, `freed` and `set_by_hand`: [a mirror for one release](payments.md#the-legacy-fields-a-mirror-for-one-release), which a rollback may leave behind the state
- amounts owed, `revision`: a count, none on a record no release counted
- amounts owed, an Admin's `cents` in `state`: 0 to $100,000, which [the route that takes them](payments.md#reading-and-recording) holds, while `amount-owed-state-holds-its-parts` asks only that `state.amount` is there
- applications, `arriving`, `held_by`, `held_until` and `undo_to`: what holds for a moment, a wait, a lease or an undo
- applications, `form_data` and `answer_updates`: what was answered, to a form that may have changed since
- applications, `main_application_id`: [its page](application-document.md#the-fields-that-matter) says it names the main application of a waitlist one, and no code gives it a value
- applications, `reviewer`: the record of whose share it was, absent on one never dealt
- applications, `submitted_at`: one imported before the import converted times may hold the file's own text
- applications, `updated_at`, `verdict_at` and `verdict_reason`: when and why; nothing asks yet that a `verdict_reason` stands only beside a rule's `verdict_by`, or that an open application has no `verdict_at` and no person's `verdict_by`
- [connected apps' collections](connected-apps.md): short-lived requests, and hashes
- the deletion trail: a record of what was deleted, so what it names is rightly gone
- history, every field but its market or organization: what was so when it was written, never brought up to date
- markets, `applicationForm` past its keys and `publishedAt`: its questions are held to their rules as they are saved, and an older form is served as it stands
- markets, `applicationsStopped`, `resultsPublished` and `vendorSelfCheckIn`: switches, where absent is off, but for a form market still stored in the retired `applications_closed` or `review`, whose absent `applicationsStopped` reads as on
- markets, `assignmentObject`: `madeFrom` is required on a run, but one stored before the field lacks it until [its migration](../../RELEASING.md#migrate_assignment_statepy) is run or its placements are next changed
- markets, `creationDate` and `modificationList`: carried on every market, with no rule stated of them
- markets, `deleting`: a deletion under way
- markets, `discord`, `doorCode`, `publicMap` and `reviewTeam`: settings, where absent is none
- markets, `formRevision` and `planRevision`: counts, where absent is none yet
- markets, `importMapping` and `exampleColumns`: what an import kept of a file
- markets, `name`: one stored before its longest length was set is read as it is
- markets, `permissions`: a row this build cannot read reads as the default
- markets, `phaseHistory`: a market older than it holds a part of its phases
- markets, `setupObject` past its prices and half-table share: a plan half made is no fault
- organization logos: one the organization no longer names, left where its deletion failed ([the look](organization-document.md#the-look))
- organizations, `approval`: absent reads as not approved
- organizations, `default_permissions`: rows as a market's `permissions`
- organizations, `deleting`: a deletion under way
- organizations, `look`: a part that cannot be read reads as absent
- organizations, `markets`: the ids of its markets, kept in step at best effort, while the app counts them by each market's `organizationId`
- organizations, `name`: unique only among those of whoever creates or renames it, at that moment
- organizations, `owner`, `admins` and `members`: the lists no rule reads any more
- payments, `note`, `recorded_by`, `recorded_at` and `changes`: what was said, by whom and when
- the [sign-in records](lookup-indexes.md#what-is-not-here) (`applicant_login_challenges`, `organizer_sessions`, `sign_in_attempts`, `vendor_remembered_sign_ins`): each expires by itself
- users, `email_verified`, `login_id`, `password` and `secrets`: a switch, a random value and hashes, which nothing else stored shows wrong
- users, `organizations` and [the old sign-in fields](users-and-email.md#the-old-fields-retired): read by nothing
- vendor notes: nothing else stored shows what a note says wrong, and nothing asks yet that its market exists or that its address is lowercased

One rule on these pages has none because older data may break it: that a market's owner has an account.
[Deleting an account](users-and-email.md#deleting-an-account) has been refused to a market's owner only since 2026-11-11 (`31e117707`), after production's database was begun, so a market there may rightly name an owner whose account is gone.
An organization's owner was refused before it was begun, so `organization-people-have-accounts` stands and the market's rule does not.
A role below owner on a market is left in its `roles` when its account is deleted, so no invariant holds those to an account either.

These [business rules](../../business/rules/README.md) say what may be done or seen at a moment, or what a run works out, and leave no fact a stored document shows broken, sorted by name:

- `a-connected-app-acts-as-its-organizer`: what a request through a connection may do
- `a-gated-market-answers-as-absent`: what a stranger is answered
- `a-vendor-is-called-by-their-chosen-name`: which stored name is shown
- `a-vendors-save-is-held-to-the-form-they-saw`: whether a save is let through
- `an-amount-reads-to-the-cent`: how an amount is written on a screen or in a file
- `an-applicant-never-reads-a-verdict-early`: when a vendor is told
- `an-archived-market-is-read-only`: which writes are refused
- `an-assignment-knows-when-it-is-out-of-date`: what a stored run is told against the inputs of the moment
- `an-incomplete-application-refuses-the-run`: when a run is refused
- `assign-runs-only-in-assignment`: when a run is refused
- `dates-fill-in-calendar-order`: the order a run works in
- `no-question-is-inferred-required`: what a form asks of the organizer
- `only-an-approved-organization-creates-markets`: who may create a market; one whose approval was revoked keeps its markets
- `priority-and-tie-breaks`: the order a run works in
- `review-waits-on-the-review-setup`: when a move out of draft is refused
- `the-assignment-rules-close-with-the-assignment`: when a setting may change
- `the-form-locks-at-the-first-application`: when a form may change
- `the-review-is-dealt-among-chosen-reviewers`: how open applications are shared out
- `the-setup-settles-on-leaving-draft`: when the setup may change
- `vendor-notes`: who reads which note
- `why-a-vendor-was-not-placed`: a reason worked out as it is read, and never stored

These hold the data in part, and the stored documents cannot tell a broken one from a right one, sorted by name:

- `a-seat-only-for-an-applicant`: an older placement may name a typed address with no application
- `a-vendor-signs-in-before-applying`: no field of an application records how its address was given
- `an-archived-market-that-ran-stays-a-record`: nothing but the check-ins themselves says a market ran
- `an-update-is-kept-beside-the-vendors-answer`: an answer that was written over leaves no trace of it
- `max-assignments-ceiling`: a seat given by hand may pass the ceiling
- `publish-results-waits-for-the-allocation`: a market may have published, or gone live, before the rule
- `review-needs-an-import`: a market opened for its import when importing was a phase of its own may hold none
- `table-share-pairing`: a request naming nobody who applied is a request all the same
- `tier-filters-section-prefers`: a seat given by hand may be at a tier the vendor did not pick
- `verdicts-settle-on-entering-assignment`: an application stores no phase its verdict was given in
- `what-a-correct-assignment-is`: a seat given by hand may go against an answer
- `what-an-import-may-leave-unasked`: a missing answer is an answer there
- `what-an-organization-may-hold`: data older than a limit may be past it

The rest are tested in the part a document stores, sorted by name:

- `a-person-accepts-before-they-join`: `invitation-unique` and `invitation-role-can-be-given`
- `a-price-follows-the-table`: `market-prices-in-form`
- `adding-a-vendor-who-never-applied`: `application-added-says-who-and-when`
- `an-imported-email-is-asserted`: `application-email-normalized`
- `automatic-rejections`: `application-rule-verdict-is-a-rejection` and `market-no-automatic-rejections-has-no-rules`
- `half-table-share`: `market-half-table-share-whole-percent`
- `intake-mode-decides-how-vendors-arrive`: `market-intake-mode-known`
- `needs-follow-up`: `application-follow-up-owner-only-in-follow-up`
- `review-highlights`: `market-nothing-leads-the-card-has-no-highlights`
- `what-each-role-may-do`: `market-one-owner` and `market-roles-known`
- `when-an-organization-may-be-deleted`: `market-organization-exists`

## Adding one

1. Find the page of the graph that states the fact; with none, write the fact there first, read against the code.
2. Ask which documents may break it and be right: one older than the field, one in another phase, one written before the rule.
   Match around them, or leave the rule out and list it above with the reason.
3. Add the invariant to the file beside its collection's others.
4. Give it a document that breaks it in [`test_the_integrity_invariants_on_the_server.py`](../../../back-end/tests/real_mongo/test_the_integrity_invariants_on_the_server.py), which fails for an invariant with none, and make sure the documents there that keep every rule reach it.
5. Add its line above, in the file's order.
6. An operator tries it on real data before it merges, by running its pipeline read-only in Atlas's Data Explorer or asking for a check at the branch.

## How it is tested

- [`test_the_integrity_invariants_file.py`](../../../back-end/tests/test_the_integrity_invariants_file.py) refuses a file the check would refuse, and holds the lists above to the file, name by name and in its order.
- [`test_the_integrity_invariants_on_the_server.py`](../../../back-end/tests/real_mongo/test_the_integrity_invariants_on_the_server.py) runs every pipeline on [a real MongoDB](../testing/real-mongo-suite.md#the-integrity-invariants).
