---
layer: implementation
kind: module
describes:
  - back-end/app.py#verify_connected_app_indexes
  - back-end/connected_apps/
  - back-end/sign_in_limits.py#CONNECT_AUTHORIZE_PER_CALLER
  - back-end/sign_in_limits.py#CONNECT_TOKEN_PER_CALLER
  - back-end/tests/connection_helpers.py
  - back-end/tests/real_mongo/test_connections_on_the_server.py
  - back-end/tests/test_a_client_document_is_fetched_with_care.py
  - back-end/tests/test_a_connection_is_made_once.py
  - back-end/tests/test_an_authorization_request.py
  - back-end/tests/test_consent_is_given_once.py
  - back-end/tests/test_the_connected_apps_list.py
  - back-end/tests/test_the_connectors_metadata.py
  - back-end/tests/test_what_ends_a_connection.py
  - front-end/src/router/index.ts
---

# Connected apps

An organizer connects Claude or ChatGPT to their account, signed in as themselves, through an authorization server this back end hosts for its connector.
[`back-end/connected_apps/`](../../../back-end/connected_apps/) holds the parts of it that make a connection: what turns it on, the metadata a client reads first, the fetch of a client's own document, the authorization request with the organizer's consent, and the exchange of the code for tokens that an organizer's account events end.
An app can be sent to sign in, be given a code, trade it for an access and a refresh token, and be disconnected by the organizer; [the connector](the-connector.md) is built on these files, and answers the app's tool calls; [a connected app acts as its organizer](../../business/rules/a-connected-app-acts-as-its-organizer.md) says what a connection may do.
What the organizer sees is [connecting an app](../../business/flows/connecting-an-app.md), and what is kept is [the stored shapes](../data/connected-apps.md).

## The files

- [`config.py`](../../../back-end/connected_apps/config.py) reads `API_URL`, this back end's public origin, and builds from it the issuer (`API_URL`), the protected resource (`API_URL/mcp`, the one a token is for) and each endpoint.
  It also holds the scopes (`markets:read`, `markets:write`, `offline_access`) and each thing's lifetime: a request 10 minutes, a code 60 seconds, an access token 1 hour, a refresh token 30 days.
- [`routes.py`](../../../back-end/connected_apps/routes.py) is the blueprint `connected_apps`, registered by `app.py` with no prefix.
  `GET /.well-known/oauth-authorization-server` (RFC 8414) answers the endpoints, `S256` as the only code challenge, no client secret, `client_id_metadata_document_supported` and `authorization_response_iss_parameter_supported`, with `Cache-Control: public, max-age=300`.
  It names no `registration_endpoint`: an app registers by the address of its own document, not by dynamic registration.
  It is public and asks for nothing, so `test_every_route_asks.py` lists it under `PUBLIC`.
  It also holds the authorization request's four routes, below.
- [`client_documents.py`](../../../back-end/connected_apps/client_documents.py) turns a client id into the document it points at, and holds the cache of the ones it has fetched.
- [`consent.py`](../../../back-end/connected_apps/consent.py) is the only reader and writer of `connected_app_requests`, and builds every address a browser is sent back to the app on.
  It also redeems a request's code, once, for the token exchange (`redeem`).
- [`store.py`](../../../back-end/connected_apps/store.py) is the only reader and writer of `connected_apps` and `connected_app_tokens`: it makes a connection, checks and rotates its tokens, revokes, ends one or every one of an account, and lists them.
  `check` answers the live connection to the connector as `connection_id`, `user_id`, `client_id`, `client_name`, `resource` and `scopes`, or nothing.

## The connector is off without `API_URL`

