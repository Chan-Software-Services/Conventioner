---
layer: implementation
kind: convention
describes:
  - comment-check.toml
  - scripts/tests/test_comment_check.py
---

# Code holds no comments

**Code holds no comments, docstrings and tests included, and CI and the gate fail a file that holds more than its line in `comment-check-baseline.json`.**
A comment repeats the code, goes stale without failing anything, lets a hack stand so that it spreads, or records a decision where only a reader of that one line meets it.
[ADR 0055](../../adr/0055-code-holds-no-comments.md) records why, and what was rejected.
The check is agent-team's `comment-check`, held to Conventioner's code by [`comment-check.toml`](../../../comment-check.toml) and proved by [`scripts/tests/test_comment_check.py`](../../../scripts/tests/test_comment_check.py).

## What counts

- The checker reads Python, TypeScript, Vue, JavaScript and CSS (and `.pyi`, `.mts`, `.cts`, `.tsx`, `.mjs`, `.cjs`, `.jsx` and `.rs`), under `back-end/`, `front-end/`, `scripts/`, `docs/`, `.github/` and `.githooks/`, tests and E2E specs included.
  Nothing is excluded: a file the checker reads that lands outside the `include` fails the coverage test in `test_comment_check.py`, so a new top-level directory cannot escape unseen.
  That test and `comment-check.toml` are files a pull request can change together, so a change to the `include` or an added `exclude` is read in review.
- A line comment, a block comment, a Vue template's `<!-- -->` and a Python docstring (the first statement of a module, class or function) each count by its lines.
- Shell scripts, workflows, compose files, Dockerfiles, requirement inputs and Markdown are outside the check; the shell scripts come in once the checker reads shell.

## What is allowed

The checker's fixed allowlist, and nothing allowed by judgment:

- lint and type directives (`# noqa: E501`, `# type: ignore[attr-defined]`, `# pragma: no cover`, `// eslint-disable-next-line`, `// @ts-expect-error`, `/* stylelint-disable-next-line */`, `<!-- prettier-ignore -->`, and a template's `<!-- eslint-disable-next-line -->`, `<!-- eslint-disable -->` and `<!-- eslint-enable -->`);
- bundler and test-runner pragmas (`/* @vite-ignore */`, `// @vitest-environment happy-dom`);
- shebangs and encoding lines;
- a license header that opens the file and holds `SPDX-License-Identifier:` or starts with `Copyright`, and generated-file markers.

## The baseline, and how to lower it

`comment-check-baseline.json` holds each file's comment lines.
It only goes down, and only `comment-check baseline` writes it, never a hand edit.

- A file above its line fails `comment-check check`, naming the file; a new file with any comment fails, a module docstring among them.
- A file below its line fails until the baseline is lowered: run `comment-check baseline --base origin/dev` in the same change as the deletion.
- A baseline raised since the base fails `comment-check check --base origin/dev`.
- When a merge of `origin/dev` conflicts in the JSON, take `dev`'s side of the file and run `comment-check baseline --base origin/dev`, which writes the branch's own counts below `dev`'s bounds.
  A `Behind` line from `check` means merge `origin/dev`, and asks no deletion.

## Where each kind of comment goes

| Kind                                                                                                                           | Where its knowledge goes                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tautology (it repeats the code)                                                                                                | Nowhere: deleted.                                                                                                                                                                                      |
| Stale (the code moved on)                                                                                                      | Nowhere: deleted, and a docs node that still repeats the claim is corrected.                                                                                                                           |
| Excuse (a hack, a `TODO`)                                                                                                      | A team queue item saying what it takes to fix, never a GitHub issue and never a comment.                                                                                                               |
| Decision record naming a constant's source                                                                                     | The constant's name, or the bare value becomes a named constant.                                                                                                                                       |
| Decision record that clears [the ADR bar](../../adr/README.md) (hard to reverse, surprising without context, a real trade-off) | A new ADR, or a new `describes` entry on one that already records it.                                                                                                                                  |
| Any other decision record                                                                                                      | A section of the knowledge-graph node whose `describes` names the file or symbol; where none does, the closest owner's node gains the `describes` entry, and a new node only where none owns the area. |
| A comment a program reads                                                                                                      | Left, unless it can become a named constant with the same output.                                                                                                                                      |

A docstring a script prints as its help becomes a literal of the help text, passed where `__doc__` was.
A Python function, method or class whose body was only its docstring keeps a valid body: `...` for a protocol, an abstract method or a stub, `pass` otherwise.

## What runs the check

- CI's required `knowledge-graph` job installs the pinned release of `comment-check` by its SHA-256 and runs `comment-check check`, with `--base <base>` on a pull request or a trial commit, as [CI and the gate](../testing/ci-and-the-gate.md) says.
- The gate's lint step, `scripts/nm-lint.sh`, runs the machine's copy of `comment-check check --base origin/dev` on every run, as [the no-mistakes gate](../testing/ci-and-the-gate.md#the-no-mistakes-gate) says.
- `scripts/tests/test_comment_check.py` runs the binary on a temporary repository holding this config, and fails, never skips, when `comment-check` is not on `PATH`.
  It also runs the `knowledge-graph` job's baseline step, read from the workflow, on a pull request's trial merge, a trial commit and a push.

## What the baseline still holds

The old comments are gone.
What the baseline still holds is in three files, each comment there because a program reads it or a licence asks for it.

- `front-end/src/assets/base.css` (70 lines) keeps its same-line token notes, which `front-end/scripts/design-md.ts` reads as the notes of `DESIGN.md`'s tokens ([ADR 0048](../../adr/0048-the-design-contract-is-generated-from-the-css.md)).
  A change that has the generator compute or read them from data would remove them; until then they stay.
- `front-end/src/components/icons/IconCheck.vue` and `front-end/src/components/icons/IconKeyboard.vue` (5 lines each) keep the `/*! @license lucide-static ... */` banner that opens each one's script, which the checker counts since it holds neither `SPDX-License-Identifier:` nor opens with `Copyright`: [ADR 0015](../../adr/0015-the-app-owns-its-components.md) keeps them as the ISC notice, and the build keeps them in the bundle.

A comment that cannot leave is added here with its reason.
