---
layer: implementation
kind: adr
describes:
  - back-end/connected_apps/client_documents.py
  - back-end/connected_apps/store.py
  - back-end/connected_apps/routes.py
verified: 2026-12-15
sources:
  - T847
status: accepted
---

# Conventioner is the authorization server of its own connector

The module it constrains: [connected apps](../implementation/modules/connected-apps.md), in [`client_documents.py`](../../back-end/connected_apps/client_documents.py), [`store.py`](../../back-end/connected_apps/store.py) and [`routes.py`](../../back-end/connected_apps/routes.py).

## Context

Daniel wanted organizers to set up a market from Claude and from ChatGPT (H397).
Both reach a remote MCP server by OAuth 2.1, and the MCP specification of 2026-07-28 makes the server a resource server that names its authorization server.
Conventioner had no tokens and no OAuth: an organizer signs in by password or emailed code into a sign-in kept on the server ([ADR 0029](0029-an-organizers-sign-in-is-kept-on-the-server.md)).
Authlib, the usual Python library, implements neither Client ID Metadata Documents nor resource indicators, the two things an MCP authorization server is shaped around, and Dynamic Client Registration is deprecated by the same specification.

## Decision

**Conventioner is its own authorization server, in the Flask back end, and registers clients by Client ID Metadata Document alone.**

- A client's id is the HTTPS address of its JSON document, fetched only from a public address pinned for the connection, with no redirect, in 5 seconds and 64 KiB, cached for its `max-age` between 5 minutes and 24 hours; there is no registration endpoint.
- The organizer signs in on the front end as always, and consents there: the screen names the app, its host, the organizations it reaches, and changing as a tick apart from reading.
- A code lives 60 seconds and is used once; an access token 1 hour; a refresh token 30 days and is rotated on each use, and one presented after its rotation ends the connection.
- Every token is a random secret kept only as its SHA-256, beside its connection, which holds the account's id and its login id; a connection lives only while that login id is the account's, so a password reset and Sign out everywhere end every connection as they end every sign-in, and deleting the account and Disconnect delete it.
- Every authorization response carries `iss`; every token is for the one resource, `<API_URL>/mcp`, and refused for any other.
- The connector is off until `API_URL` is set.

## Consequences

- An app with a client document at a public HTTPS address can ask an organizer for consent; the consent screen's host is what tells Claude from a lookalike.
- A copy of the database connects nobody, and no key signs anything, so there is no secret to rotate.
- A client that knows only Dynamic Client Registration cannot connect until an endpoint is added for it.
- Each tool call reads the token, its connection and the account: three indexed reads.

## Considered and rejected

- **Authlib**, extended with CIMD and resource checks: the extensions are most of the work, inside a library's model of clients stored in a database.
- **Dynamic Client Registration beside CIMD**: deprecated, and neither Claude nor ChatGPT needs it; every registration would be a stored client to clean up.
- **Signed JWT access tokens**: a token could not be ended before it expires without a lookup, which an opaque token needs anyway, and a signing key would be one more secret.
- **The consent screen on the back end**: the back end serves no pages; the front end has the sign-in, the components and the address the organizer trusts.
