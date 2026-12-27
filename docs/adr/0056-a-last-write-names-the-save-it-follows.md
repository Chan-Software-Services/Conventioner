---
layer: implementation
kind: adr
describes:
  - back-end/api/floorplans_save.py#_stands_where_the_save_read_it
  - front-end/src/components/layout/layoutSave.ts#SaveIds
status: accepted
---

# A last write names the save it follows

It constrains [the floorplan placement module](../implementation/modules/floorplan-placement.md), and loosens the layout's own revision check, made before the write that [ADR 0024](0024-a-market-write-holds-what-it-read.md) governs.

## Context

A layout's save names the revision it read, and the server refuses it when the layout has moved on.
A tab that closes while its save is out sends one last write, and cannot know what becomes of the save before it.
The last write used to guess: it named one revision past the one the page read, the one its own save would leave.
The guess was wrong whenever that save was refused.
When another person's save had landed first, the guessed revision was theirs, so the last write went over their layout and nobody was told.
When the save was refused for another reason, the layout had not moved, so the last write named a revision that never came and a good edit was lost.
The page alone cannot tell the two apart, since a revision says how many saves there were and never whose.

## Decision

**A save carries an id the page makes, and a last write names the revision it read and the id of the save it follows.**

- The page makes each id as it sends the save ([`useLayoutEditor.ts`](../../front-end/src/components/layout/useLayoutEditor.ts)), and [`layoutSave.ts`](../../front-end/src/components/layout/layoutSave.ts) puts it in the request.
- The server ([`floorplans_save.py`](../../back-end/api/floorplans_save.py)) stores the id on the layout, and each save replaces it with its own, or with none.
- A save is taken at the revision it names, or exactly one revision later when it names a followed save and the stored id is that save's.
- Only the save that made a revision sets the id, so an id that matches one revision on says that nobody else saved between.
- A missing id is a plain check of the revision, so a page or a stored layout from before the ids is judged as it was.
- The id is a mark for the save route alone, and no read serves it.

## Consequences

- With another person's save landed first, that save stands and the closing tab loses its own unsaved edits, those of the save that was out included.
- A last write whose save was refused with the layout unmoved names the revision that still stands, and is judged like any other save.
- A last write that arrives before the save it follows lands at the revision read, and that save is then refused.
- Any new writer that moves a layout's revision must write its own id or none, never keep the one it found.
- During a release, a new page on an older server is held to the revision it read, so a last edit made behind its own save can be lost, and nothing is overwritten.

## Considered and rejected

- **Naming the revision read and nothing more**, as Market Setup's plan does: safe, but a last edit is then lost whenever the save before it landed, the usual case.
- **Waiting for the save's answer before the last write**: a page that is going cannot wait.
- **Sending the last write over whatever stands**: the overwrite this decision ends.
