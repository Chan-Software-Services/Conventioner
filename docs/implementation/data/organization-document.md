---
layer: implementation
kind: data
describes:
  - back-end/api/applicants.py#public_logo
  - back-end/api/markets.py#create_market
  - back-end/api/markets.py#create_owned_market
  - back-end/api/markets.py#get_markets_for_user
  - back-end/api/markets.py#give_role_by_invitation
  - back-end/api/markets.py#organization_refusal
  - back-end/api/markets.py#read_market_logo
  - back-end/api/markets.py#remove_market_role
  - back-end/api/markets.py#update_market_role
  - back-end/api/organizations.py#_refuse_a_name_you_already_hold
  - back-end/api/organizations.py#change_org_place
  - back-end/api/organizations.py#create_organization
  - back-end/api/organizations.py#get_default_permission_history
  - back-end/api/organizations.py#get_history
  - back-end/api/organizations.py#get_market_organization
  - back-end/api/organizations.py#get_organizations_for_user
  - back-end/api/organizations.py#organization_documents_of
  - back-end/api/organizations.py#read_look_logo
  - back-end/api/organizations.py#read_organization
  - back-end/api/organizations.py#remove_org_user
  - back-end/api/organizations.py#reset_default_permission
  - back-end/api/organizations.py#reset_default_permissions
  - back-end/api/organizations.py#set_default_permission
  - back-end/api/organizations.py#set_look
  - back-end/api/organizations.py#transfer_org_ownership
  - back-end/api/organizations.py#update_organization
  - back-end/api/permissions.py
  - back-end/datatypes.py#MarketRole
  - back-end/datatypes.py#Organization
  - back-end/datatypes.py#OrganizationRole
  - back-end/datatypes.py#organization_people_of
  - back-end/migrations/migrate_drop_organization_lists.py
  - back-end/organization_look.py
  - back-end/organization_people.py#of_person
  - back-end/tests/real_mongo/test_the_organization_lists_migration_on_the_server.py
  - back-end/tests/test_a_persons_organizations_in_either_shape.py
  - back-end/tests/test_migrate_drop_organization_lists.py
  - back-end/tests/test_removing_someone_already_gone.py
  - back-end/tests/test_the_market_list_shows_what_the_read_serves.py
  - front-end/src/assets/types/datatypes.ts#Organization
  - front-end/src/components/OrganizationHistory.vue
  - front-end/src/components/OrganizationPermissions.vue
  - front-end/src/views/ManageOrgOverlay.vue
sources:
  - E20/F04/S01
  - E21/F03/S01
  - E26/F08/S01
  - bug/46
  - decision/2026-10-20
  - E40/F02/S01
  - E39/F02/S01
  - E38/F12/S01
  - E38/F15/S01
---

# The organization document, and roles

One document per organization in the `organizations` collection, and the roles a person holds on an organization and on each market.
[`back-end/api/organizations.py`](../../../back-end/api/organizations.py) creates, renames and deletes the organization and writes its default table, `organization_people.py` writes its people and `api/markets.py` its `markets`; [`back-end/api/permissions.py`](../../../back-end/api/permissions.py) resolves what a person may do on a market; the market's own `roles` map is written by `api/markets.py` ([`back-end/api/markets.py`](../../../back-end/api/markets.py)).
The models are `Organization`, `OrganizationRole` and `MarketRole` in [`back-end/datatypes.py`](../../../back-end/datatypes.py).

The glossary concept: [Organization and roles](../../business/concepts/organization-and-roles.md).

## The organization

