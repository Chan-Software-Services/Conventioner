---
layer: implementation
kind: testing
describes:
  - scripts/impeccable-detect.sh
---

# Impeccable's detector, report only

[`scripts/impeccable-detect.sh`](../../../scripts/impeccable-detect.sh) runs [Impeccable's](https://github.com/pbakaus/impeccable) `detect` CLI, a deterministic checker of slop and quality rules with no model behind it, over the front end's source and against its Vite dev server.
Rules that read a rendered page, such as contrast and text too small to read, need a page, so it scans URLs.
It also reads `front-end/src` as text, which puts a finding on its file and line.
It reports and never judges: a finding fails nothing, in CI's [`impeccable-detect` job](ci-and-the-gate.md#ci) or on a machine.

## What it runs, and what it downloads

The script pins two things, and refuses to run a build that is not them:

- the npm package `impeccable` at an exact version, a small Node launcher with no install script
- the engine that package pins as its optional dependency `@impeccable/cli-<os>-<arch>`, a static binary, by the sha256 of each platform's build

It installs with `npm install --ignore-scripts` into a temporary directory, compares the engine's sha256 with the digest written in the script, and only then runs the engine by its own path.
The launcher's own fallback, a download of the engine from the project's GitHub release when the platform package is missing, is therefore never reached.
The digests in the script are read from the manifest the package ships, never taken from the package the script installs.

It sets every switch the engine has for the network, and a page scan loads only the dev server on `127.0.0.1`:

- `IMPECCABLE_OFFLINE`, `IMPECCABLE_NO_TELEMETRY`, `IMPECCABLE_NO_UPDATE_CHECK` and `DO_NOT_TRACK`
- `VITE_TURNSTILE_SITE_KEY` and `VITE_SENTRY_DSN` blank for the dev server, whatever `front-end/.env` holds: Vite reads that file, which invites a Cloudflare test site key whose script `/login` would load, and a variable of the process wins over the file
- the engine writes only under `$HOME`, a browser profile for each scan, so the script points `HOME` and `IMPECCABLE_HOME` at its temporary directory, which it removes

The engine drives an installed Chrome, Chromium or Edge, which it finds by itself; `IMPECCABLE_BROWSER` names one.
On CI's runner Chrome cannot start its sandbox, so the job sets `IMPECCABLE_CHROME_NO_SANDBOX=1` and the script runs the runner's Chrome through a one-line wrapper that adds `--no-sandbox`, for a page of this repository's own dev server alone.

Bumping the pin is a change to the script: set the new version, replace each digest with the one in the new package's `skill/scripts/engine-checksums.txt` (`npm pack impeccable@<version>` and read it from the tarball), and read the new package's install scripts and the downloads its launcher can make before merging.

## The source scan

It runs `detect` from the repository root on every entry directly under `front-end/src` but `__tests__`, and needs no browser.
A test file holds smells as its fixtures, and `src/__tests__` is the only test folder under `front-end/src`.

On `.css`, `.ts` and `.vue` the engine matches text with patterns and computes no style.
It can report `gradient-text`, `overused-font`, `design-system-font` and some advisory rules, and, on a rounded box only, `side-tab` and `border-accent-on-rounded`.
It reports none of the copy or element rules, such as eyebrows, buzzwords, em dashes and nested cards: those need the rendered pages.
Setting the engine's HTML reader for `.vue` in a project config found no more at 4.13.16, so there is no `.impeccable/config.json`.

## Running it

After `npm ci` in `front-end/`, from anywhere in the repository:

```bash
scripts/impeccable-detect.sh --out /path/to/reports
```

- it lists the engine's rules and scans the source, then starts Vite on `127.0.0.1:5199` (`IMPECCABLE_PORT` moves it) with no back end, and stops it at the end
- it scans `/login`, `/reset-password-request` and [`/dev/components`](../modules/component-library.md) (every reusable component, development only) at 1280x800 and at the phone width 390x844
- `--out` keeps the source scan's JSON (`src.json`), each page's (`<page>-<width>.json`) and the engine's rule catalog (`rules.json`, from `detect --list-rules --json`), each with its `.err`, else they are removed with the temporary directory
- `--github` writes each finding of the scans' JSON as a GitHub Actions notice, which CI uses; a source finding's notice names its file and line, so it lands on that line of a pull request's diff; elsewhere read the JSON

A finding of the JSON has the rule (`antipattern`), its `severity`, a `snippet` that says what was seen and a description that says what to change.
A page's finding names a `selector`; a source finding names its `file`, an absolute path, and `line`.
A rule marked advisory is listed and never changes the engine's exit code; `detect --list-rules` lists every rule.
The engine's exit codes are 0 for none or advisory findings only, 2 for findings and 1 for what it could not scan; the script reports a scan it could not make as a warning, and says so in the summary, so a missing browser is never read as a clean page.
Output that is not a list of findings, such as an empty file, is reported the same way.
A rule catalog that cannot be listed is a warning too.

The detector reads `DESIGN.md` from the repository root, so a value outside [the design contract](../../design-system.md#the-contract-agents-read-designmd) is a finding.
A finding that is accepted on purpose is kept in the engine's project config, never by an ignore comment, which the [comment check](../conventions/code-holds-no-comments.md) refuses, and never by dropping a page from the script.
