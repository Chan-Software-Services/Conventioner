---
layer: implementation
kind: runbook
describes:
  - back-end/.env.example
  - back-end/docker-entrypoint.sh
  - docker-compose.yml
  - front-end/.env.example
  - front-end/docker-entrypoint.sh
---

# Conventioner - Development Startup Guide

This guide will help you set up and run the Conventioner application for development.

## Prerequisites

Before starting, ensure you have the following installed:

- **Docker**, Engine 25 or newer, and **Docker Compose v2** (recommended - see Docker Setup below): `docker-compose.yml` checks MongoDB every second only while it starts, by a `start_interval`, which an older engine does not take (`docker version` prints the server's)
  - OR **Python 3.12**, **Node.js 24.22.1** (with the npm 11.19.1 it bundles), and **MongoDB** (for local development)
- **`comment-check`**, at the version `.github/workflows/test.yml` pins as `COMMENT_CHECK_VERSION`, on your `PATH`: `scripts/nm-test.sh` (without `--real-data-only`) and the no-mistakes gate's lint step run it; download the release archive for your platform from agent-team's `comment-check-v<version>` release (check the linux-amd64 one against `COMMENT_CHECK_SHA256`, which is that archive's checksum alone), or, on a team machine, install what agent-team's `bin/lib/tools.lock` pins, which may be newer than CI's (the gate's lint step then warns and runs on)

The versions are the ones the project is built, tested and deployed with: `back-end/.python-version`
says 3.12 (Vercel reads it), `back-end/Dockerfile` pins `python:3.12-slim`, and
`.github/workflows/test.yml` runs Python 3.12 and the Node that `.nvmrc` pins.
Install that Node with [nvm](https://github.com/nvm-sh/nvm): `nvm install` in the repository reads `.nvmrc`, and `nvm alias default 24.22.1` makes it the one every new shell runs.
Another npm rewrites `front-end/package-lock.json` on `npm install`; see [Node and npm are pinned](TECH_STACK.md#node-and-npm-are-pinned).
Compose commands here are v2 (`docker compose`, two words); v1 (`docker-compose`) reached end of
life and is not tested.

## The git hooks

Once per clone, before the first commit:

```bash
git config core.hooksPath .githooks
```

The hooks refuse a commit or a push that holds a real person's email, phone number or name, since the repository is public and a pushed branch is published at once ([real data never leaves the PC](implementation/conventions/security-invariants.md#real-data-never-leaves-the-pc)).
The `commit-msg` hook also refuses a commit message whose `Verified:` trailer names no knowledge-graph node, such as the code file a node describes, and it names the node to use instead ([the trailer](README.md#the-checks)).
A treehouse worktree gets them from `scripts/treehouse-setup.sh`.

## Quick Start with Docker (Recommended)

The easiest way to get started is using Docker Compose:

1. **Start all services**:
   ```bash
   docker compose up
   ```
2. **Access the application**:
   - Frontend: [http://127.0.0.1:5173](http://127.0.0.1:5173)
   - Backend API: [https://127.0.0.1:5001](https://127.0.0.1:5001)
   - MongoDB: 127.0.0.1:27017
   - mongo-express (database browser): [http://127.0.0.1:8081](http://127.0.0.1:8081), `admin` / `admin`

   Every port is published on `127.0.0.1` only, so the stack is reachable from this machine and
   not from the local network (it runs with fixed development credentials).
   Open it at `127.0.0.1`, not `localhost`, which is tried as `::1` first (see
   [`docs/TESTING.md`](TESTING.md#testing-gotchas)).
   The back end is on 5001, not Flask's default 5000 ([why](TESTING.md#testing-gotchas)).
   To reach it from another device, such as a phone, publish the port you need in an override
   file of your own, for example a `docker-compose.override.yml` beside `docker-compose.yml`
   (git-ignored; plain `docker compose` reads it):

   ```yaml
   services:
     frontend:
       ports: !override
         - '5173:5173'
   ```

   The front end proxies `/api` to the back end inside Docker, so the front end's port is enough.

3. **Stop all services**:
   ```bash
   docker compose down
   ```
4. **View logs**:
   ```bash
   docker compose logs -f [service_name]  # e.g., backend, frontend, mongodb
   ```
5. **Rebuild after code changes**:
   ```bash
   docker compose up --build
   ```

That is genuinely it, on a fresh clone: **no `.env` file to copy**.
The back end refuses to boot without [variables it has no default for](./RELEASING.md#pre-deploy-required-production-environment), and `docker-compose.yml`
sets the local-development escape hatch (`ALLOW_INSECURE_LOCAL_DEV`) and its front-end half
(`VITE_ALLOW_INSECURE_LOCAL_DEV`) inline, which is what lets the stack start without them.
It says so in the log on every boot.
The `.env` copies described below belong to the without-Docker path, and to running the tooling
directly.

**The back end and the front end run as whoever owns the checkout**, so the back end reads a
`back-end/.env` that only its owner can read.
Each image's entrypoint ([back end](../back-end/docker-entrypoint.sh),
[front end](../front-end/docker-entrypoint.sh)) takes the user and group of the folder mounted at
`/app`.
Unless they are root, the front end's also gives its `node_modules` volume to them when another
user owns it.
Where root owns that folder, the services stay root only if the container's root is an ordinary
user of the machine, as under rootless Docker.
Otherwise, and with no folder mounted, they run as the image's `appuser`.
A `docker compose exec` runs as root in either service, so `docker-compose.yml` keeps the back end's
Python cache in the container's `/tmp` (`PYTHONPYCACHEPREFIX`), out of the checkout.
On ordinary Docker, any other new file such a command makes under `/app` belongs to root, for example one an npm command makes in the front end.
To have it belong to the checkout's owner, run the command as that owner, from their own shell.
This opens a shell that way in the front end; name `backend` for the back end, or put your own command in place of `sh`:

```bash
docker compose exec -u "$(id -u):$(id -g)" -e HOME=/tmp frontend sh
```

`HOME=/tmp` gives the command a home folder it can write to, which npm needs.
Under rootless Docker, leave `-u` out: the container's root is already your own user.

**One exception, and only for a clone you already had.**
If the back end crash-loops saying the market-document migration has not been applied, your MongoDB
volume predates that migration.
Run it once and start again - see [Troubleshooting](#troubleshooting) below.

---

## Local Development Setup (Without Docker)

If you prefer to run services locally without Docker:

## Project Structure

```
Conventioner/
├── back-end/           # Flask backend API
│   ├── Dockerfile      # Backend Docker image
│   ├── requirements.in # Python dependencies, edited by hand
│   ├── requirements.txt # Their lock, from scripts/lock-backend-requirements.sh
│   ├── migrations/     # One-off migrations, two of which the app refuses to boot without
│   ├── tests/          # pytest suite
│   └── db_config.py    # MongoDB connection config
├── front-end/          # Vue 3 frontend application
│   ├── Dockerfile      # Frontend Docker image
│   ├── e2e/            # Playwright suite, page objects and seed helpers
│   └── package.json
├── docs/               # This file, TESTING.md, RELEASING.md, ADRs
├── scripts/            # seed_fixture.sh, th-compose.sh, nm-test.sh, real-mongo-test.sh
├── .scratch/           # Local, ignored working folder; planning lives outside this repo (docs/agents/issue-tracker.md)
├── docker-compose.yml  # Docker Compose configuration
└── AGENTS.md           # Project-intrinsic notes: sharp edges, conventions, invariants
```

## Step 1: MongoDB Setup

The application requires MongoDB to be running. The backend connects to:

- **Host**: `127.0.0.1:27017` (or `mongodb` in Docker)
- **Database**: `conventioner`
- **Authentication**: `admin:secret` (default development credentials)

### Option A: Local MongoDB Installation

1. Install MongoDB Community Edition:
   ```bash
   # Ubuntu/Debian: the `mongodb` apt package was removed years ago. Use MongoDB's own
   # repository, per https://www.mongodb.com/docs/manual/administration/install-on-linux/

   # macOS (using Homebrew)
   brew tap mongodb/brew
   brew install mongodb-community

   # Or download from https://www.mongodb.com/try/download/community
   ```
2. Start MongoDB:
   ```bash
   # Linux
   sudo systemctl start mongod

   # macOS
   brew services start mongodb-community

   # Or manually
   mongod --dbpath /path/to/data/directory
   ```
3. Create admin user (if not already created):
   ```bash
   mongosh
   use admin
   db.createUser({
     user: "admin",
     pwd: "secret",
     roles: [ { role: "root", db: "admin" } ]
   })
   ```

### Option B: Docker MongoDB (Quick Setup)

```bash
docker run -d \
  --name mongodb \
  -p 27017:27017 \
  -e MONGO_INITDB_ROOT_USERNAME=admin \
  -e MONGO_INITDB_ROOT_PASSWORD=secret \
  --ulimit nofile=64000:64000 \
  mongo:7
```

`mongo:7` is the version the local stack and CI run, and the open-file limit is the one the real-MongoDB suite needs ([the MongoDB version](implementation/testing/real-mongo-suite.md#the-mongodb-version) says why it is not production's 8.0).

## Step 2: Backend Setup

1. Navigate to the backend directory:
   ```bash
   cd back-end
   ```
2. Create a Python virtual environment (recommended):
   ```bash
   python3 -m venv venv
   source venv/bin/activate  # On Windows: venv\Scripts\activate
   ```
3. Install Python dependencies:
   ```bash
   pip install -r requirements.txt
   ```
   Install the file, not a hand-listed subset: `app.py` imports the floorplan and email modules on the way up, and `python-dotenv` is what reads the `.env` you write in step 5.
4. Create the session directory:
   ```bash
   mkdir -p flask_session
   ```
   This is where `SESSION_TYPE=filesystem` keeps the organizer's session.
5. Create the environment file:
   ```bash
   cp .env.example .env
   ```
   The template boots as it stands - no keys to go and fetch, no accounts to sign up for.
   `app.py` loads `back-end/.env` on the first line it runs (`back-end/utils/env_file.py`), and anything already set in the environment wins over the file, so a variable you export by hand is never shadowed by it.
   The template works because it sets `ALLOW_INSECURE_LOCAL_DEV=true`, which is what lets a process start without the variables a deployment must set ([RELEASING.md](./RELEASING.md#pre-deploy-required-production-environment) lists them), and which names in the log everything it turns off.
   Sessions are then signed with a random per-process key, so restarting the back end logs you out, and so does a change to its code in the Docker stack, which reloads it; set `SECRET_KEY` to a generated value if that gets annoying.
   Never set `ALLOW_INSECURE_LOCAL_DEV` on a deployed environment, where the back end refuses to boot with it - see [RELEASING.md](./RELEASING.md#a-deployed-host-refuses-local-switches).
6. Initialize the database:
   ```bash
   python init_database.py
   ```
   This creates the collections and records the market-document migration markers.
   The back end refuses to boot without every marker (see Troubleshooting below), and a MongoDB you started yourself has never run `back-end/mongo-init.js`, which is what records them for the Docker stack.
   Re-running it is harmless.

## Step 3: Frontend Setup

1. Navigate to the frontend directory:
   ```bash
   cd front-end
   ```
2. Install Node.js dependencies, exactly as the lockfile has them:
   ```bash
   npm ci
   ```
3. Create the environment file:
   ```bash
   cp .env.example .env
   ```
   The template builds as it stands, and without it `npm run build` refuses: `vite build` will not produce a bundle with no `VITE_FLASK_HOST`, which would call its own origin, or with no `VITE_TURNSTILE_SITE_KEY`, because such a bundle sends a placeholder token for the human check that a deployed back end checks with Cloudflare and Cloudflare refuses - every organizer sign-up asked for the check again, on a front end that looks fine.
   It refuses Cloudflare's test site keys too, unless the hatch below is on.
   The template sets `VITE_FLASK_HOST=/api`, and works with no site key because it sets `VITE_ALLOW_INSECURE_LOCAL_DEV=true`, the front-end half of the back end's `ALLOW_INSECURE_LOCAL_DEV`, and each build it lets through says so in a warning.
   A bundle built that way only works against a back end that has also been told it is a local development one (`DISABLE_CAPTCHA=true`); never deploy one.
   Vite reads `front-end/.env` only - it never reads `.env.example` - so a checkout that has not copied it has nothing set.
   Note: The frontend uses Vite's proxy to forward `/api` requests to the backend.

## Step 4: Running the Application

### Terminal 1: Start MongoDB (if not running as a service)

```bash
# If using Docker
docker start mongodb

# Or start MongoDB service
sudo systemctl start mongod  # Linux
brew services start mongodb-community  # macOS
```

### Terminal 2: Start Backend Server

```bash
cd back-end

# Activate virtual environment if using one
source venv/bin/activate  # On Windows: venv\Scripts\activate

# Run Flask with HTTPS (adhoc certificate), on 5001, not Flask's default 5000 (docs/TESTING.md says why)
flask run --port=5001 --cert=adhoc

# Or redirect errors to log file
flask run --port=5001 --cert=adhoc > error.log 2>&1

# Or with the Werkzeug debugger and reloader, on your machine only
flask run --port=5001 --cert=adhoc --debug
```

`flask run` is how the back end starts locally: `app.py` has no `__main__` block, so `python app.py` starts no server, and the debugger runs only when you ask for it with `--debug`.

The backend will start on: **[https://127.0.0.1:5001](https://127.0.0.1:5001)**

**Note**: The app uses HTTPS with an adhoc (self-signed) certificate. Your browser will show a security warning - this is expected in development. Click "Advanced" → "Proceed to 127.0.0.1" to continue.

### Terminal 3: Start Frontend Development Server

```bash
cd front-end
npm run dev
```

The frontend will start on: **[http://127.0.0.1:5173](http://127.0.0.1:5173)** (or another port if 5173 is busy)

## Step 5: Access the Application

1. Open your browser and navigate to: **[http://127.0.0.1:5173](http://127.0.0.1:5173)**
2. Accept the SSL certificate warning if prompted (for the backend HTTPS connection)
3. You should see the login page

## Step 6: Testing the Application

> **Automated test suites and a one-command seed fixture are documented in [TESTING.md](./TESTING.md).**
> For a ready-to-use test environment (test users + test organization + seeded market on the running Docker stack, which it never starts), run `./scripts/seed_fixture.sh --primary` from the repository root (in a treehouse worktree, without `--primary`; the script refuses to guess which stack, see [TESTING.md](./TESTING.md#quick-start-seed-fixture)).

### Create a Test User

Register through the UI and follow the verification link, or - faster, and the only way that works
when email is disabled - create a pre-verified user directly:

```bash
docker compose exec backend python create_test_user.py test@example.com testpassword
```

An account made by the sign-up stays unverified, and cannot log in, until its emailed link is opened.
`create_test_user.py` sets `email_verified`, which is why every test fixture goes through that script.

Easier still, `./scripts/seed_fixture.sh --primary` from the repository root creates two verified users, an
organization and a market in one command.

### The Full Workflow

This is the journey the product exists to serve, end to end.
Every step is reachable from the UI; none of it needs the API.

1. **Login** with the verified user you just created.
2. **Create an organization.**
   Open "Organizations" and create one.
   Every market belongs to an organization, so a brand-new user must do this before they can create
   a market; the new-market form links here when you have none.
3. **Create a market.**
   Click "New Market", select the organization, and fill in the details.
   Submission stays disabled until an organization is selected.
4. **Plan the market**, on Market Setup's **Setup** tab.
   Add the market dates, then the tiers, locations and sections, then the assignment options.
   Do this before the next step: what the market offers its applicants is derived from this plan,
   and a market that offers nothing has nothing to ask anybody about.
5. **Import the vendors**, while the market is a draft: "Import responses" on the phase rail at
   the top of the market opens the import (a market whose vendors apply on its own page instead
   enters its applications with "Open applications").
   Upload the CSV your Google Form produced, map its columns onto the questions the solver reads,
   resolve any cell value the market does not recognise, then preview and confirm.
   Nothing is written until you confirm, and the preview says exactly what will happen.
   A Google Form market enters Review once the import is written.
   A draft whose setup would keep it out of Review says what it lacks before a file is picked.
   If the rail refuses a move, it names what is missing and links to where to fix it.
6. **Review the applications** on the Applications tab.
   Imported rows arrive awaiting review.
   Approve the ones a table should go to: **the solver reads approved applications and nothing
   else**, so an application left unreviewed takes no part in assignment.
7. **Generate the assignment** by choosing "Allocate tables" on the Settings page.
8. **View the results** and download the CSV.

**Where do I get a CSV?**
Any CSV with a header row will do for a first look: an email address column, plus one column per
question your market asks.
`front-end/e2e/csv-import.spec.ts` carries a small realistic example at the top of the file.

## Troubleshooting

### Docker Issues

**Services won't start**:

```bash
# Check if ports are already in use
docker compose ps
lsof -i :5001  # Check port 5001
lsof -i :5173  # Check port 5173
lsof -i :27017 # Check port 27017

# Remove old containers
docker compose down
docker system prune -f
```

**MongoDB connection errors in Docker**:

- Ensure MongoDB container is healthy: `docker compose ps`
- Check MongoDB logs: `docker compose logs mongodb`
- Wait for MongoDB to be fully initialized (healthcheck passes)
- `docker compose ps` can still say healthy for up to four and a half minutes after a running MongoDB stops answering, since a started one is checked every two minutes; ask it at once with `docker compose exec mongodb mongosh --quiet --eval 'db.runCommand("ping").ok'`, which prints 1 if it answers

**Backend can't connect to MongoDB**:

- Verify MongoDB service name is `mongodb` in docker-compose.yml
- Check environment variables in docker-compose.yml
- Ensure both services are on the same network

**Frontend can't connect to backend**:

- Verify backend is running: `docker compose logs backend`
- Check VITE_BACKEND_URL environment variable
- Ensure proxy configuration in vite.config.ts is correct

**Rebuild after dependency changes**:

```bash
docker compose build --no-cache
docker compose up
```

**Backend crash-loops with "`SECRET_KEY` / `RESEND_API_KEY` / `TURNSTILE_SECRET_KEY` is set to a placeholder this repository has printed"**:

An `.env` you already have was copied from an older template that printed `SECRET_KEY=your-secret-key-here-change-in-production`, `RESEND_API_KEY=re_xxxxxxxx...` and `RECAPTCHA_SECRET_KEY=6Lcxxxxx...` as if they were fill-in values.
They never worked - Resend rejects that key, Google never issued that secret, and the signing key is one `git log` away from anybody - but they are _truthy_, so the app took them for configured secrets and the failure landed at request time (a 500 per signup, a captcha verified against a key that cannot verify anything) or, for the signing key, never at all.
They are refused by name at boot now, on a laptop as on a deployment, escape hatch or not, so the failure lands where it can be read.
`RECAPTCHA_SECRET_KEY` is no longer read at all: the human check is Cloudflare Turnstile, and its secret is `TURNSTILE_SECRET_KEY`, whose published test secrets (`1x0000...AA` and its kin) are refused the same way.

**Two files can carry them, and the message does not say which one it read.** Check both:

- **`back-end/.env`** - the file `cp .env.example .env` writes in step 5 of Backend Setup. Nothing read it before this change, so a stale one has been sitting there harmlessly; it is loaded now (`back-end/utils/env_file.py`), which is what makes it able to stop the process. This is the one you meet when you run the back end directly. `back-end/.env.example` ships the shape that boots.
- **`.env` at the repository root** - what `docker-compose.yml` reads. This is the one you meet under `docker compose up`. `.env.example` at the root ships the shape that boots.

In whichever file holds them, blank the secrets and leave the bypasses beside them on:

```bash
SECRET_KEY=
RESEND_API_KEY=
TURNSTILE_SECRET_KEY=
DISABLE_EMAIL=true
DISABLE_CAPTCHA=true
```

In `back-end/.env` add `ALLOW_INSECURE_LOCAL_DEV=true` as well, which is what lets a process start with those blanks.
Under `docker compose` you do not need it: `docker-compose.yml` sets it for the container.

The usage limits (how many markets, organizations and bytes of floorplan one organization or account may hold) are off under `docker compose`, which sets `DISABLE_USAGE_LIMITS=true`.
To run a local stack with them on, start it with `DISABLE_USAGE_LIMITS=false` as a variable before the command ([the usage limits in testing](TESTING.md#the-usage-limits)); a deployed host refuses the switch.

Both templates now ship exactly that shape, so `cp .env.example .env` - at the root, in `back-end/`, or both - is the other way out.
A blank secret plus the escape hatch is what boots; a placeholder where a secret goes is what passes a check that asks only whether the variable is set, and then fails later, naming none of it.

**Backend exits at startup with "Refusing to start: ... are not as a deployment needs them" (naming `SECRET_KEY`, `CORS_ALLOWED_ORIGINS`, `SESSION_TYPE`, ...)**:

The variables the refusal names are boot-time requirements, and nothing in this repository supplies a default for them - a security control keyed on a variable whose default is the insecure value is not a control (see [RELEASING.md](./RELEASING.md#pre-deploy-required-production-environment)).
Running under `docker-compose`, that is already handled: the compose file sets `ALLOW_INSECURE_LOCAL_DEV=true`.
Running the back end directly, it means the process has no `.env` to read: do step 5 of Backend Setup (`cd back-end && cp .env.example .env`), which sets the same escape hatch.

**Backend exits at startup with "The market-document migration has not been applied to this database"**:

The back end refuses to boot against a database whose market documents may not be in canonical form (legacy snake_case keys, or missing the stored slug), because it reads the canonical camelCase key only and the public slug lookup queries the stored slug - an unmigrated market would be invisible at every public URL, with nothing logged.
A Mongo volume created before the migration existed has no markers, so an existing dev stack hits this the first time it pulls the change.
The migration is the whole fix: it runs against an existing database, rewrites the documents into canonical form, builds the unique slug index, and records every marker itself.
If two stored markets already share a public address it stops and names them instead: rename all but one in each group, then run it again.

```bash
docker compose run --rm backend python migrations/migrate_market_keys.py
docker compose up backend
```

Use `run`, not `exec`: the back-end container is crash-looping, so there is nothing to attach to.
`run` starts a throwaway container (with MongoDB already up as its dependency) and passes the command straight through the entrypoint.
Add `--dry-run` to the migration to preview the changes without applying them.

**A market you published before now reads as a draft: its check-in URL 404s, and opening it drops you back into the setup wizard**:

The market lifecycle is now driven by `phase`, and every read derives the market's state from it.
Publishing used to be a `PUT` of `isDraft: false`, which never moved the phase - so a market published by the older build sits at `phase: "draft"` with `isDraft: false`.
`draft` is a phase this build recognizes, so it is taken at face value and the market reverts to looking unpublished: the public slug lookup, which serves markets past `draft` only, returns `404`, and the SPA routes the organizer to market setup instead of the market's public page.
The migration advances those markets to `archived`, resolving the disagreement in favour of `isDraft` (on those documents it was the only publish signal that existed):

```bash
docker compose exec backend python migrations/migrate_is_draft_consistency.py
```

Unlike the market-key migration this one does not gate boot, so nothing forces it - run it against any database with markets predating the change.
It is idempotent, and `--dry-run` previews the changes without applying them.

### Backend Issues

**MongoDB Connection Error**:

- Verify MongoDB is running: `mongosh --eval "db.adminCommand('ping')"`
- Check connection configuration in `back-end/db_config.py`
- Environment variables (or defaults): `MONGODB_HOST`, `MONGODB_PORT`, `MONGODB_USER`, `MONGODB_PASSWORD`
- Default: `mongodb://admin:secret@127.0.0.1:27017/admin`

**Port 5001 Already in Use**:

```bash
# Find process using port 5001
lsof -i :5001  # macOS/Linux
netstat -ano | findstr :5001  # Windows

# Kill the process, or use a different port
flask run --cert=adhoc --port=5002

# and start the front end with its proxy pointed there, from front-end/: the proxy reads the
# shell's VITE_BACKEND_URL, not front-end/.env's
VITE_BACKEND_URL=https://127.0.0.1:5002 npm run dev
```

Not 5000 ([why](TESTING.md#testing-gotchas)).

**SSL Certificate Warnings**:

- This is expected with `--cert=adhoc`. The browser will show a warning - accept it for development.

**Session Folder Missing**:

```bash
cd back-end
mkdir -p flask_session
```

### Frontend Issues

**Cannot Connect to Backend**:

- Verify backend is running on `https://127.0.0.1:5001`
- Check `front-end/vite.config.ts` proxy configuration
- Verify `.env` file has `VITE_FLASK_HOST=/api`

**Port 5173 Already in Use**:

- Vite will automatically use the next available port
- Check the terminal output for the actual port number

**CORS Errors**:

- The back end answers credentialed requests only from the origins in `CORS_ALLOWED_ORIGINS`. `docker-compose.yml` leaves it empty and sets `ALLOW_INSECURE_LOCAL_DEV`, which allows any loopback origin (`localhost` or `127.0.0.1`, any port) - so a front end served from anywhere else needs its origin listed
- Running the back end outside `docker-compose` means setting one of the two yourself; without either it refuses to boot, and the log says so

### MongoDB Issues

**Authentication Failed**:

- Verify admin user exists: `mongosh -u admin -p secret --authenticationDatabase admin`
- Or recreate the admin user (see Step 1)

**Database Not Found**:

- Databases are created automatically on first use
- Verify MongoDB is running and accessible

## Development Notes

### Docker Services

The `docker-compose.yml` defines four services:

1. **mongodb**: MongoDB database
   - Port: `27017`
   - Data persisted in Docker volume `mongodb_data`
   - Credentials: `admin:secret`
2. **backend**: Flask API server
   - Port: `5001` (HTTPS with adhoc certificate; not 5000, [why](TESTING.md#testing-gotchas))
   - The code is mounted from `back-end/`, and `flask run --reload` restarts the server when a Python file changes; the restart signs everyone out, as any restart does, unless `SECRET_KEY` is set
   - Sessions persisted in a volume
3. **frontend**: Vue 3 development server
   - Port: `5173`
   - The code is mounted from `front-end/`, and the Vite dev server picks up a change as it is saved
   - Proxies `/api` requests to backend
4. **mongo-express**: browser-based database viewer
   - Port: `8081`, basic auth `admin` / `admin`
   - Convenient for reading market and application documents by hand
   - A worktree's stack starts without it: `scripts/th-compose.sh --profile tools up -d mongo-express`
     ([the treehouse runbook](../scripts/README-treehouse.md))

Each service publishes its port on `127.0.0.1` only.

### Environment Variables

**Backend** (set in docker-compose.yml):

- `MONGODB_HOST`: MongoDB service name (`mongodb` in compose; the code's default is `127.0.0.1`)
- `MONGODB_PORT`: MongoDB port (default: `27017`)
- `MONGODB_USER`: MongoDB username (default: `admin`)
- `MONGODB_PASSWORD`: MongoDB password (default: `secret`)

**Frontend** (set in docker-compose.yml):

- `VITE_FLASK_HOST`: API base path (`/api`; no default, and a build refuses without it)
- `VITE_BACKEND_URL`: Backend URL for Vite proxy (default: `https://127.0.0.1:5001`; the compose file sets `https://backend:5001`)

### Discord Setup (Optional)

The Discord card, on a market's Tools tab, connects a market to a Discord server through Conventioner's bot ([the Discord connection](implementation/modules/discord.md)).
It is **optional**: without its values the card says Discord is not set up, and nothing else changes.
To walk it locally, set `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` and `DISCORD_BOT_TOKEN` from the Discord Developer Portal in the root `.env` (forwarded by `docker-compose.yml`), with `FRONTEND_URL=http://127.0.0.1:5173`, the address you sign in at (an existing `FRONTEND_URL` line in `.env` overrides compose's default, so it must read that too): the redirect Discord is sent is `FRONTEND_URL` + `/discord/connected`, and a `localhost` one brings you back without your session.
In the Developer Portal, add `http://127.0.0.1:5173/discord/connected` to the application's OAuth2 redirects, and switch on "Requires OAuth2 Code Grant" on the Bot page.
Without an application of your own, `DISCORD_FAKE=true` answers for Discord from fake servers written to the database ([a fake Discord](TESTING.md#a-fake-discord)); a worktree's stack sets it unless you pass `DISCORD_FAKE=false`, which you must to use the values above there.

### Connected Apps (On Locally)

The connector for AI apps such as Claude or ChatGPT is on in the local stack: `docker-compose.yml` sets `API_URL=https://127.0.0.1:5001`, the origin the metadata at `/api/.well-known/oauth-authorization-server` names ([connected apps](implementation/modules/connected-apps.md)).
An app's client document is a web address the back end fetches, so a local stack has no app to connect without a fake: `CLIENT_DOCUMENT_FAKE=true` reads it from fake documents written to the database ([a fake connected app's document](TESTING.md#a-fake-connected-apps-document)).
A worktree's stack sets it unless you pass `CLIENT_DOCUMENT_FAKE=false`; the primary checkout's plain `docker compose up -d` needs it exported, like `DISCORD_FAKE`.

### The site admin (Local Stacks)

`docker-compose.yml` forwards `SITE_ADMIN_EMAILS` and defaults it to `e2e@example.com`, the account `seed_fixture.sh` makes, so on a local stack that account approves organizations (Approvals in its app bar) and an organization it makes is approved as it is made.
Only an approved organization creates markets, so to walk the app as another account, sign in as `e2e@example.com` and approve its organization first.
Set `SITE_ADMIN_EMAILS` in the root `.env` to name your own address instead ([security invariants](implementation/conventions/security-invariants.md)).

### Error Tracking (Off Locally)

The back end and the front end send their errors to Sentry only with a DSN ([error tracking](implementation/modules/error-tracking.md)).
`back-end/.env.example` leaves `SENTRY_DSN` blank, `front-end/.env.example` has `VITE_SENTRY_DSN` only as a comment, and the compose file sets neither DSN, so a local stack sends nothing, and each test suite clears its DSN, an exported `SENTRY_DSN` or `VITE_SENTRY_DSN`, before any test runs.
Leave both unset locally: a DSN is production's project, and a local error sent there is an error Daniel is emailed about.

### Backend Structure

- **API Routes**: Defined in `back-end/app.py`
- **API Modules**: `back-end/api/` (users, markets, market_actions, organizations, permissions, applications, applicants, applicant_auth, added_vendors, attendance, door, placements, payments, vendor_check_in, vendor_export, vendor_info, discord_connection, and the floorplan modules)
- **Assignment Logic**: `back-end/assignment/assignment.py`
- **Data Types**: `back-end/datatypes.py` (Pydantic models)
- **Phase Guards**: `back-end/guards.py` (every precondition for every market phase transition)
- **Market Documents**: `back-end/market_documents.py` (canonical market document form - camelCase keys + stored slug - and the migration markers the app boots on)
- **Database Config**: `back-end/db_config.py` (MongoDB connection)

### Frontend Structure

- **Views**: `front-end/src/views/`
- **Components**: `front-end/src/components/`
- **API Client**: `front-end/src/utils/api.ts`
- **Router**: `front-end/src/router/index.ts`

### Important Files

- **Backend Config**: `back-end/app.py` (Flask app configuration)
- **Frontend Config**: `front-end/vite.config.ts` (Vite proxy settings)
- **Environment**: `back-end/.env` (loaded by `back-end/utils/env_file.py`) and `front-end/.env` (read by Vite); copy each from its template, [`back-end/.env.example`](../back-end/.env.example) and [`front-end/.env.example`](../front-end/.env.example)
- **Docker Compose**: [`docker-compose.yml`](../docker-compose.yml) (Service orchestration)

### Assignment CSV Download

- `GET /markets/<market_id>/assignment-csv` builds the CSV in memory and returns it as an
  attachment; the browser saves it wherever downloads go.
- Reached from the market's **Assignment** tab in the UI.
- Nothing is written to the server's disk. A `csv_exports` directory used to be created and
  mounted for this; nothing ever wrote to it, and it is gone.

### Generate Shared Market Contract

Use the schema utility to regenerate the backend/frontend contract declaration directly from backend Pydantic contract types.

1. Run from the repository root:
   ```bash
   python back-end/generate_market_schema.py \
     --output docs/schema.d.ts
   ```
2. The generated contract will be written to:
   - `docs/schema.d.ts`

## Next Steps

Once the application is running:

1. Read `AGENTS.md` for this codebase's sharp edges before changing markets, phases or secrets
2. Read [the tracker contract](./agents/issue-tracker.md) for where the backlog lives and what is built and what is planned
3. Explore the API endpoints via the browser dev tools Network tab
4. Run the test suites, documented in [TESTING.md](./TESTING.md)

## Additional Resources

- **Flask Documentation**: [https://flask.palletsprojects.com/](https://flask.palletsprojects.com/)
- **Vue 3 Documentation**: [https://vuejs.org/](https://vuejs.org/)
- **MongoDB Documentation**: [https://docs.mongodb.com/](https://docs.mongodb.com/)
- **Vite Documentation**: [https://vitejs.dev/](https://vitejs.dev/)

---

**Happy Coding!** 🚀
