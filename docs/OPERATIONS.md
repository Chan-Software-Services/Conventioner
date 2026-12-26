---
layer: implementation
kind: runbook
describes:
  - back-end/api/applicant_auth.py#ensure_applicant_login_indexes
  - back-end/api/applications.py#ensure_application_indexes
  - back-end/api/attendance.py#ensure_attendance_indexes
  - back-end/api/users.py#ensure_user_indexes
  - back-end/host_limits.py
  - back-end/market_documents.py#assert_market_key_migration_recorded
  - back-end/migrations/check_vendor_day_duplicates.py
  - back-end/migrations/create_applications_collection.py
  - back-end/migrations/migrate_market_keys.py
  - back-end/migrations/migrate_owed_day_state.py
  - back-end/migrations/migrate_user_emails.py
  - back-end/organizer_sessions.py#ensure_organizer_session_indexes
  - back-end/payments.py#ensure_payment_indexes
  - back-end/reset_database.py
sources:
  - E32/F03/S03
  - decision/2026-10-20
  - E40/F01/S01
---

# Operations

How production runs, and what to do when something about it needs doing.
For how a change reaches production, see [RELEASING.md](RELEASING.md); for building production again from nothing, [VERCEL_DEPLOYMENT.md](VERCEL_DEPLOYMENT.md); for the local stack, [STARTUP.md](STARTUP.md).

Production went live on 2026-10-18 as v1.0.0.

## What runs where

| Piece            | Where                                                                                                                                               | Name and address                                                                                                                                       |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Front end (Vue)  | Vercel project `makers-market-management-front-end` (`prj_uWBC9BJyAmG3KITC5y23AHtq7eyN`), root `front-end/`                                         | `https://conventioner.io`                                                                                                                              |
| Back end (Flask) | Vercel project `makers-market-management-back-end` (`prj_KlG2FlrqAxbX7afm7xuYEcBzqPeg`), root `back-end/`, Python 3.12 (`back-end/.python-version`) | `https://api.conventioner.io`                                                                                                                          |
| Vercel team      | `chanjdaniels-projects` (`team_Gbd0cUxeyRWKRqeIhkta9F8Q`), Hobby plan                                                                               |                                                                                                                                                        |
| Database         | MongoDB Atlas project `conventioner-prod`, cluster `conventioner-prod` (Flex, AWS us-east-1, MongoDB 8.0), database `conventioner`                  | `<cluster>.<id>.mongodb.net`; the real host is in the back end's `MONGODB_URI` (its Vercel environment) and in 1Password                               |
| Email            | Resend, sending domain `conventioner.io`, sender `registration@conventioner.io`                                                                     | verification links, password resets, sign-in codes                                                                                                     |
| Human check      | Cloudflare Turnstile, one widget in Managed mode listing `conventioner.io`                                                                          | organizer sign-up                                                                                                                                      |
| CSV help         | Hosted TypeSafe (optional)                                                                                                                          | reading a Google Form export's columns                                                                                                                 |
| Discord          | Discord Developer Portal, the Conventioner application (optional)                                                                                   | connecting a market to an organizer's server, where a later run gives its vendors a role ([the Discord connection](implementation/modules/discord.md)) |
| CI and deploys   | GitHub Actions: `Test` (`test.yml`), `Deploy` (`deploy.yml`), `Release Please`                                                                      | `github.com/Chan-Software-Services/Conventioner`                                                                                                       |

The domains are DNS records at a third-party registrar pointing at Vercel.

## Health at a glance

```bash
curl https://api.conventioner.io/healthz        # {"commit":"<sha>","deployed":true,"localDev":false,"status":"ok"}: booted, configured, migrated, database answers
curl https://conventioner.io/version.json       # {"commit":"<sha>"}: the commit the front end was built from
curl -o /dev/null -w '%{http_code}\n' https://conventioner.io/markets   # 200: the front end and its deep links
```

