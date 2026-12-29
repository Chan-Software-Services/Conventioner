---
layer: implementation
kind: convention
describes:
  - .githooks/
  - back-end/api/applicant_auth.py#_send_code_email
  - back-end/app.py#RefusingLoginManager
  - back-end/app.py#browser_identifier
  - back-end/app.py#check_public_endpoint_defenses
  - back-end/app.py#configure_public_endpoint_defenses
  - back-end/app.py#hold_a_restored_session_to_its_browser
  - back-end/connected_apps/client_documents.py
  - back-end/organization_look.py
  - back-end/organizer_sessions.py
  - back-end/tests/test_a_changed_network_keeps_the_session.py
  - back-end/tests/test_every_route_asks.py
  - back-end/tests/test_public_endpoint_defenses.py
  - back-end/tests/test_security_headers.py
  - back-end/tests/test_the_code_mail_carries_only_words.py
  - back-end/tests/test_the_remember_cookie.py
  - back-end/tests/test_the_request_origin_check.py
  - back-end/utils/captcha.py
  - back-end/utils/cors.py
  - back-end/utils/deployment.py
  - back-end/utils/email.py
  - back-end/utils/env_file.py
  - back-end/utils/proxy.py
  - back-end/utils/request_origin.py
  - back-end/utils/security_headers.py
  - back-end/utils/session_storage.py
  - docker-compose.yml
  - front-end/src/__tests__/securityHeaders.test.ts
  - front-end/src/utils/captcha.ts
  - front-end/vercel.json
  - front-end/vite.config.ts#assertHumanCheckSiteKey
  - front-end/vite.config.ts#assertNoLocalHatchOnVercel
  - front-end/vite.config.ts#deployedHeaders
  - scripts/real_data_check.py
  - scripts/real_data_terms.txt
sources:
  - E38/F14/S01
---

# Security invariants

**A security control never keys on a variable whose default is the insecure value.**
That is the root cause of the two holes the boot check closed: `SECRET_KEY` fell back to a committed literal, and the CORS policy was gated on `FLASK_ENV`, whose default (`development`) ran the permissive branch on every deployment.
The secure state is the one a forgetful operator gets; anything less secure has to be asked for, by name.

## The boot check

The back end refuses to boot without its boot requirements, the variables its public surface rests on, all checked by [`check_public_endpoint_defenses()`](../../../back-end/app.py) and named together in one refusal, so an operator does not meet them one redeploy at a time.
They are listed in one place, the deployment's checklist in [RELEASING.md](../../RELEASING.md#pre-deploy-required-production-environment): each variable, the module that reads it, what it is, and what an unset one would do.
The refusal names `docs/RELEASING.md`, so an operator who meets it can find what it wants.
Outside the hatch, a `FRONTEND_URL` that is not an https origin or a `FROM_EMAIL` that is not an address is refused with the value it holds, and Resend's shared sender is refused by name, so the operator is not sent looking for a missing variable.
**Keep that table in step with the check**, because a deploy doc that is wrong is worse than one that is missing: it will be trusted.

**The check is a check.**
`check_public_endpoint_defenses()` reads configuration and returns what it found; [`configure_public_endpoint_defenses()`](../../../back-end/app.py) is the only thing that touches the app, installing the key, the CORS policy, the request-origin check, the proxy fix and the session store, in that order.
Keep them apart: flask-cors installs an `after_request` handler per call, so a check with side effects stacked one onto the live app every time anything asked it a question.

