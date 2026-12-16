---
layer: implementation
kind: adr
describes:
  - back-end/connected_apps/connector.py
  - back-end/connected_apps/in_process.py
  - back-end/connected_apps/tools.py
status: accepted
---

# A connected app's tool is the app's own request, made in process as its organizer

The module it constrains: [the connector](../implementation/modules/the-connector.md), in [`connector.py`](../../back-end/connected_apps/connector.py), [`in_process.py`](../../back-end/connected_apps/in_process.py) and [`tools.py`](../../back-end/connected_apps/tools.py).

## Context

The connector's tools have to refuse whatever the app refuses the same organizer, in the same words.
The app's routes do part of that work themselves (parsing and checking the body, `@login_required`) and the services the rest, so a tool that called a service would skip the route's half, or need every route moved into its service first.
The official MCP Python SDK is an ASGI application, and the back end is a WSGI Flask app on Vercel, whose launcher serves WSGI by a thread per request and ASGI by uvicorn.
A spike served the SDK on a Flask route through `a2wsgi`, both protocol eras, with the SDK's own client.

## Decision

**Each tool makes one or two requests of the app's own routes, in the same process, as the connection's organizer, and the MCP SDK is served on a Flask route through a bridge.**

- The tool's request goes through Werkzeug's WSGI client with the verified connection in the WSGI environ key `conventioner.connected_app`, which a client's headers cannot set; the Flask-Login request loader signs that connection's account in for that request alone, and only for a `(method, rule)` a row of the tool table lists.
- The request carries no cookie and no `Origin`, and the answer's cookies are dropped.
- `/mcp` is a Flask route handing the request to the SDK (stateless, JSON answers) through `a2wsgi`, on an event loop thread the connector starts, with the SDK's session manager entered once; the connector is built on the first call, under a lock, so no other cold start pays for the import.
- The resource's metadata is a Flask answer too, since the SDK names the scopes it requires of every request, and the resource requires `markets:read` but names `markets:write` as well.
- A read answers a projection that names its fields, so nothing of an applicant passes; a write needs the `markets:write` scope, challenged with `403 insufficient_scope` before the SDK is reached.
- No tool exists for applicants, vendors, layouts, the assignment, people or deletion.

## Consequences

- A change to a route's checks reaches its tool with no change to the tool.
- A tool call costs one in-process request more than a direct call: the route's parsing and the answer's JSON.
- Every existing route is served as before: the bridge is on two paths only, and `import app` imports no `mcp` module.
- A new tool is a row of the tool table, and the loader's list of routes follows from the rows.
- A bearer is read twice on a tool call, by the challenge before the SDK and by the SDK's verifier.

## Considered and rejected

- **Tools calling the services directly**: a route's own checks would be skipped or would have to move first, route by route.
- **An ASGI entry mounting Flask**: every route would change server under it on Vercel, for two paths' sake.
- **A hand-written JSON-RPC endpoint**: the 2026-07-28 protocol (discovery, header checks, two eras at once) is what the SDK keeps up to date.
- **A second Vercel project for the connector**: a second deploy, domain and set of variables for one route.
