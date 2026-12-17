# The knowledge graph

Conventioner's durable knowledge is a graph of Markdown files in this repository.
A file is a **node** when it carries a small YAML frontmatter saying its layer, its kind, the code it describes and where its content came from; a node's day is git's, not a line of the file.
Nodes link each other with plain relative Markdown links, so GitHub, an agent reading the file and Obsidian all follow the same edges.
The **business** layer says what the product does and why; the **implementation** layer says how the code does it; every link across the two layers is answered by a link back, so from a line of code you can climb to the rule it keeps, and from a rule you can reach the code that keeps it.
A **hub** is a file with no frontmatter that lists nodes: this file, [`CONTEXT.md`](../CONTEXT.md), [`USER_FLOWS.md`](USER_FLOWS.md) and the `README.md` of each graph folder.
[`scripts/knowledge_graph.py`](../scripts/knowledge_graph.py) checks the graph in CI: this file states its contract and the script enforces it.
One parser reads the tracked files, their frontmatter, links, headings and the symbols nodes describe, and each command reads what it built; the script uses the standard library only, on Python 3.11 or later.

## Layers and kinds

| Layer          | Kind         | A node of this kind says                                                                                  |
| -------------- | ------------ | --------------------------------------------------------------------------------------------------------- |
| business       | `concept`    | A hub for one glossary term: the rules, flows and modules about it. Its definition stays in `CONTEXT.md`. |
| business       | `flow`       | What a person does on a screen or across screens, step by step, and what they see.                        |
| business       | `rule`       | One product rule: what the product does or refuses, who may, and why.                                     |
| business       | `intent`     | An enduring outcome the product commits to, with its why.                                                 |
| implementation | `module`     | How one module or cohesive set of files works, and its sharp edges.                                       |
| implementation | `data`       | One stored shape: the collection, its keys, indexes and migrations.                                       |
| implementation | `convention` | A rule for all code that no one module owns.                                                              |
| implementation | `adr`        | One architecture decision that is hard to reverse, surprising without context, and a real trade-off.      |
| implementation | `runbook`    | How to do an operational task.                                                                            |
| implementation | `testing`    | How a part of the product is tested, and the test-only sharp edges.                                       |
| implementation | `record`     | A dated report, frozen when written.                                                                      |

## Where everything lives

| Holds                                    | Hub or node                                                                                           |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Concepts, one per glossary term          | [business/concepts/](business/concepts/README.md)                                                     |
| Flows                                    | [business/flows/](business/flows/README.md), indexed with the paths in [USER_FLOWS.md](USER_FLOWS.md) |
| Rules                                    | [business/rules/](business/rules/README.md)                                                           |
| Intents                                  | [business/intents/](business/intents/README.md)                                                       |
| Modules                                  | [implementation/modules/](implementation/modules/README.md)                                           |
| Data                                     | [implementation/data/](implementation/data/README.md)                                                 |
| Conventions                              | [implementation/conventions/](implementation/conventions/README.md)                                   |
| Testing                                  | [implementation/testing/](implementation/testing/README.md)                                           |
| Architecture decisions                   | [adr/](adr/README.md)                                                                                 |
| Records                                  | [records/](records/README.md)                                                                         |
| The glossary                             | [CONTEXT.md](../CONTEXT.md)                                                                           |
| The stack and the implementation folders | [TECH_STACK.md](TECH_STACK.md)                                                                        |
| Running it on your machine               | [STARTUP.md](STARTUP.md)                                                                              |
| Shipping, hotfixes, rolling back         | [RELEASING.md](RELEASING.md)                                                                          |
| Running production                       | [OPERATIONS.md](OPERATIONS.md)                                                                        |
| Rebuilding production from nothing       | [VERCEL_DEPLOYMENT.md](VERCEL_DEPLOYMENT.md)                                                          |
| Worktrees and their stacks               | [scripts/README-treehouse.md](../scripts/README-treehouse.md)                                         |
| Running the tests                        | [TESTING.md](TESTING.md)                                                                              |
| The Google Form test corpus              | [back-end/tests/test_data/README.md](../back-end/tests/test_data/README.md)                           |
| What the product looks like              | [DESIGN.md](../DESIGN.md), then [design-system.md](design-system.md)                                  |

