---
layer: business
kind: flow
describes:
  - front-end/e2e/inviting-someone-to-an-organization.spec.ts
  - front-end/src/__tests__/OrganizationsView.test.ts
  - front-end/src/__tests__/theMarketsAndOrganizationsAtScale.test.ts
  - front-end/src/components/InvitationSent.vue
  - front-end/src/components/InvitationsWaiting.vue
  - front-end/src/utils/useInvitationsWaiting.ts
  - front-end/src/views/OrganizationsView.vue
sources:
  - E26/F06/S02
  - E26/F08/S01
  - bug/9
  - bug/37
  - decision/2026-10-20
  - E40/F02/S01
  - E39/F02/S01
  - E38/F12/S01
  - E38/F15/S01
---

# Organizations

**Who:** an organizer; what each can change depends on their role in the organization.
**Where they start:** "Organizations" in the app bar, or `/organizations`.
**Serves:** [A request can only do what its session may](../intents/a-request-can-only-do-what-its-session-may.md).

A market must belong to an organization, and its organization never changes after creation.
An organization's people are its Owner, its Admins and its Members; only the owner renames it or invites an admin, the owner or an admin invites a member, sets its [look](../../implementation/data/organization-document.md#the-look) or changes its default permissions for new markets, and the owner removes anyone but themselves while an admin removes only members ([the organization document, and roles](../../implementation/data/organization-document.md#the-organization)).
Its owner and admins run every market it holds as the market's Admin does, and a member reads them; a role a market gives someone counts beside that, and the higher one is held ([what each role may do](../rules/what-each-role-may-do.md)).

The list and its dialogs (New organization, Manage organization and Delete organization) fit a phone, as the Markets list beside it does: nothing scrolls sideways or zooms out, and on Manage organization each person's address takes a line of its own ([the design language](../../design-system.md#layout)).
Covered by:

