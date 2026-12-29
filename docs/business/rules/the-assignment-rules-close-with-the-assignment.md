---
layer: business
kind: rule
describes:
  - back-end/api/markets.py#assignment_rules_lock_reason
  - back-end/assignment/made_from.py#assignment_rules
  - front-end/e2e/the-assignment-rules-close.spec.ts
sources:
  - E22/F02
  - E22/F02/S01
  - E22/F02/S02
  - E36/F04/S02
---

# The assignment rules close with the assignment

The assignment rules (the priority, the maximum assignments per vendor and the half-table share) may change for exactly as long as the market can still reach `assignment`, and until results are published.
After that the plan write refuses a change to them, and restating them as stored is not a change.

**Serves:** [Every approved vendor gets a table by the market's rules](../intents/every-approved-vendor-gets-a-table-by-the-markets-rules.md) and [Results go out once, and settle the allocation](../intents/results-go-out-once-and-settle-the-allocation.md).

## Why

A rule only takes effect when tables are allocated, and they are allocated in `assignment` alone ([assign runs only in assignment](assign-runs-only-in-assignment.md)).
A rule changed after the market can no longer allocate tables would read as in force while deciding nothing; a single assignment is changed by hand on the Assignments page instead.
Publishing results settles the rules too, since tables are not allocated again once applicants have been told.

**Derived, never listed.**
Whether the market can still reach `assignment` is a walk of the transition table (`route_between` in `back-end/guards.py`), so a phase added or an edge moved decides it with no edit here.
Today that closes the rules in `offers`, `market_days` and `archived`; an archived market gives the archived reason instead.
The plan write's test lists those closed phases by hand (`SETTLED` in [`back-end/tests/test_the_plan_saves_only_the_plan.py`](../../../back-end/tests/test_the_plan_saves_only_the_plan.py)) rather than walking the table, so it states independently which phases they are.

**The plan saves as the organizer types, in every phase**, and always carries the rules it holds, which is why a restatement must pass: the comparison is of the rules alone (`assignment_rules`), not of the whole plan.

## Who may

Whoever the market's Assignment row lets in, an Editor and above unless its owner changed the row ([what each role may do](what-each-role-may-do.md)), while the rules are open.
A plan write that leaves the rules as they are asks only Market Setup's row, and a market with no plan yet holds the rules a new plan starts with, so its first plan changes no rule unless it sets one.

## Where it is kept

- `assignment_rules_lock_reason` in [`back-end/api/markets.py`](../../../back-end/api/markets.py), read by the plan write (`prepared_plan`) and served on the market as `assignmentRulesLockReason` for the rules page to mirror rather than decide the phases itself.
  Whether results are published it asks [the assignment's lifecycle](../../implementation/modules/assignment-lifecycle.md), so a seat changed by hand after results keeps the rules closed.
- The rules' comparable shape is `assignment_rules` in [`back-end/assignment/made_from.py`](../../../back-end/assignment/made_from.py), the same shape a run fingerprints ([what an assignment was made from](../../implementation/modules/made-from.md)).
- The rest of the plan settles earlier, on leaving draft, under its own lock (`setupLockReason`).
- The rules page says the reason once, above the rules, and draws no run button and no refusal of a run beneath it while they are closed: the refusal would only repeat it.
  [`the-assignment-rules-close.spec.ts`](../../../front-end/e2e/the-assignment-rules-close.spec.ts) holds that the reason shows and no refusal of a run does.
