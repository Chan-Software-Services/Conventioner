---
layer: implementation
kind: data
describes:
  - back-end/connected_apps/client_documents.py
  - back-end/connected_apps/consent.py
  - back-end/connected_apps/store.py
  - back-end/tests/real_mongo/test_connections_on_the_server.py
  - back-end/tests/test_a_connection_is_made_once.py
  - back-end/tests/test_consent_is_given_once.py
  - back-end/tests/test_the_connected_apps_list.py
  - back-end/tests/test_what_ends_a_connection.py
---

# Connected apps' stored shapes

Four collections hold what a connected app's sign-in leaves on the server.
[`consent.py`](../../../back-end/connected_apps/consent.py) is the only reader and writer of `connected_app_requests`, [`client_documents.py`](../../../back-end/connected_apps/client_documents.py) of `client_documents`, and [`store.py`](../../../back-end/connected_apps/store.py) of `connected_apps` and `connected_app_tokens`.
The routes that use them are [the connected apps module](../modules/connected-apps.md)'s, and what the organizer sees of a request is [connecting an app](../../business/flows/connecting-an-app.md).

## `connected_app_requests`

One document is an app's request for an organizer's consent, kept from the moment `/oauth/authorize` accepts it.

- `_id` is the SHA-256 of the request id the browser is sent on with, never the id.
  The id is random (`secrets.token_urlsafe(32)`), appears only in the address `/connect/<id>`, and is hashed again to be found, so a copy of the collection answers no request.
- `client_id`, `client_name` and `redirect_uri` are the app's own address, its name as its document gave it, and the redirect address it asked for, already matched to one the document registered.
- `code_challenge` is the app's S256 challenge, 43 to 128 characters of the URL-safe set.
- `scopes` are the scopes asked, in the server's order, with `markets:read` always among them.
- `state` is the app's own `state`, or null, and `resource` is the connector's address the app asked for.
- `created_at` and `expires_at`, ten minutes apart until the request is allowed, when `expires_at` moves to ten minutes from then, so the request outlives its code and a replay of the code can still find it.
- `status` is `asked`, `allowed`, `used` or `denied`.
- `user_id` and `code_hash` are null until the request is allowed.
  An allowed request also holds `granted_scopes`, `login_id`, and `code_expires_at`, 60 seconds on.
  The code is kept as its SHA-256 hash only, as the request id is.

**Two indexes** are built at boot: `connected_app_request_expires_at`, a TTL index on `expires_at` that removes a request once it is past it, and `connected_app_request_code` on `code_hash`, which the exchange of a code and the check for a replayed one read by; `ensure_connected_app_request_indexes` builds them, `verify_connected_app_indexes` ([`app.py`](../../../back-end/app.py)) calls it at boot, and a process that cannot build them logs the error's class and code and refuses to start.
The consent screen's reads and its answers ignore a request past `expires_at` whether or not the index has removed it yet.

**An answer is one conditional write.**
`allow` and `deny` are each one `find_one_and_update` whose filter is the hash of the id, `status` `asked` and `expires_at` after now.
A second click, a second tab or a replay matches nothing and is told the request has ended, in the same sentence as an expired or never-made one, so the answer says nothing of which it was.
`allow` grants `markets:read` always, `markets:write` only when the app asked for it and the organizer ticked "changes", and `offline_access` when asked.
The address it builds sends the browser to the app's own redirect, keeping the redirect's query and adding `code`, `state` (when sent) and `iss`; `deny` builds one with `error=access_denied`.
The app's token request **redeems** the code in one more conditional write: the code's hash, `status` `allowed`, `code_expires_at` after now and the app's `client_id`, `redirect_uri`, `resource` and the S256 challenge of its `code_verifier` are all the filter, and it sets `used`.
A caller who cannot use a code matches nothing and spends nothing, and of two redemptions of one good code one wins.
The winner then stores the `connection_id` it made on the request, which is how a code presented again is told from a code never given, and ends that connection, while the request is kept: `REQUEST_LIFETIME` (ten minutes) after the allow, until the TTL index removes it.
A redirect is trusted only once `redirect_matches` has matched it: exactly, but for a registered `http` loopback address, which matches any port.

## `connected_apps`

One document is a connection: an app an organizer allowed, made once by `store.connect` from a request just redeemed.

