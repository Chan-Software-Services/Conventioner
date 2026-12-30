---
layer: business
kind: flow
describes:
  - front-end/e2e/changing-a-role-asks-first.spec.ts
  - front-end/e2e/everyone-with-access.spec.ts
  - front-end/e2e/handing-a-market-on.spec.ts
  - front-end/e2e/inviting-someone-to-a-market.spec.ts
  - front-end/e2e/people-at-scale-market.spec.ts
  - front-end/e2e/removing-someone-asks-first.spec.ts
  - front-end/e2e/the-manage-market-dialog-holds-together.spec.ts
  - front-end/e2e/the-permissions-section.spec.ts
  - front-end/src/components/HandOnMarketDialog.vue
  - front-end/src/components/InvitationSent.vue
  - front-end/src/components/InvitationsWaiting.vue
  - front-end/src/components/MarketPermissions.vue
  - front-end/src/components/PermissionChanges.vue
  - front-end/src/components/PermissionRows.vue
  - front-end/src/utils/openInsteadOfStepping.ts
  - front-end/src/utils/peopleWithAccess.ts
  - front-end/src/utils/permissionTable.ts
  - front-end/src/utils/useInvitationsWaiting.ts
  - front-end/src/views/ManageMarketOverlay.vue
sources:
  - E20/F01/S03
  - E21/F03/S04
  - E26/F06
  - E30/F01/S03
  - E31/F02/S03
  - E32/F01/S01
  - bug/8
  - bug/9
  - bug/30
  - bug/37
  - bug/43
  - bug/47
  - E40/F01/S03
  - E40/F01/S04
  - E39/F01/S04
  - E39/F02/S01
  - E38/F12/S01
  - E38/F15/S01
---

# Ending and managing a market

**Who:** the market's Admin or owner archives it and manages who has access; only the owner deletes it, transfers its ownership and changes who may do what; everyone who may read the market opens Manage market and reads it ([what each role may do](../rules/what-each-role-may-do.md)).
**Where they start:** the phase rail, to archive; the Markets list's "Manage", to manage, set who may do what, read the history, rename, transfer ownership or delete ([finding a market](finding-a-market.md#c2-the-markets-list)).
**Serves:** [The door on market day](../intents/the-door-on-market-day.md) and [A request can only do what its session may](../intents/a-request-can-only-do-what-its-session-may.md).

