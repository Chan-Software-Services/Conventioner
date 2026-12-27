---
layer: implementation
kind: module
describes:
  - back-end/api/market_actions.py
  - back-end/api/markets.py#ARCHIVED_STILL_TAKES
  - back-end/api/markets.py#_market_change
  - back-end/api/markets.py#copy_organization_default
  - back-end/api/markets.py#get_permission_history
  - back-end/api/markets.py#hand_on_market
  - back-end/api/markets.py#read_refused
  - back-end/api/markets.py#reset_permission
  - back-end/api/markets.py#reset_permissions
  - back-end/api/markets.py#role_action_refusals
  - back-end/api/markets.py#set_permission
  - back-end/api/permissions.py#market_role_of
  - back-end/api/permissions.py#role_reaches
  - back-end/api/permissions.py#user_has_permission
  - back-end/tests/real_mongo/test_handing_a_market_on_on_the_server.py
  - back-end/tests/test_a_change_records_under_the_row_it_asked.py
  - back-end/tests/test_a_chosen_reviewer_decides.py
  - back-end/tests/test_every_check_names_an_action.py
  - back-end/tests/test_every_screen_asks_the_table.py
  - back-end/tests/test_handing_a_market_on.py
  - back-end/tests/test_only_an_asking_writes_a_markets_history.py
  - back-end/tests/test_the_market_keeps_its_own_rows.py
  - back-end/tests/test_the_organizations_default.py
  - front-end/src/__tests__/support/servedAnswers.ts
  - front-end/src/assets/types/datatypes.ts#Market
  - front-end/src/assets/types/datatypes.ts#PermissionTableRow
sources:
  - E39
  - E39/F01/S01
  - E39/F01/S02
  - E39/F01/S03
  - E39/F01/S04
  - E39/F02/S01
  - E42/F01/S01
  - E40/F01/S03
  - E41/F01/S01
  - E38/F04/S02
  - E38/F05
  - E41/F01/S02
  - E38/F06/S01
  - E38/F07/S02
  - E46/F01/S02
  - E43/F01/S03
  - E38/F07/S03
  - E44/F01/S01
  - E44/F01/S02
  - E38/F10/S01
  - E46/F01/S05
  - E38/F12/S01
---

# The market's actions

[`back-end/api/market_actions.py`](../../../back-end/api/market_actions.py) is the table of who may do what on a market: one row per action, each saying the lowest role that may take it.
Every permission check on a market in the back end asks a row, and none names a role of its own.
The rows are the rule [what each role may do](../../business/rules/what-each-role-may-do.md), and their built-in defaults are the thresholds each check held before the table existed (E39/F01/S01).
`test_every_check_names_an_action.py` holds the table to an exact list of rows, E39's and later ones, among them E38/F04's stop row, E38/F06/S01's change row, E38/F07's reviewers rows and E44/F01's payment rows, and without the form amendment's, which E38/F04 removed.
A market keeps the rows it differs on, and its owner changes them (E39/F01/S03, [ADR 0019](../../adr/0019-a-markets-permissions-are-a-table.md)).

## The interface

