---
layer: implementation
kind: data
describes:
  - back-end/app.py#build_lookup_indexes
  - back-end/approval_links.py#ensure_approval_link_indexes
  - back-end/init_database.py
  - back-end/lookup_indexes.py
  - back-end/unique_indexes.py
sources:
  - E32/F03/S04
  - E40/F01/S03
  - E40/F02/S01
  - E44/F01/S01
---

# Lookup indexes

**Every field a document is looked up by is indexed at boot, from one list:** `LOOKUP_INDEXES` in [`back-end/lookup_indexes.py`](../../../back-end/lookup_indexes.py), built by `ensure_lookup_indexes()`, which [`back-end/app.py`](../../../back-end/app.py) calls at import (`build_lookup_indexes`) and `init_database.py` calls on a new database.
A new query on a new field belongs there when it is written: a collection read by a field that is not in the list is read by scanning it.
`ensure_lookup_indexes` reads the database through `_boot_database`, a function of its own so that the test suite, which has no database, answers it in-process as it answers the migration probe.

The ids were once indexed only on databases old enough to have run `migrate_to_uuid.py`, so every newer database - every dev stack, CI, and any new deployment - scanned whole collections for its commonest reads.
On a stack holding 25,000 applications, a 314-row import scanned them all twice per row and took 12 seconds.

The glossary concept: [Organization and roles](../../business/concepts/organization-and-roles.md).

## What is indexed

One block per collection, its fields one index each.

**`markets`**: `id`; `organizationId`, an organization's markets, read by the Markets list and by deleting an organization; `roles.$**`

**`organizations`**: `id`; `people.$**`