A market ends by being archived, after its market days or before it ever runs, or it is deleted outright.
Managing it is the "Manage market" dialog ([`ManageMarketOverlay.vue`](../../../front-end/src/views/ManageMarketOverlay.vue)), which names the market and holds, in order, its people ("Users with access"), who may do what, its history ("History", [reading the market's history](reading-the-markets-history.md)), its organization, its name, transferring its ownership and its deletion.
It opens from `/markets`, which fits a phone (T142), so on a phone it opens inside the window like every [dialog](../../implementation/conventions/dialogs.md), and its history's before-and-after table wraps its cells within the dialog's width rather than widening it.
Only its body scrolls, so its title and close stay in view however long the people and the history run.
On a phone each person under "Users with access" puts their address on a line of its own, with their role and Remove beneath it, so a long address is not squeezed into a narrow column; a market role the organization's makes add nothing is said on a line of its own beneath those, with its Remove beneath that line at the start, where every other row's Remove sits.
The "Invite someone" row does the same: its email field and its role each take a line, with "Send invitation" and "Cancel" at the end of a line beneath them; beside them the field and the role were 66px each, reading "User e" and "Edi" (T142).
The role takes a line of its own there as the field does, since beside the role alone the two buttons left "Cancel" a line of its own.

## P6. Ending early, or not at all

| Situation                                                      | Flows                                                    |
| -------------------------------------------------------------- | -------------------------------------------------------- |
| Abandon a market before it runs                                | [L2](#l2-abandon-a-market-early)                         |
| Remove a market entirely                                       | [L5](#l5-delete-a-market)                                |
| Wind up an organization and every market in it                 | [B5a to B5c](organizations.md#b5-delete-an-organization) |
| Return a market to draft to fix its form before anyone applies | [F5](form-tab.md#f5-reopen-the-market-to-fix-the-form)   |

Covered by:

- `org-deletion.spec.ts`

## L1. Archive after market days

**Status:** Works (re-walked live on 2026-10-03; archiving as the step onward and the landing read from the code as of E31/F02/S03 and E32/F01/S01).

1. Once every market date has passed, "Archive market" is the rail's main button and the rail says "The market has run. Archive it to keep it as the record of what happened."; until then it is under More….
2. "Archive this market?": "Archiving is permanent. Once archived, a market cannot be returned to an active phase. This action cannot be undone." and "Its vendor page stays up as a record: vendors can still read where they sat and when they came, but nobody can check in."; focus on Cancel; "Archive".
   The second sentence is said only of a market that ran, the one whose vendor page stays up, so the organizer reads what becomes of that page before archiving and does not find it out at the door.
3. Expect the rail frozen with "This market is archived. It was published and ran its market days." (bug 8), landing on Assignments; every page is read only (bug 30), and Attendance keeps the record, every vendor who never checked in reading "Not checked in", as on every day (T501).
4. The vendor page stays up as a record: each vendor, signed in, reads "Where you sat", "This market has ended.", each date "Checked in at <time>" or "Not checked in", and no check-in (bug 9).

Covered by:

- `an-archive-is-read-only.spec.ts`
- `an-archive-keeps-its-vendor-page.spec.ts`
- `phase-state-machine.spec.ts`

## L2. Abandon a market early

**Status:** Works (walked live; the notes' words read from the code, `PhaseRail.vue`).
More…, "Archive market" from any earlier phase, with the same confirmation less the vendor page line.
It is read only, lands on Assignments if it was assigned and on Market Setup if not, and keeps no record of check-ins; a Google Form market that never published its results has no vendor page.
The rail's note says how far it got: "It was abandoned before it opened applications.", "It opened applications but never allocated tables." or "Its tables were allocated but it was never published, so it never ran its market days."; a market older than the phase record says only what it can prove ("It opened applications.", "Its tables were allocated.").
Its Attendance tab says "This market was archived without being published, so nobody checked in."
Covered by:

- `an-archive-is-read-only.spec.ts` ("an archived market that never ran says it has no attendance")
- `an-archive-keeps-its-vendor-page.spec.ts`
- `market-remembers-phases.spec.ts`

## L3. Manage who has access

**Status:** Works (the owner's row and the refusals read from the code as of E20/F01/S03 and bug 43's fix; the organization's people as of E38/F12/S01, driven by `everyone-with-access.spec.ts`; a role change's confirmation as of T211, driven by `changing-a-role-asks-first.spec.ts`; inviting someone as of T538, driven by `inviting-someone-to-a-market.spec.ts`).

1. "Manage" opens "Manage market"; "Users with access" lists everyone with a role on the market, by its own roles or through its organization, each once at the role that counts: the owner first, then Admin, Editor and Viewer, then by address, so someone who has just accepted takes their place in that order, never the top.
   The market read serves the list in that order as `peopleWithAccess` ([one market, from the server](../../implementation/conventions/one-market-from-the-server.md)), and the dialog words each row with [`peopleWithAccess.ts`](../../../front-end/src/utils/peopleWithAccess.ts).
   The organization's people are listed only to a reader who belongs to the organization or may give and take Editor and Viewer roles here; anyone else reads the market's own roles alone ([what each role may do](../rules/what-each-role-may-do.md)).
   The list is a [list frame](../../design-system.md), so 154 people never push "Invite someone" and the sections below 4,900px down: it says "Showing 50 of 154", draws 50 rows and "Show 50 more", and past 12 people has a field, "Find in users with access", that finds by any part of an address, capitals aside, since an account holds no name.
   Its rows are cards, each with a border of its own, so they stand further apart than the frame sets its rows.
   The words last as long as the dialog and never reach the address; a role change, a removal and the re-read after them keep the words and the rows shown, and only new words go back to the first 50.
   A long address wraps, drawn by [`EmailAddress.vue`](../../../front-end/src/components/EmailAddress.vue).
2. A role that comes from the organization says where: "Admin, through <organization>" for its owner and admins, "Viewer, through <organization>" for a member, with no select and no Remove, since only Manage organization changes it.
   In a row the address keeps at least 12rem, or the row's whole width where that is less, so a role through an organization with a long name takes a line of its own rather than squeezing the address, and such a role wraps inside the card rather than running past it.
   A person whose market role adds nothing beside the organization's (the organization's reaches it, a tie included) reads, under that, "Also Editor on this market: this adds nothing while they are an admin of <organization>." ("a member of" for a member), with a Remove that takes only the market role, to tidy it away.
3. A market role that counts, the organization's being lower or none, is a dropdown of the roles the reader may give (Admin, Editor, Viewer); any other role, the owner's always, is stated as a word, not offered.
   Its arrow keys open its list rather than step it ([`openInsteadOfStepping.ts`](../../../front-end/src/utils/openInsteadOfStepping.ts)), since each step would be a change to confirm; where the browser refuses to open it for a key, Space and Alt+ArrowDown still open it.
   Choosing a role asks first, since one slip of the dropdown changed someone's access at once (T211): "Make e2e@example.com an Editor?", then "They are a Viewer on Spring Market now." and what the move changes, read from this market's own table.
   Moving up lists under "As an Editor they could also:" the rows above the role held, up to the role chosen; moving down lists under "As a Viewer they could no longer:" the rows above the role chosen, up to the role held; with no row between them it says "This market's permissions treat the two roles alike, so nothing they may do changes."
   It is not a destructive dialog, since another change undoes it, and only its body scrolls, so the question and "Change role" stay in sight above and below Viewer to Admin's list.
   Cancel, Escape and the backdrop put the dropdown back on the role held and give it focus, with nothing sent; "Change role" writes the role, the list re-reads in place with the dialog open, and focus is on the dropdown, or on the list when the re-read leaves that row without one, as it does for someone who changed their own role, or moves the row past those shown.
4. "Remove" beside each such person the reader may remove; never the owner.
   It asks first, in a destructive confirmation that opens on Cancel (E38/F15/S01): "Remove walk390@example.com from Spring Market?", then "They lose their Editor role on it." and, for someone in the organization, "They can still view it as a member of <organization>." ("run it as an admin of" for an admin).
   What they lose and what they keep are one paragraph, since they are one thought.
   Cancel and Escape change nothing and give focus back to that Remove; "Remove" takes the market role, the list re-reads in place with the dialog open, and focus goes to the list; a refusal is said in the confirmation, whose Remove may be pressed again.
   A role another organizer took meanwhile is taken all the same: the server answers "They no longer have a role on this market.", a 404, and the dialog reads it as done, closing the confirmation and re-reading the list without them (T181).
   A role another organizer changed meanwhile, or the requester's own, is not taken, nor one whose market moved to another phase: the server answers with [the market write's one sentence](../../implementation/modules/market-write.md#what-it-answers), which the confirmation says, and the list behind it is re-read (T274).
   Each row's Remove looks like any other secondary button, black words on white, not a filled button on every row ([the design language](../../design-system.md#the-primitive-layer)).
5. Under the list, when a row comes through the organization: "Organization admins and members are managed in Manage organization.", "Manage organization" a link to `/organizations?manage=<id>`, which opens that organization's dialog, for a reader who belongs to it, and plain words for anyone else.
   The link is underlined, as a link in a note is, since colour alone does not set it apart from its sentence ([the design language](../../design-system.md#the-contrast-contract)).
6. "Invite someone", for whoever may give some role (bug 37), adds a person by inviting them, since nobody joins a market unasked ([a person accepts before they join](../rules/a-person-accepts-before-they-join.md), T538): the field "Email address", the role (Admin, Editor or Viewer, as far as the reader may give it), "Send invitation" and "Cancel" on one row, the role as wide as its longest name and the field taking the rest, so an ordinary address shows in full as typed, or on a phone the field and the role each on a line above the two buttons; under it, "They get an email, and join once they accept it signed in with this address.".
   Each opening of the row starts with an empty field at Editor, after "Cancel" and on each opening of "Manage market", on this market or another, whatever the last one left in it.
   Every address is answered alike, whether or not it has an account: the field empties, the role goes back to Editor, the row stays open for the next address, and "Invitation sent to <address>." is said beneath it, as a screen reader hears it; when the email could not be sent, "<address> is invited, but the email could not be sent. Invite them again to send it." is said in its place, in the warning's yellow rather than the sent line's green, since something was not done ([`InvitationSent.vue`](../../../front-end/src/components/InvitationSent.vue)).
   That line's region is always drawn, so a screen reader hears each line as it lands in it, and while it is empty it takes back the gap of the form above it; the warning's line is `--mm-text-yellow`, the yellow ink, 4.52:1 on the dialog's white.
   Inviting an address already invited replaces its invitation, with the role chosen, a new email and a new 14 days, so inviting again is how it is sent again.
   An address that already has a role on the market is refused beneath the row in the server's words, brought into view as the row may be the last in the body, pointing to that person's own row: adding once overwrote any role, the owner's too, around the guards a role change keeps (T15); so is an address that does not read as one, and too many invitations in a short time, with how long to wait; the address is kept.
7. "Invited", after "Users with access" and before "Invite someone", for whoever may give some role and only while an invitation waits, lists each invitation newest first: its address, "Invited as Editor, until 8 December, 16:44" (the role as "Users with access" names it, the moment it ends in the reader's own time), and "Withdraw", where the reader may give that role.
   It is a list frame too, a page of 50 with "Find in invited" past 12, so 150 invitations never push the dialog down.
   Its rows are bordered cards in `--mm-beige`, as far apart as the people's rows above them, each the address over its role and when it ends, beside Withdraw, so a long address keeps the card's width; that stack keeps the 12rem floor a person's address has, and at 640px or narrower takes the card's width with Withdraw beneath, as a person's row does.
   Its heading is drawn as each section's heading of the dialog it stands in.
   The invitations are a read of their own, made as the dialog opens and again after each invitation and withdrawal; when it lands while the field of "Invite someone" already has focus, the field is brought back into view rather than left below the list; when it fails, "Could not read the invitations." with "Try again" stands in its place, and the rest of the dialog works.
   Manage organization's "Invited" is the same list: [`InvitationsWaiting.vue`](../../../front-end/src/components/InvitationsWaiting.vue), with its Withdraw confirmation, over the read and the withdrawal of [`useInvitationsWaiting`](../../../front-end/src/utils/useInvitationsWaiting.ts).
   Each dialog makes one such handle as it is set up and hands the list that same one for its life, so the list takes the handle's parts once.
   That read is a `useServerRead` keyed by the market or organization the dialog is open on, so an answer for one it was open on before never lands in this opening, and the key is `null`, which reads nothing, for a reader the server would not show the invitations to.
   Nobody invited is under "Users with access", among the transfer's choices or in any count until they accept, as [answering an invitation](answering-an-invitation.md) says; the dialog then lists them at their role when it next reads the market.
   "Withdraw" asks first, in a destructive confirmation that opens on Cancel: "Withdraw the invitation to <address>?", then "They can no longer accept it.".
   Withdraw is there so a mistyped address cannot join, and it asks first, destructive as Remove's confirmation is, since a slip would take the invitation from an address typed right and only a new invitation, with a new email, undoes it.
   Cancel and Escape change nothing and give focus back to that Withdraw; "Withdraw" ends the invitation, the list re-reads in place with the dialog open, the dialog's History reads again (the list's `withdrawn`), and focus goes to "Invited", or to "Users with access" when none is left.
   An invitation already accepted, declined, ended or withdrawn is read as withdrawn, closing the confirmation and re-reading the list and "Users with access", so one accepted meanwhile is listed at its role.
   The confirmation withdraws the invitation as its row listed it when it opened, so one sent again since, to the same role or to another (in Manage organization, place), is not withdrawn: the confirmation says "That invitation was sent again meanwhile. Read the invitations again, and withdraw it if you still mean to." and the list behind it is re-read.
   Where that read leaves the row no Withdraw, as for an Admin whose Editor invitation was sent again as an Admin's, Cancel then gives focus to "Invited".
8. A refused change of role closes the confirmation, re-reads the list and is said beneath that person's row, which states the role the server holds, since someone else may have moved it first.
   When that moved the row past those shown, the find field takes their address, so the refusal is still read.
   A list of 12 people or fewer with no words in its find field is left as it is, since it draws every row.
   When someone else removed them first, the row is gone and the words stand at the foot of the list, after their address; inviting them again takes the words away, and their row is back once they accept.

Each of these writes belongs to the dialog it was sent from (T411): while "Send invitation" and the invitations' re-read are out nothing closes Manage market, and while a withdrawal, a removal or a role change and its re-read are out nothing closes its confirmation, Cancel and the close drawn disabled; a second press sends nothing.
A removal's and a role change's confirmation says the words it took as it opened: the re-read after a confirm may name the market or its organization differently, and the confirmation, still drawn until that re-read is in, says what it said when it was asked.
An answer that lands after Manage market was closed, or opened on another market, writes nothing into the one open, its re-read of the market or of the invitations included.
Once the dialog has moved on, `useInvitationsWaiting` asks for no re-read of the invitations at all.
Opened on one market, Manage market shows that market's name with "Loading…" until its read lands, never the last market's people, and every write goes to the market it shows; a re-read asked before a write that answers after the write's own re-read changes nothing, so a rename, a role or a change to who may do what is never put back on screen (T421).
When its first read failed, Manage market works on the opener's copy of the market, with the failure said: a change to who may do what is taken into that copy, and it stays drawn while a write's re-read is out, never "Loading…" in its place, until a read lands.
The rename field takes a read's name only when it differs from the last one read, so a re-read after a role change or a refused rename leaves a name being typed alone.

The organization line says "Belongs to <organization>. Its admins run it; its members can view it."
Covered by:

- `access-control.spec.ts`
- [`an-address-breaks-only-before-its-at.spec.ts`](../../../front-end/e2e/an-address-breaks-only-before-its-at.spec.ts) (its rows)
- [`changing-a-role-asks-first.spec.ts`](../../../front-end/e2e/changing-a-role-asks-first.spec.ts) (the confirmation's words, its closes, one write on confirm and where focus goes, a table whose owner moved a row, a refusal, one after someone else moved or removed them first, the arrow keys, and Viewer to Admin in sight at 1280 and 390)
- [`everyone-with-access.spec.ts`](../../../front-end/e2e/everyone-with-access.spec.ts) (the walk's case, and at 390 nothing overflowing and each Remove a 44px target, on one edge)
- [`inviting-someone-to-a-market.spec.ts`](../../../front-end/e2e/inviting-someone-to-a-market.spec.ts) (an address with an account and one without each answered "Invitation sent to <address>." and waiting under "Invited", neither under "Users with access"; a withdrawal asked first, Cancel's focus and the row gone; the invitee accepting and listed at their role; at 1440 and 390, each address the run's own and never the fixture organizer's, so a retry stays inside the limit on invitations to one address and finds none waiting, and what it left withdrawn after it)
- `manageMarketInvites.test.ts` (the row's words, the sent and mail lines, a refusal and the limit in the server's words, "Invited" and its rows, its find and pages, who reads it and who may withdraw, its failed read, the transfer's choices without an invited person, and the withdrawal asked first, done, read as done on a 404 with the people read again so one accepted meanwhile shows, said on a 409, and naming the send its confirmation opened on though the list is read again, each held and sent once; the row empty at Editor on each opening of Manage market and after Cancel)
- `manageMarketMeetsAChangedMarket.test.ts` (a role's change and take refused over a changed market, and an invitation's refusal reading nothing again)
- `manageMarketPeople.test.ts` (the shown count kept through a role change, a removal and an invitation, which adds nobody, and an invitation held, sent once, and its answer kept out of Manage market opened on another market)
  It mounts Manage market in the document, since a role's select the re-read took away is told by its having left it (`isConnected`).
- `manageMarketReadsTheMarketItOpened.test.ts` (opened on another market while the last one's read is out, Loading and its name, a failed read of the last market said nowhere, a failed first read said over the opener's copy, a table change taken into it and it kept drawn through a write's re-read, a name being typed kept over a re-read that brings the same name, and an older re-read never undoing a rename or a table change)
- [`people-at-scale-market.spec.ts`](../../../front-end/e2e/people-at-scale-market.spec.ts) (the list at 154 people: a page at a time, finding one person, the place kept; on a phone at 390 and 320)
- [`removing-someone-asks-first.spec.ts`](../../../front-end/e2e/removing-someone-asks-first.spec.ts) (the confirmation's words, Cancel, Escape, confirming and where focus goes, someone removed in another window included, at 1440 and 390; at 390 the address in Remove's and a role change's title broken only before its "@" or a dot)
- `screen-sweeps-*.spec.ts`, the sweeps' states "the manage-market dialog, an organization's people", "the manage-market dialog, inviting someone", "the manage-market dialog, two invitations waiting", "the manage-market dialog, removing a market role" and "the manage-market dialog, changing a market role"
- [`the-manage-market-dialog-holds-together.spec.ts`](../../../front-end/e2e/the-manage-market-dialog-holds-together.spec.ts) (the product's control size, the invite row on one line at a desk and stacked on a phone, a typed address shown in full at 1440, 641, 390 and 320, the row empty at Editor after Escape on one market and Manage market on another, both listed at once with no reload between, since the dialog is mounted once for the list, the destructive delete, and an invitation to someone already on the market refused)
- `tier2.spec.ts` ("invite a user who accepts, change their role, and remove them from the market")

## L3a. Set who may do what

**Status:** Works (E39/F01/S04; read from the code and driven by `the-permissions-section.spec.ts`).

1. "Permissions", after "Users with access", is a heading, the line "Who may do what on this market." with "Every row is at its built-in default." or how many rows differ from the built-in defaults, and "Show", which opens the rows in a dialog of their own over Manage market, so reading them never grows it (T217).
   The line says how the table stands, so the section says whether there is anything to look at before it is opened.
2. The dialog, "Permissions", is at most 80% of the window at a desk, and the window less the gutter on a phone or in a short window; its title stays as its rows and changes scroll, and it lists every row of [the market's table](../../implementation/modules/market-actions.md#a-markets-own-rows) under its group, in the table's order: its label, where its role came from ("Built-in default", "Copied from the organization" for a row its organization's default set ([B8](organizations.md#b8-set-the-default-permissions-for-new-markets)), or "Changed on this market by <address>, <when>", from the row's newest change), and its role as "Viewer and above", "Editor and above", "Admin and above" or "Owner only".
   A group's title sits nearer its own rows than the group above, at a desk and on a phone (T211), and Manage organization's default permissions read the same.
   The first group's title starts where the dialog's body does, and keeps its top margin when the read-only line stands above it.
   The dialog's body holds that line, the rows and the changes in one box, since the body's gap would otherwise come between each group as well as the group's own margins.
   The rows are a compact table, a line under each, and not a card for each row, which would make the dialog unwieldy.
3. For the owner each row that is not fixed is a dropdown of those four, named by the row's label, whose arrow keys open its list rather than step it, since each step would be a change to confirm; a fixed row ("Read the market...", "Give and take Admin roles", "Transfer ownership", "Delete the market", "Change this table") states its role with "Always" and no control.
   "Give and take Editor and Viewer roles" says beside it that at "Viewer and above" any Viewer can make themself an Editor, since one row asks for both the role given and the role taken.
4. Choosing a role asks first, in words naming who may after it and who loses or gains it ("Let only Admins and the owner check vendors in at this market?", "Editors lose this."), and for that row lowered to Viewer adds "A Viewer could then make themself an Editor."; "Change" saves that row alone, Cancel puts the dropdown back, and a refusal is said in the confirmation.
   A change, a reset or a copy over a table that changed since Manage market read it, or a market that moved to another phase, is refused with [the market write's one sentence](../../implementation/modules/market-write.md#what-it-answers) in its confirmation, and the market is read again, so the rows behind it are the ones stored (T274).
   The confirmation then asks about the row as it now stands, its words and Cancel following the role the row holds, and a reset lists the rows it would return now; one the re-read left with nothing to change (the row already at the role chosen, or every row at its default) closes, and the sentence stands in Permissions until the next change is asked for.
5. "Reset to built-in defaults" lists each row it returns, from its role now to its default, opens on Cancel since it throws away every row the owner set, and resets them all in one write, recorded as one change; it is disabled while every row is at its default, so after a reset focus goes to the dialog's first control rather than back to it.
6. "Copy the organization's defaults again", beside it for the owner of a market that belongs to an organization, asks first ("Copy the organization's defaults again?", saying every row takes the organization's default as it is now, a row it does not set returns to its built-in default, and rows changed on this market are replaced), opens on Cancel, and copies them in one write, recorded as one change; each copied row then says "Copied from the organization".
   It is offered because the copy made as the market was created never follows a later change to the organization's default ([B8](organizations.md#b8-set-the-default-permissions-for-new-markets)).
7. "Changes" lists the market's history narrowed to the table, newest first, in a box of bounded height that shows 25 more as its end scrolls into view, as the market's History does: the row, its role before and after ("Editor to Admin"), or "Reset to built-in defaults" or "Copied the organization's defaults" with each row it changed, and who made it and when, by their address, as "Users with access" names people.
   The dialog reads the table's changes whole, since a table's changes are few, and the box draws 25 more at a time from what was read.
   The row a change is about leads it in semibold, so a list of changes does not read as one run of lines, and the last change has no line under it, since the box's own border closes the list.
   It is the market's history, so someone the row "Read the market's history" refuses (an owner may raise it above the roles that see this section) has no "Changes", and a row changed on this market says only "Changed on this market".
8. For anyone but the owner the dialog is read-only and says "Only the market's owner changes these."; on an archived market, the owner included, it says the archived words instead.
   A reader gets no foot, and with no control in the dialog focus lands on its body at each opening, so the arrow keys scroll the rows; the changes are read afresh each time, so their box comes after focus has landed.
9. Reset and Copy are pinned at the dialog's foot for the owner, in reach from any row, and a change, a reset or a copy asks first over the dialog: Cancel, Escape and the backdrop close only the confirmation, and a confirm writes once and leaves the dialog open with the table and the changes read again.
   The changes are read by a read of their own, as the dialog opens and after each change, never with the market.
   Nothing closes a confirmation while its write is out, and a second press sends nothing (T411).
   Each confirmation writes through its own `useDialogSubmit` handle, keyed by what it was opened on, so its refusal is said in the opening it was sent from.
   A write that answers after its confirmation has gone still shows the table it wrote, and one refused then because the market changed still has the market read again.
   Closing the dialog, whichever way, gives focus back to "Show", with Manage market as it was.

A line elsewhere that says who may take an action, such as who may overturn an automatic rejection, words the market's own row, so it follows a row its owner changed.
Beneath Permissions, "History", closed until opened, lists every change on the market, newest first, for whoever may read the market's history: [L6](reading-the-markets-history.md#l6-read-the-markets-history).

A change reaches every screen at its next read of the market: the dialog and the section's line show the table the write answers, and the market open in the store, when it is this one, is re-read, as a rename re-reads it.
The section and its dialog are [`MarketPermissions.vue`](../../../front-end/src/components/MarketPermissions.vue), its rows and its changes the shared [`PermissionRows.vue`](../../../front-end/src/components/PermissionRows.vue) and [`PermissionChanges.vue`](../../../front-end/src/components/PermissionChanges.vue) that Manage organization's default permissions show too, the dialog and its three confirmations teleported beside Manage market as a dialog opened from a dialog is ([dialogs](../../implementation/conventions/dialogs.md)); the words are [`front-end/src/utils/permissionTable.ts`](../../../front-end/src/utils/permissionTable.ts)'s, and the server keeps the table and its changes structured.
Covered by:

- `every-control-is-named.spec.ts`, which walks the dialog open
- `manageIsOfferedToWhoeverReads.test.ts`
- `manageMarketMeetsAChangedMarket.test.ts` (a row's change, Reset and Copy refused over a changed market)
- `marketPermissions.test.ts`
- `permissionTable.test.ts`
- `screen-sweeps-*.spec.ts`, which walk the dialog open
- `the-markets-history.spec.ts` for a long record of its changes, in their box
- `the-organizations-default.spec.ts` for the copy again
- [`the-permissions-section.spec.ts`](../../../front-end/e2e/the-permissions-section.spec.ts) (a group's title nearer its rows than the group above, at 1280 and 390; the dialog's height, its confirmations, focus and Manage market's scroll on closing, and a reader's keys)
  The dialog reads its record of changes after it opens, so the spec waits for their box before it scrolls the body: a box that arrives later grows beneath the scroll and brings the bottom shade back.

## L4. Rename a market

**Status:** Works (walked live in Draft).
"Rename market", with the name and "Save", in Draft only; afterwards "This market's public web address comes from its name, and it has already been shared, so its name can no longer change.", and an archived market says it is archived.
Renaming is the "Market Setup" row's ([the market's actions](../../implementation/modules/market-actions.md#change-market-setup-change-setup)): someone the server refuses that action reads its refusal in place of the field (bug 37).
The new name is stored without the spaces at its ends, and holds the rule a new market's does ([D6](creating-a-market.md#d6-a-name-of-at-most-100-characters-on-one-line)): the field takes at most 100 characters, and the server's refusal ("A market's name can be at most 100 characters.", "A market's name must be on one line.", "A market needs a name.") shows under it.
A name whose web address another market already uses is refused under it in the server's words too ([D5](creating-a-market.md#d5-a-name-that-is-already-someones-address)), since the clash is over the address and not only the exact name.
A rename that lands after the market left draft is refused with [the market write's one sentence](../../implementation/modules/market-write.md#what-it-answers) under the name, and the market is read again, so the field gives way to why the name can no longer change (T274).
While the rename and the re-read after it are out nothing closes Manage market and a second "Save" sends nothing; an answer that lands after Manage market was opened on another market leaves it alone, and the market open in the store is still read again when it is the one renamed (T411).
Covered by:

- `a-market-name-fits-one-line.spec.ts`
- `manageMarketMeetsAChangedMarket.test.ts` (a rename refused over a market that left draft)
- `manageMarketPeople.test.ts` (a rename held, sent once, and its refusal kept out of Manage market opened on another market)
- `manageMarketReadsTheMarketItOpened.test.ts` (a rename sent to the market shown after another's read answered late, and its name kept over a re-read asked before it)
- `public-address.spec.ts`

## L4a. Transfer ownership

**Status:** Works (T283; driven by `handing-a-market-on.spec.ts` at 1440 and on a phone at 390).

1. "Transfer ownership", after "Rename market" and before "Delete market", is the owner's alone, the fixed row "Transfer ownership" ([what each role may do](../rules/what-each-role-may-do.md)), in every phase, archived included, since an archived market still needs someone who can delete it.
   It says "Make someone with access its Owner. You stay on it as an Admin." and offers "Transfer ownership"; with nobody but the owner under "Users with access" it says "Nobody else has access to this market yet. Invite someone under Users with access first." and offers nothing.
2. Its button opens "Transfer ownership of <market>", a destructive dialog that opens on Cancel, since the owner cannot take it back themselves ([`HandOnMarketDialog.vue`](../../../front-end/src/components/HandOnMarketDialog.vue)).
   Its picker, "New owner", offers everyone under "Users with access" but the owner, each address with the role that counts beside it ("Admin", "Viewer, through <organization>"), found by any part of the address, at most 50 drawn at a time.
   The server refuses a transfer to the owner themselves, in the sentence it has for someone without access.
   The picker's label is drawn as the dialog's text is, `--text-sm` in `--mm-black`, with `--space-2` between it and its field.
3. Once someone is chosen it says "<address> becomes its Owner: only they can delete it, give and take Admin roles and change who may do what. You stay on it as an Admin, and cannot take it back yourself."; its "Transfer ownership" waits for a choice, and nothing closes the dialog while the request and the re-read after it are in flight, the picker disabled with them; a second press sends nothing (T411).
4. "Transfer ownership" makes that person the Owner and the owner an Admin in one write (`POST /markets/:id/hand-on`), and [the market's history](../../implementation/data/history.md) records it: "<owner> transferred ownership of the market to <address>, and stays on it as an Admin", entries recorded before T315 included.
   The dialog closes, the market is re-read, so the section and "Delete market" go and "Users with access" shows both new roles, the market open in the store is re-read when it is this one, and focus goes to "Users with access".
5. A refusal stays in the dialog with the choice, and choosing someone else lets it go.
   A refusal that carries no sentence of its own reads "Ownership was not transferred.".
   Someone who no longer has access is refused "You can transfer ownership only to someone who has access to this market.", and the market behind it is re-read, so they are offered no more and the field waits for another choice.
   A transfer over a market whose owner or the person chosen changed role meanwhile, a second transfer from another tab among them, is refused with [the market write's one sentence](../../implementation/modules/market-write.md#what-it-answers), the market behind it re-read.

The new Owner, signing in, finds "Delete market" and "Transfer ownership" theirs.
Covered by:

- [`handing-a-market-on.spec.ts`](../../../front-end/e2e/handing-a-market-on.spec.ts) (the section, the dialog's words and picker, the write, where focus goes, the History's sentence and the new Owner's Manage market, at 1440 and on a phone at 390)
- `handingAMarketOn.test.ts`

## L5. Delete a market

**Status:** Works (walked live; what it names read from the code as of bug 43's fix and E30/F01/S03).
Owner only, in any phase: "Delete market" opens "Delete <market>?", which names what goes ("This deletes the market with its applications, its assignments, its check-in records and the record of who changed what. It cannot be undone."), adds "Its market page and vendor page will stop working for anyone who has the links." while its vendor page answers (a form market after draft, a Google Form market once its results are published or it reached its market days), and opens on Cancel (bug 43).
Everything the market kept beside itself is deleted with it (bug 47).
"Delete market" sends one delete however often it is pressed, and nothing closes the confirmation until it answers; a refusal is said in it, and the next opening starts without it (T411).
Covered by:

- `manageMarketPeople.test.ts` (one delete for two presses, held until it answers)
- `market-records-go-with-it.spec.ts`
- `the-manage-market-dialog-holds-together.spec.ts`
- `tier2.spec.ts`

## The rules it obeys

- [An archived market is read-only](../rules/an-archived-market-is-read-only.md): roles, transferring its ownership and deletion are not changes.
- [An archived market that ran stays a record](../rules/an-archived-market-that-ran-stays-a-record.md).
- [What each role may do](../rules/what-each-role-may-do.md).
- [When an organization may be deleted](../rules/when-an-organization-may-be-deleted.md): the other way a market goes.

What deleting takes with it is [market deletion](../../implementation/modules/market-deletion.md).
Its gaps worth a spec are in [walking the flows](../../implementation/testing/walking-the-flows.md#coverage-map).