**A row is an `Action`**: a stable `id`, its `group` and `label` (the epic's table), its `default` (a `MarketRole`, meaning that role and every one above it, Owner > Admin > Editor > Viewer), `may_what` (the words after "may" in its refusal), `fixed` (a row nobody may change) and `on_top_of` (the row it is asked on top of: the change row rides on the giving row, E38/F06/S01).
**A row on top of another takes both**: `refusal` and `role_refusal` ask the row under it first and answer in its words, so every check of the change row (the verdict writes, `may_overturn` for each write that judges the rules again, and `actionRefusals` on the market read) refuses whoever the giving row refuses, wherever its owner set the change row, and `who_may` names the stricter of the two for `whoMay`.
`action(...)` adds a row to `ACTIONS` and returns it, and refuses an id the table already has; each row is a module constant (`MOVE_PHASE`, `ASSIGN`, ...).

**One question answers every check**: `refusal(row, user_email, market, organization)` is None when the person may, or the row's sentence when they may not; `may(...)` is the same as a bool.
The row asks the role `minimum_role(row, market)` gives: the market's own row where it holds one, else the row's default (below).
The person's role is the one `get_user_market_role` resolves (the market's own and the one its organization gives, the higher counting, [the organization document](../data/organization-document.md#what-a-person-may-do-on-a-market)), and `refusal` ranks it through `user_has_permission` in [`back-end/api/permissions.py`](../../../back-end/api/permissions.py), which nothing else calls.
`role_refusal(row, role, rows, chosen)` asks a row of a role already resolved, on a market holding `rows`, for the market read, which resolves the person's role once, and the markets list, which resolves each entry's role from the market and the organization its memo holds (`_summary_role`) and passes the rows of the market as the read parses it; both rank through `role_reaches`, the one ranking.
Both ask the read row the same way, through `read_refused` in [`back-end/api/markets.py`](../../../back-end/api/markets.py), so the list leaves out every market the read answers as absent ([the organization document](../data/organization-document.md#what-a-person-may-do-on-a-market)).

**A write asks its row with `ask`, and records its change through the answer** (T105-9): `ask(row, user_email, market, organization)` is an `Asked` holding the row, the market's id, the person as the actor, and `refused`, which is what `refusal` answers, since `ask` asks through it.
`Asked.record(*, kind=None, vendors=(), subject=None, detail)` writes the change's entry into [the market's history](../data/history.md) under that row and as that person, through the history's private writer `History._record`, so it never raises for the entry and builds the subject and the detail under its guard.
The history is imported inside `record`, not at the top of the module, since the history imports this module for its rows.
**A change records under the row it asked** ([ADR 0038](../../adr/0038-a-change-records-under-the-row-it-asked.md)): `Asked.record`, and for the few records no request asks the history's `unasked` door, are the only ways a change a row asks is recorded on a market, beside an applicant's own `record_applicant`, so the history and the table cannot disagree on what a change was let through on.
Called on an `Asked` that was refused it raises `RecordedARefusal`, an `AssertionError`: a refused write raises before it writes anything, so a record of one is a programming error, answered to no client.
`_market_change(market_id, user, row)` in [`back-end/api/markets.py`](../../../back-end/api/markets.py) loads a market for a write and asks its row, and returns a `MarketChange` of the market, the organization it read, and the `Asked`; it is not found, refused as an unreadable market, refused in the row's words, then refused as archived whoever may, in that order.
Every write of the markets module loads through it and records through its `Asked`, but for the role writes, the transfer of ownership and the invitations to a role (sending, withdrawing and accepting one), which load the market themselves since an archived market still takes them, and ask their rows with `ask`; an invitee's decline, which records through the unasked recorder (`History.unasked`, `AN_INVITEE_ANSWERS`), since the invitee holds no row; a move (`take_move`), which records through the recorder its caller passes; a market's deletion, which asks its row with `refusal` and records in the organization's history; and a market's creation, which records in the organization's history (T352).
So does every write of the placements, the payments and the organizer's door, each handing its `Asked` to the helpers that record for it: the history's placement writers, payments' `assignment_written`, `keep_freed_line` and `deduct_freed_day`, and attendance's `record_attendance`, `undo_attendance`, `record_check_out` and `undo_check_out`; a free asked to deduct asks "Change the amount owed" with `ask` too, and records the deduction through that asking.
The routes of `app.py` that check a row and leave the write to another module ask it with `ask` and hand that module the `Asked`: every review write the giving row's (`_reviewer_on`, held in its `Reviewer`), a verdict and a selection's the change row's too (`_reviewing`, the applicants module's `Reviewing`, whose entry goes through the one the write took), the import and the start the import row's (`_importing_market_document`, held in its `ImportingMarket`), and publishing results and stopping applications their own; the markets module hands the Choose reviewers asking to `review_team.choose`.
So does every write of the Discord connection, vendor info, added vendors and the table types; the floorplan routes ask with the floorplans access module's `market_asking` or `image_asking`, which answer the `Asked` their delete records through, and saving a floorplan to a market asks with `ask`.
A write that asks a second row only to check it, as vendor info and the Discord match's decline ask "Update info the assignment or price reads" of an answer the assignment or a price reads, asks it with `refusal` of the person and organization its change let in, and records its one entry through the first row's asking.
`_market_change` is the one loader for a change; the two it replaced, which returned the market without the asking, are gone (T352).
[`back-end/tests/test_a_change_records_under_the_row_it_asked.py`](../../../back-end/tests/test_a_change_records_under_the_row_it_asked.py) pins `ask` against `refusal` for every row and role, the entry `Asked.record` writes, the refused record's error, `_market_change`'s refusals and their order, the rules' asking below, that a move is recorded through the recorder its caller passes `take_move`, that a verdict records through the changing row's asking exactly when it wrote a decided application, that a change of reviewers records under the asking it is given and nothing for a refused one, and that each placement writer records under the row of the asking it is given, and nothing for a refused one.
[`back-end/tests/test_only_an_asking_writes_a_markets_history.py`](../../../back-end/tests/test_only_an_asking_writes_a_markets_history.py) reads every server module and fails one but the history and this module that uses the history's private writers or its collection, opens the unasked door outside the functions it lists, or builds a recorder by hand, each with its reason ([the market's history](../data/history.md)).

