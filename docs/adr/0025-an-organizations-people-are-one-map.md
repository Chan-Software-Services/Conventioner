---
layer: implementation
kind: adr
describes:
  - back-end/datatypes.py#Organization
  - back-end/datatypes.py#organization_people_of
  - back-end/organization_people.py
status: accepted
---

# An organization's people are one map

The node it constrains: [the organization document, and roles](../implementation/data/organization-document.md#one-map-of-people).
The glossary concept: [Organization and roles](../business/concepts/organization-and-roles.md).

## Context

An organization kept its people in three fields, `owner`, `admins` and `members`, and a person's place was whichever list they turned up in.
Nothing stopped a person standing in two of them, and the model refused an organization whose owner was also in `admins` or `members`.
When it refused, the market read logged the failure and treated the organization as absent, so every admin and member of it lost their role on every market it held, with no message to anyone and nothing that prompted a repair.
T277's research (section 4.3) reproduced three ways into that state: a transfer of ownership cut between its writes or read between them, and an "Add member" judged before a transfer to the same person.
A market's people were already one map, `roles`, from user id to role, with exactly one `owner`, and that shape has never let a person hold two roles on one market.

## Decision

An organization's people are one map, `people`, from user id to `owner`, `admin` or `member`, with exactly one `owner`, so a person has exactly one place by construction.
The model, `Organization` in [`back-end/datatypes.py`](../../back-end/datatypes.py), holds the map and derives `owner`, `admins` and `members` from it in its order; it refuses a map with no owner or more than one.
Amended 2026-11-25 (T583): the model holds the map alone and derives no list, and a stored document's lists are ignored.

An organization stored before the map is read by one fold, `people_from_lists`: the owner gets `owner`, then each admin not yet placed `admin`, then each member not yet placed `member`, in list order.
The owner wins, so an organization that did not parse parses, and grants its people their roles again, from the moment this is deployed, before any migration runs.
Every reader of a raw document reads its people through `organization_people_of`, the stored map or the fold, and "the organizations this person is in" is one filter, `of_person` in [`back-end/organization_people.py`](../../back-end/organization_people.py), finding the person's key in the map, served by a `people.$**` wildcard index as `roles.$**` serves a market's, or, on an organization with no map, any of its three lists.
Amended 2026-11-25 (T583): the fold, `people_from_lists`, is gone, since every stored organization holds its map: `organization_people_of` reads the map alone, a missing one as nobody, and `of_person` finds the person's key alone, so the filter's list branches and their three indexes went too.

**The old lists stay on the document for one release**, written beside the map by every write.
Chosen over writing the map alone so that a rollback to the release before this one, an Instant Rollback of the back end, reads the same people this release reads, and so that the three list indexes keep serving the filter's branches for an organization with no map.
Amended 2026-11-25 (T583): the release after this one writes the map alone, and its migration removes the lists and their indexes, so a rollback may go back to this release and no further ([Rolling back](../RELEASING.md#rolling-back)).

**One module writes a person's place**, `organization_people`: a table says what each change does to the target's place as read and who may ask for it, and each change is one conditional write that lands only while the requester's and the target's places still stand as read, or, on an organization with no map, while its three lists do, folding the map in; handing the organization on is one such write too, filtered on the giver being owner, so no cut and no read finds it with two owners, none, or an owner in a list.
Amended 2026-11-25 (T583): every write holds the requester's and the target's keys alone and moves the target's one key, the transfer sets the two keys alone, and no write folds an organization or touches a list.
Amended 2026-11-26 (T630): creating an organization writes its owner's place in `api/organizations.py`, and forgetting a deleted account is one `update_many`, with no requester and no read, over the organizations that hold it as an admin or a member.
A write that met another change stores nothing and answers a 409 the screen says and reads again on; nothing is retried, so no change lands on people other than the ones it was judged on ([the organization's people](../implementation/modules/organization-people.md)).
Amended 2026-11-26 (T538): a place is gained only by accepting an invitation ([ADR 0047](0047-a-person-joins-only-by-accepting-an-invitation.md)), and an accept whose write meets a change reads the organization again, judges again and writes again in the same request, so it too lands only on the people it was last judged on.
Amended 2026-11-26 (T630): a write that finds the organization gone, or a person being removed already gone, answers 404 in place of the 409.

A user id becomes a key of the map, and a part of a dotted path, only when it comes from a stored account or from the stored map, never from request text; `organization_people` refuses an id that is not a non-empty string, or that holds a `.` or starts with `$`, as a programming error.

## Consequences

- An organization's place and a market's role read the same way: a map keyed by user id, one entry a person, exactly one owner.
- A person's organizations are found in either shape until every organization holds a map.
  Amended 2026-11-25 (T583): they are found by the person's key in the map alone.
- Every organization stored before the map is folded by `migrate_organization_people.py`, run after the deploy, whenever, in the same write a change makes; its dry run counts the organizations that do not parse on the release before.
  Amended 2026-11-25 (T583): production ran it on 2026-11-19, and T583 deleted it; it is still run, from a worktree of the last commit that holds it, on organizations restored from a backup older than that ([RELEASING.md](../RELEASING.md#a-backup-older-than-2026-11-19)).
- The lists let a rollback read the same people, but they do not carry a change back: while the release before runs it writes only the lists, so each map goes stale, and this release reads the map over the lists.
  So after any roll forward over a rollback past this release, the operator runs the migration's `--reconcile`, `--dry-run` first, which rebuilds each map from its lists wherever the two disagree, in one write held on both as read ([Rolling back](../RELEASING.md#rolling-back)).
  Until it has run, a person removed during the rollback keeps their roles through the organization, one added has none, and an organization handed on reads as its old owner's.
  It also judges and writes each change on the stale map in that time, and the reconcile keeps what such a write left: an old owner can still hand the organization on, leaving its owner while rolled back with no place in it, so the reconcile is the first thing done after the roll forward.
  Amended 2026-11-25 (T583): the `--reconcile` went with the migration: the release after this one rules out a rollback past this one, so the roll forward it served cannot happen.
- **The follow-up**, a release after this one and once every stored organization holds a map: remove `owner`, `admins` and `members` from every organization document, the fold, the lists the writes keep beside the map, the filter's list branches and the three list indexes, and `User.organizations` with every write of it.
  Amended 2026-11-25 (T583): done, but for `User.organizations`: [`migrate_drop_organization_lists.py`](../../back-end/migrations/migrate_drop_organization_lists.py) removes the three lists and their indexes, refusing while any organization holds no map, and nothing reads or changes an account's `organizations` any more, while a new account was still stored with `organizations: []` so that a rollback to this release still signed it in.
  Amended 2026-12-15 (T854): the next release stores no such field on a new account, and [`migrate_drop_account_organizations.py`](../../back-end/migrations/migrate_drop_account_organizations.py) removes it from every account, to run only after the release carrying T583 is live.

- A stored document with no `people`, or one that is not a map, reads as nobody, so a malformed document grants no place; the model refuses it, as it refuses any malformed document.
