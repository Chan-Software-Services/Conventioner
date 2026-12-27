---
layer: business
kind: rule
describes:
  - back-end/api/market_actions.py
  - back-end/api/markets.py#invite_to_market
  - back-end/api/markets.py#read_only_reason
  - back-end/api/markets.py#role_action_refusals
  - back-end/tests/test_a_chosen_reviewer_decides.py
  - back-end/tests/test_an_organizations_admins_run_its_markets.py
  - back-end/tests/test_changing_a_verdict_is_its_own_row.py
  - back-end/tests/test_the_market_keeps_its_own_rows.py
  - back-end/tests/test_the_market_list_shows_what_the_read_serves.py
  - back-end/tests/test_undoing_a_verdict.py
  - back-end/tests/test_what_a_role_may_change.py
  - back-end/utils/identity.py
  - front-end/src/__tests__/noScreenComparesARole.test.ts
  - front-end/src/assets/types/datatypes.ts#OrganizationPlace
  - front-end/src/assets/types/datatypes.ts#PersonWithAccess
  - front-end/src/utils/api.ts#api
  - front-end/src/utils/marketActions.ts
  - front-end/src/utils/permissions.ts
sources:
  - brain-dump/2026-10-19#22
  - E26/F08/S01
  - E34/F01/S01
  - bug/37
  - E07
  - decision/2026-10-20
  - E39/F01/S01
  - E39/F01/S02
  - E39/F01/S03
  - E39/F01/S04
  - E42/F01/S01
  - E41/F01/S02
  - E40/F01/S03
  - E38/F06/S01
  - E39/F02/S01
  - E44/F01/S01
  - E44/F01/S02
  - E38/F07/S03
  - E38/F10/S01
  - E38/F12/S01
  - E38/F15/S04
---

# What each role may do

A Viewer reads a market and changes nothing; an Editor changes the plan, the form, the seats, the highlights and the automatic rejections, gives verdicts, updates a vendor's info, records a vendor's payment, and checks vendors in; an Admin or the owner also changes a verdict already given, overturns an automatic rejection, moves the phase, stops or resumes taking applications, publishes results, imports applications, starts the market from a CSV, and changes what a vendor owes and paid.
A reviewer chosen for the review decides any application whatever their role, their own share first and someone else's after a warning on the card; who may be chosen is the table's row.
Each screen offers each person only what their role lets them do, and the server decides it.
**Every check reads one table**: each action is a row saying the lowest role that may take it, and the roles below are the rows' built-in defaults ([the market's actions](../../implementation/modules/market-actions.md)).
**A market's owner may change its rows, and only its owner**: each row's role on that market, or back to its default; fixed rows (reading the market, managing admins, transferring its ownership, deleting it, and changing the table itself) change for nobody, and every change is recorded with who made it and when ([ADR 0019](../../adr/0019-a-markets-permissions-are-a-table.md)).
So the lists below are what a market allows until its owner says otherwise.

**Serves:** [A request can only do what its session may](../intents/a-request-can-only-do-what-its-session-may.md).

## Why

A Viewer was once shown every editing control, and each edit appeared to work until its save failed with a 403 (bug 37); an Editor was offered every phase move.
A control the write would refuse is a control that lies, so the market read says, per person, what each write would answer.
An Editor works on the market (the plan, the seats, the review) but takes none of the actions that move it or bring people in or tell them: a phase move puts a public page on or off the air, publishing results tells applicants, an import adds applicants.
A verdict is Editor's (E34/F01/S01): reviewers decide applications, and a verdict records who gave it.
**Changing one is an Admin's** (E38/F06/S01, the 2026-10-29 walk): a verdict is approved or rejected, and once given, turning it into the other, sending it back to needs follow-up, or overturning an automatic rejection undoes a decision someone already made, so it is the row "Change a verdict, or overturn an automatic rejection", default Admin.
Deciding a follow-up, approved or rejected, is giving a verdict, not changing one.
**Undoing a verdict just given is the giver's** (E38/F10/S01, Daniel's decision of 2026-10-31): a verdict is one click or one key, so whoever gave it, an Editor or a chosen Viewer included, takes it back within 2 minutes (`UNDO_WINDOW`, beside the verdict rules in [`back-end/application_status.py`](../../../back-end/application_status.py)), while they may still give verdicts and the review is open.
It is giving, taken back, so it asks the giving row and never the change row; after the window, or for someone else's verdict, changing it stays the change row's.
**Being chosen as a reviewer lets a Viewer decide** (E38/F07/S03): an Admin or the owner could not put a volunteer or a helper from the organization to work on the review without making them an Editor, a role that also changes the plan, the seats and the notes.
Being chosen is per review and lost when removed, so it is a privilege of the table rather than a role ([ADR 0020](../../adr/0020-an-application-is-dealt-to-one-reviewer.md)): who may be chosen is the row "Be chosen as a reviewer, and then give verdicts and follow-ups", default Viewer, and the owner raising it to Editor takes the privilege from the chosen Viewers on that market.
An organization's admins run its markets ([the decision of 2026-10-20](../../records/DECISION_2026-10-20.md)): the admin running a market on the day could read every seat and swap none, because membership gave only Viewer, and giving each admin a role on each market by hand was a step nobody knew to take.

