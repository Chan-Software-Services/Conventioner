---
layer: implementation
kind: convention
describes:
  - scripts/import_gate.py
  - scripts/tests/test_import_gate.py
---

# Which module may import which

**In the back end, a shared module imports no route module, and no module joins a circle of imports.**
Modules that all reach each other cannot be read, tested or moved apart, and each new one that joins makes the next change larger.
An import inside a function hides a circle from Python and does not remove it, so it counts like any other.
[`scripts/import_gate.py`](../../../scripts/import_gate.py) refuses both, and [`scripts/tests/test_import_gate.py`](../../../scripts/tests/test_import_gate.py) proves it.

## The kinds of module

- **A route module** answers requests: every module in `back-end/api/` but the shared ones named below, and, outside it, `connected_apps.routes`, which holds the connected apps' sign-in and connector routes.
- **A shared module** is any other module that some module imports.
  Its place decides, not what it does: a module outside `back-end/api/` that `app.py` calls to answer a request, such as `public_map` or `approval_links`, is a shared module.
- **An entry point** is a module outside those routes that nothing imports: `app.py`, a script run by hand, a migration.
  It may import anything.
  Once something imports it, it is a shared module, and its old imports are held to the rule too.
  Each old import of a route module is then refused, and the line printed names that import, not the one the change added.
- **A circle** is two or more modules that all reach each other by imports, directly or through other modules.

These modules in `back-end/api/` are shared, sorted by name:

- `api.applications` holds the applications' storage;
- `api.market_actions` holds the table of a market's actions and who may do each;
- `api.permissions` holds the reading of a person's role on a market.

A module in `back-end/api/` may be named as shared when it answers no request and holds what other modules need, such as storage or a table.
Naming one is a change to `SHARED_MODULES_IN_API` in the script, which a reviewer reads, and never a way past a refusal.

## What counts

- Every Python file under `back-end/` is read but its tests and what git ignores, a new file before it is added to git included.
- An import counts wherever it stands: at the top of the file, or inside a function, a class, a `try` or an `if`.
- An import under `if TYPE_CHECKING:` does not count, since it never runs; its `else` does.
- An import between two modules of the same circle is not refused as a circle, since neither joins it; one from a shared module into a route module still is refused.
- Two circles that become one are refused, as a module that joins is.

The script does not see everything:

- A module imported by a computed name or through `importlib` is not seen.
- A route module outside `back-end/api/` is known only by its name in `ROUTE_MODULES_OUTSIDE_API`, a list a person keeps: a new one is taken for a shared module until it is added.
- Importing a module of a package also runs the package's `__init__.py`, which is not counted.
  Every one in the back end is empty; one that gains imports could close a circle that nothing reports.

## What to do instead of a refused import

- **Pass the value as an argument.**
  For example, `authorize(user_id, login_id)`, called by a route that has the account, in place of `authorize(user_id)` and an import of `api.users` to look the `login_id` up.
- **Move what both need into a module that imports nothing that leads back into the circle.**
  For example, a function that writes a date as text, used by two modules of the circle, stands in a module of its own that imports nothing from the back end.
- **Put a module that answers requests in `back-end/api/`.**
  For example, a new page's `back-end/api/<page>.py` may import `api.users`, where `back-end/<page>.py` may not; it may still not join a circle.
- **Let the caller do the second step itself.**
  For example, a route that saves a change calls the module that saves it and then `history`, so that the saving module need not import `history`.

## Splitting a module that is in a circle

The new part of a split stays out of the circle only in one of two cases:

- it imports nothing that leads back into the circle;
- nothing in the circle imports it, directly or through another module.

One half importing the other is not enough: a new part that imports the circle, and that the old half still imports, is refused as a module that joins.

## The imports set aside

These are left out when circles are looked for, sorted by name:

- `datatypes` to `api.applications`;
- `market_documents` to `api.attendance`;
- `market_documents` to `public_map`.

Each is an import inside a function by which a module that many others use reaches back up.
Counted, they would put `datatypes` and `market_documents` in the circle, and every new user of the shared types that the circle imports would be refused.
They are set aside from circles alone: one into a route module still counts as that.
No other can be added, by hand or by `--update`.

## The list of what is allowed

[`back-end/import-gate-baseline.json`](../../../back-end/import-gate-baseline.json) holds the imports and circles that stood before the rule, and the imports set aside.
It only shrinks, and only `python3 scripts/import_gate.py --update` writes it, never a hand edit.

- What is allowed is read from the list where the branch left `origin/dev`, so a line a branch adds allows nothing.
- An import on the list that is gone fails the check until `--update` drops it, in the same change; `--update` writes nothing while anything is refused.
- A renamed module keeps its place, unless the same pull request rewrites most of it: git then sees a new file, and its imports are refused.
  Rename it first, in a pull request of its own, and rewrite it in a later one.
  A commit of its own does not help, since the check compares the whole branch.
  Rename with `git mv`, or `git add` both names, before running the script, then run `--update` to write the new name.
- A revert of a change that shortened the list is refused, since it brings back what is no longer allowed: remove the import in the revert.

## What runs the check

- `python3 scripts/import_gate.py` runs it by hand, and prints by file and line each refused import into a route module, and for each refused circle the shortest way from what joined it into the listed circle and back, or round a circle that is wholly new, allowed imports included.
  It needs `origin/dev`: when it cannot say where the branch left it, run `git fetch origin dev`.
- CI's required `knowledge-graph` job runs it on the repository through `scripts/tests/test_import_gate.py`, as [CI and the gate](../testing/ci-and-the-gate.md) says.
