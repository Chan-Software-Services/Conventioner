---
layer: implementation
kind: testing
describes:
  - front-end/e2e/helpers/keyScreens.ts
  - front-end/e2e/helpers/pictureChanged.ts
  - front-end/e2e/helpers/pictureDifference.ts
  - front-end/e2e/helpers/pinnedBrowser.ts
  - front-end/e2e/helpers/seedTheKeyScreens.ts
  - front-end/e2e/key-screens.spec.ts
  - front-end/e2e/pinned-browser.json
  - scripts/screenshots.sh
---

# The key screens' pictures

Ten key screens have a picture of each kept in git, and an end-to-end spec fails on any pixel that changes.
It catches what no other check measures: spacing, a corner, a shadow or a shift of colour that nobody planned.
The decision to keep them this way is [ADR 0057](../../adr/0057-the-key-screens-pictures-are-drawn-in-a-pinned-container.md).

## The parts

- [`key-screens.spec.ts`](../../../front-end/e2e/key-screens.spec.ts) has one test a screen: it opens the screen, takes a full-page picture at each size and compares it with the kept one in `key-screens.spec.ts-snapshots/`, beside it.
- [`keyScreens.ts`](../../../front-end/e2e/helpers/keyScreens.ts) is the list: each screen's name, its sizes and the test id that shows it is ready.
- [`seedTheKeyScreens.ts`](../../../front-end/e2e/helpers/seedTheKeyScreens.ts) makes the data the screens draw ([E2E seeds](e2e-seeds.md)).
- [`pinnedBrowser.ts`](../../../front-end/e2e/helpers/pinnedBrowser.ts) starts and removes the container whose browser draws them.
- [`pictureDifference.ts`](../../../front-end/e2e/helpers/pictureDifference.ts) compares two pictures and draws where they differ.
- [`pictureChanged.ts`](../../../front-end/e2e/helpers/pictureChanged.ts) words the failure, which the command reads back from its repeats.
- [`pinned-browser.json`](../../../front-end/e2e/pinned-browser.json) is the pin: the Playwright version the pictures were made with and the digest of its image.
- [`scripts/screenshots.sh`](../../../scripts/screenshots.sh) is the command that checks the pictures or makes them again.

The spec is one of the E2E suite, in the `chromium-serial` project: its container changes the host's network, so it is on [the serial list](e2e-patterns.md#specs-that-need-the-stack-to-themselves) and no other spec runs beside it in CI.
The [test map](the-test-map.md) selects it, a changed picture file selects it too, the shards deal it and the required `e2e` check holds it, so CI has no job of its own for it.

`theKeyScreensPictures.test.ts` holds the folder to the list, so a picture no screen names fails, and `pictureDifference.test.ts` holds the comparison and the failure's words, both in `front-end/src/__tests__/`.
`scripts/tests/test_screenshots.py` holds the command.

## The screens, and why each

Each is drawn at 1920 by 1080 and at 390 by 844, the whole page, save setup, which has no phone layout: 19 pictures, about 2 MB.

| Screen             | Why it is on the list                                                                                                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `primitives`       | the shared buttons, signs, menu rows, tabs, standard-height fields, standard chips, note and choice cards, and so much of `base.css` and `primitives.css`, which the [token gate](../../design-system.md) skips |
| `sign-in`          | the account card every account page uses, signed out                                                                                                                                                            |
| `markets`          | the list column, the finder and the cards                                                                                                                                                                       |
| `setup`            | the dark card headings, the calendar and the pricing grid                                                                                                                                                       |
| `applications`     | the market frame: its bar, phase line, next step, filters and rows in five statuses                                                                                                                             |
| `assignments`      | the second row of tabs, the result strip, the day headings and the table cards                                                                                                                                  |
| `payments`         | a sortable table that restacks on a phone, with owed and paid amounts                                                                                                                                           |
| `attendance`       | the door's toolbar, the count and the check-in cards                                                                                                                                                            |
| `market-page`      | what a vendor sees first, signed out                                                                                                                                                                            |
| `application-form` | the form's own questions in the narrow vendor column                                                                                                                                                            |

Vendors is left out: it repeats what Applications and Assignments draw.
Stats is left out: its chart runs to the server's current week, which the browser's fixed clock does not hold, so its picture would fail within a week.

## The container

The same page comes out different on an Arch machine and on CI's Ubuntu, by their fonts and font settings, and byte for byte the same in one container on both.
So the browser is the one in Playwright's own image, `mcr.microsoft.com/playwright:v<version>-noble@<digest>`, at the installed `@playwright/test`'s version.
The spec pulls the image only when the machine lacks it.
The container starts for this spec alone, reaches the stack through the test's own network, is removed after, and ends itself after 30 minutes if nothing removed it.
Its start and its removal change the host's network, which fails the requests of any browser running on the host with `net::ERR_NETWORK_CHANGED`.
The spec's own pages are in the container's network, so the change about 15 seconds after the start does not reach them.
Docker's bridge loses its carrier about a second after `docker rm --force` has returned, so each removal, a failed start's too, is followed by a wait of 5 seconds before the next spec may start.
If it cannot be started, no picture is compared: the first test tries, and each later one fails at once with its message.