**A boot requirement defends something the product serves.**
A requirement with nothing behind it teaches operators to work around the check.
`TRUSTED_PROXY_HOPS` ([`utils/proxy.py`](../../../back-end/utils/proxy.py)) is required because `request.remote_addr` is the address the applicant's and the organizer's sign-in limits count each caller by, and the one the human check hands Cloudflare as Turnstile's `remoteip` ([`utils/captcha.py`](../../../back-end/utils/captcha.py)).
The sign-in limits count each caller by the same address (`sign_in_limits.caller()`, [a vendor signs in before applying](../../business/rules/a-vendor-signs-in-before-applying.md#sign-in-is-bounded)), so a wrong hop count would put every applicant, and every organizer, behind one caller's limit.
Only the hops the deployment owns are read off `X-Forwarded-For`: the caller writes that header, and a trusted proxy appends the address it saw on the right, so one trusted hop reads exactly that one, however many addresses the caller put to its left.
Outside an opted-in local development process, an unset value is refused rather than guessed, since zero behind a proxy counts every caller as the ingress, and one with nothing in front keys the count on a header the caller writes.
With zero hops nothing is wrapped in `ProxyFix`, so no forwarded header is read where no proxy is entitled to have set one.
Make a requirement follow its caller, not the module it was first written for.

**`SITE_ADMIN_EMAILS` is optional, but a bad entry stops the boot.**
Unset or empty it names no site admin, so every `/site-admin/` route refuses everyone; an entry that is not an address refuses the boot, naming its position and never its text, since a typo that silently named nobody would leave the approval of organizations with no one able to do it ([organization approval](../modules/organization-approval.md#the-site-admin), [the deploy checklist](../../RELEASING.md)).

`docker-compose.yml` defaults `SITE_ADMIN_EMAILS` to `e2e@example.com`, the E2E fixture organizer, so a local stack's seed organization and every one that account makes is approved; that default is a local stack's only, and no deployment's value is read from the compose file ([the site admin on a stack](../../TESTING.md#the-site-admin-and-approved-organizations)).

**The human check is one function, and it lets a request through only when Cloudflare cannot answer.**
`captcha_passes(token, action)` ([`utils/captcha.py`](../../../back-end/utils/captcha.py)) posts the token to Turnstile's siteverify with `TURNSTILE_SECRET_KEY` and passes only on `success` with the action the route asks (`sign-up`, `sign-in` or `vendor-sign-in`), so a token made on one form is refused on another.
A route answers a failed check with `human_check_needed(key)`: one 403, `{"<key>": "Confirm you're a person, then try again.", "captcha": "required"}`, for an absent token, a refused one and a mismatched action alike.
When Cloudflare cannot be reached (a connection or a read past 3 seconds, `SITEVERIFY_TIMEOUT_SECONDS`, a connection error, a 5xx, a body that is not JSON, or its own `internal-error`) the request is let through under the sign-in limits, and one warning names the kind of outage, never the token, the address or Cloudflare's words.
A token longer than the 2048 characters Cloudflare issues is no Turnstile token: it is refused and never sent, so only a check that was sent can be let through ([`test_captcha.py`](../../../back-end/tests/test_captcha.py)).
A process with no usable secret that is not a local development one refuses every token, which only an entrypoint that skipped the boot check reaches.
A request with no token is refused everywhere, the local stack included, so a screen that forgets the token fails in E2E rather than in production.
A request to Cloudflare that does not complete is logged by its exception's type alone, since a `requests` error's message can quote what it was sent, and the missing secret's log writes the variable's name into its words rather than passing it as an argument, since CodeQL reads an argument named for a secret as the secret itself.
Cloudflare's published test secrets (`1x0000...AA` and its kin, which pass or fail every token) are refused at boot, hatch or not, by a shape in [`configured_secret`](../../../back-end/utils/configured_secret.py).
The converse holds too: a value that turns on a feature and defends nothing is optional, read through `configured_secret` when asked for, and never a boot requirement: `TYPESAFE_API_KEY`, and the three Discord values, without which the Discord card says Discord is not set up ([the Discord connection](../modules/discord.md)), and `API_URL`, without which connected apps are off, and which when set must be an `https://` origin with no path, refused at boot otherwise ([connected apps](../modules/connected-apps.md)).
`SENTRY_DSN` is optional too, though read once at boot, by the error tracker: none means the SDK is never imported, and a DSN Sentry cannot read logs one warning and leaves tracking off rather than stopping the boot ([error tracking](../modules/error-tracking.md), [ADR 0049](../../adr/0049-what-may-be-sent-to-the-error-tracker.md)).

## The one escape hatch

**`ALLOW_INSECURE_LOCAL_DEV` is the only escape hatch for the boot requirements** ([`back-end/utils/deployment.py`](../../../back-end/utils/deployment.py)), and it defaults to off.
Under it a missing value boots: a random signing key for the process's lifetime, loopback origins, sessions on disk, zero hops, no Turnstile secret, no mail key, and links to `http://127.0.0.1:5173` from `onboarding@resend.dev`; each is logged as a defense turned off.
Those loopback origins are a pattern over every port, since each worktree's dev server takes its own, and still an origin list: an attacker's page is not served from the developer's loopback.
The origin list never holds a wildcard, hatch or not: a credentialed wildcard is no control at all, and flask-cors given no list reflects any `Origin` back with credentials allowed.
A `SESSION_TYPE` that is set and is neither `null` nor `filesystem` is refused with or without the hatch, since those are the only two backends this app supports.
`DISABLE_CAPTCHA`, `DISABLE_EMAIL`, `DISCORD_FAKE` and `CLIENT_DOCUMENT_FAKE` are honoured only under the hatch, so a deployment that inherited any of them from a copied env file is not silently unprotected, nor answered by a fake Discord ([a fake Discord](../../TESTING.md#a-fake-discord)) or a fake connected app's document ([connected apps](../modules/connected-apps.md)).
`DISABLE_USAGE_LIMITS` is the one local switch the hatch does not gate: it opens no way into an account, only lifts the quotas and daily caps of [usage limits](../modules/usage-limits.md) for the local stack and the E2E suite, so it is refused on a deployed host and warned of at every boot, and nothing more.
The hatch never excuses a published secret ([ADR 0010](../../adr/0010-no-secret-has-a-fallback.md)).
`docker-compose.yml` and `back-end/.env.example` set it; it must never be set on a deployed environment.

**A deployed host refuses every local switch.**
A back end that sees a variable only the platform sets (`VERCEL`, `VERCEL_ENV`, `VERCEL_REGION` or `AWS_LAMBDA_FUNCTION_NAME`, by `deployed_host()`) refuses to boot with any of `LOCAL_SWITCHES` on: the hatch, `DISABLE_CAPTCHA`, `DISABLE_EMAIL`, `DISCORD_FAKE`, `CLIENT_DOCUMENT_FAKE` and `DISABLE_USAGE_LIMITS`, each read by the one `switch_on()`.
The refusal is listed with every other problem the boot check finds, and is usually the only one a deployment carrying the hatch meets, since the hatch passes every check but the refusal of a published secret.
A platform variable is used only to refuse, never to permit, so its absence turns nothing off; whether it is present is what `/healthz` reports as `deployed`, beside the hatch as `localDev`, and the Deploy workflow refuses a back end that does not answer `true` and `false` ([RELEASING.md](../../RELEASING.md#a-deployed-host-refuses-local-switches)).
Whether Vercel's Python runtime sets `AWS_LAMBDA_FUNCTION_NAME` is unproven: it is a second signal, and the Deploy workflow's `/healthz` check settles whether any is present.
A test fails when the back end's source names a `DISABLE_*` or `*_FAKE` switch that is not in `LOCAL_SWITCHES`, so a new test switch cannot skip the refusal.
It reads every string literal in the source and not only the arguments of `os.getenv`, so a switch whose name is held in a constant first is found too.

**A stack under the hatch listens on `127.0.0.1` only.**
Such a stack has fixed database credentials, mongo-express's `admin` / `admin`, no captcha and a random signing key, so it must not be on the local network: [`docker-compose.yml`](../../../docker-compose.yml) publishes every port on loopback, and so does the worktree overlay for every agent and `nm-test.sh` stack ([the treehouse runbook](../../../scripts/README-treehouse.md)).
Reaching the primary stack from another device takes an override file of one's own ([STARTUP.md](../../STARTUP.md#quick-start-with-docker-recommended)); never widen the committed files.

**`FLASK_ENV` does not exist in this repository**: nothing reads it, and nothing sets it.
It is gone from the Dockerfile, `docker-compose.yml` and the env templates, so the invariant is structural: a variable nobody sets is one nobody can key on.
Do not reintroduce it.
The image used to export `development`, so anything keyed on it read the same on a deployment as on a laptop: that is how the CORS hole survived, and how `SESSION_TYPE` came to default to `filesystem` on serverless hosts that have no disk.

**`SESSION_TYPE=null` installs no session store.**
flask-session has no `null` backend and raises on one; Flask's own interface signs the session into the cookie, the only store a serverless function has.
Do not "fix" a `null` deployment by handing it to `Session(app)`.
`filesystem` is served through cachelib's file cache handed to flask-session directly, since flask-session's own `filesystem` interface is deprecated.
The cache keeps its files readable by their owner only (mode `0o600`).
It is that cache with its eviction taken out: cachelib deletes the files that expire soonest once the folder holds more than 500, live sign-ins among them, so a sign-in could end because others signed in ([`test_session_storage.py`](../../../back-end/tests/test_session_storage.py) holds a session through 650 later sign-ins).
A session on disk ends when it expires, or its browser signs out or signs in again, never because another browser signed in.
What bounds the folder is one sweep of expired files, the store's own: at most once a minute, and only above 500 files.

## Secrets are read when they are asked for

**Every secret is read from the environment on each call, never captured at import.**
`signing_secret()`, `verifiable_secret()` and `sendable_key()` call `os.getenv` per call, so the boot check is a function of the environment rather than of the import order that produced it, and `resend.api_key` is set on the way into each send (`ready_mailer()`).
Two of them once read their key into a module global, and that cost three bugs: a `.env` loaded afterwards was one nobody saw, `monkeypatch.delenv` on those variables was a silent no-op, and every test had to know which module attribute to patch, so a test that "cleared the secret" cleared nothing.
Do not reintroduce a module-level `os.getenv` for a secret.

**`back-end/.env` is read by [`utils/env_file.py`](../../../back-end/utils/env_file.py), called before anything else in `app.py`**, before the imports below it build their Mongo clients.
Its path is anchored to that module's own file, not to the working directory, so `flask run` from `back-end/` and an import of `app` from anywhere read the same file.
Nothing loaded that file until the boot check existed, and a developer who followed [STARTUP.md](../../STARTUP.md) met a refusal naming the variable they had just set.
The real environment wins (`override=False`): the Docker stack bind-mounts `back-end/` into the container, so a stray `.env` must never hand a process an escape hatch or a signing key it did not choose.
**The test suite reads no `.env` at all**: [`back-end/tests/conftest.py`](../../../back-end/tests/conftest.py) points `utils.env_file.ENV_FILE` at a path that does not exist, because a suite whose result depends on an untracked file is green in CI and red on the laptop of anyone whose `.env` still carries what an old template printed.
The redirect works because `utils/env_file.py` reads `ENV_FILE` on each call, never as a default argument.
A missing `.env` is not an error: a deployment and the Docker stack configure the process directly.

**Every env template ships blanks, and boots as it stands.**
A placeholder that is truthy is worse than a blank, because a check that asks only whether a variable is set takes it for a configured secret.
[`back-end/.env.example`](../../../back-end/.env.example) sets the hatch with `DISABLE_CAPTCHA` and `DISABLE_EMAIL`, and `test_the_local_development_template_boots_as_it_stands` ([`test_public_endpoint_defenses.py`](../../../back-end/tests/test_public_endpoint_defenses.py)) runs it through the real boot check, so an edit that pins an origin or reinstates a placeholder fails there rather than on a laptop.

## A client document is fetched with care

A connected app names itself by the address of its own document, and the request that carries the address is public, so any visitor can make this server fetch any address: a request forgery aimed at the network the back end sits in, and a worker held by a slow answer.
`read` in [`client_documents.py`](../../../back-end/connected_apps/client_documents.py) ([connected apps](../modules/connected-apps.md)) is the only code that fetches one, and every rule is a test in [`test_a_client_document_is_fetched_with_care.py`](../../../back-end/tests/test_a_client_document_is_fetched_with_care.py), the network faked at the socket:

- **The id is shaped before anything is resolved**: a string of at most 512 printable ASCII characters, `https://`, a host that is a name or an IP literal, no user info, no fragment, no backslash, no port but 443, and a path that is more than `/`.
- **The host is resolved once and every address it gives must be public.**
  Loopback, private, link-local, multicast, unspecified, reserved, carrier-grade (`100.64.0.0/10`) and site-local addresses are refused, and so is an IPv4-mapped, 6to4 or NAT64 address that embeds one; a name that gives one public and one private address is refused whole.
- **The connection is made to the address that was vetted**, with the host name only for the certificate check and SNI and for `Host`, so a second resolution cannot swap what was vetted.
  It is a TLS connection of at least version 1.2, so a client host that offers only an older one is refused.
- **No redirect is followed, and only a 200 of a JSON type with no content encoding is read**, of at most 64 KiB.
- **The whole fetch has 5 seconds**, the resolution of the host included, and every step is given what is left of them, so a host that drips bytes or a name server that stalls cannot hold a worker.
  The resolver takes no timeout, so it runs on a daemon thread the request waits for only that long; the thread ends when the resolver does.
  The TLS handshake is bounded per operation, which is a residual.
- **The document is validated down to what a consent screen shows**: its `client_id` is the address it was fetched from, a name of 1 to 100 characters with the control and format characters dropped, 1 to 20 redirect addresses that are `https://` or loopback `http://`, no client secret method but `none`, and `authorization_code` among its grant types.
  A refusal names the rule's kind, never the document's words, and is not cached.
- **`CLIENT_DOCUMENT_FAKE` replaces the fetch only under the hatch**, and a deployed host refuses it ([the one escape hatch](#the-one-escape-hatch)).

## A logo is never served as uploaded

**The app stores its own drawing of an organization's logo, never the file that was sent** ([ADR 0059](../../adr/0059-an-uploaded-logo-is-stored-as-our-own-png.md)), since strangers can download it.
[`organization_look.py`](../../../back-end/organization_look.py) reads it, and [the look](../data/organization-document.md#the-look) says what it takes and refuses.

- **Who may is asked before the file is read**, and a request longer than a logo and its form is refused by its length.
- **The kind is read from the first bytes**, never from the name or the declared type, and only the PNG, JPEG and WebP decoders are opened.
- **The size in pixels is read from the header and held to the limit before the picture is decoded.**
- **What is stored and served is a new PNG of its pixels**: no text chunk, profile, EXIF field or trailing byte of the upload, so a file that is also something else does not survive.
- **A stranger reads it only through a market's address**, behind the vendor page's own gate, never by the picture's id ([a market serves it](../data/organization-document.md#a-market-serves-it)).

## A connected app's tool signs in only in process

The connector's tools act as an organizer, with the organizer's own rights, and no request from the network can sign anyone in as one ([the connector](../modules/the-connector.md), [ADR 0054](../../adr/0054-a-connected-apps-tool-is-the-apps-own-request-made-in-process.md)).

- **The bearer is the app's, and a tool call is its only use.**
  `/mcp` reads it with `store.check`, which refuses a token that is unknown, expired, revoked or held by an account whose login id has changed, then refuses one made for another resource, and a bearer is no sign-in on any other route.
- **The sign-in is a WSGI environ key, `conventioner.connected_app`**, which a header cannot set (a header arrives as `HTTP_*`), put there only by `in_process.Asker` in the same process.
  `a_request_loader` honours it only for a `(method, rule)` pair of a row of the tool table, so a route no tool asks answers 401 whatever the environ holds.
- **The request carries no cookie and no `Origin`, and the answer's cookies are dropped**, so a tool's request makes no browser sign-in and the request-origin check is never asked to pass one.
- **A write tool needs `markets:write`**, challenged with a 403 `insufficient_scope` before the SDK is reached and refused again inside the tool before its request is made, and each call is counted against its connection's limit.
- A request is bounded by the account's own rights, since it is the app's own route that answers it; a tool never calls a service.

## The front end's half

**`VITE_TURNSTILE_SITE_KEY` is the other half of `TURNSTILE_SECRET_KEY`, and a build-time requirement.**
A bundle with no site key renders no human check and sends a placeholder token ([`front-end/src/utils/captcha.ts`](../../../front-end/src/utils/captcha.ts)), which a back end with a real secret checks with Cloudflare, who never issued it, so every sign-up and every vendor code request is asked for the check again on a deployment that looks healthy.
So `vite build` refuses a bundle without it, and one carrying a Cloudflare test site key (a digit, `x`, twenty zeros and two letters, the shape the back end refuses for a secret), which passes, fails or always asks every person ([`assertHumanCheckSiteKey`](../../../front-end/vite.config.ts)).
The escape hatch is the one of the same name, `VITE_ALLOW_INSECURE_LOCAL_DEV`, under which the bundle warns and builds with no key, sending the placeholder, or with a test key, whose token only a local development back end accepts.
A keyless bundle built without the hatch throws rather than sending it.
**A Vercel build refuses the hatch outright** ([`assertNoLocalHatchOnVercel`](../../../front-end/vite.config.ts)): when Vercel's `VERCEL` is set non-blank in the build's process environment and `VITE_ALLOW_INSECURE_LOCAL_DEV` is `true`, `vite build` fails, whatever else is set, since the hatch also lets a bundle build with no API address ([`docs/RELEASING.md`](../../RELEASING.md#the-front-end-has-two-requirements-the-back-ends-address-and-the-other-half-of-the-human-checks-pair)).
`VERCEL` is read from the process, not through `loadEnv`, so no `.env` file can set it; the dev server never checks it.
Vercel sets it in a build only while the project's "Enable access to System Environment Variables" setting is ticked, as the back end's [deployed-host signals](#the-one-escape-hatch) need at runtime, so the front end's refusal is armed only with that box ticked on the front-end project.
A defense on only one side of the wire is not one.
Vite's `loadEnv` reads `front-end/.env` and never `.env.example`, so `cp .env.example .env` is a step in `front-end/` too; [STARTUP.md](../../STARTUP.md) names both copies.

## Real data never leaves the PC

**A real export never becomes test data in any form**: the Google Form corpus is generated by [`synthetic_form_exports.py`](../../../back-end/tests/fixtures/synthetic_form_exports.py), whose people, addresses and links are invented and pass the check, and it changes only through the generator ([the corpus README](../../../back-end/tests/test_data/README.md)).
Conventioner's repository is public, so a branch is published the moment it is pushed: a check on GitHub can stop a merge, never the exposure, and taking applicants' details back out once took a rewrite of the whole history.
So the check runs on the PC, before anything leaves it, and CI is only the backstop.

| Where                                                   | What it reads                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`.githooks/pre-commit`](../../../.githooks/pre-commit) | the staged lines, so an ignored export added with `git add -f`, or its rows pasted next to a tracked file, is refused                                                                                                                                                         |
| [`.githooks/pre-push`](../../../.githooks/pre-push)     | each commit the push sends that no remote-tracking branch already has, its lines and its message: the second net, for a commit made with the hooks skipped                                                                                                                    |
| the gate's [`nm-test.sh`](../../../scripts/nm-test.sh)  | each commit since `origin/dev`, then every file of the tree at `HEAD`, since the gate pushes the branch: the gate's test step runs it with `--real-data-only`, these checks and no suite                                                                                      |
| the real-data steps of CI's `real-data-and-workflows`   | the pull request's commits, then every file of the merge it checks out, plus gitleaks for secrets, which also reads each push to `main` and each push to `dev` that runs the whole suite; a branch-protection setting can make it block a merge, and it is not the protection |

**The gate's own commits are CI's to check.**
Its document, lint and CI-fix steps commit after its test step has run `nm-test.sh`, and the gate pushes them from its own repository under `~/.no-mistakes/`, where `core.hooksPath` is not set, so neither the hooks nor `nm-test.sh` read them: the real-data steps of CI's `real-data-and-workflows` on the pull request are the only check they get.

All four run one checker, [`scripts/real_data_check.py`](../../../scripts/real_data_check.py).
It fails an added line holding an email address outside the fixture domains (`example.com`, `example.org`, `example.net` and their subdomains, `*.test`, `*.example`, `*.invalid`, `*.localhost`, and the services' own in its `FIXTURE_DOMAINS`: the project's, Resend's test sender, the placeholder MongoDB host and commit trailers'), or a North American phone number written with separators outside the fictional 555-0100 to 555-0199.
It also fails a MongoDB Atlas host whose cluster id is not a placeholder, since that id names the production database: only an `example` id (`cluster0.example.mongodb.net`) or the template's `cluster.mongodb.net` passes, and a document writes the host as `<cluster>.<id>.mongodb.net`, the real one kept in the deployment's environment and 1Password.
No registrable domain is a fixture domain, however unlikely an inbox there seems: `email.com` is free webmail and `ember.ca` is somebody's, so the tests that once used them use `example.com` and `.test` names.
Where `.scratch/examples/` holds real exports (the checkout's own, or the primary checkout's when run from a worktree), it also fails an exact email, phone number or applicant's name from them, however the line punctuates or cases it.
A name counts when it stands in a person's-name column of a row that gives an email, has two to five words and at least five characters, and fewer than three applicants gave it (a first-name and a last-name column count as one name): a name three applicants share identifies nobody.
The exports are read into memory at each run: nothing derived from them is written or printed, and a finding names the file and line with at most a masked hint (`j***@g***.com`, `***-***-**19`), never the value.
The gate and CI have no exports, so there this rule judges shapes only; the exact values are the hooks' work, on the machine that has them.

The checker's constants carry the rules above.
The reserved fixture domains (`example.com`, `example.org`, `example.net`) and top-level names are those RFC 2606 and RFC 6761 reserve for documentation and tests; the fictional numbers are 555-0100 to 555-0199, reserved for fiction in every area code, so the rest of the 555 exchange, which can be assigned, is judged like any other number.
`NOT_A_DOMAIN` keeps asset and source names that read like an address (`logo@2x.png`) from being judged one, and every extension in it must not be a delegated top-level domain, so check IANA's root-zone list before one is added.
`DIGIT_RUN` is any run that may spell a phone number however it is punctuated, and is only compared with the exports' numbers.
`package-lock.json` is unread because it quotes package authors' addresses and hashes, never anyone's details.
A zip is read up to 256 MiB unpacked, far beyond any export and short of what a zip bomb unpacks to.
A file is binary as git reads it, a NUL in its first 8000 bytes (`BINARY_SNIFF`), and the checker decodes git's output line by line, so a file saved in Windows-1252 reads whole beside the UTF-8 ones; its `git log` separates a commit's fields by NUL, which a file holding one would make git read as binary and a message cannot hold.
The checker exits 1 on a finding and 2 when git fails, or on a usage error, which prints its usage, and it uses the standard library only, on Python 3.8 or later.

**No line copies a real form's questions.**
Where `.scratch/examples/` holds real exports, the checker also holds each export's header row in memory: every run of eight consecutive words of a header cell, and every link and social handle a header cell holds.
It fails a line or a commit message holding eight of a question's words in their order, however it cases, spaces or punctuates them (words are taken as the real names are, below), or one of those links or handles: the finding reads `words copied from a real export's questions in .scratch/examples/`, never the words.
A link counts by its host and path, whatever its scheme, `www.`, query or trailing slash; a handle counts written with its `@` or as a link's path (`instagram.com/handle`), not as a bare word.
A link's words are no part of a question's, and seven words of a question pass, as does a long answer in a row: the exact-value rules judge the rows.
The files where the real market may be named, below, may quote its forms too, since the records of real runs report on them.
Like the exact values, this is the hooks' work, and any run's from a checkout on the machine that has the exports: the gate's checkout and CI have none.

**No line names the real market's organization, venue or groups.**
The checker fails a line or a commit message holding a name listed in [`scripts/real_data_terms.txt`](../../../scripts/real_data_terms.txt): the real organization's full name and abbreviation, its market's name, its student society and clubs, its venue's rooms and sections, its social handle, and the distinctive parts of the document links its forms named.
The list is committed, so the gate and CI apply it as the hooks do.
It holds each name's SHA-256, taken of the name's words, as Unicode NFKC lower-cased runs of letters joined by single spaces, and every run of one to six such words of a line is hashed and looked up: a name matches however a line cases, spaces or punctuates it (a handle's dots, a slug's hyphens, a possessive), and never inside a longer word.
Hashing keeps the list from reading as a directory of the real names; it hides nothing from anyone who guesses a short one.
A finding names the file and line, never the name.
The real market may be named only in the root `README.md` (which says whom the product first serves), `CHANGELOG.md`, [`docs/records/`](../../records/README.md) (the records of real usage runs) and the list itself, which may also quote the real forms' questions; a commit message never may.
A generic word of a listed name is not listed alone, so a project id or a time zone that shares one passes.
`python3 scripts/real_data_check.py add-term` lists the names it reads from standard input, one per line, and prints only how many names the list holds; it lists none when a line is empty, already listed or longer than six words.
Run it and type the name at it, never on a command line or in a file, so listing a name never publishes it.
On a commit, a push or a range, only added lines count, and a merge answers only for the lines new to every parent.
`python3 scripts/real_data_check.py tree [REV]` judges every line of every file a revision's tree holds (`HEAD` by default) with every rule, the exemptions above applied, so a name listed after a file was committed is found wherever it still stands; the gate and CI run it after the commits, and a file staged but not committed is the hooks' to judge.
A spreadsheet is read for its text whatever git makes of it, since that is what an export is: an `.xlsx`, `.xlsm` or `.ods` for its cells and shared strings, a `.csv` or `.tsv` in UTF-8, UTF-16 or Windows-1252 with its delimiter found from its first record (a comma, the semicolon a European-locale Excel saves, a tab or a pipe; a `.tsv` is always split on a tab; a tie keeps the comma; Windows-1252 is what legacy Excel saves a CSV in, and read as UTF-8 it would split an accented name in two at the letter it could not read; UTF-16 with or without its BOM is what Excel saves as "Unicode text"), an Excel string being its runs without the phonetic guide some locales add and a workbook's shared strings no cell refers to still text it holds, and each of these inside a `.zip`, which is what Google Forms' "Download responses" saves.
The exports are read the same way, a zipped one included.
A spreadsheet or archive it cannot read (`.xls`, `.xlsb`, `.numbers`, `.et`, `.sxc`, a `.gz`, `.7z`, `.rar`, `.tar` and the like, or a broken workbook or zip) is refused outright, except under `back-end/tests/test_data/` and `back-end/tests/fixtures/`.
It reads no other binary file, and not `package-lock.json`.
When `.scratch/examples/` holds a file it read nothing from, it says so on stderr, by count and kind only (`read nothing from 2 files in .scratch/examples/ (.gz, .pdf)`), since a file's name may be an applicant's: no value of such a file is checked until it is saved in a format the check reads.

**The hooks are installed by `core.hooksPath`**, which [`scripts/treehouse-setup.sh`](../../../scripts/treehouse-setup.sh) sets for every treehouse worktree as its first step, before any that can fail (`th-lease.sh` hands out a slot whose pre-warm failed), and a clone sets once with `git config core.hooksPath .githooks` ([STARTUP.md](../../STARTUP.md#the-git-hooks)).
The setting is the repository's, shared by all its worktrees: a worktree on a branch older than the hooks has no [`.githooks/`](../../../.githooks/) and runs no hook at all.
Each committed hook also runs the hook of its name in the git directory's `hooks/`, so a hook installed there is not skipped.
[`.githooks/commit-msg`](../../../.githooks/commit-msg) is not a real-data check: it refuses a commit message whose `Verified:` trailer names no knowledge-graph node, by `scripts/knowledge_graph.py trailers`, which the gate's lint step runs too; CI's drift step refuses the same trailers ([the trailer](../../README.md#the-checks)).
**Never skip the hooks to get past a finding** (`--no-verify`): replace the value with a fixture one, from the vocabulary in [test data](../testing/test-data.md).
A test that needs a real-looking value composes it (`"user@" + "gmail.com"`) instead of writing it out, or the hooks refuse the test file itself.

## The cookies

**Both cookies a sign-in sets, the session and the remember cookie `__Host-organizer_remember`, are `Secure`, `SameSite=Lax` and `HttpOnly`, and none of it is configurable.**
`Lax` holds because every front end that signs in is on the API's site: `conventioner.io` and `api.conventioner.io` are two hosts of one site, since a site is the scheme and the registrable domain, whatever the subdomain and the port, and the local and E2E stacks are one origin, the front end reaching the API through Vite's `/api` proxy.
So the browser sends both cookies on the app's requests to the API, and from another site only on a top-level `GET` navigation to the API; a front end on another site cannot sign in, since the browser keeps neither cookie from the answers to its requests.
Before the change (T311), Chromium and Firefox were shown, with the front end and the API on two hosts of one site over https, to sign in with and without "Remember me", stay signed in across a reload and a market opened, and sign back in by the remember cookie alone, and to keep neither cookie for the same front end on another site.
Loopback counts as a secure context, so `Secure` leaves local development unaffected.
The settings sit together in [`app.py`](../../../back-end/app.py); `HttpOnly` is Flask-Login's default for the remember cookie and is asserted rather than set.
The remember cookie's `__Host-` prefix holds it to the API's host, as the vendor's is below: a browser takes it, and its deletion, only with `Secure`, `Path=/` and no `Domain`, so no `REMEMBER_COOKIE_DOMAIN` is set, and `RefusingLoginManager._clear_cookie` deletes it with the attributes it was set with, since Flask-Login's own deletion sends no `Secure` and a browser would refuse it.

**A sign-in is kept on the server** ([ADR 0029](../../adr/0029-an-organizers-sign-in-is-kept-on-the-server.md)): the remember cookie and the session (in its cookie, or on disk behind the cookie's random id) carry a random secret, and `organizer_sessions` keeps only its SHA-256, beside the account, its login id and when the sign-in ends, so a copy of the database signs nobody in ([a sign-in is kept on the server](../data/users-and-email.md#a-sign-in-is-kept-on-the-server)).
Sign out ends the browser's sign-in there, so a copy of its cookies stops working too; a new sign-in in the browser ends the one it held; Sign out everywhere and a password reset, which each replace the login id, and deleting the account end every one of the account's.
The browser cannot change what it carries either way: the session is signed into its cookie, or kept on the server behind a random id, and the remember cookie is signed by Flask-Login's digest, each with the app's `SECRET_KEY` config.

**Each signer has a key of its own, derived from the one `SECRET_KEY`** ([`derived_key()`](../../../back-end/utils/secret_key.py)): HMAC-SHA256 of the signer's name, keyed with the secret.
The organizer's session and remember cookies take the `ORGANIZER_SESSIONS` key, which `configure_public_endpoint_defenses()` installs as the app's `SECRET_KEY` config before it installs the session store, since a cookie-only session is the signed cookie and its interface is built against that config, and a vendor's sign-in token the `VENDOR_TOKENS` key (`vendor_token_key()`, in [`application_token.py`](../../../back-end/utils/application_token.py)); nothing signs with the secret as it is.
So a value one signs is never good to the other, and there is still one secret to set and rotate: rotating it rotates both keys, signing every organizer out and ending every vendor's token.
[`test_secret_key.py`](../../../back-end/tests/test_secret_key.py) pins the derivation, [`test_application_token.py`](../../../back-end/tests/test_application_token.py) refuses a token signed with the secret or the session key, and [`test_public_endpoint_defenses.py`](../../../back-end/tests/test_public_endpoint_defenses.py) reads the installed key.

**Every sign-in starts a fresh session, in both stores**, so no session cookie issued before a sign-in by password or by code carries the new sign-in: `start_a_fresh_session` in [`utils/session_storage.py`](../../../back-end/utils/session_storage.py) empties the session at such a sign-in (`_sign_in`), after the browser's earlier sign-in is ended.
When a remember cookie signs the browser back in, it empties the session that request sent the same way (`hold_a_restored_session_to_its_browser`, which keeps only what the restore wrote); the sign-in restored is the one the remember cookie names, unchanged.
In the cookie store the answer's cookie is a new one whatever the browser sent; on disk the stored session is deleted and the new one is saved under a new id, and flask-session never takes an id it has nothing stored under, so the session cookie the browser sent names nothing afterwards.

**How long a sign-in lasts is two named constants in [`organizer_sessions.py`](../../../back-end/organizer_sessions.py), and the server enforces both, not only the browser** (E38/F14/S01, ["Remember me" at sign-in](../../business/flows/accounts.md#a2-sign-in-and-sign-out)).
`SIGN_IN_LIFETIME`, 12 hours, is a sign-in without "Remember me": it sets the session cookie only, which ends with the browser in either store: Flask's cookie session is never made permanent, and `SESSION_PERMANENT` is off for flask-session's store on disk.
`REMEMBERED_SIGN_IN_LIFETIME`, 30 days, is one with it: the remember cookie also expires then (`REMEMBER_COOKIE_DURATION`), and use does not extend it (`REMEMBER_COOKIE_REFRESH_EACH_REQUEST` is off).
Each sign-in's document holds its `expires_at`, and the user loader recalls only a document whose `expires_at` is ahead, so a sign-in ends when it was made to whatever a browser kept: a browser that restores its tabs restores a session cookie too.
A sign-in without "Remember me" clears a remember cookie the browser held, and ends its sign-in on the server.
A session is written only when a request changed it (`SESSION_REFRESH_EACH_REQUEST` is off): flask-session's store on disk otherwise writes every request's session back as that request read it, so a read in flight while the browser signed in again wrote back the sign-in the new one had ended, and signed the browser out.

**A sign-in made before they were kept on the server signs no one in** (T855): a session holding a sign-in id, `<login id>.<s|r>.<seconds>`, and the old cookie `remember_token` are read by nothing, so a browser holding either is signed out and signs in again, and nothing sets or deletes `remember_token`.

**A vendor's remember cookie, `__Host-vendor_remember_<market id>`, is `Secure` and `HttpOnly` too, and `SameSite=None`**, set from the `VENDOR_REMEMBER_COOKIE_*` keys in the same settings block in [`app.py`](../../../back-end/app.py) by [`back-end/remembered_sign_ins.py`](../../../back-end/remembered_sign_ins.py) ([ADR 0022](../../adr/0022-the-vendor-page-is-signed-in.md)).
The `__Host-` prefix, as [OWASP's Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) recommends, holds it to the host that set it, so a subdomain cannot overwrite it; a browser refuses such a cookie, a clearing one too, unless it is `Secure` and `Path=/` with no `Domain`, and `set_cookie` and `clear_cookie` send all three.
A browser allows the prefix over plain HTTP on loopback, as it does `Secure`, so the local and E2E stacks hold it: Chromium and Firefox do, and `remember-me-on-the-vendor-page.spec.ts` proves it in Chromium.
It holds a random secret of 32 bytes, and the server keeps only its SHA-256, as the `_id` of a document in `vendor_remembered_sign_ins` beside the market, the address, `expires_at` and `created_at`, so neither a script on the vendor page nor a leaked backup signs anyone in.
The cookie and the document end at `expires_at`, the earlier of noon UTC on the day after the market's last date (by when that date has ended in every time zone) and 120 days from the sign-in; resuming reads the document and writes nothing, so use never extends it.
It ends for good on Sign out, on any resume it cannot pass (both delete the document and clear the cookie), on the next sign-in at that market on that device, with the market's deletion, and by the TTL index once `expires_at` has passed.
It names one market, so remembering a vendor at one changes nothing at another.
The vendor's token still lives in the tab's `sessionStorage` for 30 minutes; the cookie only spares the code, which is why a long-lived token in `localStorage`, readable by any injected script, was rejected.

**A session is held to the browser that signed in, not its network** ([ADR 0030](../../adr/0030-an-organizers-session-is-held-to-the-browser.md)): Flask-Login's `session_protection = "strong"` refuses a request whose client is not the one the session recorded, and the app names the client by its browser string alone, `browser_identifier()` in [`app.py`](../../../back-end/app.py), where Flask-Login names it by its address and browser together.
So a phone that moves from a venue's wifi to its cellular network stays signed in (T318).
It applies in both stores, and to a session made permanent too, which Flask-Login's own "strong" would only mark not fresh.
A session stamped with Flask-Login's identifier before T318 is taken from the address and browser it names and stamped anew in the same answer, so the deploy signed nobody out; that carry-over may go once T318's release has been live for 30 days, since a remembered sign-in's session cookie lasts as long as its sign-in.
A session the remember cookie restores records its client too (`hold_a_restored_session_to_its_browser` in [`app.py`](../../../back-end/app.py)): Flask-Login's restore does not, so until E38/F14/S01 a remembered browser was signed back in for one request and then signed out, its cookie deleted.

**A refused request ends no sign-in** (T177): `RefusingLoginManager` in [`app.py`](../../../back-end/app.py) answers a request from another client as signed out, and leaves the session, the remember cookie and the sign-in's document as they were for the browser that signed in.
Flask-Login's own "strong" deletes both from a session that is not permanent, so one request the server could not hold to the browser signed it out.
In the store on disk (the stack, CI, a container host) the deletion is on the server, so it holds even when nobody reads the answer: the back end serves a request a closed connection cut short of its User-Agent, and at the next request the session's file is gone.
In the cookie store (production's `SESSION_TYPE=null`, [operations](../../OPERATIONS.md#configuration-and-secrets)) the deletion travels in the answer, so it signed out only a browser that read it.
The session was permanent until E38/F14/S01, so "strong" only marked it not fresh; after it, E2E sessions in CI ended mid-test with that request's marks: an unchanged cookie answered 401 after an aborted request, with no cookie set.
That cause is proven on a local stack and inferred for CI from those marks, which a stored session lost another way would leave too; the failures in CI stopped before a probe caught one.
A session cookie copied to another browser is still refused at every request; one copied with its browser string works from any address until its sign-in ends, as a copied remember cookie does, and Sign out everywhere ends it.
[`test_a_changed_network_keeps_the_session.py`](../../../back-end/tests/test_a_changed_network_keeps_the_session.py) holds the changed network, another browser, a remembered sign-in and the carry-over.

## Where a write comes from

**A state-changing request whose browser says it came from an origin outside the CORS list is refused**, 403 with `{"error": "Request origin not allowed"}`, before its route runs (so before `@login_required`).
CORS decides which origins may read a response; it does not stop a request from being sent, and a plain form post goes without a preflight while carrying the session cookie from any page on the API's site, and a vendor's `SameSite=None` remember cookie from any page at all, so a write that needs no JSON body would otherwise rest on CORS alone.
The decision is OWASP's Fetch Metadata check with its `Origin` fallback, in [`utils/request_origin.py`](../../../back-end/utils/request_origin.py):

- `GET`, `HEAD` and `OPTIONS` pass whatever their headers, so a CORS preflight is untouched.
- `Sec-Fetch-Site: same-origin` or `none` passes.
- Otherwise a request with an `Origin` passes only when that origin is in the list; `Origin: null` is in no list.
- `Sec-Fetch-Site` with no `Origin` is refused: every browser that sends Fetch Metadata sends `Origin` on a write.
- Neither header passes: a script, the E2E API helper, the seed scripts and a health check send neither, and there is nothing to check.

**The check reads CORS's list, through CORS's matcher**: `origin_is_allowed()` sits beside `allowed_origins()` in [`utils/cors.py`](../../../back-end/utils/cors.py) and reads a string entry as equal to the origin, case aside, as flask-cors compares one, and a pattern entry as a match of the whole origin, at least as strict as flask-cors's match from the start; so there is one list of the app's origins, and an origin the check takes is one CORS takes too.
`configure_public_endpoint_defenses()` installs it right after CORS, as a `before_request` on the app, so a route added later is covered without doing anything.
Production's app calls its API on a sibling host, which the browser calls `same-site`, with an origin in the list; local development and the E2E stack reach the API through Vite's `/api` proxy, which the browser calls `same-origin`.
A 403 with these words on a deployment means the page's origin is not in `CORS_ALLOWED_ORIGINS` ([OPERATIONS.md](../../OPERATIONS.md#incidents)).

**A preflight asking to reach a private network is not granted.**
flask-cors 4 answered every such preflight `Access-Control-Allow-Private-Network: true` by default, which tells a browser a public website may send requests to this API on a private network, and nothing here asks for that.

## Each request

**A value read from a request body reaches a query only as a string**: the rule, its one helper and its test are [a request value is a string](a-request-value-is-a-string.md).
The checks above make the process boot safe; that one makes safe each lookup a request then asks of it.

**Every route asks for a session unless the walk's public list names it with its reason**: [`test_every_route_asks.py`](../../../back-end/tests/test_every_route_asks.py) walks every registered route-method: one in no class (`PUBLIC`, `CALLERS_OWN`, or scoped by the market, organization, image or template its rule or body names) fails it, every one but `PUBLIC` answers 401 without a session, and a signed-in stranger is refused, 403 or 404, on every scoped one, with nothing written.
The walk names the market's Viewer as the person a role route acts on: were it the Owner, `update_market_role` would refuse before it checks the caller's role, and the walk would never reach that check.
A route that checks the body's shape before the caller's role, and would refuse the walk's default body, is sent a body that passes, from `BODIES`, or it would answer 400 and never reach the role check.

**A public read answers an allowlist, built key by key, and a market it does not serve as one that does not exist**: the vendor page's read ([a gated market answers as absent](../../business/rules/a-gated-market-answers-as-absent.md)) and the public map's, the one place an applicant's answers leave the organizer's side, three of them an Admin chose, cleaned on the server and never an address ([the public map](../modules/public-map.md), [ADR 0035](../../adr/0035-the-public-map-publishes-a-vendors-chosen-answers.md)).
A new public read lists its keys in its test exactly, as `test_the_public_map.py` does, and looks for a marker of everything it must not send.

**An exception never reaches a client**: a refusal is answered in copy our code wrote, and any other failure is logged and answered a bare `{"error": "Internal server error"}`; the types, the handlers and their tests are [an exception never reaches a client](an-exception-never-reaches-a-client.md).

**The front end has no DOM or HTML sink today** (no `v-html`, no `innerHTML`), and its lint refuses `v-html` anywhere ([every control is named](every-control-is-named.md#how-it-is-enforced)).
If one is ever introduced, lifting that rule is the decision, and the chosen tools are DOMPurify for `v-html` and Trusted Types (`require-trusted-types-for 'script'`) for the page.

## Security headers

**Every page the front end serves carries the standard security headers and a Content-Security-Policy**, declared once, for every path, in [`front-end/vercel.json`](../../../front-end/vercel.json)'s `headers`; Vercel adds no policy of its own.
They are `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` (with the policy's `frame-ancestors 'none'`, the page is framed nowhere) and `Strict-Transport-Security: max-age=63072000; includeSubDomains`.
The policy limits what script can run in the tab, the applicant's session included.

**The policy names every source the app loads from, and lets no inline code or eval run.**
`default-src 'self'`, with `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` and `frame-ancestors 'none'`; scripts from the app and the human check's `https://challenges.cloudflare.com`, styles and fonts from the app, images from the app and `blob:` (a floorplan's image is fetched and drawn from an object URL), connections to the app, `https://api.conventioner.io` and Sentry's US ingest hosts (`https://*.ingest.us.sentry.io`, where [the front end's errors](../modules/error-tracking.md#the-front-end) are sent), and frames only the human check's `https://challenges.cloudflare.com`, as [Cloudflare's CSP reference](https://developers.cloudflare.com/turnstile/reference/content-security-policy/) lists Turnstile's sources (read 2026-11-24), which ask nothing of `connect-src`.
A production build served under this policy by `vite preview` loaded the widget, made its token and signed up with no violation reported (T539).
There is no `'unsafe-inline'` and no `'unsafe-eval'`: the built `index.html` has no inline script, Vue sets a bound style through the CSSOM (which the policy does not govern), and a build that calls `eval` or `Function` fails CI's [eval check](../testing/ci-and-the-gate.md#no-string-evaluated-as-script).
A new origin the app loads from (an analytics script, an image host) goes into its directive in the same PR.
The build reads `connect-src` too: a `VITE_SENTRY_DSN` whose host it does not allow fails the build, naming the variable, so the tracker's host and the policy cannot drift apart.

**The browser enforces it**, as `Content-Security-Policy`: it ran in production as `Content-Security-Policy-Report-Only` first, and the Deploy workflow refuses a front end that sends the policy only as a report.
**Refusals reach Sentry**, when the build sets `VITE_SENTRY_DSN`: the [front end's error tracker](../modules/error-tracking.md#the-front-end) listens for the browser's `securitypolicyviolation` event and sends the first of each directive and blocked origin in a page load as a warning, within the page's 20 events, with only what [ADR 0049](../../adr/0049-what-may-be-sent-to-the-error-tracker.md) allows of it.
There is no `report-uri` or `report-to`: a browser's own report carries the page's whole address, a reset token or a vendor's address with it, and `vercel.json` cannot follow whether a DSN is set.
Read them in the front-end Sentry project as the issues tagged `caught_by:csp`, each titled `Content-Security-Policy blocked <directive> from <origin>`, with `csp_directive` and `csp_blocked` as tags and the script and line in its `violation` context; a source to add, or a directive to tighten, is judged on that record.
With no DSN a refusal shows only in a browser's console.
Walk a production build under the policy with `npm run build-only && npm run preview`, since `vite preview` serves `vercel.json`'s headers ([`deployedHeaders`](../../../front-end/vite.config.ts)), and the dev server, whose styles are injected inline, is not a build the policy describes.
The preview sends `/api` where the dev server does, since Vite's preview takes `server.proxy` when it has no proxy of its own: to `VITE_BACKEND_URL`, else `https://127.0.0.1:5001`, the primary checkout's back end.
So on a worktree's stack nobody can sign in under the preview unless `VITE_BACKEND_URL` names that stack's back end, and the config reads it from the shell, never from `front-end/.env`.
`scripts/th-compose.sh ports` prints a running stack's back-end port as `TH_BACKEND_PORT`: on a treehouse slot that is 5001 plus ten for each slot ([the port map](../../../scripts/README-treehouse.md#port-map-per-worktree-slot)), and on a stack whose ports Docker picked (`TH_PORTS=auto`) only `ports` gives it.
From the worktree's root, with the stack up:

```sh
eval "$(scripts/th-compose.sh ports)"
cd front-end
VITE_ALLOW_INSECURE_LOCAL_DEV=true npm run build-only && VITE_BACKEND_URL="https://127.0.0.1:$TH_BACKEND_PORT" npm run preview
```

`VITE_ALLOW_INSECURE_LOCAL_DEV` lets the build go without a site key ([the front end's half](#the-front-ends-half)); sign in at the address the preview prints.
[`securityHeaders.test.ts`](../../../front-end/src/__tests__/securityHeaders.test.ts) pins the headers and the policy's shape, its directives exactly, so a `report-uri` or `report-to` fails it, and that `vite preview` serves them on the root and a deep link; the Deploy workflow checks that the staged front end sends every one before it is promoted, and that `conventioner.io` does once it serves the new commit.

**Every API answer carries `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` and `Strict-Transport-Security: max-age=63072000; includeSubDomains`**, added by one `after_request`, [`install_security_headers()`](../../../back-end/utils/security_headers.py), so a route added later, an error answer and a CORS preflight carry them without doing anything.
The transport-security header is the front end's value, sent by the API itself so that its HTTPS-only stance does not rest on the `max-age=63072000` Vercel adds on its own.
A browser ignores it on plain HTTP, on an IP address and over a certificate it does not trust, so the local stack, at `127.0.0.1` with a self-signed certificate, is untouched by it.
The API's own routes answer JSON, CSV exports and pictures (floorplans and logos), never a page, though Werkzeug's own error answers, such as an unknown path's 404, are HTML; it sends no policy of its own.
It is installed after the [error answers](an-exception-never-reaches-a-client.md), outside `configure_public_endpoint_defenses()`, because it depends on no configuration; it only adds headers, so it leaves the order of the defenses above, flask-cors's `after_request` among them, as it was.
[`test_security_headers.py`](../../../back-end/tests/test_security_headers.py) reads all three on a JSON answer, a 401, a 404 and a preflight that CORS still answers; the Deploy workflow checks `/healthz` for all three on the staged back end before it is promoted, and on `api.conventioner.io` once it serves the new commit.
`nosniff` keeps a browser from reading a JSON answer as something it can run, and `no-referrer` keeps an API address, which can carry a market's id, out of anything it links to.

## A mail carries a stranger's words only as words

**Every mail goes through `send_mail`** in [`back-end/utils/email.py`](../../../back-end/utils/email.py): the four account mails, an invitation (`send_invitation_email`), and the vendor's sign-in code (`_send_code_email` in [`back-end/api/applicant_auth.py`](../../../back-end/api/applicant_auth.py)).
So the disabled path, the missing key, the log that names a mail's kind and never its address, and the timeout are one code path.
Resend's client gives up after `MAIL_TIMEOUT_SECONDS`, 10, set once at import as `resend.default_http_client`, in place of the library's 30; a send that times out returns False like any other failed send.

**A value someone other than the server made is escaped in a mail's HTML and put on one line in its subject and text.**
A bare link in a mail's text has no full stop after it, since a mail client can read the full stop as part of the link.
The one such value today is the market's name in the vendor's code mail ([a vendor signs in before they have applied](../../business/rules/a-vendor-signs-in-before-applying.md)): anyone can register, name a market, and ask for a code to any address, so an unescaped name holding a link sent that link, in a stranger's words, from the product's own sender.
The HTML holds `html.escape(name, quote=True)` and the subject and text `one_line(name)`, which reads each run of whitespace or control characters as one space and trims the ends.
The other four mails carry only the server's own values: a token, a code and the configured `FRONTEND_URL`.

## How it is enforced

- One test module per requirement (`test_secret_key.py`, `test_cors.py`, `test_captcha.py`, `test_email.py`, `test_session_storage.py`, `test_proxy.py`), and `test_public_endpoint_defenses.py` for the refusal itself: it names every missing variable, `ALLOW_INSECURE_LOCAL_DEV` is the only waiver, a deployed host refuses each local switch, and the template boots.
  `test_public_endpoint_defenses.py` asserts that the check configures nothing on the module's own `app`, since a throwaway app would pass whatever the check did to the running one.
  `test_proxy.py` asserts the type of the installed WSGI stack, never the identity of `app.wsgi_app`, a bound method handed out afresh on each access, so an identity comparison would pass whatever the install did.
- [`test_the_remember_cookie.py`](../../../back-end/tests/test_the_remember_cookie.py) signs in through `/login` and `/login-otp`, reads both cookies' `Set-Cookie` settings and expiry, moves the server's clock past each length, sends a cookie and sessions of the shape before, and sends one request from another browser or without its User-Agent, which is refused while the browser that signed in stays signed in: in the store on disk too, with nobody reading the answer, and for a session made permanent.
- [`test_the_request_origin_check.py`](../../../back-end/tests/test_the_request_origin_check.py) tables the decision for a production-shaped list and the loopback pattern, and sends publish-results, sign-out and a floorplan upload from another site (refused, nothing done) and from the app (done).
- [`test_the_code_mail_carries_only_words.py`](../../../back-end/tests/test_the_code_mail_carries_only_words.py) asks for a code on a market whose name holds a link and a `Bcc:` line, and finds the name escaped in the HTML and on one line in the subject and text; it proves the send asks `requests` for a 10-second timeout where the library sends, and that a send that times out returns False and logs its kind and the exception's type alone.
- `test_configured_secret.py` and `test_env_file.py` pin the machinery underneath; [TESTING.md](../../TESTING.md#back-end-tests) lists them.
- `test_email.py` clears `RESEND_API_KEY` before each test, so a key the developer's shell exports cannot decide an assertion.
- `scripts/tests/test_real_data_check.py` runs the checker, the hooks in a scratch repository with its bare remote, the setup step and CI's command on fake exports only: a `gmail.com` address, a real-shaped phone and an Atlas host fail, a fixture one passes, an exact value of a fake export fails, as do eight words of its header's question in order, a link or a handle from it, in a line, a message, a cell and the tree, while seven words, an answer and the exempt files pass, a workbook or OpenDocument sheet is read and an unreadable spreadsheet refused, the synthetic corpus passes, a refusal sends a fixture to the generator, and no value is printed in full; `tree` fails a planted row in a committed CSV, workbook or zip and a name listed after its file was committed, and passes a clean tree and the exempt files; CI's tree step fails real data already on the base branch; `test_nm_test.py` fails a gate run on a finding in the branch's commits or in the tree, before anything else.
- What breaks it: a default for any boot requirement, a test switch read outside `switch_on()`, a check that installs something, a secret read at import, a template that prints a value, or a hatch that excuses a published key.
