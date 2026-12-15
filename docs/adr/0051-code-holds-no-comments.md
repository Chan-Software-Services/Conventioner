---
layer: implementation
kind: adr
describes:
  - comment-check.toml
  - scripts/tests/test_comment_check.py
verified: 2026-12-15
sources:
  - T835
status: accepted
---

# Code holds no comments, held by a pinned checker and a baseline that only goes down

The nodes it constrains: [code holds no comments](../implementation/conventions/code-holds-no-comments.md) and [CI and the gate](../implementation/testing/ci-and-the-gate.md).
Its parts are [`comment-check.toml`](../../comment-check.toml) and [its acceptance tests](../../scripts/tests/test_comment_check.py).

## Context

On 2026-12-15 Conventioner's Python, TypeScript, Vue, JavaScript and CSS held about 59,500 comment lines in 1,642 of its files.
A comment repeats the code, goes stale without failing anything, lets a hack stand so that it spreads, or records a decision where only a reader of that one line meets it.
Agents write most of the code, and each session added comments; no review could hold the line by reading.
Twenty-two thousand comments cannot leave in one change, and a rule that only new code obeys leaves the old comments as the example new code copies.

## Decision

**Code holds no comments, docstrings and tests included.**
What a comment would say goes into a name, a type, a test, a named constant, an ADR when it clears this folder's bar, or a section of the knowledge-graph node that describes the code; a hack becomes a team queue item, never a comment or a GitHub issue.
The only comments allowed are the checker's fixed allowlist: lint and type directives, shebangs, encoding lines, license headers and generated-file markers, never one allowed by judgment.

**`comment-check`, agent-team's checker, judges it, at a release pinned by version and SHA-256.**
CI's required `knowledge-graph` job downloads the pinned release and runs `comment-check check`, against the base on a pull request or a trial commit, and the gate's lint step runs the machine's copy; a change to the checker's binary reaches Conventioner only as a raised pin, so a pull request cannot weaken the binary that judges it.
`comment-check.toml`'s `include` and its lack of an `exclude` are held by `test_comment_check.py`, which a pull request can change with them, so a change to either is read in review.

**`comment-check-baseline.json` holds each file's comment lines, and only goes down.**
A file above its line, or a new file with any comment, fails; a file below it fails until the baseline is lowered by `comment-check baseline`, never by hand; a baseline raised since the base fails.
Cleanup pull requests, one directory at a time, take the old comments out and lower it, until only the comments a program reads remain, each named in the convention node.

## Consequences

- Every pull request that deletes a comment lowers the baseline in the same change, and one that adds a comment fails in the gate and in CI.
- A decision that used to sit beside its line sits in the graph, where `knowledge_graph.py drift` ties it to the code it describes.
- Shell scripts, workflows and config files are outside the check until the checker reads them; the shell scripts come in once it does.
- `DESIGN.md`'s token notes stay as CSS comments while its generator reads them.
- Raising the pin is a pull request of its own, and the machines' copy can run ahead of CI's pin for a while, which the gate warns of.

## Considered and rejected

- **A comment tag that excuses a comment** (`# WHY:`, `// NOTE:`): every comment would grow the tag.
- **ESLint's and Ruff's own comment rules**: no rule in either bans every comment, docstrings and Vue templates included, and a baseline per file needs one counter across languages.
- **Building the checker from source in CI**: agent-team's ADR 0024; the change would judge itself.
- **Deleting every comment in one change**: about 22,000 judgments, unreviewable in one pull request.
