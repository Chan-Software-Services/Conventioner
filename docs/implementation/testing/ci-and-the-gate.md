---
layer: implementation
kind: testing
describes:
  - .github/actions/e2e-stack/action.yml
  - .github/actions/front-end-deps/action.yml
  - .github/dependabot.yml
  - .github/workflows/codeql.yml
  - .github/workflows/test.yml
  - .no-mistakes.yaml
  - back-end/ruff.toml
  - front-end/e2e/helpers/containerNames.ts
  - front-end/e2e/helpers/stack.ts
  - front-end/eslint.config.ts
  - front-end/eslint/
  - front-end/scripts/bundle-budget.ts
  - front-end/scripts/e2e-shard-timings.json
  - front-end/scripts/e2e-shards.ts
  - front-end/scripts/no-eval.ts
  - front-end/vite.config.ts#VUEDRAGGABLE_SOURCE
  - front-end/vite.config.ts#noDevModules
  - scripts/affected-specs.py#ci_decision
  - scripts/affected-specs.py#shard_count
  - scripts/chromium-packages.sh
  - scripts/ci_suite.py
  - scripts/e2e-lock.sh
  - scripts/e2e_retries.py
  - scripts/image-tags.sh
  - scripts/impeccable-detect.sh
  - scripts/nm-lint.sh
  - scripts/nm-test.sh
  - scripts/pull-registry-images.sh
  - scripts/ruff_gate.py
  - scripts/tests/test_ci_suite.py
  - scripts/th-compose.sh
  - scripts/use-docker-hub-mirror.sh
---

# CI and the gate

