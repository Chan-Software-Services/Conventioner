---
layer: business
kind: concept
---

# Placement and pin

**Assigned as** and **Table** are defined in [the glossary](../../../CONTEXT.md#assigning), under Assigning, beside Table code, Table type and Table choice; this node gathers what the graph says about a vendor's seat at a table, and the pin that holds one.

## Rules

- [A seat only for an applicant](../rules/a-seat-only-for-an-applicant.md): anyone with an application may be pinned, warned, and is held.
- [Adding a vendor who never applied](../rules/adding-a-vendor-who-never-applied.md): seated by hand.
- [Tier filters, section prefers](../rules/tier-filters-section-prefers.md): which tables a vendor may be placed at.
- [The half-table share](../rules/half-table-share.md): how many of a section's tables go to vendors on halves.
- [The setup settles on leaving draft](../rules/the-setup-settles-on-leaving-draft.md): the sections and their tables are fixed once the market leaves draft.
- [Verdicts settle on entering assignment](../rules/verdicts-settle-on-entering-assignment.md): once the review can no longer reopen (results published, or a Google Form market that went live before it could publish them), a seat placed or freed by hand is how a review's mistake is fixed.
- [Why a vendor was not placed](../rules/why-a-vendor-was-not-placed.md): a vendor's date is placed, placed against their answer, or not placed and why.

## Flows

- [Placing by hand](../flows/placing-by-hand.md): placing, moving, swapping and freeing a seat, pins, and a pin the plan no longer holds.
- [Read the result](../flows/assignment-and-result.md#j4-read-the-result): each table on each date, and who sits there.
- [Sections](../flows/planning.md#e4-sections) and [a location's layout](../flows/planning.md#e6-a-locations-layout): where the tables come from.
- [A vendor scans the door code and is checked in](../flows/market-day-door.md#k2-a-vendor-scans-the-door-code-and-is-checked-in).

## Implementation

- [Placements](../../implementation/modules/placements.md): the four doors, pins, the held seat, orphans, and `MarketTableRow`.
- [ADR 0002: A pin is a placement row](../../adr/0002-a-pin-is-a-placement-row.md).
- [The market's history](../../implementation/data/history.md): every placement, freed seat and swap.
- [A location's layout](../../implementation/modules/floorplan-placement.md): the tables themselves, placed over a location's floorplan; see [Layout](layout.md).
- [Attendance and the door](../../implementation/modules/attendance-and-door.md): a check-in needs a stored placement on that date.