- `_id` is a random id (a UUID), the one `GET /connected-apps` lists and `DELETE /connected-apps/<id>` takes.
- `user_id` and `login_id` are the account that allowed it and the login id that account held then; the connection is live only while the account exists and still holds that login id ([ADR 0029](../../adr/0029-an-organizers-sign-in-is-kept-on-the-server.md)'s rule for a sign-in, kept for a connection).
- `client_id`, `client_name`, `scopes` and `resource` are what the request was granted for.
- `created_at`, `last_used_at` (null until used, then at most once an hour) and `refresh_expires_at`, 30 days after the last refresh token was issued, or an hour after the connection for one made without `offline_access`.

**Two indexes** are built at boot: `connected_app_refresh_expires_at`, a TTL index on `refresh_expires_at` that removes a connection with no refresh token left to live by, and `connected_app_user` on `user_id`, which the list and `end_all` read by.

## `connected_app_tokens`

One document is one token: `{_id, connection_id, kind, scopes, expires_at, rotated_at}`.

- `_id` is the SHA-256 of the token, which is `secrets.token_urlsafe(32)` and is never stored, so a copy of the database connects nobody and no key signs anything.
- `kind` is `access` (an hour) or `refresh` (30 days).
  An access token's `scopes` may be narrower than the connection's; a refresh token keeps the connection's.
- `rotated_at` is null until the refresh token is exchanged.
  The exchange is one conditional write on `rotated_at` null and `expires_at` after now, so of two refreshes of one token one rotates; the other, and any later presentation of the rotated token, ends the connection and the tokens it holds then.
  The winner may issue its pair after that ending has run.
  A connection's first pair can meet an ending the same way, so every pair is issued by one step that inserts both tokens and then sets the connection's `refresh_expires_at`.
  When that matches no connection, the step deletes its own pair and the grant answers `invalid_grant`: the pair is whole or gone, never the one token an ending's delete between the two inserts would leave ([how the tokens are issued](../modules/connected-apps.md#the-code-is-exchanged-for-a-connection)).

**Two indexes** are built at boot: `connected_app_token_expires_at`, a TTL index on `expires_at`, and `connected_app_token_connection` on `connection_id`, which ending a connection reads by.
A process that cannot build any of the four logs the error's class and code and refuses to start, as for the request's.
The token check and the refresh exchange refuse a token past `expires_at` whether or not the index has removed it yet, though presenting an expired, rotated refresh token or revoking an expired token still ends its connection.

**What ends a connection** is `store.end` (Disconnect, for one's own only), `store.end_all(user_id)` (Sign out everywhere, a password reset and deleting the account, beside `organizer_sessions.end_all`), a refresh token revoked or replayed, a code presented twice while its request is kept (`REQUEST_LIFETIME`, ten minutes, after the allow, until the TTL index removes it), and the TTL.
A login id replaced by any means ends every connection of the account at the next token check, even where `end_all` was not called.

## `client_documents`

A fetched client document, by its address: `{_id, document, fetched_at, expires_at}`, kept for the `max-age` it answered with, clamped to between 5 minutes and 24 hours, and 1 hour without one.
Its TTL index is built at boot with the request's, and its fetch rules are [a client document is fetched with care](../conventions/security-invariants.md#a-client-document-is-fetched-with-care).

## How it is tested

- [`test_consent_is_given_once.py`](../../../back-end/tests/test_consent_is_given_once.py): the one conditional write, a double answer, an expired request, the scopes granted, the hashes kept, and the redirects built.
- [`test_a_connection_is_made_once.py`](../../../back-end/tests/test_a_connection_is_made_once.py): redeeming a code, each mismatch, a replayed code, a refresh and its narrowing, a replayed refresh token, a Disconnect or a replay between the two inserts of a pair leaving neither token, expiry, revocation and the token limit.
- [`test_what_ends_a_connection.py`](../../../back-end/tests/test_what_ends_a_connection.py): Sign out everywhere, a password reset and deleting the account end that account's connections and no other's; Sign out does not; a replaced login id fails the next check.
- [`test_the_connected_apps_list.py`](../../../back-end/tests/test_the_connected_apps_list.py): the list's shape and order, Disconnect and its 404.
- [`test_connections_on_the_server.py`](../../../back-end/tests/real_mongo/test_connections_on_the_server.py): the indexes and TTLs a real server stores, and two exchanges of one code, and two refreshes of one token, at once.
