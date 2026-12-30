---
layer: implementation
kind: testing
describes:
  - back-end/tests/conftest.py
  - front-end/e2e/helpers/fakeDiscord.ts
  - front-end/playwright.config.ts
  - front-end/src/__tests__/helpers/componentSources.ts
  - front-end/src/__tests__/proposalLedger.test.ts
  - front-end/src/__tests__/support/mathCalls.ts
  - front-end/src/__tests__/support/noNetwork.ts
  - front-end/src/__tests__/support/setup.ts
  - scripts/lib/stack-identity.sh
  - scripts/nm-test.sh
  - scripts/seed_fixture.sh
sources:
  - E34/F03/S02
  - E35/F02/S01
  - E41/F01/S01
---

# Testing Conventioner

How to run each suite, and what each covers.
The testing nodes of the [knowledge graph](implementation/testing/README.md) hold the sharp edges of each; the [Google Form corpus](../back-end/tests/test_data/README.md) is the suite's realistic data.
The sharp edges are in the testing nodes: [E2E patterns](implementation/testing/e2e-patterns.md), [E2E seeds](implementation/testing/e2e-seeds.md), [the market journey spec](implementation/testing/the-market-journey-spec.md), [the layout's E2E](implementation/testing/floorplan-e2e.md), [CI and the gate](implementation/testing/ci-and-the-gate.md), [the assignment behaviour suite](implementation/testing/assignment-behaviour-suite.md) and [the real-MongoDB suite](implementation/testing/real-mongo-suite.md).
The stack is seeded by [`scripts/seed_fixture.sh`](../scripts/seed_fixture.sh), Playwright is configured in [`front-end/playwright.config.ts`](../front-end/playwright.config.ts), and [`scripts/nm-test.sh`](../scripts/nm-test.sh) runs every suite on a stack of its own; the no-mistakes gate runs only its real-data checks (`--real-data-only`), [the comment check](implementation/conventions/code-holds-no-comments.md) and [a lint of the front-end, docs and root Markdown files a branch changes](implementation/testing/ci-and-the-gate.md#the-gates-lint-step).
Before a merge, the suites run only in CI's required jobs: Playwright on the laptop was most of every gate run and the heaviest load the machine saw, and CI ran every suite again anyway ([CI and the gate](implementation/testing/ci-and-the-gate.md#the-no-mistakes-gate)).

## What a builder runs

Before it delivers, a builder runs only the tests its change reaches.
On the back end and the front end it runs them by their names, and runs a whole test file only when the change reaches every test in it.
For a change to shared setup or a helper many tests use, it runs a few of those tests by name.

- **Back end**: the tests the change reaches (those you wrote or changed, and those of the behaviour you changed), with `cd back-end && python -m pytest <file>::<test> -q`, or `python -m pytest <file> -k '<names>' -q`.
  The real-MongoDB tests among them run through `scripts/real-mongo-test.sh tests/real_mongo/<file>::<test> -q`, since a plain pytest run skips them.
  For a test in a class, pytest and the script both take `<file>::<Class>::<test>`.
- **Front end**: the Vitest tests the change reaches, with `cd front-end && npm run test:unit -- <file> -t '<part of the name>'`, and `npm run type-check`.
  `-t` reads a regular expression, so the part given holds none of its special characters, such as brackets, `?`, `+` or `$`.
  A pattern that matches nothing skips every test and exits 0, so a run counts only when its `Tests` line counts as many passed as the tests you meant to run.
- **E2E**: on the worktree's stack (a team worker's: `~/agent-team/bin/team-stack up`, which seeds a new stack itself, and `team-stack seed` to seed it again; a person's: `scripts/th-compose.sh up -d` then `./scripts/seed_fixture.sh`), `python3 scripts/affected-specs.py --run` from the worktree root.
- **Pictures**: for a change of look, on the same stack, `scripts/screenshots.sh`, which compares the [key screens' pictures](implementation/testing/the-key-screens-pictures.md) and, with `--update-snapshots`, makes them again and draws each 20 times over, which runs [under the machine's heavy-run lock](implementation/testing/the-key-screens-pictures.md#running-it): `~/agent-team/bin/team-heavy run -- scripts/screenshots.sh --update-snapshots`, or a person's `flock -o ~/.local/state/agent-team/heavy.lock scripts/screenshots.sh --update-snapshots`.
- **Lint**: `cd front-end && npm run lint:check` for a front-end change, and `python3 scripts/ruff_gate.py` (run with the ruff that `back-end/requirements-dev.txt` pins) for a Python one, since each refuses [constructs reviews kept finding](implementation/testing/ci-and-the-gate.md#the-constructs-reviews-kept-finding): on the front end `axios` imported outside `utils/api.ts`, `isAxiosError`, `localStorage` outside its utilities, a class selector in an E2E spec and a button that wears none of the [shared styles](implementation/conventions/every-button-wears-a-shared-style.md), and on the back end ([the ruff gate](implementation/testing/ci-and-the-gate.md#the-back-ends-ruff-gate)) an unused import or variable, a blank-line slip or whitespace on a blank line, and a new line past 100 characters.
- **The import gate**: `python3 scripts/import_gate.py` for a change to a back-end import, which holds [which module may import which](implementation/conventions/which-module-may-import-which.md); `scripts/nm-lint.sh` leaves it out on purpose, since CI runs it on every pull request.
- **The knowledge graph**: `python3 scripts/knowledge_graph.py check` when you changed any Markdown.
- **The comment check**: `comment-check check --base origin/dev` when you changed a file it reads, since a new comment fails it ([code holds no comments](implementation/conventions/code-holds-no-comments.md)).

It never runs a whole suite, which CI runs on every merge queue trial commit and every push to `main`, and on a push to `dev` only when the queue did not test it ([CI and the gate](implementation/testing/ci-and-the-gate.md#which-suite-a-run-runs)).
On a pull request's head CI runs the suites too, but of the E2E suite, on one into `dev`, [the specs the test map names](implementation/testing/ci-and-the-gate.md#what-a-pull-requests-e2e-run-runs) for it, or every spec on any doubt.
That is Daniel's rule (2026-11-15): a whole suite run on the machine every worktree shares repeats what CI runs anyway, beside every other task's work.
The E2E specs are chosen by `affected-specs.py`, since the whole suite takes about an hour and a half locally, while CI's [test map](implementation/testing/the-test-map.md#choosing-a-builders-specs) says which specs a change reaches, and the script runs them by score up to 30 of CI's minutes, a spec the change edits whatever the cap, and leaves the rest to CI, whose pull request run runs every spec the map names and whose merge queue run runs every spec.

## Quick Start: Seed Fixture

The fastest way to get a working test environment:

```bash
./scripts/seed_fixture.sh            # in a treehouse worktree: the slot's stack
./scripts/seed_fixture.sh --primary  # the primary checkout's stack
```

The script empties the stack's database first (`back-end/reset_database.py`), so it seeds only a stack it is told, and otherwise refuses before it touches anything.
The order it takes its stack in, and when it refuses, is the one rule in [`scripts/lib/stack-identity.sh`](../scripts/lib/stack-identity.sh), which `scripts/seed_walk_market.sh` ([walking the flows](implementation/testing/walking-the-flows.md#local-stack)) and `scripts/screenshots.sh` ([the key screens' pictures](implementation/testing/the-key-screens-pictures.md#running-it)) source too, so a fix to it reaches all three.
It used to fall back to the primary stack's defaults, so a run outside a slot that had not yet exported its own stack wiped the primary checkout's local database.

It seeds a stack that already runs and never starts one: start the stack first, as the [E2E section](#end-to-end-e2e-tests) shows.
With the stack's back end not running, or not answering within 60 seconds, it exits non-zero before it resets anything.
It used to bring a stopped stack up itself, so a seed after a refused or forgotten start left a stack outside whatever owned the slot's stacks.

Its one temporary file, a cookie jar for the seed's own sign-in, is made under `$TMPDIR`, else `/tmp`, so a sandboxed session that refuses `/tmp` seeds a stack with `TMPDIR` set to a directory it may write.

On a running stack it empties the database, creates the test users, creates an organization
(`Seed Test Org`, reused if the user already has one), and creates a market in it.
The output prints the credentials and market ID.

Two verified users are created: the main test user, and a second user that
deliberately belongs to no organization (`e2e-noorg@example.com`) so the e2e suite can
exercise the zero-organization state of the market-creation org picker.

Override credentials:

```bash
TEST_EMAIL=myuser@example.com TEST_PASSWORD=mypass \
  NO_ORG_EMAIL=mynoorguser@example.com NO_ORG_PASSWORD=mynoorgpass \
  ./scripts/seed_fixture.sh --primary  # omit --primary in a treehouse worktree; a team worker's: team-stack seed
```

## Back-End Tests

```bash
cd back-end
pip install -r requirements.txt -r requirements-dev.txt
python -m pytest tests/ -v
```

Install **both** files. `requirements-dev.txt` is only `pytest`, coverage.py (for [the test map](implementation/testing/the-test-map.md)), uv (for the lock check) and what they need; it does not pull in the runtime
dependencies, and the suite imports the application. `scripts/nm-test.sh` installs both, which is
why it passes where a hand-run `pip install -r requirements-dev.txt` does not.
The suite also uploads a real PDF floorplan, with an empty `PATH`, so it proves the Python requirements alone draw a PDF, as they must on production's Vercel function, which installs no system package.

The suite covers the assignment algorithm, statistics, attendance,
CSV import column mapping, schema generation, role validation, the human check and its bypass, the
Conventioner data model (market phases, `is_draft` computed strictly from `phase`, application
form/status models, and backward compatibility with existing market documents), the `phase`
backfill migration, the `applications` collection migration, the server-owned market fields
preserved across updates, the application form endpoints (`test_application_form.py`:
permission checks, field/key/option validation, `order` renormalization, server-owned
`published_at`/`essential_options`, and the D9 lock refusing edits on every write path once an
application exists or the market leaves `draft`), and the essential form fields
(`test_essential_fields.py`: offering derivation, answer validation, freeze-on-first-answer,
server-owned options stripped from client payloads, and the `essential_` prefix guard).
`test_application_write.py` covers the one write path both intake routes share - including that a
form of only the essential questions is still a form, so such a market can actually receive the
applications its phase lets it open.
`test_assignment_behaviour.py` is the solver's behavioural suite; change placement against it
rather than beside it.
`test_synthetic_form_exports.py` holds every file of the Google Form corpus to the bytes
`tests/fixtures/synthetic_form_exports.py` makes, so a pasted or hand-edited fixture fails.
`test_csv_proposal.py` holds the rules that read a Google Form's responses into a proposal to the
answer key they were measured against on those five exports, `test_csv_proposal_plan.py` does the
same for what the file says about the plan, and `test_csv_proposal_api.py` pins that asking for one
writes nothing.
`test_google_forms_corpus.py` pins the five synthetic exports in `tests/test_data/google_forms/`:
each one's row count, header row and table-size answer counts.

A test count is deliberately not quoted here: it goes stale on the next commit, and the suite
either passes or it does not.

`test_attendance_api.py` additionally pins the public slug lookup (queried via the
stored `slug` field for an indexed, O(1) lookup rather than a collection scan), which
decides whether the market's vendor page is live: it serves a market past `draft`
and refuses a draft, on both a document that stores a `phase` and one written before the
field existed (where the phase is derived from `isDraft`).

The market phase lifecycle adds seven suites:

- `test_guards.py` - the guard registry (`back-end/guards.py`) in isolation: which edges
  are valid, the `form_has_fields` guard passing and failing, and the import-time
  self-check that rejects a registry whose tables disagree (a guard on an unreachable
  edge, an entry invariant an inbound edge fails to carry).
- `test_transition_api.py` - `POST /markets/<id>/transition` through the Flask test
  client, so the wire contract is covered and not just the registry: the status codes,
  the ADMIN permission gate, the camelCase blocker payload the front-end binds to, and
  the `409` when the phase changes underneath a request in flight.
- `test_market_document_keys.py` - reads of raw market documents name the canonical
  camelCase key and the slug index and markers the app boots on are seeded or verified;
  the public slug lookup is one indexed query rather than a collection scan.
- `test_market_slug.py` - pins that `Market.slug` is derived from the name (never
  writable from a request body), every write persists it, and the public slug lookup (`market_by_slug`)
  is one indexed query with a projection the caller controls.
- `test_market_phase_consistency.py` - a market reports the same phase whichever endpoint
  served it (the list endpoint used to hand back raw documents while the detail endpoint
  derived the phase, so the two could disagree about pre-migration markets).
- `test_migrate_market_keys.py` - the migration leaves every market in canonical form
  (camelCase keys, no legacy snake_case spelling, and a stored slug); camelCase wins
  where a document carries both, the slug is backfilled from the name and repaired
  when it disagrees, the index is built, and it is idempotent.
- `test_migrate_is_draft_consistency.py` - the `isDraft`/`phase` reconciliation migration:
  a market the old build published (`phase: "draft"` + `isDraft: false`) has its _phase_
  advanced to `archived` rather than being confirmed as a draft, a stale `isDraft` on an
  already-advanced market is recomputed from the phase instead, a document with no `phase`
  is left untouched (it is `migrate_phase.py`'s to backfill, and flipping `isDraft` would
  silently archive every legacy draft), the writes are condition-checked so a concurrent
  transition cannot have a stale value written over it, and it is idempotent.

The boot-time defenses add seven suites: one per thing the app refuses to start without
(`test_secret_key.py`, `test_cors.py`, `test_captcha.py`, `test_email.py`,
`test_session_storage.py`, `test_proxy.py`), and `test_public_endpoint_defenses.py`, which
pins the refusal itself: what it names, that `ALLOW_INSECURE_LOCAL_DEV` is the only thing
that waives it, and that `back-end/.env.example` still boots as it stands. Two more cover the
machinery underneath: `test_configured_secret.py` (a blank or published placeholder is not a
configured secret) and `test_env_file.py` (the `.env` loader, and that the real environment
wins over the file).

Requirements: `pytest` (listed in `requirements-dev.txt`), and no database connection, since the tests use in-memory fakes, except for the real-MongoDB suite below.
Most shared fakes in `back-end/tests/conftest.py` read a filter with `mongo_matches` (the applications, markets and organizations fakes, the sign-in attempts fake's conditional `$inc` and the GridFS fake's `find`), and so do many fakes of a single test file; it answers as MongoDB does for every case in `back-end/tests/mongo_cases.py` and raises `UnmodelledQuery` on an operator it does not model, so a test of a filter it cannot read fails instead of passing.
`test_the_shared_matcher.py` checks it against that table on every run, and the real-MongoDB suite checks the table against the server.
`FakeApplicationsCollection`, which stands in for applications and every record beside a market, writes with `mongo_update`, sorts and limits, and projects with `mongo_project` as the server does, and answers the server's matched and modified counts; it refuses an update operator, sort or projection it does not model the same way, and `test_the_shared_applications_fake.py` checks it against the same module's update, read and projection tables.
`FakeMarketsCollection` and `FakeSlugMarketsCollection`, the markets fakes, apply an `update_one`'s or a `find_one_and_update`'s filter with `mongo_matches` and its update with `mongo_update`, `update_one` answering the server's matched and modified counts and `find_one_and_update` the market before or after the write as the driver does, or none when nothing matched, so a market write that holds what it read matches nothing over a market that no longer holds it; `test_the_shared_markets_fakes.py` checks them against the update table.
So a read that fetches too little, or a write the server would apply otherwise, fails here rather than in production.
Shared module stubs live in [`back-end/tests/conftest.py`](../back-end/tests/conftest.py), which also points the `.env` loader at a path that does not exist.
The suite reads no `.env`, so a stale one on your machine cannot change its result.
It turns `ALLOW_INSECURE_LOCAL_DEV` on unless the shell set it, and clears `DISABLE_CAPTCHA`, `DISABLE_EMAIL`, `DISCORD_FAKE`, `CLIENT_DOCUMENT_FAKE` and `DISABLE_USAGE_LIMITS` before any test runs, so a shell that exported a stack's switches cannot change its result either; a test that needs a switch sets it itself, and `test_the_suite_reads_no_switch_from_its_shell.py` keeps that true.
It also clears `SENTRY_DSN` at import, so a shell's DSN can never send a test's error to Sentry ([error tracking](implementation/modules/error-tracking.md)).
It clears `MONGODB_URI`, `MONGODB_HOST` and the other `MONGODB_*` variables the back end connects by, and names a port nothing listens on in their place, so a test that reaches a collection no fake stands in for fails at server selection instead of reaching the database a shell exported; a test that needs one sets it itself, and `test_the_suite_reads_no_database_from_its_shell.py` keeps that true.
The real-MongoDB suite below reads `REAL_MONGODB_URI` instead, which this leaves alone.
It hashes every password at bcrypt's lowest cost, 4, where the app hashes at flask-bcrypt's default of 12, since a hash at 12 takes about 0.16 s and the tests that sign in make many: `back-end/tests/conftest.py` lowers it on flask-bcrypt's `Bcrypt` class before any module makes its own, so it holds for the app's and `create_account.py`'s, and for the stand-in hash an address with no account is checked against; `create_test_user.py` hashes its fixture accounts at 4 itself.
`test_the_app_hashes_at_bcrypts_full_cost.py` holds the app and `create_account.py` to 12 outside that lowering, in a fresh interpreter, and the app's config to no `BCRYPT_LOG_ROUNDS`.

A stub is installed only when the real package is not importable, so with `requirements.txt` installed, as in CI, the real modules win.
Without it, a test module that calls `skip_without_real_dependencies` before it imports `app.py` skips itself, since the `flask` stub is no web framework.
The unreachable address the suite names carries no timeout, since `db_config` passes its bounds as keywords, which win over the URI's.
A test that a defense holds unsets `ALLOW_INSECURE_LOCAL_DEV`, and a test of what the hatch skips sets it itself; most other tests do not care what it skips.
Unless the shell sets `SESSION_TYPE`, the suite keeps sessions in the signed cookie (`null`), so it writes no session into the source tree: on disk they went to `back-end/flask_session`, which a container that ran the back end leaves owned by root, and every signed-in test then answered 401 on that checkout.
The app loads a session by its sign-in's secret, so a test that signs in by writing an address into `session["_user_id"]` and patching `UsersApi.get_user` calls `sessions_load_through_get_user`, which points the loader at that patch.
A test of who may do what, not of session hardening, also sets `login_manager.session_protection` to `None`: `strong` compares the session's `_id` with the browser's identifier, which a session written by hand does not hold, and signs the request out.

A module that imports `app.py` does so at collection time, before any fixture has run, so `conftest.py` prepares the boot at import.
It answers the market-migration probe with a database that reports every marker of `MARKET_MIGRATION_IDS` applied, and stands in for each collection the boot builds indexes on, the lookup indexes among them.
Only those are redirected, so a test that reaches another collection no fake stands in for still fails, and what the lookup indexes build is `test_lookup_indexes.py`'s to check.

`stored_market` derives the slug from the market's name with `market_name_slug`, as `Market.slug` and a rename do, since the public lookup queries the stored slug: a hard-coded one could pin a market to a URL its name does not spell.
`seen_as_stored` answers `{}` for an application that is not stored, so a verdict on it is refused for what it is and not for naming nothing it saw.

### The real-MongoDB suite

`back-end/tests/real_mongo/` runs against a real MongoDB server, named by `REAL_MONGODB_URI`, each test on a database of its own that it drops.
Unset, every test there skips, so an `nm-test.sh` run stays hermetic; CI's `backend` job runs it on a `mongo:7` service, the local stack's version ([why not production's 8.0](implementation/testing/real-mongo-suite.md#the-mongodb-version)), and sets `REAL_MONGODB_REQUIRED=true` so it can never skip.
It refuses a `mongodb+srv://` URI, a host that is not loopback and the primary checkout's port 27017.
Run it with `scripts/real-mongo-test.sh`, which starts a MongoDB of its own for the run and removes it however the run ends:

```bash
scripts/real-mongo-test.sh  # the whole package
# One test: the arguments are pytest's, from back-end/.
scripts/real-mongo-test.sh tests/real_mongo/test_the_applicant_side_races.py::TestOneApplicantIsOneApplication::test_a_waitlist_application_beside_it_is_its_own -q
```

Its server is made and removed as [the real-MongoDB suite](implementation/testing/real-mongo-suite.md) describes; its Python is `PYTHON_CMD` (default `python3`), with both requirements files installed.
Never start a MongoDB for the suite by hand with `docker run`: removing such a container leaves the image's two anonymous volumes, about 0.3 GB a run, with nothing saying whose they are.
Against a worktree stack's MongoDB instead, its port from `eval "$(~/agent-team/bin/team-stack env)"` for a team worker, else from `scripts/th-compose.sh ports`:

```bash
cd back-end
REAL_MONGODB_URI="mongodb://admin:secret@127.0.0.1:<port>/?authSource=admin" python -m pytest tests/real_mongo
```

[The real-MongoDB suite](implementation/testing/real-mongo-suite.md) says how each test's database is made and bound, and what its fixtures give.

## Front-End Unit Tests

```bash
cd front-end
npm run test:unit
```

Tests cover the API client (it sends credentials, attaches no request interceptor and adds no
request transformer but the size refusal, so no identity can be smuggled onto a request) and
`parseMarketFromApi()` (`market.test.ts`), which keeps everything the server sends about a
market - the phase, the application form, the intake mode, the form lock and every key of the
plan, `floorplans` included - since every screen reads the parsed market and the plan's autosave
writes a working copy built from it. The same suite covers `openMarket()` and `marketPath()`: every
phase opens the market's own screens, addressed by id. `marketStore.test.ts` covers the one holder of
the open market (keyed by id, re-read after writes, never shows another market's copy), and
`noMarketInTheBrowser.test.ts` fails if any source file stores the market in `localStorage` again.
The application form builder is covered by three suites:
`applicationForm.test.ts` (the shared validator: which forms Save blocks with a hint - a
field the organizer has not started filling in - versus a validation error such as a bad,
blank, or duplicate key or option), `formBuilder.test.ts` (the `FormBuilder` component:
auto-deriving a field key from the label until the organizer hand-edits the key,
renumbering `order` contiguously as fields are added and removed, putting questions in order
by keyboard, and hiding every editing affordance when read-only), and `marketSetupForm.test.ts`
(the `MarketSetupView` wiring: the builder stays read-only until the server reports the lock
state, never offers to edit a locked form even for a frame, and treats every key of a form
loaded from the server as the organizer's own).
That a saved question keeps its key, whatever its label becomes, is
`theFormTabSendsOneSaveAtATime.test.ts`'s.
`BlockerPanel.test.ts` covers the panel that renders a blocked phase transition: it lists
every blocker the server returned, links to the guard's `resolutionLink` when there is one
and the person may take its `resolutionAction`, and renders nothing when there are no
blockers - all without a line of guard-specific logic, which is the point of the guard
registry ([`back-end/guards.py`](../back-end/guards.py)).
Add more component tests in `front-end/src/__tests__/`.

A test that walks the app's files or its components' templates to hold a rule finds them through [`helpers/componentSources.ts`](../front-end/src/__tests__/helpers/componentSources.ts).
`sourceFiles` lists every file under a folder that ends in one of the extensions it is given, `vueFiles` the components among them, and `elementsOf` every element of a component's template in the order it is written, by Vue's own parser, so a tag in a comment, a script or a style is no element.
`TemplateNode` types as much of the parsed tree as those tests read: an element's tag, its source, its children and its attributes and bindings.
Five tests keep a walk of their own, three that read the app without its tests (`noMarketInTheBrowser`, `noScreenComparesARole`, `noScreenSpellsAReviewStateOut`) and two that list a folder less the ones they name (`everyIconIsUsed`, `everyMarketReadIsKeyed`).

A speed limit in the unit suite counts the work and never reads the clock, since elapsed time measures the machine's other work too and fails a run made beside other work.
[`mathCalls`](../front-end/src/__tests__/support/mathCalls.ts) counts the calls a piece of geometry makes to `Math`'s functions, the same on any machine, and each limit is twice the count measured when it was written.
It sees only work that goes through `Math`.
`aRowFollowsADrawnPath.test.ts` calls its row well inside a frame since the 49,852 calls counted when it was written took under a millisecond alone, where a frame is 16.
`aSpeedLimitCountsWork.test.ts` fails when a file the unit suite runs, or a helper under `src/__tests__/support/` or `src/__tests__/helpers/`, names `performance.now`, `performance.mark`, `performance.measure`, `hrtime`, `Date.now(`, `.getTime(` or `console.time`, and lists each such line.
The scan leaves `aSpeedLimitCountsWork.test.ts` itself out, since `import.meta.glob` never matches the file that calls it, so its pattern does not find itself.
A date used as data trips it too: write the date out, so it reads the same on every run.

A test's timeout is for a test that hangs, not one that is slow: a test whose work takes a second on an idle core sets its own, forty times that work, since Vitest's default 5 s fails it on a busy machine (ten workers on two cores).
`theComponentLibraryNeverShips.test.ts` loads ESLint's configuration and plugins in a `beforeAll` with a 60 s limit, since its first lint outlasted the 5 s default under a whole run's load, so each of its ESLint cases only lints.
A test that mounts a screen with a timer unmounts it once the test ends, or the timer fires into a later test of its file on a run slow enough to reach it.
A test that asserts which stack a configuration dials (Playwright's, the E2E suite's `fixtures.ts`, Vite's proxy) goes through [`helpers/aStackOfItsOwn.ts`](../front-end/src/__tests__/helpers/aStackOfItsOwn.ts), which sets only the stack variables the test names, so the stack of the machine running it does not leak in, and resets the modules before the load, since `stack()` in `e2e/helpers/stack.ts` keeps what it first computed.
Its file calls `afterEach(restoreStackVars)`, and each such test takes `LOADS_A_CONFIG` as its timeout, since importing a whole configuration outlasts the 5 s default on a loaded machine.

`pointer()` and `key()` in `aNoTableZoneIsADraftFirst.test.ts` advance the fake clock before they dispatch: Vue runs a later listener of an event only when that listener was attached before the millisecond the first one stamped on the event, and fake timers hold the clock still.
`exportingVendors.test.ts` waits past that millisecond before it presses Enter on a filter just unfolded, since a picker's own listener stamps the event first, and the guard on the filters, attached in the same millisecond, would be skipped.

A test that needs a screen to follow an address the screen itself writes, with `vue-router` stubbed, holds the stubbed `route` in `reactive`, and has the stubbed `replace` write the query back, as `theReviewToolbar.test.ts` does, since a computed value that reads a plain object never runs again, and a `replace` that writes nothing leaves the screen on the address it had.
Unmounting the last app that uses a `vue-router` router puts its `currentRoute` back to the start location, so a test reads the query before `wrapper.unmount()`, as `theFilterBarsClearAll.test.ts` does.

A happy-dom unit test makes no network call.
happy-dom would send an unstubbed request for real, to its page's address, `http://localhost:3000`, or to the app's `VITE_FLASK_HOST`, and log an `ECONNREFUSED` that names no test.
Instead the setup ([`noNetwork.ts`](../front-end/src/__tests__/support/noNetwork.ts)) refuses every request sent through XHR, which the app's axios uses, or `fetch`, and fails the test that sent it, naming the request, or the file, for a request sent after its last test.
It notes the running test in its own `beforeEach` and forgets it after, since `expect`'s `currentTestName` outlives its test, into the next `beforeAll`, whose request would be blamed on that test.
Stub the module that sends it (`vi.mock('@/utils/api', ...)`), or `fetch` with `vi.stubGlobal` or `vi.spyOn`, over the refusal.
CI sets no `VITE_FLASK_HOST`, and a machine's `front-end/.env` may, so a test that names the address of a request the app's axios sent builds it from the variable (`aUnitTestSendsNoRequest.test.ts`).
A navigation (`location.assign`, a link followed, a form submitted) is not refused, since happy-dom sends it through its own fetch: a test that navigates stubs it, as `aPageThatCouldNotOpen.test.ts` passes a stub `location`.

The same setup ([`setup.ts`](../front-end/src/__tests__/support/setup.ts)) blanks `VITE_SENTRY_DSN` before any test runs, as the back end's conftest clears `SENTRY_DSN`, so a DSN exported in the shell or set in a `.env` changes no result: a test that needs one stubs it (`vi.stubEnv`), and a build test that loads `vite.config.ts` builds with none.
It is blanked rather than deleted, since a `.env` file's value fills in a name the shell lacks.
A build test that must hold whatever a `.env` file says blanks the same way each `VITE_` name its case leaves out (`theBuildNeedsItsApiAddress.test.ts`), and deletes `VERCEL`, which the config reads from the process alone.
It also makes a fresh Pinia before each test, since the open market lives in one store that the phase rail and the market screens read, so no test sees a market another left behind.
A test that runs in Node (`@vitest-environment node`) has no window, and nothing refuses its `fetch`.
A test that builds a bundle with the project's `vite.config.ts` to read what it holds sets `VITE_ALLOW_INSECURE_LOCAL_DEV=true` while it loads the config, since that config refuses a production build with no API address or no Turnstile site key, and the test's bundle is never served.
One that builds it as production ships it also sets `NODE_ENV=production` for the build, since Vitest runs under `NODE_ENV=test`, which Vite reads as a development build, with `import.meta.env.DEV` true.

happy-dom's `WheelEvent` keeps neither the modifier keys nor the pointer's place from its init, so a test that turns a wheel with them defines them on the event, as `aLayoutIsReadByHand.test.ts` does.
happy-dom moves the focus only to an element in the document, so a test that asserts on `document.activeElement`, as `listFrame.test.ts` does, mounts with `attachTo: document.body`.
happy-dom leaves the focus on an element that turns inert, where a browser drops it to `<body>`, so a test of a dialog giving the focus back first checks that the focus is in the dialog, as `theVendorDrawerGivesFocusBack.test.ts` does.
happy-dom has no `prompt`, so a page that opens one throws and fails its test.
A rule about how a control looks, such as a border or a breakpoint, is tested by reading the stylesheet that ships, as `primitives.test.ts` does, since a mounted component is given no styles to assert on.
The vendor drawer's `100dvh` is read the same way, since headless Chromium has no browser bar and no spec can show the foot it would cover.
Node re-reads `process.env.TZ` when it is set, so one process can test several time zones, as `utils.test.ts` does.
Vue writes a box's `checked` again only when the bound value changes, so after a test ticks a box its own `checked` stays true whether or not the write landed: a test of the tick reads the state the box writes to, as [`proposalLedger.test.ts`](../front-end/src/__tests__/proposalLedger.test.ts) reads the draft.
With JavaScript evaluation off, happy-dom's default, a `<script src>` attached to the document is not fetched but gets an `error` event at once, so `humanCheck.test.ts` stubs `document.head.appendChild` to hold the loader's script out of the document and fires its `load` or `error` itself.
A happy-dom test does not read a file of the repository through `new URL('./x', import.meta.url)`, which Vite rewrites into an asset URL, which is no `file:` URL: most resolve it from `process.cwd()`, which is `front-end/`, and `serialSpecs.test.ts` from `import.meta.dirname`.

Configuration: `front-end/vitest.config.ts` with `happy-dom` environment.

## Bundle Budget

```bash
cd front-end
VITE_ALLOW_INSECURE_LOCAL_DEV=true npm run build-only
npm run bundle-budget
```

It prints the gzipped size of each chunk a first visit loads before any page paints, and fails when their total passes the limit in `front-end/scripts/bundle-budget.ts`.
CI and `scripts/nm-test.sh` run it; what it measures, and how to raise the limit on purpose, is [the bundle budget](implementation/testing/ci-and-the-gate.md#the-bundle-budget).
On the same build they run `npm run no-eval`: no built file calls `eval` or `Function`.
The build itself fails if any module of the development-only [component library](implementation/modules/component-library.md) is in it ([CI and the gate](implementation/testing/ci-and-the-gate.md#no-development-page-in-the-build)).

## End-to-End (E2E) Tests

```bash
# Start the Docker stack, then seed test data: the seed never starts a stack
cd ..
DISABLE_EMAIL=true DISCORD_FAKE=true CLIENT_DOCUMENT_FAKE=true docker compose up -d  # a person's treehouse worktree: scripts/th-compose.sh up -d; a team worker's: ~/agent-team/bin/team-stack up
./scripts/seed_fixture.sh --primary  # omit --primary in a treehouse worktree

# Run E2E tests
cd front-end
npm run test:e2e
```

E2E tests use Playwright driving Chromium against the running Docker stack.

A team worker's second stack beside its worktree's, say for a run that must not touch the slot's database, is an instance: `~/agent-team/bin/team-stack up --instance my-e2e` starts and seeds it, `eval "$(~/agent-team/bin/team-stack env --instance my-e2e)"` exports its ports, and `team-stack down --instance my-e2e` removes it.

A person's second stack beside their worktree's gets its own project name and lets Docker pick its ports (`TH_PORTS=auto`):

```bash
export COMPOSE_PROJECT_NAME=my-e2e TH_PORTS=auto
scripts/th-compose.sh up -d            # prints the ports Docker picked
eval "$(scripts/th-compose.sh ports)"  # exports them for seed_fixture.sh and Playwright
./scripts/seed_fixture.sh
(cd front-end && npm run test:e2e)
scripts/th-compose.sh down -v
```

`scripts/nm-test.sh` runs its stack this way; [CI and the gate](implementation/testing/ci-and-the-gate.md#stack-identity)
has the details.

**Which spec to extend**: `market-journey.spec.ts` is the only spec that walks the whole journey
in one organizer session, and every other spec is a slice of it; [the market journey
spec](implementation/testing/the-market-journey-spec.md) says what each slice covers and where a
new test belongs. `phase-state-machine.spec.ts` walks every phase edge and the guards that refuse
them, and `smoke.spec.ts` covers login, the landing on Markets, and markets navigation.
Which specs walk a user flow is the "Covered by" list under each of its steps, and the gaps worth
a spec are the coverage map in [walking the flows](implementation/testing/walking-the-flows.md#coverage-map).
Coverage also includes tier-1 market operations journeys: public vendor check-in
(`checkin.spec.ts`), vendor browsing with search (`vendors.spec.ts`), and table
browsing with filtering (`tables.spec.ts`). The tier-2 suite (`tier2.spec.ts`)
covers organization CRUD (create, invite an admin and a member, withdraw an
invitation, rename, delete), market role management (invite someone with a role,
accepted, change role, remove user),
assignment CSV export (download and verify columns), and publishing a market
(verify the market's vendor page, where its vendors check in, is reachable). Tier-3 authentication and robustness
journeys (`auth.spec.ts`) cover new-user registration, the full password reset
flow (with a reset link planted in MongoDB), posting an assignment
and login/OTP error states. The organization-required suite
(`new-market-org.spec.ts`) covers the rule that every market must be created in an
organization: it asserts that `POST /markets` rejects a payload with no
`organizationId` (400) and succeeds with a valid one, that the persisted market
carries the submitted `organizationId`, that a user with no organizations cannot
create a market via API, and that the new-market overlay's submission stays
disabled until an organization is picked (with a link to `/organizations` when
none exist). The applicant-facing suites cover a market whose vendors apply on its own page:
`applicant.spec.ts` (the public applicant login's anti-oracle behaviour: identical answers for
known and unknown emails, an identical 401 whatever the failure, and single-use codes),
`essential-fields.spec.ts` (the essential questions as an applicant answers them), and
`intake-mode.spec.ts` (a CSV market's applicant pages answering exactly as a market that does
not exist - the gated and absent addresses are asserted to land alike, rather than each alone).
`section-preference.spec.ts` covers a vendor being placed in the section they ranked first, and
`date-display-timezone.spec.ts` pins a market date rendering as the same calendar day in
Honolulu and Tokyo, one zone each side of UTC.
The application-form suite (`application-form.spec.ts`) drives the
market-setup Application Form tab: an organizer builds a form (keys auto-slugged from the
labels) on a market created through the API path, watches the live preview, saves it, and
reloads to confirm it persisted; a second test seeds an application straight into Mongo
and asserts the D9 lock then renders the builder read-only with its lock banner, that
`PUT /markets/{id}/application-form` refuses with 409, and that no whole-market PUT exists to
smuggle one past it (405).
Another of its tests saves two questions, relabels one and moves it down by keyboard: the saved key
goes with it, and the focus goes to its Move up.
A location's layout's specs, which replaced the floorplan beta's, are
[the layout's E2E](implementation/testing/floorplan-e2e.md)'s.
The access-control suite (`access-control.spec.ts`) covers who can see a market: an org
member with no explicit market role, a user granted an explicit role but no org membership,
membership changes taking effect (a member who accepts an invitation gains visibility, removing revokes it), and
org deletion revoking org-based access while explicit-role access survives. Each test pairs a
positive assertion with a negative one **against the same market**, so a broken query that
returns zero rows fails the positive assertion instead of vacuously satisfying an empty-list
negative - the trap the org-membership regression fell into. Each user is driven in its own
browser context (`withUser()`) so no two of them ever share a session cookie or the persisted
`user` in `localStorage`, and every navigation waits for the markets fetch to settle before
asserting, since `.markets-view` renders before the list does and a `not.toBeVisible()` would
otherwise pass against a still-loading page.

Configuration: `front-end/playwright.config.ts` (auto-detects the worktree
frontend port via `stack().frontendPort`).

The config has two projects: `chromium-serial`, the spec files of the serial list (`front-end/e2e/serialSpecs.ts`), which need the stack to themselves, at one worker, and `chromium`, every other spec file.
Its `workers` is `E2E_WORKERS`, one when it is unset or not a positive integer.
`E2E_WORKERS` is for CI's shard script (`front-end/scripts/e2e-shards.ts`), which runs the serial project first and alone, then the other at the config's workers, two on CI's shards ([CI and the gate](implementation/testing/ci-and-the-gate.md#ci)); a plain `npx playwright test` with `E2E_WORKERS` above one would run the serial files beside the rest.
A local run and `scripts/nm-test.sh` set none, so they run at one worker, the serial files among the rest.

**Prerequisite**: Docker stack running with seeded test users.
Email: `e2e@example.com` (default, change via `TEST_EMAIL` env var when seeding),
plus the organization-less user `e2e-noorg@example.com` (change via `NO_ORG_EMAIL`).

### When a test fails

Every attempt that fails keeps its Playwright trace, and on CI so does every retry, passing or not (`trace: 'retain-on-failure-and-retries'`), so a local run with no retries keeps one too.
A local run keeps an attempt's output directory only when the attempt fails (`preserveOutput: 'failures-only'` off CI), so a passing attempt there leaves nothing behind: neither a passing retry's trace nor the screenshots a spec takes itself with `testInfo.outputPath()`; CI keeps every attempt's (`'always'`), since a failed shard uploads `test-results/` whole.
A spec takes its screenshots on every pass, so local repeat runs given an `--output` directory each would pile up gigabytes if passing attempts kept theirs.
To keep every attempt's output on a local run, set `CI=1`, which also turns on CI's retries, `forbidOnly`, `failOnFlakyTests` and its reporters.
Warning: `CI=1` also turns off the suite's refusal to guess a stack (`e2e/helpers/stack.ts`), so with no treehouse slot and no exported stack the run dials the primary stack's ports: set it only where a slot or the `th-compose.sh` exports name the stack, or in the primary checkout for its own stack.
A failed attempt's trace is `front-end/test-results/<test>/trace.zip`, and a retry's is in the same name's directory with `-retry1` or `-retry2` after it; a page of a second user's context (`withUser()`) is in the same trace as the test's own page.
A failed attempt also keeps its video (`video.webm`) and its final screenshot (`test-failed-1.png`) beside its trace, and an attempt that passes keeps neither (`video: 'retain-on-failure'`, `screenshot: 'only-on-failure'`), so on CI a flaky test's failed first attempt has both while its passing retry has only its trace.
Open one with `npx playwright show-trace <path>` from `front-end/`, or from the HTML report (`npx playwright show-report`), which lists every attempt; on CI each has its own trace there, while on a local run only a failed attempt's opens, since a passing retry's trace file was removed when the retry passed.
On CI a failed shard uploads `front-end/playwright-report/` and `front-end/test-results/` as the artifact `playwright-artifacts-shard-<n>`, kept 7 days; a flaky test fails its shard, so its failing attempt's trace is there too ([CI and the gate](implementation/testing/ci-and-the-gate.md#ci)).
A shard runs its hand in two passes, so in that artifact each pass's report and traces are under its name: `playwright-report/serial/` and `test-results/serial/`, `playwright-report/parallel/` and `test-results/parallel/`.
Which tests passed only on a retry over `dev`'s last runs is the nightly `e2e-retries` job's summary ([a flaky test fails the build](implementation/testing/ci-and-the-gate.md#ci)).
A rerun empties `test-results/` before it starts, so read or copy a failure's output first, or give the rerun an output directory of its own with `--output=<a new directory>`.
Reproducing a flake under load is [chasing a flake](implementation/testing/e2e-patterns.md#chasing-a-flake).

### E2E Foundation

The suite is built on a Page Object Model plus a fixture layer under `front-end/e2e/`:
[E2E patterns](implementation/testing/e2e-patterns.md) is how a spec is written (testids, page
objects, fixtures, opening a market by URL, `mongoEval`, market dates and plans), and [E2E
seeds](implementation/testing/e2e-seeds.md) is every helper that puts users and markets in the state
a spec starts from.
`authenticatedPage` and `withUser()` sign their account in from the worker's saved sign-in, and `pageSignedInByTheForm` walks the login form ([Fixtures](implementation/testing/e2e-patterns.md#fixtures)).
The page objects in `front-end/e2e/pages/` are these, one a line, sorted by class name, so a new one is one line in its place ([two features never share a line](implementation/conventions/two-features-never-share-a-line.md)):

- `ApplicationFormPage`
- `ApplicationMonitorPage`
- `ApplicationsAllPage`
- `AttendanceStatusPage`
- `ChoiceField` (a control, a select or a field by how many choices it has)
- `CsvImportPage`
- `EmailVerificationPage` (the page a verification link opens)
- `FollowUpDialog` (marking a follow-up, from One by one's card or the All view's drawer)
- `LayoutPage` (a location's layout page: its upload, calibration, map and tools)
- `LoginPage`
- `ManageMarketPage`
- `MarketPage` (a market's market page, `/<slug>`: its application call, its notice and its link to the vendor page)
- `MarketSetupPage`
- `MarketsPage`
- `NewMarketPage`
- `OpenApplicationsDialog` (the rail's Open applications dialog, choosing reviewers)
- `OrganizationsPage`
- `PasswordResetPage`
- `PaymentsPage`
- `PersonChooser` (a chooser of one person: "Who will follow up", "Followed up by", "Assigned to", the history's "Who")
- `PublicMapPage` (a market's public map, shown at `/<slug>` while it is open: its days, the day map's tables by their names, the card and the find field)
- `ResultPage`
- `ReviewerChooser` (the several-choice chooser of reviewers, in the panel's dialog, Open applications and the first import)
- `ReviewersPanel` (the Applications tab's Reviewers panel: its line, its Change dialog and its read-only list)
- `StartFromCsvPage`
- `StatsPage`
- `TablesPage`
- `ToolsPage`
- `UpdateInfoDialog` (the vendor drawer's Update info dialog)
- `VendorExportDialog` (the export dialog, wherever it opens)
- `VendorPage` (a market's vendor page, `/<slug>/vendor`: its sign-in, its dates and map link, what a signed-in vendor reads, and the application form opened on it)
- `VendorsPage`

### Bypassing CAPTCHA and email in tests

The registration flow asks the human check (Cloudflare Turnstile). For local development and E2E
runs, set `DISABLE_CAPTCHA=true` (or `1`) so `captcha_passes` passes any non-empty token
without asking Cloudflare; a request with no token is still refused, so a screen that forgets the
token fails on the local stack too. The bypass defaults OFF and is honored only by a back
end that has also been told it is a local development one, with
`ALLOW_INSECURE_LOCAL_DEV=true` (which `docker-compose.yml` sets); on anything else
it does nothing, so a deployment that inherited it from a copied env file is not
silently unprotected. The CI e2e job sets
`DISABLE_CAPTCHA=true`, and `docker-compose.yml` forwards the variable to the
back-end so `./scripts/seed_fixture.sh` and Playwright can register users without a
real Turnstile token. On the front-end, `HumanCheck` renders nothing and gives a placeholder
token when `VITE_TURNSTILE_SITE_KEY` is unset (as in test/dev builds), so the flow
still reaches the back-end where the `DISABLE_CAPTCHA` bypass applies.
A test that asks for a vendor's code over the API sends that same placeholder as `captcha_token`, `HUMAN_CHECK_TOKEN` in `front-end/e2e/helpers/humanCheck.ts`, unless the missing token is what it tests.

In the back-end suite, every test outside `tests/real_mongo/` runs with the autouse `human_check` fixture
(`back-end/tests/conftest.py`) in place of `captcha_passes`: it passes any non-empty token and
refuses an absent one, as the local stack does, records each check's action in `actions`, and
refuses every token once a test sets `refuse = True`. A test whose request needs a token sends
`"captcha_token": "test-human-check"`. Only a module marked `real_human_check`
(`test_captcha.py`, `test_a_code_request_asks_the_human_check.py`) meets the real function, with Cloudflare stood in for by a fake
`requests.post`.
The real-MongoDB package names `human_check` again with no stand-in, since its harness refuses a test's object left in a back-end module and none of its tests reaches the check.

Similarly, set `DISABLE_EMAIL=true` (or `1`) so the Resend-backed
`send_verification_email`, `send_account_exists_email`, `send_password_reset_email`,
`send_otp_email` and `send_invitation_email` helpers skip the actual send and report success. This is also
honored only under `ALLOW_INSECURE_LOCAL_DEV`, defaults OFF in the back end, and is forwarded by
`docker-compose.yml`; the CI e2e job and `scripts/nm-test.sh` set it, and a worktree's
stack (`scripts/th-compose.sh`) defaults it to `true` (pass `DISABLE_EMAIL=false` to send).
The primary checkout's plain `docker compose up` does not, so export it in the shell that
brings that stack up: without it the password-reset test in `auth.spec.ts` answers 500 from
the unconfigured mailer. The password-reset E2E test does
not read the reset link from an email, and cannot read it from MongoDB, which keeps only its
hash: after asking for a link it plants one it knows with `plantAccountLink` in
`front-end/e2e/helpers/accountSecrets.ts`, as the verification specs plant a verification link
and `plantSignInCode` plants a code (through
`mongoEval` in `front-end/e2e/helpers/mongo.ts`, which runs each script in the one `mongosh` it
keeps in the container named by `E2E_MONGO_CONTAINER`, derived from `stack().mongoContainerName`).

### A fake Discord

The Discord specs (`who-is-in-the-discord-server.spec.ts`, `possible-discord-matches.spec.ts`, `giving-the-discord-role.spec.ts`, `exporting-discord-columns.spec.ts`) run the back end's own check and "Give roles" against a fake Discord server, never Discord.
`the-tools-tab.spec.ts` saves the card's choices against it too, so its refusals and roles are the back end's own.
With `DISCORD_FAKE=true`, the bot client's requests are answered by [`back-end/discord_fake.py`](../back-end/discord_fake.py) from the servers in the `fake_discord_servers` collection, which a spec writes through [`fakeDiscord.ts`](../front-end/e2e/helpers/fakeDiscord.ts), each with a server id of its own.
Like the two above, it is honoured only under `ALLOW_INSECURE_LOCAL_DEV` and forwarded by `docker-compose.yml`; the CI e2e job and `scripts/nm-test.sh` set it, and a worktree's stack defaults it to `true` (pass `DISCORD_FAKE=false` to use real Discord values).
The primary checkout's plain `docker compose up` does not, so export it there too, or those specs find no "Check Discord" or "Give roles" and say so.
Connecting through the card skips Discord's approval screen under it, and connects the first fake server.
A spec about the check writes the market's connection itself instead, to a server of its own, with `connectToFakeDiscord` in `fakeDiscord.ts`, which also adds the form's Discord username question and chooses it.
"Give roles" gives a role there too: the grant lands on the member in that collection, refused as Discord refuses one (a member not in the server, a role it lacks, or one at or above the bot's own).

### The usage limits

The quotas and daily caps of [usage limits](implementation/modules/usage-limits.md) are off on a local, worktree and CI stack, so the E2E suite's many markets, uploads and runs are not counted: `docker-compose.yml` sets `DISABLE_USAGE_LIMITS` to `true` unless the shell says otherwise.
To see a refusal in a browser, start the stack with them on, as a variable before the command (`DISABLE_USAGE_LIMITS=false ~/agent-team/bin/team-stack up`; a person's worktree: `DISABLE_USAGE_LIMITS=false scripts/th-compose.sh up -d`), and lower the quota's constant in `back-end/usage_limits.py` in the working tree for the check only, never committed.
The back-end unit suite runs with the limits on, since the conftest clears the switch, and stores bytes directly to reach the 200 MB limit, since one upload is capped at 4 MB.
Unlike the three above, `DISABLE_USAGE_LIMITS` is not gated by `ALLOW_INSECURE_LOCAL_DEV`; a deployed host refuses it.

### A fake connected app's document

[`an-organizer-connects-an-app.spec.ts`](../front-end/e2e/an-organizer-connects-an-app.spec.ts) walks an AI app's whole connection ([connecting an app](business/flows/connecting-an-app.md)) against the back end's real routes: its authorization request, sign-in, the consent screen, the redirect with the code, the code's exchange for a connection, and Connected apps through to Disconnect.
Only the app is a fake one, since an app's client document is a web address the back end would fetch.
With `CLIENT_DOCUMENT_FAKE=true`, the document is read from the `fake_client_documents` collection instead, which the spec writes through [`fakeClientDocument.ts`](../front-end/e2e/helpers/fakeClientDocument.ts): the app `https://client.example.test/client.json`, named "Example Assistant", whose one redirect address is `https://client.example.test/callback`, which the spec answers itself, since nothing serves it.
Like the switches above, it is honoured only under `ALLOW_INSECURE_LOCAL_DEV` and forwarded by `docker-compose.yml`; the CI e2e job and `scripts/nm-test.sh` set it, and a worktree's stack defaults it to `true` (pass `CLIENT_DOCUMENT_FAKE=false` to turn it off).
The connector itself is on in every local stack, because `docker-compose.yml` sets `API_URL=https://127.0.0.1:5001`, the issuer the metadata names and the resource an app asks a token for is built from (`/mcp` after it).
The back end's redirect to the consent screen names `FRONTEND_URL`, the front end's default port, which a slot's front end does not listen at, so the spec reads that redirect and opens its path on its own stack's front end.

### The site admin, and approved organizations

Only an approved organization creates markets ([ADR 0052](adr/0052-only-an-approved-organization-creates-markets.md)), and the site admin approves them.
`docker-compose.yml` forwards `SITE_ADMIN_EMAILS` and defaults it to `e2e@example.com`, the fixture organizer (`TEST_USER`), so on a local, worktree or CI stack an organization `TEST_USER` makes is approved as it is made.
An organization any other account makes is not: a spec that makes one and creates a market in it calls `approveOrganization(orgId)` ([E2E seeds](implementation/testing/e2e-seeds.md#markets-require-an-organization)).
The default is a local stack's only; a deployment sets its own ([security invariants](implementation/conventions/security-invariants.md)).

## CI Pipeline

Pushes and PRs to `main` or `dev` and a merge queue's trial commit for `dev` run `.github/workflows/test.yml` and CodeQL's `.github/workflows/codeql.yml`, which also runs weekly on `dev`; `test.yml` also runs nightly on `dev`'s tip, or when started by hand, to make [the test map](implementation/testing/the-test-map.md).
[CI and the gate](implementation/testing/ci-and-the-gate.md) says what each job runs, which checks
the rules require (eleven on `dev`, CodeQL's three `Analyze (<language>)` among them, and six on `main`, `real-data-and-workflows` on both), why a flaky test fails the build, and what the no-mistakes gate
runs through `scripts/nm-test.sh` (the real-data checks alone, since CI runs every suite before a merge).

## Stack limits

Every worktree and `nm-test.sh` stack runs within the limits that [`docker-compose.worktree.yml`](../docker-compose.worktree.yml) sets per service (`mem_limit`, `cpus`, `pids_limit`), and MongoDB sizes its cache for its limit (`--wiredTigerCacheSizeGB 0.25`).
Each limit sits well above that service's peak in a full `scripts/nm-test.sh` run, read from `docker stats` throughout the run; a limit the peak comes within 20% of is raised and the run repeated.

Measured on 2026-10-23 on a 12-core, 31 GiB Linux machine (Compose 5.6.1), one gate run at a time, `docker stats` read about twice a second per service over the stack's whole life (22.6 minutes, 375 E2E tests); CPU is in cores, as `docker stats` gives it (100% is one core):

| Service       | Limit: memory / CPUs / PIDs | Peak memory                        | Peak CPU   | Peak PIDs |
| ------------- | --------------------------- | ---------------------------------- | ---------- | --------- |
| mongodb       | 1g / 2 / 512                | 479 MiB (47%)                      | 119% (59%) | 62 (12%)  |
| backend       | 768m / 1 / 256              | 134 MiB (17%)                      | 59% (59%)  | 19 (7%)   |
| frontend      | 1g / 2 / 256                | 471 MiB (46%)                      | 151% (75%) | 38 (15%)  |
| mongo-express | 256m / 0.5 / 64             | not started by an `nm-test.sh` run |            |           |

The back end's row predates its reloader (`flask run --reload`): the server process watches the code and exits on a change, and a parent process, which loads the app too, starts it again, so the back end holds two copies of the app, and the boot's checks and index builds run in both at each stack start.
Measured again on 2026-11-13 over a whole Playwright run on a worktree stack (2383 tests, 2.1 hours, one worker, `docker stats` read about every 2 seconds), the back end peaked at 344 MiB (45%) and 38 PIDs (15%), with no reload during the run; that stack ran under a CPU limit other than 1, so its CPU peak, 126%, is not comparable to the table's.
MongoDB started at 768m and 1 CPU: the first run took it to 630 MiB (82%) and 101% of its one core, so it was raised and the run repeated.
Neither run had a container killed for memory (`docker events --filter event=oom` over each run).
A stack that is OOM-killed shows `OOMKilled: true` in `docker inspect`; raise its limit here with a new measurement, not by guessing.

## Testing Gotchas

- **Backend uses HTTPS with self-signed cert**: When calling the API directly,
  use `curl -k` to skip certificate validation. Playwright accepts the cert via
  `ignoreHTTPSErrors: true` in `playwright.config.ts`, so browser navigation and
  the `APIRequestContext`-based seed helpers work against the self-signed backend.
- **Identity comes from the session, never a header**: the session cookie says who the
  caller is, and the back end reads it through `authenticated_email()`
  (`back-end/utils/identity.py`) and nothing else.
  The client used to attach an `X-Owner-Email` header from localStorage and the back end
  authorized against it, so any signed-in user could act as any other by changing a value their
  own browser owned (E07/F01/S02).
  Do not reintroduce it, and do not add another header like it - `test_session_is_the_identity.py`
  fails the build if one appears in `app.py` or any blueprint under `api/`.
  The e2e helpers authenticate by logging in, and no spec or seed sends an identity header.
- **Email verification**: The seed fixture creates users with `email_verified=true`
  via `back-end/create_test_user.py` so they can log in immediately.
  Their passwords are hashed at bcrypt's lowest cost, 4, so each sign-in checks its hash in about a millisecond, where an account made by sign-up is checked at 12, about 0.16 s ([E2E seeds](implementation/testing/e2e-seeds.md#users)).
- **The Google Forms fixture**: `back-end/tests/test_data/google_forms/five-day-grid.csv` is a
  synthetic response export in a Google Form's shape, written by
  `back-end/tests/fixtures/synthetic_form_exports.py`.
  It exists because three MVP blockers came from the _shape_ of a real export and every CSV test
  before it wrote its own short single-line headers.
  `back-end/tests/test_data/README.md` lists the six properties it must preserve;
  `test_form_export_shapes.py` asserts them, but for the duplicate and organizer columns, which the
  answer key in `test_csv_proposal.py` holds.
- **A real export never becomes test data in any form**: the Google Form corpus changes only through `back-end/tests/fixtures/synthetic_form_exports.py`.
  Name an invented organization, market, venue or club on the "Example" pattern, as [test data](implementation/testing/test-data.md) says, with the rest of the rule for adding test data.
  A fixture's addresses are at `example.com`, `example.org` or a `.test` domain, and its phone numbers are from 555-0100 to 555-0199, the fictional range (the rest of the 555 exchange can be assigned).
  The git hooks refuse anything else before it is committed or pushed, and the gate and CI refuse it again, in the branch's commits and then in every file of the tree; install the hooks once per clone with `git config core.hooksPath .githooks` (a treehouse worktree gets them from `scripts/treehouse-setup.sh`).
  See [real data never leaves the PC](implementation/conventions/security-invariants.md#real-data-never-leaves-the-pc).
- **Playwright browsers**: If `npx playwright install chromium` fails inside the
  Alpine Docker container, install Playwright and browsers on the host instead.
- **`nm-test.sh` never runs `sudo`**: it installs Chromium with
  `npx playwright install chromium`, never `--with-deps` or `install-deps` - those run
  `sudo` with no terminal, and each failed attempt counts toward the account's
  `pam_faillock` lockout. The machine's own package manager provides the system libraries;
  CI's e2e action installs them with `sudo` through `scripts/chromium-packages.sh`, which is right on GitHub's Ubuntu runners.
- **`nm-test.sh` runs take turns for their E2E phase**: two `scripts/nm-test.sh` runs (with neither switch) on one machine
  run their unit suites side by side, but the second waits, saying
  `nm-test: waiting for the heavy-run lock since ...` and naming the run it waits for, until the first's stack is down,
  because a stack starting or stopping breaks another run's browser with
  `net::ERR_NETWORK_CHANGED`. The lock is the machine's heavy-run lock, so the E2E phase also takes turns with
  the agent team's `team-heavy` runs. `lsof ~/.local/state/agent-team/heavy.lock` lists the holder and
  every waiting run; [CI and the gate](implementation/testing/ci-and-the-gate.md#the-no-mistakes-gate)
  has the lock's rules. A dev stack or a hand-run Playwright takes no turn and can still meet it.
  A stack's own start no longer reaches its first spec: Playwright's global setup waits until the
  host's newest container interface is 20 seconds old, then until the back end answers through
  the front end and the sign-in page draws, and says how long it waits; a test whose browser saw
  the network change is annotated "network changed"
  ([E2E patterns](implementation/testing/e2e-patterns.md#sharp-edges)).
- **An agent or `nm-test.sh` stack never restarts by itself**: every stack started through
  `scripts/th-compose.sh` has `restart: "no"`, so after a reboot, a Docker restart or a crash it
  stays down until you bring it up again; the primary stack (plain `docker compose`) still restarts.
  Its bind mounts never create a missing source either, so a stack whose worktree is gone fails to
  start instead of re-creating the worktree's folders as root.
- **Every stack listens on `127.0.0.1` only, so every client dials `127.0.0.1`, never `localhost`**:
  the primary stack (`docker-compose.yml`) and every worktree and `nm-test.sh` stack publish their
  ports on IPv4 loopback, so another machine on the network does not reach them.
  Node and Chromium try `localhost` as `::1` first, and macOS gives a port held on `127.0.0.1` to
  any program that listens on IPv6, so for as long as one does, `localhost:<port>` reaches it
  instead of the stack: a gate run failed twice that way, for a few seconds, with EPROTO
  "unexpected message" and `ERR_INVALID_HTTP_RESPONSE`.
  A native `npm run dev` listens there too: `vite.config.ts` binds it to `127.0.0.1` (the
  container's `--host 0.0.0.0` overrides that), since left to `localhost` it listens on `::1` alone.
  The guards run the clients themselves: `scripts/tests/test_local_addresses.py` runs `stack.ts`
  and `seed_fixture.sh` and renders the compose files, and
  `front-end/src/__tests__/theLocalStackIsDialledAt127001.test.ts` loads Playwright's config, the
  suite's fixtures and Vite's config and starts the dev server.
  mongo-express is not part of a worktree or `nm-test.sh` stack unless asked for:
  `scripts/th-compose.sh --profile tools up -d mongo-express`, by a person (the primary stack still starts it).
- **The back end is on 5001, not Flask's default 5000**: macOS's AirPlay Receiver (System
  Settings, General, AirDrop & Handoff) listens on 5000 on both address families, so a client
  dialling 5000 can reach AirPlay instead of the back end.
  A slot's back end is on `5001 + slot * 10`, so no stack lands on 5000, and
  `scripts/tests/test_local_addresses.py` fails on a published port that a macOS service holds.
- **Worktree and `nm-test.sh` stacks share their images**: every slot stack and `nm-test.sh` run with the same
  dependencies runs the same `conventioner/backend:<tag>` and `conventioner/frontend:<tag>`, each
  tag a hash of the files its image is built from (`scripts/image-tags.sh`: the back end's
  Dockerfile, entrypoint and two requirements files; the front end's Dockerfile, entrypoint,
  `package.json` and `package-lock.json`), and the source reaches the containers through the bind
  mounts.
  So a change to the source needs no build, `up` (`team-stack up` runs `scripts/th-compose.sh up -d`) builds an image only
  when none has its tag yet, and `scripts/th-compose.sh build` rebuilds one anyway (say for a
  newer base image). After the front end's dependencies change, a stack keeps its old
  `node_modules` volume however its front end is recreated:
  `scripts/th-compose.sh rm -s -f -v frontend` then `up` refills it from the new image (`up --renew-anon-volumes` would too, but
  leaves the old volume behind). The primary stack and CI build their own images from
  `docker-compose.yml`, as before.
- **Driving a layout**: every gesture is a person's own, a drag with `page.mouse`, a key on the
  focused map, and what it did is read from the tables' names on the map and the layout the server
  stored, never from the page's state; see [the layout's E2E](implementation/testing/floorplan-e2e.md).