The front end declares `OrganizationPlace` and `PersonWithAccess` in [`datatypes.ts`](../../../front-end/src/assets/types/datatypes.ts).

## Who may

Each role's list is one right a line, in the order of the rows of [the market's actions](../../implementation/modules/market-actions.md), so a new right is one new line in its row's place ([two features never share a line](../../implementation/conventions/two-features-never-share-a-line.md)).

### Viewer

Read the market:

- its applications
- its result and tables
- the statistics
- a location's layout, and its PNG
- attendance
- what each vendor owes and paid
- the market's history, in Manage market, the assignment history and a vendor's drawer
- the CSV exports (the assignment's and the vendors')

### Editor

Everything a Viewer may, and:

- the plan and its locations' layouts, past draft where their tables stand ([who may use the floorplan routes](../../implementation/modules/floorplan-placement.md#who-may-use-the-floorplan-routes))
- renaming a draft
- the form
- highlights
- automatic rejections
- giving verdicts on open applications and follow-ups and undoing their own within 2 minutes
- marking and handing on follow-ups
- adding a vendor who never applied
- vendor notes
- [updating a vendor's info](an-update-is-kept-beside-the-vendors-answer.md)
- allocating tables and assigning, moving, swapping or freeing a seat
- [recording a vendor's payment](../../implementation/data/payments.md) (Daniel, T92 Q15: "editors can")
- check-ins and check-outs at the door, the door code, and letting vendors check themselves in and out

### Admin

Everything an Editor may, and:

- importing
- the CSV start
- changing a verdict already given (to the other, or back to needs follow-up) and overturning an [automatic rejection](automatic-rejections.md)
- [choosing the reviewers](the-review-is-dealt-among-chosen-reviewers.md)
- phase moves
- stopping and taking applications
- publishing results
- [updating an answer the assignment or a price group reads](an-update-is-kept-beside-the-vendors-answer.md#who-may)
- changing what a vendor owes (Daniel, T92 Q26: "this number can be changed by the admin")
- adjusting what a vendor paid (Daniel, T92 Q26: "this number can be changed by the admin")
- connect the market to Discord, choose its role, check who is in its server and give its role to the assigned vendors ([the Discord connection](../../implementation/modules/discord.md))
- turn the public map on or off and choose what it shows ([the public map](../../implementation/modules/public-map.md), [ADR 0035](../../adr/0035-the-public-map-publishes-a-vendors-chosen-answers.md)), since it publishes vendors' answers to anyone
- manage editors and viewers

### Owner

Everything an Admin may, and:

- manage admins
- transfer the market's ownership
- delete the market

### A chosen reviewer, and where a role comes from

**A chosen reviewer gives verdicts and follow-ups whatever their role**, as long as their role reaches the row "Be chosen as a reviewer, and then give verdicts and follow-ups" (default Viewer): a chosen Viewer approves, rejects and marks follow-ups on any application, hands a follow-up on, and is handed cards in One by one, as an Editor is.
Being chosen lets nobody change a verdict already given (the change row stays on top of the giving row) or write vendor notes, so marking a follow-up offers no notes box to someone the notes row refuses, rather than one whose note the server would refuse once they confirmed.
A Viewer who is not chosen reads the review and decides nothing.

Whoever creates a market is its owner, and a market has exactly one.
**A market's owner may transfer its ownership** (T283), from "Transfer ownership" in Manage market, to anyone who has access to it, a role of their own or a place in its organization: one write makes that person its Owner and the old owner an Admin, so the market never has two owners or none, and its history records it ([transferring a market's ownership](../flows/ending-and-managing-a-market.md#l4a-transfer-ownership)).
It is the fixed row "Transfer ownership", the owner's alone, and an archived market takes it, since an archived market still needs someone who can delete it.
**An account that owns a market is not deleted** (T283): the deletion is refused, naming the market, until its owner transfers its ownership or deletes it, so every market keeps an owner whose account exists ([deleting an account](../../implementation/data/users-and-email.md#deleting-an-account)); an account that is an Admin, Editor or Viewer of a market is deleted, its role entry left in the market's roles.
**An organization's owner and admins are Admin on every market it holds, and a member is Viewer.**
Each person holds one place in an organization, read from its people map alone; one stored with no map reads as holding nobody, so it grants no role through it ([one map of people](../../implementation/data/organization-document.md#one-map-of-people), T283, T583).
**Only the organization's owner changes someone's place in it**: from their row in Manage organization, after a confirmation, an admin is made a member, who then reads its markets instead of running them, and a member an admin; the owner's own place changes only when ownership of the organization is transferred, to one of its admins or members, the old owner staying on as an admin ([B3a](../flows/organizations.md#b3a-make-an-admin-a-member-or-a-member-an-admin), [B6](../flows/organizations.md#b6-transfer-ownership)).
A place in an organization is gained only by accepting an invitation: its owner invites admins and members, its admins invite members, an address already in it is refused saying which place it holds, and a member accepting an invitation to be an admin becomes one ([a person accepts before they join](a-person-accepts-before-they-join.md)); a change that met someone else's change to the same people is refused with a sentence saying so, the organization shown as it now stands ([the organization's people](../../implementation/modules/organization-people.md)).
A market may also give a person a role of its own; both are held, and the higher one counts: Owner (4) > Admin (3) > Editor (2) > Viewer (1).
So an organization admin once given Viewer on one market is still Admin there, and a member given Editor on one market edits it.
Manage market lists each person once at the role that counts and says when it comes from the organization ("Admin, through <organization>"); the organization's people are named only to a reader who belongs to it or may give and take Editor and Viewer roles there, and anyone else reads the market's own roles ([managing who has access](../flows/ending-and-managing-a-market.md#l3-manage-who-has-access), E38/F12/S01).
**Nobody is a market's Owner through its organization**: deleting a market, managing its admins and transferring its ownership stay with the one person who owns it.
Anyone outside the organization who changes a market, a door volunteer included, needs a role on that market (Manage market).
**An organization's owner and admins do not change a market's own rows**: they hold Admin there, and the table is its owner's.
**They set the organization's default instead** (E39/F02/S01, Daniel, Q22: "org admins can", "copy"): each market created in the organization starts with its rows, copied, and a later change reaches only the markets created after it, or one whose owner copies the default again ([the organization's default table](../../implementation/data/organization-document.md#its-default-table)).
See [the organization document](../../implementation/data/organization-document.md#what-a-person-may-do-on-a-market) for how a role is resolved.

## Who signs in, and how

| Person                      | Signs in how                                   | What they do                                                                                                                                                              |
| --------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Organizer                   | Email and password, or an emailed sign-in code | Runs markets, by the role each market gives them                                                                                                                          |
| Organization owner or admin | As an organizer                                | Runs every market of their organization as its Admin                                                                                                                      |
| Organization member         | As an organizer                                | Sees every market of their organization as a Viewer                                                                                                                       |
| Vendor applying online      | A 6-digit code emailed per market; no account  | Applies to a market whose vendors apply on its own page, and reads their application ([a vendor signs in before they have applied](a-vendor-signs-in-before-applying.md)) |
| Vendor on market day        | Nothing: types the address they applied with   | Looks up their table and checks in                                                                                                                                        |

## Where it is kept

- **Every check on a market asks a row of the table** in [`back-end/api/market_actions.py`](../../../back-end/api/market_actions.py), and a refusal is the row's sentence naming who may ("Only an Admin or the owner may move this market's phase."); no check names a role of its own, and [the market's actions](../../implementation/modules/market-actions.md) lists each route's row.
  A rule of the market's life (archived, the verdicts settling, adding from Assignment on) is still asked where it was, and refuses whoever may.
- The market read serves every row's answer for the person asking, `actionRefusals`, asked of the same rows the writes ask, of the role resolved once (`role_action_refusals` in [`back-end/api/markets.py`](../../../back-end/api/markets.py), E39/F01/S02): null where they may, else the archived rule's words where it refuses that row, else the row's sentence.
  `readOnlyReason` (`read_only_reason`) is set when the market is archived, or none of the table's changing rows is the person's.
- **A screen offers a control only on the answer of the action it takes, through `mayTake` and `actionRefusal`** ([`front-end/src/utils/marketActions.ts`](../../../front-end/src/utils/marketActions.ts)); no screen reads the person's role, and Manage market's role helpers ([`front-end/src/utils/permissions.ts`](../../../front-end/src/utils/permissions.ts)) ask the row that gives each role.
  [`noScreenComparesARole.test.ts`](../../../front-end/src/__tests__/noScreenComparesARole.test.ts) fails on a source file that compares or ranks a market role, or reads the role the person holds.
  A rule written into a screen as well as the server is left behind by a change on the server, and the screen goes on offering the old one.
  The `Market` type carries no `userRole`, so the type checker refuses a read of it, and the test's last pattern catches one read straight off a name that starts with `market`.
  [The market frame](../../implementation/modules/market-frame.md) says `readOnlyReason` once, under the rail, on every page of the market, so a page whose controls are gone is never taken for broken; a page says only its own lock (T15).
  [The phase rail](../../implementation/modules/phase-rail.md) offers no move to someone the Move the phase row refuses, and still says where the market stands.
  It offers a remedy or a step, and its refused move's panel a remedy's link, only on the answer for the action that remedy or step takes, which [the guards](../../implementation/modules/guards.md) name with each blocker and [the market guide](../../implementation/modules/market-guide.md) with each phase's step: an Editor on a draft missing its dates is offered "Pick market dates", a Viewer is not (T142).
  Where the step itself, or the remedy of what refuses it, is one they may not take, the rail says what they may do instead: at the door a Viewer reads "Follow who has checked in at the door.", not "Print each day's roster, then check vendors in at the door.", and on a draft missing its dates "The market is being planned. Read its plan on Market Setup.", not the blocker's "Pick them on Market Setup." (E38/F15/S04).
- **A market keeps the rows it differs on**, in its `permissions`, and every check and the market read ask the market's row where it holds one (`minimum_role`); its owner sets or resets a row through `PUT` and `DELETE /markets/:id/permissions/<action>`, or resets every row through `DELETE /markets/:id/permissions`, each change an entry in [the market's history](../../implementation/data/history.md) with its role before and after.
  [`back-end/tests/test_the_market_keeps_its_own_rows.py`](../../../back-end/tests/test_the_market_keeps_its_own_rows.py) pins that a market without rows reads every default, that an Editor's check-in is refused where "Check vendors in" asks for an Admin and allowed on another market, and each refusal of the write: anyone but the owner (an organization admin included), a fixed row, an unknown row, a role not one of the four, an archived market.
- **Everyone who may read the market reads its table, and everyone who may read its history every change to it**, in Manage market's Permissions dialog, and only the owner changes it there ([setting who may do what](../flows/ending-and-managing-a-market.md#l3a-set-who-may-do-what), E39/F01/S04).
- **Who is asking is the session's answer, never the request's.**
  An organizer route learns who is asking from the signed-in session, through `authenticated_email()` ([`back-end/utils/identity.py`](../../../back-end/utils/identity.py)), and a role is looked up for that address alone; no server source reads a caller's identity from a request header.
  [`back-end/tests/test_session_is_the_identity.py`](../../../back-end/tests/test_session_is_the_identity.py) walks the header attack that once read and rejected another organizer's applications, and refuses any server source that reads an identity header again (E07).
  `authenticated_email()` lives in `utils` rather than `app.py` because the blueprints need it and cannot import from `app`, a split that once left the two floorplan blueprints still reading the header; call it only from a route carrying `@login_required`, under which `current_user` is always a real user.
  On the client, an organizer is named by that session's cookie alone: the `api` client in [`utils/api.ts`](../../../front-end/src/utils/api.ts) sends it (`withCredentials`), attaches no request interceptor, adds no request transformer but the size refusal, since a transformer can set a header as an interceptor can, and reads no stored user ([`front-end/src/__tests__/api.test.ts`](../../../front-end/src/__tests__/api.test.ts)).
- **Inviting a person never changes a role.**
  `invite_to_market` refuses an address that already has a role on the market, and its accept refuses one given a role meanwhile, so a role changes only through `update_market_role`, which refuses any change to the owner and lets only the owner change an Admin; the direct add, since removed, once overwrote the role, so any Admin, and with T15 any organization admin, could demote the owner and leave the market with nobody to delete it or transfer its ownership.
- **Two role changes at once never undo each other** (T274).
  Each gives, changes or takes the one person it names, and is refused, with [the market write's one sentence](../../implementation/modules/market-write.md#what-it-answers), when that person's role or the requester's own moved since it was read, or the market moved to another phase; so an admin taking someone's access while another gives a third person access both land, and the history's "access taken" stays true.
- **One row gives and takes Editor and Viewer roles, another Admin roles** (`roles_row`, mirrored in [`permissions.ts`](../../../front-end/src/utils/permissions.ts)), and a change of role is asked of the rows of both the role held and the one given.
  The Owner has no such row: the ownership is transferred instead, so the owner's row in Manage market is a badge (bug 43: it offered a select the server refused every use of).
- [`back-end/tests/test_what_a_role_may_change.py`](../../../back-end/tests/test_what_a_role_may_change.py) pins each role's read-only line and its answer for moving the phase; `every-screen-asks-the-table.spec.ts` walks a Viewer, an Editor and an Admin through Market Setup, Applications (the vendor drawer's "Update info" among them), the Assignment tab and Attendance.
- [`back-end/tests/test_an_organizations_admins_run_its_markets.py`](../../../back-end/tests/test_an_organizations_admins_run_its_markets.py) pins the role each place in an organization gives, the higher of two roles, that the Markets list names the same role, and that an organization admin gives by invitation and changes only Editors and Viewers; `screens-match-roles.spec.ts` walks an organization admin swapping two seats on market day.
- **The Markets list shows a market only where its own page opens for the reader** (T181): the list asks the market read's question of each market, the read row for the role the read resolves, so a market the read answers as absent (its document unreadable, its organization's unreadable and so granting nothing, or no role of the reader's on it) is never a card that opens onto "not found" ([the organization document](../../implementation/data/organization-document.md#what-a-person-may-do-on-a-market)).
  [`back-end/tests/test_the_market_list_shows_what_the_read_serves.py`](../../../back-end/tests/test_the_market_list_shows_what_the_read_serves.py) pins it at the Flask client, that an organization stored with its owner also among its admins grants its admins Admin and its members Viewer on the list and the read alike, and that a chosen Viewer's entry and read answer every row alike.
- **Giving a verdict and changing one are two rows** (E38/F06/S01): every review write asks "Give verdicts and follow-ups" (`_reviewer_on`), and a verdict or a selection's asks "Change a verdict, or overturn an automatic rejection" too, of each application it writes that is already approved or rejected.
  A single verdict on one is refused with a 403 and the row's sentence ("Only an Admin or the owner may change a verdict or overturn an automatic rejection on this market."), a selection skips each with that sentence, and the write itself refuses one decided since the reviewer saw it, so a verdict landing in between is the 409 it always was.
  A selection skips one decided another way since it was seen with that sentence too, for someone who may not change it, unless somebody else has it open; one that already holds the verdict asked for is skipped as already so.
  A write that judges the automatic rejections again returns what a rule rejected to open only for someone the row lets overturn it ([automatic rejections](automatic-rejections.md)).
  So a change takes both rows (the change row is asked on top of the giving row, `on_top_of`): with the change row set below the giving row, someone the giving row refuses still changes nothing and overturns nothing, by a verdict or by any write that judges the rules again, and is told the giving row's words.
  [`back-end/tests/test_changing_a_verdict_is_its_own_row.py`](../../../back-end/tests/test_changing_a_verdict_is_its_own_row.py) pins each role and each move, and a market whose owner moved the row.
  It stubs the form write, since it reads what the rules decide as a form lands; the write itself is tested on a real MongoDB.
- **An undo is the giver's own, asked of the giving row alone** (E38/F10/S01): `POST /markets/<id>/applications/<application_id>/review/undo`, and `.../applications/verdicts/undo` for a selection, pass `_reviewer_on` and never ask the change row.
  The write lands only for the person whose user id is the verdict's `verdict_by`, within `UNDO_WINDOW` of its `verdict_at` (`undoable_by`), and only while the status and the verdict's time are still those the reviewer saw, a conditional write ([ADR 0014](../../adr/0014-reviewers-claim-and-a-verdict-is-a-conditional-write.md), [the application document](../../implementation/data/application-document.md#the-review-state)); it returns the application to what the verdict kept of it (`undo_to`), open, or needs follow-up marked and owned as it was, never to what the request names.
  A follow-up whose owner the reviewer may no longer hand one to is not brought back: the owner is asked as the review route asks (`follow_up_owner`), and where that route would answer "A follow-up's owner must have a role on this market." (one who lost their role) or "You can hand a follow-up only to someone named in this market's roles." (to someone outside the organization), the undo answers a 400 in its own words, `UNDO_OWNER_REFUSED`, "This verdict can no longer be undone here: the follow-up it closed would come back to an owner you cannot see on this market. An Admin or the market's owner can change it.", since it hands the follow-up to nobody, and a selection skips it with that reason.
  Past the window, or on someone else's verdict, it is a 403 with "This verdict can no longer be undone here. An Admin or the owner can change it."; a verdict written over since is the 409 a verdict answers, with the application as it stands.
  An undo never returns an application to a verdict, so it is never a change: a verdict that changed one keeps nothing to return to, so it is never undone, and was given by someone the change row lets change it anyway.
  [`back-end/tests/test_undoing_a_verdict.py`](../../../back-end/tests/test_undoing_a_verdict.py) pins each role, a chosen Viewer, the window, someone else's verdict, a stale read, a closed review, and a selection.
- **Being chosen passes the giving row, in the actions module alone** (E38/F07/S03): `refusal` and `role_refusal` answer None for "Give verdicts and follow-ups" to someone the row refuses who is a chosen reviewer (`is_chosen`, by address, off the market's `reviewTeam`) and whose role reaches `review-when-chosen`.
  A write reads it off the market; the market read passes it once, so `actionRefusals`, `readOnlyReason` and `peopleOnMarket` let a chosen Viewer in, and every review write (`_reviewer_on`) does, with no role named anywhere else.
  The Markets list passes it for each entry, by the reader's address, so a card's `actionRefusals` answer the giving row as the market's page does.
  The change row, asked on top, still refuses them in its own words.
  `may_be_chosen` asks the same row of someone known by id (`market_role_of` in [`back-end/api/permissions.py`](../../../back-end/api/permissions.py)): the reviewers the chooser is offered and which chosen reviewers are still able, dealt to and served `able`.
  The row changes nothing itself, so holding it alone still reads as read-only (`CHANGING_NOTHING`), and the history's kind filter leaves it out, since nothing is recorded under it.
  [`back-end/tests/test_a_chosen_reviewer_decides.py`](../../../back-end/tests/test_a_chosen_reviewer_decides.py) pins each review write for the owner, an Admin, an Editor, a Viewer and an organization member, chosen and not, the review's close and an archive, and the row raised to Editor.
- A follow-up's owner is anyone with a role on the market by this rule, explicit or through its organization, members included ([needs follow-up](needs-follow-up.md)).

## Superseded

Verdicts were an admin action, served on a reason that also stood for moving the phase; they and follow-ups drop to an Editor, and phase moves stay an Admin's (brain-dump/2026-10-19#22, E34/F01/S01).
One row covered giving a verdict and changing one, so an Editor could turn an approval into a rejection or overturn an automatic rejection as freely as they gave a first verdict; changing one became its own row, default Admin (E38/F06/S01).
The screens read five role-shaped reasons, each standing for several rows, and Manage market and the markets list compared the person's role; each screen now asks its own row's answer (E39/F01/S02).
Under those reasons an Editor was refused the import in the words of "Move the phase", and every Editor write was offered on the Market Setup row's answer.
Every market answered by the built-in table alike; a market now keeps the rows its owner changed (E39/F01/S03).
A Viewer decided nothing, so putting a helper to work on the review meant making them an Editor; being chosen as a reviewer now lets them decide (E38/F07/S03).
Organization membership gave only Viewer on its markets, even to its owner and admins, and a role on the market replaced the organization's rather than adding to it; an organization's owner and admins became Admin, and the higher role counts (T15, decision/2026-10-20).