**Being chosen as a reviewer passes the giving row** (E38/F07/S03, [ADR 0020](../../adr/0020-an-application-is-dealt-to-one-reviewer.md)): `refusal` and `role_refusal` answer None for `give-verdicts` to someone its role refuses when they are a chosen reviewer and their role reaches `review-when-chosen`.
`refusal` reads it off the market's team by address (`is_chosen`); `role_refusal` takes it as `chosen`, which the market read passes once and the markets list once for each entry (`_listed`), both from the reader's address, so a card answers the giving row as the market's page does.
A row on top of the giving row asks it with the same `chosen`, so a chosen Viewer is refused a change of verdict in the change row's own words.
[`back-end/tests/test_a_chosen_reviewer_decides.py`](../../../back-end/tests/test_a_chosen_reviewer_decides.py) pins every review write for each role, chosen and not, and the row raised.
`may_be_chosen(user_id, market, organization)` asks `review-when-chosen` of someone known by id, their role resolved by `market_role_of` in [`back-end/api/permissions.py`](../../../back-end/api/permissions.py) with the organization already loaded: whom the chooser is offered (`reviewer_candidate_ids`, `reviewerCandidates`) and which chosen reviewers are still able (`review_team.eligible`).

**A refusal is a sentence naming who may**: `refusal_sentence(row, required)` is "Only <who> may <may_what>.", <who> naming `required`, the role the row asks on the market refusing (its default when not given): "someone who holds a role", "an Editor, an Admin or the owner", "an Admin or the owner" or "the market's owner".
So with "Check vendors in" set to Admin on a market, an Editor there is told "Only an Admin or the owner may check vendors in at this market."
A route answers it as its 403 body, through a `ForbiddenError` or a `{"error": ...}` it returns ([an exception never reaches a client](../conventions/an-exception-never-reaches-a-client.md)).