**`users`**: `id`; `secrets.reset.hash`, which a reset link opened finds its account by, and `secrets.verify.hash`, which a verification link opened does (`account_secrets.LOOKUP_FIELDS`: [the sign-in secrets](users-and-email.md#the-sign-in-secrets)); `login_id` (each signed-in request loads the account by it: [users and email](users-and-email.md#a-sign-in-is-kept-on-the-server))

**`applications`**: `id`; `market_id, arriving`, the applications waiting to be dealt as they arrived, read while a deal holds the market by `arriving` being an object (`$type: object`), which the index bounds tightly where `$exists` cannot, since a regular index stores a missing field as null ([ADR 0020](../../adr/0020-an-application-is-dealt-to-one-reviewer.md))

**`history`**: `market_id`; `market_id, at, id`, the order its pages are read in ([the market's history](history.md#reading-it)); `organization_id, at, id`, an organization's own history, read and deleted by it ([what an organization records](history.md#what-an-organization-records))

**`vendor_notes`**: `market_id, vendor_email`, a market's notes read whole by each page that shows its vendors, and one vendor's written; not unique, since a duplicate already stored would stop the boot, and a record's fixed `_id` is what keeps one a vendor ([vendor notes](../modules/vendor-notes.md#sharp-edges))

**`payments`**: `market_id, vendor_email`, a vendor's payments read one vendor at a time by the drawer's Payment tab and deleted with the market ([payments](payments.md))

**`deletion_trail`**: `organization_id` ([market deletion](../modules/market-deletion.md))

**`organization_logos`**: `organization_id`, which deleting an organization removes every logo under it by; a logo is read by its `_id` ([the look](organization-document.md#the-look))

**`floorplan_images.files`**: `metadata.marketId`, which an organization's floorplan bytes are summed by ([usage limits](../modules/usage-limits.md))

Market fields are named through `market_doc_key`, so the list holds the stored camelCase spelling ([the market document](market-document.md#key-spelling)).
"The organizations this person is in" is `organization_people.of_person`'s filter: the person's key in the organization's `people` map, `{"people.<user id>": {"$exists": true}}`, served by the wildcard index `people.$**` ([one map of people](organization-document.md#one-map-of-people)).
The boot builds no index on `owner`, `admins` or `members` any more (T583), and drops none, so on a database that had them they stay until [the lists migration](organization-document.md#migrations) drops them.
The users' `id` index serves one account read alone and many read at once: `get_users_by_ids` reads every account a read names with one `$in` over it ([users and email](users-and-email.md#lookups)).

**A role is a key of a market's `roles` map**, so "markets this person has a role on" is `{"roles.<user id>": {"$exists": true}}`, served by the wildcard index `roles.$**`.
It used to turn every market's map into an array first, which no index can serve, so every Markets page read every market ([the organization document](organization-document.md#roles-on-a-market)).

## What is not here

These are lookups only, and a database that cannot build one cannot serve a request either, so a failure stops the boot as it is.
Where a collection's correctness rests on a UNIQUE index, the module that relies on it builds that index and refuses to serve without it, because a unique index that will not build is a decision about data:

| Index                                                                                                                                                                 | Owner                                                                                                                                                            | Refusal                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `markets.market_slug`, unique over non-empty slugs                                                                                                                    | `ensure_market_slug_index` in [`market_documents.py`](../../../back-end/market_documents.py), built by the market migration                                      | the migration markers ([the market document](market-document.md#the-boot-refusal-and-the-migration))                                                                          |
| `applications.market_applicant_type_unique` on `market_id, applicant_email, application_type`                                                                         | `ensure_application_indexes` in [`api/applications.py`](../../../back-end/api/applications.py)                                                                   | [the application document](application-document.md#indexes)                                                                                                                   |
| `users.user_email`, unique on `email`                                                                                                                                 | `ensure_user_indexes` in [`api/users.py`](../../../back-end/api/users.py)                                                                                        | [users and email](users-and-email.md#one-address-is-one-account)                                                                                                              |
| `applicant_login_challenges`: `market_email_unique` on `market_id, email`, and the TTL index `challenge_ttl` on `expires_at`                                          | `ensure_applicant_login_indexes` in [`api/applicant_auth.py`](../../../back-end/api/applicant_auth.py)                                                           | an applicant's sign-in code is one per address per market, and expires by itself                                                                                              |
| `sign_in_attempts`: the TTL index `sign_in_attempt_ttl` on `expires_at`                                                                                               | `ensure_expiry_index` in [`sign_in_limits.py`](../../../back-end/sign_in_limits.py), called by `ensure_applicant_login_indexes`                                  | a sign-in rate-limit counter expires once its window has ended ([sign-in is bounded](../../business/rules/a-vendor-signs-in-before-applying.md#sign-in-is-bounded))           |
| `vendor_remembered_sign_ins`: the TTL index `remembered_sign_in_ttl` on `expires_at`                                                                                  | `ensure_expiry_index` in [`remembered_sign_ins.py`](../../../back-end/remembered_sign_ins.py), called by `ensure_applicant_login_indexes`                        | a vendor's remembered sign-in is removed once it has ended ([the cookies](../conventions/security-invariants.md#the-cookies))                                                 |
| `organizer_sessions`: the TTL index `organizer_session_ttl` on `expires_at`, and `organizer_session_user` on `user_id`                                                | `ensure_organizer_session_indexes` in [`organizer_sessions.py`](../../../back-end/organizer_sessions.py), called by `app.py`'s boot                              | an organizer's sign-in is removed once it has ended, and an account's sign-ins are ended together ([users and email](users-and-email.md#a-sign-in-is-kept-on-the-server))     |
| `attendance.attendance_vendor_day_unique` on `market_id, vendor_email, date`                                                                                          | `ensure_attendance_indexes` in [`api/attendance.py`](../../../back-end/api/attendance.py), through `unique_indexes`                                              | [attendance and the door](../modules/attendance-and-door.md#one-vendors-day-is-one-record-by-the-database)                                                                    |
| `amounts_owed.amounts_owed_vendor_day_unique` on `market_id, vendor_email, date`                                                                                      | `ensure_payment_indexes` in [`payments.py`](../../../back-end/payments.py), through `unique_indexes`                                                             | [payments](payments.md#one-vendors-day-is-one-owed-record-by-the-database)                                                                                                    |
| `payments.payments_request_key_unique` on `market_id, request_key`, partial to string keys                                                                            | `ensure_payment_indexes` in [`payments.py`](../../../back-end/payments.py), through `unique_indexes`                                                             | [payments](payments.md#a-payment-is-recorded-once-per-press)                                                                                                                  |
| `invitations`: `invitation_target_email_unique` on `target_kind, target_id, email`, `invitation_email` on `email`, and the TTL index `invitation_ttl` on `expires_at` | `ensure_invitation_indexes` in [`invitations.py`](../../../back-end/invitations.py), the unique one through `unique_indexes`, called by `app.py`'s boot          | one invitation per address and target, an invitee's list read by address, and an invitation removed once its 14 days end ([invitations](../modules/invitations.md#the-store)) |
| `approval_links`: `approval_link_token_hash`, unique on `token_hash`, and the TTL index `approval_link_ttl` on `expires_at`                                           | `ensure_approval_link_indexes` in [`approval_links.py`](../../../back-end/approval_links.py), the unique one through `unique_indexes`, called by `app.py`'s boot | a link is found by its token's hash, and removed once its 14 days end ([organization approval](../modules/organization-approval.md#approval-links))                           |

**A new unique index is built through [`back-end/unique_indexes.py`](../../../back-end/unique_indexes.py)** (T270), beside the owners above, which stay as they are.
`ensure_unique_index` returns at once when an index of its name stands unique, since a boot on the serverless host is every cold start; otherwise it builds it, and on any `PyMongoError` raises `UniqueIndexError`, naming the duplicates that `duplicate_groups` finds by one aggregation over the records the index covers (its partial filter, when it has one): by the fields an operator may read and each record's `_id`, never by an address, and Mongo's error by its type and code only, with no cause kept.
A missing field is grouped as null, as a unique index keys it, so the payments' request key index is partial: a payment recorded before the request key has none, and two of them are no duplicate.
Its caller in `app.py` logs "Refusing to start: ..." and re-raises, as `verify_user_indexes` does.
`VENDOR_DAY_INDEXES` lists each collection kept one record per vendor's day, which [`migrations/check_vendor_day_duplicates.py`](../../../back-end/migrations/check_vendor_day_duplicates.py) reads before a release is promoted ([RELEASING.md](../../RELEASING.md#check_vendor_day_duplicatespy)).

The users' email index is deliberately not in `LOOKUP_INDEXES`: `ensure_user_indexes` is its one owner, and replaces a plain index on the same key with the unique one.
Nor is a lookup on `attendance` or `amounts_owed`: each unique index's prefix `market_id, vendor_email` serves a vendor's records and a market's.
An index already present on the same fields is left alone by `ensure_lookup_indexes`, whatever its name or options: databases migrated by `migrate_to_uuid.py` hold unique id indexes under the default names, and asking for a plain one beside them would be refused as a conflict.

## A new database

[`back-end/init_database.py`](../../../back-end/init_database.py) makes a database that never ran `mongo-init.js`: it creates each collection that is missing (`users`, `markets`, `organizations`, `attendance`, the applications and the schema collection), then builds the applications' indexes, the market slug index and the lookup indexes, and records the markers the boot refuses to start without where no market needs rewriting.

- **The applications' `market_id` index is the one the form lock counts by**: the D9 application-form lock counts applications by market, so that lookup is indexed.
- **The applicant identity index is built here too** (`market_applicant_type_unique`): the public request-key endpoint reads before it inserts, so only the database can stop two concurrent requests for one address from leaving two applications behind (`api.applications.ensure_application_indexes`).
- **The market slug index is built here** (`ensure_market_slug_index`): every public URL a market appears on resolves it by the slug of its name, on an unauthenticated endpoint.
- **Every field a document is looked up by** is built by `ensure_lookup_indexes`, as the boot does.
- **The market-document migration is recorded only when no market needs rewriting**: the app refuses to boot unless it is recorded as applied, and a database whose markets are all in canonical form (camelCase keys and a stored slug), an empty one trivially so, already satisfies it, so recording it here is what lets a fresh install boot.
  A document that does need rewriting is not touched, since that is the migration's job and the operator's call; the script prints the command to run and the app will refuse to boot until it has ([the market document](market-document.md)).

Every refusal and its fix is in [Operations](../../OPERATIONS.md#when-the-back-end-refuses-to-boot).