GitHub Actions runs the suites before code reaches `dev`, on every pull request, whose E2E run into `dev` is [the specs the test map names](#what-a-pull-requests-e2e-run-runs), or every spec on any doubt, and every merge queue trial commit, which runs every spec, and again on a push only when [the queue did not test that commit](#which-suite-a-run-runs); the no-mistakes gate, on a branch pushed through it, checks it for real data before it pushes, [lints the front-end, docs and root Markdown files it changes](#the-gates-lint-step) and [leaves the suites to CI](#the-no-mistakes-gate).
[Dependabot's pull requests](#dependabot) meet only the first.
What each suite covers is [TESTING.md](../../TESTING.md); how a commit reaches production is [RELEASING.md](../../RELEASING.md).

## CI

[`.github/workflows/test.yml`](../../../.github/workflows/test.yml) runs on pushes and pull requests to `dev` and `main`, on [a merge queue's trial commit](#a-merge-queues-trial-commit) for `dev`, and [nightly on `dev`'s tip, or by hand](#the-nightly-test-map), for the test map.
Its token is read-only (`permissions: contents: read`, and `actions: read` too, to read other runs, on the `suite` job for the queue's run and the test maps, on `e2e-shard` for [the timings artifact](#the-timings-refresh-themselves), on `e2e-select` and `e2e` for the newest `test-map` artifact, and on `e2e-retries` for other runs' shard reports), every action is pinned by its full commit SHA with the version in a comment beside it, which [Dependabot](#dependabot) bumps together, and no checkout keeps its git credentials (`persist-credentials: false`), since no job pushes.
No `${{ }}` expression is written inside a `run:` script: a value reaches the shell through the step's `env:` and is read as a variable.
A push to a pull request's branch cancels the run of its earlier head (`concurrency`); a push to `dev` or `main` never cancels one, since each commit there keeps the checks a promotion reads, and neither does a trial commit, whose group is its own queue branch and commit.
Every job but `e2e-shard` (whose checks are `e2e shard <n>/<shards>`, the run's count of shards, 5 on a whole run) sets `name:` to its id, the name `dev`'s and `main`'s rules require its check by, so renaming a job drops a required check.
CodeQL's analysis is [a workflow of its own](#codeql), whose three checks `dev` requires too.

Each job is one block, what it runs one item a line ([two features never share a line](../conventions/two-features-never-share-a-line.md)); a new job is a block beside the job it is most like, and a new step of a job is one item beside the step it is most like.

**`suite`**

- on a push to `dev`, and first, before every other job: [`scripts/ci_suite.py`](../../../scripts/ci_suite.py) reads the queue's Test run on the pushed commit and says, as the job's output `run`, [which suite the run runs](#which-suite-a-run-runs)
- on a nightly or hand-started run, first too: the same script reads whether the commit already has a test map, and says `map` or `none` ([the nightly test map](#the-nightly-test-map))
- the runner's own `python3`, since the script needs only the standard library, with the run's read-only token
- skipped on every other run, so no job of a pull request's, a trial commit's or a push to `main`'s waits for its word

**`backend`**

- Python 3.12, the locks `requirements.txt`, `requirements-floorplan-solver.txt` and `requirements-dev.txt`, a re-lock of every lock, `requirements-audit.txt` among them, that fails on any difference ([the locks](../../TECH_STACK.md#python-dependencies-are-locked)), then [the ruff gate](#the-back-ends-ruff-gate), then pytest, with a `mongo:7` service pulled from [Google's mirror of Docker Hub](#where-ci-gets-docker-hubs-images) (`mirror.gcr.io/library/mongo:7`) ([why not 8.0](real-mongo-suite.md#the-mongodb-version)) on runner port 27117, allowed [64000 open files](real-mongo-suite.md#the-mongodb-version), for [the real-MongoDB suite](real-mongo-suite.md), which `REAL_MONGODB_REQUIRED=true` makes fail rather than skip without it

**`python-advisories`**

- [pip-audit](https://github.com/pypa/pip-audit) 2.10.1, from its own lock, `back-end/requirements-audit.txt`, over every back-end lock (`requirements*.txt`, its own among them), one lock a run, since pip-audit refuses a package listed in two of the files it is given
- each lock is read as locked (`--disable-pip`): every pinned version with its hashes, against the advisories PyPI publishes, resolving and installing nothing, and `--strict` fails on a package it could not look up
- one advisory is ignored, CVE-2026-137940 in Pillow's `ImageMath`, which Conventioner never uses, until a Pillow release fixes it: the change that moves the pin to that release removes the ignore
- any other known advisory fails the job, and its summary names, for each lock, each advisory, its version and the version that fixes it; move the package with `scripts/lock-backend-requirements.sh --upgrade-package <name>` ([the locks](../../TECH_STACK.md#python-dependencies-are-locked))
- on every pull request, every push to `dev` and `main` and every [nightly or hand-started run](#the-nightly-test-map), but not on a [trial commit](#a-merge-queues-trial-commit)
- it reads no [`suite` word](#which-suite-a-run-runs), so a warm push and a nightly run whose commit has a map run it too
- it starts once `real-data-and-workflows` has ended, whatever its result, which keeps a pull request's first minute within [the account's 20 jobs](#the-e2e-shards), with or without the wait
- not a required check, so an advisory published overnight never holds an unrelated pull request: the red job on a push to `dev`, or on the nightly run on `dev`'s tip, is the alert, so an advisory published on a day with no merge is seen that night

**`impeccable-detect`**

- [Impeccable's `detect` CLI](impeccable-detect.md) over `front-end/src` as text and against the Vite dev server, through [`scripts/impeccable-detect.sh`](../../../scripts/impeccable-detect.sh), at the version and engine digest that script pins, on the front end the `front-end-deps` action installs
- the [source scan](impeccable-detect.md#the-source-scan) puts a finding on its file and line
- the source scan sees none of the copy or element rules, which need a rendered page
- the source scan leaves `src/__tests__` out, whose fixtures hold smells
- the step `Impeccable detect, report only` reports and fails on no finding: a finding is a `notice` annotation, each scan's count a line of the job's summary, and each scan's JSON and the engine's rule catalog the artifact `impeccable-detect`, kept 14 days, whatever the judge says; it fails only on missing front-end packages, a platform with no pinned engine, an install that fails or is not the pinned build, or a dev server that does not start
- the step `Impeccable detect, the rules that fail` then judges what was kept: a finding of [a failing rule](impeccable-detect.md#the-rules-that-fail) is an `error` annotation and fails the job, as do a source scan that was not made and a rule catalog that is missing or lacks a failing rule
- on a pull request only, so no push, [trial commit](#a-merge-queues-trial-commit) or nightly run waits for it
- it starts once `real-data-and-workflows` has ended, whatever its result, as `python-advisories` does, which keeps a pull request's first minute within [the account's 20 jobs](#the-e2e-shards), with or without the wait
- not a required check

**`frontend-unit`**

- the Node `.nvmrc` pins, `npm ci`, Vitest

**`frontend-lint-and-types`**

- a check that the Node is `.nvmrc`'s, `npm ci --engine-strict` (the npm is `engines.npm`), and a check that npm writes the committed lockfile unchanged ([Node and npm are pinned](../../TECH_STACK.md#node-and-npm-are-pinned)), then Prettier's `format:check` over `front-end/`, `docs/` and the root Markdown files, ESLint (`lint:check`, which never fixes, since a fix on the runner is thrown away, and refuses a warning as it does an error, and which holds [the constructs reviews kept finding](#the-constructs-reviews-kept-finding)), Stylelint (`lint:css`, the [design language](../../design-system.md) gate, which refuses a warning as it does an error), "DESIGN.md is what its generator writes, and lints clean" (`design-md:check`, which fails when the committed [design contract](../../design-system.md#the-contract-agents-read-designmd) is not what its generator writes from the CSS, or when the pinned `@google/design.md` finds an error or any warning but `orphaned-tokens`), the type-check (`vue-tsc --build` over the app, its unit tests, the E2E specs and the Node-run config files and scripts), and a `vite build`, which fails on [a development page](#no-development-page-in-the-build), measured against [the bundle budget](#the-bundle-budget) and checked for [no string evaluated as script](#no-string-evaluated-as-script)

**`knowledge-graph`**

- pytest from `back-end/requirements-dev.txt`, then "Install comment-check 0.1.0": the linux-amd64 archive of agent-team's release, downloaded into `$RUNNER_TEMP` with `curl -fsSL --retry 3`, checked by `sha256sum -c -` against `COMMENT_CHECK_SHA256` (both pins are top-level `env` entries of the workflow, beside zizmor's and actionlint's; `scripts/nm-lint.sh` reads `COMMENT_CHECK_VERSION` as the version the gate expects), unpacked into `$RUNNER_TEMP/comment-check-bin` and put on `PATH`, so nothing is written into the checkout
- the scripts' tests (on the Node `.nvmrc` pins, since the pre-warm's tests run its npm; `scripts/tests/test_comment_check.py` needs the `comment-check` the step before installed) and `knowledge_graph.py check`, then "No comment above the baseline", `comment-check check` against `comment-check-baseline.json`: on a pull request the step passes `--base HEAD^1`; on a trial commit it passes `--base <the merge group's base_sha>`, which reaches the step through `env`; on a push that runs the whole suite it passes no base, which holds the baseline alone.
  A pull request's run checks out GitHub's trial merge, whose first parent `HEAD^1` is the base that merge was built on.
  `origin/<base>` may have moved past it while the job waited for a runner, and a baseline another pull request lowered there would fail this one as behind.
  Among the scripts' tests, `scripts/tests/test_import_gate.py` holds the back end's imports to [which module may import which](../conventions/which-module-may-import-which.md).
- then, on a pull request only, `knowledge_graph.py drift` against the base branch, which fails on a changed file a node describes when the pull request neither touches that node nor names it in a `Verified:` trailer
- it clones the full history for the drift, and for the import gate, which finds where the branch left `origin/dev`

**`real-data-and-workflows`**

- four short checks in one job, so [one run fits the account's 20 jobs](#the-e2e-shards): on a pull request only, [`real_data_check.py`](../../../scripts/real_data_check.py) on the PR's commits since the base branch ("No real data in the PR's commits") and then on every file of the merge it checks out ("No real data anywhere in the tree"), the backstop to the git hooks and the gate, which run the checker before anything is pushed ([real data never leaves the PC](../conventions/security-invariants.md#real-data-never-leaves-the-pc))
- then gitleaks 8.28.0 (checksum-verified, fully redacted), "No secret in the new commits": on a pull request, on the same commits; on a push to `main`, or to `dev` when the push runs the whole suite, on the commits the push added (`<before>..<after>`, the push event's two commits), never the history before them, so a secret that reached either branch other than through a pull request's scan (a Release PR, merged with `--admin`, gets no CI) fails the push's run; a [warm push](#which-suite-a-run-runs) to `dev` skips the job, since the queue merged it from pull requests whose own runs scanned each of its commits; a push whose `before` is not a commit in the clone fails the step rather than scanning nothing, since gitleaks passes a range git cannot read: one that created the branch (an all-zero `before`), an empty `before`, or a forced push, whose `before` no ref still reaches, none of which the rules of `dev` and `main` allow; it lets by only the fingerprints in the root `.gitleaksignore` (a fixture value gitleaks takes for a key, in a commit already pushed, which only a force-push could take out of the range)
- on every run, [zizmor](https://docs.zizmor.sh/) 1.31.1 (checksum-verified) with `--offline` over the repository, which audits the five workflows (Test, CodeQL, Deploy, Release Please and Promote), the [shared e2e actions](#the-e2e-stack-and-its-caches) and `dependabot.yml` without a token, where any finding fails the job and its log names the audit, file and line, an accepted finding is ignored on the line zizmor reports, with its audit and the reason after it (`# zizmor: ignore[<audit>] <reason>`), and there is no zizmor config file, so nothing is ignored wholesale
- then [actionlint](https://github.com/rhysd/actionlint) 1.7.12 (checksum-verified) over the five workflows: their syntax, expressions, job references and action inputs (a local action's against its `action.yml`), and each `run:` script through the runner's shellcheck, which zizmor's security audits do not read, but not a composite action's own scripts, where any finding fails the job and its log names the file, line and rule
- last, on a pull request only, zizmor without `--offline`, given the run's read-only token, for the audits that look actions up on GitHub (an impostor commit, a known-vulnerable action or a confused ref behind a pin), with `--format github`, so each finding is an annotation on the pull request, and `continue-on-error`, so a finding or an outage of GitHub's API never fails the job

**`docker-build`**

- [`scripts/use-docker-hub-mirror.sh`](../../../scripts/use-docker-hub-mirror.sh), so the base images `docker compose build` starts from come from [Google's mirror of Docker Hub](#where-ci-gets-docker-hubs-images)
- `docker compose build`

**`e2e-select`**

- on a pull request into `dev` alone, one step, `decide`, which asks [`affected-specs.py ci`](#what-a-pull-requests-e2e-run-runs) what the run's E2E runs, over a checkout of two commits, the merge commit and its first parent, and sets the outputs `scope`, `shards` and `specs`
- the runner's own `python3`, since the script needs only the standard library, with the run's read-only token
- it needs no other job, and the shards wait for it
- skipped on every other run, whose shards, if it runs any, run every spec
- not a required check

**`e2e-shard`**

- one runner a shard, five (`E2E_SHARDS`) unless [`e2e-select` asked for fewer](#what-a-pull-requests-e2e-run-runs), each running the [shared actions](#the-e2e-stack-and-its-caches), which fill `front-end/node_modules`, install Chromium, load the stack's images from the cache or build them, start the stack and seed it with `seed_fixture.sh --primary`, then taking [the timings to deal by](#the-timings-refresh-themselves) and running the spec files [dealt to it by them](#the-e2e-shards), with `DISABLE_CAPTCHA`, `DISABLE_EMAIL`, `DISCORD_FAKE` and `CLIENT_DOCUMENT_FAKE` set, and `E2E_WORKERS` at two
- on a pull request whose selection named specs, it deals those alone (`--specs=`)
- skipped, before its matrix expands, on a pull request whose selection named no spec
- it posts a flaky-test summary and uploads its JSON report, its deal record and its passes' seconds (`e2e-phases.json`) (`e2e-results-shard-<n>`, kept 90 days) on every run, and on failure uploads the whole report
- on a nightly or hand-started run alone (`RECORD_TEST_MAP`) it also records [the test map](the-test-map.md) (`TEST_MAP_OUT`) and uploads the records with the back end's timestamped log (`test-map-shard-<n>`, kept 90 days)
- the shard dealt `e2e/key-screens.spec.ts` starts Playwright's container, on the image `front-end/e2e/pinned-browser.json` pins, to draw [the key screens' pictures](the-key-screens-pictures.md), in its serial pass, since the container changes the runner's network

**`warm-caches`**

- on a warm push alone: the setup-node step with npm's cache, then both [shared actions](#the-e2e-stack-and-its-caches) saving, the stack's with `start: "false"`, so it restores or makes each cache a pull request reads and runs no test, no stack and no build of the front end
- it installs the front end once at most: on npm's cache's miss front-end-deps is given `fill-npm-cache`, so its `npm ci` runs whatever `front-end/node_modules`' cache holds and fills npm's cache for the setup-node post step to save, while its restore only looks the key up; otherwise it installs only on `front-end/node_modules`' miss, and a hit restores it for the stack's action, which reads Playwright's version from it
- it continues on error (`continue-on-error: true`), so a cache it could not save costs the next pull requests a cold start, never a red run on a commit the queue passed

**`e2e`**

- passes only when every shard did and [the shards ran every spec file exactly once](#the-timings-refresh-themselves), or, on a pull request whose scope is `named`, each file of the selection's list exactly once; the check writes what ran, the timings' source, each shard's seconds and two passes, and their spread to the job summary
- on a pull request whose selection named no spec, passes with no shard run, and says so in the job summary
- its step "A folder of results for each of this run's shards", before the check, gives the check and the audits one folder a shard: it moves into shard 1's folder the files of a lone artifact (its report, deal record and passes' seconds), which the download unpacks straight into its path, and removes each folder numbered above this run's count of shards, left by an earlier attempt that asked for more
- on a push to `dev` or a trial commit, whose shards all passed, it publishes the next timings (`e2e-shard-timings`, kept 90 days); a run whose shards did not all pass, or ran none, publishes nothing
- on a pull request it then runs [the selection audit](the-test-map.md#where-a-miss-shows), which lists each spec the shards failed in the job's summary as ran, left to CI or missed by `affected-specs.py` for the pull request's diff, each miss also a warning annotation once a test map exists, its step continuing on error so it never decides the job
- on a trial commit it runs [the queue's audit](the-test-map.md#where-a-miss-shows) instead, which says of each spec the shards failed how the pull request's own run [would have treated it](#what-a-pull-requests-e2e-run-runs): ran it by name, ran it within the whole suite, or left it out, each spec left out also a warning annotation, its step continuing on error too

**`test-map`**

- on a nightly or hand-started run alone whose shards ran (not one whose commit [had a map](#the-nightly-test-map)), once they are done, whatever their result: the back end's suite once under coverage and the build of [the test map](the-test-map.md) from it and the shards' records, uploaded as `test-map` (kept 90 days)
- not a required check, and never run on a push, a trial commit or a pull request
- it continues on error (`continue-on-error: true`), so a map that fails is not made but never decides the run's conclusion

**`e2e-retries`**

- on a nightly or hand-started run alone, at its start, reading no [`suite` word](#which-suite-a-run-runs) and needing no other job: [`scripts/e2e_retries.py`](../../../scripts/e2e_retries.py) `--runs 20`, which writes to the job summary the tests that passed only on a retry ([a flaky test fails the build](#ci)) over `dev`'s last 20 Test runs that ran the shards
- a run counts when it completed on a push to `dev`, a nightly or hand-started run on `dev`, or a trial commit of `dev`'s merge queue, and left an unexpired `e2e-results-shard-<n>` artifact, so a warm push and a night whose commit had a map are passed over; it reads each such artifact's `results.json`, GitHub's list of runs a page of 100 at a time, ten pages at most
- the summary is a table of each such test, by its spec file and title, how many of the runs it passed only on a retry in, and a link to each run, most first; a run whose artifacts it could not all read is named under the table with the reason
- the runner's own `python3`, since the script needs only the standard library, with the run's read-only token, which it never sends to the storage an artifact's zip redirects to
- each counted run costs about seven requests of GitHub's API (its artifacts' list and a zip for each of the five shards), and a run passed over costs its artifacts' list alone, about one for each merge (its warm push), so 20 runs are about 150, a seventh of the 1,000 an hour the run's token may make for the repository, which the Test, Promote and Deploy runs' reads share: more would leave those reads rate-limited, and they fail closed, a push's `suite` to `full` and Promote's and Deploy's checks to a refusal, until the hour resets
- a 403 or a 429 from GitHub's API (the rate limit, or a token that may not read Actions) on a run's artifacts, a zip or a later page of runs stops the walk, and the summary holds the runs read before it and names where it stopped; on the first page of runs the script fails with the reason
- a refusal by the storage a zip redirects to (a signed address expired or refused, which no other read shares) is named under the table with its host, like any report it could not read, and the walk goes on
- it continues on error (`continue-on-error: true`), so a report it could not make never decides the run's conclusion, and it is not a required check

**`dev`'s ruleset requires eleven checks, and `main`'s rulesets six.**
Both require `backend`, `frontend-unit`, `frontend-lint-and-types`, `docker-build`, `e2e` and `real-data-and-workflows`.
`dev` also requires `knowledge-graph`, [CodeQL's](#codeql) `Analyze (actions)`, `Analyze (javascript-typescript)` and `Analyze (python)`, each of its ten from GitHub Actions, and `agent-review`, a commit status the agent team's reviewer sets on a pull request's head rather than a CI job, from any source.
`dev`'s rules are one ruleset with a merge queue: a pull request into `dev` merges only through the queue, by a merge commit, once every required check has passed on its head and again on [the queue's trial commit](#a-merge-queues-trial-commit), and its `code_scanning` rule holds back one that brings in [a new CodeQL alert](#codeql).
The ruleset has no bypass actor, so nothing merges into `dev`, the merge of `main` back into it included, without all eleven, short of changing the ruleset itself; `main`'s rulesets let an admin bypass them through a pull request only, which is how the Release PR merges with `--admin`, and let no one but the Promote workflow's App push to `main` ([RELEASING.md](../../RELEASING.md#branch-model), [ADR 0027](../../adr/0027-main-moves-only-through-promote.md)).
`e2e` is a job of its own so the rules name one check whatever the shard count becomes.
It runs whatever the shards' result, so a failed shard fails it, as do skipped shards unless the [selection named no spec](#what-a-pull-requests-e2e-run-runs), but not on a cancelled run (`!cancelled()`), which would post a red `e2e` on the head a later push made moot, nor on a warm push, whose skipped shards would post a red one on a commit the queue passed, nor on a nightly or hand-started run, which posts `e2e` on `dev`'s tip only as skipped, read as passing, never a red one.
`knowledge-graph` fails a pull request that changes a described file without touching its node or naming it in a `Verified:` trailer: its drift step is part of the required check.
The online zizmor step never fails `real-data-and-workflows`: a rate limit or outage of GitHub's API would otherwise block a merge, and the offline step already holds the workflows to the offline audits.
Neither selection audit fails `e2e`, for the same reason: a failed download or an outage of GitHub's API would otherwise block a merge whose shards all passed.
The real-data steps of `real-data-and-workflows` are the only real-data check the gate's own commits get: the document, lint and CI-fix steps commit after `nm-test.sh` has run, and the gate pushes them from its repository, which has no hooks installed ([real data never leaves the PC](../conventions/security-invariants.md#real-data-never-leaves-the-pc)).

**A flaky test fails the build.**
Under `CI`, Playwright retries twice and sets `failOnFlakyTests` ([`front-end/playwright.config.ts`](../../../front-end/playwright.config.ts)), so a test that passes only on a retry still fails its shard.
Every failed attempt and every retry keeps its trace, so the shard's `playwright-artifacts-shard-<n>` artifact, uploaded on that failure, holds every failed attempt's trace beside its passing retry's ([when a test fails](../../TESTING.md#when-a-test-fails)).
Such a run is red, so a trial commit is queued again or a shard run again, and the test is easily forgotten: the nightly [`e2e-retries`](#ci) job's summary lists each test that passed only on a retry over `dev`'s last 20 runs that ran the shards, the merge queue's among them.
Anyone with a token that may read the repository's Actions makes the same report for more runs, up to those among the newest 1,000 Test runs GitHub lists, a personal token from its own budget of 5,000 requests an hour, with `GITHUB_REPOSITORY=Chan-Software-Services/Conventioner GITHUB_TOKEN=<token> python3 scripts/e2e_retries.py --runs <n>`.
The report is Markdown on stdout and, when `GITHUB_STEP_SUMMARY` is set, in the run's summary, over the newest 20 runs unless `--runs` says otherwise; every read goes through `github_runs.read`, which fails closed with its reason and is never retried.
The script exits 0 when it reported, 1 when a page of runs could not be read (past the first page a 403 or a 429 stops the walk instead), and 2 on a usage error, with nothing on stdout; nothing it prints holds the token.
Within a shard the tests share one database; never across shards.
Each shard runs its hand in two passes ([`front-end/scripts/e2e-shards.ts`](../../../front-end/scripts/e2e-shards.ts)): first the spec files of the `chromium-serial` project, the serial list's ([`front-end/e2e/serialSpecs.ts`](../../../front-end/e2e/serialSpecs.ts)), which share state a second worker would change under them, at one worker, then the rest at two (`E2E_WORKERS`, which only the shards set; the config's one when unset), and merges the two passes' reports into the one the `e2e` job reads.
Both passes run whatever the first's result, so one failed serial spec never hides the rest of the hand, and the shard fails with the first pass that failed.
Each pass keeps its own HTML report and traces, in `playwright-report/<pass>/` and `test-results/<pass>/`, so the failure artifact holds both, each a folder of its own since Playwright empties a run's output folders before it starts.
Each pass's JSON report is `test-results/results-<pass>.json`, outside the pass's output folder so Playwright never empties it, and the script removes it before the pass starts, so a pass that ends before its JSON reporter writes leaves none rather than an earlier run's.
`test-results/e2e-phases.json` holds each pass's file count, wall seconds and exit status, and the shard's log a line for each pass (`e2e shard <n>/<total>: the serial pass, <files> files, took <s> s`).
A spec joins the serial list by [E2E patterns](e2e-patterns.md#specs-that-need-the-stack-to-themselves)' rule.

## Which suite a run runs

**A push to `dev` of a commit the merge queue passed runs no test: it only warms the caches.**
The queue merges a pull request by the very trial commit it tested, so the push of that commit to `dev` would run the same suite on the same tree a second time, about 165 runner minutes that tested nothing new ([ADR 0043](../../adr/0043-a-commit-the-queue-tested-is-not-tested-again-on-dev.md)).
`suite`'s step `decide`, after the checkout, runs `ci_suite.py --event <event> --commit <sha>`, which prints one word and says why in one sentence, in its log and in the run's summary:

- `warm`: the newest run of `dev`'s merge queue on the commit (an event `merge_group` whose head branch starts `gh-readonly-queue/dev/`, by `run_number`, read through `github_runs.dev_runs`) completed with `success`; or it is still going and every one of its jobs has passed or was skipped, since GitHub can mark a run completed seconds after the push it merged has started
- `full`: no such run, one that ended otherwise, one with a job not passed yet, GitHub unread or answering unlike GitHub, and every event but a push, a `schedule` and a `workflow_dispatch`
- `map`, on a `schedule` or `workflow_dispatch` run: no unexpired `test-map` artifact was made by a run at the commit, or the artifacts could not be read ([the nightly test map](#the-nightly-test-map))
- `none`, on the same runs: such a map exists, so the run makes none

`ci_suite.py` takes a full 40-character sha, upper case read as lower, and needs `GITHUB_REPOSITORY` and `GITHUB_TOKEN`; `GITHUB_API_URL` defaults to `https://api.github.com` and `GITHUB_SERVER_URL`, for a map's link, to `https://github.com`.
Every read goes through `github_runs.read`, fails closed with its reason and is never retried.
It exits 0 when it decided and 2 on a usage error, with nothing on stdout, and nothing it prints holds the token.
A map made on another branch does not count, since [`affected-specs.py`](../../../scripts/affected-specs.py) reads only `dev`'s.

The step's shell turns anything but one of the script's words into `full` (a crash, a usage error, nothing printed, a stray word), and the jobs read an empty `run`, `suite` skipped or failed, as `full` too, so no doubt ever skips a test.
Each word runs these jobs:

| `run`            | Jobs                                                                                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| empty, or `full` | every test job, as before `suite`: `backend`, `knowledge-graph`, `real-data-and-workflows`, `frontend-unit`, `frontend-lint-and-types`, `docker-build`, the shards and `e2e` |
| `warm`           | `warm-caches` alone                                                                                                                                                          |
| `map`            | the shards, recording, and `test-map`                                                                                                                                        |
| `none`           | none                                                                                                                                                                         |

`python-advisories` reads no word, so it runs beside each of them, a daily scan of `dev`'s tip on the nightly run.
`e2e-retries` reads none either, and runs on every nightly and hand-started run, whichever word it gets.
Each test job `needs: suite` and runs `if: ${{ !cancelled() && (needs.suite.outputs.run == '' || needs.suite.outputs.run == 'full') }}`, the shards on `map` too; `!cancelled()` lets them run when `suite` was skipped or failed.
The shards need `e2e-select` too, and on a pull request into `dev` run [what it named](#what-a-pull-requests-e2e-run-runs), no shard at all when it named no spec.
A required check whose job its `if:` skipped reports success, so a warm push's six required checks and `e2e` pass on a commit whose queue run passed them, and its run is green whatever `warm-caches` did, unless `python-advisories` fails: an advisory published since the pull request's run makes the warm push's run red, which holds Promote on that commit until the lock moves.
[Promote](../../RELEASING.md#how-a-promotion-proves-itself) reads that run or the queue's, the newest of the two.

## What a pull request's E2E run runs

**A pull request into `dev` runs the E2E spec files [the test map](the-test-map.md) names for its change, and the merge queue's run runs every spec** ([ADR 0050](../../adr/0050-a-pull-requests-e2e-run-is-the-test-maps-selection.md)).
So every check that can block a merge still runs before it, and a spec the map left out of a change's pull request run meets that change first on the queue, where its failure costs a trial commit, not a red `dev`.
Every other run that runs the shards, a pull request into `main` among them, runs every spec, since `e2e-select` runs only on `github.event_name == 'pull_request' && github.base_ref == 'dev'`.

Its step `decide` runs [`scripts/affected-specs.py`](../../../scripts/affected-specs.py) `ci --github --base HEAD^1 --head HEAD --max-shards "$E2E_SHARDS"`, which reads the newest map and each spec's minutes as [a builder's run does](the-test-map.md#choosing-a-builders-specs), takes no cap, and prints its decision as one JSON object.
The first that applies decides (`ci_decision`):

1. The whole suite, "there is no test map": no run on `dev` has an unexpired one, or GitHub could not be read or the map did not download, with none downloaded before, as on a runner.
2. The whole suite, "the test map could not be read from GitHub": an older map was read from a machine's own downloads, which a runner never has.
3. The whole suite, "the newest test map is <n> days old": its artifact was made more than 7 days ago (`MAP_MAX_AGE_DAYS`), whether the nightly runs since failed to make one or no merge gave them a new commit.
4. The whole suite, "the change names every spec": the map names every spec file at the head, as [rule 4 or 5](the-test-map.md#choosing-a-builders-specs) does.
5. The whole suite, "a spec name the run cannot pass on": a named spec's name is not ASCII letters, digits and `. _ + / -` ending `.spec.ts` (`SPEC_NAME`), so no other character reaches an output, an environment variable or a filter.
6. Otherwise the named specs: those the map names that the head holds, which may be none.

**A named run takes as many shards as its minutes need** (`shard_count`): none for no spec, else the named minutes divided by a whole run's share (the suite's minutes over `E2E_SHARDS`), rounded up, at least one, and never more than the named specs or `E2E_SHARDS`.
So each of its shards holds about a whole run's share of the suite or less.

**`E2E_SHARDS`**, the workflow's `env`, `"5"`, is a whole run's count of shards: `decide` passes it as `--max-shards`, `test-map` expects that many shards' records, and `e2e` keeps that many folders of results on a run whose `e2e-select` set no `shards`.
The shards' matrix falls back to a list of 1 to it, written out because `strategy` cannot read `env`; `scripts/tests/test_ci_suite.py` holds the two together, so change both.

**Every doubt runs the whole suite.**
The step's shell passes a named decision on only from a script that exited 0 having printed one object whose `scope` is `named`, whose `specs` is a list of strings and whose `shards` is a whole number from 0 to `E2E_SHARDS`, 0 exactly when `specs` is empty: it writes the outputs `scope=named`, `shards` (the list 1 to that number) and `specs`.
On anything else it writes `scope=whole` alone, and its log says whether the script chose the whole suite or could not decide.
A job skipped or failed leaves every output empty: the shards' matrix reads an empty `shards` as the whole run's list, their run step reads an empty `specs` as no `--specs`, and `e2e` checks for every spec file unless the event is a pull request and the scope is `named`, so the queue's run, a push's and a whole pull request's demand every spec whatever `e2e-select` printed.

**The run's summary says why, when the script reaches a decision.**
`decide` writes a section "E2E selection": the decision in one sentence, the map and the diff it was made from, and for named specs a folded table of each one's minutes and the first reasons it was chosen.

**"Re-run failed jobs" tests what the first attempt tested, when its `e2e-select` passed.**
It keeps that job's outputs, so the shards deal the same specs, by [the same timings](#the-timings-refresh-themselves).
One that failed runs and decides again, as every job does under "Re-run all jobs", and may then read a newer map.

## The nightly test map

**A nightly Test run on `dev`'s tip makes [the test map](the-test-map.md), and makes none when that commit already has one.**
`schedule` runs it at 19:17 UTC (`17 19 * * *`, off the hour GitHub's scheduler is busiest at), and `workflow_dispatch` the same on demand, `gh workflow run test.yml --ref dev`.
Its `suite` asks GitHub for the `test-map` artifacts (`/actions/artifacts?name=test-map`): an unexpired one whose run is on `dev` at the commit, whichever run made it, is `none`, so a night with no merge costs only `suite`, [`python-advisories`](#ci), the daily advisory scan, and [`e2e-retries`](#ci), the report of the tests that passed only on a retry (a map made on another branch does not count, since [`affected-specs.py`](../../../scripts/affected-specs.py) never reads it); none such is `map`, and so is GitHub unread, since a map made twice costs only runner minutes.
On `map` the run runs the five shards, each recording (`RECORD_TEST_MAP`), and then `test-map`, which cost about 170 runner minutes when it ran ten shards of one worker, a figure not yet measured at five shards of two; no other test job, `python-advisories` aside, and `e2e-retries` beside them, so it posts the required checks on `dev`'s tip only as skipped, which read as passing, never a red one.
Recording is the nightly run's alone, so its slowdown is on no pull request's or queue's path: a test that fails only while recording fails the nightly run, which no rule reads, never a merge, and its shard's records still make the map.
A nightly run whose `suite` job itself fails (a runner or checkout failure, since `ci_suite.py` says `map` on any doubt) runs the whole suite instead, as any empty word does, and posts the required checks on `dev`'s tip under their names, newer than the queue's; a red one among them may lead `main`'s rule to refuse the App's fast-forward of that commit though Promote's own check passes, so `main` stays unmoved until a re-run of that run's failed jobs passes and Promote runs again.
A nightly run's ref is `refs/heads/dev` and its commit `dev`'s tip, so its concurrency group is the push run's of that commit, behind which it waits while that run is going.
Its shard 1 saves the caches, in `dev`'s scope, as a whole-suite push's does.

## A merge queue's trial commit

**Every required check a workflow makes runs on the commit a merge queue builds for `dev`.**
The `merge_group` trigger (`checks_requested`, for `dev` alone, since `main` moves only through Promote) runs the Test workflow and [the CodeQL workflow](#codeql) on the trial commit GitHub builds for a queued pull request on its own `gh-readonly-queue/dev/...` branch, runs separate from the pull request's and the push's, so the queue gets the Test workflow's seven required checks and CodeQL's three on the commit it would merge.
`dev`'s one other required check, `agent-review`, comes from outside this repository: the agent team posts it on the trial commit.
The roll-up `CodeQL` check is not required, since GitHub posts it only on a pull request, never on a trial commit.
On it `github.base_ref` and `github.event.pull_request` are empty, since they belong to a pull request's event, and each job reads its event as follows:

| Job                                                                   | On a trial commit                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `suite`, `warm-caches`                                                | skipped: `suite` runs on a push to `dev`, a nightly and a hand-started run, and `warm-caches` only on `warm`                                                                                                                                                                                                                                    |
| `e2e-select`                                                          | skipped (`if:` a pull request into `dev`), so the shards run every spec                                                                                                                                                                                                                                                                         |
| `backend`, `frontend-unit`, `frontend-lint-and-types`, `docker-build` | every step, as on a push: `suite` skipped leaves `run` empty, which their `if:` reads as the whole suite, and no step has an `if:`                                                                                                                                                                                                              |
| `knowledge-graph`                                                     | the install of `comment-check`, the scripts' tests, `knowledge_graph.py check` and "No comment above the baseline", which on a trial commit reads the merge group's `base_sha`; the drift step, which reads `github.base_ref`, is skipped, as on a push, since it judges a pull request against its base, which the pull request's own run does |
| `real-data-and-workflows`                                             | zizmor offline and actionlint; the real-data scans and zizmor online (`if:` a pull request), and gitleaks (`if:` a pull request or a push), are skipped                                                                                                                                                                                         |
| `python-advisories`                                                   | skipped (`if:` not a `merge_group`); not a required check                                                                                                                                                                                                                                                                                       |
| `impeccable-detect`                                                   | skipped (`if:` a pull request only); not a required check                                                                                                                                                                                                                                                                                       |
| `e2e-shard`                                                           | every step, as on a push, all five shards over every spec, but shard 1 saves no cache ([why](#the-e2e-stack-and-its-caches)) and no shard records [the test map](the-test-map.md), which only the nightly run records (`RECORD_TEST_MAP`)                                                                                                       |
| `e2e`                                                                 | its `if:`, which reads `suite`'s empty `run` as the whole suite, and the deal's check, which takes no `--named` and so fails a shard that dealt less than every spec; it publishes the next timings, as a push to `dev` whose shards run does; the queue audit runs; the pull request's (`if:` a pull request) is skipped                       |
| `test-map`                                                            | skipped (`if:` a nightly or hand-started run), as on every push; not a required check                                                                                                                                                                                                                                                           |
| CodeQL's `analyze`, the three `Analyze (<language>)` checks           | every step, as on a push: none has an `if:`                                                                                                                                                                                                                                                                                                     |

Each workflow's concurrency group is `<its name>-<its queue branch's ref>-<its sha>` (`Test-...`, `CodeQL-...`), so no other run shares it and none is cancelled.
The queue builds at most two trial commits at once, a setting of Daniel's left as it was when a trial commit asked for 19 of [the account's 20 jobs](#the-e2e-shards): one now runs at most 14 at once, so a second still waits for some of its runners, while it fills those the first leaves idle in its long `e2e` tail.
The queue drops an entry whose required check has not reported within 120 minutes, above the 98 the slowest of 80 recent Test runs took.
Promotion reads a trial commit's run: [`promote_check.py`](../../../scripts/promote_check.py) takes the newest Test run on the commit from `dev`'s queue or a push to `dev`, so the push run of a merged commit decides, and a commit the queue merged inside a batch, whose push was a later commit, is decided by its own queue run.

## The e2e shards

Each `e2e-shard` job runs [`front-end/scripts/e2e-shards.ts`](../../../front-end/scripts/e2e-shards.ts) `--shard=<n>/<shards>`, not Playwright's `--shard`.
Playwright's `--shard` cuts the alphabetical list of spec files into runs of equal test count, whatever the tests cost (with `fullyParallel: false` a spec file is never split), so on the first six-shard run the three people-at-scale files, whose names sort together, all landed on one shard: 24 minutes of tests on it, 6 on another, and 28 minutes for the workflow.
The script lists the suite with `playwright test --list`, deals the spec files heaviest first, each to the shard with the least wall time so far, by [the timings](#the-timings-refresh-themselves), and runs its own hand in alphabetical order, in the two passes [CI](#ci) describes.
It resolves the committed timings' path when it reads them, not when it is imported, so a unit test can import it.
A file weighs its share of its shard's wall time: a file of the serial list its seconds, since the serial pass runs one file at a time, and any other its seconds over the parallel pass's workers, the list's `config.workers` (`E2E_WORKERS`), since that pass runs that many at once.
One deal over both passes' files evens each shard's two passes summed, which a deal per pass would not: it would even each pass, but not their sum.
With no serial file and one worker it deals by the timings alone.
The hands depend only on the list, the timings, the serial list and the workers, so every runner given the same ones deals the same hands and each spec file is in exactly one (`src/__tests__/e2eShards.test.ts`); before it runs, the script lists its hand again through the filters it passes and fails the shard if Playwright selects any other set of files.
`fileFilter` writes each filter as a `/source/` regular expression anchored at both ends, since Playwright reads a command-line filter as a regular expression over the file's absolute path, so a bare `tables.spec.ts` would run `the-tables.spec.ts` too.
It escapes the slashes of the path with the rest, since the filter is a `/source/`.
A spec file with no timing yet weighs the median of those measured, divided as any other file is.
With `--specs=<file>`, a JSON list of spec files, which CI passes on [a pull request that named specs](#what-a-pull-requests-e2e-run-runs), it deals that list alone, by the same weights, and fails before it runs anything on a name Playwright does not list, naming each, as for a spec file that holds no test.
A shard that fails on such a name, or because its filters select another set, writes its deal record all the same, so its artifact says what it was asked to deal.
`e2eShards.test.ts` deals a fixture as uneven as the suite, a few heavy files and many light ones, and holds the heaviest and lightest shard within one file's weight of each other, the most a greedy deal by time leaves between them.
Its command-line tests of a shard and of a refresh run a copy of the script in a folder of their own, since a refresh writes the timings beside the script and a shard its deal record in `../test-results/`, with a stand-in for `npx`.

### The timings refresh themselves

The timings are each spec file's seconds, the summed duration of every attempt of every test in it (a retry takes the shard's time too), from CI's own reports; no one refreshes them by hand.

- **Published.**
  On a push to `dev` or a trial commit, whose five shards all passed, the `e2e` job blends the timings the run dealt by with the seconds it measured, 0.3 of this run to 0.7 of the earlier timings (`BLEND_WEIGHT`), a file new to the timings taking its measure alone, and uploads them as the `e2e-shard-timings` artifact.
  Over twelve runs that weight left the next run's shards about 130 seconds apart where one run's timings alone left them about 200, since a file's time moves by about a fifth from run to run.
- **Taken.**
  Each shard first runs `node scripts/e2e-shards.ts timings <file>`, which takes the newest `e2e-shard-timings` artifact made at least 10 minutes (`TIMINGS_MARGIN_MS`) before its own run was created, by the Test workflow on a push to `dev` or a trial commit in this repository: never a pull request's, whose code no one has merged.
  It reads the run behind each of the ten newest such artifacts at most, and deals by the committed file when none of those ten is trusted.
  [The nightly run](#the-nightly-test-map) neither publishes nor is trusted: its shards record the test map, which slows them, and its `e2e` job is skipped.
  A warm push to `dev` runs no shards, so it publishes nothing either, and the merge queue's runs and the whole-suite pushes to `dev` keep the timings fresh.
- **The same on every shard and every re-run.**
  A run's creation time stays the same on every re-run attempt, and an artifact never changes once made, so the newest made before that time is the same artifact however late a shard looks, and the lookup reads GitHub's list of them page after page (up to 20 pages of 100, far more than are published in the 30 days within which GitHub allows a re-run) until it lists one made an hour before the best found so far, then takes the newest of all it read: GitHub lists artifacts by id, newest first, which only roughly follows the order they were made (seen out of order by up to 15 minutes), so the choice never hangs on where a page ends; the margin is far longer than an upload takes, so no shard can see an artifact another shard could not.
- **Never a failed shard.**
  With no such artifact (as before the first one is published, or after 90 days without one), a corrupt one, or GitHub's API failing (after up to three tries), the shard deals by the committed [`front-end/scripts/e2e-shard-timings.json`](../../../front-end/scripts/e2e-shard-timings.json) with a warning annotation, and a corrupt artifact is never passed over for an older one, so every shard falls back alike.
- **Checked.**
  Each shard writes its deal record, `test-results/e2e-deal.json` (the timings' source, the timings, its scope, `whole` or `named`, how many spec files Playwright listed, the files it dealt from, its hand, the listed serial files and the parallel pass's workers), uploaded beside its report.
  Once every shard has passed, `e2e` runs `node scripts/e2e-shards.ts check`, which fails the job unless every shard dealt every listed file, all by the same timings, serial files and workers, and the reports hold each exactly once; shards that dealt by different timings, as when one fell back on a failed API call while the others took the artifact, or read another serial list or worker count, may leave a file no shard ran, which was never tested.
  With `--named=<file>`, which `e2e` passes only on a pull request whose scope is `named`, it demands instead that every shard dealt exactly the files of that list and the reports hold each once.
  It fails a deal record whose scope is not the run's, `named` without `--named` or `whole` with it, even when the same files ran, as a named deal that ran each of its own files once would otherwise pass for the suite.
  An empty `--named=` fails as a file that cannot be read, never as a check without `--named`.
  A run that publishes timings is never a pull request's, and the script refuses `--named` with `--publish`.
  Shards that all fell back to the committed file, for different reasons, dealt by the same timings and pass; a deal record from before the two passes reads as no serial file at one worker.
  A re-run of the whole run then deals again by the same artifact.
- **Read.**
  Each shard's log names the timings it dealt by, the minutes of wall time the weights give its hand and how many of its files are serial (`e2e shard 3/5: 57 of 284 spec files, 3 serial, about 16.4 minutes by <source>`), and marks each serial file of its hand.
  The `e2e` job's summary opens with what ran and by which timings, "Every spec file the suite lists ran, dealt by <source>." or "The <n> spec files the test map named, of the <M> the suite lists, ran, dealt by <source>.", or, when the check found a problem, only "Dealt by <source>.", since the files the shards were said to deal may never have run; the source is each source and its shards when they differ; then for each shard its seconds of tests and the wall seconds of its serial pass and its parallel pass, from its `e2e-phases.json` (a dash for a pass it did not run, or a shard with no phases file); the spread between the fastest and the slowest shard is over the two passes summed when every shard has phases, else over the seconds of tests.

The committed file is the fallback, and `scripts/affected-specs.py` reads it.
It was refreshed last from twelve whole runs on `dev` and the merge queue, 44525439048 to 44721661345, blended oldest first as CI publishes them; to refresh it again, download each run's reports into a folder of its own and give the folders oldest first, the newest a whole run:

```sh
gh run download <run id> -R Chan-Software-Services/Conventioner -p 'e2e-results-shard-*' -D <a folder for that run>
cd front-end && node scripts/e2e-shards.ts refresh <folder>...
```

and commit the rewritten file in its own `ci:` PR.
The refresh lists the suite and refuses, naming each file, when a spec file it lists is in none of the newest run's reports, as when a shard stopped before Playwright wrote its report, so a missing shard never drops its files to the median.

**Five shards of two workers, since the account's 20 jobs are the bottleneck.**
With six shards at one worker, the slowest shard ended a median 21.5 minutes into a run, while every other job was done by 2.7; a shard is about 3 minutes of setup and its share of the suite, so ten at one worker brought a shard to about 12 minutes (the merge queue's run 45292846424: its slowest shard job 796 s, 123 billed E2E minutes).
That holds only while runners are free: the account is on GitHub Free, which runs 20 jobs at once across all its repositories, agent-team's and Conventioner's together.
Every GitHub-hosted job gets a fresh machine of its own, so a crowd of jobs slows none of them, it only makes them wait: on a busy day (2026-11-24) one of agent-team's trial commits waited about 100 of its run's 142 minutes for runners, once for each of the run's three stages, and the queue dropped entries that would have passed.
A second Playwright worker on each of ten shards (T564's runs 45329264648 and 45343265262) passed every test with no flake, cut the billed E2E minutes to 103 and 95 and the slowest shard job to 698 s and 653 s, but ran each test of the parallel pass 31% to 40% slower, two of them sharing a runner's 4 CPUs with the stack.
That saving buys job slots rather than speed: five shards of two workers ask for half the shard jobs ten do, at an E2E wall time T564 estimated at about 18 minutes against the queue run's 13.
Measured on the change's own green runs at five shards of two workers, dealt by timings measured at one worker: before `dev`'s invitation seeds, the slowest shard job took 1,025 s ([run 45630847154](https://github.com/Chan-Software-Services/Conventioner/actions/runs/45630847154)) and 1,179 s ([run 45635196562](https://github.com/Chan-Software-Services/Conventioner/actions/runs/45635196562)), 1,102 s (18.4 minutes) on average, with the shards 219 s and 420 s apart and 78 and 77 billed E2E minutes.
With them, `people-at-scale-reviewers.spec.ts` alone takes 12.8 minutes of one worker, and the slowest shard job took 1,112 s (18.5 minutes, [run 45726851570](https://github.com/Chan-Software-Services/Conventioner/actions/runs/45726851570)), with the shards 245 s apart and 85 billed E2E minutes.
When the slowest shard job of two green runs averages over 22 minutes, the matrix goes back to ten shards, at two workers.
A pull request's run into `dev` asks for 18 in all, 15 at once at most, and fewer when [slimmed](#what-a-pull-requests-e2e-run-runs) to fewer than five shards: at its start the six short jobs (`backend`, `knowledge-graph`, `real-data-and-workflows`, `frontend-unit`, `frontend-lint-and-types` and `docker-build`), `e2e-select` beside them and CodeQL's three; the shards, five at most, once `e2e-select` is done; `python-advisories` and `impeccable-detect` only once `real-data-and-workflows`, under a minute, is done; and `e2e` only once the shards are done.
A push to `main` asks for the six short jobs, the five shards and CodeQL's three at its start, 14, then `python-advisories` and `e2e` as above, 16 in all.
A trial commit's run asks for the same with no `python-advisories`, 15 in all, 14 at once at most.
A [warm push](#which-suite-a-run-runs) to `dev` asks for three, `suite` then `warm-caches` and `python-advisories`, and CodeQL's three; a whole-suite push to `dev` asks for `suite` first, then the six short jobs and the five shards, then `python-advisories` once `real-data-and-workflows` is done and `e2e` once the shards are done.
A [nightly run](#the-nightly-test-map) asks for `suite` and `e2e-retries`, then the five shards and `python-advisories`, then `test-map`, seven at once at most; one whose commit has a map asks for `suite` and `e2e-retries`, then `python-advisories`.
That is why the six short checks (drift, the comment check, the real-data scan with gitleaks, zizmor offline, zizmor online and actionlint) are steps of `knowledge-graph` and `real-data-and-workflows`: as jobs of their own, the five that existed made one run at ten shards ask for 24, more than the account runs at once, and the comment check would have made it 25.
`python-advisories` is a job of its own, since a step's failure would fail a required check, so it waits for `real-data-and-workflows` instead, and takes the runner that job leaves.
`impeccable-detect` waits for it too, and runs on pull requests alone: the two jobs together would have made the first minute of a pull request's run into `dev` ask for 12 jobs, not 10, and that run asks for 18 in all, under the account's 20, with or without the wait.
With another run going, shards still wait: on one run at ten shards four shards queued 9 to 12 minutes, and the run ended at 23 minutes while each shard's own time was 10.5 to 12.5.
The matrix lists the shards, and each shard's `total` is `strategy.job-total`, the count of shards the matrix expanded, so the two move together.

## How the workflow is tested

[`scripts/tests/test_ci_suite.py`](../../../scripts/tests/test_ci_suite.py) holds `suite`'s script, the workflow's conditions and the two actions' conditions to what they decide.
It reads `.github/workflows/test.yml` and the actions under `.github/actions/` (`e2e-stack`, `front-end-deps`) as text, since the job that runs it has no YAML library.
It evaluates the workflow's job conditions, some of its step conditions and the actions' conditions over every case they decide, as the runner would, so a test says what a job or step does, not how its condition is written, and it runs steps' shells as the runner runs them (`bash -e`), with a stand-in for the program a step runs where the test scripts its answer.

The cases a job's condition is judged over are each trigger (an event, a ref and a base ref, which only a pull request's run has; a push to another branch starts no run, and `suite` would refuse it all the same), the run cancelled or not, and each end of each job it needs.
`suite` and `e2e-select` set their outputs in their last step, so one that did not succeed set none, and each reads as empty; a `suite` that succeeded printed a word, and a whole decision of `e2e-select` wrote its scope alone.
Some cases cannot happen: a cancelled run takes every end on every trigger, and `e2e-shard` and `real-data-and-workflows` take each of their ends beside every end of another needed job, though their own `if:` decides when they are skipped.
They are judged anyway, since the condition must hold over them.
An empty list of shards skips the job before its matrix expands, since an empty matrix is an error; a skipped or failed `e2e-select` left no list, so the job runs.
Only a pull request's run with a named list may deal a subset: the queue's run, a push and a whole pull request run demand every spec file, whatever `e2e-select` printed.

The evaluator reads references, string literals, brackets, calls of `fromJSON` and the status functions, and the operators `!`, `==`, `!=`, `&&` and `||`, and raises on any other form, on a reference the context lacks and on `success()`, `failure()` or `cancelled()` where it lacks that one.
It reads both sides of `&&` and `||` with no short circuit, so a misspelt reference raises on whichever side it is, and so does a guarded `fromJSON`: `e && fromJSON(e)` raises with `e` empty.
Two rules GitHub's documentation leaves unsaid are assumed: that the order of its table of operators is the precedence, so `!` binds before `==` and `!=`, those before `&&`, and `&&` before `||`, and that `&&` and `||` result in one of their operands.
Truthiness is GitHub's, not Python's, an empty array being truthy, and the runner compares strings without case (it also coerces two values of different types to numbers, which the evaluator does not read); a function's name is read without case and a reference only as written.

`actions/download-artifact` makes a folder for each artifact its pattern matches, except that it unpacks a lone match straight into the path (`artifacts.length === 1`, in its source at the pinned commit), and a run keeps the artifacts of its earlier attempts, the newest of each name; the tests of the `e2e` job run its own steps from the download to the deal's check with the real dealer, so both hold.
The queue audit's step continues on error, so what it needs would be missed in silence: it runs the script from the repository's root, reads `dev`'s newest map with `actions: read`, and diffs the trial commit from its first parent, so its checkout takes both.
`e2e-select`'s `decide` step reads what `affected-specs.py ci` prints with the runner's own `jq`.
`actions/cache/restore` leaves its `cache-hit` output unset, so empty, on a miss.
The `e2e-stack` action is evaluated over each input, each cache's hit or miss, whether the runner lacks packages and whether their install marks the files cacheable; not starting, the packages install only on a miss, which is how their files are made and marked cacheable for the save, and a hit, only looked up, has no files to install.
The `front-end-deps` action has one `npm ci` step, so it runs at most once, and it runs on either cache's miss, so that npm's cache is full for `setup-node`'s post step to save and `node_modules` is whole without it otherwise.

## The e2e stack and its caches

Two composite actions set an `e2e-shard` runner up for Playwright, and fill the caches on a [warm push](#which-suite-a-run-runs)'s `warm-caches`.
[`.github/actions/front-end-deps/action.yml`](../../../.github/actions/front-end-deps/action.yml) sets up the Node `.nvmrc` pins and fills `front-end/node_modules`; it runs first, since with no `front-end/node_modules` on the host Docker (as root) creates the anonymous volume's mountpoint there root-owned, and a later `npm ci` fails with `EACCES`.
Its input `fill-npm-cache`, `"false"` unless given, is `"true"` for `warm-caches` alone, on npm's cache's miss: `npm ci` then runs on a hit too, and the restore only looks the key up, so a hit downloads nothing for `npm ci` to install over.
[`.github/actions/e2e-stack/action.yml`](../../../.github/actions/e2e-stack/action.yml) first points Docker at [a mirror of Docker Hub](#where-ci-gets-docker-hubs-images), then installs Chromium and [the system packages it needs](#chromiums-system-packages), gets the stack's two images, pulls `mongo:7` and `mongo-express:1.0.2` ([from the mirror](#where-ci-gets-docker-hubs-images)) with [`scripts/pull-registry-images.sh`](../../../scripts/pull-registry-images.sh), which retries only that pull, 6 times, 10 seconds apart, because a transient registry 500 once failed a shard outright, so a stack that genuinely fails to start fails the job at once, then starts the stack and seeds it.
Its input `start`, `"true"` unless given, is `"false"` for `warm-caches` alone: the three restores then only look their key up (`lookup-only`), so a hit downloads nothing; Chromium is installed on a miss, and the system packages only on a miss too, since installing them is how [`chromium-packages.sh`](#chromiums-system-packages) makes their files and marks them fit to save, and the images' load, the registry pull, the stack and its seed are skipped, while the build of the images and the three saves run on a miss as they do on a shard.
Each `uses:` line calls an action by its path (`./.github/actions/...`) with a `zizmor: ignore[self-repository]`: zizmor asks for GitHub's newer `$/` form, which actionlint 1.7.12, the latest, refuses.

**Dependencies, browsers, system packages and images come from GitHub's Actions cache, keyed on what decides them.**

| Cache                                                                                                          | Key                                                                                                                                                                            | On a hit                          | On a miss                                                       |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- | --------------------------------------------------------------- |
| `front-end/node_modules`                                                                                       | `front-end-node-modules-<os>-<arch>-<hash>`, the hash of `.nvmrc` and `package-lock.json`                                                                                      | nothing more                      | `npm ci`                                                        |
| Playwright's browsers, `~/.cache/ms-playwright`                                                                | `playwright-chromium-<os>-<arch>-<version>`, the version `npx playwright --version` prints, which `package-lock.json` decides                                                  | nothing more                      | `npx playwright install chromium`                               |
| the `.deb` files of the system packages Chromium needs that the runner lacks, `$RUNNER_TEMP/chromium-packages` | `chromium-packages-<os>-<arch>-<hash>`, the hash of the runner's Ubuntu release and of each package with the version the runner's package lists would install                  | installed from the files, offline | downloaded from Ubuntu's mirrors, then installed from the files |
| the back end's and front end's images, as one `docker save` archive                                            | `e2e-images-<os>-<arch>-<backend tag>-<frontend tag>`, the tags [`scripts/image-tags.sh`](../../../scripts/image-tags.sh) prints, a hash of the files each image is built from | `docker load`                     | `docker compose build`                                          |

The source is not in the images' key: an image's `COPY` of the source is stale on a hit, and the compose file's bind mounts of `back-end/` and `front-end/` put the checked-out source over it, while the front end's `node_modules` volume is filled from the image, whose `package-lock.json` is in the key.
That is the rule by which every worktree and `nm-test.sh` stack shares its images ([below](#the-no-mistakes-gate)).
Only one job of a run saves (`save-cache` and `save-caches`), and only what it did not restore, so the shards never race to write one key: shard 1 of a pull request's run, of a whole-suite push's or of a nightly run's, and `warm-caches` on a warm push, which also saves npm's cache, the setup-node cache `frontend-unit` and `frontend-lint-and-types` read; the first run of a new key installs and builds on every shard, as before.
`docker-build` never uses the cache: it builds both images from nothing on every run, so a base image or a dependency that no longer builds still fails it.
A cache written on `dev` is read by every pull request; one written on a pull request's run only by that pull request's later runs.
A trial commit's shards read `dev`'s, the default branch's, and save none: a cache written on its queue branch would be read by no other run.
The four caches are about 680 MB together (the images' archive about 340, the browsers about 280, `node_modules` about 40, the packages about 22), the first three saved once by each pull request that changes a key's files and runs a shard and the packages once for each runner image that moves their versions, against the repository's 10 GB of Actions cache, which GitHub evicts least recently used first and after 7 days unread.

### Where CI gets Docker Hub's images

**Every image CI pulls from Docker Hub comes through Google's public mirror of it, `mirror.gcr.io`**, which needs no account and no secret, so a pull counts against Docker Hub's limit on anonymous pulls only when the mirror could not give the image.
Docker Hub counts an anonymous pull against the address of the runner, which a GitHub-hosted runner shares with every other job on it, and once refused a run's pulls of `mongo:7` and `mongo-express` with `429 Too Many Requests` past the pull step's retries.
Four images come from Docker Hub: `mongo:7` (the stack's and the `backend` job's), `mongo-express:1.0.2` (the stack's), `python:3.12-slim` and `node:24.22.1-alpine` (the base images of the back end's and the front end's Dockerfiles).
The `e2e-stack` action's first step and `docker-build`'s step before its build run [`scripts/use-docker-hub-mirror.sh`](../../../scripts/use-docker-hub-mirror.sh), which puts the mirror first in the daemon's `registry-mirrors` (`/etc/docker/daemon.json`, keeping what is there), restarts the daemon and fails unless `docker info` then reports the mirror, naming it in the step's log: from then on every pull and every `FROM` is asked of the mirror first, and of Docker Hub itself only when the mirror could not give the image.
The `backend` job's `mongodb` service is the one image no step can redirect, since the runner pulls a service's image before the first step, so its `image` names the mirror (`mirror.gcr.io/library/mongo:7`).
A pull that Docker Hub still refuses for its limit, because the mirror could not give the image, fails the stack's pull step, whose [`scripts/pull-registry-images.sh`](../../../scripts/pull-registry-images.sh) then annotates the run to say so and that nothing is wrong with the change, when the last try's output carries `toomanyrequests` or `429 Too Many Requests`.
Local stacks pull from Docker Hub as they always did, `docker-compose.yml` naming `mongo:7` and `mongo-express:1.0.2`: the script rewrites a daemon's settings and is for a CI runner alone.
`mongo-express` is pinned to 1.0.2, the release `latest` was, so no new release changes a stack unasked.

### Chromium's system packages

**A shard installs Chromium's system packages without Ubuntu's apt mirrors whenever the cache has them and they install**, so an outage of the mirrors, of minutes or of hours, fails no such shard.
GitHub's Ubuntu runner has most of the packages Playwright's Chromium needs; on `ubuntu-26.04` it lacks only nine, fonts and their tools, about 22 MB.
[`scripts/chromium-packages.sh`](../../../scripts/chromium-packages.sh) `missing` asks Playwright which are missing (`npx playwright install-deps --dry-run chromium`, which simulates the install with `apt-get` against the runner's own package lists, offline), and its `install` puts their `.deb` files from the cache in apt's own archive directory and installs them with `apt-get install --no-download`, which checks each against the package lists and fails before it changes anything if a file it needs is not there, then asks Playwright again and fails the job if any is still missing.
The key is the runner's release and each package it lacks with the version its package lists would install, read by a second simulation, and only on a new key, such as a runner image whose lists move a font to a new version, are the files downloaded: at those versions, or, when the mirrors no longer have them, at those of lists refreshed from the mirrors (`apt-get update`), which are then not saved, since they are not the key's.
That download, with its refresh, is tried 6 times, a minute apart, and each call to the mirrors is cut at 2 minutes (`timeout 120`), so on a new key's run a shard waits out an outage of at least 5 minutes, its pauses, and the download gives up within 41: 6 tries of at most 3 calls, and the pauses; [`scripts/tests/test_chromium_packages.py`](../../../scripts/tests/test_chromium_packages.py) holds those bounds, and that a hit reaches no mirror, with fakes of `npx`, `sudo`, `apt-get`, `apt-config`, `dpkg-deb`, `timeout` and `sleep`.
Cached files that do not install are passed over for an install from the mirrors, under the same retry, and are not saved: its download (`apt-get update`, then `apt-get install --download-only`) gives up within 29 minutes, 6 tries of 2 calls and the pauses, and dpkg's part, which runs offline (`--no-download`), is never cut, since a cut there could leave dpkg interrupted.
When Playwright cannot say which packages are missing, as with no package lists, `missing` refreshes the lists under the same retry first, which gives up within 17 minutes, 6 calls and the pauses, so a shard's worst case is about 87 minutes.
No shard runs `npx playwright install-deps chromium` or `--with-deps`: each refreshes the package lists and fetches the packages from the mirrors on every run, with no retry.

## The bundle budget

**CI fails a pull request whose entry JavaScript grows past a set gzipped size.**
The entry JavaScript is what a first visit downloads before any page paints: the module script `dist/index.html` loads and every chunk it preloads, not a route's lazily loaded chunk.
[`front-end/scripts/bundle-budget.ts`](../../../front-end/scripts/bundle-budget.ts) (`npm run bundle-budget`, after `npm run build-only`) gzips each at level 9, prints every chunk's size and the total against the limit on every run, and exits non-zero above it.
It runs in the required `frontend-lint-and-types` job and in `nm-test.sh`, both on a build made with `VITE_ALLOW_INSECURE_LOCAL_DEV=true`, since the bundle is measured and never deployed; CI's sets no site key and no `VITE_FLASK_HOST`, and builds by the hatch's two warnings.
Vue, its router and Pinia are the entry's chunk named `vue` ([`vite.config.ts`](../../../front-end/vite.config.ts)); before T263 the build named that chunk `_plugin-vue_export-helper`, after the Vue plugin's component helper it held.

The limit is `LIMIT_GZIP_BYTES` in that script, set a few KB above the total measured when it landed (101831 B against 105000 B, T76), lowered when the total fell (85740 B against 89000 B, T84, when vuedraggable stopped bringing a second Vue), and raised when growth was meant (89427 B against 92000 B, T161, the request's failure kinds, the 401 interceptor, the sign-in guard's `next` and the shell's notice for a page that could not be opened, which run before any route renders; 92032 B against 95000 B, T200, `AppDialog`'s widths, scrolling body, edge shades and tray), and lowered again when the floorplan beta went (83879 B against 94000 B, T257, its store no longer imported by `main.ts`).
It landed because nothing noticed `main.ts` installing vue-konva for the whole app, which put the floorplan canvas library on every page, `/login` included, for about 60 KB gzipped.
**Raise the limit only on purpose**: in the same pull request as the code that needs it, saying there what the extra bytes buy, and still a few KB above the new total so the next unplanned growth fails.
The first fix to try is a lazily loaded route or component, which keeps the code out of the entry.

## No string evaluated as script

**CI fails a build any of whose JavaScript calls `eval` or the `Function` constructor.**
The front end's [Content-Security-Policy](../conventions/security-invariants.md#security-headers) has no `'unsafe-eval'`, so the browser refuses such a call, and a refusal in production reaches Sentry, once the build sets `VITE_SENTRY_DSN`, only as a policy violation, after it has broken the tab it ran in ([error tracking](../modules/error-tracking.md#the-front-end)): the build is where a new one is caught first.
[`front-end/scripts/no-eval.ts`](../../../front-end/scripts/no-eval.ts) (`npm run no-eval`, after `npm run build-only`) reads every `.js` file under `dist/assets/`, prints each call with its file and a little context, and exits non-zero on any; it runs right after the bundle budget, on the same build, in `frontend-lint-and-types` and in `nm-test.sh`.
A call counts when `eval(` or `Function(` stands on its own, `new Function(` included, not as a member's call, nor as a regular expression's group such as `/Function(?:Expression)/`.
The first one it would have caught was vuedraggable's UMD build, whose bundled core-js finds the global object with `Function('return this')()` and whose `require("vue")` pulled in a second Vue with its template compiler; `vite.config.ts` resolves `vuedraggable` to the ES source the package publishes beside its builds, which has neither.

## No development page in the build

**A production build fails when any module of the component library is in it.**
The [component library](../modules/component-library.md) is a development build's only, reached through the router's `if (import.meta.env.DEV)` block, which `vite build` makes dead code.
`noDevModules`, a plugin in [`front-end/vite.config.ts`](../../../front-end/vite.config.ts), reads the modules of every chunk a production build emits and fails the build on any under `src/dev/`, naming each chunk and module; so `npm run build-only` fails in `frontend-lint-and-types` and in `nm-test.sh`, and so would a deploy's build.
It reads modules, not text, so a shipped file that imports the fixture or a part by any path is caught, as the router's block kept alive is; [`theComponentLibraryNeverShips.test.ts`](../../../front-end/src/__tests__/theComponentLibraryNeverShips.test.ts) builds a shipped module importing the fixture with the project's own configuration and finds the build refused.
Vite resolves a module's id through symbolic links, so the plugin matches it against the real path of `src/dev/`, and the test builds that import once more with `front-end/` reached through a link to the checkout, as a linked home or workspace folder reaches it.

## The back end's ruff gate

**CI fails a back-end change that adds an unused import or variable, a blank-line slip or whitespace on a blank line, or a line past 100 characters.**
[`scripts/ruff_gate.py`](../../../scripts/ruff_gate.py) runs the ruff the dev lock pins (`back-end/requirements-dev.in`) with [`back-end/ruff.toml`](../../../back-end/ruff.toml), and exits non-zero on any hit.
It reads that `ruff==` pin first, and exits 2 naming both versions when the python's own `ruff --version` is another, since another ruff may flag other lines under the preview rules.
It is `python ../scripts/ruff_gate.py` in the `backend` job, between the lock check and pytest, [`nm-test.sh`](../../../scripts/nm-test.sh) runs it, and [the gate's lint step](#the-gates-lint-step) runs it when a branch changes a back-end `.py` file, `ruff.toml`, the baseline, `requirements-dev.in`, which pins ruff, or the gate script.
It only checks: it rewrites no Python file, and `ruff format` is not used.

Each rule is there because reviews kept finding what it names:

| rule   | what it bans                                      | why                                                                                           |
| ------ | ------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `F401` | an import nothing uses                            | a dead import hides what a module depends on, and keeps a removed feature's module loaded     |
| `F841` | a local variable assigned and never read          | the value is a call whose result was meant to be used, or a leftover of code that was removed |
| `E302` | fewer than two blank lines before a top-level def | the file's one visible rhythm; reviews spent comments on it                                   |
| `E303` | too many blank lines                              | as `E302`                                                                                     |
| `E305` | fewer than two blank lines after a top-level def  | as `E302`                                                                                     |
| `W293` | a blank line holding spaces                       | invisible in a review, and a diff that changes only it hides the real change                  |
| `E501` | a line past 100 characters, held to a baseline    | a long line reads badly in a diff, but the lines already past 100 are not rewritten here      |

`E302`, `E303` and `E305` are pycodestyle's blank-line rules, which ruff holds in preview, so the config turns preview on with `explicit-preview-rules`: only a rule it names leaves preview.
`E501` is not in `ruff.toml`'s `select`: the gate holds it against [`back-end/ruff-e501-baseline.json`](../../../back-end/ruff-e501-baseline.json), which lists each file's long lines as their lengths, longest first.
A line past 100 that the baseline does not list, or one longer than the baseline's, fails; so does a baseline that lists a line since shortened or removed, so the baseline only shrinks.
It holds lengths, not line numbers, so moving a long line, or editing the lines around it, never touches it.
To shrink it after shortening a long line, run `python scripts/ruff_gate.py --update`, which rewrites the baseline from the files as they are, but only when each file's long lines are lengths the old baseline lists for that file, each as many times as it lists it, so an update can only drop entries.
A line shortened but still past 100 is not one of them: break it to 100 or less, else `--update` refuses, naming the line, which also stops a new long line taking the place of a longer one removed from the same file.
[`scripts/tests/test_ruff_gate.py`](../../../scripts/tests/test_ruff_gate.py) seeds each rule's hit in a throwaway tree and holds that the gate fails on it, so a rule cannot be dropped from the config unseen.

## The constructs reviews kept finding

**`lint:check` fails a front-end change that adds one of four constructs, each refused by a rule of [`front-end/eslint.config.ts`](../../../front-end/eslint.config.ts) whose message names what to use instead.**
They are refused by `no-restricted-syntax`, `no-restricted-globals` and `no-restricted-properties`, set so that no two config objects naming the same rule both match a file, because a rule named in two objects that both match a file does not merge: the later one replaces the earlier.
[`theLintRefusesWhatReviewsKeepFinding.test.ts`](../../../front-end/src/__tests__/theLintRefusesWhatReviewsKeepFinding.test.ts) lints, with the config itself, a seeded hit of each, and holds that each place a rule lets through is left alone.
A unit test may import `plainAxios` to spy on it, which `tests-take-no-axios-client` leaves alone.

| rule                                       | where it applies                                                                                                                          | what it bans                                                                                                    | what to use                                                                                                                                                                          |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `app/axios-stays-in-the-api-utilities`     | `src/**` but `utils/api.ts`, the unit tests and the six files of the next row                                                             | importing axios's values (`import type` is free), and importing `plainAxios`, which is axios under another name | `api` to send                                                                                                                                                                        |
| `app/plain-axios-stays-in-six-files`       | `App.vue`, `utils/siteAdmin.ts`, `LoginView.vue`, `EmailVerificationView.vue`, `PasswordResetRequestView.vue` and `PasswordResetView.vue` | importing axios's values (`plainAxios` is theirs)                                                               | `plainAxios` for sign-in, email verification, password reset and the session probe, which must not use `api`                                                                         |
| `app/tests-take-no-axios-client`           | the unit tests                                                                                                                            | importing axios's client; `AxiosError` and `AxiosHeaders` stay free                                             | the spied `api` of `utils/api.ts`                                                                                                                                                    |
| (each of the three above)                  | the same files                                                                                                                            | `isAxiosError`, imported or reached as a member                                                                 | `isRequestFailure(err)`, `getApiErrorStatus(err)` or `getApiErrorMessage(err, fallback)`                                                                                             |
| `app/local-storage-stays-in-its-utilities` | `src/**` but the unit tests and the four utilities that keep a value                                                                      | `localStorage`, bare or as `window.` or `globalThis.` property                                                  | `signedInEmail` and `rememberSignedIn`, `lastMarket`, `sessionEnded` or `layoutViewChoices`                                                                                          |
| `app/e2e-finds-by-what-a-person-sees`      | `e2e/**`                                                                                                                                  | `locator('.some-class')` (a string or template starting with a class)                                           | `getByTestId`, or a `data-*` attribute for a state, or where a node's exceptions say, `getByRole`, `getByLabel` or `getByText`; or a helper in `e2e/helpers/` that names the element |

Why each:

- **Axios** reaches the server by one door, so the one place that holds the session cookie, the body-size refusal, the session-end handling and the error shape is `utils/api.ts`.
  `plainAxios` is the same axios without those defaults, so only the six files of the table's second row may import it.
  A screen that imports axios or `plainAxios`, or asks `isAxiosError`, skips them, and reads a failure by a shape the next axios release may change; see [an exception never reaches a client](../conventions/an-exception-never-reaches-a-client.md).
- **`localStorage`** is read and written through the utility that names what it keeps, so a key is cleared where it was set, and a screen that reaches for it writes a key nothing else knows to clear.
  A test seeds and inspects storage as a browser's user would, so tests are out of the rule.
- **A class selector in e2e** fails the day a style is renamed and says nothing of what the page shows.
  Find the element by its `data-testid`, or by a `data-*` attribute for a state it shows, such as `data-open` or `data-forward`, and by role or name only where [E2E patterns](e2e-patterns.md#selectors-and-page-objects) says that node's exceptions allow, so a style change cannot break a spec.
  The picker's parts, which a spec reads often, are in [`e2e/helpers/pickerParts.ts`](../../../front-end/e2e/helpers/pickerParts.ts); see [E2E patterns](e2e-patterns.md).

The same config holds the copy rules, those of the local `smells` plugin of [`front-end/eslint/`](../../../front-end/eslint/) and eslint-plugin-vue's `vue/no-restricted-class`, in two objects of their own that set none of the rules above.
[Copy carries no AI tells](../conventions/copy-carries-no-ai-tells.md) lists what they refuse.

It holds the button rule too, `buttons/shared-style`, from the local `buttons` plugin of the same folder, in an object of its own, `app/buttons-wear-a-shared-style`: a button that wears none of the shared styles fails.
The places that stood when the rule came are counted by file in ESLint's own list, `front-end/eslint-suppressions.json`, which `lint:check` reads with no flag, so a file with one more fails, and so does a file with one fewer until the list is pruned.
[Every button wears a shared style](../conventions/every-button-wears-a-shared-style.md) says how to shorten the list and how to settle a conflict in it.

## CodeQL

[`.github/workflows/codeql.yml`](../../../.github/workflows/codeql.yml), CodeQL's advanced setup, analyses `actions`, `javascript-typescript` and `python` with the default suite and no config, on every pull request and push to `dev` or `main`, every [trial commit](#a-merge-queues-trial-commit) for `dev`, and weekly on `dev`.
Its one job, `analyze`, makes an `Analyze (actions)`, an `Analyze (javascript-typescript)` and an `Analyze (python)` check, one runner each, none needing a build (`build-mode: none`), and sets each analysis's category to the default setup's, `/language:<language>`, so the alerts the default setup found and their dismissals carry over.
Its token has `contents: read`, `security-events: write` for the upload and `actions: read`, its actions are pinned as [the Test workflow's](#ci) are, and its concurrency is the Test workflow's rule.
It is the automated backstop for [a request value is a string](../conventions/a-request-value-is-a-string.md) (`py/nosql-injection`) and [an exception never reaches a client](../conventions/an-exception-never-reaches-a-client.md) (`py/stack-trace-exposure`).

**The three `Analyze (<language>)` checks are required on `dev`**, from GitHub Actions, so an analysis runs and passes on every trial commit before it merges.
GitHub's CodeQL default setup, a repository setting, runs nothing on a trial commit, and must stay off: while it is configured, GitHub refuses the workflow's uploads.
A pull request also gets a `CodeQL` check from `github-advanced-security` that reports the alerts new in the code it changed; it is not required, since GitHub posts it only on a pull request, so a queue requiring it would wait on every trial commit until the entry timed out.
**`dev`'s ruleset's `code_scanning` rule holds the alert bar instead**: a pull request that brings in a new security alert of medium severity or above (`security_alerts_threshold` `medium_or_higher`), or a new standard alert of severity error (`alerts_threshold` `errors`), cannot enter the queue.
Security alerts are held from medium, below GitHub's default of high, because `py/stack-trace-exposure` is a medium; standard alerts, which have a rule severity rather than a security one, at errors only.
`main`'s six checks are unchanged: nearly every commit reaches `main` by [promotion](../../RELEASING.md#how-a-promotion-proves-itself) from `dev`, where it has already been analysed, and the others are the Release PR, merged with `--admin`, and a [hotfix](../../RELEASING.md#hotfixes).
The workflow analyses `main` too, on every pull request and push to it, though `main`'s rules require none of its checks: a hotfix's pull request into `main` is analysed before it merges, and `main`'s alerts stay current, as under the default setup.

## Dependabot

[`.github/dependabot.yml`](../../../.github/dependabot.yml) has Dependabot open version-update pull requests weekly, for `npm` in `front-end/` and for the `github-actions` of the workflows and of the composite actions under `.github/actions/` (`directories`).
It has no `pip` entry: the back end's hashed locks are written by `uv` through `scripts/lock-backend-requirements.sh` ([the locks](../../TECH_STACK.md#python-dependencies-are-locked)), and that Dependabot writes them as the script does is unverified, so a back-end version bump is made by hand with the script.
A known advisory against a back-end lock, other than the one `python-advisories` ignores, is caught by [`python-advisories`](#ci) instead, on every pull request, every push to `dev` and `main` and every nightly run.
Dependabot alerts, and the security-update toggle, are repository settings, not this file: they follow the dependency graph, so a `pip` security update can still arrive as a pull request; make it with the script rather than merging Dependabot's lock edits.

**Its pull requests target `dev`**, the default branch, and their titles are Conventional Commits that release-please reads:

| Updates                       | Title                  |
| ----------------------------- | ---------------------- |
| an npm production dependency  | `fix(deps): ...`       |
| an npm development dependency | `chore(deps-dev): ...` |
| a GitHub Action               | `ci(deps): ...`        |

The release effect of each type is the one in [RELEASING.md](../../RELEASING.md#conventional-commits); the npm split by dependency type keeps a tooling bump from carrying a `fix` title.
A week's minor and patch bumps come as one pull request per group (npm production, npm development, Actions), so CI runs once for each; a major bump comes on its own.
**A new release waits a week** (`cooldown: default-days: 7` on both updaters) before Dependabot proposes it, so a bad release has time to be pulled before CI runs it.
Security updates are not delayed: GitHub applies no cooldown to them.
The Actions updater bumps the workflows' and the composite actions' SHA pins and the version comments beside them.
A major the project cannot take yet is held with an `ignore` entry in the file, whose comment gives the reason, any upstream issues and when to try again, so next week's batch does not reopen it.
The holds today:

- `typescript` 7: 7.0 ships no JavaScript API, so `vue-tsc` and typescript-eslint cannot run on it.
- `@types/node` 25 and later: the types follow the Node major `.nvmrc` pins, 24, and move with that pin ([Node and npm are pinned](../../TECH_STACK.md#node-and-npm-are-pinned)), so a type check never accepts an API the running Node lacks.

A transitive dependency the project needs at a major its dependents do not ask for yet is held by `overrides` in `front-end/package.json`: today minimatch 11 ([the development tools](../../TECH_STACK.md#development-tools)).

The component kit's and icon font's next majors were held too, for their proprietary licence, until T45 removed both packages ([ADR 0015](../../adr/0015-the-app-owns-its-components.md)).

For these ecosystems, security updates take the same titles, and always target the default branch.

**Dependabot's pull requests bypass the no-mistakes gate**: CI's required checks are their gate, and a person reads each before merging it.
A bump to a described file fails the required `knowledge-graph` check on its drift step: `front-end/package.json` for [TECH_STACK.md](../../TECH_STACK.md), a workflow for this node and [RELEASING.md](../../RELEASING.md).
That holds the pull request until someone re-reads each affected node and pushes an empty commit to its branch whose message carries a `Verified: <path>` trailer for each ([the drift warning](../../README.md#the-checks)).

## The no-mistakes gate

[`.no-mistakes.yaml`](../../../.no-mistakes.yaml) sets `allow_repo_commands: true` and three commands: `prepare: ./scripts/nm-lint.sh --prepare`, `test: ./scripts/nm-test.sh --real-data-only` and `lint: ./scripts/nm-lint.sh` ([the lint step](#the-gates-lint-step)).
**The gate reads `allow_repo_commands` only from the repository's default branch, `dev`**, so a pushed branch cannot turn it on for itself; with it on, as `dev` has it, the gate runs the pushed branch's own `commands`, not `dev`'s.
That is safe here only because every branch pushed through the gate is the team's own: the no-mistakes [repo config reference](https://kunchenguid.github.io/no-mistakes/reference/repo-config/) says to leave it `false` for a repository that accepts contributions.

**The gate leaves every suite to CI: its test step runs only the real-data checks.**
The test step runs its command first as a baseline, and its agent then tests the change from a user's side as before; the baseline runs the [real-data check](../conventions/security-invariants.md#real-data-never-leaves-the-pc) on the branch's commits since `origin/dev` and on every file of the tree at `HEAD`, and fails the step on a finding.
That check stays because the gate pushes the branch to a public repository, and the real-data steps of CI's `real-data-and-workflows` read it only once it is published.
The suites went: until T294 the baseline was `--skip-e2e`, every suite but Playwright, the same suites CI's required jobs run, part of a test step whose median was 8.1 minutes, and it failed none of 241 gate runs from 2026-10-26 to 11-11; a failing unit test now shows in CI a few minutes after the push instead of in the gate.
Playwright had left the gate before (T47): on the laptop it was about 90% of the test step (22 minutes on a quiet machine, 46 to 65 under the team's load, and red on load alone in 3 of 8 runs), and CI then ran the same specs again.
So a pull request opens before any suite has passed on it; nothing merges red, because the suites' jobs are required, and a red one is the gate's red to fix.

[`scripts/nm-test.sh`](../../../scripts/nm-test.sh) is the runner the gate invokes, and anyone may run it.
With `--real-data-only`, as the gate runs it, it runs the two real-data checks, ends with `nm-test: --real-data-only: no suite run; CI runs them.` and makes no virtual environment, installs nothing and starts no stack.
With `--skip-e2e` it stops after Vitest, the build (which refuses [a development page](#no-development-page-in-the-build)), the [bundle budget](#the-bundle-budget) and [the eval check](#no-string-evaluated-as-script) with one line, `nm-test: --skip-e2e: Playwright is left to CI's e2e shards; no stack started.`, and starts no stack, sets no teardown trap and takes no heavy-run lock; without it, it runs everything below.
It runs, in order, the real-data check on the branch's commits since `origin/dev` and then on every file of the tree at `HEAD` (before anything else, and failing the run on a finding, since the gate pushes the branch), the scripts' tests and the knowledge graph's `check`, back-end pytest (installing `requirements.txt`, the floorplan solver's and the dev requirements, then re-locking them as CI does), the steps of `frontend-lint-and-types` before its build, in its order (a check that the Node is `.nvmrc`'s, which fails with `nm-test: ERROR: Node is <found>, not <pinned> (.nvmrc); run nvm use`, `npm ci --engine-strict`, the lockfile check, which leaves what npm wrote in the worktree to read, `format:check`, `lint:check`, `lint:css`, `design-md:check` and `type-check`, then `Frontend lint and types: OK`), front-end Vitest, a `vite build` held to the bundle budget and checked for no string evaluated as script, and Playwright against a Docker stack of its own, with `DISABLE_CAPTCHA`, `DISABLE_EMAIL`, `DISCORD_FAKE` and `CLIENT_DOCUMENT_FAKE` set.
Its Python is `PYTHON_CMD`, else `python3.12` (`back-end/.python-version`), else `python3`, and it installs nothing into that Python: it makes a virtual environment of its own from it, installs there, and a guard deletes it once the run is gone, since a uv- or distro-managed Python refuses `pip install` outright (PEP 668).
Its stack is isolated: a unique `COMPOSE_PROJECT_NAME` (`nmtest-<pid>`), and host ports Docker assigns as the stack starts (`TH_PORTS=auto`, [below](#stack-identity)), so two runs started together can never race for one port, as runs that each probed for a free port before starting could.
Once the stack is up, the run reads its ports back with `th-compose.sh ports` and exports them for `seed_fixture.sh` and Playwright.
mongo-express is not started (it is in the overlay's `tools` profile).
It builds no image of its own: its stack runs the images every worktree and `nm-test.sh` stack with the same dependencies shares, `conventioner/backend:<tag>` and `conventioner/frontend:<tag>`, each tag a hash of the files its image is built from ([`scripts/image-tags.sh`](../../../scripts/image-tags.sh)), and `th-compose.sh ensure-images` builds one only when no image has its tag yet, so a run whose dependencies did not change builds nothing.
The source reaches the containers through the bind mounts, so the images do not depend on it.
It labels its stack `TEAM_KIND=gate`, the value the team's reaper reads, kept although only a run with neither switch starts a stack and the gate's own runs start none; it also sets `TEAM_WORKTREE` (its repository root), `TEAM_EXPIRES` (two hours after its start) and, only when `TEAM_TASK` is set, `TEAM_OWNER=agent-team`; the [worktree overlay](../../../scripts/README-treehouse.md) puts those labels on every container, volume and network, with `restart: "no"`, no bind mount that creates its missing source, every port on `127.0.0.1` and each service within its memory, CPU and process limits ([measured](../../TESTING.md#stack-limits)).

**A run's stack is gone within a minute, however the run ends.**

| The run                                                                  | What tears its stack down                                                                                                            |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| passes, fails, or is sent `SIGTERM`                                      | the `EXIT` trap: it saves the back end's and front end's logs to `.stack-logs/`, then `down -v --remove-orphans`, printing any error |
| is aborted by the gate (`SIGTERM`, then `SIGKILL`, to its process group) | the teardown guard, since the `SIGKILL` kills the trap's own `docker` commands                                                       |
| is sent `SIGKILL`                                                        | the teardown guard, since nothing of the script runs after it                                                                        |

The teardown guard is a subshell that `nm-test.sh` starts with job control just before `up`, so it has a process group of its own and the gate's group kill misses it.
It waits for the run's process to be gone, then runs `docker compose -p <project> down -v --remove-orphans` (no compose file, as the gate may already be deleting the worktree), up to three times, until no container, volume or network of the project is left; after a normal exit it finds nothing left.
It writes to `.stack-logs/<project>-guard.log`, not to the run's output, so it holds nothing of the gate's open once the run is over.
Should both fail, the stack's `expires` label tells the team's reaper it may remove it.
A second guard, started the moment the run makes its virtual environment (`$TMPDIR/nmtest-<pid>-venv.*`), removes it once the run is gone, so a run killed in any phase leaves nothing behind.

**Runs take turns for their E2E phase, one at a time on a machine, and with the machine's other heavy runs.**
A stack starting or stopping creates or removes a Docker network, which changes the host's networks under every browser on the machine, and another run's Playwright then fails with `net::ERR_NETWORK_CHANGED`.
So from just after its images are built until its teardown is done, `nm-test.sh` holds an exclusive kernel lock on `$HOME/.local/state/agent-team/heavy.lock` ([`scripts/e2e-lock.sh`](../../../scripts/e2e-lock.sh)), taken with `flock` on one of its file descriptors, or with Python's `fcntl` where `flock` is missing.
That file is the machine's heavy-run lock, which the agent team's `team-heavy run` takes for each heavy command it runs (its own test suite, a project's local checks), so an E2E phase waits for such a command and such a command waits for an E2E phase; the path is under `$HOME` whatever `XDG_STATE_HOME` says, as `team-heavy` has it.
The kernel releases it when the last process holding that descriptor is gone: the run, and the teardown guard it starts just after taking it, so a killed run keeps the lock until its stack is down and a waiting run never starts beside a stack still being removed.
Every other command of the E2E phase (`up`, `seed_fixture.sh`, Playwright) runs with the descriptor closed, so a process one of them leaves behind, such as a browser, never keeps the lock.
The rest of the run (the knowledge graph, the back end's and the front end's unit tests, building a shared image whose dependencies changed) runs beside other runs.
A run that finds the lock held prints `nm-test: waiting for the heavy-run lock since <time>, held by <the holder's line>`, and `nm-test: has the heavy-run lock at <time>` once it has it; after 45 minutes without it the run fails with `no end-to-end slot within 45 minutes`.
Its own line in the file is `conventioner e2e <project> (pid <pid>, <worktree>) since <time>`, which `team-heavy status` prints after `held by`; the worktree after the pid keeps it from reading as a line of `team-heavy`'s own form, `<label> (pid <pid>) since <time>` or `<label> (pid <pid>, T<n>) since <time>`, whose pid the team takes for a `team-heavy`'s.
Under a `team-heavy` run, which sets `TEAM_HEAVY_HELD` for its command and holds the lock until that command ends, `nm-test.sh` takes nothing, since a second take would wait for the run it is part of: it prints `nm-test: under a heavy run, which holds the heavy-run lock for it`, and the lock then goes when that `team-heavy` ends, not when the teardown guard does.
To see who holds it and who waits: `cat ~/.local/state/agent-team/heavy.lock` names the last run to take it, and `lsof ~/.local/state/agent-team/heavy.lock` lists every process with it open, the holder and its guard, and each waiting run with its `flock`.
The lock is the one place T19's `team-capacity run --kind gate:conventioner` is to take over, keeping the lock as the fallback where `team-capacity` is absent; `nm-test.sh` does not call it yet, and the lock can go once the browser is isolated from the host's network changes.
`nm-test.sh` never calls `sudo`: it installs Chromium with `npx playwright install chromium`, never `--with-deps` or `install-deps`, because those run `sudo` with no terminal and each failed attempt counts toward the account's `pam_faillock` lockout; the machine's own package manager provides the system libraries.
CI's [e2e action](#chromiums-system-packages) installs them with `sudo` through `scripts/chromium-packages.sh`, which is correct on GitHub's Ubuntu runners.
What it does not run is CI's alone: `docker compose build`, gitleaks, pip-audit, zizmor, actionlint, the knowledge graph's drift check and CodeQL.

### The gate's lint step

**The lint step runs `comment-check`, then Prettier, ESLint and Stylelint, as the front end pins them, on the files the branch changes, and [the back end's ruff gate](#the-back-ends-ruff-gate) when it changes a back-end Python file, `ruff.toml`, the baseline, `requirements-dev.in`, which pins ruff, or the gate script.**
The gate's run worktree holds tracked files only, so it has no `front-end/node_modules`; with no `lint` command its agent linted in the document step and, finding no ESLint or Prettier there, parked ask-user on every branch that changed a front-end or docs file, or took an ESLint from an uncached `npx` download, which failed to load the config.
So the gate runs `prepare` once a run, before the first of its commands it reaches (the test step's, unless that step is skipped), and keeps the ignored files it makes: [`scripts/nm-lint.sh`](../../../scripts/nm-lint.sh) `--prepare` runs `npm ci --engine-strict --prefer-offline` in `front-end/`, from the machine's npm cache, in about 2 seconds when the cache already holds the lockfile's packages; it also warms uv's cache with the pinned ruff when uv is installed, so the lint step needs no network for it.
Both modes run on the `.nvmrc` Node: the one on `PATH`, else nvm's (`$NVM_DIR/versions/node/v<pinned>/bin`, printing `nm-lint: Node on PATH is <found>; using nvm's <pinned>`), else they fail with `nm-lint: ERROR: Node is <found>, not <pinned> (.nvmrc), and nvm has no <pinned>; run nvm install`.
A failed `prepare` fails the step that ran it, the test step as a rule, before its real-data checks.
The ruff gate runs after `comment-check` and before the front-end tools, when the branch changes one of its files, through `uv run --with ruff==<pin>` or, without uv, a python3 that already has that ruff; with neither it fails the step.

Without a switch the script first runs `comment-check check --base origin/dev` from the repository root, on every run and before it looks for a file to lint, so a branch that changes only back-end code is checked too, and a new comment or a file below its line in `comment-check-baseline.json` fails the step before the push, as CI's `knowledge-graph` job would fail it.
A `comment-check` missing from `PATH` fails the run with `nm-lint: ERROR: comment-check is missing; install the version agent-team's bin/lib/tools.lock pins (team-doctor names it)`, and a `.github/workflows/test.yml` with no `COMMENT_CHECK_VERSION` line fails it with `nm-lint: ERROR: COMMENT_CHECK_VERSION is not in .github/workflows/test.yml`; one whose `comment-check --version` is not the `COMMENT_CHECK_VERSION` of `.github/workflows/test.yml` prints `nm-lint: warning: comment-check is <found>, CI runs <pinned>` and runs on, since CI's pin is the authority and agent-team may raise its own first.
It then takes every file changed since the merge base with `origin/dev` that is still there (committed, staged, edited, or new and not ignored) and is not a symlink, which Prettier refuses when it is named and `format:check` passes over, and from `front-end/` runs Prettier's check on those under `front-end/` and `docs/` and the Markdown files at the root, as `format:check` reads them (skipping a file it has no parser for or `.prettierignore` names), ESLint with `--max-warnings 0` on those under `front-end/` ending `.js`, `.mjs`, `.cjs`, `.ts`, `.mts`, `.cts`, `.tsx` or `.vue` (skipping a file its config ignores), and Stylelint with `--max-warnings 0` on the `.css` and `.vue` files under `front-end/src/`, each the binary in `front-end/node_modules/.bin`, never an `npx` download.
A tool whose config the branch changes (`.prettierrc.json` or `.prettierignore`, `eslint.config.ts`, `eslint-suppressions.json` or a file under `front-end/eslint/`, `stylelint.config.js`), or every tool when it changes `front-end/package.json` or its lockfile, runs its whole npm script instead (`format:check`, `lint:check`, `lint:css`), as [`frontend-lint-and-types`](#ci) does, since such a change may reach any file.
The step also runs `scripts/knowledge_graph.py trailers` on every commit since the merge base, whatever files changed, since the gate's push runs no commit-msg hook: a `Verified:` trailer that names no node, a code file for one, fails it as `trailers`, with the node to name instead, or, for a path no file tracks, the request to correct it to the node's path.
Its refusal names each commit and says its message must be reworded before the push: a later commit that names the node does not clear it, since the named commit still carries the bad trailer.
Each tool with files to check runs even after another fails, `comment-check`, `ruff` and `trailers` among them (each named in the failure line), the run ends `nm-lint: OK` or `nm-lint: FAILED: <the tools that failed>`, and a branch that changes no front-end, docs, root Markdown or back-end Python file runs no tool but `comment-check` and the trailers check (`nm-lint: no changed front-end, docs, root Markdown or back-end Python file to lint`), and still fails when either did.
A failure parks the lint step as auto-fixable, and a fix round has the gate's agent fix the files and run the command again, which cures a `trailers` failure only when it rewords the named commit.
The gate's lint step runs no type-check; CI runs it and every one of these checks again on the whole front end, as `nm-test.sh` does without `--real-data-only`.

## Stack identity

Several stacks run on one machine (the primary checkout, each treehouse worktree, an `nm-test.sh` run), so every script and the E2E suite resolve which stack they mean in one order:

1. **Docker's ports** (`th-compose.sh` only): `COMPOSE_PROJECT_NAME` with `TH_PORTS=auto`, as `nm-test.sh` sets them.
   The wrapper leaves every host port empty (`127.0.0.1::<container port>`), so Docker picks each one as the container starts, and ignores any `TH_*_PORT` the caller set, so the stack's configuration is the same however it is called later.
   After an `up` it prints the assigned ports on stderr as `TH_MONGO_PORT=`, `TH_BACKEND_PORT=` and `TH_FRONTEND_PORT=` lines (and `TH_MONGO_EXPRESS_PORT=` when mongo-express runs).
   Without `COMPOSE_PROJECT_NAME` it refuses, even in a slot.
2. **Explicit variables**: `COMPOSE_PROJECT_NAME` with the `TH_*_PORT` variables, as `nm-test.sh` exports them once its stack is up.
3. **The treehouse slot** read from the path (`/.treehouse/<pool>/<N>/`): project `conventioner-N`, every port offset by `N * 10` ([the treehouse runbook](../../../scripts/README-treehouse.md)).
4. **Otherwise**: [`scripts/th-compose.sh`](../../../scripts/th-compose.sh) fails loud and sends the primary checkout to plain `docker compose`, and [`scripts/seed_fixture.sh`](../../../scripts/seed_fixture.sh) refuses before it touches anything, since it empties the stack's database: the default stack (the primary checkout's, or CI's one stack, which the `e2e` shards seed) takes `--primary`.
   It refuses as well when the environment names only part of a stack (some of `COMPOSE_PROJECT_NAME`, `TH_MONGO_PORT`, `TH_BACKEND_PORT` and `TH_FRONTEND_PORT`, not all), and `--primary` with any of them set or from a treehouse slot, where plain `docker compose` would name the project after the directory, the primary checkout's.
   It once fell back to the primary stack's defaults, and a gate run that seeded before exporting its own stack's ports wiped the primary checkout's local database.

The E2E suite's side is [`front-end/e2e/helpers/stack.ts`](../../../front-end/e2e/helpers/stack.ts), read by `playwright.config.ts`, `fixtures.ts` and [`helpers/containerNames.ts`](../../../front-end/e2e/helpers/containerNames.ts), which every caller that shells into a container reads its name from, `E2E_MONGO_CONTAINER` and `E2E_BACKEND_CONTAINER` overriding it: the explicit variables, then the slot, then `CI` (one stack, named by `COMPOSE_PROJECT_NAME` or the directory), and otherwise it throws rather than guess, because a silent fall back to the primary stack once corrupted shared databases.
That directory is the nearest one, at or above the working directory, that holds `docker-compose.yml`, since CI runs the tests from `front-end/` while Compose runs from the repository root.
`BACKEND_URL`, `FRONTEND_PORT`, `E2E_MONGO_CONTAINER` and `E2E_BACKEND_CONTAINER` override it.
This order is what lets `nm-test.sh` run its stack from a worktree that has no treehouse slot without falling through to the primary stack.
`th-compose.sh ports` prints a running stack's project and ports as `export` lines, read from Docker with `docker compose port` in any of the wrapper's modes, so `eval "$(scripts/th-compose.sh ports)"` gives a shell, `seed_fixture.sh` and the suite the explicit variables of a stack whose ports Docker picked.
It fails when the stack's MongoDB, back end or front end is not running.
