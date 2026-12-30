#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/seed_fixture.sh [--primary]

Empties the running stack's database and seeds the fixtures the E2E suite uses.
It never starts a stack.

The stack is the one that COMPOSE_PROJECT_NAME with TH_BACKEND_PORT,
TH_FRONTEND_PORT and TH_MONGO_PORT name (as th-compose.sh ports exports them),
else the treehouse slot's that the checkout sits in. Without either, pass
--primary. Otherwise it refuses.

Options:
  --primary    the default stack: the primary checkout's, or CI's; refused from a
               slot, and when any of the four variables is set
  -h, --help   print this help

Environment:
  TEST_EMAIL, TEST_PASSWORD       the fixture organizer's sign-in
  NO_ORG_EMAIL, NO_ORG_PASSWORD   the sign-in of the user with no organization

Requires: the stack already running.
EOF
}

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
TEST_EMAIL="${TEST_EMAIL:-e2e@example.com}"
TEST_PASSWORD="${TEST_PASSWORD:-e2epassword123}"
# Verified user deliberately left without any organization, so e2e can exercise
# the zero-org state of the market-creation org picker.
NO_ORG_EMAIL="${NO_ORG_EMAIL:-e2e-noorg@example.com}"
NO_ORG_PASSWORD="${NO_ORG_PASSWORD:-e2enoorg123}"

# ── Which stack: told, never guessed ──
# This resets the stack's database before it seeds it, so it seeds only a stack it was told, by the
# rule scripts/lib/stack-identity.sh holds, which says the order it reads and when it refuses.
refuse() {
  echo "seed_fixture: $1 - refusing to guess, since this resets the stack's database." >&2
  echo "  A team worker: ~/agent-team/bin/team-stack seed, which seeds the worktree's stack; team-stack up seeds a new one itself." >&2
  echo "  For a stack a person started with th-compose.sh: eval \"\$(scripts/th-compose.sh ports)\" first, which exports" >&2
  echo "    COMPOSE_PROJECT_NAME, TH_MONGO_PORT, TH_BACKEND_PORT and TH_FRONTEND_PORT." >&2
  echo "  In a treehouse worktree: run this checkout's own scripts/seed_fixture.sh, with none of them set." >&2
  echo "  For the default stack (the primary checkout's, or CI's): pass --primary, from that checkout," >&2
  echo "    never a treehouse slot, with none of them set." >&2
  exit 2
}

PRIMARY=false
for arg in "$@"; do
  case "$arg" in
    -h | --help)
      usage
      exit 0
      ;;
    --primary) PRIMARY=true ;;
    *)
      echo "seed_fixture: unknown argument: $arg (usage: seed_fixture.sh [--primary])" >&2
      exit 2
      ;;
  esac
done

# shellcheck source-path=SCRIPTDIR source=lib/stack-identity.sh
source "$SCRIPT_DIR/lib/stack-identity.sh"
stack_identity "$PROJECT_DIR" "$PRIMARY"

BACKEND_URL="https://127.0.0.1:${BACKEND_PORT}"
FRONTEND_URL="http://127.0.0.1:${FRONTEND_PORT}"

COOKIE_JAR="$(mktemp "${TMPDIR:-/tmp}/conventioner_seed.XXXXXX")"

cleanup() {
  rm -f "$COOKIE_JAR"
}
trap cleanup EXIT

echo "=== Conventioner Seed Fixture ==="
echo ""

# ── 1. The stack must already run ──
# This seeds a stack and never starts one: whatever started the stack owns it, and a stack this
# script brought up would belong to nobody (it used to, so a seed after a refused or forgotten start
# left a stack its owner's tools could neither use nor remove).
echo "[1/4] Checking the stack runs..."
cd "$PROJECT_DIR"
if ! "${DOCKER_CMD[@]}" ps --format '{{.Service}}' 2>/dev/null | grep -qx 'backend'; then
  echo "seed_fixture: the stack's back end is not running - start the stack first ($SHOWN_CMD up -d), then seed; this script never starts one." >&2
  exit 3
fi
echo "  Stack running."

echo "  Waiting for backend..."
READY=false
for _ in $(seq 1 60); do
  if curl -k -s -o /dev/null -w '%{http_code}' "$BACKEND_URL/" 2>/dev/null | grep -qE '^(200|404|401)'; then
    READY=true
    echo "  Backend ready."
    break
  fi
  sleep 1
done
if [ "$READY" != true ]; then
  echo "seed_fixture: the back end at $BACKEND_URL/ did not answer within 60 seconds; nothing was reset. Read its logs ($SHOWN_CMD logs backend)." >&2
  exit 3
