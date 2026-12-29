---
layer: implementation
kind: runbook
describes:
  - .github/workflows/deploy.yml
  - .github/workflows/promote.yml
  - .github/workflows/release-please.yml
  - back-end/app.py#check_public_endpoint_defenses
  - back-end/app.py#healthz
  - back-end/migrations/check_vendor_day_duplicates.py
  - back-end/migrations/create_applications_collection.py
  - back-end/migrations/migrate_application_status.py
  - back-end/migrations/migrate_approve_existing_organizations.py
  - back-end/migrations/migrate_assignment_state.py
  - back-end/migrations/migrate_business_name.py
  - back-end/migrations/migrate_drop_account_organizations.py
  - back-end/migrations/migrate_drop_organization_lists.py
  - back-end/migrations/migrate_is_draft_consistency.py
  - back-end/migrations/migrate_layouts.py
  - back-end/migrations/migrate_market_keys.py
  - back-end/migrations/migrate_owed_day_state.py
  - back-end/migrations/migrate_placement_history.py
  - back-end/migrations/migrate_publishing_to_market_days.py
  - back-end/migrations/migrate_retire_old_sign_in_fields.py
  - back-end/migrations/migrate_roles.py
  - back-end/migrations/migrate_submitted_at_to_iso.py
  - back-end/migrations/migrate_table_code_separator.py
  - back-end/migrations/migrate_table_share_answer.py
  - back-end/migrations/migrate_tier_preference_per_date.py
  - back-end/migrations/migrate_to_one_stage.py
  - back-end/migrations/migrate_to_uuid.py
  - back-end/migrations/migrate_user_emails.py
  - back-end/site_admin.py
  - front-end/vite.config.ts#assertApiHost
  - front-end/vite.config.ts#assertHumanCheckSiteKey
  - front-end/vite.config.ts#assertNoLocalHatchOnVercel
  - front-end/vite.config.ts#buildCommit
  - release-please-config.json
  - scripts/deploy_proof.py
  - scripts/github_runs.py
  - scripts/promote_check.py
---

# Release Process

## Branch Model

This project uses a **dev → main promotion flow**:

- **`dev`** is the default/integration branch.
  All feature branches and bugfix PRs target `dev`.
  CI (`.github/workflows/test.yml`) and CodeQL (`.github/workflows/codeql.yml`) run on every push and PR to `dev`, and on a merge queue's trial commit for it ([CI and the gate](implementation/testing/ci-and-the-gate.md#ci)).