| Field                        | What it is                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                         | a UUID, the primary key; the name is a display field                                                                                                                                                                                                                                                                                                                                                  |
| `name`                       | the name its people see, unique among the organizations of whoever creates or renames it ([its name](#an-organizations-name)); no index holds it unique                                                                                                                                                                                                                                               |
| `people`                     | its people, user id to `owner`, `admin` or `member`, exactly one `owner`, so a person has one place ([one map of people](#one-map-of-people))                                                                                                                                                                                                                                                         |
| `owner`, `admins`, `members` | the lists it kept its people in before `people`, which no rule or screen reads and no request writes; [the lists migration](#migrations) removes them, and only a rollback to the release before puts some back                                                                                                                                                                                       |
| `markets`                    | the ids of its markets, added when a market is created and pulled when one is deleted                                                                                                                                                                                                                                                                                                                 |
| `look`                       | the one colour and the logo it sets, each optional ([the look](#the-look))                                                                                                                                                                                                                                                                                                                            |
| `default_permissions`        | the rows of the table it sets for the markets it will hold: row id to `{role}`, absent, or an empty map after a reset, when it sets none ([its default table](#its-default-table))                                                                                                                                                                                                                    |
| `deleting`                   | `{at, by, trail_id}` while its deletion runs, absent on a live organization ([the tombstone](../modules/market-deletion.md#the-tombstone))                                                                                                                                                                                                                                                            |
| `approval`                   | `{at, by, via, link_id?}` once the organization may create markets, absent while it may not; absent reads as unapproved; one made by an approval link is stored with its `id` as `_id` too, so a retry of the same redemption cannot store it twice ([organization approval](../modules/organization-approval.md), [the rule](../../business/rules/only-an-approved-organization-creates-markets.md)) |

Every key is one word but `default_permissions`, which no other spelling of has ever been written, so the spelling question the market document has does not arise.
Membership is recorded here alone: an account's `organizations`, which releases before T583 kept in step with its places, is read by no rule, and no request puts a membership in it ([users and email](users-and-email.md)).
`organization_documents_of` finds a person's organizations with `organization_people.of_person`'s filter ([one map of people](#one-map-of-people)) and answers the stored documents; the Markets list reads them so, since it needs no person's address and no count of what removing someone takes (`get_markets_for_user` in [`back-end/api/markets.py`](../../../back-end/api/markets.py)), and `test_the_list_reads_its_readers_organizations_without_their_people_or_removals` in [`back-end/tests/test_the_market_list_shows_what_the_read_serves.py`](../../../back-end/tests/test_the_market_list_shows_what_the_read_serves.py) fails when it reads either.
`get_organizations_for_user` makes the same find, then reads every owner, admin and member of all of them in one `get_users_by_ids` ([users and email](users-and-email.md#lookups)), never one account at a time, so each organizations read costs one read of their accounts, however many they are (T204): the Organizations page makes one, and Manage organization one of its own as it opens.
It serves each organization's people from its map alone, in the map's order: its admins and members as `{userId, email}` pairs, `adminPeople` and `memberPeople`, an account that is gone left out, and the owner's address as `ownerEmail`.
An organization that still stores its lists, until the migration has run, is served with them as stored, and no screen reads them.
Manage organization draws its rows from the pairs, each section a [list frame](../../design-system.md) over them, and each row keyed and removed by its own `userId`: it paired the address list with `admins` by position, so one deleted account shifted every later row onto the next person's id, and Remove could name one person and remove another.
[`test_the_organizations_read_names_everyone_at_once.py`](../../../back-end/tests/test_the_organizations_read_names_everyone_at_once.py) pins the one read and the pairs, a deleted admin among them, and an organization whose stored lists disagree with its map served with the map's people.
It serves each with what removing someone from it takes (E38/F15/S01): `marketCount`, its markets counted from the markets themselves by their indexed `organizationId`, since `markets` is kept in step only at best effort, and `marketsWithOwnRole`, for each admin and member whom any of those markets' own `roles` name, how many do, since removing them from the organization leaves those roles; Manage organization's Remove says both ([remove a person](../../business/flows/organizations.md#b3-remove-a-person)), and the organization's card says `marketCount`; the front end reads no organization's `markets` list.
Each also carries the person's own place as `userRole` and `user_role` (`owner`, `admin` or `member`), so the front end knows what to offer the person, Manage and the default table's controls among it.

**Who changes an organization**: only the owner renames it, invites an admin, changes someone's place between admin and member, or transfers ownership; the owner or an admin invites a member, changes its default table or [its look](#the-look); the owner removes anyone but themselves, an admin only members.
A person's place changes only through [the organization's people](../modules/organization-people.md), whose table says each of these and refuses the rest: the owner's `PUT /organizations/<org_id>/users/<user_id>` with `{"place": "admin" | "member"}` makes a member an admin or an admin a member (the place they hold already answers 200 and writes nothing, the owner's place is refused), and an invitation accepted places someone.
**Inviting places nobody** (T538): an invitation to be an admin or a member waits in [`invitations`](../modules/invitations.md#inviting-to-an-organization), apart from this document, alike for an address with an account and one without, until someone signed in with the address accepts it, judged again then as the inviter's act through the same table; until then the document is unchanged.
**An invitation accepted is the only way into an organization**: no route adds someone directly, and a POST to the removed `/organizations/<org_id>/admins` or `/members` answers 404 ([ADR 0047](../../adr/0047-a-person-joins-only-by-accepting-an-invitation.md)).
Renaming is all an update does: it reads the body's `name`, a string that is not blank and is not [another of the owner's organizations' names](#an-organizations-name), and nothing else, so its people and its markets never change through it.
Transferring ownership makes one of its admins or members the organization's owner and the old owner an admin; transferring it to its own owner, or to anyone outside it, whether or not the address has an account ("Transfer ownership only to one of the organization's admins or members."), is refused before anything is written.
The owner cannot be removed ("They own this organization, so they can't be removed from it."), and an account that owns an organization cannot be deleted until it transfers the organization's ownership or deletes the organization.
Removing someone with no place in it, another organizer having removed them first, answers 404 "They are no longer in this organization." before any write, as does a removal whose write finds them gone under it; nothing is recorded, and Manage organization reads that 404 as done ([remove a person](../../business/flows/organizations.md#b3-remove-a-person)); a market role taken twice answers alike ([roles on a market](#roles-on-a-market)).
Deleting an organization is the owner's, deletes the drafts and archived markets it holds, and is refused while it holds a market mid-lifecycle ([when an organization may be deleted](../../business/rules/when-an-organization-may-be-deleted.md), through [market deletion](../modules/market-deletion.md)).
**An organization being deleted reads as absent**: every read and write of it, the person's organizations, its pages, its rename, its default table and its people's writes included, passes its filter through `live` in [`back-end/tombstone.py`](../../../back-end/tombstone.py), the deletions' own and the others that `EXCEPTIONS` in [`test_every_read_of_a_target_asks_for_a_live_one.py`](../../../back-end/tests/test_every_read_of_a_target_asks_for_a_live_one.py) lists, a deleted account's among them, apart, so it leaves its people's lists, and a write that matched nothing answers 404 "Organization not found", an invitation's accept or decline apart, which answers that the invitation ended.
What the owner and the admins do with these, screen by screen, is [the organizations flows](../../business/flows/organizations.md).

The front end declares `Organization` in [`datatypes.ts`](../../../front-end/src/assets/types/datatypes.ts).

### An organization's name

**A name is unique among the organizations a person belongs to, and nowhere else** (T352).
Creating an organization, and renaming one, are refused when another live organization the creator or owner owns, administers or belongs to (`organization_documents_of`) has that name, compared with outer spaces stripped and casefolded: 409, `You already belong to an organization named "<its stored name>".`
A rename leaves out the organization itself, so it may change its own capitals.
`_refuse_a_name_you_already_hold` in [`back-end/api/organizations.py`](../../../back-end/api/organizations.py) is the one comparison both call.
No other person's organization is read for it, so no answer says whether a name is taken elsewhere: another organizer makes one of the same name, and a name an organization being deleted or deleted had is free at once.
The New organization dialog and Manage organization's rename row each show the refusal in the server's words.
The same person creating two of one name at the same instant can race past the check, since each reads before the other writes and no index can hold a name unique among one person's organizations; that is accepted.
[`test_organizations.py`](../../../back-end/tests/test_organizations.py) pins each case, and [`organization-names.spec.ts`](../../../front-end/e2e/organization-names.spec.ts) the two screens and the second organizer.

## One map of people

An account owns at most 10 live organizations, the ones whose `people` holds it as `owner`; `create_organization` counts them and refuses the 11th with 400, leaving out the organization a retried claim is making ([usage limits](../modules/usage-limits.md)).
An organization holds at most 50 live markets in any phase, counted by `organization_id` on the markets, not by the `markets` list here.

**An organization's people are one map, `people`, from user id to place** (T283, [ADR 0025](../../adr/0025-an-organizations-people-are-one-map.md)), the shape a market's `roles` has, so a person stands in one place by construction.
`Organization` holds it, and nothing else of its people (T583); it refuses a document with no map, a map with no owner or two, "An organization has exactly one owner", and one whose places are not the three.
A stored document that still carries `owner`, `admins` and `members` parses to its map's people, since the model ignores every field it does not name.

**The map is the only record of who is in an organization** (T583).
`organization_people_of(document)` in [`back-end/datatypes.py`](../../../back-end/datatypes.py) is the one rule every reader of a raw document reads its people by, the stored map, never the lists: `_role_in`, `_what_removing_takes`, `_people_and_requester` and `get_organizations_for_user` here, `organization_people.py`'s reads before and after its writes, the membership and owner checks in [`back-end/api/floorplans_templates.py`](../../../back-end/api/floorplans_templates.py), `organization_refusal` in [`back-end/api/markets.py`](../../../back-end/api/markets.py), `delete_user`'s owner check in [`back-end/api/users.py`](../../../back-end/api/users.py), and the test seeder's owner check on an existing test organization, `_test_organization` in [`back-end/seed_test_markets.py`](../../../back-end/seed_test_markets.py); a missing `people`, or one that is not a map, reads as nobody there, and fails the model.
Readers holding an `Organization`, the permissions, the market read and the Markets list, read its `people` map: `organization_market_role` takes the map, and `organization_people_in_order` in [`back-end/api/permissions.py`](../../../back-end/api/permissions.py) names its owner, then its admins, then its members, each in the map's order, for `people_with_market_role` and the accounts the market read looks up.

**"The organizations this person is in" is one filter**, `of_person(user_id)` in [`back-end/organization_people.py`](../../../back-end/organization_people.py): their key in `people`, `{"people.<id>": {"$exists": true}}`, served by the wildcard index `people.$**` ([lookup indexes](lookup-indexes.md)) as `roles.$**` serves a market's.
An organization is never found by a stale list.
`organization_documents_of`, `get_user_organizations` in [`back-end/api/permissions.py`](../../../back-end/api/permissions.py) and the account deletion use it, and [`test_a_persons_organizations_in_either_shape.py`](../../../back-end/tests/test_a_persons_organizations_in_either_shape.py) pins it finding the person by their one place and never by a stale list, with its server twin in [the real-MongoDB suite](../testing/real-mongo-suite.md).
It refuses, as a `RuntimeError`, an id that is not a non-empty string or that holds a `.` or starts with `$`, since the id becomes a dotted path; an id reaches it only from a stored account.

**One writer keeps the map, and writes nothing else of its people**: `create_organization` inserts `people: {<owner id>: "owner"}` and no list, and adding an admin or a member, changing someone's place, removing someone, transferring ownership and an account's deletion go through [the organization's people](../modules/organization-people.md), each one conditional write holding the places it judged.
Each write but an account deletion's holds the requester's and the target's keys as read; it sets or unsets the target's one key, a transfer's sets both (below), and an account deletion's unsets the account's key wherever it reads admin or member.
A write that met another change answers 404 when the organization or the person being removed is gone, else `OrganizationChanged`, 409, and Manage organization says its sentence where that control's refusal shows and reads the organization again.
An invitation accepted is the exception: it judges and writes again in the same request, and answers that the invitation ended once it gives up.
Transferring ownership is one such write, filtered on the giver being owner and the new owner at their place as read: it sets both keys, so the organization never stands with two owners or none, whatever is cut or read in between ([the transfer's write](../modules/organization-people.md#every-write-holds-what-it-judged)).

## Its default table

**An organization sets the table each market created in it starts with** (E39/F02/S01; Daniel, Q22: "org admins can", "copy").
`default_permissions` holds the rows it sets, each the role it asks; a row it does not set is the row's built-in default, and a fixed row, a row the table does not have or a role this build does not know is read as not set (`organization_rows` in [the market's actions](../modules/market-actions.md#the-organizations-default)).
`get_organizations_for_user` serves it on each organization as `defaultPermissionTable`, every row with its role and source (`organization` or `built-in`), as the market read serves a market's.

**A copy, not a link**: `create_market` copies the rows into the new market's `permissions`, each `{role, source: "organization"}`, whatever the create body carried; a market of no organization, or of one that sets none, starts at the built-in table ([ADR 0019](../../adr/0019-a-markets-permissions-are-a-table.md)).
A later change to the default reaches only markets created after it.
A market's owner takes the organization's current default with "Copy the organization's defaults again" in Manage market (`copy_organization_default`, [the market document](market-document.md)).

**Its owner and its admins change it, its members read it**: `set_default_permission` (`PUT /organizations/:id/default-permissions/<row>`, body `{role}`), `reset_default_permission` (`DELETE` the same path) and `reset_default_permissions` (`DELETE /organizations/:id/default-permissions`, every row in one write) each answer the default table.
Anyone else is refused with "Only the organization's owner or its admins may change its default permissions.", 403, an organization nobody has 404; then an unknown row, a fixed row and a role that is not one of the four, 400, as a market's own writes refuse them.
Setting the role a row already asks, or resetting a row it does not set, writes and records nothing; a stored field that is not a map is replaced by one holding the row, as Mongo cannot set a key inside it, and a whole reset leaves a row this build cannot read where it is.
Manage organization's "Default permissions for new markets" ([`OrganizationPermissions.vue`](../../../front-end/src/components/OrganizationPermissions.vue)) is a line in Manage organization and a dialog over it (T217), showing the table with Manage market's rows and changes; a change confirms first and says it reaches only markets created from now on.
Each confirmation, a row's change and the reset, writes through its own `useDialogSubmit` handle keyed by what it was opened on (T411), so no close of its own closes it while its write is out, a second press sends nothing, and a late table is shown as a timely one is.
Its line in Manage organization says how the default stands, so the section says whether there is anything to look at before it is opened.
The dialog's body holds the read-only line, the rows and the changes in one box, as Manage market's Permissions dialog does, since the body's gap would otherwise come between each group as well as the group's own margins.
It empties its changes and reads them afresh at each opening, so their box comes after the dialog has placed its focus, and a member, with no dropdown, opens on the dialog's body and not on the box.
The reset's confirmation is destructive, since it throws away every row the organization set, so it opens on Cancel; after it "Reset to built-in defaults" is disabled, and focusing a disabled control does nothing, so the dialog takes focus in again.

## The look

**An organization's look is one colour and a logo, each optional, held on the organization and nowhere else** ([ADR 0058](../../adr/0058-an-organizations-look-lives-on-the-organization-alone.md)), as `look: {colour, logo}`.
`colour` is `#rrggbb` in lower case, or null, and any such colour is taken, white and black among them.
`logo` is `{id, version, width, height}` or null: its picture's id in `organization_logos`, the first 12 hex digits of the SHA-256 of the stored bytes, and its size.
No `look`, or one with both null, is no look.
[`back-end/organization_look.py`](../../../back-end/organization_look.py) is the one module of the running app that reads or writes `look` and `organization_logos`; [`back-end/reset_database.py`](../../../back-end/reset_database.py) empties the collection.
A stored part it cannot read reads as absent for that part, and is logged with the organization's id and no value.
A look is served as `{organizationName, colour, logoVersion}`, or null, and never with the logo's id: both organization reads serve it as `look`, and its markets' reads [as below](#a-market-serves-it).

**One request changes it**: `PUT /organizations/<org_id>/look` (`set_look`), a multipart form of `colour` (empty for none), a `logo` file and `remove_logo` (`true`), which answers the served `look`.
A part the form leaves out stays as stored, so a logo sent alone keeps a colour another admin set since the page was opened.
A form with none of the three, with a logo beside a removal or with any other field, and a colour that is not one, are refused 400.
Its owner and its admins may, and anyone else is refused 403 before the file is read, a site admin who is none of its people too.
The write holds the `look` it read, so of two changes at once the second is answered the 409 a change of [its people](#one-map-of-people) answers.
A change that leaves the look as it was writes and records nothing; one that changes it records one `look_changed` entry in [its history](#the-organizations-history), with the colour and the logo's version before and after.

**The logo stored is a PNG the server draws, never the upload** ([ADR 0059](../../adr/0059-an-uploaded-logo-is-stored-as-our-own-png.md)): a PNG, JPEG or WebP by its first bytes, of at most 1,000,000 bytes and 5,000 pixels a side, becomes its first picture, turned as its EXIF says, in sRGB, fitted within 256 by 256 without enlarging, with its transparency and nothing else of the file.
The new picture is stored before the organization names it, and removed when that write is lost.
A write that fails may still have landed, so the new picture is then removed only when the organization read back does not name it, and kept when it cannot be read.
The one it replaces is deleted once the write has landed, and a delete that fails is logged.
Deleting the organization deletes every picture under its id, one it no longer names included.
A logo does not count toward the [floorplan bytes](../modules/usage-limits.md).
`GET /organizations/<org_id>/look/logo` (`read_look_logo`) answers its people the picture, `image/png`, under `private, no-cache` with the version as its tag ([ADR 0041](../../adr/0041-a-signed-in-floorplan-image-is-cached-by-the-browser-alone.md)), so a tag the browser already holds is answered 304 after the same check; anyone else signed in, and a person of an organization with no logo, is answered 404.

### A market serves it

**A market serves its organization's look, read from the organization at each read** (`served_look`), so a change shows in the next read of every market of the organization, an archived one's included, and writes nothing to a market.
The market read serves it as `organizationLook` and the vendor page's public read ([applying online](../../business/flows/applying-online.md)) as `look`, null for no look, no organization and one that is deleted or being deleted; the organization's name reaches a stranger only inside a look.
Each has the logo beside it, and neither route takes a logo's id.
`GET /markets/<market_id>/organization-logo` (`read_market_logo`) asks the market's Read row, refuses as the market read does, and answers the picture as the organization's own logo route does.
`GET /public/markets/<slug>/logo` (`public_logo` in [`back-end/api/applicants.py`](../../../back-end/api/applicants.py)) answers a stranger the PNG under `public, max-age=300` for exactly the markets the vendor page's read serves ([a gated market answers as absent](../../business/rules/a-gated-market-answers-as-absent.md)); a market it does not serve, and one with no organization or no logo, are answered one same 404 body.

## The organization's history

**Every change to the organization but an account deletion's, and its creation and deletion (below), is recorded in [the history](history.md#what-an-organization-records)**, keyed by `organization_id` where a market's entry holds `market_id`: renaming it, an admin or a member added, a member made an admin or an admin a member, either removed, an invitation to either place sent, withdrawn or declined, a place given by an invitation accepted (its actor the inviter, `"by_invitation": true` in its detail), ownership transferred, its look changed (one entry for its colour and logo together), a market created in it or deleted from it, a floorplan template filed under it added, changed, removed, or moved out of it or into it, and a row of its default table set or reset, or every row reset.
Each is recorded once its change has landed, a market Delete's before the market's own document goes, never fails it, and records nothing when nothing changed: a rename to the name it has; an admin added again is refused, 400, and records nothing either.
An organization has no table of who may do what, so its actions are the history's own verbs, one per kind of change; a change with an admin on either side of it is `manage-organization-admins`, a member added or removed `manage-organization-members`, as a market's role changes go under the row their check asked, and ownership transferred is `transfer-organization`.
Creating the organization and deleting it record nothing here: its history starts empty, and the deletion takes the history with it after the [deletion trail](../../business/rules/when-an-organization-may-be-deleted.md) is written.

**Its owner, its admins and its members read it**, in Manage organization's History section ([`ManageOrgOverlay.vue`](../../../front-end/src/views/ManageOrgOverlay.vue), with its entries drawn by [`OrganizationHistory.vue`](../../../front-end/src/components/OrganizationHistory.vue)), through `get_history` (`GET /organizations/:id/history`), 25 at a time as the end of its box scrolls into view ([`PagedList`](../../../front-end/src/components/PagedList.vue)); anyone else is refused, 403.
So every one of its people has "Manage" on the organization's card; a member's dialog holds the owner, the default permissions (read-only) and the History, and none of the other people or controls the owner and the admins manage.
A change made in the dialog shows in its History as it lands: the section reads its first page again after each.
Its box is drawn only with entries to stand in it, so it goes while a first page is read and the new first page starts it at its top.
The section has no filters, since an organization's changes are few.
A first page that fails says so in its place, "The history could not be loaded." unless the failure says more, with "Try again", which reads it again ([`ReadFailed`](../../../front-end/src/components/ReadFailed.vue)), as the market's history does.
**The organization itself is its people's too**: `GET /organizations/:id` (`read_organization`) answers its owner, admins and members, and anyone else 403, an organization nobody has 404, as its other routes do; it answered anyone signed in who had its id, its people's ids among it. It serves `approved` and none of the stored `approval`, and `look` [as it is served](#the-look), as the organizations list does.
The screens read an organization only through the list, `get_organizations_for_user`, which was always scoped.
The first page also names every row of the market's table by its label, for the changes to its default table, recorded under `change-the-default`.
Those changes alone are also read in the default table's dialog, through `get_default_permission_history` (`GET /organizations/:id/default-permission-history`), by the same people.

## Roles on a market

**A market's `roles` is a map from user id to one role**: `owner`, `admin`, `editor` or `viewer`, with exactly one `owner` (`validate_single_owner` on `Market`).
A map, not one list per role, so nobody can hold two roles on one market.
Whoever creates a market owns it, and only they do (`create_owned_market`): the create body's roles were once taken on trust, so a client could make a market owned by someone else or by nobody (bug 46).
Anyone else is invited afterwards by email (`invite_to_market`), and, a transfer of ownership apart (below), gains a role only by accepting the invitation signed in with that address (`give_role_by_invitation`), which stores their user id ([invitations](../modules/invitations.md)).
The owner's entry cannot be changed, removed or added beside through a role write; the owner transfers the market's ownership instead (`hand_on_market`, the fixed row `hand-on-market`, T283), to anyone the market read finds with access, in one write that sets `roles.<owner>` to `admin` and `roles.<new>` to `owner`, holding both keys as read, so the market has exactly one owner before it and after it, and a second transfer on the same read answers the market write's 409 ([the market's actions](../modules/market-actions.md#transfer-ownership-hand-on-market)).
An account that owns a market is not deleted: `delete_user` reads `{"roles.<user id>": "owner"}` and refuses while it finds one, until the owner transfers the market's ownership or deletes it ([deleting an account](users-and-email.md#deleting-an-account)).
By default an owner manages every other role and an admin manages editors and viewers: the table's two rows for roles, Give and take Admin roles (Owner, fixed) and Give and take Editor and Viewer roles (Admin), which `roles_row` picks by the role given or taken ([the market's actions](../modules/market-actions.md)).
Roles change, and a market's ownership is transferred, on an archived market too: neither is a change to its record.
Taking a role nobody holds, another organizer having taken it first, answers 404 "They no longer have a role on this market.", as does a removal whose write finds it gone under it, and records nothing; `remove_market_role` asks both roles rows before it looks at the person, so someone who may take no role there is refused in one sentence whoever the person is, the only owner, an Admin, anyone else or nobody, and Manage market reads the 404 as done ([`test_removing_someone_already_gone.py`](../../../back-end/tests/test_removing_someone_already_gone.py), with its organization twin [above](#the-organization)).

**Each role write sets or takes one person's key, never the whole map** (T274): giving and changing `$set` `roles.<user id>`, taking `$unset`s it, through [the market write](../modules/market-write.md), holding the phase, as every market write does, and that person's role and the requester's as read, so two admins changing roles at the same moment never undo each other, and a role taken never comes back.
A write that met roles changed since its read stores nothing and answers the market write's 409; a take whose person is already gone answers the 404 above instead.
An invitation accepted judges again and writes again instead (`give_role_by_invitation`).

**"Markets this person has a role on" is a query on the map's key**, `{"roles.<user id>": {"$exists": true}}`, served by the wildcard index `roles.$**`.

**Giving, changing and taking a market role records into [the market's history](history.md)** (`role_given`, `role_changed`, `role_taken`), under the Admin row when an Admin or Owner role is either side of it, else the Editor and Viewer row; transferring the market's ownership records `handed_on` under its own row.

## What a person may do on a market

`get_user_market_role` resolves a person's role on one market as the higher of two:

1. Their entry in the market's `roles`, if there is one.
2. What their place in the market's organization gives (`organization_market_role`): **Admin** to its owner and its admins, **Viewer** to a member, nothing to anyone else.

The higher of the two (`higher_role`) is the one held, and holding neither means the market is not theirs to see.
`market_role_of` resolves it the same way for someone already known by id, with the organization already loaded: `people_with_market_role` keeps whoever it gives a role, and the table's `may_be_chosen` asks it of each chosen reviewer and each one offered (E38/F07/S03).
`people_with_access` lists each of them, for Manage market, at the role that counts with the market's own and their place in the organization (`admin` for its owner and admins, `member` for a member) beside it, and whether the organization's role is the one that counts, which it is when it reaches the market's own, a tie included (E38/F12/S01).
The list names the owner first, then Admin, Editor and Viewer, then by address, so no screen ranks a role, and leaves out an account that is gone.
A reader who is neither in the organization nor may give and take roles is served the market's own roles alone, with no place named.
**An organization's admins run its markets**, but never as Owner: the Owner is the one entry in `roles` that says so, and deleting the market and changing an admin's role are rows whose role is the Owner, fixed.
Anyone outside the organization who changes a market, a door volunteer included, needs a role on that market (Manage market); [Operations](../../OPERATIONS.md#accounts-and-access) says how to give one.
Removing someone from the organization takes away what it gave them and leaves any role a market gave them.

`user_has_permission` ranks the roles by `ROLE_RANK`, owner 4, admin 3, editor 2, viewer 1, and grants a row when the person's rank reaches the row's role; only [the market's actions](../modules/market-actions.md) calls it, with the row's role.
Every market check asks a row there, and the market read serves every row's answer for the screens (`actionRefusals`), so no screen decides a threshold of its own ([what each role may do](../../business/rules/what-each-role-may-do.md)).
The Markets list (`get_markets_for_user`) is every market with the person's role on it, then every market of their organizations, each kept only where the market's own read would serve it to them (T181).
It reads each document as the read does (`_readable_market`), resolves the person's role by the read's rule (`_summary_role`, through `market_role_of`, with the organization parsed as the read parses it, from the list's memo, so an organization whose document fails validation grants nothing through it here either) and asks the read's question of that role (`read_refused`).
A document the model refuses is logged by `_log_unreadable_market` and left out with the rest still listed, and a market whose read row refuses the person is left out too, so no card opens onto "not found".
Both of its finds leave out the market's `exampleColumns` (`LISTED_FIELDS`), the columns the start kept of its file with their answers, which no card reads ([the CSV proposal and start](../modules/csv-proposal-and-start.md)).
The entry's `actionRefusals` are asked of the same role, and of whether the reader is a chosen reviewer (`is_chosen`, by their address, as the read asks it), so each control the card and Manage market offer is offered to exactly the people the market lets take it.
[`back-end/tests/test_the_market_list_shows_what_the_read_serves.py`](../../../back-end/tests/test_the_market_list_shows_what_the_read_serves.py) pins it at the Flask client: every listed market opens for its reader, and an unknown role in a roles map or an organization that does not parse (its people name no owner) leaves the market out of the list as it leaves it out of the read, and a chosen Viewer's entry answers every row as their read does.

## A market's organization

**A market belongs to exactly one organization, fixed at creation.**
`organization_refusal` refuses a market that names no organization, one that does not exist, or one its creator is not in; no write changes `organizationId` afterwards.
Its people see the market, its owner and admins run it, and deleting the organization deletes it, so a market belonging to nothing is a state the product never produces.
`Market.organization_id` stays `Optional` in the model only so that a market stored before this rule still parses.

## How the market read parses and names its organization and people

A market's organization is resolved to its model and its raw document (`_load_organization_context`).
Either is absent when the organization is, and the model alone is absent when the stored document fails validation: a market whose organization no longer parses is still served, and grants no organization-derived permission.
`_organization_from_document` is that parse, logged when it fails, and the market read and the Markets list both go through it, so both grant the same.

`_named_by_the_read` lists every user id the market read can name: the market's roles, and its organization's owner, admins and members when the organization is the market's.
The lists of people only ever name ids from these, so the read needs no account beyond them.
Reading an account there serves it to no one: each list keeps its own rule on whom a reader is served.
`_Accounts` is the memo of those accounts by user id: the reader's, already read by address, and every other one read up front in one `get_users_by_ids`, however many lists name them (T204).
An id with no account is remembered as none, so it is never read again alone, and an id the read did not name up front, which none of its lists makes, falls back to a read of its own.

`_SummaryLookups` is the Markets list's memo of organization reads.
A list repeats the same few organizations across every entry, so the organizations the caller already fetched seed the memo, and the common case, every market in an organization the user belongs to, costs no organization read at all.
It parses an organization as the market read does, so it grants nothing when the document fails validation.
The read-time fields every list entry carries are added in one place, so a market exposes the same derived state, phase included, whether the list or `get_market_for_user` served it.
A list entry carries the market's `roles` by user id and resolves none of them to an address (E38/F12/S01 dropped its `role_emails`), so the list reads no other member's account.

## Migrations

[`migrations/migrate_roles.py`](../../../back-end/migrations/migrate_roles.py) removed the old `owner`/`editors`/`viewers` fields from each market that holds a `roles` map and the old flat `users` list from each organization, and converted neither.
[`migrations/migrate_to_uuid.py`](../../../back-end/migrations/migrate_to_uuid.py) gave users, organizations and markets UUID ids and moved every reference (an organization's people and markets, an account's organizations, a market's organization and its role keys, and source data's market) from names and emails to ids.
[`migrations/migrate_drop_organization_lists.py`](../../../back-end/migrations/migrate_drop_organization_lists.py) removes `owner`, `admins` and `members` from every organization and drops their three indexes (T583, [ADR 0025](../../adr/0025-an-organizations-people-are-one-map.md)), the lists T283 kept beside the map for a rollback to the release before it, which this release rules out.
It refuses, writing and dropping nothing, while any organization holds no people map, since its lists are then the only record of its people.
Its one write unsets the three lists on every organization whose `people` is a map, so an organization with no map stored during the run is left with its lists for the next run's refusal.
It drops an index only when its key is exactly one of `owner`, `admins` or `members`, ascending, with no other option, whatever its name, and counts one another run dropped first (`IndexNotFound`) as dropped.
A run cut between that write and the drops leaves the indexes, which the next run drops though it finds no list left.
When to run it, its dry run, what its refusal asks and the fold of an organization with no `people` (by T283's `migrate_organization_people.py`, which T583 deleted) are written in full in [the migration's section of RELEASING.md](../../RELEASING.md#migrate_drop_organization_listspy).
[`test_migrate_drop_organization_lists.py`](../../../back-end/tests/test_migrate_drop_organization_lists.py) pins each case on the shared fake, a run cut before its drops, an index another run dropped first and an organization with no map stored during the run among them; [`test_the_organization_lists_migration_on_the_server.py`](../../../back-end/tests/real_mongo/test_the_organization_lists_migration_on_the_server.py) runs a run, a refused run and what the release before puts back on a server, over the indexes the boot and the release before build.