**Unset, the connector is off**, as Discord is without its values ([the Discord connection](discord.md)): its metadata answers 404 `{"error": "Connected apps are not set up on this Conventioner."}`, and so does every route built on this, the connector's `/mcp` among them.
The variable is never a boot requirement, but a set one must be an `https://` origin with no path, since every address a client is sent is built from it and a client that followed an `http://` one would send a code and a token in the clear.
`check_public_endpoint_defenses` ([`app.py`](../../../back-end/app.py)) refuses a set one that is not, listed with every other problem; one trailing slash is dropped.
Only a process under `ALLOW_INSECURE_LOCAL_DEV` takes `http://`, and only for `127.0.0.1` or `localhost` with a port, the address a local stack answers at ([security invariants](../conventions/security-invariants.md#the-one-escape-hatch)).

## A client document is fetched with care

A connected app names itself by the address of its document (a Client ID Metadata Document), and the authorization request that carries the address is public, so anyone can make this server fetch any address.
`read(client_id)` therefore treats the address as hostile, by the rules in [a client document is fetched with care](../conventions/security-invariants.md#a-client-document-is-fetched-with-care): a plain `https://` address with a path, the host resolved once with every answer public, the connection made to the vetted address, no redirect, a 5 second whole-fetch deadline, 64 KiB, a JSON type, and a document validated down to a name, redirect addresses and a client id equal to its own address.
It raises `ClientDocumentRefused`, whose `reason` is `client`, the only thing the browser is told; its message names the rule but repeats none of the document's words, since the words are the stranger's.
`/oauth/authorize` calls it, once per request.

**A valid document is kept in `client_documents`** by its address, `{_id, document, fetched_at, expires_at}`, for the `max-age` it answered with, clamped to between 5 minutes and 24 hours, and 1 hour without one.
The lookup ignores a row past `expires_at` whether or not the TTL index has removed it, since the index removes on its own schedule.
A refused document and a failed fetch are never kept: the next request asks again.

## The authorization request and its consent

**`GET /oauth/authorize`** is public, since the app's browser has no session here, and counted per caller before anything is fetched by `connect:authorize:caller` ([`sign_in_limits.py`](../../../back-end/sign_in_limits.py)), 60 in 15 minutes ([the sign-in is bounded](../data/users-and-email.md#the-sign-in-is-bounded)), so a caller cannot make the server fetch a stranger's address without bound.
It answers in this order:

1. The connector off answers 404, as the metadata does.
2. A client document that is refused sends the browser to the front end's own `/connect/refused?reason=client`, and a `redirect_uri` the document did not register to `?reason=redirect`: never to the app, since an address not yet matched is not one to send a browser to.
3. From there every fault goes back to the app's own redirect, its query kept, with `error`, `error_description`, `state` when sent and `iss`: `unsupported_response_type` for anything but `code`, `invalid_request` for a challenge that is not S256 of 43 to 128 characters, or for no `resource`, and `invalid_target` for a `resource` that is not the connector's address.
4. A good request is kept by `consent.ask`, with the scopes normalised (none asked is all three, unknown ones are ignored, `markets:read` is added), and the browser is sent to `<FRONTEND_URL>/connect/<id>`.

**Three routes answer the consent screen, signed in**, and each answers 404 `{"error": "This connection request has ended. Start again from the app."}` for a request that is answered, expired or never made.
Which of the three it was is never said.

- `GET /oauth/requests/<id>` answers `{clientName, clientHost, redirectHost, asksToChange, organizations}`, the organizations the signed-in organizer belongs to, sorted by name.
- `POST /oauth/requests/<id>/allow` takes `{changes: true|false}`; anything but a true `changes` grants no write.
  It answers `{redirect}`, the app's address with `code`, `state` and `iss` added.
- `POST /oauth/requests/<id>/deny` answers `{redirect}` with `error=access_denied`.

The front end navigates to the address with `window.location.assign`, since the page's policy lets a form go only to this site.
Its routes are `/connect/:requestId`, signed in, and `/connect/refused`, public, both in [`router/index.ts`](../../../front-end/src/router/index.ts) before `/:marketSlug` ([every market page has an address](../conventions/every-market-page-has-an-address.md)).

**The indexes are built at boot** by `verify_connected_app_indexes` ([`app.py`](../../../back-end/app.py)), the way `verify_organizer_session_indexes` builds the organizer sessions' ([ADR 0029](../../adr/0029-an-organizers-sign-in-is-kept-on-the-server.md)): a process that cannot hold one logs "Refusing to start: Could not build the indexes on client_documents ..." (or `connected_app_requests`, or `connected_apps and connected_app_tokens`) with the error's class and code, never the driver's words, and re-raises.

**A local stack answers for a client with `CLIENT_DOCUMENT_FAKE`**, honoured only under the hatch and refused on a deployed host like every switch in `LOCAL_SWITCHES`, since a local stack and its E2E cannot reach a public client id.
With both on, the document is read from the `fake_client_documents` collection (`{_id: <client id>, document: {...}}`) and validated as a fetched one is; nothing is fetched or cached, and each use is logged.

## The code is exchanged for a connection

**`POST /oauth/token`** is public and cookie-free, takes a form (a JSON body is 400 `invalid_request`), and its grant answers and errors carry `Cache-Control: no-store`.
It is counted per caller before anything is read by `connect:token:caller` (`CONNECT_TOKEN_PER_CALLER`, 120 in 15 minutes, [the sign-in is bounded](../data/users-and-email.md#the-sign-in-is-bounded)), a 429 past it.
A browser's `Origin` outside the front end's list is refused by the origin check every public route has.
Its two grants answer the RFC 6749 errors as JSON `{error, error_description}` and name no rule of the one that failed beyond what the RFC does:

- `authorization_code` redeems the code with its `code_verifier` (S256 of the stored challenge), the `client_id` and the `redirect_uri` it was asked for, and the `resource`.
  The code is single use: `consent.redeem` marks the request `used` in one conditional write, so of two exchanges of one code one wins.
  A code that is unknown, expired, for another client, address or verifier, or already used answers 400 `invalid_grant`, and a code used a second time ends the connection its first use made, since two holders of one code mean it leaked, for as long as its request is kept: `REQUEST_LIFETIME` (ten minutes) after the allow, until the TTL index removes it, after which the second use ends nothing.
  A `resource` other than the one the code was asked for is `invalid_grant`; `invalid_target` and `invalid_scope` are the refresh grant's.
  A code whose account is gone, or no longer holds the login id it was allowed under (a password reset or Sign out everywhere in between), is `invalid_grant` too, and makes no connection.
  It answers `{access_token, token_type: "Bearer", expires_in, refresh_token, scope}`; the refresh token is there only when `offline_access` was granted.
- `refresh_token` rotates the token: the old one is marked `rotated_at` in one conditional write and a new pair is issued, so of two refreshes of one token one rotates and the other is refused.
  The rotating one answers its pair only when the connection outlives the pair's issue; a replay that ends the connection first makes it `invalid_grant` too, with no token left ([the step below](#the-code-is-exchanged-for-a-connection)).
  A rotated token presented again ends the whole connection, and a token of another client or past its life is `invalid_grant`.

**Both grants issue their tokens through one step, `store._issue_pair`, which confirms the connection after its inserts.**
It inserts the access token, then the refresh token when there is one, then sets the connection's `refresh_expires_at`.
Whatever ends a connection deletes it before its tokens, and that delete may run between the two inserts and take only the access token.
So when the confirm matches no connection, the step deletes the pair it inserted, and the grant answers `invalid_grant`.
When the confirm matches, any ending's delete of the tokens comes after both inserts, so it cannot leave one token of the pair.
The pair is whole or gone, never one token left over.

A connection made without `offline_access` has no refresh token to live by, so it ends an hour after it was made (`refresh_expires_at`), with its one access token.
**`POST /oauth/revoke`** (RFC 7009) answers `{}` with 200 for any token, known or not, so it says nothing of what exists; it ends the connection a refresh token belongs to, and an access token alone, and ignores a token issued to another client.

**An organizer's side of it is two signed-in routes**: `GET /connected-apps` answers a bare array of the organizer's connections (`id`, `clientName`, `clientHost`, `scopes`, `connectedAt`, `lastUsedAt`), newest first, and `DELETE /connected-apps/<id>` answers `{message: "Disconnected."}`, or 404 `{"error": "That app is not connected."}` for one that is not theirs, ended or never made.
Nothing of a token is ever listed.

**Tokens are kept as a session is**: an opaque `secrets.token_urlsafe(32)` handed out once, and only its SHA-256 kept as `_id`, so a copy of the database connects nobody ([the stored shapes](../data/connected-apps.md)).
`store.check` is the one place a token is judged: it must exist, be unexpired and not rotated, and its connection's account must exist and still hold the `login_id` the connection was made under.
The account's own events end every connection with `store.end_all`, called beside `organizer_sessions.end_all` in `users.py`: Sign out everywhere, a password reset and deleting the account ([users and the one spelling of an address](../data/users-and-email.md)), so the Sign out everywhere dialog says it disconnects every connected app.
`last_used_at` is written at most once an hour.

**The indexes are built at boot** with the other two collections' (`verify_connected_app_indexes`): a TTL on each collection's expiry and a lookup on `user_id` and on `connection_id`.

## How it is tested

- [`test_the_connectors_metadata.py`](../../../back-end/tests/test_the_connectors_metadata.py): the metadata as the spec gives it from `API_URL`, the off answer, the boot's refusal of a deployed `http://` or pathed `API_URL` and its welcome of a loopback one under the hatch, and the index at boot and its refusal.
- [`test_a_client_document_is_fetched_with_care.py`](../../../back-end/tests/test_a_client_document_is_fetched_with_care.py): each rule above, with the network faked at the socket (`getaddrinfo`, `create_connection` and the TLS context), so the connection made, its host name and each timing are the ones asserted; and the cache's clamp, its failures not kept, and the fake's two switches.
- [`test_an_authorization_request.py`](../../../back-end/tests/test_an_authorization_request.py): the off 404, each refusal to the front end's page and each later error back to the redirect, the stored request and the 302, the scope rules and the caller limit's 429.
- [`test_consent_is_given_once.py`](../../../back-end/tests/test_consent_is_given_once.py): the three consent routes, signed in and out, the scopes each answer grants, a second answer and an ended request, and the origin check.
- [`test_a_connection_is_made_once.py`](../../../back-end/tests/test_a_connection_is_made_once.py): the exchange as an app sends it, each refusal, the code's single use and the replay that ends the connection, the refresh rotation and its replay, a Disconnect between an exchange's two inserts and a replay between a refresh's two inserts each leaving neither token, the scopes and the resource, no-store, form only, the caller limit, and revocation.
- [`test_what_ends_a_connection.py`](../../../back-end/tests/test_what_ends_a_connection.py): Sign out everywhere, a password reset and deleting the account each end every connection of the account and no other's, and a token is refused once its account is gone or has a new login id.
- [`test_the_connected_apps_list.py`](../../../back-end/tests/test_the_connected_apps_list.py): the list and the disconnect, signed in and out, one organizer's never another's, and no token in either answer.
- [`test_connections_on_the_server.py`](../../../back-end/tests/real_mongo/test_connections_on_the_server.py): on a real MongoDB, the indexes and their expiry, and two exchanges of one code, or two refreshes of one token, at once making or rotating once ([the real MongoDB suite](../testing/real-mongo-suite.md)).
  The fake-based files share [`connection_helpers.py`](../../../back-end/tests/connection_helpers.py).
- [`theConsentScreen.test.ts`](../../../front-end/src/__tests__/theConsentScreen.test.ts): the screen, as [connecting an app](../../business/flows/connecting-an-app.md) says.
