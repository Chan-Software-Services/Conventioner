---
layer: implementation
kind: data
describes:
  - back-end/account_secrets.py
  - back-end/api/users.py#AuthUser
  - back-end/api/users.py#_password_matches
  - back-end/api/users.py#_sign_in
  - back-end/api/users.py#_sign_in_refused
  - back-end/api/users.py#delete_user
  - back-end/api/users.py#end_this_browsers_sign_ins
  - back-end/api/users.py#ensure_user_indexes
  - back-end/api/users.py#get_user_by_login_id
  - back-end/api/users.py#get_users_by_ids
  - back-end/api/users.py#login
  - back-end/api/users.py#login_with_otp
  - back-end/api/users.py#logout
  - back-end/api/users.py#register_user_with_captcha
  - back-end/api/users.py#request_otp
  - back-end/api/users.py#request_password_reset
  - back-end/api/users.py#resend_verification_email
  - back-end/api/users.py#reset_password
  - back-end/api/users.py#signed_in_account
  - back-end/api/users.py#verify_email
  - back-end/app.py#verify_organizer_session_indexes
  - back-end/app.py#verify_user_indexes
  - back-end/create_account.py#verify_account
  - back-end/datatypes.py#User
  - back-end/migrations/add_email_verification.py
  - back-end/migrations/migrate_drop_account_organizations.py
  - back-end/migrations/migrate_retire_old_sign_in_fields.py
  - back-end/migrations/migrate_user_emails.py
  - back-end/organizer_sessions.py
  - back-end/tests/real_mongo/test_organizer_sessions_on_the_server.py
  - back-end/tests/real_mongo/test_the_old_sign_in_fields_migration_on_the_server.py
  - back-end/tests/real_mongo/test_the_sign_in_secret_races.py
  - back-end/tests/test_a_failed_mail_leaves_no_wait_armed.py
  - back-end/tests/test_a_stored_account_holds_no_secret_in_clear.py
  - back-end/tests/test_a_strangers_requests_use_up_no_ones.py
  - back-end/tests/test_a_strangers_tries_shut_no_one_out.py
  - back-end/tests/test_delete_user_authorization.py
  - back-end/tests/test_migrate_retire_old_sign_in_fields.py
  - back-end/tests/test_one_account_per_address.py
  - back-end/tests/test_one_writer_of_the_sign_in_secrets.py
  - back-end/tests/test_the_organizer_sessions_are_indexed.py
  - back-end/tests/test_the_organizer_sign_in_is_bounded.py
  - back-end/tests/test_the_remember_cookie.py
  - back-end/tests/test_the_sign_in_secret_machine.py
  - back-end/tests/test_the_verification_link_answers.py
  - back-end/utils/email.py#send_account_exists_email
  - back-end/utils/email_address.py
  - front-end/e2e/helpers/accountSecrets.ts
  - front-end/src/utils/signInNotice.ts
sources:
  - E32/F03/S04
  - E38/F14/S01
  - E38/F14/S02
  - E47/F02/S01
---

# Users, and the one spelling of an address

One document per organizer account in the `users` collection, and the rule every collection follows for a person's address.
[`back-end/api/users.py`](../../../back-end/api/users.py) writes and reads accounts; the model is `User` in [`back-end/datatypes.py`](../../../back-end/datatypes.py).
Vendors have no account: an applicant signs in with a code sent to their address, held per market in `applicant_login_challenges`.

The glossary concept: [Organization and roles](../../business/concepts/organization-and-roles.md).

## The fields that matter

