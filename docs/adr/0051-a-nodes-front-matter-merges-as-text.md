---
layer: implementation
kind: adr
describes:
  - scripts/knowledge_graph.py#check_schema
  - scripts/knowledge_graph.py#drift
  - scripts/knowledge_graph.py#stale
status: accepted
---

# A node's front matter merges as text: no task ids, no `verified`, `describes` sorted

The contract it changes: [the knowledge graph](../README.md#adding-a-node), checked by [`scripts/knowledge_graph.py`](../../scripts/knowledge_graph.py).

## Context

Every pull request into `dev` merges through GitHub's merge queue, which merges files as plain text and runs no custom merge driver.
A node's front matter was written by almost every task: its id appended to the end of `sources`, a path often appended to the end of `describes`, and the one `verified:` line set to its own day.
Git conflicts when two branches change the same line or adjacent lines, so two pull requests touching one node conflicted there, and the queue dropped the second until it was caught up by hand.
A merge driver, `kg-node`, merged those lines as sets in a checkout where it was registered, so a merge clean on a machine was a conflict on GitHub.
A replay of the 234 catch-up merges from 2026-11-15 to 2026-12-15 as plain text merges found 76 with a front-matter conflict, 38 with no other conflict.
Without task ids, 52 conflicted; with `describes` sorted too, 26; with no `verified` line too, 3, none alone.

## Decision

**A node's front matter holds no task id appended at one shared spot, and no line every task rewrites.**
`sources` lists provenance git does not hold (stories, Wayfinder tickets, bugs, decisions), never a task id: git and the pull request name the task.
`verified` is not a key: a node's day is its newest commit, and a node read against changed code and found true without an edit is named in a commit trailer, `Verified: <path>`, which `drift` and `stale` read from history.
`describes` is sorted, so two tasks adding paths insert at their own places.
The checker refuses each old shape, and no merge driver runs anywhere: a doc merges as text on every machine, in the gate and in the queue.
Daniel chose the trailer over keeping `verified` (T844, Q1).

## Consequences

- Two pull requests that touch one node merge unless they change the same or adjacent body lines, insert into the same gap of `describes`, or both add a source at the end of `sources`.
- A node's last verification is read from git (`stale`, or `git log`), not from the file.
- A trailer is part of the commit message: a history rewrite that drops it brings the drift warning back, and the required check fails rather than passes.
- Rejected: keeping the driver for local merges, since it is what made a local merge disagree with the queue's.
- Rejected: keeping `verified` bumped only on a read with no edit, which left two pull requests verifying one node on different days in conflict (9 front-matter conflicts in the month's replay, 4 alone).
