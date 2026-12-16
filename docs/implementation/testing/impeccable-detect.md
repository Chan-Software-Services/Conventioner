---
layer: implementation
kind: testing
describes:
  - scripts/impeccable-detect.sh
---

# Impeccable's detector, report only

[`scripts/impeccable-detect.sh`](../../../scripts/impeccable-detect.sh) runs [Impeccable's](https://github.com/pbakaus/impeccable) `detect` CLI, a deterministic checker of slop and quality rules with no model behind it, against the front end's Vite dev server.
Rules that read a rendered page, such as contrast and text too small to read, need a page, so it scans URLs and not source files.
It reports and never judges: a finding fails nothing, in CI's [`impeccable-detect` job](ci-and-the-gate.md#ci) or on a machine.

## What it runs, and what it downloads

The script pins two things, and refuses to run a build that is not them:

- the npm package `impeccable` at an exact version, a small Node launcher with no install script
- the engine that package pins as its optional dependency `@impeccable/cli-<os>-<arch>`, a static binary, by the sha256 of each platform's build

It installs with `npm install --ignore-scripts` into a temporary directory, compares the engine's sha256 with the digest written in the script, and only then runs the engine by its own path.
The launcher's own fallback, a download of the engine from the project's GitHub release when the platform package is missing, is therefore never reached.
The digests in the script are read from the manifest the package ships, never taken from the package the script installs.

It sets every switch the engine has for the network, and a scan loads only the dev server on `127.0.0.1`:

- `IMPECCABLE_OFFLINE`, `IMPECCABLE_NO_TELEMETRY`, `IMPECCABLE_NO_UPDATE_CHECK` and `DO_NOT_TRACK`
- the engine writes only under `$HOME`, a browser profile for each scan, so the script points `HOME` and `IMPECCABLE_HOME` at its temporary directory, which it removes

The engine drives an installed Chrome, Chromium or Edge, which it finds by itself; `IMPECCABLE_BROWSER` names one.
On CI's runner Chrome cannot start its sandbox, so the job sets `IMPECCABLE_CHROME_NO_SANDBOX=1` and the script runs the runner's Chrome through a one-line wrapper that adds `--no-sandbox`, for a page of this repository's own dev server alone.

Bumping the pin is a change to the script: set the new version, replace each digest with the one in the new package's `skill/scripts/engine-checksums.txt` (`npm pack impeccable@<version>` and read it from the tarball), and read the new package's install scripts and the downloads its launcher can make before merging.

## Running it

After `npm ci` in `front-end/`, from anywhere in the repository:

```bash
scripts/impeccable-detect.sh --out /path/to/reports
```

- it starts Vite on `127.0.0.1:5199` (`IMPECCABLE_PORT` moves it) with no back end, and stops it at the end
- it scans `/login`, `/reset-password-request` and [`/dev/components`](../modules/component-library.md) (every reusable component, development only) at 1280x800 and at the phone width 390x844
- `--out` keeps each scan's JSON (`<page>-<width>.json`, and its `.err`), else they are removed with the temporary directory
- `--github` writes each finding of that same JSON as a GitHub Actions notice, which CI uses; elsewhere read the JSON

A finding of the JSON has the rule (`antipattern`), its `severity`, a `snippet` that says what was seen, a `selector` and a description that says what to change.
A rule marked advisory is listed and never changes the engine's exit code; `detect --list-rules` lists every rule.
The engine's exit codes are 0 for none or advisory findings only, 2 for findings and 1 for a page it could not scan; the script reports a page it could not scan as a warning, and says so in the summary, so a missing browser is never read as a clean page.
Output that is not a list of findings, such as an empty file, is reported the same way.

The detector reads `DESIGN.md` from the repository root, so a value outside [the design contract](../../design-system.md#the-contract-agents-read-designmd) is a finding.
A finding that is accepted on purpose is kept with the engine's own ignore comments or its project config, never by dropping a page from the script.

## What a design check would need

A visual check on a machine of its own, such as the agent team's `ui-check`, needs what the script already has: the same pinned engine, installed the same way, and a URL list.
It can run the engine by its path against a stack it already started, with the four environment switches above; the script is the place to read the pins from, so there is one copy of them.