| Field                                                                                                                                            | What it is                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                                                                                                                             | a UUID, the primary key, and what every role and membership names                                                                                                                                                                                                                                                                                                                                               |
| `email`                                                                                                                                          | the sign-in, stored lowercased and trimmed, unique                                                                                                                                                                                                                                                                                                                                                              |
| `password`                                                                                                                                       | a bcrypt hash                                                                                                                                                                                                                                                                                                                                                                                                   |
| `organizations`                                                                                                                                  | not a field of `User` and written by no account's creation: a new account never holds one, whatever the body sends. An older account may still hold the stale list it was made with, which nothing reads, until [`migrate_drop_account_organizations.py`](../../../back-end/migrations/migrate_drop_account_organizations.py) removes it ([releasing](../../RELEASING.md#migrate_drop_account_organizationspy)) |
| `email_verified`                                                                                                                                 | false until the emailed verification link, or a reset link, is followed, or an operator verifies the account; an unverified account cannot sign in                                                                                                                                                                                                                                                              |
| `secrets`                                                                                                                                        | the account's sign-in secrets, one record by kind, each kept hashed: the sign-in code is `secrets.code`, the reset link `secrets.reset`, the verification link `secrets.verify` ([the sign-in secrets](#the-sign-in-secrets))                                                                                                                                                                                   |
| `otp`, `otp_expires`, `otp_attempts`, `password_reset_token`, `password_reset_token_expires`, `verification_token`, `verification_token_expires` | the sign-in secrets as they were kept before `secrets`, in clear: read by nothing, and unset from every account by `migrate_retire_old_sign_in_fields.py` ([the old fields](#the-old-fields-retired))                                                                                                                                                                                                           |
| `login_id`                                                                                                                                       | the account a sign-in is kept under: a random value, made at the first sign-in, replaced by a reset or Sign out everywhere, so every earlier sign-in loads no one ([a sign-in is kept on the server](#a-sign-in-is-kept-on-the-server))                                                                                                                                                                         |

## A sign-in is kept on the server

**Every sign-in, by password or by code, is one document in `organizer_sessions`**, which [`back-end/organizer_sessions.py`](../../../back-end/organizer_sessions.py) alone reads and writes ([ADR 0029](../../adr/0029-an-organizers-sign-in-is-kept-on-the-server.md)).
`start` makes a random secret (`secrets.token_urlsafe(32)`) and stores its SHA-256 as the document's `_id`, beside `user_id`, the account's `login_id`, `remembered`, `created_at` and `expires_at`, `created_at` plus `SIGN_IN_LIFETIME` (12 hours) or, with "Remember me", `REMEMBERED_SIGN_IN_LIFETIME` (30 days); the secret is never stored, so a copy of the database signs nobody in.
12 hours is a market day, and 30 days means a lost laptop is signed out within a month.
The secret is the sign-in's id (`AuthUser.get_id`): the session carries it and, with "Remember me", so does the remember cookie `__Host-organizer_remember`, signed by Flask-Login's digest ([the cookies](../conventions/security-invariants.md#the-cookies)).
Each signed-in request reads it through the app's user loader, `signed_in_account`, which recalls the document (`recall`: found by the hash, and only while `expires_at` is ahead, read without a write, so use never extends it), then loads the account by the document's login id (`get_user_by_login_id`), refusing one whose id is not the document's `user_id`; `authenticated_email()` then reads the loaded account's address, and permissions are decided by the account's id.
Each signed-in request so costs one read more than the account's, the document by `_id`.

**What ends a sign-in:**

- Sign out (`logout`) ends this browser's sign-in on the server, then clears both cookies, so a copy of the browser's cookies taken before loads no one.
- A sign-in first ends the sign-in the browser held, whoever's it was: the one its session names and the one its remember cookie names (`end_this_browsers_sign_ins`), so a browser remembered for someone else, or a sign-in without "Remember me" after one with it, leaves no earlier sign-in on the server.
  It then starts a fresh session (`start_a_fresh_session`, [the cookies](../conventions/security-invariants.md#the-cookies)), so no session cookie the browser held before carries the new sign-in.
- **A password reset replaces the login id**, in the same write as the new password ([the reset link used](#the-sign-in-secrets)), so every sign-in issued before the reset loads no one at once; `end_all` then removes the account's documents. An organizer who resets a password because a device was lost or shared is signed out on it, and signing in again works at once.
- **Sign out everywhere replaces the login id** (`POST /logout-everywhere`, `logout_everywhere`), in one write filtered on the account's id, so every sign-in issued before loads no one at once; `end_all` then removes the account's documents and `logout_user` clears both cookies in this browser ([the app bar](../modules/app-bar.md#sign-out-everywhere)).
  A failed write is the error handler's 500 and ends nothing; signing in again works at once.
- Deleting the account ends every one of its sign-ins (`end_all`, [deleting an account](#deleting-an-account)).
- **A connected app's connection ends with the same events**: a password reset, Sign out everywhere and deleting the account each call `connected_apps.store.end_all` beside `organizer_sessions.end_all`, and a connection is live only while its account holds the login id it was made under, so the replaced login id ends it at once even before `end_all` runs ([connected apps](../modules/connected-apps.md#the-code-is-exchanged-for-a-connection)).
- A TTL index on `expires_at` removes a document once it has ended, and an index on `user_id` serves `end_all`; both are built by `ensure_organizer_session_indexes`, and the boot refuses to start without them (`verify_organizer_session_indexes` in [`app.py`](../../../back-end/app.py), [lookup indexes](lookup-indexes.md)).

A login id that matches no account loads no one, with no fallback to loading by address: a fallback would keep every sign-in issued before the reset, or before login ids, signing in.
The login id is written only where none is stored, then read back, so two first sign-ins at once agree on one; an account that holds none after that is not a refusal, since the account was there a moment ago, and is the error handler's 500.

**A sign-in made before sign-ins were kept on the server signs no one in** (T855).
Its id, `<login id>.<s|r>.<seconds since the epoch>`, in the session, and the old `remember_token` cookie are read by nothing: an old-shaped id fails `recall` like any secret that matches no document, and the cookie is neither restored nor deleted, so a browser holding one is signed out and signs in again.

**Both sign-ins, the password and the code, give an account its login id at its first sign-in** (`_sign_in`): it is written only where none is stored, then read back, so two first sign-ins at once agree on one and neither signs the other out.
A read-back that finds none is the server's fault, logged and answered 500, never a refused sign-in.

Both read the body's `remember` with `flag_field`, so only JSON `true` is "Remember me" ([a request value is a string](../conventions/a-request-value-is-a-string.md#the-one-spelling)).
The tests are [`back-end/tests/test_the_remember_cookie.py`](../../../back-end/tests/test_the_remember_cookie.py), with the boot's indexes in [`test_the_organizer_sessions_are_indexed.py`](../../../back-end/tests/test_the_organizer_sessions_are_indexed.py) and the sign-ins on a real server in [`real_mongo/test_organizer_sessions_on_the_server.py`](../../../back-end/tests/real_mongo/test_organizer_sessions_on_the_server.py).
A connected app's tool is signed in by neither: a request loader (`a_request_loader`) signs the connection's account in for one in-process request, and only for a route the tool table lists ([the connector](../modules/the-connector.md#a-tool-is-the-apps-own-request-made-in-process)); the user loader that reads a session is `a_legacy_remembered_account`.
A route test that signs in by writing the session with an address points the user loader at its own fake account with conftest's `sessions_load_through_get_user`.

**A refused sign-in says what to do next, in three named sentences in `users.py`** (E38/F14/S02, [the sign-in's messages](../../business/flows/accounts.md#a2-sign-in-and-sign-out)).
`SIGN_IN_DOES_NOT_MATCH` answers a wrong password and an address with no account alike, the same status and body, and the password is checked either way: against one stand-in hash, made once at the app's cost factor, when the address has no account (`_password_matches`).
That cost is bcrypt's 12, flask-bcrypt's default, which the app's config leaves alone, and [`test_the_app_hashes_at_bcrypts_full_cost.py`](../../../back-end/tests/test_the_app_hashes_at_bcrypts_full_cost.py) holds; the back-end tests and the E2E suite's fixture accounts hash at 4 ([testing](../../TESTING.md#back-end-tests)).
A password longer than bcrypt reads answers it too, checked against nothing ([the sign-in is bounded](#the-sign-in-is-bounded)).
`SIGN_IN_VERIFY_FIRST` answers a right password, a right code or a code asked for on an account not yet verified.
`SIGN_IN_WRONG_CODE` answers a wrong code and a code for an address with no account alike at every try, an account's fifth wrong code included, which discards its code without saying so ([a code's tries](#a-codes-tries-are-counted-in-one-update)); the sign-in limits count both alike.
[`back-end/tests/test_the_sign_in_answers.py`](../../../back-end/tests/test_the_sign_in_answers.py) holds each, and that none says "log in".

**The screens word these answers through [`signInNotice.ts`](../../../front-end/src/utils/signInNotice.ts)**: `refusedSignIn` for a refused sign-in or code request, `resentLink` for "Send the link again".
`refusedSignIn` shows a sentence the form raised itself (a `Refusal`, as for a human check that could not load) with nothing beside it, and `getApiErrorMessage`'s sentence for no answer or a 5xx.
For any other refusal it shows the server's `message` or `msg`, else the form's own fallback, and reads them itself because `api.ts` does not read `msg`.
A 403 is taken for an address that needs verifying and offers "Send the link again", and on the password form a 401 or a 429 offers "Forgot password?".
Once the server has taken the request, `resentLink` says "If that address needs verifying, a new link is on its way." (`LINK_RESENT`) whatever it said of the address, and it says the same for any 4xx but 429, since the screen never says whether an address has an account.
No answer or a 5xx is worded by `getApiErrorMessage` and offers the link again.

## A sign-up answers alike

**A sign-up answers the same whether or not its address has an account** (`register_user_with_captcha`).
Its checks run in one order, all before any account is looked up: the caller's bound, an address and a password, the human check, the bound per caller and address and then the address's hour ([the sign-in is bounded](#the-sign-in-is-bounded)), the address's format, then the password's rules (at least 8 characters, at most 72 bytes).
So a taken address with a password too short is refused as a new one is, in the same words.
The password is hashed next, whether or not the address is taken, so both take about the same time; a taken address's hash is dropped.
Both then answer 201 "Account created. Check your email to verify your account." (`SIGNED_UP`).

- A new address is stored holding its verification link already `sending` (`account_secrets.issue_with_a_new_account`), then sent it; the provider's acceptance makes the link live, and a failed send takes the account back out and answers 500 with `SIGN_UP_SEND_FAILED` and `"error": "email_send_failed"`.
- An address with an account is sent one email in its place, and nothing on the account changes (`send_account_exists_email` in [`back-end/utils/email.py`](../../../back-end/utils/email.py)).
  Its subject is "You already have a Conventioner account"; it says someone, maybe its owner, tried to create an account with the address, links the sign-in page (`/login`) and the page that asks for a reset link (`/reset-password-request`), and says nothing about the account has changed.
  Its links carry no token, and a failed send answers the same 500.
- A sign-up that a concurrent one beat to the address, refused by the unique index at the insert ([one address is one account](#one-address-is-one-account)), takes the taken address's path.

**The other mail requests answer by what they sent**: `/request-otp` answers 200 `CODE_SENT`, "If an account exists for that address, a sign-in code has been sent to it.", once the code is mailed and for an address with no account alike.
`/request-password-reset` answers `RESET_SENT`, "If an account exists, a password reset email has been sent", whether or not the address has an account.
`/resend-verification` answers `VERIFICATION_SENT`, "Verification email sent", once the link is mailed or while another request's link is being mailed, and `VERIFICATION_NO_ACCOUNT`, "If an account exists, a verification email has been sent", for an address with no account.

The sign-up's bounds cap how many of these emails one address is sent, from one caller in a quarter hour and in an hour, and whoever asks in an hour (`sign-up:caller-address`, `sign-up:caller-address-hour`, `sign-up:address-hour`, [the sign-in is bounded](#the-sign-in-is-bounded)).
[`back-end/tests/test_one_account_per_address.py`](../../../back-end/tests/test_one_account_per_address.py) holds each.

## The sign-in is bounded

**The organizer's password and code sign-ins, and the requests that mail an organizer a code or a link, are counted as the applicant's sign-in is**, in the one list of limits, `LIMITS` in [`back-end/sign_in_limits.py`](../../../back-end/sign_in_limits.py), in fixed clock-aligned windows, in `sign_in_attempts`, whose counters name nobody ([sign-in is bounded](../../business/rules/a-vendor-signs-in-before-applying.md#sign-in-is-bounded)).
A sign-in is counted per caller, per caller and address, and per address alone; a request that mails, per caller, per caller and address by the quarter hour, per caller and address by the hour, and per address by the hour.

**Every limit's number is written here**: the table holds each limit in `LIMITS`, the vendor's sign-in, resume and door code and the organizer's invitation among them, and the business, module and testing docs point to it rather than copy a count of tries.
Two things are written outside it: an ADR keeps the numbers it decided, since it records a decision, and a doc may name a limit's window, a quarter hour or an hour, since the window is part of the limit's kind (an `address-hour` limit is counted by the hour).
A limit changed in the code is changed in this table, and [`test_sign_in_limits.py`](../../../back-end/tests/test_sign_in_limits.py) (`test_the_table_holds_every_limit_in_use_once`) holds every count and window the code has.
The vendor's routes are under `/public/markets/<slug>/applicant-login/`, and the door code's under `/public/markets/<slug>/vendor/`.

| Limit                                                | Name                                         | Tries                                                                                              |
| ---------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `REQUEST_CODE_PER_CALLER`                            | `request-code:caller`                        | 300 `request-code` from one caller in 15 minutes                                                   |
| `REQUEST_CODE_PER_CALLER_AND_ADDRESS`                | `request-code:caller-address`                | 5 `request-code` from one caller for one address in 15 minutes                                     |
| `REQUEST_CODE_PER_CALLER_AND_ADDRESS_HOUR`           | `request-code:caller-address-hour`           | 10 `request-code` from one caller for one address in an hour                                       |
| `REQUEST_CODE_PER_ADDRESS_HOUR`                      | `request-code:address-hour`                  | 20 `request-code` for one address in an hour                                                       |
| `VERIFY_CODE_PER_CALLER`                             | `verify-code:caller`                         | 300 `verify-code` from one caller in 15 minutes                                                    |
| `VERIFY_CODE_PER_CALLER_AND_ADDRESS`                 | `verify-code:caller-address`                 | 10 wrong vendor codes from one caller for one address in 15 minutes                                |
| `VERIFY_CODE_PER_ADDRESS_CEILING`                    | `verify-code:address-ceiling`                | 50 wrong vendor codes for one address in 15 minutes, then the human check                          |
| `RESUME_PER_CALLER`                                  | `resume:caller`                              | 300 `resume` from one caller in 15 minutes                                                         |
| `CHECK_IN_PER_ADDRESS`                               | `check-in:address`                           | 10 `check-in` or `check-out`, right door code or wrong, per signed-in vendor address in 15 minutes |
| `PASSWORD_PER_CALLER`                                | `password:caller`                            | 50 from one caller in 15 minutes                                                                   |
| `PASSWORD_PER_CALLER_AND_ADDRESS`                    | `password:caller-address`                    | 10 wrong from one caller for one address in 15 minutes                                             |
| `PASSWORD_PER_ADDRESS_CEILING`                       | `password:address-ceiling`                   | 50 wrong for one address in 15 minutes, then the human check                                       |
| `ORGANIZER_CODE_PER_CALLER`                          | `organizer-code:caller`                      | 60 from one caller in 15 minutes                                                                   |
| `ORGANIZER_CODE_PER_CALLER_AND_ADDRESS`              | `organizer-code:caller-address`              | 10 wrong from one caller for one address in 15 minutes                                             |
| `ORGANIZER_CODE_PER_ADDRESS_CEILING`                 | `organizer-code:address-ceiling`             | 50 wrong for one address in 15 minutes, then the human check                                       |
| `ORGANIZER_CODE_REQUEST_PER_CALLER`                  | `organizer-code-request:caller`              | 30 `/request-otp` from one caller in 15 minutes                                                    |
| `ORGANIZER_CODE_REQUEST_PER_CALLER_AND_ADDRESS`      | `organizer-code-request:caller-address`      | 5 `/request-otp` from one caller for one address in 15 minutes                                     |
| `ORGANIZER_CODE_REQUEST_PER_CALLER_AND_ADDRESS_HOUR` | `organizer-code-request:caller-address-hour` | 10 `/request-otp` from one caller for one address in an hour                                       |
| `ORGANIZER_CODE_REQUEST_PER_ADDRESS_HOUR`            | `organizer-code-request:address-hour`        | 20 `/request-otp` for one address in an hour                                                       |
| `RESET_LINK_PER_CALLER`                              | `reset-link:caller`                          | 30 `/request-password-reset` from one caller in 15 minutes                                         |
| `RESET_LINK_PER_CALLER_AND_ADDRESS`                  | `reset-link:caller-address`                  | 5 `/request-password-reset` from one caller for one address in 15 minutes                          |
| `RESET_LINK_PER_CALLER_AND_ADDRESS_HOUR`             | `reset-link:caller-address-hour`             | 10 `/request-password-reset` from one caller for one address in an hour                            |
| `RESET_LINK_PER_ADDRESS_HOUR`                        | `reset-link:address-hour`                    | 20 `/request-password-reset` for one address in an hour                                            |
| `VERIFICATION_LINK_PER_CALLER`                       | `verification-link:caller`                   | 30 `/resend-verification` from one caller in 15 minutes                                            |
| `VERIFICATION_LINK_PER_CALLER_AND_ADDRESS`           | `verification-link:caller-address`           | 5 `/resend-verification` from one caller for one address in 15 minutes                             |
| `VERIFICATION_LINK_PER_CALLER_AND_ADDRESS_HOUR`      | `verification-link:caller-address-hour`      | 10 `/resend-verification` from one caller for one address in an hour                               |
| `VERIFICATION_LINK_PER_ADDRESS_HOUR`                 | `verification-link:address-hour`             | 20 `/resend-verification` for one address in an hour                                               |
| `SIGN_UP_PER_CALLER`                                 | `sign-up:caller`                             | 30 `/register` from one caller in 15 minutes                                                       |
| `SIGN_UP_PER_CALLER_AND_ADDRESS`                     | `sign-up:caller-address`                     | 5 `/register` from one caller for one address in 15 minutes                                        |
| `SIGN_UP_PER_CALLER_AND_ADDRESS_HOUR`                | `sign-up:caller-address-hour`                | 10 `/register` from one caller for one address in an hour                                          |
| `SIGN_UP_PER_ADDRESS_HOUR`                           | `sign-up:address-hour`                       | 20 `/register` for one address in an hour                                                          |
| `SIGN_UP_PER_CALLER_DAY`                             | `sign-up:caller-day`                         | 100 `/register` from one caller in a UTC day                                                       |
| `INVITATION_PER_INVITER`                             | `invitation:inviter`                         | 100 invitations by one inviter's account in 15 minutes                                             |
| `INVITATION_PER_ADDRESS`                             | `invitation:address`                         | 5 invitations to one address in 15 minutes                                                         |
| `CONNECT_AUTHORIZE_PER_CALLER`                       | `connect:authorize:caller`                   | 60 `/oauth/authorize` from one caller in 15 minutes                                                |
| `CONNECT_TOKEN_PER_CALLER`                           | `connect:token:caller`                       | 120 `/oauth/token` from one caller in 15 minutes                                                   |
| `CONNECT_CALLS_PER_CONNECTION`                       | `connect:calls:connection`                   | 600 `tools/call` of one connected app's connection in 10 minutes                                   |

`SIGN_UP_PER_CALLER_DAY` is counted after the quarter's own limit ([usage limits](../modules/usage-limits.md)).

Each of the organizer's sign-ins has its own three counts and each of its requests its own four, so one's use holds back no other.
Organizers on a venue's shared address share a caller's count, so each of their per-caller counts is far above what a few of them mistyping or asking again reach.
A connected app's request for consent has the one count, per caller, taken before its client document is fetched ([connected apps](../modules/connected-apps.md#the-authorization-request-and-its-consent)), and its exchange of a code or a refresh token has one per caller, taken before anything is read ([connected apps](../modules/connected-apps.md#the-code-is-exchanged-for-a-connection)).

**Every bounded route keeps one order** (`sign_in_limits.SecretBounds` for a sign-in, `_PASSWORD_SIGN_IN` and `_CODE_SIGN_IN` in `users.py`, and `sign_in_limits.MailBounds` for a request that mails).
The caller (`sign_in_limits.caller()`, the address `ProxyFix` settled by `TRUSTED_PROXY_HOPS`) is counted before the body is read, so a request that names no address still counts against its caller.
A caller is a network: an IPv4 address, an IPv6 address's /64 network, or an IPv4-mapped address's IPv4 address, so one machine is one caller on either protocol ([sign-in is bounded](../../business/rules/a-vendor-signs-in-before-applying.md#sign-in-is-bounded)).
For a sign-in the caller and the normalized address together are counted next, then the address alone (`before_the_secret`), before any account is looked up, password checked or code compared.
A try the pair refused is not counted on the address, so one caller adds to an address's count in a window at most the pair's own.
For a request that mails, the caller and the normalized address together are counted next (`before_the_mail`), then the same pair by the hour, then the address alone in the hour, before any account is looked up; a sign-up asks the human check between the caller and the pair, so a sign-up refused at its caller spends no check and one that fails the check counts against its caller only.
A request the pair refused, by the quarter or by the hour, is not counted on the address, so one caller adds to an address's hour at most the pair's count by the hour, 10 of its 20 ([`test_a_strangers_requests_use_up_no_ones.py`](../../../back-end/tests/test_a_strangers_requests_use_up_no_ones.py)).
So a refused request reads no account and sends no mail, and a refusal is the same for an address with an account and without, and whether the password or the code was right.

**A right password or code takes its try back** (`signed_in`), from the caller, the pair and the address, in the window it was counted in, whether it signs in or answers `SIGN_IN_VERIFY_FIRST`.
Only wrong tries pile up, so an organizer who signs in all day is never held back, and the E2E suite's hundreds of fixture sign-ins from one caller cost nothing.

**Past the caller's or the pair's limit `/login` and `/login-otp` answer 429** with `SIGN_IN_TOO_MANY`, "Too many sign-in attempts. Try again in {wait}, or reset your password.", under `message` on `/login` and `msg` on `/login-otp`, and the seconds left of the window in `Retry-After`.
`{wait}` is those seconds in whole minutes, rounded up (`wait_in_words`).
The password form puts "Forgot password?" beside it, as it does beside `SIGN_IN_DOES_NOT_MATCH` (`refusedSignIn` in `front-end/src/utils/signInNotice.ts`); the code form shows it alone.
Only the caller's own tries, at that address or over every address, meet it, so another caller's wrong tries never answer an organizer's right password or code with it.

**Past the address's own count a try asks the human check** (action `sign-in`) rather than refusing: with no token, or one that does not pass, `/login` and `/login-otp` answer 403 "Confirm you're a person, then try again." with `captcha: required`, under `message` and `msg`, the same for every address, and the try is taken back from the pair and the address; with a passing token the try goes on to the password or the code.
Only many callers together reach it, and a person passes the check, so the organizer still signs in ([ADR 0046](../../adr/0046-a-sign-in-limit-never-shuts-out-the-person-it-protects.md)).
The sign-in forms send no token until the server asks, so an everyday sign-in loads no script of Cloudflare's; on the 403 the form puts `HumanCheck` above its Sign in and sends once more with its token (`withHumanCheckWhenAsked` in `front-end/src/utils/captcha.ts`), and keeps it there for the page.
A second 403 says "We couldn't confirm you're a person. Try again.", and a check that cannot load says so, each in the form's line with nothing beside it.
[`back-end/tests/test_a_strangers_tries_shut_no_one_out.py`](../../../back-end/tests/test_a_strangers_tries_shut_no_one_out.py) holds each.

**The mail requests take nothing back**: every `/request-otp`, `/request-password-reset`, `/resend-verification` and `/register` counts.
In a quarter hour one caller's requests for an address leave every other caller's requests for it as they were, while the address's count by the hour, which several callers together fill, bounds one inbox's mail whoever asks; one caller alone cannot fill it, for the pair's count by the hour stops it at ten, so the person keeps at least ten of the hour's twenty for their own network.
Past a limit each answers 429 with `ASKED_TOO_OFTEN`, "You have asked several times. Try again in {wait}.", under `msg`, with `Retry-After`; past the hour's count `{wait}` is what is left of the hour, up to 60 minutes.
Below the limits each answers as it did, `/request-otp`'s and `/request-password-reset`'s per-account waits among them.
The sign-in page and the verification page say the 429's sentence after "Send the link again" in place of "If that address needs verifying, a new link is on its way.", with nothing beside it (`resentLink`); the reset page and the sign-up form show it as they show any 429's `msg`.

### A code's tries are counted in one update

**`/login-otp` counts a try on the code in the same write that finds it** (`account_secrets.try_code`): one `find_one_and_update` on `{email, secrets.code.state: "live", secrets.code.tries: {$lt: 5}}` adding one to `secrets.code.tries`, with no plain read of the account before it.
So no more than five tries ever reach one code, even when they arrive at once; a try that finds nothing to match (no account, no live code, or its five tries counted) answers `SIGN_IN_WRONG_CODE`.
The try is checked against the stored hash in constant time (`code_matches`).
A try with no live code and a try with the wrong code are answered alike (`Tried.WRONG`), so the answer never tells which.

- The fifth wrong code discards the code (`state: "discarded"`), by a write conditional on its hash and `live`, and keeps its `next_allowed_at`, so `/request-otp` keeps its wait; it answers 401 `SIGN_IN_WRONG_CODE`, as every wrong code does.
- A right code that has expired answers 400 "That code has expired. You can ask for a new code in {wait}.", and is left live, its try counted.
- A right code on an account not yet verified answers `SIGN_IN_VERIFY_FIRST` and is left live.
- A right code otherwise is used (`state: "used"`, `next_allowed_at` cleared) by a write conditional on its hash and `live`; of two right tries only the one whose write changed the account signs in, and the other answers `SIGN_IN_WRONG_CODE`.

**The organizer's one code an hour stays** ([ADR 0028](../../adr/0028-an-accounts-sign-in-secrets-are-one-machine.md), [ADR 0046](../../adr/0046-a-sign-in-limit-never-shuts-out-the-person-it-protects.md)).
Anyone may ask for an organizer's code, which mails it to the organizer, and use up its five tries.
The code sign-in then waits out the hour, while the password and the reset link stay open; the wait bounds guesses at a six-digit code to five an hour.

`{wait}` in the expired code's sentence and in `/request-otp`'s refusal, "You can ask for a new code in {wait}.", is what is left of the code's `next_allowed_at`, an hour after it expired (`CODE_WAIT`); once it is over, the expired code's sentence ends "Ask for a new one." instead, and `/request-otp` sends a code.
`/request-password-reset` keeps one link at a time the same way, by the reset link's `next_allowed_at`: until an hour after the last mailed link expired (`RESET_WAIT`), unless that link was used, which clears it, it answers 429 `NEXT_RESET_LATER`, "You can ask for another reset link in {wait}.", under `msg`, with no `Retry-After`.

**A password longer than 72 bytes** in UTF-8 (`PASSWORD_MAX_BYTES`), which bcrypt refuses to hash or check, matches no account: `_password_matches` answers false without a bcrypt check, so `/login` answers `SIGN_IN_DOES_NOT_MATCH`, never the server's fault.
`/register` and `/reset-password` refuse one before hashing, after the 8-character minimum, with 400 `PASSWORD_TOO_LONG` under `msg`, "That password is too long. Use 72 characters or fewer; an accented letter or an emoji counts as more than one.", and store nothing; the register form and the reset page show it as the server says it.

[`back-end/tests/test_the_organizer_sign_in_is_bounded.py`](../../../back-end/tests/test_the_organizer_sign_in_is_bounded.py) holds each; [`back-end/tests/test_sign_in_limits.py`](../../../back-end/tests/test_sign_in_limits.py) holds the counters.

### A failed send leaves no wait armed

**`/request-otp`, `/request-password-reset` and `/resend-verification` store their code or link before they mail it**, since the mail names it, and when the send fails they answer 500 with their own sentence as before, leaving the account free to ask again at once, with no code or reset wait armed by a mail that never went.

**A secret the provider refused is unset** (`account_secrets.refused`): no wait, no live secret, and no write that restores an earlier one.
The write is conditional on the issued hash and `sending`, so a secret a newer request or a change meanwhile left is left as it is.
So a verification link mailed before a resend that could not be mailed no longer verifies, since the resend replaced it when it issued its own: no link is left live, and the next resend mails one at once.

The counts are not taken back: a failed send still counts against the caller and the address, so a request past the pair's count in a quarter hour answers `ASKED_TOO_OFTEN` whether or not any mail went, and a failing provider cannot be asked without bound.
The vendor's code is not unset: its challenge arms no wait, and its failed send is answered as a sent one ([where it is kept](../../business/rules/a-vendor-signs-in-before-applying.md#where-it-is-kept)).
[`back-end/tests/test_a_failed_mail_leaves_no_wait_armed.py`](../../../back-end/tests/test_a_failed_mail_leaves_no_wait_armed.py) holds each, and the reset link's wait.

## The sign-in secrets

**An account's sign-in secrets are one machine, and [`back-end/account_secrets.py`](../../../back-end/account_secrets.py) is the only code that reads or writes them** ([ADR 0028](../../adr/0028-an-accounts-sign-in-secrets-are-one-machine.md)).
Each kind is one record under `secrets`, `{hash, expires_at, next_allowed_at, tries, state}`:

- `hash` is what is kept of the secret, never the secret: a code is kept salted, `"<salt>:<sha256(salt:code)>"`, as the vendor's code is, and a link as its hex SHA-256, unsalted, by which the account it names is found (`hash_link`; a link is 192 random bits, so its hash reveals nothing of it); so a copy of the database holds no code or link that signs in.
- `expires_at` and `next_allowed_at` are BSON datetimes in UTC; `next_allowed_at` is null when no wait holds back the next secret of the kind.
- `tries` counts the tries that reached a code.
- `state` is `sending` (issued, its mail not yet answered), `live`, `used` or `discarded`; an absent record is the state "none".

The kinds, `KINDS` in the module:

| Kind     | Mailed as                                           | Life      | `next_allowed_at` once mailed        | Tries            |
| -------- | --------------------------------------------------- | --------- | ------------------------------------ | ---------------- |
| `code`   | 6 digits (`generate_otp`)                           | 5 minutes | `expires_at` + 1 hour (`CODE_WAIT`)  | 5 (`CODE_TRIES`) |
| `reset`  | `token_urlsafe(24)` (`generate_reset_token`)        | 1 hour    | `expires_at` + 1 hour (`RESET_WAIT`) | not counted      |
| `verify` | `token_urlsafe(24)` (`generate_verification_token`) | 1 hour    | the moment it was mailed: no wait    | not counted      |

Every change is one write conditional on the state it moves from, and nothing else writes the field; each function takes the users collection from `api/users.py`, and reads the time from the module's `now()`.
`now()` is a function so a test can move the clock.
The server hands a stored datetime back naive, so `_utc` reads each as UTC.
Each kind's `make` calls its generator at each call, never holds it by reference, so a test that replaces `generate_otp`, `generate_reset_token` or `generate_verification_token` is heard.

| From \ event       | issue                                                                    | provider accepted           | provider refused | right try (code) / link used                   | wrong try (code)                             | password reset |
| ------------------ | ------------------------------------------------------------------------ | --------------------------- | ---------------- | ---------------------------------------------- | -------------------------------------------- | -------------- |
| none               | sending                                                                  | -                           | -                | refused                                        | refused                                      | -              |
| sending, unexpired | refused                                                                  | live, `next_allowed_at` set | none (unset)     | refused                                        | refused                                      | none           |
| sending, expired   | sending (a new one)                                                      | no write                    | no write         | refused                                        | refused                                      | none           |
| live, unexpired    | refused while `next_allowed_at` is ahead (code, reset); sending (verify) | -                           | -                | used, `next_allowed_at` cleared                | `tries` + 1; the fifth: discarded, wait kept | none           |
| live, expired      | refused while `next_allowed_at` is ahead, else sending                   | -                           | -                | refused, answered expired; a code: `tries` + 1 | `tries` + 1, as above                        | none           |
| used               | sending                                                                  | -                           | -                | refused                                        | refused                                      | none           |
| discarded          | sending once `next_allowed_at` has passed                                | -                           | -                | refused                                        | refused                                      | none           |

The "password reset" column is what a reset by the link does to the account's other secrets, the code and the verification link; for the reset link itself it is the "link used" column.
A verification link has no wait, so its `next_allowed_at` is never ahead: a new one may be asked for while the last is live, and replaces it.

- **Issue** (`issue`) is one `update_one` whose filter is the account by `id`, `email_verified: true` for a code and not true for a verification link, `next_allowed_at` null or not after now, and no unexpired `sending` record; it sets the record `sending`, with no wait.
  The secret is made before that write, so of two requests at once one mails it and the other matches nothing and is answered the wait, read once more from the account: what is left of `next_allowed_at`, or, for a secret being mailed, of its expiry and the kind's wait.
  A reset link is issued to an address never verified too, since following it proves the mailbox.
  `issue` answers None when the account is gone, or no longer holds what the kind is issued to.
  `/resend-verification` refused because another request's link is being mailed mails none and answers 200 "Verification email sent", since one link is on its way.
- **A right code used** (`use_code`) is one write conditional on the code's hash and `live`, that sets it `used` and clears its wait: True for the one try that used it, so of two right tries at once one signs in.
- **Provider accepted** (`accepted`) and **refused** (`refused`) are conditional on the issued hash, `sending` and its expiry not passed, so a later change is left alone.
- An expiry writes nothing: a `sending` record past its life is read as none, a `live` one as expired.
- **The reset link used** (`/reset-password`): `find_link` reads the account by the link's hash and `live` only to tell "Reset token has expired" from "Invalid reset token"; then `use_reset_link` is one `find_one_and_update` whose filter is the hash, `live` and `expires_at` after now: the filter that found it, with the expiry added.
  In that one write it sets the new password, a new `login_id`, `email_verified: true`, the link `used` and its `next_allowed_at` null, and unsets the code and the verification link.
  So a code or a verification link live at the reset ends with it, leaving no code wait, the address's owner can sign in once they have reset, and every sign-in issued before ends with the login id; of two uses at once one resets and the other, matching nothing, answers "Invalid reset token".
- **The verification link used** (`/verify-email`): `find_link` tells "Verification token has expired" from "Invalid verification token" the same way; then `use_verification_link` is one `find_one_and_update` on the hash, `live` and `expires_at` after now, setting `email_verified: true`, the link `used` and its `next_allowed_at` null.
  A link used meanwhile matches nothing and answers "Invalid verification token"; a live link on an address already verified is used and answers "Email already verified".
- **An operator verifies an account** ([`create_account.py`](../../../back-end/create_account.py) `verify`, through `verify_by_hand`): one `update_one` by the address that sets `email_verified: true` and unsets the verification link, as following the link would.
- **An operator makes an account** (`create`) verified and writes no sign-in secret: each is stored only once asked for, and a verified account is never mailed a verification link.

[`back-end/tests/test_the_sign_in_secret_machine.py`](../../../back-end/tests/test_the_sign_in_secret_machine.py) holds every cell of the table, by kind; [`back-end/tests/real_mongo/test_the_sign_in_secret_races.py`](../../../back-end/tests/real_mongo/test_the_sign_in_secret_races.py) runs five code requests at once, five right codes at once, and five uses of one reset link or of one verification link at once, on a real server; [`back-end/tests/test_a_stored_account_holds_no_secret_in_clear.py`](../../../back-end/tests/test_a_stored_account_holds_no_secret_in_clear.py) reads every stored account whole after a sign-up, a verification resend, a reset request and a code request, and after each secret is used, and finds no mailed secret; [`back-end/tests/test_the_sign_in_secrets_hold_one_state.py`](../../../back-end/tests/test_the_sign_in_secrets_hold_one_state.py) drives the routes for the states a reset settles; [`back-end/tests/test_the_reset_link_answers.py`](../../../back-end/tests/test_the_reset_link_answers.py) pins every answer of `/request-password-reset` and `/reset-password`; [`back-end/tests/test_the_verification_link_answers.py`](../../../back-end/tests/test_the_verification_link_answers.py) pins every answer of `/register`, `/resend-verification` and `/verify-email` but a taken address and the bounds; and [`back-end/tests/test_one_writer_of_the_sign_in_secrets.py`](../../../back-end/tests/test_one_writer_of_the_sign_in_secrets.py) scans every back-end module outside `tests/` and `migrations/` for any other naming `secrets` or an old field.
`test_a_stored_account_holds_no_secret_in_clear.py` also reads every stored account and sign-in whole for each cookie secret; it looks for no secret inside a `.hash` value unless the value is the secret itself, since a hex hash may hold a code's six digits by chance.
An E2E spec plants a code it knows with `plantSignInCode`, and a reset or verification link with `plantAccountLink`, in [`front-end/e2e/helpers/accountSecrets.ts`](../../../front-end/e2e/helpers/accountSecrets.ts), as the mail would have carried it; a spec that asks for a new link tells it from the last by the stored hash (`storedAccountLinkHash`).
The plant writes over the record a request made, so it follows the request that asks for the code or the link, or stands in for one.

### The old fields, retired

Before `secrets`, an account kept its code in clear in `otp`, `otp_expires` (an ISO string) and `otp_attempts`, its reset link in `password_reset_token` and `password_reset_token_expires`, and its verification link in `verification_token` and `verification_token_expires`.
T855 retired them: no app code reads or writes them, `User` has no field for them, and `password_reset_token` and `verification_token` are no longer lookup indexes.
A code or link mailed before [the records](../../adr/0028-an-accounts-sign-in-secrets-are-one-machine.md) existed, on an account the module had not yet read, no longer works; the account asks for another.

An account stored before T855 may still hold the fields, and loads: `User` ignores a stored key it does not name.
[`back-end/migrations/migrate_retire_old_sign_in_fields.py`](../../../back-end/migrations/migrate_retire_old_sign_in_fields.py), which Daniel runs, unsets the seven fields from every account holding any of them, in one update filtered on that, and drops the two old indexes: an ascending index on exactly one of the two token fields with no other option, whatever its name.
It never touches `secrets` or any other field.
`--dry-run` counts and writes nothing, a second run finds nothing to do, and [the release docs](../../RELEASING.md#migrate_retire_old_sign_in_fieldspy) say when to run it.
An index another run dropped first counts as dropped, and any other failure of a drop is raised.
[`back-end/tests/test_migrate_retire_old_sign_in_fields.py`](../../../back-end/tests/test_migrate_retire_old_sign_in_fields.py) holds its choices of index and its failures, and [`back-end/tests/real_mongo/test_the_old_sign_in_fields_migration_on_the_server.py`](../../../back-end/tests/real_mongo/test_the_old_sign_in_fields_migration_on_the_server.py) runs it on a real server: the dry run, a real run, a second run, and a run after a rollback put a field and an index back.
Outside the tests, no other back-end file names the fields: `account_secrets.py` no longer does, and [`migrations/add_email_verification.py`](../../../back-end/migrations/add_email_verification.py), the migration that first added them, now repairs `email_verified` alone and writes none of the seven, so a run of it after the retirement puts none back.

## Lookups

`login_id`, `secrets.reset.hash` and `secrets.verify.hash` are [lookup indexes](lookup-indexes.md), so loading the account on each request, and following a link, is one indexed read; the links' two are `account_secrets.LOOKUP_FIELDS`.
So is `id`: `get_user_by_id` reads one account by it, and `get_users_by_ids` reads many in one `find` with `$in`, answering the accounts found by id, an id with no account left out.
A read that names many people uses the batch, never one `get_user_by_id` each: the market read names every account its lists can name in one call ([one market, from the server](../conventions/one-market-from-the-server.md#the-rules)), so a market of 150 people costs the database one read of them, and the organizations read names, in one call, every person of every organization the reader is in ([the organization document](organization-document.md#the-organization)).
Accounts are made by sign-up, by `back-end/create_account.py` for an operator, and by `create_test_user.py` for the test fixtures.

## One address is one account

**Every address is stored and compared in one form:** `normalized_email()` in [`back-end/utils/email_address.py`](../../../back-end/utils/email_address.py), trimmed and lowercased, empty for none.
Every writer and lookup of an address goes through it: an organizer's account (register, sign-in, a code, a reset, the operator script), an applicant's sign-in and application, a vendor's check-in, the organizer's notes, the table-share answer and the placement trail.
Two spellings of one address used to be two accounts, and an account registered with a capital letter could sign in only spelled exactly so.

**The database is the referee**: `ensure_user_indexes()` builds the unique index `user_email` on `users.email`, and [`app.py`](../../../back-end/app.py) refuses to start without it (`verify_user_indexes`).
Register checks for the address and then inserts, two steps a double click fell between; a losing insert now meets the index and is answered as a taken address is ([a sign-up answers alike](#a-sign-up-answers-alike)).
The index is unique over the stored form, so before building it the check refuses any account whose address is not stored lowercased, naming the accounts by id and [`migrations/migrate_user_emails.py`](../../../back-end/migrations/migrate_user_emails.py), which rewrites them.
When two accounts would share an address, the migration writes nothing and names them by id: which account is kept is the organizer's call, not a migration's.
Duplicates that stop the index build are named the same way.
Refusals and the migration print ids, never addresses, because they reach an operator's terminal and the host's logs.
The driver's message is not repeated, nor kept as the cause, since a duplicate key error quotes the address.
Once the unique index stands, the boot check reads nothing more, since a boot on a serverless host is every cold start.
A plain index on `email`, which the lookup indexes once built, is replaced by the unique one; `ensure_user_indexes` is the email index's one owner.
The fix for each refusal is in [Operations](../../OPERATIONS.md#when-the-back-end-refuses-to-boot).

## Deleting an account

A person deletes only their own account, whose identity is the session's and never a header (the route once took it from `X-Owner-Email` with no sign-in required, so any caller could delete any verified account), and not while they own an organization or a market, so every organization and every market keeps an owner whose account exists: they transfer the organization's ownership, and transfer the market's ownership (`hand_on_market`, [the market's actions](../modules/market-actions.md#transfer-ownership-hand-on-market)) or delete it, first.
The email in the body must be the session's own, and any other answers 403 "You can only delete your own account" whether or not that address has an account, so the endpoint cannot be used to find which addresses are registered.
There is no exception for an unverified account, since whether an account is verified is a fact of the target, and the target is never picked by the request; cleaning up orphaned registrations is maintenance work, which `migrations/cleanup_unverified_users.py` does, not something a stranger may ask for.
`delete_user` reads the organizations whose people name them `owner` and the markets whose `roles.<id>` is `"owner"` (projecting `id` and `name`, served by the `roles.$**` [lookup index](lookup-indexes.md)), and while either finds one it answers 409 and deletes nothing.
The body's `msg` is one sentence for each, space-joined: "Transfer ownership of <organization names> before deleting this account." and "Transfer or delete <market names> before deleting this account." (`OWNS_MARKETS`), the names comma-joined; `ownedOrganizations` and `ownedMarkets` list the names, each present only when it is not empty.
A role below Owner on a market is not ownership, and the deletion goes ahead ([what each role may do](../../business/rules/what-each-role-may-do.md#a-chosen-reviewer-and-where-a-role-comes-from)).
[`test_delete_user_authorization.py`](../../../back-end/tests/test_delete_user_authorization.py) pins that only the session's own account is deleted, each refusal alone and both together, and an Admin, Editor or Viewer of a market deleted.
Deleting it takes their place in every organization's people map ([the organization's people](../modules/organization-people.md)); a role entry naming them on a market stays in that market's `roles`.
It ends every sign-in of the account too (`organizer_sessions.end_all`), and every connection of a connected app (`connected_apps.store.end_all`), so no record of either is left.

What an organizer does with their account, from registering to resetting a password, is [the accounts flows](../../business/flows/accounts.md).
