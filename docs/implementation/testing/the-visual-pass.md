---
layer: implementation
kind: testing
describes:
  - front-end/e2e/helpers/screens.ts
  - front-end/e2e/tiles/
  - front-end/scripts/tiles.ts
  - front-end/scripts/tilesPass.ts
---

# The visual pass

The visual pass is a look at every screen of the app, as a picture, against [`DESIGN.md`](../../../DESIGN.md).
The sweeps measure and the pass looks: it is for what no check measures, such as a few pixels' slip, two things that should match and do not, or a screen that reads wrong.
Fresh agents who know nothing of past faults judge the pictures, the pass's own agent gives each finding a second look, and Daniel gets a short list, worst first, each finding with its picture.
The judging and the second look are agent-team's procedure; this repository has the scripted half, which takes the pictures, splits them into batches, checks that each one was judged and cuts out a finding's picture.
The pass is not part of CI: the suite's Playwright config runs only `*.spec.ts` and `*.test.ts` files, and the capture's one file is named `theScreens.tiles.ts`.

## The commands

The pass starts no stack and does not run its fixture seed; `capture` adds the sweeps' stress seed to it.
It reads the one the E2E suite would, so bring that stack up and seed it first, as [for the suite](../../TESTING.md#quick-start-seed-fixture).
The stack's front end must be its dev server, which the compose file runs: a production build keeps no component file names, so `capture` refuses to run against it.
Run these from `front-end/`, in this order:

```sh
npm run tiles -- capture --out ../.scratch/visual-pass
npm run tiles -- batches --out ../.scratch/visual-pass
npm run tiles -- check --out ../.scratch/visual-pass
npm run tiles -- mark --out ../.scratch/visual-pass --tile 001-desktop-1 --box 100,100,200,100 --to ../.scratch/visual-pass-crops/001.png
```

The entry is [`scripts/tiles.ts`](../../../front-end/scripts/tiles.ts), run by Node.
What needs no browser (the arguments, the manifest's shape, the batches, the reply parser and the checks) is in [`scripts/tilesPass.ts`](../../../front-end/scripts/tilesPass.ts), so unit tests import it without running a command.

### `capture`

`capture --out <dir> [--only <regex>] [--windows <n>] [--scale <n>]` takes the pictures with the Playwright run in [`e2e/tiles/`](../../../front-end/e2e/tiles/).
It seeds the stress seed the sweeps use, once, and opens every state of `SCREENS` as they do.

- `--out` is made when missing.
  It is refused when it is not empty, so two runs never mix, and when it is inside a repository that does not ignore it.
- `--only` takes the states whose name matches.
- `--windows` is how far down a long page the pictures go, 3 windows unless given.
- `--scale`, from 0.5 to 3, replaces the drawing scale of both sizes, for a second look at a small detail.

It exits 0 when every state was pictured, 3 when one was missed, and 1 when it could not run: no stack, no seed or a bad argument.
A state that fails is tried once more in a fresh context, then listed in `missed`, and the run goes on.
A capture that is killed leaves no manifest, so `batches` and `check` refuse the folder, and once it holds a picture `capture` will not write into it again: delete it and capture again.

### `batches`

`batches --out <dir> [--size <n>]` writes `<dir>/batches.json`, lists of picture ids in run order, 40 to a list unless given, and prints one line for each.
A picture identical to an earlier one is in no batch.
It refuses a capture that pictured nothing and exits 1, so `check` has no empty list to pass.

### `check`

`check --out <dir>` reads each judge's reply from `<dir>/replies/<batch number>.md`.
A reply is one block for each finding, then a last line naming every picture the judge looked at, and nothing else:

```
### <id>
- What: <one sentence>
- Where: <the part of the picture>, box <x>,<y>,<width>,<height>
- Rule: <the rubric's sentence, or `looks wrong`>
- Severity: breaks | rough | small
- Sure: high | medium | low

Judged: <id>, <id>
```

It refuses a reply with a block that lacks a field, an unknown severity or sureness, a box outside its picture or an id from another batch, naming the batch and the line.
It names each batch with no reply and each picture that no `Judged:` line holds.
A picture identical to an earlier one is in no batch, so no reply is asked about it.
It writes the findings of the replies it accepted to `<dir>/findings.json`, worst first, each with its state, size and route, and exits 0 only when every picture was judged and every reply accepted, 3 when not, and 1 when it could not run, as with a folder that has no manifest or no `batches.json`.
So a run before any reply is written exits 3, never 0.

### `mark`

`mark --out <dir> --tile <id> --box <x>,<y>,<width>,<height> --to <file.png>` cuts a picture to the box with 80 pixels around it, at least 480 wide and high where the picture allows, and outlines the box in magenta, a colour the app does not have.
It refuses a box outside the picture, a `--to` that exists and a `--to` that git would pick up.

## The pictures

A picture is one window of one state at one size, named `<nnn>-<desktop|phone>-<window>.png`.
`nnn` is the visit's place in the run, so a name tells a judge nothing about the state.

| Size    | Window    | Drawn at | Picture  | Image tokens |
| ------- | --------- | -------- | -------- | ------------ |
| Desktop | 1920x1080 | 0.75     | 1440x810 | 1,508        |
| Phone   | 390x844   | 1        | 390x844  | 434          |

Desktop is drawn smaller because a picture at full scale costs 2,691 tokens.
1440x900, which some states have, is left out: the layout sweep already measures those states there.

The first window of each state is always taken, where the state left the page.
Nothing above it is pictured.
Lower windows are taken only when no dialog is shown and `main` is not inert, and not when an earlier state with that address, person, size and text in `main` opened at the top and took them, so that one page is not pictured twice.
Each is scrolled by the window's height less what stays pinned at its top, so nothing between two windows is hidden under the bar.

## The manifest

`capture` writes `<dir>/manifest.json`:

- `commit`, `dirty`, `startedAt`, `minutes`, `only`, `windows` and `scale`, the run.
- `tiles`: each picture's `id`, `state`, `who`, `route`, `size`, `window`, `width`, `height` and `sha256`, and `sameAs`, the id of an earlier identical picture.
- `missed`: each state that was not pictured, with its `size` and `error`.
- `below`: each state with more than its pictures show, and why: `page above` (the state left the page scrolled down), `long` (more under the last window), `dialog` (a page under an open dialog), `same as <id>` (its lower windows are that picture's page) or `scrolls inside` (a dialog or panel whose own content goes on past its edge).
  `windowsInAll` counts the windows from the first picture down, so it leaves out the page above.
- `unreachedRoutes`: each route of the app's router that no state matched, less those that only redirect and the development library's.
- `undrawnFiles`: each `.vue` file of the app that no state drew, less the development library's.

The routes and the drawn files are read from the running app, so neither is a list to keep.
A production build keeps no file names on its components, so `capture` refuses one.
A run with `--only` leaves both lists empty.

A route in `unreachedRoutes` is a screen nobody looks at: add a state that opens it.
A file in `undrawnFiles` may be a part shown only at some moment, such as a failed read or an undo line; the pass names these in its report.

## Adding a state

A state is one entry in a group of `SCREEN_GROUPS` in [`e2e/helpers/screens.ts`](../../../front-end/e2e/helpers/screens.ts), beside the state it is most like.
The sweeps walk the same list, so a new state is also theirs ([what keeps the design true](../../design-system.md#what-keeps-this-true)).
The groups run in the order a market does and are cut where the two take about as long.

A state's `open` keeps to these, so that one walk does not spoil the next:

- It writes nothing another state relies on without setting it first: each door-code and market-day state sets the big market's self check-in switch before it opens, and a link an approval state makes only adds a row to the approvals list.
  A question that would write, such as Archive, Delete organization, Sign out everywhere or an import's preview, is opened and never confirmed, and the layout editor's states save nothing.
  A state that needs what a confirm leaves behind plants it: the Questions tab as a Google Form's confirm lands on it has the file's name put into its history entry, since a confirm writes the seeded draft.
- It waits for what arrives last, not for what draws first.
  The Markets list is ready at its count, since "New market" draws before the list arrives, and on a stack holding thousands of markets a sweep measured "Loading markets…" and nothing else.
  The export dialog is ready at its cart's count, which arrives with the first preview, and Stats at several of its parts, since its headlines and its applications over time wait for the market as well as for the figures.
- The state of verifying an email address with none typed moves the pointer off the button it clicked, since it is about the error and not the hover.
- `openScreen` then waits for the network to go idle, the fonts and the transitions.
  A row can draw before its name arrives on a second request, and a sweep that measured it then would judge the box that follows as focus resizing it.
- `managing()` finds a market's card by searching `/markets`, since the first card is not always the market whose people the sweep must draw.
- It clears what an earlier size left in the page: the layout editor's stored view choices, or a page that walks several states keeps the shortcuts shown over the table the next one clicks, and the vendor page's kept application draft, leaving the tab's sign-in.
- It stays inside the sign-in limits (`sign_in_limits`), which count every open.
  The vendor page's email step uses a new address each time.
  The vendor page's market-day and record states answer the vendor's own read with seats instead of signing in and hold the page's clock at the instant the seats are dated from, so a run that passes midnight still finds a today card, and those on the big market set its self check-in switch in the database.
- The public map's address names the seed's first day, or a sweep seeded before midnight opens on the second, where the shared table seats nobody.
- `signIn` signs an organizer in over the API and writes `localStorage.user` too, which the router reads before any probe (`App.vue`).

## The pictures never go in git

The pictures, the replies and the crops stay out of the repository: `capture` and `mark` refuse a path that git would pick up.
They show only the seeded test data of a local stack, never production.

## What a full run costs

Two full runs on one machine took 38 minutes (2026-12-26) and 19 minutes (2026-12-27).
The later one wrote 437 pictures, 233 desktop and 204 phone, 9 of them identical to an earlier one, so there were 428 to judge, in 11 batches.
It missed no state, and listed 172 entries in `below`.