The runbooks, `TESTING.md`, `TECH_STACK.md`, `design-system.md` and the corpus README stay where they are, because code and scripts cite them by path; they are nodes outside the graph folders, and declare their layer.
The root `DESIGN.md` is neither a node nor a hub: its front matter is the design format's tokens, written by its generator ([the design contract](design-system.md#the-contract-agents-read-designmd)), so the checker never reads it as a node's and checks only the file's links.

## Adding a node

1. Put it in the folder of its kind, named in kebab-case (`the-setup-settles-on-leaving-draft.md`); an ADR is `NNNN-kebab-title.md`, numbered from [adr/](adr/README.md).
2. Open it with the frontmatter, these keys in this order and nothing else:

   ```yaml
   ---
   layer: business # business | implementation
   kind: rule # concept flow rule intent | module data convention adr runbook testing record
   describes: # tracked file, tracked directory ending in /, or file#symbol; sorted
     - back-end/api/markets.py#setup_lock_reason
     - back-end/guards.py
   sources: # provenance strings, never links, never a task id
     - wayfinding/the-order-of-the-work/03
     - E31/F01
   status: accepted # adr only: proposed | accepted | superseded by NNNN
   ---
   ```

   | Kind                              | Layer          | `describes` | `status`  |
   | --------------------------------- | -------------- | ----------- | --------- |
   | concept, intent                   | business       | forbidden   | forbidden |
   | flow, rule                        | business       | optional    | forbidden |
   | module, data, convention, testing | implementation | required    | forbidden |
   | runbook                           | implementation | optional    | forbidden |
   | adr                               | implementation | optional    | required  |
   | record                            | implementation | forbidden   | forbidden |

   A source is one of these kinds, and a node with none has no `sources` key; the checker refuses any other, and a task id (`T` and digits) too:

   | Source                                              | Names                                                                                                                                                                                                                                                                                                                                                                      |
   | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `E07`, `E26/F08`, `E34/F01/S01`                     | an epic, a feature or a story of the backlog                                                                                                                                                                                                                                                                                                                               |
   | `wayfinding/<effort>/03`, `wayfinding/<effort>/map` | a Wayfinder ticket, or its map                                                                                                                                                                                                                                                                                                                                             |
   | `brain-dump/2026-10-19`, `brain-dump/2026-10-19#22` | a brain dump, or one item of it                                                                                                                                                                                                                                                                                                                                            |
   | `qc/2026-09-21`                                     | the manual quality check of that day                                                                                                                                                                                                                                                                                                                                       |
   | `bug/37`                                            | a bug in [the bug ledger](records/MVP_BUGS.md)                                                                                                                                                                                                                                                                                                                             |
   | `known-gap/3`                                       | a known gap of the MVP: the story of epic `E37` that names it when the gap was carried, otherwise item `n` of `docs/MVP_KNOWN_GAPS.md` at the source sha (gap 3 was not carried, so it is [this item](https://github.com/Chan-Software-Services/Conventioner/blob/4aa7e30429768dbe09bc8037abd115486f6fd7fb/docs/MVP_KNOWN_GAPS.md#3-attendance-cannot-say-who-is-missing)) |
   | `decision/2026-10-20`                               | Daniel's ruling of that day, kept as a record (`records/DECISION_2026-10-20.md`)                                                                                                                                                                                                                                                                                           |

   Keep `describes` narrow: a file many areas share is described by `#symbol`, and a directory only by a node that owns all of it.
   Keep the entries sorted, each compared as written (a `#symbol` suffix included), so a path you add goes at its own place, not at the end, and `check` names the first entry out of order.

3. The first line after the frontmatter is the `# Title`, one sentence per physical line, in the present tense: a node holds current truth, and history is git's.
4. Link every file in `describes` from the body, with a relative link.
   Work-item ids are never links: they go in `sources`, or inline in backticks, and resolve in the team home as [the tracker contract](agents/issue-tracker.md#resolving-provenance) says.
5. When the node links a node in the other layer, add the link back in that node too; links within one layer may be one-way.
6. Add a line to the folder's `README.md`, `- [Title](file.md) - one line`, kept sorted by file name.
7. Run `python3 scripts/knowledge_graph.py check`.

## The checks

| Command                                                                           | Does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `python3 scripts/knowledge_graph.py check`                                        | The frontmatter (no `verified`, no task id in `sources`, `describes` sorted), every link and `#fragment`, the folder rules, that every node and hub is reachable from `README.md` or `AGENTS.md`, that every cross-layer link is answered, and that each flow's "Covered by" is a list, one test a line, sorted by file name ([a flow's "Covered by"](implementation/conventions/two-features-never-share-a-line.md#a-flows-covered-by)). Exits 1 on any error; CI runs it in `knowledge-graph`, a required check, on every pull request, trial commit and push to `main`, and a push to `dev` [the queue did not test](implementation/testing/ci-and-the-gate.md#which-suite-a-run-runs). |
| `python3 scripts/knowledge_graph.py drift --base origin/dev`                      | Warns for each node whose described code changed while the node did not, unless a commit of the branch names the node in a `Verified:` trailer or the node's day is on or after the day of that change; it fails on a trailer that names no node. CI runs it on every pull request as the last step of `knowledge-graph`, a required check, so a warning fails the pull request.                                                                                                                                                                                                                                                                                                           |
| `python3 scripts/knowledge_graph.py trailers (--message-file FILE \| --base REF)` | Fails on a `Verified:` trailer that names no node, and prints the node that describes the file it names, says to leave the trailer out when the file is tracked and no node describes it, or to correct the path to the node's when no file tracks it; on `--base` it adds that the named commit's message must be reworded before the push, since a later commit naming the node does not clear it: the check the `commit-msg` hook runs on a message and the gate's lint step runs on each commit since the merge base with `origin/dev`; `drift` refuses the same trailers in CI, with the same line for each, but without the closing request to reword.                               |
| `python3 scripts/knowledge_graph.py records [path...]`                            | The nodes whose `describes` cover each path, or each file changed since `origin/dev`; by the matcher `drift` uses; a directory git tracks files in is answered with a request for a file in it; it exits 0 whether or not it finds a node.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `python3 scripts/knowledge_graph.py stale`                                        | Nodes whose day is over 60 days ago and whose described files have changed since, with the day and the count of commits.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `python3 scripts/knowledge_graph.py ids`                                          | Work-item ids cited in the repo that no node's `sources` covers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

A heading's anchor is GitHub's: its rendered text, lowercased, punctuation dropped, spaces to `-`, with a link or an image taken to its text, inline HTML dropped and emphasis underscores dropped while a snake_case one stays; a heading inside a fenced code block is none, but code inside a real heading counts toward its anchor.

**A node's day** is the committer's own calendar day of the newest commit in the checkout's history that changes the node, or that names it in a `Verified:` trailer; a merge commit changes nothing, but its trailer counts.
It is git's, not a line of the file, so no task writes it and no two tasks collide on it.

**A drift warning** means a pull request changed code a node describes, and neither changed the node nor named it in a `Verified:` trailer on a commit of the branch, and the node's day is before the day of the pull request's newest commit to that file.
That day is the commit's committer date in the committer's own time zone, the same calendar day a node's day is read in, so a node changed today is not flagged for code changed today.
A rebased, cherry-picked or amended commit counts from the day it was rebased, picked or amended, not the day it was first written.
The day of a change to a file is the newest committer day among the branch's own commits that touch it, not a merge carrying them, and the committer date rather than the author's, because a rebase, cherry-pick or amend moves it to the day the change reached this code.
A merge commit never counts as a change to the code, so a branch merged without a rebase is dated by its own commits, not by the merge.

Answer a warning one of two ways: edit the node so it says what the code now does, or read the node against the change, find it still true, and name it in a trailer.
A trailer is a line `Verified: <the node's path>`, the path as tracked from the repository root, in the last paragraph of a commit message, one node a line and as many lines as nodes:

```text
docs: read the market store against the new keyed read

Verified: docs/implementation/modules/market-store.md
Verified: docs/business/rules/the-setup-settles-on-leaving-draft.md
```

Any commit of the branch may carry it, a merge commit that caught the branch up with `dev` included, and so may an empty one (`git commit --allow-empty`), which is how a Dependabot bump or any pull request with nothing to edit answers a warning.
Git's own trailer parser reads it, so a line elsewhere in the message does not count.
A trailer clears only the node it names, and one that names no node (a typo, a node since moved or deleted, or the code file the node describes) fails `drift` itself, with the commit's sha.
The path in a trailer is the doc node's own path, never the code file's: a commit that names a code file is refused by the `commit-msg` hook ([the git hooks](STARTUP.md#the-git-hooks)) and by the gate's lint step, with the node to name instead, because once it is pushed only a force-push cures it.
A history rewrite that drops the message brings the warning back, and the required check fails until a trailer or an edit is pushed again.
To find the nodes that describe a file, before changing it and again after, run `python3 scripts/knowledge_graph.py records path/to/file`.
It lists, for each path, every node whose `describes` names the file, a `file#symbol` of it, or a directory that owns it, by the matcher `drift` uses, and says so when no node does.
Given a directory that git tracks files in, it asks for a file in it, since a list for a directory would be partial.
With no path it reads the files changed since the branch left `origin/dev`, committed or not, untracked files included; `--base REF` names another base.
It finds only the nodes that describe the file: rules, ADRs and conventions that cite a file without describing it come from `git grep -l 'path/to/file' docs`, so run both and read each node either lists.

## Nodes merge as text

GitHub's merge queue merges files as plain text and runs no custom merge driver, so a node's front matter is laid out to merge as text with no help, on every machine, in the gate and in the queue.
Git conflicts when two branches change the same line or adjacent lines, so the front matter holds nothing two tasks both write on one line, and nothing a task appends next to a line another task changes:

- `sources` lists no task id: git and the pull request name the task, so no task appends its id to the end of the list.
- There is no `verified` line, which every task rewrote: a node's day is git's.
- `describes` is sorted, so two tasks that each add a path insert at their own places, not both at the end.

Two branches inserting different paths into the same gap of one `describes` still conflict, a true conflict of two edits to one spot, which git marks as it marks any other.
[`scripts/tests/test_nodes_merge_as_text.py`](../scripts/tests/test_nodes_merge_as_text.py) merges two branches that each change every node, as the queue does and with no driver, and fails on any conflict.
One branch inserts a `describes` entry after the list's first entry (before it, when it is the only one) and edits the title, the other inserts one after the last entry and appends a line to the body, and each sets a `verified` line where a node has one.
So `test_nodes_merge_as_text.py` fails when a `verified` line is brought back, when a node's layout puts those edits next to each other, or when any `merge` attribute reaches a node (`test_no_merge_driver_applies_to_a_node`), and no more: a new line that tasks write but the test does not is not caught.
The body is merged as text too, so a list or table that features grow is laid out one feature's row to its own lines: [two features never share a line](implementation/conventions/two-features-never-share-a-line.md).

## Reading it in Obsidian

The graph is ordinary Markdown, and Obsidian draws it.
Nothing of Obsidian is committed but the `.obsidian/` line in `.gitignore`.

- **Vault root:** the repository root of the primary checkout (`~/Documents/projects/personal/Conventioner`).
  It is the only folder that holds `CONTEXT.md`, `AGENTS.md`, `README.md` and `docs/` together, and the one against which links to code resolve.
- **Settings, Files and links:** turn "Use `[[Wikilinks]]`" off, and set "New link format" to "Relative path to file", so a note written in Obsidian links the way the graph does.
  Set "Excluded files" to `front-end/`, `back-end/`, `scripts/`, `CHANGELOG.md` and `docs/agents/`.
  That also hides the two nodes that live under `scripts/` and `back-end/`, which is acceptable: both are leaves.
- **Graph view:** turn "Existing files only" on, so links to `.py` and `.ts` files draw no ghost nodes, and add two colour groups, `path:docs/business` and `path:docs/implementation`, to show the two layers.

To check that the vault works:

1. Open the vault and apply the settings above.
2. Open a rule node and follow a relative link to a module node.
3. From a concept node, follow the link to its term in `CONTEXT.md`.
4. Confirm that `.scratch/`, `.lavish/` and `.git/` appear in neither the file explorer nor search.
5. Open the graph view, confirm one connected graph in two colours, and take a screenshot.

A step that fails is a finding about Obsidian, not about the graph: the links stay relative Markdown, because GitHub and agents follow them too.