fi

# ── 2. Create test users ──
echo "[2/4] Creating test users ($TEST_EMAIL, $NO_ORG_EMAIL)..."
"${DOCKER_CMD[@]}" exec -T backend python /app/reset_database.py 2>&1 | sed 's/^/  /'
"${DOCKER_CMD[@]}" exec -T backend python /app/create_test_user.py "$TEST_EMAIL" "$TEST_PASSWORD" 2>&1 | sed 's/^/  /'
"${DOCKER_CMD[@]}" exec -T backend python /app/create_test_user.py "$NO_ORG_EMAIL" "$NO_ORG_PASSWORD" 2>&1 | sed 's/^/  /'

# ── 3. Login and get session ──
echo "[3/4] Logging in..."
LOGIN_RESPONSE=$(curl -k -s -c "$COOKIE_JAR" \
  -X POST "$BACKEND_URL/login" \
  -H "Content-Type: application/json" \
  -d "{\"email\": \"$TEST_EMAIL\", \"password\": \"$TEST_PASSWORD\"}")
echo "  $LOGIN_RESPONSE"

USER_ID=$(echo "$LOGIN_RESPONSE" | python3 -c "import sys,json; print(json.load(sys.stdin)['user_data']['id'])" 2>/dev/null || echo "")
if [ -z "$USER_ID" ]; then
  echo "  ERROR: Could not extract user ID from login response"
  exit 1
fi
echo "  User ID: $USER_ID"

# ── 3b. Create test organization ──
echo "[3b/4] Setting up test organization..."
ORG_CHECK=$(curl -k -s -b "$COOKIE_JAR" \
  -X GET "$BACKEND_URL/organizations")
ORG_COUNT=$(echo "$ORG_CHECK" | python3 -c "import sys,json; print(len(json.load(sys.stdin).get('organizations', [])))" 2>/dev/null || echo "0")
if [ "$ORG_COUNT" -eq 0 ]; then
  ORG_RESPONSE=$(curl -k -s -b "$COOKIE_JAR" \
    -X POST "$BACKEND_URL/organizations" \
    -H "Content-Type: application/json" \
    -d "{\"name\": \"Seed Test Org\"}")
  echo "  $ORG_RESPONSE"
  ORG_ID=$(echo "$ORG_RESPONSE" | python3 -c "import sys,json; print(json.load(sys.stdin)['organization_id'])" 2>/dev/null || echo "")
  if [ -z "$ORG_ID" ]; then
    echo "  ERROR: Could not create test organization"
    exit 1
  fi
  echo "  Organization ID: $ORG_ID"
else
  echo "  User already has $ORG_COUNT organization(s), skipping creation."
  ORG_ID=$(echo "$ORG_CHECK" | python3 -c "import sys,json; print(json.load(sys.stdin)['organizations'][0]['id'])" 2>/dev/null || echo "")
  if [ -z "$ORG_ID" ]; then
    echo "  ERROR: Could not extract existing organization ID"
    exit 1
  fi
  echo "  Organization ID: $ORG_ID"
fi

# ── 4. Create a market ──
echo "[4/4] Creating market..."
MARKET_NAME="Seed Market $(date +%H%M%S)"
CREATE_RESPONSE=$(curl -k -s -b "$COOKIE_JAR" \
  -X POST "$BACKEND_URL/markets" \
  -H "Content-Type: application/json" \
  -d "{
    \"name\": \"$MARKET_NAME\",
    \"creationDate\": \"$(date -u +%Y-%m-%dT%H:%M:%SZ)\",
    \"organizationId\": \"$ORG_ID\"
  }")
echo "  $CREATE_RESPONSE"

MARKET_ID=$(echo "$CREATE_RESPONSE" | python3 -c "import sys,json; print(json.load(sys.stdin)['market_id'])" 2>/dev/null || echo "")
if [ -z "$MARKET_ID" ]; then
  echo "  ERROR: Could not extract market ID from create response"
  exit 1
fi
echo "  Market ID: $MARKET_ID"

# ── Done ──
echo ""
echo "=== Seed complete ==="
echo "Frontend:  $FRONTEND_URL"
echo "Backend:   $BACKEND_URL"
echo "Email:     $TEST_EMAIL"
echo "Password:  $TEST_PASSWORD"
echo "No-org:    $NO_ORG_EMAIL / $NO_ORG_PASSWORD (verified, belongs to no organization)"
echo "Market ID: $MARKET_ID"
echo ""
echo "Next: open $FRONTEND_URL/login and log in to configure the market."
