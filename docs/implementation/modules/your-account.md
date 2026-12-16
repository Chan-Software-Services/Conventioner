---
layer: implementation
kind: module
describes:
  - front-end/e2e/your-account.spec.ts
  - front-end/src/__tests__/accountDeletion.test.ts
  - front-end/src/__tests__/theAccountPage.test.ts
  - front-end/src/components/DeleteAccountDialog.vue
  - front-end/src/utils/accountDeletion.ts
  - front-end/src/views/AccountView.vue
---

# Your account

[`AccountView`](../../../front-end/src/views/AccountView.vue) is `/account`, a signed-in organizer's own page, reached from "Your account", the first item of [the app bar](app-bar.md)'s account menu and of its sheet on a phone.
It stands at `--list-max` as Markets and Organizations do, and fits a phone (`meta.fitsAPhone`), so its three states are screens in [`SCREEN_GROUPS`](../../../front-end/e2e/helpers/screens.ts) that the four sweeps walk.
It is no place of the bar: `currentPlace` answers none for it.

## What it shows and does

**The address is the shell's own, handed down as `user`** (`App.vue`, from the session probe `GET /check-session`), drawn through `EmailAddress` so a long one breaks only before its "@" or a dot.
**The organizations are `fetchOrganizations`, and the role beside each is its `userRole`**, a chip in the tone [Organizations](../../../front-end/src/views/OrganizationsView.vue) gives it.
A failed read says so with Try again, and a person in none says that.
**Sign out is the menu's `signOut`; Change password is a link to `/reset-password-request`**, as [the menu's](app-bar.md#change-password).

## Deleting the account

**[`DeleteAccountDialog`](../../../front-end/src/components/DeleteAccountDialog.vue) asks first**, naming the address being deleted and saying the deletion cannot be undone.
It is an `AppDialog` on `useDialogSubmit`, so it opens on Cancel and holds while the request is out ([dialogs](../conventions/dialogs.md), [ADR 0032](../../adr/0032-a-dialogs-write-belongs-to-its-opening.md)).
A 200 closes it and signs out to `/login`.

**A 409 turns the same dialog to what stands in the way, and deletes nothing.**
The body is `{msg, ownedOrganizations?, ownedMarkets?}`, names only: the organizations are listed with one link to `/organizations`, where ownership is transferred or the organization deleted.
A market stands as its name with an "Open" link to `/markets/<id>` beside it (a long name wraps as text, and the link keeps a target's size; the link's hidden words carry the name), and the body gives no id, so [`linkOwnedMarkets`](../../../front-end/src/utils/accountDeletion.ts) looks each name up in the markets the person can read: a name held by one market is that market, and a name several hold is told apart by their Owner, whose id is learned from a uniquely named owned market.
A name that still cannot be told apart, or that the list does not hold, or a list that cannot be read, is named without a link.
The refusal scrolls its body with the title and Close pinned, because a person can own dozens of markets; the question is short and scrolls as a window.
Any other failure is said inside the dialog, which stays open.

## How it is tested

- [`accountDeletion.test.ts`](../../../front-end/src/__tests__/accountDeletion.test.ts) holds reading the refusal and linking the markets.
- [`theAccountPage.test.ts`](../../../front-end/src/__tests__/theAccountPage.test.ts) mounts the page and the dialog over stubbed reads: the roles, the empty and failed reads, the asking, the 200, the 409 and its links, and another failure.
- [`your-account.spec.ts`](../../../front-end/e2e/your-account.spec.ts) walks it from the menu and from the phone's sheet, against the real server: sign out, the password link, the dialog's focus, inert page and Escape, the refusal for `TEST_USER` (whose account must still exist), and deleting a throwaway account that owns nothing, which it makes and cleans up itself.

The flow is [A4b](../../business/flows/accounts.md#a4b-your-account).
