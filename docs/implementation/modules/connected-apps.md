---
layer: implementation
kind: module
describes:
  - back-end/connected_apps/
  - back-end/app.py#verify_connected_app_indexes
  - back-end/sign_in_limits.py#CONNECT_AUTHORIZE_PER_CALLER
  - front-end/src/router/index.ts
  - back-end/tests/test_the_connectors_metadata.py
  - back-end/tests/test_a_client_document_is_fetched_with_care.py
  - back-end/tests/test_an_authorization_request.py
  - back-end/tests/test_consent_is_given_once.py
verified: 2026-12-15
sources:
  - T847
---

# Connected apps

An organizer manages a market from Claude or ChatGPT, signed in as themselves, through an authorization server and a connector this back end hosts.
[`back-end/connected_apps/`](../../../back-end/connected_apps/) holds the first parts of it: what turns it on, the metadata a client reads first, the fetch of a client's own document, and the authorization request with the organizer's consent.
An app can now be sent to sign in and be given a code; the tokens and the connector are built on these files.
What the organizer sees is [connecting an app](../../business/flows/connecting-an-app.md), and what is kept is [the stored shapes](../data/connected-apps.md).

## The files

- [`config.py`](../../../back-end/connected_apps/config.py) reads `API_URL`, this back end's public origin, and builds from it the issuer (`API_URL`), the protected resource (`API_URL/mcp`, the address an organizer pastes) and each endpoint.
  It also holds the scopes (`markets:read`, `markets:write`, `offline_access`) and each thing's lifetime: a request 10 minutes, a code 60 seconds, an access token 1 hour, a refresh token 30 days.
- [`routes.py`](../../../back-end/connected_apps/routes.py) is the blueprint `connected_apps`, registered by `app.py` with no prefix.
  `GET /.well-known/oauth-authorization-server` (RFC 8414) answers the endpoints, `S256` as the only code challenge, no client secret, `client_id_metadata_document_supported` and `authorization_response_iss_parameter_supported`, with `Cache-Control: public, max-age=300`.
  It names no `registration_endpoint`: an app registers by the address of its own document, not by dynamic registration.
  It is public and asks for nothing, so `test_every_route_asks.py` lists it under `PUBLIC`.
  It also holds the authorization request's four routes, below.
- [`client_documents.py`](../../../back-end/connected_apps/client_documents.py) turns a client id into the document it points at, and holds the cache of the ones it has fetched.
- [`consent.py`](../../../back-end/connected_apps/consent.py) is the only reader and writer of `connected_app_requests`, and builds every address a browser is sent back to the app on.

## The connector is off without `API_URL`

**Unset, the connector is off**, as Discord is without its values ([the Discord connection](discord.md)): its metadata answers 404 `{"error": "Connected apps are not set up on this Conventioner."}`, and so will every route built on this.
The variable is never a boot requirement, but a set one must be an `https://` origin with no path, since every address a client is sent is built from it and a client that followed an `http://` one would send a code and a token in the clear.
`check_public_endpoint_defenses` ([`app.py`](../../../back-end/app.py)) refuses a set one that is not, listed with every other problem; one trailing slash is dropped.
Only a process under `ALLOW_INSECURE_LOCAL_DEV` takes `http://`, and only for `127.0.0.1` or `localhost` with a port, the address a local stack answers at ([security invariants](../conventions/security-invariants.md#the-one-escape-hatch)).

## A client document is fetched with care

A connected app names itself by the address of its document (a Client ID Metadata Document), and the authorization request that carries the address is public, so anyone can make this server fetch any address.
`read(client_id)` therefore treats the address as hostile, by the rules in [a client document is fetched with care](../conventions/security-invariants.md#a-client-document-is-fetched-with-care): a plain `https://` address with a path, the host resolved once with every answer public, the connection made to the vetted address, no redirect, a 5 second whole-fetch deadline, 64 KiB, a JSON type, and a document validated down to a name, redirect addresses and a client id equal to its own address.
It raises `ClientDocumentRefused`, whose `reason` is `client`, naming no rule and none of the document's words, since the words are the stranger's.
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

**The indexes are built at boot** by `verify_connected_app_indexes` ([`app.py`](../../../back-end/app.py)), the way `verify_organizer_session_indexes` builds the organizer sessions' ([ADR 0029](../../adr/0029-an-organizers-sign-in-is-kept-on-the-server.md)): a process that cannot hold one logs "Refusing to start: Could not build the indexes on client_documents ..." (or `connected_app_requests`) with the error's class and code, never the driver's words, and re-raises.

**A local stack answers for a client with `CLIENT_DOCUMENT_FAKE`**, honoured only under the hatch and refused on a deployed host like every switch in `LOCAL_SWITCHES`, since a local stack and its E2E cannot reach a public client id.
With both on, the document is read from the `fake_client_documents` collection (`{_id: <client id>, document: {...}}`) and validated as a fetched one is; nothing is fetched or cached, and each use is logged.

## How it is tested

- [`test_the_connectors_metadata.py`](../../../back-end/tests/test_the_connectors_metadata.py): the metadata as the spec gives it from `API_URL`, the off answer, the boot's refusal of a deployed `http://` or pathed `API_URL` and its welcome of a loopback one under the hatch, and the index at boot and its refusal.
- [`test_a_client_document_is_fetched_with_care.py`](../../../back-end/tests/test_a_client_document_is_fetched_with_care.py): each rule above, with the network faked at the socket (`getaddrinfo`, `create_connection` and the TLS context), so the connection made, its host name and each timing are the ones asserted; and the cache's clamp, its failures not kept, and the fake's two switches.
- [`test_an_authorization_request.py`](../../../back-end/tests/test_an_authorization_request.py): the off 404, each refusal to the front end's page and each later error back to the redirect, the stored request and the 302, the scope rules and the caller limit's 429.
- [`test_consent_is_given_once.py`](../../../back-end/tests/test_consent_is_given_once.py): the three consent routes, signed in and out, the scopes each answer grants, a second answer and an ended request, and the origin check.
- [`theConsentScreen.test.ts`](../../../front-end/src/__tests__/theConsentScreen.test.ts): the screen, as [connecting an app](../../business/flows/connecting-an-app.md) says.