The pictures are made and checked on Linux x64 alone: elsewhere the spec is skipped and the command refuses, and CI checks them.

## What holds a picture still

- The browser's clock is fixed, and its language, time zone, colour scheme and scale are set.
- The seed uses an organizer and an organization of its own and replaces its last run's markets, so the rows are the same on each run.
- No date the server stamps is drawn, and no part of a picture is masked.
- The stack's address, which differs by stack, is rewritten to `conventioner.test` in the page's text.
- The picture waits for the screen's test id, a quiet network, the fonts and the suite's `settle`, and is taken with animations and the caret off.
- A test is never retried.

To add a screen, add it to the list, say in the spec how to reach it, seed what it draws, and make its pictures with `--update-snapshots --screen <name>`.

## Running it

A team worker runs three lines from the worktree's root:

```bash
~/agent-team/bin/team-stack up
scripts/screenshots.sh
~/agent-team/bin/team-stack down
```

A person starts the stack with `scripts/th-compose.sh up -d` in a treehouse slot, or passes `--primary` in the primary checkout.
The command starts no stack and seeds what it draws itself.
It also needs the installed Playwright's own Chromium on the machine (`npx playwright install chromium`).

- `scripts/screenshots.sh` compares, and writes no picture.
- `scripts/screenshots.sh --screen <name>` compares that screen, and may be given more than once.
- `scripts/screenshots.sh --update-snapshots` makes each differing picture again, draws it 20 times over to see that it holds, and lists the files to look at.

Each of the 20 repeats starts and removes a container, which would fail another run's browser on the machine, so `--update-snapshots` runs under the machine's [heavy-run lock](ci-and-the-gate.md#the-no-mistakes-gate).
The command does not take the lock itself.
A team worker runs:

```bash
~/agent-team/bin/team-heavy run -- scripts/screenshots.sh --update-snapshots
```

A person runs:

```bash
mkdir -p "$HOME/.local/state/agent-team"
flock -o "$HOME/.local/state/agent-team/heavy.lock" scripts/screenshots.sh --update-snapshots
```

The repeats are slow: one screen's two pictures took 11.7 minutes, before the wait after each removal, which adds under two minutes.
From that one screen, not measured, all ten are estimated to take around two hours.
Make the pictures once the look is settled, and run the command in the background.
The repeats cover every picture that differs from the commit, so `--screen` narrows only the first drawing while pictures are uncommitted.
They do not prove a picture steady: a fault that shows once in ten runs passes 20 of them about one time in eight.

## When a picture fails

The error names the file, how many pixels differ and the box they lie in, and the report holds `<name>-expected.png`, `<name>-actual.png` and `<name>-diff.png`, the differing pixels in red.
In CI they are in the artifact `playwright-artifacts-shard-<n>`, kept 7 days: download it with `gh run download <run-id> --name playwright-artifacts-shard-<n> --dir <new directory>`, and open its pass's report, `playwright-report/serial/` or `playwright-report/parallel/`, with `npx playwright show-report` ([when a test fails](../../TESTING.md#when-a-test-fails)).
The repeats say "a picture differed between repeats" only when one did, and otherwise that a repeat failed with no changed picture, a timeout for one.

Whoever's change it is reads the artifact first, on a pull request and in the merge queue alike.
A real difference is theirs to explain or undo.
A picture that differs with no change of look is a fault of the check, not of the change: run `scripts/screenshots.sh` on that screen, and report it, a team worker to the coordinator, who opens a fix.
Nobody makes the picture again to get a run green, raises a tolerance, adds a retry or skips the screen.

A conflict in a picture is cured by merging `dev` and making the picture again.
So is a failure in the merge queue that comes from two changes of look meeting: the later pull request merges `dev` and makes the picture again.

## Accepting a wanted change

A wanted change of look makes its pictures again in the same pull request.
The builder looks at each one and adds a "Pictures changed" section to the pull request's body: each file, with the line of the plan or brief it comes from.
A line about a shared style or component covers every screen that draws it, named or not, for that change alone.

The reviewer looks at the old and the new picture among the changed files, and at each named line.
A picture that shows a change no line describes, or one in doubt, goes to Daniel with both pictures before the merge.

## Upgrading Playwright

A change of the installed `@playwright/test` fails the spec, naming both versions.
The same pull request runs `npx playwright install chromium` and then `scripts/screenshots.sh --update-snapshots`, [under the heavy-run lock](#running-it), with no `--screen`: it pins the new image's digest, draws every picture again and keeps each new one that differs.
