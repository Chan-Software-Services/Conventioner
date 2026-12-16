---
layer: implementation
kind: module
describes:
  - back-end/app.py#a_request_loader
  - back-end/connected_apps/connector.py
  - back-end/connected_apps/guide.py
  - back-end/connected_apps/in_process.py
  - back-end/connected_apps/tools.py
  - back-end/tests/real_mongo/test_a_connected_app_sets_up_a_market_on_the_server.py
  - back-end/tests/test_a_tool_is_refused_as_the_app_is.py
  - back-end/tests/test_a_tools_change_is_recorded_through_its_app.py
  - back-end/tests/test_only_a_tool_signs_in_as_a_connected_app.py
  - back-end/tests/test_the_connector_challenges.py
  - back-end/tests/test_the_connector_is_built_once.py
  - back-end/tests/test_the_tools_read_no_applicant.py
---

# The connector

The connector is the MCP server an organizer's AI app talks to, at `/mcp` on this back end.
It answers the app's tool calls as the organizer who connected it, with exactly the organizer's rights, by making the app's own requests in process.
What a connection may do is [a connected app acts as its organizer](../../business/rules/a-connected-app-acts-as-its-organizer.md).
The connection it trusts is made by [connected apps](connected-apps.md); why a tool is a request and not a call of a service is [ADR 0054](../../adr/0054-a-connected-apps-tool-is-the-apps-own-request-made-in-process.md).

## The files