A back end that fails its boot checks answers every request with a 500 and `FUNCTION_INVOCATION_FAILED`; its log says which check refused (see [Incidents](#incidents)).

## Configuration and secrets

Everything below is set per environment in the Vercel project (Settings, Environment Variables, **Production**) unless noted.
Values are never committed, and the app refuses to boot on a blank, a placeholder, or any value this repository has ever printed (see [RELEASING.md](RELEASING.md#pre-deploy-required-production-environment) for what each one defends).

| Variable                                                                   | Project                                  | Value or source                                                                                                                                                                                                               |
| -------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MONGODB_URI`                                                              | back end                                 | Atlas, Connect, Drivers, with the database user's password                                                                                                                                                                    |
| `SECRET_KEY`                                                               | back end                                 | generated: `python -c 'import secrets; print(secrets.token_urlsafe(48))'`                                                                                                                                                     |
| `SESSION_TYPE`                                                             | back end                                 | `null` (the session lives in the signed cookie)                                                                                                                                                                               |
| `CORS_ALLOWED_ORIGINS`                                                     | back end                                 | `https://conventioner.io`                                                                                                                                                                                                     |
| `TRUSTED_PROXY_HOPS`                                                       | back end                                 | `1`                                                                                                                                                                                                                           |
| `FRONTEND_URL`                                                             | back end                                 | `https://conventioner.io` (the address organizers sign in at: the links in outgoing mail, and Discord's OAuth2 redirect, this + `/discord/connected`)                                                                         |
| `FROM_EMAIL`                                                               | back end                                 | `registration@conventioner.io`                                                                                                                                                                                                |
| `RESEND_API_KEY`                                                           | back end                                 | Resend dashboard, API keys                                                                                                                                                                                                    |
| `TURNSTILE_SECRET_KEY`                                                     | back end                                 | Cloudflare dashboard, Turnstile, the widget's secret key                                                                                                                                                                      |
| `TYPESAFE_API_KEY`                                                         | back end                                 | TypeSafe console (optional; unset means the rules alone)                                                                                                                                                                      |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`          | back end                                 | Discord Developer Portal, the Conventioner application: OAuth2's client id and secret, Bot's token (optional, all three or none; unset means Discord is off)                                                                  |
| `API_URL`                                                                  | back end                                 | `https://api.conventioner.io` (optional; unset means connected apps are off, a set one must be an `https://` origin with no path or the back end refuses to boot, [connected apps](implementation/modules/connected-apps.md)) |
| `SENTRY_DSN`                                                               | back end                                 | Sentry, the Python project's Client Keys (optional; unset means no error tracking, [Setting up Sentry](#setting-up-sentry))                                                                                                   |
| `VITE_FLASK_HOST`                                                          | front end, **build time**                | `https://api.conventioner.io`                                                                                                                                                                                                 |
| `VITE_TURNSTILE_SITE_KEY`                                                  | front end, **build time**                | Cloudflare dashboard, Turnstile, the same widget's site key                                                                                                                                                                   |
| `VITE_SENTRY_DSN`                                                          | front end, **build time**                | Sentry, the Browser JavaScript project's Client Keys (optional; unset means no error tracking)                                                                                                                                |
| `VERCEL_TOKEN`                                                             | GitHub, environment `production`, secret | vercel.com/account/tokens, scoped to the team                                                                                                                                                                                 |
| `VERCEL_ORG_ID`, `VERCEL_BACKEND_PROJECT_ID`, `VERCEL_FRONTEND_PROJECT_ID` | GitHub, repository variables             | the ids in the table above                                                                                                                                                                                                    |

In the back-end project's Environment Variables settings, **"Enable access to System Environment Variables" stays ticked**: it is how the back end's runtime sees `VERCEL` and `VERCEL_ENV`, and so knows it is deployed and refuses the local-development switches ([RELEASING.md](RELEASING.md#a-deployed-host-refuses-local-switches)).
The Deploy workflow refuses a back end that does not see it, before anything is promoted.

**Changing a variable does nothing until the next deploy**, and a `VITE_` one is baked into the front-end bundle when it is built.
After changing one, redeploy without a code change: GitHub, Actions, **Deploy**, Run workflow, from `main`.

Rotating `SECRET_KEY` signs every organizer out once and ends every vendor's sign-in token, since each signing key is derived from it; that is expected, so rotate it at a quiet time, never on a market day.
Rotating the database password means updating `MONGODB_URI` and redeploying, in that order, or the back end cannot boot.
When `VERCEL_TOKEN` expires, the Deploy workflow fails at "Stage the back end" with an authentication error; create a new token and set the secret again.

## Accounts and access

There is no site-wide administrator.
What a person may do is decided per organization and per market:

| Role                      | Where it comes from                                          | What it allows                                                                                         |
| ------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Organization owner, admin | Manage organization (Organizations page)                     | **Admin** on every market the organization holds - never the market's owner                            |
| Organization member       | Manage organization (Organizations page)                     | **Viewer** on every market the organization holds                                                      |
| Market owner              | creating the market, or the owner transferring its ownership | everything, including roles, transferring ownership and deletion                                       |
| Market admin              | Manage market, or being the organization's owner or an admin | phase moves, importing, publishing results, adding editors and viewers, plus everything an editor does |
| Market editor             | Manage market                                                | the plan, the form, verdicts on applications, placements, and checking vendors in at the door          |
| Market viewer             | Manage market, or organization membership                    | reading                                                                                                |

**An organization's owner and admins run every market it holds, and its members read them.**
A role given on a market is held beside the organization's, and the higher one counts; only the market's owner deletes it.
Anyone outside the organization who must change a market, including a volunteer at the door, needs a role on that market: Markets, the market's card, **Manage**, "Users with access", **Invite someone**, their email and a role; they accept it signed in with that address.
Someone with no account makes one with that address first, as the invitation's email tells them.

### Making an account

The normal way is the product's own sign-up at `https://conventioner.io/login`, Register: it asks the human check and emails a verification link from `registration@conventioner.io`, and the account cannot sign in until the link is clicked.

When sign-up is the problem (the email does not arrive, the human check refuses), or an account is wanted before its owner can click a link, make it by hand from `back-end/`:

```bash
MONGODB_URI='<production URI>' .venv/bin/python create_account.py create someone@example.com   # asks for the password
MONGODB_URI='<production URI>' .venv/bin/python create_account.py verify someone@example.com   # an account stuck unverified
```

It lowercases the address (login matches the stored address exactly), makes the account in the shape sign-up makes, and never takes the password as an argument.
Then give the person access in the product as above.
A forgotten password is reset by its owner from the sign-in page ("Forgot password?"); there is no operator path, and none is needed.
`create_test_user.py` is the test fixtures' script: it prints the password it was given and hashes it at bcrypt's lowest cost, so do not use it for real accounts; it refuses whenever `MONGODB_URI` is set, the way production is reached.

### The test markets

Checking something in production - that an applicant's sign-in code arrives, that a Google Form market's sign-in reads as no market - needs markets that are nobody's real one.
`seed_test_markets.py` makes them in "Conventioner Test Organization", owned by your own account (make it first, as above), through the product's own writes: it creates and moves each market the way the endpoints do ([the guards and the phase move](implementation/modules/guards.md)).
Check against those, never against a real organizer's market.
Run it from `back-end/` in a checkout of what production runs (`main`), so it writes what that build reads; it arrives there with the E32 release, whose migration must have run first ([`migrate_user_emails.py`](RELEASING.md#migrate_user_emailspy)).

```bash
MONGODB_URI='<production URI>' .venv/bin/python seed_test_markets.py --owner you@example.com
```

With neither `MONGODB_URI` nor `MONGODB_HOST` set, or with them naming the primary checkout's local MongoDB, it refuses before it writes anything ([the scripts never to run against production](#scripts-never-to-run-against-production)).

- "Conventioner Test - Online Applications" takes applications on its page.
  "Conventioner Test - Google Form" imports its vendors.
  The first is left open for applications and the second a draft ready for its first import, which takes it into Review.
  Both have no applicant, and dates a year out, so the open one takes applications long after it is seeded.
  Each has its review setup decided, with nothing leading the review card and no automatic rejection.
- It prints each market's phase and path, which is under `https://conventioner.io`; a path, since the script cannot know which site the database it was given serves.
  Running it again makes no second market and leaves one past draft as it is.
  On a market still in draft, whether a failed run left it there or it is the Google Form one awaiting its first import, a run writes the plan, the questions, the review highlights and the automatic rejections each only where the draft has none yet, so what its owner changed there stays and a failed run is finished by the next.
  An owner's own choice stands even where the seeder would have made another, and when one keeps the online market from opening the run says so ("could not open") and stops.
  The plan and questions are written from the revision the run read, so a save made while it runs is not overwritten: the write is refused instead.
  It refuses, naming it, a test organization owned by another account or a market address held outside it.
- `front-end/e2e/seed-test-markets.spec.ts` runs it twice from an empty start in the back-end container, visits both markets as a stranger, and applies to the online one as a vendor.
- Apply or import with made-up details only, and an address you own for a sign-in code.
  To start over, delete the market in the product and run it again.

## The production database

### Connecting

Run one-off scripts from `back-end/` with the URI **on the command line**, as above.
**Never put the production `MONGODB_URI` in `back-end/.env`**: the local Docker stack mounts that directory and the app reads that file, so the local stack would quietly run against production.
For a shell, `mongosh '<production URI>'` and `use conventioner`; prefer reading.

The app connects as the Atlas database user `conventioner-app`.
Network access is open to `0.0.0.0/0`, because Vercel's functions have no fixed addresses, so that user's password is the whole of the database's protection.
That user currently has the `atlasAdmin` role, which is more than the app needs: a least-privilege user (`readWrite` on `conventioner`, which also covers the collections and indexes `init_database.py` creates) would limit what a leaked URI could do.
Recommended: create one, move `MONGODB_URI` to it, redeploy, and keep the admin user for operators only.

The client's timeouts and pool size are set in code and win over the same option in `MONGODB_URI`, so changing them means changing [`db_config.py`](../back-end/db_config.py), not the URI ([the database client's bounds](implementation/data/market-document.md#the-database-clients-bounds)).

### Backups and restoring

Atlas snapshots the Flex cluster **once a day and keeps the last 8**; restore one from the cluster's Backup page in Atlas.
A Flex cluster **cannot take a snapshot on demand**, so before anything risky by hand (a migration, a bulk fix) take your own:

```bash
mongodump --uri '<production URI>' --db conventioner --out ~/conventioner-backups/$(date +%F-%H%M)
mongorestore --uri '<production URI>' --nsInclude 'conventioner.*' --drop ~/conventioner-backups/<folder>   # restores it, replacing what is there
```

A dump holds every vendor's name, email and answers: keep it on your own machine, never in this repository, a shared drive or a CI artifact (the repository is public).
**A backup taken before 2026-11-19 holds organizations with no people map**, which the release carrying T583 reads as holding nobody: fold them right after restoring it, as [a backup older than 2026-11-19](RELEASING.md#a-backup-older-than-2026-11-19) says.

### Starting a database, and migrations

A new database is started once with `MONGODB_URI='<URI>' .venv/bin/python init_database.py`: it creates the collections and indexes and records the markers the back end refuses to boot without.
Production was started that way on 2026-10-18, so no script in `back-end/migrations/` was needed then.
Every migration a release has needed since is in [RELEASING.md's one list](RELEASING.md#pre-deploy-database-migrations), in the order to run them, most with a section under it saying when it runs against production; this runbook keeps no list of its own, so a new migration is added to that list.

### Swapping the names of two locations

A market past Draft whose sections were set up under each other's location name is put right by [`swap_location_names.py`](../back-end/migrations/swap_location_names.py), since the app refuses the rename once [the setup has settled](business/rules/the-setup-settles-on-leaving-draft.md).
It trades the two locations' names in the plan, in each section's copy of its location and in each stored seat's copy, and keeps every id, so a layout stays on its location under the new name.
The names are part of the fingerprint of the plan the table allocation was made from (`assignmentObject.madeFrom.plan`), so the swap carries that record over to the plan as swapped only where it matched the plan as read: an allocation that read as current still does, and one that did not is left.
It needs no deploy: it changes one market's document and adds one history entry, of a kind the running release already reads.
Run it from `back-end/` in a checkout that holds the script and whose `back-end/` otherwise equals production's, so the plan's fingerprint is computed as that release computes it: `git diff <production's commit> HEAD -- back-end ':!back-end/tests'` lists the script alone, or it beside [`rename_location.py`](../back-end/migrations/rename_location.py) and [`history_follows_location_swap.py`](../back-end/migrations/history_follows_location_swap.py), the operator's scripts below, which the swap does not read.
**Run it while no organizer is working on the market**: a seat assigned, freed or swapped by hand from a read just before the swap is not refused, since the assignment's revision is left unmoved, and puts every seat back under the old names over the swapped plan.
Take a `mongodump` first ([backups](#backups-and-restoring)), then:

```bash
MONGODB_URI='<URI>' .venv/bin/python migrations/swap_location_names.py <market-id> '<location>' '<location>' --dry-run   # writes nothing
MONGODB_URI='<URI>' .venv/bin/python migrations/swap_location_names.py <market-id> '<location>' '<location>'
MONGODB_URI='<URI>' .venv/bin/python migrations/swap_location_names.py <market-id> '<location>' '<location>' --dry-run   # shows the swap back
```

Each location is named by its id or its exact name.
The dry run prints each of the two locations and each section in them with the name it sits under before and after; read it before the run.
**A second run swaps back**, restoring every value the first wrote but the plan's revision, which counts each run, so run it once: the dry run after it shows the first one's "after" as its "before".
The swap is one update of the market's document, so it lands whole or not at all; a market whose plan, seats or phase changed between the read and the write is refused with nothing written, and running it again reads it afresh.
It counts the plan's revision, as every write of the plan does, so a plan or layout save that read the market before the swap is refused as a market that changed.
If the dry run after the run refuses with a stored seat naming a location "which the plan does not put there", a seat was written by hand across the swap: stop, and put the seats' names right in the database by hand, each to its section's location.
Whether a dry run's line that the allocation's record of the plan is "left as it is, since it already differs from the plan as read" means stop depends on where the market stands.
**In Assignment, before results are published**, the app compares that record with the plan while the allocation holds a seat: if the Assignments page shows no note naming the market plan, as "The market plan changed since tables were allocated.", stop, since the checkout computes the fingerprint differently from the release; if the note names it, the line is expected, so go on.
With every seat freed, or in Applications after Back to review, the app does not compare the plan and shows no note, so the page cannot tell: go on only once the `git diff` above lists the scripts alone.
**Once results are published, or in Offers, Market Days or Archived**, nothing the app shows or refuses turns on that record any more: it judges an allocation out of date by the plan only in Assignment before results are published, and the note shows only then; no table allocation runs once results are published or outside Assignment, and no market goes back to Assignment from those three phases.
So there the line is no sign to stop, whichever way the record went: go on once the `git diff` above lists the scripts alone.
It refuses, exiting 1 with nothing written: a market it does not find, that is being deleted, that does not parse, that has no plan or that is a draft (rename it on Market Setup); a location it does not find, or that shares its name with another of the plan's locations; one location named twice; a location, a section in it or that section's copy of it with no stored id (run `migrate_layouts.py` first, since an id read from a name would change with the name); a section's copy that disagrees with the location it names; two locations that both hold a section of one name; a seat's copy of a name that disagrees with the section it is in; and a market that changed between the read and the write.
The assignment's revision and the published results are left as they are, and nothing is sent to anyone.
A run records itself in the market's history as one change on Market Setup with no actor, which Manage market reads as "Someone changed Market Setup: locations and sections" when either location holds a section; a dry run records none, and a second run records a second entry.
That entry holds the plan's whole list of locations, and its whole list of sections when either location holds one, before and after, as a plan save's entry does, so every location's name is in it, not the two alone.
That entry is a second write, after the swap: if it fails, the names stand swapped with no entry, the script's own output holds a warning naming the market by id, and the next dry run's line "run(s) of this script recorded so far" counts one fewer than were run.
That line counts every Market Setup change with no actor, so it also counts each run of `rename_location.py` ([below](#giving-a-location-a-new-name)).
Do not run again to repair it, since that swaps back.
The market's history keeps the names as they were when each entry was recorded, in three kinds of entry: a layout's save (`floorplan`) and a layout removed with its location (`floorplan_removed`), whose sentence in Manage market names the location, and a change on Market Setup (`plan`), whose detail holds the locations and sections before and after.
The swap rewrites none of them, and prints how many of the first two kinds name either location: a layout's save recorded before the swap still names its location by the old name, which now means the other place, until the step [below](#renaming-the-older-layout-lines-after-a-swap) renames those lines.
It prints the market's id, the two locations' names, their sections' names and counts, never a vendor's name or address and no other location's name; that is of what it prints, not of the history entry.

### Renaming the older layout lines after a swap

Right after each run of the swap above, [`history_follows_location_swap.py`](../back-end/migrations/history_follows_location_swap.py) renames the market's older layout lines, so that each names the place it was about: each layout's save (`floorplan`) of either location takes the name that location has now, and Manage market reads it so.
It reads a line's place by id, from its layout: the line names its layout (`subject.floorplan_id`), and a layout stays on the location it was started on until it is removed with it.
So a line is right after any number of swaps, of the two or with a third location, and a line of either location recorded before an ordinary rename of it, by [`rename_location.py`](#giving-a-location-a-new-name) or on Market Setup in draft, now shows the name it has now too.
Left as written: a change on Market Setup (`plan`), the record of what the plan said when it was saved; a layout removed with its location (`floorplan_removed`), which is about a location no longer in the plan, so never either of the two; a line whose layout is no longer in the plan, or on another location; and every other kind of entry.
It needs no deploy; of the market's document it reads the plan alone, and it writes the history alone, so an organizer working on the market meanwhile is not in its way.
Run it from `back-end/` in the checkout the swap ran from:

```bash
MONGODB_URI='<URI>' .venv/bin/python migrations/history_follows_location_swap.py <market-id> '<location>' '<location>' --dry-run   # writes nothing
MONGODB_URI='<URI>' .venv/bin/python migrations/history_follows_location_swap.py <market-id> '<location>' '<location>'
```

Each location is named by its id or its exact name as it is now.
The dry run prints the market's id, the two locations' ids, how many trades of their names the history records, and how many of their layouts' lines it would rename and how many a run before renamed: counts only, never a name.
**A second run changes nothing**: each line keeps the name it was recorded under beside it, as `subject.location_as_recorded`, and is given the name its location has now.
So it is run again after any later swap, and after a swap back each line recorded before the first swap reads as it was recorded.
It refuses, exiting 1 with nothing written: a market it does not find or that is being deleted; a market with no plan; a location it does not find, a name that more than one of the plan's locations carries, a location with no stored id (run `migrate_layouts.py` first); one location named twice; and a history that records no trade of the two names, by the swap or on Market Setup.
A refusal holds no name but an argument the script was given, never a vendor's name or address.
Each line is its own write, held to the name it was read under; if one changed between the read and the write, it says how many it renamed of how many it meant to and exits 1, and running it again renames the rest.
It records nothing in the history: the name as recorded stays on the line.

### Giving a location a new name

One location of a market past Draft is given a new name by [`rename_location.py`](../back-end/migrations/rename_location.py), since the app refuses the rename once [the setup has settled](business/rules/the-setup-settles-on-leaving-draft.md).
It follows the swap above step for step, for one location and a name no location of the market holds: it writes the name in the plan, in each section's copy of its location and in each stored seat's copy, and keeps every id, so a layout stays on its location under the new name.
It needs no deploy: it changes one market's document and adds one history entry, of a kind the running release already reads.

Run it from `back-end/` in a checkout of the commit production serves, with the script taken from a commit that holds it, so the plan's fingerprint is computed as that release computes it.
This holds before and after a deploy:

```bash
git fetch origin
git checkout --detach <production's commit>
git checkout origin/dev -- back-end/migrations/rename_location.py
git diff --name-only <production's commit> -- back-end ':!back-end/tests'   # lists rename_location.py alone
```

The last line is the check: the working tree differs from production's commit, outside the tests, by operator scripts alone (this one, and `swap_location_names.py` when production's commit does not hold it and the checkout does).
The script imports nothing of the swap's, so it runs on a release from before the swap as well.
A checkout of `dev`'s head serves as well exactly when `git diff <production's commit> HEAD -- back-end ':!back-end/tests'` lists nothing but those scripts, which holds from the deploy of a commit until the next merge into `dev` that changes the back end.
The fingerprint and the write are computed by `assignment/made_from.py`, `market_documents.py`, `market_write.py` and `datatypes.py`, with `tombstone.py` and `assignment/utils.py`, which they import: a checkout where one of them differs from production's may compute another fingerprint, which a dry run may show as the allocation's record "left as it is", read as the stop rule below says.

**Run it while no organizer is working on the market**, for the swap's reason: a seat assigned, freed or swapped by hand from a read just before the rename is not refused, and puts every seat back under the old name over the renamed plan.
Take a `mongodump` first ([backups](#backups-and-restoring)), then:

```bash
MONGODB_URI='<URI>' .venv/bin/python migrations/rename_location.py <market-id> '<location>' '<new name>' --dry-run   # writes nothing
MONGODB_URI='<URI>' .venv/bin/python migrations/rename_location.py <market-id> '<location>' '<new name>'
MONGODB_URI='<URI>' .venv/bin/python migrations/rename_location.py <market-id> '<location id>' '<old name>' --dry-run   # shows the way back, and writes nothing
```

The location is named by its id or its exact name.
The dry run prints the location's id, its name before and after, and each section in it; read it before the run.
**A rename is undone by a second run giving the old name**, which restores every value the first wrote but the plan's revision, which counts each run; the last line above is that run's dry run, and shows the first one's "after" as its "before".
That holds but for an old name that is empty or starts or ends with a space, which the script refuses as a new name: the first dry run shows the old name in quotes, and the way back from such a name is the backup.
The new name is stored as given.
Market Setup stores a location's name as typed, trims nothing, sets no limit and does not refuse two locations of one name; the script is stricter, since a seat's copy of a name must say which location it means.
It refuses, exiting 1 with nothing written: a name that is empty or only spaces, that starts or ends with a space, that the location already has, or that another of the market's locations has; a name a section's or a seat's copy already holds; and each case the swap refuses that applies to one location (a market it does not find, that is being deleted, that does not parse, that has no plan or that is a draft; a location it does not find or that shares its name; a location, section or section's copy with no stored id; a plan or a seat whose copy of the name disagrees with the location it belongs to; a market changed between the read and the write).
The rename is one update of the market's document, so it lands whole or not at all; a market whose plan, seats or phase changed between the read and the write is refused with nothing written, and running it again reads it afresh.
It counts the plan's revision, so a plan or layout save that read the market before the rename is refused as a market that changed.
If the dry run of the way back refuses with a stored seat that "already names a location" of the old name, a seat was written by hand across the rename: stop, and put the seats' names right in the database by hand, each to its section's location.
A dry run's line that the allocation's record of the plan is "left as it is, since it already differs from the plan as read" is read as for [the swap](#swapping-the-names-of-two-locations): in Assignment before results are published, while the allocation holds a seat, stop unless the Assignments page's note names the market plan, and with every seat freed, or in Applications after Back to review, go on only once the check above lists the operator scripts alone; once results are published, or in Offers, Market Days or Archived, nothing the app shows or refuses turns on the record any more, so go on once the check above lists the operator scripts alone.
The assignment's revision and the published results are left as they are, and nothing is sent to anyone.

A run records itself in the market's history as one change on Market Setup with no actor, as a swap does, which Manage market reads as "Someone changed Market Setup: locations and sections" when the location holds a section; a dry run records none.
That entry holds the plan's whole list of locations, and its whole list of sections when the location holds one, before and after, so every location's name is in it.
It is a second write, after the rename: if it fails, the location stands renamed with no entry, the script's own output holds a warning naming the market by id, and running again repairs nothing.
The dry run of the way back then shows the location under the new name and counts one rename fewer than were run.
**The two scripts count each other's entries differently.**
The swap's line "run(s) of this script recorded so far" counts every Market Setup change with no actor, so after a rename it reads one more than the swaps that were run.
The rename's line "rename(s) by this script recorded so far, of N Market Setup change(s) with no actor" counts as a rename only an entry whose locations differ, before and after, in the name of exactly one, and gives beside it the N the swap would count.
So the two may be run in either order, and the swaps recorded are N less the renames.
The market's earlier history keeps the name as it was when each entry was recorded, as after a swap, and none is rewritten: the script prints how many layout saves and layout removals name the location.
Unlike after a swap, the old name an earlier layout save keeps names no other location.
It prints the market's id, the location's id and names, its sections' names and counts, never a vendor's name or address and no other location's name; that is of what it prints, not of the history entry.

### Moving a market's business name question to the built-in field

Every form asks a built-in, optional "Business name" ([ADR 0042](adr/0042-every-form-asks-a-built-in-business-name.md)), which Attendance shows under each vendor's name.
A market whose form asked one as a short text question of its own keeps its vendors' answers under that question's key, where Attendance does not read them, until [`migrate_business_name.py`](../back-end/migrations/migrate_business_name.py) moves them, for one market and one question key at a time, and takes the question off the form past [the form's lock](business/rules/the-form-locks-at-the-first-application.md).

**Run it after the deploy of a release that holds it**, from `back-end/` in a checkout of the commit production serves: it reads the built-in field's own rules (`essential_fields.given_business_name`) and the stored run's fingerprint (`assignment/made_from.py`) as that release has them.
The release is safe before the script runs: until then the market reads as before, its answers under its own question.
**Run it once the market's applications stage is over** where its vendors apply on its page, and while no import of that market is under way.
Stopping applications is not enough, since a click undoes a stop.
A vendor's save and an import build the answers from the form as the market asks it then and compare them whole to what is stored, so from step 1 until step 3 is done either reads a moved answer as changed and sends a verdict back to open, and an import of the same file before step 2 removes the copies step 1 made.
So a run that moves the question is refused on a market whose vendors apply on its page while it is in its applications stage, taking applications or stopped, and a run left after step 1 or step 2 is finished before any import of that market.
Finish such a run, too, before the market is taken back into its applications stage: after step 2, a vendor who saves what their page now shows reads as changed against the old key still stored, and their approval goes back to open.
A vendor's save from a page opened before the run sends the old question's answer beside a blank built-in field, and is refused, since it carries the form version its page read, which the question's move changed ([a vendor's save is held to the form they saw](business/rules/a-vendors-save-is-held-to-the-form-they-saw.md)): on a market moved back into the applications stage after a run, the business name the run copied stays, and the vendor reloads onto the form as it now asks.
An organizer with the form editor open (a draft only) is refused their next save and reads the form again.
Take a `mongodump` first ([backups](#backups-and-restoring)), then list, dry-run and run:

```bash
MONGODB_URI='<URI>' .venv/bin/python migrations/migrate_business_name.py --list   # writes nothing
MONGODB_URI='<URI>' .venv/bin/python migrations/migrate_business_name.py --market <market-id> --question <key> --dry-run   # writes nothing
MONGODB_URI='<URI>' .venv/bin/python migrations/migrate_business_name.py --market <market-id> --question <key>
```

`--list` prints each live market's short text question whose key or label holds "business" in any capitals, with the market's id, name, phase and intake mode, the question's key and label, how many applications answered it, how many already hold a built-in business name, and what else names it, and says so where a run that moves the question is refused until the market's applications stage is over.
The run takes the key from that list, never a label: `--market` and `--question` are both required, and without either the script prints its usage and exits 1.
The dry run prints the lines the run prints, but for its first line, which says it is a dry run, and its last, which says what a run would do; read them before the run.

The run writes in three steps, each held to what it read and safe to repeat:

1. Each vendor's answer, stripped, is copied to the built-in key, and each organizer's update of it to the built-in's update, its `by` and `at` as they were, its value and the answer it was made over as the built-in stores them, so "their answer changed since" reads as it did.
   An update whose value is the vendor's own business name is not copied, as Update info would not store it, and step 3 removes it.
   A blank answer, or one that is exactly a none word ("N/A", "none" and the rest of the import's `NONE_WORDS`, in any capitals), is no business name and is not copied; "N/A Studios" is.
   An application that already holds a different built-in business name keeps it, and an organizer's update of the question moves beside it all the same, made over the old answer, so every organizer's screen and the public map read the update where one moved; the run prints its id.
2. One write of the market, holding its form's revision and every part it reads: the question leaves the form and the rest are renumbered, and the public map's name, a review highlight, the saved import mapping and a stored run's record of the applications follow it to the built-in key; its example column is removed, so the form builder does not offer the column again.
   The highlight is replaced in place, and where the built-in field is highlighted too, the first of the two places is kept; where the saved mapping maps a column to the question, the next import maps it to the built-in field.
   The run's record follows only where it matched the applications as read, so an allocation that read as current does again once step 3 is done, and one that did not is left.
   It records one form change with no actor in the market's history.
3. The old answers and updates are cleared.

From step 1 a vendor's business name shows on Attendance at its next read, and the public map shows the same name for each vendor whose answer was copied throughout; a vendor whose answer was a none word, shown on the map as written until step 2, shows no name after it, and one who kept another built-in business name shows that, or the organizer's update of the question where one moved beside it.
The script touches no status, verdict or `updated_at`, and sends nothing to anyone.

It refuses, exiting 1 with nothing written: a market it does not find or that is being deleted; a run that moves the question on a market whose vendors apply on its page while it is in its applications stage (a finishing run is let through, since it only copies what is left and clears the old key, which ends the state in which every save reads as changed); a key under the `essential_` prefix; a question that is not a short text question; a question the public map's website or Instagram choice, Discord's username question, a priority rule, a price group or a rejection rule names (each named in the refusal: change that first); and a saved mapping that already maps a column to the built-in field.
A market that changed between the read and step 2 (a form save, an import, another run), or was deleted then, is left as it was, and the script says it "stopped after step 1": the copied business names stay, and running it again finishes.
**A run cut anywhere is finished by running it again with the same arguments**, but for the history entry of a run cut between step 2's write and its entry, which no later run records.
With the question still on the form, the run is made whole again, finding step 1's copies made; with the question off the form and answers left under it, the script says it is finishing a run and does steps 1 and 3; with none left, it says the market is already migrated, writes nothing and exits 0.
A key the form never asked also reads as already migrated, so take the key from `--list`.
If it prints that some applications "changed during the run and were left", a vendor saved meanwhile: run it again.

**It is forward-only.**
A rollback of the code after a run leaves the business names stored and unshown, since an older build ignores the built-in key, until a release with the field is promoted again; the moved question does not come back.
It prints ids, keys, labels and counts, never a vendor's answer, name or address.

### Adding a market day's check-outs from the organizers' sheet

On a market day kept before check-out existed, the organizers ticked who arrived and who left on a spreadsheet, and Conventioner holds that day's check-ins alone.
[`add_check_outs_from_sheet.py`](../back-end/migrations/add_check_outs_from_sheet.py) reads the sheet's CSV export against the day's seats and attendance records and adds a check-out to each vendor the sheet ticks as checked out whom Conventioner holds checked in and not out.

**It needs no deploy**: run it from `back-end/` in a checkout of the commit production serves, with the script taken from a commit that holds it, as [the rename](#giving-a-location-a-new-name) does, so the code it imports is production's.
Take a `mongodump` first ([backups](#backups-and-restoring)), then list, dry-run and run:

```bash
MONGODB_URI='<URI>' .venv/bin/python migrations/add_check_outs_from_sheet.py --list   # writes nothing
MONGODB_URI='<URI>' .venv/bin/python migrations/add_check_outs_from_sheet.py --market <market-id> --day <YYYY-MM-DD> --sheet <path to the CSV> --checked-out-at <ISO 8601 time with its offset> --by <organizer address> --dry-run   # writes nothing
MONGODB_URI='<URI>' .venv/bin/python migrations/add_check_outs_from_sheet.py --market <market-id> --day <YYYY-MM-DD> --sheet <path to the CSV> --checked-out-at <ISO 8601 time with its offset> --by <organizer address>
```

`--list` prints each live market in its market days or archived, with its id, name and phase, and for each of its dates the seats that day, the check-ins and the check-outs, and no vendor's name or address.
`--checked-out-at` is every check-out's time, given with its UTC offset (as `-07:00`) and on the day in that offset; it is stored in UTC, as the door stores a check-out's.
`--by` is the organizer address every check-out is recorded as made by, and it must be one that may check vendors in on the market.
So each check-out reads on Attendance as that organizer's at the time given, and in Manage market's history as theirs for that day, recorded at the time of the run.

The sheet is five header lines, skipped unread, then one row per table of 14 cells: the table code, its location, then two halves of six, each a business name, the name the vendor goes by, and four ticks (checked in, lanyard taken, checked out, lanyard returned), each `TRUE`, `FALSE` or blank, in any capitals.
A row whose cells are all blank is skipped; a half with no name is no vendor, and one that ticks anything is printed as unmatched.
A row whose two halves give the same business name (or, giving none, the same name they go by) is one vendor at a whole table, ticked where either half ticks.
The lanyard ticks are read only for the sheet's shape and to find a half ticked with no name, and are never stored, since Conventioner keeps no lanyards.
A row is matched to the day's seats by table code, ignoring case and runs of spaces, and within a shared table each half to a vendor by business name or the name they go by, ignoring case, spaces and punctuation, "&" read as "and".
One sheet vendor at a table of one seat is matched to it.
Otherwise a sheet vendor whose business name, or name they go by, names exactly one of the row's seats, which no other sheet vendor names, is matched by name; then one sheet vendor and one seat left are matched by elimination, and two of each left are matched in table choice order when they tick alike, since which is which writes nothing different, and are unmatched when they tick differently.
The dry run prints, by table code, each seat's line: what the run adds, leaves or reports, and how it matched.
A line that adds a check-out is a vendor the sheet ticks in and out whom Conventioner holds checked in and not out; a "leave" line is a vendor whose record already says what the sheet says, and a check-out Conventioner already holds is left as it is, whoever made it.
A "report" line is a disagreement the run does not write: a check-in or check-out the sheet ticks that Conventioner does not hold, or one Conventioner holds that the sheet does not tick.
A vendor seated at two tables that day is judged once, on the first of their lines, when their rows tick alike, and each other line of theirs is left, naming the table they were judged at; when their rows tick differently, each of their lines is reported and none written.
An "unmatched" line is a row, or a half, the script could not give a vendor, with the sheet's names for it where it has any (the row's business names alone on a row no seat holds and on a half ticked with no name), so you can find it on the sheet; "not on the sheet" lists the day's seats on no row and the check-ins with no seat that day.
The count line says how many it would add, left, reported, could not match, and found changed since the read.
Read the dry run before the run: the run prints the same lines, but for the first line, which says it is a dry run, and its count and last lines, which say what it added.

The run writes each check-out one vendor at a time, held to the record not being checked out, and records one "checked out" entry each in the market's history.
A record checked out at the door, or whose check-in was undone, between the run's read and its write is left with no entry, and its line says it changed since the read.
One checked out and undone again at the door within that write is not checked out, so the run writes it again.
**A second run with the same arguments writes nothing**: it reads each check-out added as already checked out, so a run cut part way is finished by running it again; with another `--checked-out-at` or `--by` it leaves those as they are and writes only the vendors not yet checked out.
A run cut between a check-out's write and its history entry loses that one entry, which no later run records.

It refuses, exiting 1 with nothing written and its reason on stderr: a market it does not find or that is being deleted, or that does not parse; a market neither in its market days nor archived; a day that is not one of the market's dates or has not begun; a time that is not ISO 8601, has no offset or is on another date in that offset; an address that may not check vendors in (an archived market asks as any market does), which the refusal never names; and a sheet that is not UTF-8 CSV (a byte order mark is accepted), has fewer than five lines, holds a row not of 14 cells or a tick that is not `TRUE`, `FALSE` or blank, or two rows sharing a table code, each naming its line (the last one, for a row holding a quoted line break), never a cell's text.
Every refusal is judged before the sheet is matched and before any write.

It prints market ids and names, table codes and counts, the sheet's and Conventioner's names for a vendor on a line matched other than by name, and the sheet's names on an unmatched one, never an address, a vendor's or yours.
So keep its output on your terminal: it names vendors.

### When the back end refuses to boot

The back end checks the database as it starts and refuses to serve one it cannot trust: the migration markers ([`market_documents.py`](../back-end/market_documents.py)) and these unique indexes, in the order the boot builds them:

- one application per applicant, `market_applicant_type_unique` ([`api/applications.py`](../back-end/api/applications.py));
- one sign-in code per applicant, `market_email_unique` ([`api/applicant_auth.py`](../back-end/api/applicant_auth.py));
- one account per address, `user_email` ([`api/users.py`](../back-end/api/users.py));
- one attendance record per vendor's day, `attendance_vendor_day_unique` ([`api/attendance.py`](../back-end/api/attendance.py), through [`unique_indexes.py`](../back-end/unique_indexes.py));
- one owed record per vendor's day, `amounts_owed_vendor_day_unique` ([`payments.py`](../back-end/payments.py), through [`unique_indexes.py`](../back-end/unique_indexes.py));
- one payment per press of Record, `payments_request_key_unique` ([`payments.py`](../back-end/payments.py), through [`unique_indexes.py`](../back-end/unique_indexes.py));
- one invitation per address and target, `invitation_target_email_unique` ([`invitations.py`](../back-end/invitations.py), through [`unique_indexes.py`](../back-end/unique_indexes.py)).

It refuses too when it cannot build the indexes an organizer's sign-ins rest on, in `organizer_sessions` ([`organizer_sessions.py`](../back-end/organizer_sessions.py)), which carry no unique rule.

Every request then answers 500 `FUNCTION_INVOCATION_FAILED`, and the log says which check refused and what to run (Vercel, the back-end project, Logs).
Each refusal below names its fix; take a `mongodump` first (above) when the fix writes.
On a local stack the same refusals appear in `docker compose logs backend`, and the commands run as `docker compose run --rm backend python <script>` - `run`, not `exec`, because the back-end container is crash-looping and there is nothing to attach to ([STARTUP.md](STARTUP.md#troubleshooting)).

**"The market-document migration has not been applied to this database: no '...' marker"**.
The database lacks one of the markers [`migrations/migrate_market_keys.py`](../back-end/migrations/migrate_market_keys.py) records in `schema_migrations` (`market_document_keys`, `market_slugs`, `market_slugs_unique`), so its markets may be stored under legacy keys or without their slug, and would be invisible rather than broken ([the market document](implementation/data/market-document.md#the-boot-refusal-and-the-migration)).
A database older than a marker lacks it, so a local stack meets this on the first pull that adds one.
The migration is the whole fix, and one run records every marker:

```bash
MONGODB_URI='<URI>' .venv/bin/python migrations/migrate_market_keys.py --dry-run   # what it would rewrite, and any shared address
MONGODB_URI='<URI>' .venv/bin/python migrations/migrate_market_keys.py
```

Then redeploy (Deploy, Run workflow), or restart the local back end.

**The migration stops: "These markets share a public address"**, listing `/<slug>: '<name>' (id <id>), ...`.
A public address belongs to one market, and which market keeps it is the organizer's call, so the migration writes no marker until it is settled.
Rename all but one market in each group, then run the migration again: it recomputes each slug from the name.
The back end is down, so rename in the database: `mongosh '<URI>'`, `use conventioner`, `db.markets.updateOne({id: '<id>'}, {$set: {name: '<new name>'}})`.

**"Could not read the market-document migration markers"**.
The database did not answer: the check fails closed rather than assume the migration ran.
Make the database reachable (the `MONGODB_URI`, the database user's password, Atlas's status), then redeploy.

**"N account(s) have an address not stored lowercased (ids: ...)"**.
`users.email` is unique over the lowercased address, and an account written before every writer lowercased it blocks that index ([users and email](implementation/data/users-and-email.md#one-address-is-one-account)).
Run [`migrations/migrate_user_emails.py`](../back-end/migrations/migrate_user_emails.py), `--dry-run` first, as [RELEASING.md](RELEASING.md#migrate_user_emailspy) says.
When it names accounts that would share an address, it writes nothing: decide with their owners which account stays, delete the others (`db.users.deleteOne({id: '<id>'})`, after any organization they own is transferred), and run it again.

**"Could not build the unique index 'user_email' on users.email ... Accounts sharing an address: ..."**.
Two accounts already hold one address; keep one per address as above, then redeploy.

**"The unique index market_applicant_type_unique ... could not be built ... Applications sharing an identity: ..."**.
Some applicant holds two applications of one type at one market, which the index exists to forbid ([the application document](implementation/data/application-document.md#indexes)).
The refusal names each such group by application id, and names Mongo's error by its type and code only, since Mongo's own words quote the address.
`MONGODB_URI='<URI>' .venv/bin/python migrations/create_applications_collection.py --dry-run` ([`create_applications_collection.py`](../back-end/migrations/create_applications_collection.py)) lists each such applicant with their application ids; it prints their addresses, so keep its output off anything shared.
Which document is the applicant's is the organizer's call: merge each pair by hand in `mongosh`, then redeploy.

**"The unique index attendance_vendor_day_unique on attendance ... could not be built ... Records sharing one vendor's day, by market_id, date and record id: ..."**.
Two check-ins of one vendor's day stored two records, which two at the same moment could before the index existed ([attendance and the door](implementation/modules/attendance-and-door.md#one-vendors-day-is-one-record-by-the-database)).
The refusal names each group by market id, date and record id, never the vendor's address, and Mongo's error by its type and code only.
`MONGODB_URI='<URI>' .venv/bin/python migrations/check_vendor_day_duplicates.py` ([`check_vendor_day_duplicates.py`](../back-end/migrations/check_vendor_day_duplicates.py)) lists the same groups and writes nothing; from an ops session without the checkout, `db.attendance.aggregate([{$group: {_id: {m: "$market_id", v: "$vendor_email", d: "$date"}, n: {$sum: 1}, ids: {$push: "$_id"}}}, {$match: {n: {$gt: 1}}}, {$project: {"_id.v": 0}}])` in `mongosh` does.
Take a `mongodump` first, then in each group keep the record with the earliest `checked_in_at` and delete the others by `_id` (`db.attendance.deleteOne({_id: ObjectId('<id>')})`).
The history already holds each arrival, with who made it and how; the kept record then names the first check-in's organizer or door code, not a later one's.
Then redeploy, or restart the local back end.
When it says "none found", the build failed on something other than duplicates: code 85 or 86 is an index of that name with other options or keys, to drop (`db.attendance.dropIndex('attendance_vendor_day_unique')`) before redeploying.

**"The unique index amounts_owed_vendor_day_unique on amounts_owed ... could not be built ... Records sharing one vendor's day, by market_id, date and record id: ..."**.
Two writes of what a vendor owes for one day stored two records, which an amount set at the same moment as a free could before the index existed ([payments](implementation/data/payments.md#one-vendors-day-is-one-owed-record-by-the-database)).
The refusal names each group as the attendance one does, and `check_vendor_day_duplicates.py` lists the same groups; the `mongosh` line above, run on `db.amounts_owed`, does too.
Each record may hold a freed line (`freed`) and an amount set by hand (`set_by_hand`), and the day's one record should hold the latest of each.
Take a `mongodump` first, then in each group keep one record, holding the `freed` with the latest `freed.at` and the `set_by_hand` with the latest `set_by_hand.at` among the group's, with its stored `state` taken away so it is read from those two fields (`db.amounts_owed.updateOne({_id: ObjectId('<kept id>')}, {$set: {freed: <latest freed>, set_by_hand: <latest set_by_hand>}, $unset: {state: ''}})`), and delete the others by `_id` (`db.amounts_owed.deleteOne({_id: ObjectId('<id>')})`).
Then redeploy, or restart the local back end, run [`migrate_owed_day_state.py`](../back-end/migrations/migrate_owed_day_state.py) as [RELEASING.md](RELEASING.md#migrate_owed_day_statepy) says, which stores the kept record's state again, and read the vendor's Payment tab for that day.
"None found" reads as for attendance, the index to drop being `db.amounts_owed.dropIndex('amounts_owed_vendor_day_unique')`.

**"The unique index payments_request_key_unique on payments ... could not be built ... Records sharing one request key, by market_id and record id: ..."**.
This is not duplicates: the request key is the press of Record payment an entry was recorded by ([payments](implementation/data/payments.md#a-payment-is-recorded-once-per-press)), and the refusal groups only the entries the index covers, those with a key, which no entry recorded before the index has, so it reads "none found".
Read the database's answer in the refusal, its type and code: code 85 or 86 is an index of that name with other options or keys, to drop (`db.payments.dropIndex('payments_request_key_unique')`) before redeploying; anything else is the database's own trouble (reachability, the user's rights, Atlas's status).
The index only stops an entry recorded twice by one press, so dropping it loses nothing, and the next boot builds it again.

**"The unique index invitation_target_email_unique on invitations ... could not be built ... Records sharing one address's invitation to one target, by target_kind, target_id and record id: ..."**.
Two invitations to one address for one target stored two records, so one withdrawal could leave the other to be accepted ([invitations](implementation/modules/invitations.md#the-store)).
The refusal names each target holding two, never the address.
Take a `mongodump` first, then in each group keep the record with the latest `sent_at` and delete the others by `_id` (`db.invitations.deleteOne({_id: ObjectId('<id>')})`).
Then redeploy, or restart the local back end.
Code 85 or 86 is an index of that name with other options or keys, to drop (`db.invitations.dropIndex('invitation_target_email_unique')`) before redeploying.

**"The indexes on applicant_login_challenges, sign_in_attempts and vendor_remembered_sign_ins could not be built"**.
The log names Mongo's error by its type and code only, never its words, since a duplicate key error quotes a vendor's address: code 11000 is duplicate challenges, and 85 or 86 an index of the same name with other options or keys.
These are applicants' sign-in codes, used once and expiring within ten minutes, and the sign-in rate-limit counters, which expire when their window ends ([the limits](implementation/data/users-and-email.md#the-sign-in-is-bounded)), so nothing lasting is lost by clearing them: drop a conflicting index of the same name (`db.applicant_login_challenges.dropIndex('<name>')`, `db.sign_in_attempts.dropIndex('<name>')`), or remove duplicate challenges (`db.applicant_login_challenges.deleteMany({})`), then redeploy.
The third holds vendors' remembered sign-ins ("Remember me" on the vendor page); its one index is the TTL index `remembered_sign_in_ttl`, so drop a conflicting index of that name (`db.vendor_remembered_sign_ins.dropIndex('<name>')`) and keep the documents, whose loss only makes each remembered vendor enter a code once more.

**"Could not build the indexes on organizer_sessions"**.
The log names Mongo's error by its type and code only: 85 or 86 is an index of the same name with other options or keys, or another index on `expires_at` without the expiry, which the TTL index cannot stand beside.
The collection holds organizers' sign-ins ([ADR 0029](adr/0029-an-organizers-sign-in-is-kept-on-the-server.md)), and its indexes are the TTL index `organizer_session_ttl` on `expires_at` and `organizer_session_user` on `user_id`, so drop the conflicting index (`db.organizer_sessions.dropIndex('<name>')`) and keep the documents, then redeploy; anything else is the database's own trouble (reachability, the user's rights, Atlas's status).

**"Could not build the indexes on invitations"**.
The log names Mongo's error by its type and code only, and the refusal says that without the indexes an ended invitation is never removed and an invitee's list scans every invitation.
The indexes are `invitation_email` on `email`, which the invitee's list reads by, and the TTL index `invitation_ttl` on `expires_at` ([invitations](implementation/modules/invitations.md#the-store)).
Code 85 or 86 is an index of the same name with other options or keys, or another index on `expires_at` without the expiry: drop the conflicting index (`db.invitations.dropIndex('<name>')`) and keep the documents, then redeploy; anything else is the database's own trouble.

**"Refusing to start: ... are not as a deployment needs them"**, naming variables.
A configuration refusal, not a database one: set each variable it names ([RELEASING.md](RELEASING.md#pre-deploy-required-production-environment)), remove each local-development switch it names ([a deployed host refuses local switches](RELEASING.md#a-deployed-host-refuses-local-switches)), and redeploy.

### A deletion that was cut

A market or an organization is deleted in steps, after a tombstone that makes it read as absent ([the tombstone](implementation/modules/market-deletion.md#the-tombstone)).
A deletion cut at a step (a timeout, a failed write) is finished by the same Delete sent again, and its dialog keeps Delete pressable after a failure.
Once that dialog is closed, the target has left every list and its dialog can no longer read it, so the target and its vendors' records stay in the database, absent to everyone, until an operator finishes the deletion.
Find each such target in `mongosh`:

```js
db.organizations.find({ deleting: { $exists: true } }, { _id: 0, id: 1, deleting: 1 });
db.markets.find({ deleting: { $exists: true } }, { _id: 0, id: 1, organizationId: 1, deleting: 1 });
```

Finish each by running the deletion its route runs, from `back-end/` with the URI on the command line, as the person its `deleting.by` names.
An organization comes first, since its deletion finishes its markets; then each market left, whose organization carries no tombstone.

```bash
MONGODB_URI='<production URI>' .venv/bin/python -c 'import sys, api.organizations as O; O.delete_organization(*sys.argv[1:])' '<organization id>' '<its deleting.by>'
MONGODB_URI='<production URI>' .venv/bin/python -c 'import sys, api.markets as M; M.delete_market(*sys.argv[1:])' '<market id>' '<its deleting.by>'
```

Each resumes from the tombstone, writes the organization's deletion trail entry, or a market's `delete-market` entry in its organization's history, once, and leaves nothing of its target behind.
Never delete such a document by hand: its records would stay behind, with nothing left to reach them.

### Scripts never to run against production

- [`reset_database.py`](../back-end/reset_database.py) empties the collections and GridFS buckets it lists (`APP_COLLECTIONS`, `GRIDFS_BUCKETS`). It refuses whenever `MONGODB_URI` is set, so it cannot reach production by accident: a hosted database is emptied, if ever, by hand in Atlas, not by a script typed in a hurry.
  It leaves `schema_migrations`, whose markers are [a boot requirement](#when-the-back-end-refuses-to-boot), and reports a collection it does not list rather than deleting it, since a collection nobody remembered is the one worth looking at.
  Its list is hand-kept, so a new collection goes on it: sessions, remembered sign-ins and invitations are on it since each names an account, a market or an organization a reset removes ([`test_reset_database.py`](../back-end/tests/test_reset_database.py)).
  A test fails when a collection a back-end module holds is not on it ([`real_mongo/test_the_reset_on_the_server.py`](../back-end/tests/real_mongo/test_the_reset_on_the_server.py)); one reached only inside a function, as `source_data` is, it does not see, and the reset's report still names it.
- `migrations/cleanup_unverified_users.py` deletes every unverified account (use `--dry-run` first, or `--email` for one).
- `create_test_user.py` makes a fixture account, its password hashed at bcrypt's lowest cost, and prints its password (its `--bulk` form makes many and prints none). It refuses whenever `MONGODB_URI` is set, as `reset_database.py` does.

`reset_database.py`, `create_test_user.py` and `seed_test_markets.py` refuse, too, a database the environment does not name (neither `MONGODB_HOST` nor `MONGODB_URI` set), which would be `127.0.0.1:27017`, and that same target named outright: a loopback or unspecified host (`127.0.0.1`, `localhost`, `::1`, `0.0.0.0`, `::`) on port 27017, or with no port, is on a developer's machine the primary checkout's stack's MongoDB, and a `MONGODB_HOST` left over from running the back end on the host names it as easily as a meant one.
Every stack's back-end container sets `MONGODB_HOST=mongodb`, so `scripts/th-compose.sh exec backend python /app/<script>` (or `docker compose exec` for the primary stack) passes; a slot's MongoDB on the host is port `27017 + slot * 10`, the default `27017` being the one only the primary checkout's stack publishes on the host (inside a stack MongoDB is the host `mongodb`); and `ALLOW_PRIMARY_STACK=true` opts in to the primary stack's MongoDB from the host.

## The connector

The connector lets an organizer's AI app, such as Claude or ChatGPT, read their markets and, if they allow it, set one up as them ([connecting an app](business/flows/connecting-an-app.md), [the connector](implementation/modules/the-connector.md)).
It is off until `API_URL` is set, and then it answers at `<API_URL>/mcp`.

### Turning it on

1. Set `API_URL` in the Vercel project's Production environment to the back end's own origin, `https://api.conventioner.io`: an `https://` origin with no path, or the back end refuses to boot ([configuration](#configuration-and-secrets)).
2. Deploy it, by hand, as for any change ([releasing](RELEASING.md)).
3. Open `https://api.conventioner.io/.well-known/oauth-protected-resource/mcp`.
   It answers JSON naming `https://api.conventioner.io/mcp` as the resource.
   A 404 there means `API_URL` is still unset on the deployment that answered.

Unsetting `API_URL` turns it off again: the Connected apps page says so, and a connection stops working at once.

### Adding it in an app

The address to give is `https://api.conventioner.io/mcp`.
No client id or secret is asked for: the app names itself by the address of its own document, and Conventioner reads it.

- **Claude:** Settings, Connectors, Add custom connector.
  Give the address, press Connect, sign in to Conventioner as yourself and press Allow on the consent screen.
- **ChatGPT:** Settings, Apps and Connectors, Advanced, turn Developer mode on, then Create.
  Give the address and choose OAuth as its authentication.
  A plan that offers no custom connector cannot add it, and that is a limit of the plan, not of Conventioner.

### What a connection can do

- It acts as the organizer who allowed it, with exactly their rights in each organization and market, and only while their account exists.
- With the box "Make changes to your markets" ticked on the consent screen it can create a market, set it up (how vendors apply, the plan, table types, the application form, review highlights and automatic rejections) and open applications.
  Without it, it can only read, and every change is refused as a missing permission.
- It never reads applicants' names, addresses or answers, and has no tool to import, review, assign or delete.
- Each change it makes is one entry in the market's history under the organizer, worded "<person>, through <app>".
- Each connection's tool calls are limited (`connect:calls:connection`, counted as [the table of limits](implementation/data/users-and-email.md#the-sign-in-is-bounded) says).
- The organizer ends one on the Connected apps page (Disconnect), and signing out everywhere, a password reset or deleting the account ends them all.

### Checking it by hand after turning it on

The acceptance test, [`test_a_connected_app_sets_up_a_market_on_the_server.py`](../back-end/tests/real_mongo/test_a_connected_app_sets_up_a_market_on_the_server.py), runs the whole flow against a real MongoDB and a loopback server, with the SDK's own client for the app.
What it cannot do is meet Claude or ChatGPT themselves, so Daniel checks that once on production:

1. In Claude, add the custom connector at `https://api.conventioner.io/mcp`, connect, sign in and allow.
   Ask "List my markets".
   Then ask "Walk me through setting up a market called Connector Check", and answer to the end, confirming Open applications when asked.
   In the app, expect Connector Check in the Applications phase, and in its history each change named "<you>, through Claude".
2. Add the connector a second time (or connect again) with "Make changes to your markets" unticked, and ask it to change something.
   Expect Claude to ask to allow changes.
3. Open Connected apps in the app bar's account menu and expect both connections.
   Disconnect one, and expect Claude's next call on it to ask to sign in again.
4. In ChatGPT, turn on Developer mode (Settings, Apps and Connectors, Advanced), create the app with the same address and OAuth, and repeat steps 1 and 3.
   If the plan offers no custom connector, record that and stop.
5. Archive Connector Check afterwards.

## Deploying, releasing, and branch rules

In short (the detail is [RELEASING.md](RELEASING.md)):

- Changes reach `dev` by PR; `dev` requires eleven checks, CodeQL's three `Analyze (<language>)` among them, and merges a PR through a merge queue, and `main` requires six ([CI and the gate](implementation/testing/ci-and-the-gate.md#ci)).
- Promote a commit whose `dev` CI is green with the Promote workflow, giving it the commit's full sha: Actions, Promote, Run workflow, from `dev`, or `gh workflow run promote.yml --ref dev -f commit=<sha>`; never push to `main` by hand, which its rulesets refuse.
  It refuses a commit whose `dev` Test run has not passed, that is not on `dev`, or that `main` is not an ancestor of, then fast-forwards `main` to it ([how a promotion proves itself](RELEASING.md#how-a-promotion-proves-itself)).
  The Test workflow runs on `main`; once it is green, start the Deploy workflow by hand (Actions, Deploy, Run workflow, from `main`, or `gh workflow run deploy.yml --ref main`), which refuses a commit whose Test run has not passed, builds both projects without giving them a domain and proves each serves this commit, then promotes the back end, waits until `api.conventioner.io` serves the commit, promotes the front end and waits for `conventioner.io` ([how a deploy proves itself](RELEASING.md#how-a-deploy-proves-itself)).
  Nothing deploys by itself: no push, merge or PR reaches Vercel.
  Watch it under Actions; a failed run's summary says what production serves now and what to do.
- After release-please's Release PR is merged, merge `main` back into `dev` (a PR from `main` to `dev`), or the next promotion is not a fast-forward.
- A hotfix goes through `dev` when nothing unreleased is waiting there, and otherwise through a `hotfix/` branch from `main` ([RELEASING.md](RELEASING.md#hotfixes)).

## Watching it run

| What                          | Where                                                                                                                                                                                                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Is it up                      | `curl https://api.conventioner.io/healthz`                                                                                                                                                                                                                                           |
| Back-end errors and logs      | Vercel, the back-end project, Logs; or `vercel logs --deployment <id>` (Vercel CLI, logged in to the team)                                                                                                                                                                           |
| Errors, kept 30 days          | Sentry, the Python project's Issues (the back end) and the Browser JavaScript project's (the front end), once [set up](#setting-up-sentry); an issue raised in a request names its route's rule and any market in it, and each names the commit it came from when the build knows it |
| Which build a domain serves   | `curl https://api.conventioner.io/healthz` and `curl https://conventioner.io/version.json` (the commit each was built from); `vercel inspect https://api.conventioner.io` (and `https://conventioner.io`) for the deployment                                                         |
| Deploys and their checks      | GitHub, Actions, Deploy                                                                                                                                                                                                                                                              |
| Email delivery                | Resend dashboard, Emails (each send, bounce and complaint)                                                                                                                                                                                                                           |
| Database load and connections | Atlas, the cluster's Metrics                                                                                                                                                                                                                                                         |

Vercel's Hobby plan keeps runtime logs for about an hour, so read them while the problem is happening.
Sentry keeps each error for 30 days, without any library exception's message the back end's own code logs, bar the CSV import's parse warning, and with every address replaced ([ADR 0049](adr/0049-what-may-be-sent-to-the-error-tracker.md)): it says what failed and where, and the log, while it lasts, says more.

Deploy run 42487768583 (2026-11-08) went red at a front-end check that read the old build 0.44 seconds after the alias, before the workflow waited for each domain to serve the new commit ([how a deploy proves itself](RELEASING.md#how-a-deploy-proves-itself)).
It deployed all the same: on 2026-11-10 both projects' Production deployments were read, and each domain served that run's build of `18ad1d84` (v1.1.0's code), the newest, with no rollback.

### The production check

The team heartbeat ([agent-team](agents/issue-tracker.md#where-things-live)'s `team-uptime`, with the checks in [the team home](agents/issue-tracker.md#where-things-live)'s `projects.toml`) reads production every 5 minutes, so nobody has to:

| Check          | Fetches                               | Good when                                                           |
| -------------- | ------------------------------------- | ------------------------------------------------------------------- |
| `api-health`   | `https://api.conventioner.io/healthz` | it answers 2xx within 10 seconds, its body holding `"status":"ok"`  |
| `markets-page` | `https://conventioner.io/markets`     | it answers 2xx within 10 seconds, its body holding `<div id="app">` |

- A check that fails two runs in a row posts "Production down" in the team's Discord, channel #coordinator, then "Production still down" every 4 hours while it stays down, and "Production back" once it answers again.
- A redirect counts as a failure, so each check names the final address.
- It runs on whichever of Daniel's machines holds the team's lease, so nothing checks while none is on.
  When that machine cannot reach the internet, it counts no result and the heartbeat raises its own alert after an hour.
- `markets-page` proves Vercel serves the app's shell for a deep link, not that the app's scripts load or work.
- Every `api-health` read is a back-end invocation, about 8,640 a month.
  On Hobby, with its 4 hours of Active CPU a month, read the back-end project's Usage before shortening the interval or adding a check on the API.

### Vercel usage

Daniel reads the Hobby team's usage (Vercel, the team's overview, "Last 30 days", all of its projects: the back end, the front end and portfolio), and each reading is written here, so the next one has a trend to compare against.
Hobby sends no usage-limit notification, so only a reading shows how near a limit is.

| Metric                   | 2026-11-10 baseline (back end, month to date) | 2026-12-15 reading | Hobby limit |
| ------------------------ | --------------------------------------------- | ------------------ | ----------- |
| Fluid Active CPU         | 14m 38s                                       | 1h 0m 16s          | 4h          |
| Function Invocations     | 4,042                                         | 18K                | 1M          |
| CDN Requests             | not read                                      | 38K                | 1M          |
| Fluid Provisioned Memory | not read                                      | 3.3 GB-Hrs         | 360 GB-Hrs  |
| Fast Origin Transfer     | not read                                      | 151.25 MB          | 10 GB       |
| Fast Data Transfer       | not read                                      | 230.57 MB          | 100 GB      |

The two readings differ in window and scope: the baseline is the back end project alone, month to date on 2026-11-10 (about 10 days), and the reading is every project over 30 days.
Scaled to 30 days, the baseline is about 44 minutes of Active CPU and about 12K invocations, so like for like Active CPU rose about 1.4 times, and less than that once the front end and portfolio are counted.
The likely contributor is [the production check](#the-production-check), which began reading `api-health` every 5 minutes on 2026-11-11, each read a back-end invocation.
Active CPU is the closest limit, with about a quarter of its 4 hours used and about 3 hours left; every other metric is under 4% of its limit.

### What notifies Daniel

Turned on 2026-11-10:

| Service                            | What                                                                                                      | How                                                   |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Vercel                             | Deployment failures, and Domains: configuration and renewals                                              | push and email; Hobby has no usage-limit notification |
| GitHub                             | failed workflow runs only                                                                                 | email, and GitHub Mobile push                         |
| Atlas, project `conventioner-prod` | Data Size above 4 GB (the Flex cluster's cap is 5 GB), and connections above 80% of the configured limit  | email                                                 |
| Atlas, the organization            | "Credit card is about to expire"                                                                          | email                                                 |
| Sentry, both projects              | a new issue: an error of a kind not seen before (not yet set up: [Setting up Sentry](#setting-up-sentry)) | email                                                 |

### Setting up Sentry

Daniel's steps, once; until they are done the code sends nothing, and nothing breaks.

1. Create the Sentry organization on the free Developer plan, in the **US** region: the front end's policy allows `https://*.ingest.us.sentry.io` alone.
2. Create two projects: a **Python** one for the back end and a **Browser JavaScript** one for the front end.
3. In each project's Settings, Security and Privacy, tick **Prevent Storing of IP Addresses**.
4. Keep each project's default alert on a new issue, by email to Daniel.
5. Set each project's DSN (Settings, Client Keys) as a **Production** variable: `SENTRY_DSN` on the back-end Vercel project, `VITE_SENTRY_DSN` on the front-end one ([optional: error tracking](RELEASING.md#optional-error-tracking)).
6. Redeploy: GitHub, Actions, **Deploy**, Run workflow, from `main`.

A back-end DSN Sentry cannot read leaves the back end booting with tracking off, and its log says `SENTRY_DSN is not a DSN Sentry can read`.
A front-end DSN that is not one, or on a region's host the policy does not allow, fails the front end's build instead, naming `VITE_SENTRY_DSN`.
A local stack and the test suite set no DSN, so neither sends anything to these projects.

## The host's limits

Vercel's functions hold every request to limits of their own ([Vercel's function limits](https://vercel.com/docs/functions/limitations)), whatever the back end allows:

- A request body over 4.5 MB is refused 413 `FUNCTION_PAYLOAD_TOO_LARGE` before Flask sees it, so the answer carries none of the back end's CORS headers, and the browser hides it from the app, which reads it as a failed connection.
- A response body over 4.5 MB fails too, unless it is streamed.
- An invocation is stopped at 300 seconds, the Hobby plan's default and maximum, and answers 504 `FUNCTION_INVOCATION_TIMEOUT`.

What the product holds under them:

- The back end's own `MAX_CONTENT_LENGTH` is the host's 4.5 MB, read as 4,500,000 bytes, the lower of its two readings ([`back-end/host_limits.py`](../back-end/host_limits.py)), so a local stack refuses what production refuses; a larger body is answered 413 "This was larger than the 4.5 MB one request can carry." ([an exception never reaches a client](implementation/conventions/an-exception-never-reaches-a-client.md#the-handlers)).
- The app's API client refuses any request body over 4.5 MB before it is sent, "This was larger than the 4.5 MB one request can carry.", so the host's own 413 is never met ([what the organizer reads](implementation/conventions/an-exception-never-reaches-a-client.md#what-the-organizer-reads)).
- A floorplan upload's file is held to 4 MB (`floorplan_limits.MAX_UPLOAD_BYTES`), refused 413 by the upload route itself ([the layout](implementation/modules/floorplan-placement.md)).
- A responses file for the import or the start from a CSV is held to 4 MB as the request carries it, its JSON escapes counted, and refused in the browser before it is sent ([the CSV import](implementation/modules/csv-import.md), [starting from a Google Form](business/flows/starting-from-a-google-form.md)).

What it does not hold: the applications list is read whole, so its response passes 4.5 MB somewhere between about 1,800 and 3,000 applications, by how long their answers are, and from then on every read of the list fails, stopping the review (T244 Q33).
It held at 359 applications in that run; paging the list on the server is the structural work that would move the wall.

## Incidents

| Symptom                                                                                              | Likely cause                                                                                                                                                                                                                  | What to do                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Every API call answers 500 `FUNCTION_INVOCATION_FAILED`                                              | The back end refused to boot                                                                                                                                                                                                  | Read the back end's log: it names every missing or refused variable, or an unreachable database, or a missing migration marker. Fix the variable or the database, then redeploy (Deploy, Run workflow).                                                                                                                                                                                                                                                                                                |
| #coordinator says "Production down" for `api-health`                                                 | The back end refused to boot, or its database does not answer                                                                                                                                                                 | `curl -i https://api.conventioner.io/healthz`: a 500 `FUNCTION_INVOCATION_FAILED` is a refused boot (the first row); a 503 whose `status` is `unavailable` is the database, so read Atlas's status and the cluster's Metrics and connections; anything else the post names (no answer, a redirect, a TLS or DNS error) is the domain or Vercel, so read the back-end project's Domains and Deployments in Vercel, and Vercel's status page. Read the back end's Logs within the hour Hobby keeps them. |
| #coordinator says "Production down" for `markets-page`                                               | The front end's domain or its current build                                                                                                                                                                                   | `curl -i https://conventioner.io/markets`; then the front-end project's Deployments and Domains in Vercel.                                                                                                                                                                                                                                                                                                                                                                                             |
| Deploy fails at "Test passed on main at this commit"                                                 | Test is still running on that commit, failed, or never ran on `main`                                                                                                                                                          | Nothing was built. Wait for Test, or fix it on `dev` and promote again, then run Deploy again ([when a deploy refuses or times out](RELEASING.md#when-a-deploy-refuses-or-times-out)).                                                                                                                                                                                                                                                                                                                 |
| Deploy fails at "api.conventioner.io serves this commit" or "conventioner.io serves this commit"     | The domain still serves the build before, or does not answer, after the promotion; or it serves the commit and a check failed ("sends no ...", "serves no app at /markets")                                                   | Still the build before: the error names the commit it still serves; `vercel inspect <domain>` shows the deployment it points at; `vercel promote` the staged one, and look again with `curl`. A check failed: the build is live without it, so roll back each promoted project ([when a deploy refuses or times out](RELEASING.md#when-a-deploy-refuses-or-times-out)).                                                                                                                                |
| A deploy broke something                                                                             |                                                                                                                                                                                                                               | Roll back each affected project in Vercel (Deployments, Instant Rollback), then revert on `dev` and promote the revert; the next Deploy run promotes its build by itself. See [RELEASING.md](RELEASING.md#rolling-back).                                                                                                                                                                                                                                                                               |
| Organizers cannot sign up: "Confirm you're a person, then try again." (403)                          | The widget's site key and secret are from different widgets, or `conventioner.io` is not on the widget's hostname list                                                                                                        | Check both keys in Cloudflare's Turnstile dashboard; a changed site key needs a front-end rebuild. Meanwhile, make the account by hand.                                                                                                                                                                                                                                                                                                                                                                |
| The back end logs "The human check could not be reached (...); let through under the sign-in limits" | The back end could not reach Cloudflare's siteverify: the kind in brackets says how (a timeout, a connection error, an HTTP 5xx, a body that is not JSON, or Cloudflare's `internal-error`)                                   | Nothing to do while it lasts: requests go on under the sign-in limits. Check [Cloudflare's status](https://www.cloudflarestatus.com/) if it persists.                                                                                                                                                                                                                                                                                                                                                  |
| No verification, reset or sign-in email arrives                                                      | Resend refused or the domain lost verification                                                                                                                                                                                | Resend dashboard, Emails and Domains. Meanwhile, `create_account.py verify` the account.                                                                                                                                                                                                                                                                                                                                                                                                               |
| The browser reports a CORS error                                                                     | The page's origin is not in `CORS_ALLOWED_ORIGINS`                                                                                                                                                                            | It must be exactly `https://conventioner.io`, no trailing slash; a new front-end domain must be added.                                                                                                                                                                                                                                                                                                                                                                                                 |
| A write answers 403 `Request origin not allowed`                                                     | The page's origin is not in `CORS_ALLOWED_ORIGINS`, which also decides which origins a browser's write is taken from ([where a write comes from](implementation/conventions/security-invariants.md#where-a-write-comes-from)) | The same fix as the CORS error: list the page's origin exactly. This refusal names only a write; CORS still blocks that page's reads, so one listed origin fixes both.                                                                                                                                                                                                                                                                                                                                 |
| The Deploy workflow fails at "Refuse to run half-configured" or "Stage the back end"                 | A GitHub variable is missing, or `VERCEL_TOKEN` expired                                                                                                                                                                       | Set it again (see [Configuration](#configuration-and-secrets)) and re-run.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Vendors cannot check in                                                                              | "Vendors check themselves in and out" is off, as it is at every market until turned on; or the market is not published (`market_days`), they signed in with another address, or the poster is of an old door code             | A vendor checks in on their vendor page, signed in with the address they applied with (a Google Form market: the one its form response gave), with the live door code, once an editor has turned the switch on, on Attendance's "Door code" screen; an editor can check them in, and out, from Attendance.                                                                                                                                                                                             |
