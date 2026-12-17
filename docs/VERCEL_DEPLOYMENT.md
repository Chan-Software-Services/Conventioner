---
layer: implementation
kind: runbook
describes:
  - back-end/vercel.json
  - front-end/vercel.json
---

# Building Production on Vercel

How production is put together, in the order it has to be done, for rebuilding it from nothing or moving it.
Day-to-day running (accounts, the database, logs, incidents) is [OPERATIONS.md](OPERATIONS.md); shipping a change is [RELEASING.md](RELEASING.md).

Production today: the front end at `https://conventioner.io` and the back end at `https://api.conventioner.io`, two Vercel projects in the team `chanjdaniels-projects`, on a MongoDB Atlas Flex cluster. [OPERATIONS.md](OPERATIONS.md#what-runs-where) has every name and id.

## 1. The database (MongoDB Atlas)

MongoDB Atlas is not in Vercel's Marketplace; it is set up in Atlas directly.

1. Create a project and a cluster. Production is a **Flex** cluster (daily snapshots, the last 8 kept) on AWS us-east-1, beside Vercel's default function region (`iad1`); a free M0 has no backups.
2. **Database Access**: a database user with a generated password. The app needs only `readWrite` on the database `conventioner`.
3. **Network Access**: `0.0.0.0/0`. Vercel's functions have no fixed addresses, so the user's password is the protection.
4. **Connect, Drivers, Python**: copy the `mongodb+srv://` string and put the password in it. The database name in it does not matter; the app always uses `conventioner`.
5. Start the database once, from `back-end/`, with the URI on the command line (never in `back-end/.env`):
   ```bash
   MONGODB_URI='<URI>' .venv/bin/python init_database.py
   ```
   It creates the collections and indexes and records the markers the back end refuses to boot without; it ends with "Successfully initialized".

## 2. Email and the human check

- **Resend**: add and verify the sending domain (`conventioner.io`, DNS records at the registrar), create an API key, and choose the sender (`registration@conventioner.io`). Resend's shared `onboarding@resend.dev` sender only delivers to the Resend account's own address, so it cannot verify anyone else.
- **Cloudflare Turnstile**: one widget in Managed mode, with the front end's hostname (`conventioner.io`) on its list. Its **site key** goes to the front end and its **secret** to the back end; keys from two widgets fail exactly as missing ones do, and Cloudflare's published test keys are refused on both sides.
- **TypeSafe** (optional): an API key from its console.

## 3. The two Vercel projects

Both import this repository from GitHub, each with its own root directory:

|                    | Front end                                                                                                                                                                                                                                     | Back end                                                                                                                                                                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Root directory     | `front-end`                                                                                                                                                                                                                                   | `back-end`                                                                                                                                                                                                                               |
| Framework preset   | Vite (build `npm run build`, output `dist`)                                                                                                                                                                                                   | Python (install `pip install -r requirements.txt`)                                                                                                                                                                                       |
| Runtime            | Node 24.x (build only), from `front-end/package.json`'s `engines`                                                                                                                                                                             | Python 3.12, from `back-end/.python-version`                                                                                                                                                                                             |
| Config in the repo | [`front-end/vercel.json`](../front-end/vercel.json): every path that is not a file serves `index.html`, so deep links work, and every path carries the [security headers](implementation/conventions/security-invariants.md#security-headers) | [`back-end/vercel.json`](../back-end/vercel.json): Fluid compute on, so a request may run for 300 seconds, the Hobby plan's default and maximum, which a ["Give roles" run](implementation/modules/discord.md#giving-the-role) relies on |
| Custom domain      | `conventioner.io`                                                                                                                                                                                                                             | `api.conventioner.io`                                                                                                                                                                                                                    |

The back end's Functions settings keep the Default Max Duration at its 300 seconds: `back-end/vercel.json` sets no `maxDuration`, so a lower default there would end a "Give roles" run, which asks Discord for up to 50 seconds, before it writes what it did.

Both `vercel.json` files set `git.deploymentEnabled: false`: Vercel's Git integration builds no branch, so no push, merge or PR creates a deployment, preview or production, and production moves only when the Deploy workflow is started by hand (see [RELEASING.md](RELEASING.md#how-a-release-happens)).
Each project's Ignored Build Step used to cancel the builds of other branches instead, but a cancelled build still counts against the Hobby plan's daily deployment quota; with Git builds off, that setting is never reached and can be left empty.
If Vercel still creates deployments from Git, disconnect the project's Git repository (Settings, Git) rather than turning the setting back on.

`back-end/requirements.txt` must install on Vercel's build image, Amazon Linux 2023 (glibc 2.34): a package that ships only newer wheels fails the whole build.
That is why the floorplan solver `pyckingsolver` lives in `requirements-floorplan-solver.txt`, installed by Docker, CI and local setups but not by Vercel; production's Auto-Place uses its grid fallback.
`requirements.txt` is a lock with hashes, compiled from `requirements.in` by `scripts/lock-backend-requirements.sh`, so every build installs the same packages ([Python dependencies are locked](TECH_STACK.md#python-dependencies-are-locked)).

## 4. Environment variables

Set on each project's **Production** environment (Settings, Environment Variables); [OPERATIONS.md](OPERATIONS.md#configuration-and-secrets) lists every one with its value or source.
The back end needs `MONGODB_URI`, `SECRET_KEY`, `SESSION_TYPE=null`, `CORS_ALLOWED_ORIGINS`, `TRUSTED_PROXY_HOPS=1`, `FRONTEND_URL`, `FROM_EMAIL`, `RESEND_API_KEY` and `TURNSTILE_SECRET_KEY` (and optionally `TYPESAFE_API_KEY`, `SENTRY_DSN`, and `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` and `DISCORD_BOT_TOKEN` together); the front end needs `VITE_FLASK_HOST` and `VITE_TURNSTILE_SITE_KEY` at build time (and optionally `VITE_SENTRY_DSN`, [error tracking](RELEASING.md#optional-error-tracking)).
Nothing reads `FLASK_ENV`, `USE_HTTPS`, `MONGODB_DB` or the separate `MONGODB_HOST`/`MONGODB_USER`/`MONGODB_PASSWORD` variables in production; do not set them.

Each variable [RELEASING.md](./RELEASING.md#pre-deploy-required-production-environment) lists is a **boot-time requirement**: the function refuses to start without it, so a deployment that is missing one serves nothing at all; that table says what each one defends and what an unset value would do.
Never set `ALLOW_INSECURE_LOCAL_DEV`, `DISABLE_CAPTCHA`, `DISABLE_EMAIL`, `DISCORD_FAKE`, `CLIENT_DOCUMENT_FAKE` or `DISABLE_USAGE_LIMITS` on either project: the back end refuses to start with any of them on ([a deployed host refuses local switches](RELEASING.md#a-deployed-host-refuses-local-switches)).
Tick "Enable access to System Environment Variables" in the back-end project's Environment Variables settings, so its runtime sees `VERCEL` and `VERCEL_ENV`; the Deploy workflow refuses a back end that does not.

`TRUSTED_PROXY_HOPS=1` is the right answer on Vercel: a request reaches the function through Vercel's own ingress, so the peer address Flask sees is the ingress, not the caller.
That address is what the sign-in limits count each caller by, and what the human check reports to Cloudflare as Turnstile's `remoteip` - so a function that has not been told about the hop in front of it counts every caller in the world as one.
Do not raise it above the number of proxies you actually own: `X-Forwarded-For` is written by the caller, and a hop you do not own is a hop the caller fills in.

The three secrets above are written as `<...>` on purpose, and pasting one of those brackets in verbatim is refused: **every value this repository has printed where a secret goes is rejected by name**, along with anything shaped like a placeholder (a run of x's, a `your-` prefix).
This guide used to print `RESEND_API_KEY=your-resend-api-key` and `RECAPTCHA_SECRET_KEY=6Lcxxxxx...` as if they were fill-in values, and a placeholder is _truthy_ - so a deployment that copied one passed the boot check with a secret that cannot do its job, and the failure landed later, as a 500 that named nothing.

`SECRET_KEY` must be **generated**, not typed: it refuses the old `TEMP_KEY_CHANGE_IN_PRODUCTION` fallback and every placeholder this repo has published, because each is readable by anyone who can read it.
It also refuses anything under 32 characters.
Setting it for the first time, or rotating it, ends every session signed with the old key - organizers log in again, once.

`SESSION_TYPE=null` is not optional on Vercel, and it is now a boot requirement rather than a default: a serverless function has no filesystem that outlives a request, so the on-disk session store raises at import there.
`null` installs no server-side store at all - Flask signs the session into the cookie, which is the only place a serverless function can keep one.
Nothing keys on `FLASK_ENV` any more - it defaulted to `development` in our own image, so every check that read it was exempting the deployments it existed for, and the old `SESSION_TYPE` default was derived from exactly that. Set the variables above by name instead.

### The front end's site key

`VITE_TURNSTILE_SITE_KEY` is set on the **front end's** Vercel project, not this one, and it is the other half of the back end's `TURNSTILE_SECRET_KEY`: the two must come from the same Turnstile widget.
Vite bakes it into the bundle at build time, so setting it later does nothing until the front end is rebuilt.

A front end deployed without it ships a bundle that renders no human check and sends a placeholder token.
The back end does not wave that through - it has a real secret, and Cloudflare never issued that token - so every sign-up is asked for the check again and **no organizer can sign up**, on a deployment that otherwise looks healthy.
`vite build` refuses to produce such a bundle for exactly that reason, and one carrying a Cloudflare test site key; the refusal names the variable.

## 5. Deploying

1. In GitHub, create the environment `production` and in it the secret `VERCEL_TOKEN` (a Vercel token scoped to the team); add the repository variables `VERCEL_ORG_ID`, `VERCEL_BACKEND_PROJECT_ID` and `VERCEL_FRONTEND_PROJECT_ID`.
2. Run the **Deploy** workflow from `main` (Actions, Deploy, Run workflow, or `gh workflow run deploy.yml --ref main`); it is the only way production moves (see [RELEASING.md](RELEASING.md#how-a-release-happens)).
   It refuses a commit whose Test run on `main` has not passed, builds both projects as production deployments that take no domain and proves each on its own address, then promotes the back end, waits until `api.conventioner.io` serves the new commit, promotes the front end and waits for `conventioner.io`, checking that the back end sees it is deployed with its hatch off, each domain's security headers and the front end's deep link.
3. The deploy promotes each build itself, so a project left in Vercel's rolled-back state is put back on the new build by the run; when a run refuses or a domain does not move, [when a deploy refuses or times out](RELEASING.md#when-a-deploy-refuses-or-times-out) says what to do.

## Troubleshooting a back end that will not boot

- **Import Errors**: Ensure every dependency is in `requirements.in`, then re-run `scripts/lock-backend-requirements.sh`
- **MongoDB Connection Issues**: Check your MongoDB Atlas network access settings
- **Session Issues**: Verify `SESSION_TYPE=null` is set for Vercel. There is no default - the function refuses to boot without it - and `filesystem` is a store a serverless function does not keep between requests.
- **CORS Issues**: Ensure `CORS_ALLOWED_ORIGINS` lists your frontend's origin exactly as the browser sends it (`https://conventioner.io` - scheme and host, no trailing slash, no path). A preview deployment served from a different domain is a different origin and has to be listed too. `FRONTEND_URL` is used for the links in outgoing mail and for Discord's OAuth2 redirect (`FRONTEND_URL` + `/discord/connected`), and has no say in CORS.
- **"Refusing to start: N of the things this app's public surface rests on are not as a deployment needs them"**: one or more of the [boot requirements](./RELEASING.md#pre-deploy-required-production-environment) is unset or unusable, or a local switch is on. The log names every one of them, and each names what it defends, delivers or stores. Set them and redeploy; do not work around it by setting `ALLOW_INSECURE_LOCAL_DEV`, which turns all of that off. See [RELEASING.md](./RELEASING.md#pre-deploy-required-production-environment).
- **"This process runs on a deployed host (`VERCEL` is set, and only the platform sets it), and ... on"**: `ALLOW_INSECURE_LOCAL_DEV`, `DISABLE_CAPTCHA`, `DISABLE_EMAIL`, `DISCORD_FAKE`, `CLIENT_DOCUMENT_FAKE` or `DISABLE_USAGE_LIMITS` is on in the back-end project's environment, or a `back-end/.env` was deployed. Remove each one it names and redeploy ([RELEASING.md](./RELEASING.md#a-deployed-host-refuses-local-switches)).
- **"`SECRET_KEY` is set to a value this repository has published"**: the key you set is one of the placeholders or fallbacks that appear in this repo (or its history), so it is readable by anyone who can read the repo. Generate a real one with `python -c 'import secrets; print(secrets.token_urlsafe(48))'`. This ends every session signed with the old key, so organizers log in again once - that is the cost of the key not being public.
- **"`TURNSTILE_SECRET_KEY` / `RESEND_API_KEY` is set to a placeholder this repository has printed"**: the value you set is one of the example strings from an env template or an older version of this guide (`re_xxxxx...`, `your-...`), or one of Cloudflare's published Turnstile test secrets (`1x0000...AA` and its kin), not a secret an issuer ever gave you for this deployment. A test secret passes or fails every token, and Resend rejects a placeholder, so the human check would hold nothing back or refuse every sign-up and no verification mail would ever be delivered - a check that passed on a value nothing works with is the failure this refusal exists to move to boot time. Set the real key from the linked console, or, if this is a local machine, clear the variable and set `ALLOW_INSECURE_LOCAL_DEV=true` with `DISABLE_CAPTCHA=true` / `DISABLE_EMAIL=true`.
- **"The market-document migration has not been applied to this database"**: the function is refusing to boot because it cannot confirm the migration (see step 5 above). Run `migrations/migrate_market_keys.py` against the Atlas database and redeploy. The same error appears when the marker simply cannot be read - an unknown migration state is treated as unmigrated - so check network access too.