- [`connector.py`](../../../back-end/connected_apps/connector.py) builds the MCP server on its first request, verifies a bearer, registers the tool table's rows and the guide's prompt, serves the guide's instructions, answers the challenges and serves the protected resource's metadata.
- [`tools.py`](../../../back-end/connected_apps/tools.py) is the tool table: a row is a tool's name, what the AI is told, its scope, its annotations, the `(method, rule)` pairs of the app's routes it asks and the function that asks them and answers a projection.
- [`guide.py`](../../../back-end/connected_apps/guide.py) is what the AI is told: the instructions the server serves at discovery, and the prompt `set_up_a_market`.
- [`in_process.py`](../../../back-end/connected_apps/in_process.py) makes a tool's request of the app and returns its status and JSON.
- `a_request_loader` in [`app.py`](../../../back-end/app.py) signs the connection's account in for that one request.
- [`routes.py`](../../../back-end/connected_apps/routes.py) holds the two Flask routes: `/mcp` (GET, POST and DELETE) and `/.well-known/oauth-protected-resource/mcp`, both a 404 while the connector is off (`API_URL` unset, [the switch](connected-apps.md#the-connector-is-off-without-api_url)).

## It is built once, on its first request

The official MCP SDK is an ASGI application; the back end is WSGI.
`/mcp` hands the request to the SDK through `a2wsgi`'s bridge, so every other route is served as before.
The SDK and the bridge cost about half a second of CPU to import, so `get()` builds the connector under a lock on the first request, and `import app` imports no `mcp` module ([`test_the_connector_is_built_once.py`](../../../back-end/tests/test_the_connector_is_built_once.py) runs that in a fresh interpreter).

- The SDK runs stateless and answers JSON (`stateless_http`, `json_response`), so no session lives in memory and any instance answers any call.
- Its session manager must be entered once on a loop that stays alive, so the connector starts a thread (`connector-loop`) that holds it open and waits up to five seconds for it to say it is up.
- A start that fails answers 503 `{"error": "The connector is starting. Try again."}`, and the next request builds again.
- The SDK's transport security allows the host of `API_URL` and no `Origin`, so a browser page's request is a 403.
- The two eras of the protocol, `2026-07-28` and `2025-06-18`, are both answered as JSON by the one server.

## What a request meets, in order

1. **The connector's switch**: off, a 404, as no route.
2. **The bearer**: the SDK's verifier reads it with `store.check` ([the code is exchanged for a connection](connected-apps.md#the-code-is-exchanged-for-a-connection)): a missing, unknown, expired, revoked or other-resource token is the SDK's 401 with its `WWW-Authenticate`, naming the metadata address.
3. **The scope**: a `tools/call` of a row that writes, with a token that lacks `markets:write`, is a 403 `insufficient_scope` whose `WWW-Authenticate` names both scopes, so the app asks the organizer to allow changes; the tool checks the scope again before it makes its request, and answers "Changing a market needs the markets:write scope."
4. **The call limit**: each `tools/call` counts against the connection's limit (`connect:calls:connection`, counted as [the table of limits](../data/users-and-email.md#the-sign-in-is-bounded) says, [sign-in is bounded](../../business/rules/a-vendor-signs-in-before-applying.md#sign-in-is-bounded)); past it the answer is a JSON-RPC error `-32000` with `Retry-After`, in words the AI can read out.
5. **The tool**, as below.

The route reads the bearer before the SDK does, so a call is checked twice and a token revoked between the two is the SDK's refusal.
A request the route cannot place (no body that is a tool call, no bearer) is handed over as it is, for the SDK to answer, or to refuse when its bearer does not stand.
The protected resource's metadata is the route's own answer and not the SDK's, because the SDK advertises the scopes it requires of every request, and this resource requires `markets:read` but names `markets:write` too.

## A tool is the app's own request, made in process

A tool function takes `app`, an `Asker` bound to the verified connection, and asks `app.get(path)`, `app.put(path, body)` or `app.post(path, body)`.
The request is made with Werkzeug's test client, with no cookie jar, the origin of `API_URL` as its base and the connection in the WSGI environ key `conventioner.connected_app`.

- A client's header arrives in the environ as `HTTP_*`, so no request from the network can set that key; [`test_only_a_tool_signs_in_as_a_connected_app.py`](../../../back-end/tests/test_only_a_tool_signs_in_as_a_connected_app.py) sends a header named like the key and gets no sign-in.
- Flask-Login asks `a_request_loader` only for a request with no session and no remember cookie, which is what an in-process request is; it loads the connection's account with `get_user_by_id` and no sign-in is made, so no session or cookie is made and the server keeps nothing of the request.
- The loader honours the key only for a `(method, rule)` that a row of the table lists (`tools.the_routes_a_tool_may_ask()`), so a route outside the table answers 401 with the key set.
- A `market_id` that holds `/`, `?`, `#` or `%` would change which route is asked, so the tool asks for `no-such-market`, a market that does not exist, in its place: the request is still made, but only ever to `/markets/no-such-market`, and the app answers as it does for a market that does not exist.
- A route's refusal is the tool's: `ToolRefused` carries the route's own sentence to the AI as a tool error.
- Each request is made inside an app context of its own, because a tool runs inside the `/mcp` request and Flask would lend that one, with the account an earlier request of the tool signed in cached in `g`, so the loader would not be asked again.
- The answer's cookies are dropped, and the request carries no `Origin`, so the request-origin check never meets it.
- An answer is built by naming the fields it keeps, so nothing of an applicant passes: no applicant, vendor, layout, assignment, person or deletion tool exists.

A browser's sign-in is read as before, and an old `remember_token` cookie still signs no one in ([users](../data/users-and-email.md)); the user loader that reads the session is named `a_legacy_remembered_account`.

### The tools

| Tool                        | Scope           | Asks                                                        | Answers                                                                                                                                                                                                                                                                                                      |
| --------------------------- | --------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `list_markets`              | `markets:read`  | `GET /markets`                                              | each market the organizer can see: `id`, `name`, `organization`, `phase`, `marketDates`                                                                                                                                                                                                                      |
| `list_organizations`        | `markets:read`  | `GET /organizations`                                        | each organization: `id`, `name`, `yourRole`                                                                                                                                                                                                                                                                  |
| `get_market_setup`          | `markets:read`  | `GET /markets/<market_id>`                                  | the market's `id`, `name`, `address`, `phase`, `howVendorsApply`, its `plan` (dates, tiers, locations, sections, pricing, table types), the setup's revisions and lock reasons, `yourRefusals`, and `whatIsLeft`: the message of each blocker of opening applications                                        |
| `get_application_form`      | `markets:read`  | `GET /markets/<market_id>/application-form`                 | the form's `questions`, `unaskedEssentials`, `essentialQuestions`, `editable`, `lockReason` and `formRevision`                                                                                                                                                                                               |
| `get_market_counts`         | `markets:read`  | `GET /markets/<market_id>/stats`                            | the applicants' counts (`total`, `addedByHand`, `states`, `openedAt`, `closedAt`) and the room                                                                                                                                                                                                               |
| `create_market`             | `markets:write` | `POST /markets`                                             | the new market's `marketId` and its setup, as `get_market_setup` answers it; its `creationDate` is now                                                                                                                                                                                                       |
| `rename_market`             | `markets:write` | `PUT /markets/<market_id>/name`                             | the setup, read again after the write                                                                                                                                                                                                                                                                        |
| `save_market_plan`          | `markets:write` | `GET /markets/<market_id>`, `PUT /markets/<market_id>/plan` | the setup; each part given (`market_dates`, `tiers`, `locations`, `sections`, `pricing`) replaces that part of the stored plan whole, `priority` and `assignmentOptions` stay as stored (empty, as the plan page sends them, on a market no plan was saved on yet), and the caller's `plan_revision` is sent |
| `choose_how_vendors_apply`  | `markets:write` | the same two                                                | the setup, with `intakeMode` set and the stored plan sent back                                                                                                                                                                                                                                               |
| `save_table_types`          | `markets:write` | `PUT /markets/<market_id>/table-types`                      | the setup                                                                                                                                                                                                                                                                                                    |
| `save_application_form`     | `markets:write` | `PUT /markets/<market_id>/application-form`, `GET` of it    | the form as `get_application_form` answers it; the organizer's own `questions` and `unaskedEssentials` replace the stored ones whole, with the caller's `form_revision`, which is required                                                                                                                   |
| `save_review_highlights`    | `markets:write` | `PUT /markets/<market_id>/review-highlights`                | the setup; `keys` lead the reviewer's card, or `nothing_leads_the_card` says none does                                                                                                                                                                                                                       |
| `save_automatic_rejections` | `markets:write` | `PUT /markets/<market_id>/rejection-rules`                  | the setup; `rules` reject an answer to a choice question, or `no_automatic_rejections` says none does                                                                                                                                                                                                        |
| `open_applications`         | `markets:write` | `POST /markets/<market_id>/transition` to `applications`    | the setup, now in the Applications phase; a `409 preconditions_not_met` is the error "Applications cannot open yet:" and each blocker's message                                                                                                                                                              |

`open_applications` is the one move, and the one tool annotated `destructiveHint` true and `idempotentHint` false: opening applications settles the setup, and the market goes back to draft only while no one has applied, so a client asks the organizer first.
It asks the Move a phase row, so an Editor is refused as the app refuses them; the other three ask Change the form, and the highlights and rejections are not locked by the form's lock.
Every write tool says `readOnlyHint` false, and the three form writes are idempotent.

`list_markets` serves the market's `id`, the one every other route accepts, and no role: the list serves none, and a test holds it so.
`list_organizations` is the organizer's own role in each organization, and `yourRefusals` of a market lists which of its change setup, change form and move phase actions the app refuses them, read from the market's action refusals.

### A tool's change is recorded as its organizer's

A write tool is the app's own write, so its change is one history entry under the organizer, with the route's row and kind ([ADR 0017](../../adr/0017-one-history-for-every-change.md)).
`a_request_loader` sets `History.connected_app` to `{app, connection}` for the request it signs in, the `Asker` clears it when the request is done, and `history._write` adds it to the entry as `via`, a market's and an organization's alike (`create_market` writes the organization's entry too); the front end words it "<person>, through <app>" ([the history's entry](../data/history.md#an-entry)).
A refusal is the route's own sentence as a tool error, and a `409 market_changed` adds "Read the market again before changing it.".
A write that answers the setup reads the market again after the write, so the AI is never told a stale plan.

### The guide

The server's instructions, served at discovery, say that the AI acts as the signed-in organizer with exactly their rights, that it follows the prompt to set up a market, that it reads a market before changing it and sends back the `planRevision` or `formRevision` it read, and that it never asks an organizer to paste applicants' data.
The prompt `set_up_a_market` takes an optional `market_id` and walks the steps in the app's order; with a `market_id` it begins by reading that market, and it ends by asking the organizer before `open_applications` for a form market, or by sending a Google Form market's organizer to import the responses at `/markets/<id>/import`.
Its wording follows [the market guide](market-guide.md) for the same step, and a test holds that wording in the prompt as the connector serves it.

## How it is tested

- [`test_the_connector_challenges.py`](../../../back-end/tests/test_the_connector_challenges.py) drives `/mcp` with the SDK's own client (a loopback server, protocol `2026-07-28`) and by hand (protocol `2025-06-18`): the 401 challenges, the metadata, the annotations of `tools/list`, the 403 `insufficient_scope`, the call limit, the `Origin` 403 and the 404 while the connector is off.
  It also holds that the instructions are served at discovery, and that the prompt is listed and got with and without `market_id`.
- [`test_the_tools_read_no_applicant.py`](../../../back-end/tests/test_the_tools_read_no_applicant.py) holds each read tool's answer: its projection for an organizer who may read, the app's own refusal for one who may not (a stranger's market is the app's 404 sentence), `whatIsLeft` equal to the blockers' messages, and that on a market with applications, example columns, an import mapping, people with access and a review team no answer holds an applicant's address, name or answer, nor a key outside its allowlist.
- [`test_a_tool_is_refused_as_the_app_is.py`](../../../back-end/tests/test_a_tool_is_refused_as_the_app_is.py) runs one table of cases through the route and through the tool and holds that the refusal's sentence and the stored market are the same: a Viewer (an Editor, for `open_applications`), an archived market, a settled setup, a form the applications lock, a stale or missing revision, a key a question may not use, a rule a question cannot carry, an invalid body, an organization the organizer is not in, a taken address, and a route that throws; a market with blockers, or a Google Form market with no imported responses, is refused with each blocker's message.
- [`test_a_tools_change_is_recorded_through_its_app.py`](../../../back-end/tests/test_a_tools_change_is_recorded_through_its_app.py) holds each write tool's entry (the organizer, the route's row and kind, `via`; `open_applications`'s is the phase move the app records), that a change made in the app has no `via`, and that `create_market`'s organization entry has it.
- [`real_mongo/test_a_connected_app_sets_up_a_market_on_the_server.py`](../../../back-end/tests/real_mongo/test_a_connected_app_sets_up_a_market_on_the_server.py) serves the back end on a loopback port over a real MongoDB, with `API_URL` set to it and the app's client document faked, and drives the SDK's own `OAuthClientProvider` through the whole sign-in: the organizer signed in, the consent allowed, the code traded, the token used.
  The app then lists markets, creates one, chooses how vendors apply, saves the plan, the table types, the form, the review highlights and the automatic rejections, and opens applications.
  It holds that nothing is left to do, that the market is in Applications, and that the history holds each change under the organizer with `via` naming the app and the connection.
  A second organizer's connection reaches nothing of the first's, each tool being refused as the app refuses that person, and a connection that may not change anything is answered 403 `insufficient_scope` on every write tool.
- [`test_the_connector_is_built_once.py`](../../../back-end/tests/test_the_connector_is_built_once.py) holds that `import app` imports no `mcp` module, and that two first requests build one connector.
- [`test_only_a_tool_signs_in_as_a_connected_app.py`](../../../back-end/tests/test_only_a_tool_signs_in_as_a_connected_app.py) holds the environ key, the dropped cookies and the browser's own sign-in.
- `/mcp` and its metadata are public rows of [`test_every_route_asks.py`](../../../back-end/tests/test_every_route_asks.py): they ask for no sign-in, because the bearer is theirs.
