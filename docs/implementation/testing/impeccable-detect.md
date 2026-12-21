---
layer: implementation
kind: testing
describes:
  - scripts/impeccable-detect.sh
---

# Impeccable's detector, report and judge

[`scripts/impeccable-detect.sh`](../../../scripts/impeccable-detect.sh) runs [Impeccable's](https://github.com/pbakaus/impeccable) `detect` CLI, a deterministic checker of slop and quality rules with no model behind it, over the front end's source and against its Vite dev server.
Rules that read a rendered page, such as contrast and text too small to read, need a page, so it scans URLs.
It also reads `front-end/src` as text, which puts a finding on its file and line.
It reports and then judges: the report lists every finding and fails on none, and [`--judge`](#the-rules-that-fail) reads what the report kept and fails on a finding of the few rules that hold a ban.
CI's [`impeccable-detect` job](ci-and-the-gate.md#ci) runs both.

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
Setting the engine's HTML reader for `.vue` in a project config found no more at 4.13.16, so the script needs no `.impeccable/config.json`: there is one only to keep [an exception](#how-an-exception-is-made).

## Running it

After `npm ci` in `front-end/`, from anywhere in the repository:

```bash
scripts/impeccable-detect.sh --out /path/to/reports
```

- it lists the engine's rules and scans the source, then starts Vite on `127.0.0.1:5199` (`IMPECCABLE_PORT` moves it) with no back end, and stops it at the end
- it scans `/login`, `/reset-password-request` and [`/dev/components`](../modules/component-library.md) (every reusable component, development only) at 1280x800 and at the phone width 390x844
- `--out` keeps the source scan's JSON (`src.json`), each page's (`<page>-<width>.json`) and the engine's rule catalog (`rules.json`, from `detect --list-rules --json`), each with its `.err`, else they are removed with the temporary directory
- `--github` writes each finding of the report's JSON as a GitHub Actions notice, which CI uses; a source finding's notice names its file and line, so it lands on that line of a pull request's diff; elsewhere read the JSON

A finding of the JSON has the rule (`antipattern`), its `severity`, a `snippet` that says what was seen and a description that says what to change.
A page's finding names a `selector`; a source finding names its `file`, an absolute path, and `line`.
A rule marked advisory is listed and never changes the engine's exit code; `detect --list-rules` lists every rule.
The engine's exit codes are 0 for none or advisory findings only, 2 for findings and 1 for what it could not scan; the report warns of a scan it could not make, and says so in the summary, so a missing browser is never read as a clean page.
What a scan that exited with any other code wrote is kept as `.out`, never `.json`, so nothing reads it as a list of findings.
Output that is not a list of findings, such as an empty file, is reported the same way.
A rule catalog that cannot be listed is a warning too.

The detector reads `DESIGN.md` from the repository root, so a value outside [the design contract](../../design-system.md#the-contract-agents-read-designmd) is a finding.

## The rules that fail

```bash
scripts/impeccable-detect.sh --judge /path/to/reports
```

`--judge` installs and starts nothing: it reads the directory a report's `--out` kept, so it needs Node and neither the engine nor a browser.
It prints each finding of a rule in the script's `FAILING_RULES`, from the source and from every page, counts them, and exits 1 on any.
With `--github` each is an error annotation, on its file and line for a source finding, and they are listed in the job's summary.

| Rule                                        | What it refuses                                          |
| ------------------------------------------- | -------------------------------------------------------- |
| `side-tab`, `border-accent-on-rounded`      | a side stripe, or a thick accent border on a rounded box |
| `gradient-text`                             | gradient text                                            |
| `radial-halo`, `radial-spotlight-glow`      | a radial gradient used as a glow                         |
| `repeating-stripes-gradient`                | repeating-gradient stripes                               |
| `design-system-font`                        | a font family `DESIGN.md` does not declare               |
| `kicker-above-heading`, `hero-eyebrow-chip` | an eyebrow or kicker above a heading                     |
| `all-caps-body`                             | a sentence-long run (80 characters or more) in capitals  |
| `nested-cards`                              | a card inside a card                                     |
| `em-dash-overuse`                           | copy thick with em dashes                                |
| `marketing-buzzword`                        | hype words                                               |

`all-caps-body` leaves short labels in capitals alone; it is here because a long capitalised passage is the worst form of the ban on uppercase.

`em-dash-overuse` and `repeating-stripes-gradient` are advisory in the engine, which never changes its exit code for one.
So the judge reads each finding's rule (`antipattern`) and never an exit code or a severity.

It also fails when it cannot judge, so that a pass is never made of nothing:

- `rules.json` is missing or not a list: the failing rules cannot be checked against the pinned build
- a failing rule is not in `rules.json`: a pin bump that renames or drops a rule would otherwise turn its ban off without a word
- `src.json` is missing or not a list: the source scan needs no browser, so there is no honest reason for it not to have run

A page's JSON that is missing or not a list is passed over: the report has already warned of that page.

The other rules stay in the report, to be read and not obeyed.
The ones nearest a ban, and why each does not fail:

| Rule or smell           | Why it does not fail                                                                                                                                                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a glyph used as an icon | the engine has no such rule, its nearest, `icon-tile-stack`, being a feature card's icon tile; [the copy lint](../conventions/copy-carries-no-ai-tells.md) holds what a lint can read, and a sparkle drawn as an inline SVG path is review's |
| `overused-font`         | it judges which face is chosen; which families may be named is `design-system-font`'s and Stylelint's                                                                                                                                        |
| `hover-layout-shift`    | a control growing on hover is another smell than the hover lift, which this rule recommends; [Stylelint](../../design-system.md#what-keeps-this-true) holds the lift                                                                         |
| `theater-slop-phrase`   | it holds no ban of ours, and is advisory                                                                                                                                                                                                     |
| `wide-tracking`         | it is about tracking without capitals, which is left free                                                                                                                                                                                    |

### How an exception is made

An ignore comment is not one: the [comment check](../conventions/code-holds-no-comments.md) refuses it in a `.vue` or `.ts` file.
Neither is dropping a page from the script.

The exception is a waiver with its reason in the engine's shared config, `.impeccable/config.json`, committed in the pull request that needs it, where review reads the reason.
The engine drops a waived finding from its JSON, so the judge never sees it.
Write it from the repository root, which is where the engine writes the file and where both scans read it, with the version the script pins:

```bash
npx --ignore-scripts impeccable@<version> ignores add-value design-system-font "<font>" --reason "<why>"
npx --ignore-scripts impeccable@<version> ignores add-value gradient-text "*" --file <glob> --reason "<why>"
```

- a finding that carries a value (`ignoreValue` in its JSON), as `design-system-font`'s carries the font, is waived by that value
- a finding with none is waived as `"*"`, which the engine takes only with `--file`
- `--file` matches the finding's `file`: a source file, or a page's address, as `"**/login"` does
- the engine takes a waiver with no `--reason`; review does not

A rule that misfires wherever it looks is moved out of `FAILING_RULES` instead, with its reason in the table above.
Taking a rule out that holds one of the bans in the first table lifts that ban, which is Daniel's to decide.