**`roles_row(role)`** is the row that gives or takes a role: Editor and Viewer roles one row, Admin roles (and the Owner role, which a market's one owner already holds) another.

**A story that gates a new action adds a row with `action(...)` and asks it**; it never compares a role itself.
A switch row (on or off rather than a role) arrives with the first story that needs one.

## The rules of a market's life keep their place

The table says only who may.
The rules of a market's life stay where they were and refuse whoever may: an archived market refuses every change (`archived_refusal`, and `_market_change` for every write that loads through it), verdicts settle on entering assignment (`verdict_refusal`), a vendor is added from Assignment on (`adding_refusal`), tables are allocated only in Assignment (`assign_refusal`), and applications are stopped and taken again only on a market whose vendors apply on its page, in Applications (`applications_stop_refusal`, served as `applicationsStopReason`).
Each check keeps the order it had, so every route answers each person as it did before the table: a write that loads through `_market_change`, `market_refusal`, `_importing_market_document`, `save_floorplan_to_market`, publish-results and the applications stop ask the row first and the archived rule after it; `verdict_refusal`, given the giving row's asking, answers the archived rule first.

## Each route's row

**A verdict on an application already approved or rejected asks two rows**: the giving row at `_reviewer_on`, and the change row of each application it writes (E38/F06/S01); what the reviewer saw (`seen`) says which: one they saw undecided gives, held on that status, so a verdict landing between their look and the write is the 409 it always was ([what each role may do](../../business/rules/what-each-role-may-do.md#where-it-is-kept)).

**Taking a role asks both roles rows first**: `DELETE /markets/:id/roles/<user_id>` (`remove_market_role`) asks the Editor-and-Viewer row and the Admin row before it looks at the person, so someone both refuse reads the Editor-and-Viewer row's refusal whoever the person is, and learns nothing of what they hold (T181); then it answers someone holding no role as gone, refuses taking the only owner, and asks the row of the role taken.
Each role write records through the asking of the row that gives the role (`_record_role`), among the rows its check asked: the Admin row when an Admin or Owner role is either side of the change.
An accepted invitation records its `role_given` through the inviter's asking of the row that gives the role, asked again when it is accepted (`give_role_by_invitation`).

**A write of the plan asks two rows**: its own row always, and the Assignment row too when the plan changes the assignment rules, which ride in it; restating them asks only its own row.
The plan write's own row is Market Setup, and the start from a CSV's is the import's.
A market with no setup yet holds the rules a new plan starts with (`assignment_rules` in [what an assignment was made from](made-from.md)), so a first plan that keeps them asks only the write's own row.
Both ask the Assignment row through one function, `ask_assign_if_the_rules_change`, which takes the market, the plan `prepared_plan` parsed, the requester and the organization, raises the row's refusal as a 403, and returns the Assignment row's `Asked` when the plan changes the rules, None when it changes none, so the rules' entry can be recorded only through the asking that let it in.
`save_plan` passes the organization its load read to ask Market Setup (`_market_change`), and records the rules' entry through the Assignment row's `Asked` it returned, so a restated plan asks and records only Market Setup's; the start's confirm passes the one `_importing_market_document` read to ask the import's row ([the CSV proposal and start](csv-proposal-and-start.md#sharp-edges)).

One block per row, in the `ACTIONS` order: a new action is a block in its place in that order, and a new route or caller one line in its action's "Asked by" list ([two features never share a line](../conventions/two-features-never-share-a-line.md#the-markets-actions)).

### Read the market (`read`)

Default: Viewer, fixed.

Asked by:

- `GET /markets/:id` (`get_market_for_user`)
- the applications list
- the assignment
- statistics
- the Stats tab's figures (`GET /markets/:id/stats`, `get_market_stats`)
- tables
- attendance
- pending offers count
- the application form and vendor notes reads
- the Payments page (`GET /markets/:id/payments`, `get_market_payments`)
- a vendor's payments (`GET /markets/:id/payments/<email>`)
- `GET /floorplans/<id>`

### Read the market's history (`read-history`)

Default: Viewer.

Asked by:

- `GET /markets/:id/history` (Manage market's History section, a vendor's drawer's History tab with `?own=`, and Assignment history with `?group=Assignment`)
- `GET /markets/:id/permission-history` (the changes to the market's table)

### Export CSV (`export-csv`)

Default: Viewer.

Asked by:

- `GET /markets/:id/assignment-csv`
- `POST /markets/:id/vendor-export` and its `/preview`

The buttons that ask them, the Vendors page's Export, the All view's Export and the Assignments page's Download CSV, show only to someone the row lets, not to everyone who can open the page: the default, Viewer, is Read's own, but a market that raises the row would otherwise offer a button the server refuses with a 403.

### Change Market Setup (`change-setup`)

Default: Editor.

Asked by:

- `PUT /markets/:id/name`
- `PUT /markets/:id/plan`
- `PUT /markets/:id/table-types`
- `POST /floorplans/upload`
- `DELETE /floorplans/<id>`
- `POST /floorplans/save-to-market`
- `POST /floorplans/place-tables`

A plan write is recorded as the actions it took (`_record_plan`): Market Setup's fields (`_SETUP_FIELDS`) and the intake mode as one entry, the prices as another, both through the asking of Market Setup's row, and the assignment rules as a third through the Assign row's, which was asked only when they changed.
Each is recorded only when it changed, since the plan saves as the organizer types and restating it changes nothing; the layouts and table types, which the plan write keeps as stored, are recorded by their own writes (T257).

### Change the form, the automatic rejections and the review highlights (`change-form`)

Default: Editor.

Asked by:

- `PUT /markets/:id/application-form`
- `PUT /markets/:id/rejection-rules`
- `PUT /markets/:id/review-highlights`

### Import applications, and start a market from a CSV (`import-applications`)

Default: Admin.

Asked by:

- the three `/markets/:id/applications/import` routes (`_importing_market_document`)
- the two `/markets/:id/csv-proposal` routes (`_importing_market_document`)

### Give verdicts and follow-ups (`give-verdicts`)

Default: Editor, or a chosen reviewer [`review-when-chosen`](#be-chosen-as-a-reviewer-and-then-give-verdicts-and-follow-ups-review-when-chosen) lets be chosen.

Asked by:

- every review write through `_reviewer_on` (`verdict_refusal`):
  - a verdict
  - a selection's verdicts
  - a verdict's or a selection's undo
  - the next card
  - a claim
  - a follow-up's owner
- which follow-up owners the market read offers
- on screen, the All view's ticks, its Select all and a selection's verdicts show by its answer and `verdictsSettledReason`

### Change a verdict, or overturn an automatic rejection (`change-verdicts`)

Default: Admin.

Asked by:

- on top of the row above, `PUT .../review` and `POST .../verdicts` of each application already approved or rejected (`_reviewing`, then `review_application` and `review_selection`)
- whether a write that judges the automatic rejections again returns a rule's rejection to open (`may_overturn`: the rules save, the form save, updating a vendor's info, an import)
- on screen, One by one's "Approve instead" and "Reject instead" and a decided card's verdicts, and the All view's tick, Select all and drawer verdicts on a decided row, show by its answer
- the form tab's and the import's lines name who may by the row's role (`whoMayTake`)

### Choose reviewers (`choose-reviewers`)

Default: Admin.

Asked by:

- `PUT /markets/:id/reviewers` (`choose_reviewers`, E38/F07/S02)
- whom the market read offers as `reviewerCandidates` while the review is open
- on screen, the Reviewers panel's Choose or Change reviewers shows by its answer ([the review is dealt among chosen reviewers](../../business/rules/the-review-is-dealt-among-chosen-reviewers.md))

### Be chosen as a reviewer, and then give verdicts and follow-ups (`review-when-chosen`)

Default: Viewer.

Asked by:

- under the giving row's checks, for a chosen reviewer (`refusal`, `role_refusal`)
- `may_be_chosen`:
  - whom `PUT /markets/:id/reviewers` takes and the market read offers as `reviewerCandidates`
  - which chosen reviewers are dealt to and served `able` (E38/F07/S03)

Nothing is recorded under it, so the history's kind filter leaves it out (`history_groups`).

### Move the phase (`move-phase`)

Default: Admin.

Asked by:

- `POST /markets/:id/transition`
- the seeder's move

### Stop taking applications, and take them again (`stop-applications`)

Default: Admin.

Asked by:

- `POST /markets/:id/applications-stopped` (E38/F04/S02)

### Publish results (`publish-results`)

Default: Admin.

Asked by:

- `POST /markets/:id/publish-results`
- on screen, the Applications page draws Publish results by its answer

### Add a vendor who never applied (`add-vendor`)

Default: Editor.

Asked by:

- `POST /markets/:id/vendors`

### Write vendor notes (`write-vendor-notes`)

Default: Editor.

Asked by:

- `PUT /markets/:id/vendor-notes/<email>` and its `request-handled`

### Update a vendor's info (`update-vendor-info`)

Default: Editor.

Asked by:

- `PUT /markets/:id/applications/:app_id/answers` ([`back-end/api/vendor_info.py`](../../../back-end/api/vendor_info.py)), in any phase
- declining a possible Discord match, `POST /markets/:id/discord/possible-matches/:application_id/declined` (E46/F01/S05)

### Update info the assignment or price reads (`update-assignment-or-price-info`)

Default: Admin.

Asked by:

- the same write, asked after `update-vendor-info` when an answer it updates is one the solver reads (`SOLVER_RELEVANT_KEYS`) or one of the form's own questions a price group reads (`Groups.keys` in `back-end/pricing.py`, served as `priceReads`), before the answer is judged
- on screen, the Update info dialog shows those answers read-only to whoever it refuses, with its sentence

It records no entry of its own, the write's is `update-vendor-info`'s.

### Allocate tables, change the assignment rules, and assign, swap or free seats (`assign`)

Default: Editor.

Asked by:

- `POST /markets/:id/assignment`
- the three `/markets/:id/placements` writes
- a plan write that changes the assignment rules
- a start from a CSV whose plan changes the assignment rules (`POST /markets/:id/csv-proposal/confirm`)

### Record a payment (`record-payment`)

Default: Editor.

Asked by:

- `POST /markets/:id/payments/<email>` ([payments](../data/payments.md))

### Change the amount owed (`change-owed`)

Default: Admin.

Asked by:

- `PUT` and `DELETE /markets/:id/payments/<email>/owed/<date>`
- a free that takes the seat off what the vendor owes (`DELETE /markets/:id/placements` with `deductOwed`, which asks the Assignment row too)

### Adjust the amount paid: edit or remove a payment, record a refund (`adjust-paid`)

Default: Admin.

Asked by:

- `POST /markets/:id/payments/<email>/refunds`
- `PUT` and `DELETE /markets/:id/payment-entries/<id>`

### Check vendors in (`check-in`)

Default: Editor.

Asked by:

- `POST` and `DELETE /markets/:id/attendance`
- `POST` and `DELETE /markets/:id/attendance/check-out`
- `PUT /markets/:id/self-check-in`
- `GET /markets/:id/door-code`
- `POST /markets/:id/door-code`

### Connect Discord and give roles (`connect-discord`)

Default: Admin.

Asked by:

- the Discord card's routes ([the Discord connection](discord.md)):
  - `POST /markets/:id/discord/authorization`
  - `POST` and `DELETE /markets/:id/discord/connection`
  - `PUT /markets/:id/discord`
  - `GET /markets/:id/discord/roles`
- the Vendors page's "Check Discord", `POST /markets/:id/discord/check`
- the Vendors page's "Give roles", `POST /markets/:id/discord/role-run`

### Publish the map (`publish-map`)

Default: Admin.

Asked by:

- the Public map card's write, `PUT /markets/:id/public-map` ([the public map](public-map.md#the-settings))

### Give and take Editor and Viewer roles (`manage-editors-and-viewers`)

Default: Admin.

Asked by:

- `/markets/:id/roles/:user_id` writes on an Editor or a Viewer
- taking any role, an Admin's or the owner's too, first, beside the Admin row
- inviting someone as an Editor or a Viewer (`POST /markets/:id/invitations`), withdrawing such an invitation, and accepting one, asked again of the inviter
- reading and withdrawing the market's invitations, first, beside the Admin row: either row lets the reader through
- whom the market read names the organization's people to in `peopleWithAccess`, beside the organization's own people (E38/F12/S01)

### Give and take Admin roles (`manage-admins`)

Default: Owner, fixed.

Asked by:

- `/markets/:id/roles/:user_id` writes on an Admin (a role change asks the row of the role taken and of the one given)
- taking any role, an Editor's or a Viewer's too, first, beside the Editor-and-Viewer row
- inviting someone as an Admin, withdrawing such an invitation, and accepting one, asked again of the inviter
- reading and withdrawing the market's invitations, first, beside the Editor-and-Viewer row

### Transfer ownership (`hand-on-market`)

Default: Owner, fixed.

It is the one way a market's Owner changes, making someone who has access the Owner and the Owner an Admin in one write (T283), so an Owner who steps away never strands the market.
`ALREADY_HAS_AN_OWNER` is said of changing someone's role to Owner while the market has one: a market has one Owner, and it changes only when ownership is transferred.
`THE_ONLY_OWNER_STAYS` is said of removing the market's one Owner for the same reason.
Both name the action "transfer ownership", as Manage market does, so the product names one action one way (T283, T315).
`HAND_ON_ONLY_TO_SOMEONE_WITH_ACCESS` is said of a transfer to anyone the market read does not find with access, the Owner included.
The row lets in only a market role of Owner, which only `roles` holds, so an organization's admins, who hold Admin on its markets, never reach it.
A role a gone account left behind is no one to transfer it to, and the read lists no such row: its accounts are read as the read reads them (`_Accounts`).

Asked by:

- `POST /markets/:id/hand-on` (`hand_on_market`, T283): body `{"userId": "<id>"}`, a string, else "Choose who to transfer ownership to."; anyone the market read finds with access (`people_with_market_role`) but the owner, else "You can transfer ownership only to someone who has access to this market."; one [market write](market-write.md) setting `roles.<owner>` to `admin` and `roles.<new>` to `owner`, holding both keys as read, so a second transfer on the same read answers the one 409; recorded as `handed_on` ([the market's history](../data/history.md)); answers the market as the read serves it to the old owner.
- whether Manage market shows "Transfer ownership" ([transferring a market's ownership](../../business/flows/ending-and-managing-a-market.md#l4a-transfer-ownership))

[`back-end/tests/test_handing_a_market_on.py`](../../../back-end/tests/test_handing_a_market_on.py) pins each refusal, the write, the record and an archived market; [`back-end/tests/real_mongo/test_handing_a_market_on_on_the_server.py`](../../../back-end/tests/real_mongo/test_handing_a_market_on_on_the_server.py) races two transfers on a server, one landing.

### Delete the market (`delete-market`)

Default: Owner, fixed.

Asked by:

- `DELETE /markets/:id`

### Change this table (`change-the-table`)

Default: Owner, fixed.

Asked by:

- `PUT` and `DELETE /markets/:id/permissions/<action>` (`set_permission`, `reset_permission`)
- `DELETE /markets/:id/permissions` (`reset_permissions`)

## A market's own rows

**A market stores only the rows it differs on**, in `permissions` on [the market document](../data/market-document.md): a map from action id to `{role, source}` (`MarketPermission` in [`back-end/datatypes.py`](../../../back-end/datatypes.py)), `source` being `market` (changed here by its owner) or `organization` (copied from [the organization's default](#the-organizations-default)).
A row the market does not hold reads its default, so a market without the field reads the built-in table and needs no migration.
`held_row(row, rows)` is the market's own row or None: never for a fixed row, whatever is stored, nor for a stored role or source this build does not know, nor for a row of the wrong shape, and a stored id the table no longer has is never asked.
**A stored row this build cannot read never fails the market's read**: `MarketPermission` keeps its role and source as plain strings, so an unknown value parses and reads as the default, and `Market` drops a row of the wrong shape as it parses (not a map, no string role or source, or `permissions` not a map at all; `drop_unreadable_permissions` in [`back-end/datatypes.py`](../../../back-end/datatypes.py)), so the read, every write and the markets list read such a row alike, as its default.
Only the owner's write stores a row, so neither happens unless a document was changed by hand or by a later build.
`create_market` writes the organization's default rows, copied, whatever the create body carried, and `{}` for a market of no organization or of one that sets none.

**`table(market)` is the table for display**, served on the market read as `permissionTable`: every row in order with its `id`, `group`, `label`, the `role` it asks here, its `default`, its `source` (`built-in`, `organization` or `market`), whether it is `fixed`, and `mayWhat`, the action after "may", which Manage market's confirmation of a change words; and `whoMay`, who may take it here in the words a refusal names them ("an Admin or the owner"), the stricter of its own role and that of the row it rides on (`who_may`), so with the change row set to Viewer it still names "an Editor, an Admin or the owner"; a screen that says who may reads it through `whoMayTake` (E38/F06/S01).
Manage market's Permissions dialog shows it ([setting who may do what](../../business/flows/ending-and-managing-a-market.md#l3a-set-who-may-do-what)); a control asks `actionRefusals`, never this.

**The owner's writes alone**: `PUT /markets/:id/permissions/<action>` with `{"role": "admin"}` sets the row (`set_permission`), `DELETE` on the same path returns it to its built-in default (`reset_permission`), `DELETE /markets/:id/permissions` returns every row the market holds to its default in one write (`reset_permissions`, E39/F01/S04), and `POST /markets/:id/permissions/organization-default` copies the organization's default again (`copy_organization_default`, [below](#the-organizations-default)); each answers the market's table.
All four load through `_market_change` with the fixed row `change-the-table`, and record through its asking, so anyone but the market's one owner is refused with "Only the market's owner may change who may do what on this market." (an organization's owner and admins hold Admin, never Owner), and so is an archived market, in the archived rule's words.
Then the row: one the table does not have is "This market's table has no such row.", a fixed one "Who may take the row "<label>" is fixed, so it cannot be changed.", and a role other than the four stored values is "A row's role is one of viewer, editor, admin or owner."; every refusal is a 400 or 403 with its sentence, and stores and records nothing.
Setting the role a row already asks, resetting a row the market does not hold, or resetting a market that holds no row it can read, stores and records nothing.
Setting writes `permissions.<action>` to `{role, source: market}`, and resetting unsets it, whether it was changed here or copied from the organization; resetting every row unsets exactly the rows it returns, in one write, so a stored row this build cannot read stays as the per-row reset leaves it, and is not in the entry.
Mongo cannot set a key inside a stored null or string, so setting a row on a market whose stored `permissions` is not a map, which the read takes as no rows held, writes the whole map holding that row.
Each of the four goes through [the market write](market-write.md), holding the phase and every row it changes as the market was loaded (`permissions.<action>`), or the whole `permissions` where the stored rows are not a map: a row the owner changed in another tab meanwhile refuses the write with the one 409 and [its sentence](market-write.md#what-it-answers), and the history's "before" is always the row that stood; a row changed meanwhile that the write does not change stands beside it.

**Every change is recorded** in [the market's history](../data/history.md): the `change-the-table` action, kind `permission_set` or `permission_reset`, subject `{action}` and detail `{before, after}`, each `{role, source}`; a reset of every row is one entry of kind `permission_table_reset`, no subject, and detail `{before, after}`, each a map from every row it returned to its `{role, source}`.
A copy of the organization's default is one entry of kind `permission_table_copied`, shaped as the reset's, holding every row it changed.
`GET /markets/:id/permission-history` (`get_permission_history`, at the history's row, `read-history`) answers `{entries}`, the market's history narrowed to them, newest first.
[`back-end/tests/test_the_market_keeps_its_own_rows.py`](../../../back-end/tests/test_the_market_keeps_its_own_rows.py) pins the read, the write, each refusal, the record, and a changed row reaching the checks, the read and the markets list.

`_row_to_change` loads the market and asks the fixed row `change-the-table` first, which only the market's owner reaches (an organization's admins hold Admin on its markets, never Owner), and the archived rule with it, since an archived market's table is its record too; then the row, one the table has and not fixed.

The front end declares `PermissionTableRow` and `Market` in [`datatypes.ts`](../../../front-end/src/assets/types/datatypes.ts).

## The organization's default

**An organization sets the rows its new markets start with** (E39/F02/S01), `default_permissions` on [the organization document](../data/organization-document.md#its-default-table), row id to `{role}`; its owner and its admins change it, its members read it.
`organization_rows(stored)` reads it as a market holds it once copied: every row this build can read, through `held_row`, marked `organization`; a fixed row, a row the table does not have and a role this build does not know are left out.
`default_table(stored)` is its table for display, `table`'s shape with `source` `organization` or `built-in`.
`create_market` copies `organization_rows` into the new market's `permissions`: a copy, not a link, so a later change to the default reaches only markets created after it.

**The market's owner copies it again** with `copy_organization_default`, asking `change-the-table` as the owner's other writes do, archived refused: every row the organization sets replaces the market's, marked `organization`, and every other row returns to its built-in default, the rows its owner changed here included; a market of no organization is refused with "This market belongs to no organization, so it has no default to copy.", 400.
It sets and unsets exactly the rows that change, so a row this build cannot read stays, writes the whole map where the stored field is not one, and stores and records nothing when the market already holds the default.
[`back-end/tests/test_the_organizations_default.py`](../../../back-end/tests/test_the_organizations_default.py) pins the default's writes, refusals and record, the copy at creation, and the copy again.

## What the screens read

**The market read serves every row's answer for the person asking**, `actionRefusals`, by row id (`role_action_refusals` in [`back-end/api/markets.py`](../../../back-end/api/markets.py), E39/F01/S02): null where they may, else why not.
`get_market_for_user` resolves the person's role once, as `refusal` resolves it, and asks each row `role_refusal` of it, so the answer is the writes' and the role is resolved once rather than once per row; where the archived rule refuses the row's writes its words come first, as the screens always said them, so the yes and no are the writes' and only who is told which reason first differs.
`ARCHIVED_STILL_TAKES` lists the rows an archived market still takes: reading it and its history and exporting it, giving and taking roles, transferring its ownership, and deleting it; every other row, one added later included, is refused on an archived market.
`TestEveryRowOfTheTable` in [`back-end/tests/test_an_archive_is_read_only.py`](../../../back-end/tests/test_an_archive_is_read_only.py) sends one write of every row to an archived market, and fails when a row outside the set is not refused in the archived rule's words or a row inside it is; the phase move is refused there by the transition table, since no move leaves `archived`.
The markets list serves the same answers, through the same function, for each entry's role and whether the reader is chosen, so a card offers Manage to whoever may read the market ([finding a market](../../business/flows/finding-a-market.md#what-a-markets-row-says)), where everyone reads the table (E39/F01/S04), and answers the giving row as the market's page does.

**`readOnlyReason` is set when the market is archived, or none of the table's changing rows is the person's** (`read_only_reason`; reading, reading the history and exporting change nothing, `READING_ROWS`, and neither does `review-when-chosen` by itself, `CHANGING_NOTHING`; a chosen reviewer's giving row does), in the words "You can view this market but not change it."; [the market frame](market-frame.md) says it once on every page.

**The rules of a market's life the rows carried are served on their own**: `verdictsSettledReason` (why the review has closed, and what to do instead), `addingVendorsReason` (a vendor is added from the assignment on) and `publishWaitsReason` (results wait for the allocation); a screen offers the action when neither its row nor its rule refuses.
The role-shaped reasons the screens read before (`adminActionsReason`, `verdictLockReason`, `addVendorReason`, `publishResultsReason`) and the person's `user_role` are gone from the read and the markets list: release 1.1.0 served them for a tab still on an older bundle, which took a missing reason for "allowed", and the release after it serves none of them; `change_refusal`, `admin_actions_refusal` and `add_vendor_refusal` are gone too.
`test_the_read_serves_no_old_reason_and_no_role` in [`back-end/tests/test_every_screen_asks_the_table.py`](../../../back-end/tests/test_every_screen_asks_the_table.py) fails when the read serves one again.
`role_emails`, the addresses of the market's own roles, went the same way: Manage market lists everyone with access from `peopleWithAccess` (E38/F12/S01), the read served `role_emails` one more release for a tab on the older bundle, and serves it no more; the same test fails when it is served again.

**A screen asks through [`front-end/src/utils/marketActions.ts`](../../../front-end/src/utils/marketActions.ts)**: `MarketAction` names every row by its id, `actionRefusal(market, action)` is the answer and `mayTake(market, action)` the same as a bool, and a missing answer refuses, so a read that predates a row offers nothing.
A unit test's market fixture that states no `actionRefusals` therefore offers nothing: [`support/servedAnswers.ts`](../../../front-end/src/__tests__/support/servedAnswers.ts) builds them, and `serveMarket` in [`support/marketScreen.ts`](../../../front-end/src/__tests__/support/marketScreen.ts) serves a market with every action allowed unless the fixture states its own.
`test_the_screens_name_exactly_the_tables_rows` in [`back-end/tests/test_every_screen_asks_the_table.py`](../../../back-end/tests/test_every_screen_asks_the_table.py), which pins every answer the read serves, fails when the front end's ids and the table's differ, and `noScreenComparesARole.test.ts` when a source file compares or ranks a market role, or reads the role the person holds.

**A write that changes a market records into [the market's history](../data/history.md) under its row's id**, and `back-end/tests/test_every_write_records.py` fails on a write route or a row that records nothing unless it says why there.

## Sharp edges

**No source outside this module and `permissions.py` names a role threshold**: `test_no_check_outside_the_actions_module_names_a_role` in [`back-end/tests/test_every_check_names_an_action.py`](../../../back-end/tests/test_every_check_names_an_action.py) searches every other server source for any use of `user_has_permission`, `can_manage_roles` or `ROLE_RANK`, and of the role resolvers `get_user_market_role`, `organization_market_role` and `higher_role` outside the one function that serves the role itself to the client (`get_market_for_user`), and fails on any; the list's `_summary_role` takes its role from `market_role_of`, which is not one of the three.
Holding a role is how a check would compare one, so searching for the resolvers catches a comparison in any shape, inline, against a tuple, through an annotated name or kept on an attribute, and an import of any of these names by name is flagged too, since an alias (`from api.permissions import ROLE_RANK as R`) would hide every later use; `test_the_search_finds_a_check_that_names_a_role` pins each shape.
The function that serves the role is allowed by module and name, so a function of the same name elsewhere is still searched.
The search cannot see a raw read of `market.roles` or `organization.people`: comparing a stored role there looks, by syntax, exactly like keeping the one-owner invariant (`update_market_role` refusing a second owner), so such a read is for review to catch.
The same file pins every row's default, label, group and fixed flag against the epic's table, and for each row that its default role may, that every role above may, and that the role below is refused with its sentence; and which row each loader-backed write and read asks.

**A test that fakes who may patches `user_has_permission` or `Actions.refusal`**: the first still sees the role the row asks on the market (its default unless the market holds the row), so a fake that answers by role keeps working.
`ask` asks through `Actions.refusal` as the module holds it, so a patch of `refusal` answers `ask` and `_market_change` too, and `test_every_write_records.py`'s spy on it sees a write that asks through `ask`.

## Why

- [What each role may do](../../business/rules/what-each-role-may-do.md): the rule the rows keep, and the line that every check reads the table.
- [An archived market is read-only](../../business/rules/an-archived-market-is-read-only.md): one of the rules of a market's life the table never overrides.
- [Publish results waits for the allocation](../../business/rules/publish-results-waits-for-the-allocation.md): the Publish results row, and the rule its route asks after it.