- `organizations-fit-a-phone.spec.ts`
- [`screen-sweeps-*.spec.ts`](../../design-system.md#what-keeps-this-true), the sweeps, at 390px

## B1. Create an organization

**Status:** Works (walked live).
**Task:** "Set up an organization for your market team."

1. "Organizations" in the app bar (or `/organizations`).
2. "New organization", name it, "Create".
3. Expect a card with the name and your role (Owner).

A name another of your organizations has, in any capitals and with any spaces around it, is refused in the dialog: "You already belong to an organization named "Harbour Makers"." (T352).
Only your own organizations are compared, so another organizer may have one of the same name, and nothing says whether anyone does ([an organization's name](../../implementation/data/organization-document.md#an-organizations-name)); [`organization-names.spec.ts`](../../../front-end/e2e/organization-names.spec.ts) walks it.
An account owns at most 10 organizations, so the 11th is refused in the dialog: "You own 10 organizations, the most one account may own. Delete one you no longer need to make room." ([what an organization may hold](../rules/what-an-organization-may-hold.md)).
While the organization is being made nothing closes the dialog and "Create" is disabled, so a second press makes no second organization; a refusal stands until the name changes, and the next opening starts without it (T411).
New organization writes through a submission ([`useDialogSubmit`](../../../front-end/src/utils/useDialogSubmit.ts), [dialogs](../../implementation/conventions/dialogs.md#the-rules)), which holds the dialog and keeps a refusal to the opening it was sent from.

Each organization's card says its name, your role in it, how many markets it holds and its owner.
Its "Manage" is the secondary button a market's card has on Markets, where it was a solid black one here and an outlined one there (bug 43).
An organization that is not approved to create markets says "Not approved to create markets" under your role, to all its people; an approved card says nothing more ([only an approved organization creates markets](../rules/only-an-approved-organization-creates-markets.md), [D7](creating-a-market.md#d7-no-approved-organization)).
The cards are a [list frame](../../design-system.md) (T223): a line counts them, "3 organizations", past 12 a field, "Find an organization", finds by any part of a name, capitals and accents aside, as Markets' search does, its words held in the address as `search`, and the list shows 50 at a time, "Showing 50 of 51" and "Show 1 more".
It says "Loading organizations…" while it first reads, "No organizations found" with none, and a failed read says why with "Try again"; a read sent another way while that stands, as after creating an organization, leaves it there until it answers.
"Try again" says "Loading organizations…" again, since a failed read leaves no card on screen.
The read made after creating an organization, when Manage organization tells the list it changed something, or as it closes, keeps the cards on screen while it is out, and only the newest read asked is shown: an older read answering last once put back a list without the organization just made.
The count is the organization read's `marketCount`, counted from the markets themselves, as is the count Remove's confirmation says from Manage organization's own read ([B3](#b3-remove-a-person)) (E38/F15/S01); [`OrganizationsView.test.ts`](../../../front-end/src/__tests__/OrganizationsView.test.ts) pins it.
Neither counts the organization's own `markets` list, which is kept in step only at best effort.

A person with no organization is told on the Markets list and in the create-market dialog to make one here first ([D4](creating-a-market.md#d4-create-a-market-with-no-organization-yet)).
Covered by:

- `OrganizationsView.test.ts` for one organization for two presses, its closes refused while it is made, a refusal gone on a change and on the next opening, and the card's "Not approved to create markets"
- [`theMarketsAndOrganizationsAtScale.test.ts`](../../../front-end/src/__tests__/theMarketsAndOrganizationsAtScale.test.ts) for the field at 12 and 13 and the first 50 of 51
- `tier2.spec.ts` ("Organization CRUD")

## B2. Invite an admin or a member

**Status:** Works (walked live); a Viewer's market pages draw no control they cannot use (bug 37); inviting as of T538, driven by `inviting-someone-to-an-organization.spec.ts`.

1. On an organization card, "Manage"; or Manage market's "Manage organization", under its "Users with access" ([L3](ending-and-managing-a-market.md#l3-manage-who-has-access)), which opens `/organizations?manage=<id>`: the page ([`OrganizationsView.vue`](../../../front-end/src/views/OrganizationsView.vue)) opens that organization's Manage organization once a read of its list holds it, and drops the key when the dialog closes, or as soon as the list has been read and does not hold the organization the key names, so a refresh or Back does not open it again; a read of the list that fails leaves the key, and "Try again" opens the dialog once a read holds the organization.
   Closing the dialog, however it was opened, puts the keyboard back on that organization's "Manage", or on the list where there is no "Manage" to take it ([dialogs](../../implementation/conventions/dialogs.md#the-rules)).
   The dialog reads the organization as it opens, since the card's copy can be older than what is true: the copy names it meanwhile, and Admins and Members say "Loading admins…" and "Loading members…" and list nobody until the read answers ([the organization's people](../../implementation/modules/organization-people.md#manage-organization-reads-it-as-it-opens)).
   A first read that fails leaves the copy's people listed, with the failure said; an organization no longer among the reader's is shown no further, with "You are no longer in this organization, or it has been deleted.".
2. Under Admins, "Invite admin", the owner's alone; under Members, "Invite member", the owner's and the admins'.
   Each adds a person by inviting them, since nobody joins an organization unasked ([a person accepts before they join](../rules/a-person-accepts-before-they-join.md), T538): the field "Email address", "Send invitation" and "Cancel" on one row, or on a phone the field on a line above the two buttons; under it, "They get an email, and join once they accept it signed in with this address.".
   The row carries its own Cancel, as Manage market's "Invite someone" row does: the button that opened it used to turn into a Cancel, left above the row it cancelled (bug 43).
   Each opening of "Manage organization", on this organization or another, starts with both rows closed, their fields empty and nothing said under them, however the last one was left; "Cancel" does the same for its own row.
3. Every address is answered alike, whether or not it has an account: the field empties, the row stays open for the next address, and "Invitation sent to <address>." is said beneath it, as a screen reader hears it; when the email could not be sent, "<address> is invited, but the email could not be sent. Invite them again to send it." is said in its place, in the warning's yellow rather than the sent line's green, since something was not done ([`InvitationSent.vue`](../../../front-end/src/components/InvitationSent.vue)).
   Inviting an address already invited replaces its invitation, with the place chosen, a new email and a new 14 days, so inviting again is how it is sent again.
   An address already in the organization is refused beneath the row in the server's words, brought into view, as a short window's body can hold it at its very foot: "<address> owns this organization.", "<address> is already an admin of this organization.", or "<address> is already a member of this organization.", which "Invite admin" follows with "Make them an admin from their row." ([B3a](#b3a-make-an-admin-a-member-or-a-member-an-admin)); so is an address the browser accepts and the server does not read as one, such as one with no dot after its "@", and too many invitations in a short time, with how long to wait; the address is kept.
4. "Invited", after Members, for the owner and the admins and only while an invitation waits, lists each invitation newest first: its address, "Invited as admin, until 8 December, 16:44" or "Invited as member, until ..." (the moment it ends in the reader's own time), and "Withdraw" where the reader may invite to that place: the owner on every row, an admin on the member ones.
   A member sees no "Invited", and their dialog makes no read of it once it knows they are a member.
   It is Manage market's "Invited" ([L3](ending-and-managing-a-market.md#l3-manage-who-has-access)): [`InvitationsWaiting.vue`](../../../front-end/src/components/InvitationsWaiting.vue) over [`useInvitationsWaiting`](../../../front-end/src/utils/useInvitationsWaiting.ts), in a section of its own that stays mounted, hidden, while nothing waits, so withdrawing the last invitation still closes its confirmation.
   Admins, Members and Invited are each a [list frame](../../design-system.md), so 150 members never push the sections below thousands of pixels down: Members says "Showing 50 of 150", draws 50 rows and "Show 50 more", and past 12 has a field, "Find in admins", "Find in members" or "Find in invited", that finds by any part of an address, capitals aside, since an account holds no name.
   Admins' and Members' rows are cards, each with a border of its own, so they stand further apart than the frame sets its rows.
   The words last as long as the dialog and never reach the address.
   A long address wraps, drawn by [`EmailAddress.vue`](../../../front-end/src/components/EmailAddress.vue).
   The invitations are a read of their own, made as the dialog opens and again after each invitation and withdrawal; when the first read fails, "Could not read the invitations." with "Try again" stands in its place, a later read that fails says it above the list as last read, and the rest of the dialog works.
5. Nobody invited is under Admins or Members, or in any count, until they accept on their [Invitations page](answering-an-invitation.md); the dialog then lists them in their place when it next reads the organization.
   Signed in as that person: an admin runs every market of the organization as its Admin (Manage on each market's card, the rail's phase moves, the seats on Assignments), and a member sees every one as a Viewer; each market's Manage market lists them as "Admin, through <organization>" or "Viewer, through <organization>".
6. "Withdraw" asks first, in a destructive confirmation that opens on Cancel: "Withdraw the invitation to <address>?", then "They can no longer accept it.".
   Cancel and Escape change nothing and give focus back to that Withdraw; "Withdraw" ends the invitation, the list re-reads in place with the dialog open, and focus goes to "Invited", or to Members when none is left.
   An invitation already accepted, declined, ended or withdrawn is read as withdrawn, closing the confirmation and re-reading the list and Admins and Members, so one accepted meanwhile is in its place.
   The confirmation withdraws the invitation as its row listed it when it opened, so one sent again since, to either place, is not withdrawn: the confirmation says "That invitation was sent again meanwhile. Read the invitations again, and withdraw it if you still mean to." and the list behind it is re-read.
   Where that read leaves the row no Withdraw, as for an admin whose member invitation was sent again as an admin's, Cancel then gives focus to "Invited".

Each invitation and withdrawal belongs to the dialog it was sent from (T411): while "Send invitation" and the invitations' re-read are out nothing closes Manage organization, and while a withdrawal and its re-read are out nothing closes its confirmation; a second press sends nothing.
An answer that lands after Manage organization was closed, or opened on another organization, writes nothing into the one open, its re-read of the invitations included.
No route places anyone into an existing organization at once: an invitation accepted is the only way into an organization ([a person accepts before they join](../rules/a-person-accepts-before-they-join.md)).

Branches: an address already in the organization, a member invited as an admin, an admin's Withdraw on an admin's invitation (not drawn, and refused by the server), an Admin trying Owner-only actions.
Covered by:

- `access-control.spec.ts`
- [`an-address-breaks-only-before-its-at.spec.ts`](../../../front-end/e2e/an-address-breaks-only-before-its-at.spec.ts) (its rows)
- `dialog-idiom.spec.ts` (two invitations in a row, and a refusal keeping the address)
- [`everyone-with-access.spec.ts`](../../../front-end/e2e/everyone-with-access.spec.ts) (Manage organization from its address)
- [`inviting-someone-to-an-organization.spec.ts`](../../../front-end/e2e/inviting-someone-to-an-organization.spec.ts) (an address with an account and one without each answered "Invitation sent to <address>." in each row and waiting under "Invited", nobody under Admins or Members; a member invited as an admin pointed at "Make admin"; a withdrawal asked first, Cancel's focus and the row gone; one confirmed before the invitation was sent again leaving the newer one and saying why; the invitee accepting and listed under Admins; an admin's Withdraw on the member invitations alone; at 1440 and 390, each address the run's own and never the fixture organizer's, so a retry stays inside the limit on invitations to one address and finds none waiting, and what it left withdrawn after it)
- [`manage-organization-opens-as-it-is.spec.ts`](../../../front-end/e2e/manage-organization-opens-as-it-is.spec.ts) (reopened before the list is read again, the person who accepted meanwhile listed)
- [`manageOrganizationInvites.test.ts`](../../../front-end/src/__tests__/manageOrganizationInvites.test.ts) (the rows' words, the sent and mail lines, the limit and a refusal in the server's words, "Invited" and its rows, where it stands, its find and pages, who reads it and who may withdraw, its failed read, and the withdrawal asked first, done, read as done on a 404 with the people read again so one accepted meanwhile shows, said on a 409, and naming the send its confirmation opened on though the list is read again, each held, sent once, and kept out of Manage organization opened on another organization; each row empty at the next opening, on this organization or another, and after Cancel)
- [`manageOrganizationPeople.test.ts`](../../../front-end/src/__tests__/manageOrganizationPeople.test.ts) (the shown count kept through a removal, and a refusal and a re-read kept out of Manage organization opened on another organization)
- [`manageOrganizationReadsOnOpen.test.ts`](../../../front-end/src/__tests__/manageOrganizationReadsOnOpen.test.ts) (the read as it opens, and what it shows while it is out, when it fails and when the organization is no longer listed)
- `OrganizationsView.test.ts` for the key it opens on, drops and keeps through a failed read, a re-read sent after a failed one judged only once it answers, an address typed in each invite row gone at the next opening, after Escape on another organization and after the close button on the same one, and where the keyboard goes as Manage organization closes
- [`people-at-scale-organization.spec.ts`](../../../front-end/e2e/people-at-scale-organization.spec.ts) (Members at 150 people: a page at a time, finding one member, the words kept through a removal; on a phone at 390 and 320)
- `screen-sweeps-*.spec.ts`, the sweeps' states "the manage-organization dialog, its people and both invite rows" and "the manage-organization dialog, invitations waiting"
- `screens-match-roles.spec.ts` ("an organization admin with no role on the market")
- `tier2.spec.ts`

## B3. Remove a person

**Status:** Works (walked live; the confirmation as of E38/F15/S01, driven by `removing-someone-asks-first.spec.ts`).
"Remove" beside them, the owner's for anyone but themselves and an admin's for a member; they lose what the organization gave them on its markets (Admin for an admin, Viewer for a member) and keep any role a market gives them of its own.
It asks first, in a destructive confirmation that opens on Cancel: "Remove walk390@example.com from Seed Test Org?", then what they lose, counted by the organization read ([the organization document](../../implementation/data/organization-document.md#the-organization)):

- "They lose access to its 11 markets.";
- "They lose access to 9 of its 11 markets, and keep the 2 they hold a role on of their own." when a market gives them a role of its own, as one they created makes them its Owner;
- "They keep its 3 markets, each through a role of their own." when every one does, and "It has no markets yet." when it has none.

Cancel and Escape change nothing and give focus back to that Remove; "Remove" removes them, the list re-reads in place with the dialog open, keeping the words in its find field and the rows shown, and focus goes to the Admins or Members list they were in; a refusal is said in the confirmation, whose Remove may be pressed again.
Someone another organizer removed meanwhile is removed all the same: the server answers "They are no longer in this organization.", a 404, and the dialog reads it as done, closing the confirmation and re-reading the list without them (T181).
While the removal and the re-read after it are out nothing closes the confirmation, Cancel and the close drawn disabled, and a second "Remove" sends nothing (T411).
Each row's Remove looks like any other secondary button, black words on white, not a filled button on every row ([the design language](../../design-system.md#the-primitive-layer)).
Covered by:

- `access-control.spec.ts` ("org membership changes")
- [`removing-someone-asks-first.spec.ts`](../../../front-end/e2e/removing-someone-asks-first.spec.ts) at 1440 and 390, someone removed in another window included, and at 390 the address in the confirmation's title broken only before its "@" or a dot
- `removingSomeoneAsksFirst.test.ts` (held while it removes, one removal for two presses, and a refusal not in the next Remove)
- `screen-sweeps-*.spec.ts`, the sweeps' state "the manage-organization dialog, removing a member"

## B3a. Make an admin a member, or a member an admin

**Status:** Works (T283, driven by `an-organizations-people-change-place.spec.ts`).
The owner's alone: each admin's row has "Make member" and each member's "Make admin", before Remove, and an admin's or a member's Manage organization draws neither.
Each asks first, since one press would change what the person may do on every market of the organization, in a confirmation that is not destructive, since another change undoes it:

- "Make admin@example.com a member?", "They will read every market of Seed Test Org instead of running it, unless a market gives them a role of its own.", confirmed by "Make member";
- "Make member@example.com an admin?", "They will run every market of Seed Test Org as its Admin.", confirmed by "Make admin".

Cancel and Escape change nothing and give focus back to the row's button; confirming moves them to the other list in place, where they keep their place in the organization's order, with the dialog open and focus on the list they now stand in, and the History says "<owner> changed <email> from Admin to Member" or back.
Someone removed meanwhile is read as done, the list re-read without them; any other refusal is said in the confirmation, and one that met another change to the same people is read again behind it ([the organization's people](../../implementation/modules/organization-people.md#make-member-and-make-admin)).
Nothing closes the confirmation while the change and its re-read are out, and a second press sends nothing (T411).
A member's address typed into "Invite admin" is refused, "<address> is already a member of this organization. Make them an admin from their row.", since "Make admin" is how a member becomes an admin.
Covered by:

- [`an-organizations-people-change-place.spec.ts`](../../../front-end/e2e/an-organizations-people-change-place.spec.ts) at 1440 and 390
- [`changingAPlaceAsksFirst.test.ts`](../../../front-end/src/__tests__/changingAPlaceAsksFirst.test.ts) (and held while it writes, and a refusal not in the next change)

## B4. Rename an organization

**Status:** Works (walked live).
Manage, "Rename organization", edit, "Save"; the owner's alone, so an admin's dialog has no such section.
A name another of the owner's organizations has is refused under the field, as B1's is; the organization's own name in other capitals is not.
While the rename is out nothing closes Manage organization and a second "Save" sends nothing; an answer that lands after it was opened on another organization leaves it alone (T411).
Covered by:

- `manageOrganizationPeople.test.ts` (a rename held, sent once, and its answer kept out of Manage organization opened on another organization)
- `organization-names.spec.ts`
- `tier2.spec.ts`

## B5. Delete an organization

Manage, "Delete organization" opens a preview of what would be destroyed; confirm with "Delete it all".
The preview is a dialog of its own (E20/F04/S01), since what it has to say is not one sentence: "Are you sure? This cannot be undone." was true and told the organizer nothing of the drafts and archived markets that go with the organization.
Once the organization is deleted Manage organization closes too, what it managed being gone, and the list behind is told.
A deletion record is written before anything is destroyed.
While the deletion is out nothing closes the dialog and a second press sends nothing; a refusal is said under what it would destroy, and an answer that lands after the dialog was closed and opened again leaves the new opening alone (T411).
Covered by:

- `deletingAnOrganization.test.ts`
- `org-deletion.spec.ts`

The rule it obeys is [when an organization may be deleted](../rules/when-an-organization-may-be-deleted.md).

### B5a. It holds no markets

**Status:** Works (walked live).
"This organization holds no markets, so nothing else goes with it."

### B5b. It holds only drafts and archived markets

**Status:** Works (walked live with a draft; the archived case read from code).
Each market is listed with its phase, whether it ran and how many placements it holds; an archived market that ran also names both of its pages that stop working ("Its market page, /<slug>, and vendor page, /<slug>/vendor, will stop working for anyone who has the links."), the vendor page the record it kept up ([L1](ending-and-managing-a-market.md#l1-archive-after-market-days), bug 9).

### B5c. It holds a market mid-lifecycle

Applications (Review) through Market Days.
**Status:** Works (walked live).
Refused, naming each blocking market and its phase: "Archive or delete them first, then come back."

## B6. Transfer ownership

**Status:** No screen (`POST /organizations/<id>/transfer` exists; no screen offers it).

The owner transfers the organization's ownership only to one of its admins or members, who becomes its owner while the old owner stays on as an admin, all at once; transferring it to anyone outside it is refused in one sentence whether or not the address has an account, "Transfer ownership only to one of the organization's admins or members.", and so is transferring it to its own owner, "They already own this organization" ([the organization's people](../../implementation/modules/organization-people.md)).

Its gaps worth a spec are in [walking the flows](../../implementation/testing/walking-the-flows.md#coverage-map).

## B7. Read the organization's history

**Status:** Works (E2E-walked by `the-organizations-history.spec.ts`; not yet walked live).
**Who:** the organization's owner, its admins and its members; anyone else is refused.

1. On the organization's card, "Manage"; every one of its people has it, and a member's dialog holds only the owner, the default permissions ([B8](#b8-set-the-default-permissions-for-new-markets)) and the History.
2. "History", a heading with a chevron, closed until opened, as [Manage market's](reading-the-markets-history.md#l6-read-the-markets-history) is; opening it reads the newest 25 changes, newest first, in a box of bounded height, as Manage market's is, and the next 25 come as its end scrolls into view.
3. Each change is one sentence and its time, worded as the market's history words them: "e2e@example.com renamed the organization from "Ember Markets" to "Ember Fairs"", "e2e@example.com set the organization's colour to #1d3557 and added the organization's logo" (a change of the [look](../../implementation/data/organization-document.md#the-look), one sentence for both), "e2e@example.com gave priya@example.com the Admin role, which they accepted", "e2e@example.com changed priya@example.com from Member to Admin", "e2e@example.com took the Member role from priya@example.com", "e2e@example.com transferred ownership of the organization to priya@example.com", "e2e@example.com created the market "Winter Fair"", "e2e@example.com deleted the market "Winter Fair"", "e2e@example.com added the floorplan template "Main hall"" (and "changed", "removed"), "e2e@example.com moved the floorplan template "Main hall" out of the organization" (and "into"), "e2e@example.com changed Check vendors in for new markets from Editor to Admin", "e2e@example.com set Check vendors in for new markets back to its default, Editor", "e2e@example.com reset Check vendors in and Export CSV for new markets to their built-in defaults", "Conventioner approved the organization to create markets" (and "Conventioner withdrew the organization's approval to create markets"), "e2e@example.com approved the organization to create markets with an approval link", "The organization was approved to create markets when approvals began", "Conventioner approved the organization as it was made" and "Conventioner approved the organization for its test markets"; only an approval by link names a person, so the site admin's address is never shown to a club.
4. "Before and after" opens what each change recorded: a table of what it set, as it was and as it is, in one column where nothing stood before, or for an invitation the place it was to.
   A change of the logo reads in words, "none" to "a logo", "a logo" to "a new logo" or to "none", never as a stored value, and an approval or its withdrawal, whose sentence says it all, opens to "Nothing more was recorded about this change."
5. A change made in the dialog while the History is open (an invitation sent or withdrawn, a person removed or their place changed, a rename, a change to the default permissions) shows at its top as it lands, without reopening the dialog.

With nothing yet it says "Nothing has changed on this organization yet."
A first page that fails says so in its place, with "Try again", which reads it again, as Manage market's does.
What is recorded, and why a member may read it: [the organization document](../../implementation/data/organization-document.md#the-organizations-history).
Covered by:

- `organizationHistory.test.ts` for the words (the six sentences of an approval and a revocation among them), the paging and a member's dialog
- `the-organizations-history.spec.ts`

## B8. Set the default permissions for new markets

**Status:** Works (E39/F02/S01; E2E-walked by `the-organizations-default.spec.ts`; not yet walked live).
**Who:** the organization's owner and its admins change it; its members read it.

1. In Manage organization, "Default permissions for new markets", just above the History, is a heading, a line beneath it saying "Each market created in this organization starts with these." with "Every row is at its built-in default." or how many rows differ, and "Show", which opens the rows in a dialog of that title over Manage organization, at most 80% of the window at a desk and the window less the gutter on a phone or in a short window; closing it gives focus back to "Show", with Manage organization as it was.
2. The dialog lists the rows of a market's table as [Manage market's Permissions](ending-and-managing-a-market.md#l3a-set-who-may-do-what) does, each with where its role came from ("Built-in default", or "Set for this organization by <address>, <when>"), a dropdown, named by the row's own words, for the owner and the admins, the same "Always" for a fixed row, and the same note beside "Give and take Editor and Viewer roles".
3. Choosing a role asks first: "Change “Check vendors in” for new markets?", the row from its role now to the one chosen and who loses or gains it, and "Markets created from now on start with this. The markets it already holds keep their own.", over the dialog; "Change" saves that row alone and leaves the dialog open, and Cancel, Escape or the backdrop close only the question and put the dropdown back.
4. "Reset to built-in defaults", pinned at the dialog's foot, lists each row it returns, says the same of what it reaches, opens on Cancel, and resets them all in one write, recorded as one change; its button is disabled once nothing is set, so focus then goes to the dialog's first control.
   Nothing closes a change's or the reset's confirmation while its write is out, a second press sends nothing, and its refusal is said in it, not in its next opening (T411).
5. "Changes" lists every change to the default, newest first, in a box of bounded height that shows 25 more as its end scrolls into view: the row, its role before and after, who and when; each is in the organization's History too ([B7](#b7-read-the-organizations-history)).
6. For a member the dialog is read-only and says "Only the organization's owner and its admins change these.", with no foot, and the arrow keys scroll its body.

A market created in the organization afterwards starts with these rows, each "Copied from the organization" in its own Permissions dialog; a market created before keeps its own until its owner copies the organization's defaults again ([L3a](ending-and-managing-a-market.md#l3a-set-who-may-do-what)).
What is stored, and why it is a copy: [the organization document](../../implementation/data/organization-document.md#its-default-table); how a dialog opened from a dialog lies over it: [dialogs](../../implementation/conventions/dialogs.md).
Covered by:

- `organizationPermissions.test.ts`
- `test_the_organizations_default.py` for the writes, the refusals and the copy
- `the-organizations-default.spec.ts`
- `the-organizations-history.spec.ts` for a long record of its changes, in their box
