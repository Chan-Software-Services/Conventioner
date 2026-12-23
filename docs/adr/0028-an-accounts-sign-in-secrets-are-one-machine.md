---
layer: implementation
kind: adr
describes:
  - back-end/account_secrets.py
  - back-end/tests/test_one_writer_of_the_sign_in_secrets.py
  - back-end/tests/test_the_sign_in_secret_machine.py
status: accepted
---

# An account's sign-in secrets are one machine

## Context

An organizer's account holds three secrets a mail carries: a sign-in code, a reset link and a verification link.
Each was kept in the database as it was mailed, in ten loose fields (`otp`, `otp_expires`, `otp_attempts`, and a token and an expiry for each link), and each route read them and wrote them in its own way.
So their states mixed in ways nobody chose: two requests for a code at once could both find no wait and mail two codes, of which only the later signed in; a refused mail put back what the account held before, by a write of its own.
And a copy of the database held every live code and link as it was mailed.

## Decision

**Each kind of secret is one record under the account's `secrets` field, and [`back-end/account_secrets.py`](../../back-end/account_secrets.py) is the only code that reads or writes them.**

- A record is `{hash, expires_at, next_allowed_at, tries, state}`; `state` is `sending`, `live`, `used` or `discarded`, and an absent record is "none".
- What is stored is a hash, never the secret: a code salted, as the vendor's code is, and a link as its SHA-256, by which its account is found, so a copy of the database holds nothing that signs an account in.
- Every change is one write conditional on the state it moves from, so two requests at once meet in the filter and one of them wins.
  The module's table of (state, event) is the whole of what may happen, and a test, [`back-end/tests/test_the_sign_in_secret_machine.py`](../../back-end/tests/test_the_sign_in_secret_machine.py), holds every cell of it.
- A secret is issued as `sending` before it is mailed; the provider's answer makes it `live` with its wait, or unsets it, so a mail the provider refused leaves no wait and no live secret, and nothing earlier is written back.
- Every function takes the users collection from `api/users.py`, so there is one handle to the collection, and reads the time from the module's own `now()`.
- A source scan, [`back-end/tests/test_one_writer_of_the_sign_in_secrets.py`](../../back-end/tests/test_one_writer_of_the_sign_in_secrets.py), fails when any other back-end module names the field, a path under it or an old field.
  It leaves `migrations/` out with the tests, and counts neither a docstring nor any name passed to `string_field`, in whatever module, since that reads a request body: the `"otp"` that `/login-otp` reads names the field a code is entered in, not a stored one.
- For one release the legacy fields were still read: the first time the module read an account holding them it turned them into records in one conditional write and unset them, so a secret mailed before the deploy kept working until it would have expired.
  T855 deleted that upgrade and the fields, and a script Daniel runs unsets them from every account.

The kinds, their life and their waits, and the table, are in [users, and the one spelling of an address](../implementation/data/users-and-email.md#the-sign-in-secrets).

## As built

- The sign-in code is the module's first kind, `secrets.code`: `/request-otp` issues it, `/login-otp` counts a try in the write that finds it.
- The reset link is its `reset` kind: `/request-password-reset` issues it, and `/reset-password` uses it in one write that also sets the password, verifies the address, ends the code and replaces the login id.
- The verification link is its `verify` kind, with no wait: sign-up inserts the account holding it `sending`, `/resend-verification` issues a new one that replaces the last, `/verify-email` uses it in one write that verifies the address, and `create_account.py verify` ends it as it verifies the account.
- A resend the provider refused leaves no verification link, as a refused code or reset link leaves none: the route that put back the link mailed before is gone, and no back-end code outside the module writes an old field but `migrations/migrate_retire_old_sign_in_fields.py`, which unsets them; the old migration that first added them (`migrations/add_email_verification.py`) now repairs `email_verified` alone, so a run of it after the retirement puts none back.

## Consequences

- A code request costs one write before the mail and one after it; the code sign-in costs one read, which the release that read the legacy fields made two.
- A state no row of the table names cannot be written, so a later change to how a secret lives is a change to the table and its test.
- An E2E spec cannot read a secret out of MongoDB: it plants one it knows, as the mail would carry it (`front-end/e2e/helpers/accountSecrets.ts`).
- A code's wait holds whoever spent its tries: anyone may ask for an organizer's code, which mails it to the organizer, and use up its five tries, and the code sign-in then waits out the hour, while the password and the reset link stay open; kept so, since the wait bounds guesses at a six-digit code to five an hour ([ADR 0046](0046-a-sign-in-limit-never-shuts-out-the-person-it-protects.md)).
