---
layer: implementation
kind: data
describes:
  - back-end/connected_apps/consent.py
  - back-end/connected_apps/client_documents.py
  - back-end/tests/test_consent_is_given_once.py
verified: 2026-12-15
sources:
  - T847
---

# Connected apps' stored shapes

Two collections hold what a connected app's sign-in leaves on the server.
[`consent.py`](../../../back-end/connected_apps/consent.py) is the only reader and writer of `connected_app_requests`, and [`client_documents.py`](../../../back-end/connected_apps/client_documents.py) of `client_documents`.
The routes that use them are [the connected apps module](../modules/connected-apps.md)'s, and what the organizer sees of a request is [connecting an app](../../business/flows/connecting-an-app.md).

## `connected_app_requests`

One document is an app's request for an organizer's consent, kept from the moment `/oauth/authorize` accepts it.

- `_id` is the SHA-256 of the request id the browser is sent on with, never the id.
  The id is random (`secrets.token_urlsafe(32)`), appears only in the address `/connect/<id>`, and is hashed again to be found, so a copy of the collection answers no request.
- `client_id`, `client_name` and `redirect_uri` are the app's own address, its name as its document gave it, and the redirect address it asked for, already matched to one the document registered.
- `code_challenge` is the app's S256 challenge, 43 to 128 characters of the URL-safe set.
- `scopes` are the scopes asked, in the server's order, with `markets:read` always among them.
- `state` is the app's own `state`, or null, and `resource` is the connector's address the app asked for.
- `created_at` and `expires_at`, ten minutes apart.
- `status` is `asked`, `allowed` or `denied`.
- `user_id` and `code_hash` are null until the request is allowed.
  An allowed request also holds `granted_scopes`, `login_id`, and `code_expires_at`, 60 seconds on.
  The code is kept as its SHA-256 hash only, as the request id is.

**The index `connected_app_request_expires_at`** is a TTL index on `expires_at` that removes a request once it is past it; `ensure_connected_app_request_indexes` builds it, `verify_connected_app_indexes` ([`app.py`](../../../back-end/app.py)) calls it at boot, and a process that cannot build it logs the error's class and code and refuses to start.
Reads ignore a request past `expires_at` whether or not the index has removed it yet.

**An answer is one conditional write.**
`allow` and `deny` are each one `find_one_and_update` whose filter is the hash of the id, `status` `asked` and `expires_at` after now.
A second click, a second tab or a replay matches nothing and is told the request has ended, in the same sentence as an expired or never-made one, so the answer says nothing of which it was.
`allow` grants `markets:read` always, `markets:write` only when the app asked for it and the organizer ticked "changes", and `offline_access` when asked.
The address it builds sends the browser to the app's own redirect, keeping the redirect's query and adding `code`, `state` (when sent) and `iss`; `deny` builds one with `error=access_denied`.
A redirect is trusted only once `redirect_matches` has matched it: exactly, but for a registered `http` loopback address, which matches any port.

## `client_documents`

A fetched client document, by its address: `{_id, document, fetched_at, expires_at}`, kept for the `max-age` it answered with, clamped to between 5 minutes and 24 hours, and 1 hour without one.
Its TTL index is built at boot with the request's, and its fetch rules are [a client document is fetched with care](../conventions/security-invariants.md#a-client-document-is-fetched-with-care).

## How it is tested

- [`test_consent_is_given_once.py`](../../../back-end/tests/test_consent_is_given_once.py): the one conditional write, a double answer, an expired request, the scopes granted, the hashes kept, and the redirects built.
