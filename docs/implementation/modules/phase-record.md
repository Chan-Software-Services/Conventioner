---
layer: implementation
kind: module
describes:
  - back-end/datatypes.py#PhaseEntry
  - back-end/phase_record.py
sources:
  - wayfinding/claims-and-room/06
  - E26/F06/S03
  - bug/8
---

# The phase record

[`back-end/phase_record.py`](../../../back-end/phase_record.py) owns `phaseHistory` on [the market document](../data/market-document.md): one entry for every phase a market entered, and the one answer to "how far did this market get" and "did it run".

## Its interface

| Name                                                                     | What it is                                                                                                       |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `PhaseEntry` ([`back-end/datatypes.py`](../../../back-end/datatypes.py)) | one entry, `{phase, enteredAt, by}`: the phase entered, when, and who moved it there                             |
| `phase_entry(phase, by)`                                                 | a new entry, dated now                                                                                           |
| `push_entries(document, to_phase, by)`                                   | the `$push` that records a move                                                                                  |
| `phases_reached(document, checked_in)`                                   | `PhasesReached`: the phases the market is known to have entered, and `complete`, whether that is the whole story |
| `PhasesReached.ran`                                                      | whether it reached `market_days`, the phase vendors check in in, on their vendor page                            |

`GET /markets/:id` serves the answer as `phasesReached` and `phaseRecordComplete`.

## Sharp edges

**The record is written in the update that moves the phase.**
`apply_phase_transition`, the one phase writer ([the guards](guards.md)), pushes the entry in the same atomic update that sets the phase, and `create_market` writes the dated `draft` entry every market starts with; whatever a create body carries is replaced.
For one release an entry still naming `applications_open`, `applications_closed` or `review` reads as `applications`, as the phase itself does, until [`migrate_to_one_stage.py`](../../../back-end/migrations/migrate_to_one_stage.py) renames it ([ADR 0016](../../adr/0016-one-stage-for-applications-and-review.md)).

**It is a log, not a "furthest phase" field** ([ADR 0012](../../adr/0012-a-market-remembers-every-phase-it-entered.md)), because the machine has a back edge (Reopen for editing) and because a log answers the next questions, when applications opened and who published, which a single field cannot.
That edge clears the form's published stamp, so a missing stamp does not show that applications were never opened.

**On the market document, not beside it.**
A market enters a handful of phases in its life, the rail reads them on every market screen, and the one market store already holds the document; a market's changes are many and most name a vendor, which is why [the market's history](../data/history.md) is its own collection.

**A market older than the record is read from what it can prove.**
A record whose first entry is not a dated `draft` began partway through the market's life: `push_entries` starts such a record with the phase the market was already in, undated, so it never passes for a whole one.
For such a market `phases_reached` adds what the market holds that proves more (a check-in proves it ran, a stored table allocation that its tables were allocated, a published form that it opened applications) and answers `complete: false`.
Only a complete record may say a market never reached a phase; [the phase rail](phase-rail.md) strikes nothing through without one.

**`checked_in` is a parameter**, so this module reads documents and nothing else: the check-in surface needs its answer, and could not import a module that imported it.

Every market starts with one `phase_history` entry, server-owned (E26/F06/S03).
`applications_stopped` belongs to the one stay in the stage it was made in (E38/F04/S02): Reopen for editing and then Open applications is opening applications, so a stop made before does not leave the form shut, and it is cleared on entering draft and on entering the stage from draft, in the update that moves the phase.
Back to review (T207) is the review again, not applying: a market whose vendors apply on its page enters the stage from Assignment with its form stopped, and Take applications again is the organizer's way to reopen it; a Google Form market has no form to stop and is left as it is.
Elsewhere it is left alone, since past the stage the phase closes the form whatever the flag says.

## Why

[The phase rail](phase-rail.md) states what became of an archived market from its furthest phase here; it once read evidence instead, and told a market that ran that no check-in page ever went on the air (bug 8).
[The door](attendance-and-door.md) keeps an archived market's vendor page as a record of its check-ins only if it ran, by the same answer (`ran`) ([an archived market that ran stays a record](../../business/rules/an-archived-market-that-ran-stays-a-record.md)), and deleting an organization says which of its archived markets ran by it too ([when an organization may be deleted](../../business/rules/when-an-organization-may-be-deleted.md)).
The Stats tab reads when applications opened and closed from it, the first entry into applications and the first into assignment after it (`market_stats.intake_window`), to bound its chart of applications over time ([the market's statistics](../../business/flows/stats.md#n2-see-who-applied)).

The glossary concept it serves: [Phase](../../business/concepts/phase.md).
