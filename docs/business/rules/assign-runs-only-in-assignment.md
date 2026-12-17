---
layer: business
kind: rule
describes:
  - back-end/api/placements.py#assign_phase_refusal
  - back-end/api/placements.py#assign_refusal
  - back-end/assignment/lifecycle.py#store
sources:
  - wayfinding/readable-journey/01
  - E10/F03/S02
  - E36/F04/S02
---

# Assign runs only in assignment

The assignment runs in the `assignment` phase and nowhere else; anywhere else the run is refused with a 409 whose words name what the organizer can do from where they are.
Inside `assignment` it may be run again, until results are published, up to 50 times a day for one organization.

**Serves:** [Every approved vendor gets a table by the market's rules](../intents/every-approved-vendor-gets-a-table-by-the-markets-rules.md), [The market's phase says what to do next](../intents/the-markets-phase-says-what-to-do-next.md) and [Results go out once, and settle the allocation](../intents/results-go-out-once-and-settle-the-allocation.md).

## Why

Before `assignment` the review is not finished, so a run would place vendors who may yet be rejected.
After it the answer is settled and vendors have been told, so a run could move someone who already knows their seat; a single placement is changed by hand on the Assignments page instead.
Inside `assignment` an organizer who changes the plan or approves a late application needs a fresh answer, and there is nothing yet to protect.

**It says only where Assign may run.**
It deliberately does not repeat the rules around it: "review everyone first" is the entry invariant on `assignment` (`_ALL_REVIEWED` in `back-end/guards.py`), and "run it before publishing" is the one on `market_days` (`_ASSIGNMENT_COMPUTED`).
Repeating either would give the product two places to change when one of them moves.
Why Assign is an operation inside the phase rather than a move of its own is [ADR 0005](../../adr/0005-phase-is-the-only-lifecycle-state.md).

**It is the server's rule, not the button's**, because the endpoint is reachable directly and a hidden button is not a rule.

## Who may

An EDITOR, the bar every placement write sets; an archived market refuses anyone.

## The day's cap

An organization may run the solver at most 50 times in a UTC day, through `POST /markets/:id/assignment` or a `GET` by someone who may allocate tables, across all its markets; a Viewer's `GET` is not counted.
The 51st is refused 429 with `Retry-After` set to the seconds to the next 00:00 UTC, and the sentence "<organization> has run the assignment 50 times today, the most a day allows. It can run again in <wait>."
A run counts when it is asked, after the permission and phase checks and before anything that can fail, so a run that fails and a run that is itself refused count, and a refusal for the caller's role or the market's phase does not.
Two organizations count apart.
The cap is one of the [daily caps](../../implementation/modules/usage-limits.md#the-daily-caps) the usage limits keep.

## Where it is kept

- `assign_phase_refusal` in [`back-end/api/placements.py`](../../../back-end/api/placements.py) says the phase rule, and `assign_refusal` adds published results (E36/F04/S02), as [the assignment's lifecycle](../../implementation/modules/assignment-lifecycle.md) reads them, published or changed since; the market read serves it as `assignRefusalReason`, so the "Allocate tables" button says no first.
- The screens keep no copy of the rule (T316): Settings' Allocate tables, the empty result, its pin-before-run line and the tables drawn before a run each read the served `assignRefusalReason`, and Allocate tables waits for the market's read; the server is the enforcement.
- The run itself is [placements](../../implementation/modules/placements.md); its write (`store` in [`back-end/assignment/lifecycle.py`](../../../back-end/assignment/lifecycle.py)) holds the phase and `resultsPublished` as the run read them, so a run in flight when the market moved, or when results were published, stores nothing and answers the one "this market changed" 409.
- **A seed or a spec that wants an assignment walks the market to `assignment` first**: assigning from `draft` is a 409 (`front-end/e2e/helpers/seedAssignedMarket.ts`, [the E2E seeds](../../implementation/testing/e2e-seeds.md#reaching-a-stored-assignment)).