- **`main`** is the deploy-only branch.
  It is deployed only by hand, through the Deploy workflow, and is reached **only** by promoting `dev` → `main` as a deliberate, versioned release.
  Never commit or open PRs directly against `main` (the release-please Release PR and a `hotfix/` PR are the exceptions, [below](#hotfixes)).

**Both branches are protected**: a PR into either needs the `backend`, `frontend-unit`, `frontend-lint-and-types`, `docker-build`, `e2e` and `real-data-and-workflows` checks to pass.
A PR into `dev` also needs `knowledge-graph`, CodeQL's three `Analyze (<language>)` checks and `agent-review`, eleven in all; `main` asks only the six ([CI and the gate](implementation/testing/ci-and-the-gate.md#ci)).
`e2e` passes only when every shard does and [the shards ran each spec file the run owes once](implementation/testing/ci-and-the-gate.md#the-timings-refresh-themselves): every spec file on a trial commit, a pull request into `main`, a push to `main` and a push to `dev` the queue did not test, and on a pull request into `dev` [the spec files the test map names](implementation/testing/ci-and-the-gate.md#what-a-pull-requests-e2e-run-runs), none when it names none, or every one when the selection chose the whole suite.
Branches need not be up to date before merging, because a promotion is only ever made from a commit with a green Test run on it, from `dev`'s merge queue or a push to `dev`, and a PR into `dev` merges through a merge queue, which runs the checks again on the commit it would merge.
`dev`'s is a ruleset with no bypass actor, so it binds admins too: nothing merges into `dev`, the merge of `main` back into it included, without all eleven checks, short of changing the ruleset itself; its code scanning rule holds back a PR with a new CodeQL alert ([CodeQL](implementation/testing/ci-and-the-gate.md#codeql)), and force pushes to it and its deletion are blocked.
`main`'s are two rulesets ([ADR 0027](adr/0027-main-moves-only-through-promote.md)), each targeting `main` alone, and a ruleset rebuilt from these lines holds what it holds now.
"main is promoted or merged" takes a change only through a pull request (Require a pull request before merging, with no approvals, stale approvals dismissed, and the merge, squash and rebase methods all allowed, since the Release PR is merged squashed), except from the Promote workflow's GitHub App, the only actor that may push to `main`, which its bypass list always allows ([how a promotion proves itself](#how-a-promotion-proves-itself)).
"main is tested" requires the six checks from GitHub Actions, with branches not required to be up to date, and blocks force pushes and deletion; the App is not on its bypass list, so the commit it pushes must already have passed the six, as a commit whose Test run from `dev`'s merge queue or a push to `dev` passed has.
"main is tested" has no Require linear history rule, and must not have one while `dev` takes merge commits: every `dev` commit Promote fast-forwards `main` to brings merge commits with it, and GitHub refuses a push that does under that rule ("This branch must not contain merge commits").
The ruleset was first made with that rule, which refused every promotion until Daniel removed it on 2026-11-18.
An admin may bypass both through a pull request only: it is how the Release PR, which gets no CI, is merged (below).
No one pushes to `main` directly, an admin included, so an emergency push means editing a ruleset first.

```
feature/* ──PR──▶ dev ──promotion──▶ main (versioned release) ──by hand──▶ deploy
```

## Conventional Commits

All commits MUST follow [Conventional Commits](https://www.conventionalcommits.org/) to enable automatic versioning.
The commit message format is:

```
<type>(<scope>): <description>

[optional body]
```

**Types and their semver effect:**

| Type                                                                        | Semver Bump       | Example                                        |
| --------------------------------------------------------------------------- | ----------------- | ---------------------------------------------- |
| `fix:`                                                                      | PATCH             | `fix(api): handle null market items`           |
| `feat:`                                                                     | MINOR             | `feat(ui): add drag-and-drop floorplan editor` |
| `feat!:` / `fix!:` (BREAKING CHANGE in body)                                | MAJOR             | `feat!: drop support for legacy schema`        |
| `docs:`, `style:`, `refactor:`, `perf:`, `test:`, `chore:`, `ci:`, `build:` | NONE (no release) | `chore(deps): bump axios to 1.13`              |

## Release Process (Automated)

Release management is handled by [release-please](https://github.com/googleapis/release-please) (GitHub Action `googleapis/release-please-action`, v5) via `.github/workflows/release-please.yml`.
That workflow grants no permissions at its top level; its one job gets `contents: write` (the release commit and its tag), `pull-requests: write` (the Release PR) and `issues: write` (the Release PR's labels), and uses the job's own token, the action's default.
It sets no concurrency limit, so a release run is never cancelled part-way; `main` moves only by hand, so its runs do not pile up.

The release, deploy and promote workflows reference each action by its full commit SHA with the version in a comment beside it (`@<sha> # v7.0.1`), so a moved tag cannot change what they run; Dependabot's `github-actions` updater bumps the SHA and the comment together.
No checkout in them keeps git credentials (`persist-credentials: false`).

### How a Release Happens

1. **Feature work lands on `dev`** through normal PRs with conventional commit messages.
2. **Daniel tells the coordinator that a release is coming**, about an hour before starting Promote, so that [the visual pass](implementation/testing/the-visual-pass.md) can run.
   This is advice: a release never waits for a pass, and a hotfix starts none.
3. **Daniel starts Promote with the sha** of a `dev` commit with a green Test run on it, from `dev`'s merge queue or a push to `dev` ([`.github/workflows/promote.yml`](../.github/workflows/promote.yml)): Actions tab, Promote, Run workflow from `dev`, giving the commit's full 40-character sha, or `gh workflow run promote.yml --ref dev -f commit=<sha>`.
   Promote that commit by its sha, not "whatever `dev` is now": anything merged since has not passed CI as part of that commit.
   The workflow refuses unless the newest of those runs passed, the commit is on `dev`, and `main` is its ancestor, then fast-forwards `main` to it as the Promote App ([how a promotion proves itself](#how-a-promotion-proves-itself)); the run's summary says what `main` is now and what comes next.
   This is the **only** way a `dev` commit reaches `main`: `main`'s rulesets refuse a push from anyone but the App, an admin's included.
   A fast-forward puts exactly the commit CI tested on `dev` onto `main`; a merge or rebase would make a new commit nobody tested.
   The App's push starts the Test and release-please workflows on `main`, which a push with a workflow run's own token would not.
4. **Daniel deploys `main` by hand, once the Test workflow has passed on it**, with the Deploy workflow ([`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml)): Actions tab, Deploy, Run workflow on `main`, or `gh workflow run deploy.yml --ref main`.
   Nothing else deploys: no push, merge or PR, to any branch, creates or cancels a Vercel deployment, because each project's `vercel.json` switches Vercel's Git integration off for every branch (`git.deploymentEnabled: false`).
   Even a deployment the Ignored Build Step cancelled counted against the Hobby plan's daily deployment quota, which is why Git builds are off rather than cancelled.
   `scripts/tests/test_deploys_by_hand.py` fails if either `vercel.json` loses that setting.
   The workflow first refuses a commit whose Test run on `main` has not passed.
   It then builds the back end (`makers-market-management-back-end`, `api.conventioner.io`) and the front end (`makers-market-management-front-end`, `conventioner.io`) as production deployments that take no domain, and checks each on its own address.
   Only when both have proven themselves does it promote the back end, wait for `api.conventioner.io` to serve the new commit, promote the front end and wait for `conventioner.io`, checking each domain's [security headers](implementation/conventions/security-invariants.md#security-headers) and the front end's deep link once it serves the commit; [how a deploy proves itself](#how-a-deploy-proves-itself) has the details.
   It deploys whatever `main` points at when it starts, and a run started from any other branch deploys nothing.
   It needs the `VERCEL_TOKEN` secret in the `production` environment and the `VERCEL_ORG_ID`, `VERCEL_BACKEND_PROJECT_ID` and `VERCEL_FRONTEND_PROJECT_ID` variables; without them the run refuses at "Refuse to run half-configured", before it installs or deploys anything.
   The token is in the `env` of the steps that run the Vercel CLI only: the two "Stage" steps, the two "The staged ... is this commit" proofs and the two "Promote" steps; the refusal sees only whether it is set, and the Test check and the two domain waits never hold it.
   The workflow's own GitHub token can read the repository and its workflow runs, nothing more (`permissions: contents: read, actions: read`).
   The same run redeploys a commit after an environment variable changes.
5. **release-please detects the new commits on `main`** and automatically opens (or updates) a **Release PR** targeting `main`.
   This PR contains:
   - A version bump in `.release-please-manifest.json`
   - An updated `CHANGELOG.md` with all changes since the last release
6. **A maintainer reviews and merges the Release PR**, squashed, as an admin: `gh pr merge <n> --squash --admin`.
   release-please opens it with GitHub's built-in token, and GitHub runs no workflows for that token, so the PR never gets the checks `main`'s rulesets ask for; it changes only the manifest and the changelog.
   On merge, release-please automatically:
   - Creates a **git tag** (e.g., `v1.0.0`)
   - Creates a **GitHub Release** with the changelog content

   Merging it changes only the changelog and the manifest, so it needs no deploy.

7. **Merge `main` back into `dev`**: open a PR from `main` to `dev` and merge it once green.
   Green there includes `agent-review`, which only the agent team's review sets ([CI and the gate](implementation/testing/ci-and-the-gate.md#ci)), and `--admin` cannot pass `dev`'s protection, so the PR waits for that review.
   The release commit exists only on `main`; until `dev` has it, the next promotion is not a fast-forward, and Promote refuses it, saying to merge `main` back into `dev` first ([how a promotion proves itself](#how-a-promotion-proves-itself)).

### How a promotion proves itself

Every check the Promote workflow makes before it moves `main` lives in [`scripts/promote_check.py`](../scripts/promote_check.py), which reads GitHub and writes nothing, so it can be run anywhere without promoting: `GITHUB_TOKEN="$(gh auth token)" GITHUB_REPOSITORY=Chan-Software-Services/Conventioner python3 scripts/promote_check.py --commit <sha>`.
It reads the Test runs through [`scripts/github_runs.py`](../scripts/github_runs.py), the same module Deploy's Test check reads `main`'s runs through, so which runs count is said in one place.
`github_runs.py` makes every request through one authenticated GET, which fails closed: any error, an HTTP status, no answer or an answer unlike GitHub's (a missing key, a wrong type, a kept run without a whole `run_number`, which its callers sort by) comes back as the reason the read failed, never retried, so a caller refuses rather than guesses.
A redirect to another host is followed without the token, and a status that host answers is named with it (`403 from <host>`), so it never reads as the API's own.
Only a run of the commit, on a push, to the branch counts for `newest_run`, whatever else GitHub lists, and a re-run of failed jobs is the same run; `dev_runs` keeps the runs of `dev`'s merge queue on the commit and of a push to `dev` at it, so Promote decides by the newest of the two and the Test workflow's first job by the queue's.
Nothing in the module prints, and a reason never holds the token.
[`scripts/tests/test_promote_check.py`](../scripts/tests/test_promote_check.py) runs it against a stub server, pins the workflow's steps, and runs the workflow's own shell with a fake `gh`.

The workflow runs only from `dev`, in the `promote` environment, whose deployment branches are `dev` alone, so a run from a branch with an edited copy of the workflow never reaches the App's key.
One promotion runs at a time, and none is cancelled part-way.
A check-only run (`-f check-only=true`, or the box in the Actions tab) makes every check and mints the App's token but moves nothing, which proves the App's setup before a real promotion.
It cannot prove that `main`'s rulesets let the App's move through, since it pushes nothing: a rule on a push shows only when `main` really moves, as Require linear history did, which no check-only run showed.
So try a change to "main is tested" with a real push first, the same kind of move Promote makes: make a scratch branch at `main`'s commit, aim a copy of the changed ruleset at it, then push a `dev` commit onto it as a fast-forward, as an admin, whom the copy, like the ruleset, lets bypass it only through a pull request, so the push meets its rules as the App's does.
Then remove the ruleset's copy, and only then delete the scratch branch, since the copy blocks its deletion as "main is tested" blocks `main`'s.
A change to "main is promoted or merged" cannot be tried so, since the App always bypasses its pull-request rule and a person's push meets that rule as a person.
Name a change unproven until a promotion has moved `main` under it whenever it was not tried with such a push.

1. **"Refuse to run half-configured"** refuses when the `promote` environment lacks the `PROMOTE_APP_CLIENT_ID` variable or the `PROMOTE_APP_PRIVATE_KEY` secret, one `::error::` line for each; it sees only whether the key is set, never the key.
2. **"The commit may be promoted"** runs the check with the run's own read-only token.
   It takes only a full 40-character sha, upper case read as lower, so a short or ambiguous one never resolves to the wrong commit; anything else is a usage error before GitHub is read.
   Then, in order, each refusal is one `::error::` line, `<short>` being the commit's first 12 characters:
   - A green Test run on the commit, from `dev`'s merge queue or a push to `dev`: the newest of those runs, by run number, decides, whatever its event.
     A run number grows across events in one workflow, so a merged commit's push run, which runs after its queue run, decides; a commit the queue merged inside a batch, whose push was a later commit, has only its queue run, which decides.
     A queue run is one whose event is `merge_group` and whose head branch starts `gh-readonly-queue/dev/`; a nightly, a hand-started, a pull request's or another queue's run never counts.
     None: "No Test run on dev at `<short>`, from the merge queue or a push. Promote only a commit on dev whose Test run has passed."
     Still running: "Test is still running on dev at `<short>` (`<url>`). Run Promote again once it has passed."
     Any conclusion but success: "Test `<conclusion>` on dev at `<short>` (`<url>`). Promote only a commit whose Test run has passed."
   - The commit is on `dev`: GitHub's compare of `dev...<sha>` says `behind` or `identical`, so a pull request's head or a typo never reaches `main`.
     Otherwise: "`<short>` is not on dev. Promote only a commit on dev."
   - `main` is its ancestor: the compare of `main...<sha>` says `ahead`, so the move is a fast-forward.
     Already there: "main is already at `<short>`; nothing to promote."
     Older than `main`: "`<short>` is older than main (`<main short>`); nothing to promote."
     `main` has commits the commit lacks, most often the release commit not yet merged back into `dev`: "main (`<main short>`) has commits `<short>` lacks, so main cannot be fast-forwarded to it. If it is the release commit, merge main back into dev first (docs/RELEASING.md, step 7), then promote a dev commit that has it."

   The check exits 0 when the commit may be promoted, 1 when it refuses and 2 on a usage error; it needs `GITHUB_REPOSITORY` and `GITHUB_TOKEN`, `GITHUB_API_URL` defaults to `https://api.github.com`, and nothing it prints holds the token.
   Any error reading GitHub refuses at once, with no retry: "Could not read `<what>` from GitHub (`<status or error type>`), so nothing was promoted."
   On a pass it prints one line: "`<short>` may be promoted: Test passed on dev (`<url>`), and main (`<main short>`) is `<n>` commits behind it."

3. **The App's token** is minted by `actions/create-github-app-token` from the variable and the secret: an installation token that lasts an hour and may write this repository's contents and workflow files and nothing else, revoked when the job ends.
   It asks for workflow files because GitHub refuses an App's move of `main` that changes a file under `.github/workflows/` without that permission, so the App holds Workflows read and write beside Contents.
4. **"Fast-forward main"**, skipped on a check-only run, is the only step that holds the App's token.
   It moves `main` to the commit with `force=false`, so GitHub refuses anything but a fast-forward: a `main` that moved since the check is refused, never rewritten ("main moved since the check, so nothing was promoted. Run Promote again.").
   Any other refusal is named with GitHub's own message ("GitHub refused to move main (`<message>`), so nothing was promoted.").
   It then reads `main` back and fails unless it is the commit; a move GitHub took although its answer was lost counts as made.
5. **"Say what happened"** writes the run's summary, whatever happened: `main` is now the commit, the Test workflow runs on it, and once that passes Deploy is `gh workflow run deploy.yml --ref main`; checked only, with `main` unmoved; refused, with `main` unmoved; or, when the move failed, what `main` was read back as.

### How a deploy proves itself

Every check the Deploy workflow makes after it builds lives in [`scripts/deploy_proof.py`](../scripts/deploy_proof.py), header lists included; [`scripts/tests/test_deploy_proof.py`](../scripts/tests/test_deploy_proof.py) runs it against a stub server as the workflow's dry run, and pins the workflow's step order.
The test finds the steps that deploy by running every step whose `run:` has a command word `npx` or `vercel` under the fakes and reading what the fake CLI received, never the step's text: a command other than `promote`, `curl` or `inspect`, or none (the CLI's default command deploys), counts as a deploy, so a spelling nobody foresaw is held to the rule that every deploy has `--prod` and `--skip-domain`.

1. **"Test passed on main at this commit"** reads the Test workflow's runs on a push to `main` at the commit being deployed, and the newest one decides.
   It refuses, before anything is built, when that run is still running, did not pass, or there is none, with a link to the run when there is one; every check `main` requires is a job of the Test workflow, so a Test run that passed has passed them all.
   It fails closed, with no retry, when GitHub cannot be read.
   Only the Test run is checked, never each check `main`'s rulesets name: that would mean finding each check's newest run at the commit, told apart from the same-named checks a commit promoted from `dev` keeps from its `dev` run, and would catch only a required check from outside the Test workflow, which `main` has none of; a ruleset that adds one must be read in `deploy_proof.py` too.
2. **"Stage the back end" and "Stage the front end"** run `vercel deploy --prod --skip-domain`: a production deployment, built with production's variables, that takes no domain until it is promoted, and is promoted as it was built.
   A plain `vercel deploy` would make a Preview deployment, built with Preview's variables, and promoting one rebuilds it, so the build checked would not be the build shipped.
   Each build is stamped with the commit it was built from, in `BUILD_COMMIT`: the back end's at run time (`--env`), where `/healthz` reports it as `commit`, and the front end's at build time (`--build-env`), where its Vite build writes `/version.json`, `{"commit":"<sha>"}`.
   It is no `VITE_` variable, and the Vite build reads it from its process environment, not through `loadEnv`, so it is never inlined into the bundle, a new commit leaves every chunk's hash as it was, and no `.env` file can set it.
   A build made without it, a local or CI one, reports `null`, as one whose `BUILD_COMMIT` is blank does; any other value is reported as given.
   `/healthz` is public and says nothing of any market: the commit it reports is on the public `main`, and `deployed` and `localDev`, whether a platform variable says the host is deployed and whether `ALLOW_INSECURE_LOCAL_DEV` is on, are no secret, production answering `true` and `false`.
   Its database ping is bounded at 5 seconds of its own, so a server that is found but does not answer fails the check in about that time, not after the client's 30-second wait for a reply, and the answer is 503 `unavailable`.
3. **"The staged back end is this commit" and "The staged front end is this commit"** read each deployment's own `*.vercel.app` address.
   The address must report exactly this commit, else the run refuses at once; a back end still starting, answering 503 or `unavailable`, is retried every 10 seconds for up to 120.
   `deploy_proof.py prove` reads `/healthz` (whose `status` must also be `ok`) for the back end and `/version.json` for the front end, then the project's checks once; the back end's headers are those `back-end/utils/security_headers.py` adds to every answer and the front end's those `front-end/vercel.json` declares, and these lists are the only copy the workflow has.
   An own address never changes what it serves, so another commit, no commit or a 4xx is refused at once and only no answer, a 5xx or a back end still `unavailable` is retried (every 10 seconds for up to 120).
   A production domain serves the old build until the edge moves, so any answer that is not this commit is waited for (every 5 seconds for up to 300, one line per wait), through the system `curl`, which holds no token.
   Then the back end's answer must say `"localDev": false` and `"deployed": true`, exactly, and carry `x-content-type-options`, `referrer-policy` and `strict-transport-security`, and the front end must serve its app at `/markets` with its five security headers, the policy among them as `content-security-policy`, which a report-only header does not stand for.
   The two values prove the [deployed-host refusal](#a-deployed-host-refuses-local-switches) armed: the build has its hatch off, and sees the platform variable that makes its boot refuse one.
   They read the address through the pinned Vercel CLI's `vercel curl`, which sends Vercel's Protection Bypass for Automation for the deployment's project, so the check works whether or not Deployment Protection is on.
   When a project has no automation bypass secret, `vercel curl` creates one on the first run, a setting the workflow adds by itself; it is in the project's Settings, Deployment Protection.
   The CLI takes its token from `VERCEL_TOKEN` in its environment, never from the command line: `vercel curl` keeps only its own options (`--yes`, `--deployment`, `--protection-bypass`, `--scope`, `--team`, `--trace`, `--json`, `--help` and `--url`) and hands every other argument to curl, before the `--` as well as after it, so a `--token` after `curl` reaches curl, which refuses it.
   That split was read from the source of `vercel@64.5.0`, the version `VERCEL_CLI` pins in the workflow (`parseCurlLikeArgs` in the package's `dist/commands-bulk.js`, and where its `dist/index.js` reads `--token` and `VERCEL_TOKEN`), and the fake CLI in [`scripts/tests/test_deploy_proof.py`](../scripts/tests/test_deploy_proof.py) splits its arguments the same way.
   When the pin moves, read both again in the new version, bring the fake in line with it, and run `npx --yes vercel@<version> curl https://example.vercel.app/ --yes -- -sS --max-time 20` with `VERCEL_TOKEN` set to a made-up value of letters and digits: it must not end in curl's "option ... is unknown" and exit 2, which is how a command line that hands curl an option of the CLI's ends.
   Every curl flag goes after `--`, since `-S` and `-d` are also short forms of the CLI's own options, and the command is never printed: of the CLI's output only a failure's reason is, its last lines of stderr after `vercel curl: ` so none can start a workflow command.
   A line of it that names the bypass, a header, an authorization or the command is left out whole, and in the rest each known secret (the token, and a `VERCEL_AUTOMATION_BYPASS_SECRET`, which the CLI uses in place of the project's when it is set) and each unbroken run of 20 or more letters, digits and underscores, which the bypass secret is and GitHub would not mask, reads `***`.
   The CLI writes its error to a file, not a pipe, which a child of a CLI killed at the timeout could hold open; its timeout is 180 seconds, long enough for `npx` to fetch the pinned CLI on a fresh runner before curl's own 20.
   curl never runs with `-v` or `-L`, which would print or follow the bypass header, and writes one header block per response, interim ones included, so the last is read; a body is quoted at no more than 200 characters.
   The check exits 0 proven, 1 refused or timed out, and 2 on a usage error.
   What the CLI does with a token Vercel refuses was read from that source and not run: on a full address it looks the project up, takes a failed lookup as no bypass secret, and runs curl without the header, so the run ends in curl's own exit code.
4. **"Promote the back end"** gives the staged back end `api.conventioner.io` (`vercel promote`), and **"api.conventioner.io serves this commit"** waits, every 5 seconds for up to 300, until the domain reports the new commit, then checks its `localDev`, `deployed` and headers as on the staged address.
5. **"Promote the front end"** and **"conventioner.io serves this commit"** do the same for the front end, whose checks are the deep link and the five headers.

Neither project is promoted until both builds have proven themselves, so a broken front-end build leaves production as it was; and the front end is promoted only once `api.conventioner.io` serves the new commit, so the back end is never older than the front end.
A failed run's summary, "Say what production serves", says what each domain serves now, claiming only what the run proved: nothing promoted, only the back end, or both; a promote step that failed says its domain may serve this commit or the build before it, since Vercel can take a promotion and the CLI still fail once its wait times out.
It ends with the two `curl` commands that settle what each domain serves.

### When a deploy refuses or times out

The failed step's log says why, in one `::error::` line; the run's summary says what production serves now.

- **"Test passed on main at this commit"**: Test is still running (wait and run Deploy again), failed (fix it on `dev` and promote again), or never ran on that commit (deploy only a commit on `main`). Nothing was built.
- **"Stage the back end" or "Stage the front end" fails**: the Vercel build failed, or `VERCEL_TOKEN` expired; read the step's log, then the deployment's build log in Vercel. Nothing was promoted.
- **A staged build reports another commit, or `null`**: the build did not get `BUILD_COMMIT`.
  The log of "The staged back end is this commit" or "The staged front end is this commit" names what it reported.
  Nothing was promoted.
- **A staged back end never serves**: it refused to boot or its database did not answer; read the deployment's log in Vercel, as for [a back end that refuses to boot](OPERATIONS.md#when-the-back-end-refuses-to-boot). Nothing was promoted.
- **A staged back end "runs with ALLOW_INSECURE_LOCAL_DEV on"**: the back-end project's environment sets the hatch, on a host the boot did not see as deployed, or it would have refused. Remove it in Vercel (the back-end project, Settings, Environment Variables), make sure no `back-end/.env` is deployed, and run Deploy again. Nothing was promoted.
- **A staged back end "does not see that it is deployed"**: none of the platform variables reached its runtime, so its refusal of local switches is not armed. Tick "Enable access to System Environment Variables" in the back-end project's Environment Variables settings on Vercel, then run Deploy again. Nothing was promoted.
- **"vercel curl exited" in the log of a staged build's check**: the Vercel CLI failed before the address answered.
  The lines after it, each starting `vercel curl:`, are the last five the CLI wrote to its error output, with the token and any long unbroken value shown as `***`, and without any line that names the bypass, a header or the command the CLI runs.
  curl's "option ... is unknown" means the command line hands curl an option of the CLI's ([how a deploy proves itself](#how-a-deploy-proves-itself), step 3).
  Nothing was promoted.
- **A staged address answers 401 or 403**: the Protection Bypass for Automation did not apply; check it in the project's Settings, Deployment Protection, and run again.
  An expired `VERCEL_TOKEN` is another cause, by the pinned CLI's source and not by a run: a CLI that cannot look the project up sends no bypass header.
  Nothing was promoted.
- **"Promote the back end" or "Promote the front end" fails**: the promotion may or may not have taken. Look with `curl https://api.conventioner.io/healthz` and `curl https://conventioner.io/version.json`, then run Deploy again, or `vercel promote` the staged deployment the run printed by hand.
- **A domain times out still on the old commit**: run `vercel inspect <domain>` to see which deployment it points at, `vercel promote` the staged deployment the run printed, and look again with `curl` (below).
  When it was `api.conventioner.io`'s wait, the front end was never promoted: once the back end serves the commit, run Deploy again, or `vercel promote` the staged front end and look at `conventioner.io` the same way.
- **A check fails after promotion** (`localDev`, `deployed`, a header, or the deep link): the build is live without it; [roll back](#rolling-back) each promoted project, then fix it on `dev`.

### After every deploy

Check, in this order:

1. `curl https://api.conventioner.io/healthz` answers `"status": "ok"`, `"deployed": true` and `"localDev": false` with the released commit as `commit` (the back end booted, which proves its configuration and migration markers, and its database answers), and `curl https://conventioner.io/version.json` names the same commit.
2. `https://conventioner.io/markets` opens when loaded directly, not only when navigated to (the SPA fallback in `front-end/vercel.json`).
3. Sign in as an organizer.

After the deploy that ships the form version, every vendor tab opened before it has its next save refused with "This form changed since you opened it. Reload to continue.", and the vendor must reload ([a vendor's save is held to the form they saw](business/rules/a-vendors-save-is-held-to-the-form-they-saw.md), [ADR 0044](adr/0044-a-vendors-save-is-held-to-the-form-their-page-drew.md)).

### Hotfixes

`dev` is the hotfix lane, because promotion is a fast-forward: a fix merged to `dev` and promoted ships exactly what CI tested, and nothing else, **as long as nothing else is waiting on `dev`**.

- **When nothing unreleased waits on `dev`:** merge the `fix:` PR to `dev`, [promote it](#how-a-promotion-proves-itself) as soon as its `dev` push is green, and run the Deploy workflow once its `main` run is green.
- **When `dev` holds unreleased work:** branch `hotfix/<slug>` from `main`, PR it to `main`, run the Deploy workflow once it is merged and green, and merge `main` back into `dev` so the next promotion is still a fast-forward; that PR into `dev` needs the agent team's review to set `agent-review` ([CI and the gate](implementation/testing/ci-and-the-gate.md#ci)).
  Merge the hotfix PR only once its `knowledge-graph` check is green too, although `main` does not require it: the PR merging `main` back into `dev` does, and its head branch is `main`, so drift that reached `main` holds that merge until another PR into `main`, or a merge back from a branch of its own, fixes it.
- **Weigh a migration in a hotfix.**
  A migration is forward-only, so it makes the release behind it impossible to roll back to.

### Rolling back

Vercel keeps every production deployment.
Roll back by promoting the previous one, in the dashboard (Deployments, then "Instant Rollback") or with `vercel rollback <deployment-url>`, **for each project separately**: the front end and the back end deploy independently.
A rollback does not move `main`, so revert the bad commit on `dev` and promote it before the next deploy brings it back.
**An Instant Rollback stops Vercel giving new production builds the domain** until a deployment is promoted again (`vercel promote <deployment>`, or Promote in the dashboard).
That is how `api.conventioner.io` served an April build until 2026-10-18 while every later deploy went live nowhere.
The Deploy workflow promotes explicitly, so its next run puts a project out of the rolled-back state by itself; a by-hand `vercel promote` is needed only when no deploy follows.
A rollback cannot undo a migration, which is forward-only.
A rollback past the release that keeps sign-ins on the server ([ADR 0029](adr/0029-an-organizers-sign-in-is-kept-on-the-server.md)) signs out everyone who signed in after it, since the release before reads no sign-in record.
It also leaves each code mailed after it unusable for its 5 minutes, and each reset link and verification link for its hour, since the release before reads only the old fields ([ADR 0028](adr/0028-an-accounts-sign-in-secrets-are-one-machine.md)), and sets the organizers' cookies back to `SameSite=None`.
**A rollback from the release that drops an organization's lists (T583) to the release before it**, the one carrying T283's people map, is safe before and after [`migrate_drop_organization_lists.py`](#migrate_drop_organization_listspy) has run ([ADR 0025](adr/0025-an-organizations-people-are-one-map.md)): that release reads an organization's map before its lists, derives the lists from the map, finds a person's organizations by their key in the map, and writes a change on an organization with no lists as on one with them.
On such a rollback its boot builds the three list indexes again and its writes put partial lists back on the organizations they change, which nothing reads once rolled forward; after the roll forward, run the migration again, `--dry-run` first.
That holds for accounts that still hold `organizations`: a release before T583 loads no account without it, so once the release that stopped writing it is live, every account made since, and every account after [`migrate_drop_account_organizations.py`](#migrate_drop_account_organizationspy) has run, cannot sign in on it.
Before any rollback to a release before T583, once the release that stopped writing the field is live, put the field back on every account lacking it, whether or not the migration has run: `db.users.updateMany({ organizations: { $exists: false } }, { $set: { organizations: [] } })`, which changes nothing when none lacks it.
**A rollback past that release, to v1.1.0 or earlier, is not possible once T583's release is deployed**: that release writes no list, and after the migration no organization holds one, while v1.1.0 reads an organization's people from its lists alone, so it would find nobody in any organization.

**A rollback from the release that stops reading the old sign-in fields ([ADR 0028](adr/0028-an-accounts-sign-in-secrets-are-one-machine.md), [ADR 0029](adr/0029-an-organizers-sign-in-is-kept-on-the-server.md)) to the release before it** is safe before and after [`migrate_retire_old_sign_in_fields.py`](#migrate_retire_old_sign_in_fieldspy) has run.
The release before reads the records and, for an account that holds none, the old fields: an account the script cleared simply holds none, so a code, reset link or verification link issued before the rollback is still read from its record.
The release before also reads the `remember_token` cookie again, and this release neither sets nor deletes it, so a browser may still hold one, a browser whose organizer signed out under this release included.
The release before signs such a browser in while its sign-in id is under 30 days old and its login id is unchanged, so a rollback signs it back in until 30 days have passed since the deploy of the release carrying the records, after which every old id is refused.
On such a rollback its boot builds the two indexes on the old link fields again; after the roll forward, run the migration again, `--dry-run` first.

**A rollback past the release whose vendor note saves name the note they were edited from** takes the back end first and then the front end ([vendor notes](implementation/modules/vendor-notes.md#a-save-names-the-note-it-was-edited-from)).
With the front end alone rolled back, its saves name no note, so the newer back end refuses every save over an existing note, and none can be edited until the front end is rolled forward.

### Bootstrapping Note

The release-please workflow becomes active once it reaches `main` (via the first `dev` → `main` promotion after this config is merged to `dev`).
`v0.1.0` shipped on 2026-09-13 and `v1.0.0` on 2026-10-18 (the first version a real market ran on); `.release-please-manifest.json` tracks the current version.

The first release was bootstrapped with `"release-as": "0.1.0"`, which has since been removed.
`release-as` is a forced version: it overrides the conventional-commit calculation on **every** run until it is cleared, so it is a one-time bootstrap and never a way to pick a version.
Each version is now derived from the accumulated commits (`feat:` → minor, `fix:` → patch, breaking change → major).

## Pre-Deploy: Required Production Environment

The back end **refuses to start** unless all eight of these are set, and it fails at import, so a deployment that is missing one serves nothing at all.
The check is `check_public_endpoint_defenses()` in [`back-end/app.py`](../back-end/app.py), and the table below is the one list of what it requires: other docs point here rather than repeat it.
Keep it in step with the check, because a deploy checklist that is wrong is worse than none: it will be trusted.
Why each is required, and the rules around them, are the [security invariants](implementation/conventions/security-invariants.md).
Set them in the hosting environment **before** starting the Deploy workflow.
The startup log names every variable that is missing, all of them at once.

Two consequences of that are worth knowing before you deploy, because both are easier to meet head-on than to be ambushed by:

1. **The app does not degrade without these - it does not boot.**
   The check runs at import, which on a serverless host (Vercel) means on _every cold start_.
   A deploy started before the variables are set takes the deployment down rather than serving a weakened version of it.
   That is deliberate: each of these fails silently or unhelpfully when unset, and a deployment that half-works with its defenses off is the thing this check exists to prevent.
2. **The first deploy necessarily signs with a new `SECRET_KEY`, which ends every organizer session that exists today.**
   There is no fallback key any more, and the old committed one is refused by name, so the key cannot be the one production is signing with right now.
   Organizers are asked to log in again, once.
   That is the price of the key not being public, and reaching for the old value to avoid it is reaching for the vulnerability.

Three of them are defenses, and each fails _silently_ when unset - it stops defending and says nothing.
Four are required for the opposite reason: unset, the mail key breaks every route into an organizer account one 500 at a time, the link address mails every organizer a link to a laptop, the sender mails from an address that delivers to nobody, and the session backend sends a serverless deployment looking for a disk it does not have - and none of those failures names the variable behind it.
The eighth, the trusted-hop count, is quieter than any of them: nothing visibly breaks, and the only place an unset one shows is every caller sharing one caller's sign-in limits.

| Variable               | Read by                                                            | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | What an unset value would do                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SECRET_KEY`           | [`utils/secret_key.py`](../back-end/utils/secret_key.py)           | A long random string, at least 32 characters. Each signing key is derived from it: the organizer's session and remember cookies, and the vendor's sign-in token. Generate with `python -c 'import secrets; print(secrets.token_urlsafe(48))'`.                                                                                                                                                                                                                                                                   | The session cookie would be signed with a key published in this repository, so anyone could forge a session for any organizer and read and write their markets, vendors and applications - no password, no login.                                                                                                                                                                                                                                                                                                                                                                                |
| `TURNSTILE_SECRET_KEY` | [`utils/captcha.py`](../back-end/utils/captcha.py)                 | The secret of a Cloudflare Turnstile widget in Managed mode for the hostname `conventioner.io` ([Turnstile dashboard](https://dash.cloudflare.com/?to=/:account/turnstile)), set in the back-end Vercel project for Production (and Preview, if a preview should boot) before the release that reads it is deployed; its site key is the front end's `VITE_TURNSTILE_SITE_KEY`. The human check organizer sign-up (`POST /register`) asks. Cloudflare's published test secrets are refused, as a placeholder is. | The human check would pass every caller, leaving an unauthenticated endpoint that writes a user document and sends mail from our domain with nothing in front of it.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `CORS_ALLOWED_ORIGINS` | [`utils/cors.py`](../back-end/utils/cors.py)                       | The comma-separated list of browser origins allowed to make credentialed requests to the API, each written exactly as a browser sends it - `https://app.example.com`, no trailing slash, no path. Usually just the front end's own origin.                                                                                                                                                                                                                                                                       | The API answers with `Access-Control-Allow-Credentials: true`, and the browser sends the organizer's cookies (`SameSite=Lax`) from every page on the API's site and a vendor's remember cookie (`SameSite=None`) from every site, so with no origin list each of those pages could read and write the API - markets, vendors, applications - as whoever is signed in. `*` is refused for the same reason, and so is an entry that is not an origin. The same list decides which origins a browser's write is taken from: a write from any other origin answers 403 `Request origin not allowed`. |
| `RESEND_API_KEY`       | [`utils/email.py`](../back-end/utils/email.py)                     | The Resend API key ([dashboard](https://resend.com/api-keys)). Delivers every mail this product sends: the email-verification link, the mail telling an account's owner that someone signed up with its address, the password-reset link, the organizer's sign-in code, the vendor's sign-in code and an invitation to a market or an organization.                                                                                                                                                              | No organizer could get an account at all: registration rolls the new user back and answers 500 when the verification mail cannot be sent, an unverified account cannot log in, and password reset and OTP answer 500. The deployment would look healthy and onboard nobody.                                                                                                                                                                                                                                                                                                                      |
| `FRONTEND_URL`         | [`utils/email.py`](../back-end/utils/email.py)                     | The origin organizers sign in at, `https://conventioner.io` in production: an `https://` address with no path (one trailing `/` is dropped). Every link this product mails is it plus a path - the verification link, the reset link, the vendor page (`/<slug>/vendor`), the door's link (`/<slug>/vendor?door=<code>`), the invitation's (`/invitations`) - and Discord's redirect after connecting a server.                                                                                                  | Every mailed link would point at `http://127.0.0.1:5173`, a laptop's address, so no organizer could verify an account or reset a password, and no vendor could open their page from a mail.                                                                                                                                                                                                                                                                                                                                                                                                      |
| `FROM_EMAIL`           | [`utils/email.py`](../back-end/utils/email.py)                     | The address every mail is sent from, `registration@conventioner.io` in production: an address on the domain verified in Resend. A display-name form, `Conventioner <registration@conventioner.io>`, is taken.                                                                                                                                                                                                                                                                                                    | Mail would go from Resend's shared `onboarding@resend.dev`, which delivers only to the Resend account's own address, so no organizer or vendor would receive any; that address is refused when set, too.                                                                                                                                                                                                                                                                                                                                                                                         |
| `SESSION_TYPE`         | [`utils/session_storage.py`](../back-end/utils/session_storage.py) | Where the organizer's session is kept: `null` on a serverless host (Vercel), which keeps it in the signed cookie, or `filesystem` on a container or VM, which keeps it on local disk.                                                                                                                                                                                                                                                                                                                            | Neither value is right for both hosts, so there is no default to fall back on. A serverless deployment that got `filesystem` would go looking for a disk that does not outlive a request: it raises at import, every request answers 500, and nothing in the log names this variable. It used to be derived from `FLASK_ENV`, which our own image pinned to `development` - so the derivation answered `filesystem` on precisely the deployments that have no filesystem.                                                                                                                        |
| `TRUSTED_PROXY_HOPS`   | [`utils/proxy.py`](../back-end/utils/proxy.py)                     | How many proxies of **this deployment's own** a request passes through before it reaches Flask - a reverse proxy, a load balancer, or a serverless ingress each count as one. Vercel is `1`. `0` means Flask is exposed directly, and is a legitimate answer an operator has to give deliberately.                                                                                                                                                                                                               | This is the address the applicant's and the organizer's sign-in limits count each caller by, and the one the human check reports to Cloudflare as Turnstile's `remoteip`. Unset behind an ingress, that address is the ingress's - the same caller for everyone in the world - so every vendor and every organizer would share one caller's limit. Setting it too high is the mirror failure: `X-Forwarded-For` is written by the caller, so trusting a hop the deployment does not own lets a caller name any address it likes and count as a new caller on every request.                      |

**Moving from reCAPTCHA to Turnstile takes two steps that only Daniel can take**, in the Cloudflare and Vercel accounts:

1. **Before the release is deployed**: in Cloudflare's dashboard, add a Turnstile widget in Managed mode for the hostname `conventioner.io`.
   Set its secret as `TURNSTILE_SECRET_KEY` in the back-end Vercel project and its site key as `VITE_TURNSTILE_SITE_KEY` in the front-end Vercel project, for Production (and Preview, if a preview should boot).
   Without them the back end refuses to boot and the front-end build refuses to build, so the staged deploy stops before the domain moves.
2. **After the deploy is live**, once one organizer sign-up and one vendor code request have gone through: delete `RECAPTCHA_SECRET_KEY` and `VITE_RECAPTCHA_SITE_KEY` from the two Vercel projects, and the reCAPTCHA key in Google's console.
   Nothing reads either variable any more, so until then they are simply ignored.

There is deliberately **no default** for any of them.
A default that quietly becomes the production value is the failure each of these checks exists to prevent - the signing key was such a default, and it was a literal committed to this repository.

For the same reason, **every value this repository has printed where a secret goes is refused by name** - by all three of `SECRET_KEY`, `TURNSTILE_SECRET_KEY` and `RESEND_API_KEY`, and on a laptop as on a deployment (`back-end/utils/configured_secret.py`).
That covers the old `TEMP_KEY_CHANGE_IN_PRODUCTION` fallback, the `re_xxxxx` and `6Lcxxxxx` placeholders the env templates and this guide once carried, and anything shaped like them (a run of x's, a `your-` prefix).
Cloudflare's published Turnstile test secrets (`1x0000000000000000000000000000000AA` and its kin, which pass or fail every token) are refused by their shape too.
They are all one `git log` away from anybody, so setting one back would clear the boot refusal and leave the vulnerability exactly where it was.
`ALLOW_INSECURE_LOCAL_DEV` does not excuse a published value of any of the three ([ADR 0010](adr/0010-no-secret-has-a-fallback.md)).

A placeholder is refused rather than accepted because it is **truthy**, which is the whole problem: a check that asks only whether a variable is set passes on `re_xxxxx`, and the deployment then fails at request time instead - the human check asking Cloudflare about every sign-up against a key it never issued, Resend rejecting every verification mail behind a 500.
A check that can be satisfied with garbage is not a check.
A blank value is refused for the same reason and reported differently, because `FOO=` is what a forgotten variable looks like, not a filled-in one.

Note that **setting `SECRET_KEY` for the first time, or rotating it, ends every session signed with the old key**: organizers are asked to log in again, once, and every vendor's sign-in token stops working.
That is the price of the key not being public, and it is not a reason to reach for the old one.

The one exemption is `ALLOW_INSECURE_LOCAL_DEV=true`, which `docker-compose.yml` and `back-end/.env.example` set and which logs every defense it turns off.
It must never be set on a deployed environment, and a deployed host refuses it.

### A deployed host refuses local switches

A back end that sees it is on a deployed host **refuses to start** with `ALLOW_INSECURE_LOCAL_DEV`, `DISABLE_CAPTCHA`, `DISABLE_EMAIL`, `DISCORD_FAKE`, `CLIENT_DOCUMENT_FAKE` or `DISABLE_USAGE_LIMITS` on (`true` or `1`), naming each and the variable that said the host is deployed, with every other problem the boot check found.
It sees a deployed host by a variable only the platform sets, the first of `VERCEL`, `VERCEL_ENV`, `VERCEL_REGION` and `AWS_LAMBDA_FUNCTION_NAME` that is set (`deployed_host` in [`back-end/utils/deployment.py`](../back-end/utils/deployment.py)), and uses it only to refuse, never to permit.
So a variable set while debugging, or a `back-end/.env` that reached a deployment, cannot turn off the defenses above.
Vercel exposes `VERCEL` and `VERCEL_ENV` to the runtime only while the back-end project's "Enable access to System Environment Variables" setting is ticked.
`/healthz` answers `deployed` (whether it sees one of those variables) and `localDev` (whether the hatch is on), and the Deploy workflow refuses a back end that does not answer `true` and `false`, staged or on its domain ([how a deploy proves itself](#how-a-deploy-proves-itself)), so the refusal is proven armed on every release.

`TRUSTED_PROXY_HOPS` decides which address the back end takes for the caller's, and two things read that address.
The applicant's and the organizer's sign-in rate limits (`back-end/sign_in_limits.py`) count each caller by it, so a wrong hop count would put every applicant, and every organizer, behind one caller's limit.
The human check passes it to Cloudflare as Turnstile's `remoteip`, beside the token.

### The front end has two requirements: the back end's address, and the other half of the human check's pair

| Variable                  | Where it is set                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | What an unset value would do                                                                                                                                                                                                                                                                                |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_FLASK_HOST`         | The **front end's build environment** (Vercel: the front-end project's environment variables). The back end's address, `https://api.conventioner.io` in production.                                                                                                                                                                                                                                                                                                                                 | Every API request would go to the front end's own origin, whose rewrite answers every path with `index.html` and 200, so nothing works on a deployment that looks healthy.                                                                                                                                  |
| `VITE_TURNSTILE_SITE_KEY` | The **front end's build environment** (Vercel: the front-end project's environment variables), for Production (and Preview, if a preview should build). The site key of the _same_ Cloudflare Turnstile widget as the back end's `TURNSTILE_SECRET_KEY` - the two are a matched pair, and a key from another widget fails exactly as an absent one does. Cloudflare's published test site keys (`1x00000000000000000000AA` and its kin) are refused, as they pass, fail or always ask every person. | The bundle would carry no site key, so it renders no human check and sends a placeholder token instead. The back end checks that token with Cloudflare, Cloudflare never issued it, and every organizer sign-up is asked for the check again, on a deployment that looks healthy and logs nothing about it. |

Making `TURNSTILE_SECRET_KEY` a boot requirement is what makes this one load-bearing.
A back end with no secret under the local hatch passes the placeholder token, so a front end with no site key works there.
A deployed one cannot: it refuses to boot without a real secret, and a real secret refuses a token Cloudflare did not issue.

Both are **build-time** variables, not runtime ones - Vite bakes them into the bundle - so setting one after the fact does nothing until the front end is rebuilt.
`vite build` refuses to produce a bundle without either, or with a test site key (`assertHumanCheckSiteKey` and `assertApiHost` in [`front-end/vite.config.ts`](../front-end/vite.config.ts)), for the same reason the back end refuses to boot without its half: the alternative is a deployment that ships, looks fine, and cannot register a single organizer, or cannot reach its back end at all.
The one exemption is `VITE_ALLOW_INSECURE_LOCAL_DEV=true`, which `front-end/.env.example` and `docker-compose.yml` set and which warns on every build it lets through.
It must never be set on a deployed build, and a Vercel build refuses it outright (`assertNoLocalHatchOnVercel`): when Vercel's own `VERCEL` is set in the build's environment and the hatch is `true`, `vite build` fails, whatever else is set.
Vercel sets `VERCEL` in a build only while the front-end project's "Enable access to System Environment Variables" setting is ticked (vercel.com/docs/environment-variables/system-environment-variables, read 2026-11-10), so the refusal is armed only with that box ticked.

### Optional: hosted TypeSafe

| Variable           | What it is                                                                                                                                                                                                                                                                                                                                                                                 | What an unset value does                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `TYPESAFE_API_KEY` | A TypeSafe API key ([console](https://console.typesafe.ai)). When an organizer starts a market from their Google Form's responses CSV, the proposal asks TypeSafe's Jev model two questions the rules leave: whether a trailing optional column is a question or a column the organizer's team added, and what ceiling on days per vendor a heading states in words the rules cannot read. | Nothing breaks: the rules alone decide, and those rows are left for the organizer to check. |

It is not a boot requirement, and a blank or placeholder value counts as unset (`back-end/utils/configured_secret.py`).
What a request sends is one column and never a row, and never an answer: the column's heading, how many rows answered it, how many answers are distinct, and a shape computed on the server, such as "prose, around 80 characters" ([ADR 0007](adr/0007-what-may-be-sent-to-hosted-typesafe.md)).
A ceiling question sends one heading's text.
A heading that holds an email, link, handle or phone number is not sent.
The upload step tells the organizer this in one line, shown only when the key is set.
A failure, a rate limit or a wait past 5 seconds leaves the rules' answer, marked "Couldn't reach TypeSafe".

### Optional: the site admin

| Variable            | What it is                                                                                                                                                                                                                                                                                    | What an unset value does                                                                                                           |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `SITE_ADMIN_EMAILS` | The addresses of Conventioner's site admin, separated by commas, each compared as an account's address is (capitals and spaces change nothing). The site admin approves the organizations that may create markets ([organization approval](implementation/modules/organization-approval.md)). | Nobody is the site admin: every `/site-admin/` route refuses everyone, and no organization is approved but by the migration below. |

It is read by [`site_admin.py`](../back-end/site_admin.py) and is not a boot requirement when unset, since unset fails closed.
A value with an entry that is not an address refuses the boot, naming the entry's position and never its text.
**Daniel's step, before the first deploy that carries approval:** set it in the back-end Vercel project to their own address, then run [`migrate_approve_existing_organizations.py`](#migrate_approve_existing_organizationspy) before the deploy.

### Optional: error tracking

| Variable          | What it is                                                                                                                                                                                                       | What an unset value does                                                                              |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `SENTRY_DSN`      | The back-end Sentry project's DSN. Every unexpected exception, warning and error log line (but `werkzeug`'s and `client_errors`'), `/healthz` 503 and boot refusal is sent to it.                                | Nothing breaks: the back end never imports the SDK, and errors are only in Vercel's hour of logs.     |
| `VITE_SENTRY_DSN` | The front-end Sentry project's DSN, **build time**. Errors in an organizer's or a vendor's browser, and the first policy violation of each directive and blocked origin, are sent to it, at most 20 a page load. | Nothing breaks: the build has no Sentry chunk, and a browser's errors stay in that browser's console. |

Neither is a boot or build requirement; a blank or placeholder `SENTRY_DSN` counts as unset (`back-end/utils/configured_secret.py`), as does a blank `VITE_SENTRY_DSN`, and a back-end DSN Sentry cannot read logs a warning and leaves tracking off.
A set `VITE_SENTRY_DSN` that is not a DSN, or whose host the Content-Security-Policy's `connect-src` in `front-end/vercel.json` does not allow (today `https://*.ingest.us.sentry.io`, Sentry's US region), fails the build, naming the variable.
A DSN's key is Sentry's public client key, which every browser receives anyway, so neither is a secret.
What an event may hold, and never holds, is [ADR 0049](adr/0049-what-may-be-sent-to-the-error-tracker.md); setting the projects up is [Setting up Sentry](OPERATIONS.md#setting-up-sentry).
A local stack sets neither, so it sends nothing.

### Optional: connected apps

| Variable  | What it is                                                                                                                                                                              | What an unset value does                                                                                                                   |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `API_URL` | This back end's own public origin, `https://api.conventioner.io` in production: the issuer connected apps (Claude, ChatGPT) sign in under, and the root of every address they are sent. | Connected apps are off: their metadata answers 404 "Connected apps are not set up on this Conventioner." and nothing of them is reachable. |

It is not a boot requirement, but a set value must be an `https://` origin with no path (one trailing slash is dropped), and the back end refuses to start with any other, listed with the rest of what its boot check finds; a client that followed an `http://` one would send a code and a token in the clear.
Only a process under `ALLOW_INSECURE_LOCAL_DEV` takes an `http://` one, and only for `127.0.0.1` or `localhost` with a port.
`CLIENT_DOCUMENT_FAKE`, which answers for a connected app's client document from a local stack's own database, is a test switch like `DISCORD_FAKE`: a deployment never sets it, and a deployed host refuses it ([connected apps](implementation/modules/connected-apps.md)).

### Optional: Discord

| Variable                                     | What it is                                                                                                                                                                                                      | What an unset value does                                                                                                                                       |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` | The Conventioner application's OAuth2 client id and secret, from the Discord Developer Portal. Connecting a market exchanges the code Discord's approval screen sends back for the server the bot was added to. | With any of the three unset, Discord is off: the Discord card on the market's Tools tab says "Discord is not set up on this Conventioner." and offers nothing. |
| `DISCORD_BOT_TOKEN`                          | The application's bot token (Bot, Reset Token). Every call the bot makes on a connected server is made with it.                                                                                                 | As above.                                                                                                                                                      |

None is a boot requirement, and a blank or placeholder value counts as unset (`back-end/discord_client.py`, [the Discord connection](implementation/modules/discord.md)).
`DISCORD_FAKE`, which answers for Discord from a local stack's own database, is a test switch: a deployment never sets it, and one that inherits it ignores it, since it is honoured only under `ALLOW_INSECURE_LOCAL_DEV`.
The application needs its OAuth2 redirect set to `FRONTEND_URL` + `/discord/connected` (`https://conventioner.io/discord/connected` in production), "Requires OAuth2 Code Grant" switched on, and the Server Members Intent switched on.

## Pre-Deploy: Database Migrations

Migrations are never run automatically - rewriting stored documents is a deliberate operator action.

**This section is the one list of a release's migrations, in the order to run them**: [OPERATIONS.md](OPERATIONS.md#starting-a-database-and-migrations) starts a database and points here, so a new migration is a line in the list below and, when it has more to say than its line, a section of its own under it.

**A database created by `init_database.py` needs none of them**: it is born in the current shape and records the boot markers.
Production was started that way on 2026-10-18, so the list below matters only for a database older than its code.
Every migration in `back-end/migrations/` is idempotent, but for [`migrate_table_code_separator.py`](#migrate_table_code_separatorpy) in one case; the older ones, on no release's list, are under [repairs on no release's list](#repairs-on-no-releases-list); `cleanup_unverified_users` repairs nothing: it deletes every unverified account, and is a script never to run against production ([OPERATIONS.md](OPERATIONS.md#scripts-never-to-run-against-production)).
`add_email_verification` repairs `email_verified` alone, and only a database whose accounts predate that field needs it: it once added the seven old sign-in fields too, and no longer does, so running it after `migrate_retire_old_sign_in_fields` puts none back.
`swap_location_names` is no migration and is not idempotent: it is an operator's fix of one market, and a second run swaps back ([OPERATIONS.md](OPERATIONS.md#swapping-the-names-of-two-locations)).
`history_follows_location_swap` is none either, though a second run changes nothing: it renames one market's older layout lines in the history after a run of the swap ([OPERATIONS.md](OPERATIONS.md#renaming-the-older-layout-lines-after-a-swap)).
`rename_location` is none either: it gives one location of one market a new name, and a second run with the same name is refused ([OPERATIONS.md](OPERATIONS.md#giving-a-location-a-new-name)).

Before a deploy reaches an older production database, run the pending migrations in `back-end/migrations/` against the production database (each is idempotent, and `--dry-run` previews the changes):

```bash
python migrations/migrate_phase.py                    # backfills `phase` on existing markets
python migrations/migrate_market_keys.py              # rewrites market documents into canonical form (camelCase keys + stored slug, builds the UNIQUE slug index; stops and names markets that share a public address)
python migrations/migrate_is_draft_consistency.py     # makes `isDraft` agree with `phase` on markets that have one
python migrations/create_applications_collection.py   # creates the applications collection and its indexes
python migrations/migrate_user_emails.py              # stores every account address lowercased; stops and names (by id) accounts that share one
python migrations/check_vendor_day_duplicates.py      # reads only: names (by market, date and record id) any vendor's day held by two records
python migrations/migrate_approve_existing_organizations.py  # BEFORE the deploy, `--dry-run` first: approves every live organization, so each can create markets once the deploy gates market creation on approval
python migrations/migrate_placement_history.py        # AFTER the deploy, whenever: moves the placement history into the market's history
python migrations/migrate_to_one_stage.py             # AFTER the deploy, whenever: moves the three old stage phases into `applications`
python migrations/migrate_layouts.py                  # AFTER the deploy, whenever: ids on every section and location, the beta's floorplans and their images removed
python migrations/migrate_drop_organization_lists.py  # AFTER the deploy, whenever, `--dry-run` first, and again after any roll forward over a rollback: removes each organization's three lists of people and their indexes; refuses while an organization holds no people map
python migrations/migrate_drop_account_organizations.py  # AFTER the deploy of the release carrying T583, `--dry-run` first: removes the unused `organizations` list from every account; never before that deploy is live
python migrations/migrate_retire_old_sign_in_fields.py  # AFTER the deploy of the release that stops reading the old sign-in fields, `--dry-run` first, and again after any roll forward over a rollback: unsets the seven old sign-in fields from every account and drops the two indexes on them
python migrations/migrate_assignment_state.py         # AFTER the deploy, `--dry-run` first, and again after any roll forward past a rollback: stores each market's assignment state and its published revision
python migrations/migrate_owed_day_state.py           # Right AFTER the deploy, `--dry-run` first, and again after any roll forward past a rollback: stores each owed table-day's state, and drops an Admin's amount on a day not held, recording it
python migrations/migrate_application_status.py       # Right AFTER the deploy, before any organizer uses Begin assignment, `--dry-run` first, and again after any roll forward past a rollback: stores each application's status and origin the review reads, and marks those waiting for the deal
python migrations/migrate_business_name.py --list    # AFTER the deploy, once per market whose form asks a business name question, past its applications stage where vendors apply on its page, `--list` and `--dry-run` first: moves that question to the built-in field (`--market <id> --question <key>`)
```

Each line runs from `back-end/` against production with the address passed inline and never in `.env`: `MONGODB_URI='<URI>' .venv/bin/python migrations/<script>`.
The sections below follow the list's order, and each says what its migration does and, but for `create_applications_collection.py`'s, when it runs; a migration whose list line says all there is to say has none.

### `migrate_market_keys.py`

[`migrate_market_keys.py`](../back-end/migrations/migrate_market_keys.py) **must** be run before the code that reads market documents by the canonical key only and the code that queries the stored slug.
An unmigrated market is invisible to every such read: vendors are told the market does not exist at check-in, applicants get a 404 at the public market URL, and organization members get an empty market list.
The migration records every one of its marker documents (`market_document_keys`, `market_slugs` and `market_slugs_unique`) in the `schema_migrations` collection, builds the unique `market_slug` index (stopping to name any stored markets that already share a public address), and the back end refuses to boot unless it can read every marker; the fatal log names every missing one and the script to run.
The check fails closed on anything short of confirmed markers - an unknown migration state is not a migrated one - so a deploy that skipped the migration fails loudly at startup rather than quietly serving half the data.

### `migrate_is_draft_consistency.py`

[`migrate_is_draft_consistency.py`](../back-end/migrations/migrate_is_draft_consistency.py) **must** be run with the code that makes `phase` the single source of truth, and it is the migration whose omission is visible to vendors.
A market the old build published carries `phase: "draft"` + `isDraft: false` (publishing was a `PUT` of `isDraft: false`; nothing advanced the phase), and every read now derives the market's state from `phase`.
`draft` is a recognized phase, so it is taken at face value: until the migration advances those markets to `archived`, an already-live market reverts to looking unpublished - its public check-in URL returns `404`, and its organizer is routed back into the setup wizard.
The migration repairs that disagreement in favour of `isDraft`, because on those documents `isDraft` was the only publish signal that ever existed.
Run it after `migrate_phase.py`: the two are disjoint by construction (one touches only documents _with_ a `phase`, the other only those without), but that ordering means a database migrated in one pass ends up fully consistent.

### `create_applications_collection.py`

[`create_applications_collection.py`](../back-end/migrations/create_applications_collection.py) creates the applications collection and builds both its indexes: `market_id` (the lookup the D9 lock counts on) and the unique compound index on `(market_id, applicant_email, application_type)` that enforces one applicant per market.
The uniqueness is the database's, not the application code's - the write that creates an application is an atomic upsert (`arrive` and `add` in `application_status.py`), and the unique index is what makes it safe under concurrency.
A database that already holds duplicates cannot take the index; the migration detects them and names the conflicting documents rather than failing with a cryptic key-build error.
`back-end/mongo-init.js` runs only against a new data volume and no boot builds the `market_id` index, so a database deployed before the collection gets it from this script or from `init_database.py`; the back end builds the unique applicant index at every boot.
See `api.applications.ensure_application_indexes`.

### `migrate_user_emails.py`

[`migrate_user_emails.py`](../back-end/migrations/migrate_user_emails.py) **must** be run before the code that holds one account per address (E32/F03/S04), the release carrying E32: run it with `--dry-run`, then without, before promoting that release.
The back end builds a UNIQUE index on the stored, lowercased address at boot (`api.users.ensure_user_indexes`) and refuses to boot while any address is stored with capitals, naming this script, or while two accounts share an address, naming them by id.
Register used to check for an address and then insert it, so a double click could make two accounts; which one an organizer keeps is theirs to decide, so the migration names a clash and writes nothing.
If it names accounts that share an address (by id; it prints no address), keep one of each and run it again.

### `check_vendor_day_duplicates.py`

[`check_vendor_day_duplicates.py`](../back-end/migrations/check_vendor_day_duplicates.py) **must** be run, and exit 0, before promoting the release carrying T270, the first whose boot can refuse on a vendor's day held by two records.
That release builds a UNIQUE index on `(market_id, vendor_email, date)` at boot on `attendance` (`api.attendance.ensure_attendance_indexes`) and on `amounts_owed` (`payments.ensure_payment_indexes`), and refuses to boot while any vendor's day in either has two records, which two check-ins, or an amount set as the seat was freed, at the same moment could store before.
The script reads every collection in `unique_indexes.VENDOR_DAY_INDEXES`, each of which its owner builds such an index on at boot.
The script writes nothing: it prints each such vendor's day by market id, date and record id, never by address, and exits 1 when there is any; resolving one is [OPERATIONS.md's](OPERATIONS.md#when-the-back-end-refuses-to-boot).
Daniel runs it through an ops session, with the production address passed inline: `MONGODB_URI='<URI>' .venv/bin/python migrations/check_vendor_day_duplicates.py`.
The merge does not wait on it; the promotion does.

### `migrate_approve_existing_organizations.py`

The release that gates market creation on an organization's approval ([ADR 0052](adr/0052-only-an-approved-organization-creates-markets.md)) refuses a market in every organization that holds no `approval`, so every organization that exists today would stop creating markets the moment it is live.
[`migrate_approve_existing_organizations.py`](../back-end/migrations/migrate_approve_existing_organizations.py) approves each live organization with none, `via: existing`, one conditional write and one history entry each.
Run it with `--dry-run`, which lists the count and the ids and never a name, then without.
It runs once: a completed run records its marker in `schema_migrations`, and a second run finds the marker and changes nothing, so an organization the site admin revoked since is never approved again.

It runs **before** the deploy, never after, for two reasons:

- The build before the deploy ignores the field: its `Organization` ignores unknown fields and every organization write is a `$set` of named fields, so approving early changes nothing there.
- Run after the deploy, it would also approve every organization a stranger made after the gate began, which is the very thing the gate is for.

An organization created between the migration and the deploy is not approved: it shows on the site admin's Approvals page, and Daniel approves it by hand.
A rollback needs nothing undone: the build before the deploy ignores `approval`.

### `migrate_placement_history.py`

[`migrate_placement_history.py`](../back-end/migrations/migrate_placement_history.py) runs **after** its deploy, not before (E40/F01/S01): it moves every `placement_history` entry into `history` with its fields unchanged and drops the old collection, and a run before the deploy leaves behind whatever the old build writes meanwhile.
Once that release is deployed, whenever is convenient, run it with `--dry-run`, which counts the entries it would move, then without.
Nothing waits on it: the release reads `placement_history` beside `history`, so the older placements still show in the Assignment history and a vendor's History tab from the deploy on, nothing refuses to boot, and the release can be rolled back until the script has run ([the market's history](implementation/data/history.md#the-move-from-placement_history)).
It is idempotent, so an early run does no harm, but only a run after moves everything; a later release removes the fallback once every database is moved.

### `migrate_to_one_stage.py`

[`migrate_to_one_stage.py`](../back-end/migrations/migrate_to_one_stage.py) runs **after** the deploy that ships the one stage ([ADR 0016](adr/0016-one-stage-for-applications-and-review.md)), whenever the operator likes, never before it: the build before reads `applications` as an unknown phase, which degrades to archived.
That build reads the three old names as this script would leave them (`LEGACY_STAGE_PHASES` in `back-end/datatypes.py`), writing nothing back, so nothing waits on the script and the deploy can be rolled back until it has run; a later release drops those aliases once it has run on every database.
It moves every market in `applications_open`, `applications_closed` or `review` into `applications`, keeps a market whose vendors apply on its page and that stood in `applications_closed` or `review` (reached only through `applications_closed`) not taking applications (`applicationsStopped`, never over a stop the organizer set or cleared since the deploy), returns a Google Form market that imported nothing to draft to wait for its first import (the dry run names each), and renames those phases in every market's phase history, so the rail reads how far an archived market got from names it knows.
Production held 2 markets when it was written: 1 in an old phase (a market whose vendors apply on its page, in `review`, which comes out not taking applications) and 1 in `market_days`, whose phase history alone is renamed.
A Google Form market returned to draft has its form's publication stamp cleared and, where it has a phase history, a draft entry added to it, as a return to draft would, since only a first import enters the stage; a market with no intake mode is a Google Form market.
Each market is written in one update conditional on the phase the script read.
Run `--dry-run` first and read it, then run it without, from `back-end/` with the production address passed inline and never in `.env`.
It is idempotent: a second run says "Nothing to change".

### `migrate_layouts.py`

[`migrate_layouts.py`](../back-end/migrations/migrate_layouts.py) runs **after** the deploy that makes a floorplan a location's layout (T257), whenever the operator likes; a database `init_database.py` started needs it too, since production holds floorplans the beta saved.
That build reads an unmigrated market without failing: a section or location with no id reads with the id the script would store (`fill_plan_ids` in `back-end/datatypes.py`), and a floorplan the beta saved reads as one of no location and is ignored, so nothing refuses to boot and nothing waits on the script.
A rollback past that build is not clean, whether the script has run or not: the build before keeps no id, no table type and no layout's location or tables, so its first plan write on a market strips them, and once rolled forward that market's layouts read as the beta's and are gone.
After the deploy, a Market Setup tab still open on the bundle before sends its plan without ids; on a market with a layout, its write is refused with "This page was opened before an update" when a row it sends would read with an id the market does not hold (a location a newer page added, or one it renamed), so it never drops a layout, and the organizer reloads.
It gives every section and location without one that id, and each section's copy of its location that location's id, in one update a market conditional on the plan it read, removes every floorplan with no `locationId` (every one the beta saved; none is kept), and deletes every file in the `floorplan_images` GridFS bucket that no floorplan names, read again from every market just before it deletes, but one uploaded after the run began; a run that met a market changed under it deletes no file and leaves the sweep to the next run.
It prints each market it changes and the counts ([the market document](implementation/data/market-document.md#the-boot-refusal-and-the-migration)).
Take a `mongodump` first ([OPERATIONS.md](OPERATIONS.md#backups-and-restoring)), since the images it deletes are gone, then run `--dry-run`, which names each market it would change and counts the floorplans and images it would remove, and read it, then run it without, from `back-end/` with the production address passed inline and never in `.env`.
It is idempotent: a second run changes nothing, and a run that found a market changed under it says so and records no `layouts_v1` marker, so run it again.

### `migrate_drop_organization_lists.py`

[`migrate_drop_organization_lists.py`](../back-end/migrations/migrate_drop_organization_lists.py) runs **after** the deploy of the release carrying T583, whenever the operator likes, and again after any roll forward over a rollback to the release before it ([Rolling back](#rolling-back)).
That release reads and writes an organization's people map alone ([ADR 0025](adr/0025-an-organizations-people-are-one-map.md)), so nothing waits on the script: until it runs, each organization stored before that release still holds the `owner`, `admins` and `members` lists T283 kept beside the map, and nothing reads them.
It removes the three lists from every organization holding a people map, in one write filtered on that map, and drops the boot's three indexes on them (`owner_1`, `admins_1` and `members_1`, found by their key whatever their name: an ascending index on exactly one of the three lists with no other option), leaving every other index alone.
It reads every organization, one being deleted included, since that one still holds its people.
**It refuses, writing and dropping nothing, while any organization holds no people map** (no `people`, or one that is not a map), since that organization's lists are then the only record of its people: it names each by id, never by name, and exits 1, the dry run too.
For those with no `people`, it says to fold them first with `migrate_organization_people.py` from the last commit that holds it, and prints the two commands that make a worktree of that commit; [a backup older than 2026-11-19](#a-backup-older-than-2026-11-19) gives the whole fold.
For those whose `people` is there but not a map, it says to repair them by hand, since the fold leaves them alone.
After either, run it again.
Run `--dry-run` first: it writes and drops nothing and prints how many organizations it would change, how many already hold only their map, and the indexes it would drop.
That dry run is the read-only count of what the run will change, and only its counts go into the team's records, never an id.
Then run it without, from `back-end/` with the production address passed inline and never in `.env`.
It is idempotent and safe beside another run: a second run says the migration has already run, and an index another run dropped first counts as dropped.

#### A backup older than 2026-11-19

Production's organizations were folded into their people maps on 2026-11-19, by T283's `migrate_organization_people.py`, which T583 deleted.
A restore of a backup taken before then ([OPERATIONS.md](OPERATIONS.md#backups-and-restoring)) can hold organizations with no people map, which the release carrying T583 reads as holding nobody, so their people lose every place and every market role through them until they are folded.
Fold them right after the restore, before anyone works on an organization, with that migration from a worktree of the last commit that holds it.
Run these in a checkout of `main`:

```bash
cd "$(git rev-parse --show-toplevel)"
git worktree add ../fold "$(git rev-list -n 1 HEAD -- back-end/migrations/migrate_organization_people.py)^"
cd ../fold/back-end
MONGODB_URI='<URI>' <checkout>/back-end/.venv/bin/python migrations/migrate_organization_people.py --dry-run   # writes nothing
MONGODB_URI='<URI>' <checkout>/back-end/.venv/bin/python migrations/migrate_organization_people.py
```

The first line moves to the repository's root, since from `back-end/` the pathspec finds nothing and `../fold` would be a worktree inside the checkout.
`<checkout>` is the path of the checkout the worktree was added from, whose `.venv` runs the fold; the fold imports the worktree's own back end.
It writes `people` on every organization that has none, keeping the lists beside it, and lists any it leaves alone: one that changed during the run, which a second run folds, and one with no owner or holding an id that cannot be a key of the map, which must be repaired by hand before the next step runs.
Then, back in the checkout's `back-end/`, run `migrate_drop_organization_lists.py` with `--dry-run` and then without, as above, and remove the worktree (`git -C <checkout> worktree remove ../fold`).

### `migrate_drop_account_organizations.py`

[`migrate_drop_account_organizations.py`](../back-end/migrations/migrate_drop_account_organizations.py) removes the `organizations` list from every account that holds it, in one `$unset` filtered on the field.
Nothing on `dev` reads it, and Register, `create_account.py` and `create_test_user.py` no longer write it, so an account made by the release carrying this change never holds one.
**It runs only after the release carrying T583 is live, and never before**: production runs `main` past the v1.1.0 tag, deployed on 2026-11-20 at `e10a87e2`, which already carries T311's sign-in on the server and T283's people map and not T583.
That code builds each account it loads as a `User` that requires `organizations` (`back-end/datatypes.py`) and reads it into the sign-in's answer (`back-end/api/users.py`), so an account without the field cannot sign in there; T583 is the release that stopped reading it.
Read the deployed commit before running it ([how a deploy proves itself](#how-a-deploy-proves-itself)), not the date of a release.
It is forward-only in effect: after it runs, a rollback to a release that requires the field signs in no account ([Rolling back](#rolling-back)).
Run `--dry-run` first: it writes nothing and prints how many accounts it would change and how many already hold none.
Then run it without, from `back-end/` with the production address passed inline and never in `.env`.
It is idempotent and safe beside another run: a second run says the migration has already run.

### `migrate_assignment_state.py`

The release carrying T316 stores each market's assignment state, and Publish results stores the revision it stood on.
Run [`migrate_assignment_state.py`](../back-end/migrations/migrate_assignment_state.py) **after** that release is deployed, and again after any roll-forward past a rollback.
Run it with `--dry-run`, which names each market it would change by id and what it would set, and counts them, then without.
Until it runs, that release reads each market's state off its rows by the same rule ([the assignment's lifecycle](implementation/modules/assignment-lifecycle.md)), so nothing refuses to boot, and running it changes nothing a market shows.
A market that changed between the script's read and its write on three tries is listed as skipped, and running it again sets it.
A market whose stored assignment does not parse is left alone and listed by id; the app cannot read it either, and the script never changes it.

### `migrate_owed_day_state.py`

The release carrying T335 stores each owed table-day's state ([payments](implementation/data/payments.md#the-owed-days-state)).
Run [`migrate_owed_day_state.py`](../back-end/migrations/migrate_owed_day_state.py) right **after** that release is deployed, and again after any roll-forward past a rollback.
Run it with `--dry-run`, which names each record it would change by market id, date and record id, never an address, says what it would set, and counts them, then without.
It also drops each amount an Admin set on a day the vendor no longer holds, which no line shows, and records an `owed_dropped` entry in the market's history for each, naming the amount and who set it (Daniel's choice, T335).
Until it runs, that release reads each record from the fields the release before wrote, so nothing refuses to boot and nothing a vendor's Payment tab shows changes; until then a hidden amount is dropped, with its entry, only when its day is next seated, which is why it runs right after the deploy.
A record that changed between the script's read and its write on three tries is listed as skipped, and running it again sets it; a record whose fields do not parse is left alone and listed by id.

### `migrate_application_status.py`

The release that serves each application's review state (T277 ticket 02) reads every stored application by the owner's rules ([the application document](implementation/data/application-document.md#the-migration)).
Run [`migrate_application_status.py`](../back-end/migrations/migrate_application_status.py) right **after** that release is deployed and before any organizer uses Begin assignment, on Daniel's word, which their word to merge it gives.
Run it again after any roll-forward past a rollback.
Run it with `--dry-run`, then without.
Its first lines count the applications of the live markets in each stored status, missing ones included: run with `--dry-run`, that is the read-only count of production decision 9.6 of T277's report asks for, before any write.
It then names each application it would change by market id and application id, never an address, says what it would store (a status, an origin, a mark for the deal), and counts them.
Until it runs, that release reads each application as the migration would store it, so nothing refuses to boot, and a screen shows one thing differently: an application stored with no status (missing, null or empty) counts as open for Begin assignment's guard and for the Stats tab's "open to review", while no list serves it, so the guard holds that market with "Finish deciding" and nobody can decide the application it counts.
The migration stores `open` on it, which is why it runs before any organizer uses Begin assignment.
What running it changes is that the next deal on each market deals the applications it found waiting for the deal, which the market's history reads as dealt ", having waited for the deal".
An application that changed between the script's read and its write on three tries is listed as skipped, and running it again sets it; one whose status no state names, or whose old status would read as another state, is left alone and listed by id.

### `migrate_retire_old_sign_in_fields.py`

[`migrate_retire_old_sign_in_fields.py`](../back-end/migrations/migrate_retire_old_sign_in_fields.py) runs **after** the deploy of the release that stops reading the old sign-in fields and the `remember_token` cookie, and never before it.
An account keeps each code, reset link and verification link as a record under `secrets` ([ADR 0028](adr/0028-an-accounts-sign-in-secrets-are-one-machine.md)), and an organizer's sign-in as a record in `organizer_sessions` ([ADR 0029](adr/0029-an-organizers-sign-in-is-kept-on-the-server.md)).
That release reads none of the fields they replaced, so nothing waits on the script: until it runs, an account stored before the records may still hold `otp`, `otp_expires`, `otp_attempts`, `password_reset_token`, `password_reset_token_expires`, `verification_token` and `verification_token_expires`, and nothing reads them.
It unsets those seven fields on every account holding any of them, in one write filtered on that, and drops the two indexes on `password_reset_token` and `verification_token`, found by their key whatever their name, leaving every other index alone.
It never touches `secrets`, `login_id` or any other field.
Run `--dry-run` first: it writes and drops nothing and prints how many accounts it would change, how many already hold none, and the indexes it would drop.
That dry run is the read-only count of what the run will change, and only its counts go into the team's records, never an id.
Then run it without, from `back-end/` with the production address passed inline and never in `.env`.
It is idempotent and safe beside another run: a second run says the migration has already run, and an index another run dropped first counts as dropped.

**The order that is safe for production.**
The release before this one, the one carrying the records, issues no old sign-in id and no old code or link, and it reads an old sign-in id only while that id is under 30 days old.
So the release that stops reading the old shapes signs no one out once 30 days have passed since the deploy of the release carrying the records, because each old id ends by its own length, and no old code or link is pending by then, each having lived an hour or less (a day at most in `v1.1.0`).
That release reached production as the by-hand deploy of `main` at `e10a87e2` on 2026-11-20 11:21 UTC, so those 30 days end on 2026-12-20 11:21 UTC.
An Instant Rollback on Vercel since then moves that date, so read the build production serves first, with `curl https://api.conventioner.io/healthz` ([operations](OPERATIONS.md)).
A deploy before 2026-12-20 11:21 UTC signs out each browser still signed in only by an old id: the `remember_token` cookie, or a session it restored.
There is nothing else to wait for or to judge.
Run this script after the deploy.

### `migrate_business_name.py`

[`migrate_business_name.py`](../back-end/migrations/migrate_business_name.py) runs **after** the deploy that ships the built-in business name ([ADR 0042](adr/0042-every-form-asks-a-built-in-business-name.md)), never before it.
It runs once per market whose form asks a business name question of its own, past that market's applications stage where its vendors apply on its page, and with no import of that market under way; `--list` and `--dry-run` come first.
Its procedure and refusals are in [moving a market's business name question to the built-in field](OPERATIONS.md#moving-a-markets-business-name-question-to-the-built-in-field).
It is forward-only: after it runs, a rollback leaves the business names stored and unshown until the release is promoted again.

### Repairs on no release's list

Each of these brings a database older than some past change up to it, and a database `init_database.py` started needs none of them.
None records a boot marker, which is kept for damage nobody would see, as `migrate_market_keys.py` repairs.
The damage the publishing, timestamp, tier, table-code and table-share repairs mend shows where someone sees it, and refusing to boot over such a failure would teach an operator that a refusal is noise.
A local stack's database takes one with `docker compose run --rm backend python migrations/<script>`, from the repository's root.

#### `migrate_publishing_to_market_days.py`

Before [`migrate_publishing_to_market_days.py`](../back-end/migrations/migrate_publishing_to_market_days.py)'s release, publishing was `draft` to `archived`, so `archived` meant both a market just gone live and one that is over; a market now goes live by moving to `market_days`, which alone serves check-in, so a market the old build published drops off the air without this.
It tells published from abandoned by the assignment alone: every archived market holding a stored seat moves to `market_days`, one archived since from `assignment`, `offers` or `market_days` included, and one with none is left.
Run `migrate_phase.py` first, for a market with no phase at all.
It takes `--dry-run`, and a market already in `market_days` is left alone.

#### `migrate_submitted_at_to_iso.py`

The import once stored a timestamp as the form wrote it (`9/12/2025 18:22:56`), before [`migrate_submitted_at_to_iso.py`](../back-end/migrations/migrate_submitted_at_to_iso.py)'s release, which the solver's "earliest first" priority rule could not parse, scoring every imported vendor last, and which the review queue sorted as text, out of order.
It rewrites each such `submitted_at` as ISO 8601.
A value nobody can read is left as it is and named, never guessed at.
It takes `--dry-run`, and leaves a value that is already ISO.

#### `migrate_tier_preference_per_date.py`

`essential_tier_preference` was once one set of tiers for the whole application; a tier is a hard filter and sets the price, so one set let the solver place a vendor, and charge them, at a tier they offered on another day.
A flat answer meant "these tiers, on every date I am available", and it becomes exactly that.
An answer with no date to key it by is left, and the solver names that applicant as incomplete.
[`migrate_tier_preference_per_date.py`](../back-end/migrations/migrate_tier_preference_per_date.py) takes `--dry-run`, and leaves an answer already keyed by date.

#### `migrate_table_code_separator.py`

A table's name was once its section and number run together ("Front Row1"), and it is also the key the tables grid matches a stored assignment by and the code check-in reads, so an assignment made before the space would fall off the grid and show again as tables that do not exist.
[`migrate_table_code_separator.py`](../back-end/migrations/migrate_table_code_separator.py) splits each stored code by the market's own sections, longest name first; a code no section claims is left as it was.
It is not safe on a market with both a section "Hall" and a section "Hall 2": it reads "Hall 21" as table 1 of "Hall 2", even where it is already spaced as table 21 of "Hall", so a second run, or a run over an assignment made since the space, moves that table to the other section.
It rewrites the stored statistics with the placements, so the two agree until the next run derives them again, and addresses each entry by its place in its list, so a write to the rest of the document survives.
It takes `--dry-run`.

#### `migrate_table_share_answer.py`

The table-share question's answer was once stored as typed under `essential_table_share_email`, so an address wrapped in a sentence or typed in another case paired nobody.
[`migrate_table_share_answer.py`](../back-end/migrations/migrate_table_share_answer.py) rewrites each as the write stores it now, the address read out of the words and the words kept under `essential_table_share_answer`, so that the next import of an unchanged file does not read it as changed and send an approved vendor back to review.
An application stored with its words kept and no further addresses is read again from its words.
It prints application ids, never an address, takes `--dry-run`, and leaves an application already in shape.

#### `migrate_roles.py`

[`migrate_roles.py`](../back-end/migrations/migrate_roles.py) removes the old `owner`, `editors` and `viewers` lists from each market that holds a `roles` map, naming and leaving one that holds none, and the old `users` list from each organization, and sets a market's missing `organization` to null.
It has no dry run.

#### `migrate_to_uuid.py`

[`migrate_to_uuid.py`](../back-end/migrations/migrate_to_uuid.py) gives each user, organization and market that lacks one a UUID `id` (skipping, with a warning, one with no address or name to move references from), builds the unique indexes on `id`, and moves the references from names and addresses to ids: an account's `organizations`, an organization's `owner`, `admins`, `members` and `markets`, a market's `organization` (to `organization_id`) and the keys of its `roles`, and a source-data row's `market_name` (to `market_id`).
It has no dry run.

## Files

| File                                                                              | Purpose                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`release-please-config.json`](../release-please-config.json)                     | Configures release-please: release type `simple` (driven by conventional commits alone, no language's package file parsed), tags `vX.Y.Z`                                                                                                                                              |
| [`.release-please-manifest.json`](../.release-please-manifest.json)               | Tracks the current version per package, auto-updated by release-please                                                                                                                                                                                                                 |
| [`.github/workflows/release-please.yml`](../.github/workflows/release-please.yml) | GitHub Actions workflow that runs release-please on pushes to `main`                                                                                                                                                                                                                   |
| [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml)                 | GitHub Actions workflow, started by hand, that deploys `main`                                                                                                                                                                                                                          |
| [`scripts/deploy_proof.py`](../scripts/deploy_proof.py)                           | Every check the Deploy workflow makes: the Test run on `main`, and each build's commit, headers and deep link ([how a deploy proves itself](#how-a-deploy-proves-itself))                                                                                                              |
| [`.github/workflows/promote.yml`](../.github/workflows/promote.yml)               | GitHub Actions workflow, started by hand from `dev` with a commit's sha, that fast-forwards `main` to it as the Promote App                                                                                                                                                            |
| [`scripts/promote_check.py`](../scripts/promote_check.py)                         | Every check the Promote workflow makes before it moves `main`, read-only ([how a promotion proves itself](#how-a-promotion-proves-itself))                                                                                                                                             |
| [`scripts/github_runs.py`](../scripts/github_runs.py)                             | The reading of the Test workflow's runs, and the one authenticated GitHub read, that Deploy's and Promote's checks, the Test workflow's first job ([`scripts/ci_suite.py`](../scripts/ci_suite.py)) and its retry report ([`scripts/e2e_retries.py`](../scripts/e2e_retries.py)) share |
| `CHANGELOG.md`                                                                    | Auto-generated changelog, written by release-please and never by hand                                                                                                                                                                                                                  |
