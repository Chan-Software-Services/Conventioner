#!/usr/bin/env bash
set -euo pipefail

PLAYWRIGHT_VERSION=1.65.1
IMAGE="mcr.microsoft.com/playwright:v$PLAYWRIGHT_VERSION-noble@sha256:1507cbfc550a63a6b7396791ca4f00df17beb56342d2447b3f106c306f525579"
NAME=conventioner-playwright-server
LONGEST_RUN_SECONDS=3600
FRONT_END="$(cd "$(dirname "${BASH_SOURCE[0]}")/../front-end" && pwd)"

say() { echo "screenshots: $*" >&2; }
fail() {
  say "ERROR: $*"
  exit 1
}

command -v docker >/dev/null || fail "docker is not on PATH."

INSTALLED="$(node -p 'require(process.argv[1]).version' "$FRONT_END/node_modules/@playwright/test/package.json")"
[ "$INSTALLED" = "$PLAYWRIGHT_VERSION" ] ||
  fail "@playwright/test is $INSTALLED and the image is for $PLAYWRIGHT_VERSION: move the version and the digest here together, then update the baselines."

STARTED=$SECONDS
docker image inspect "$IMAGE" >/dev/null 2>&1 || docker pull --quiet "$IMAGE" >&2
say "the image was ready in $((SECONDS - STARTED))s"
if [ "${1:-}" = pull ]; then
  exit 0
fi

SECRET="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
STARTED=$SECONDS
CONTAINER="$(docker run --detach --rm --init --name "$NAME" \
  --label "io.github.chanjdaniel.team.owner=${TEAM_OWNER:-}" \
  --label "io.github.chanjdaniel.team.task=${TEAM_TASK:-}" \
  --label "io.github.chanjdaniel.team.kind=${TEAM_KIND:-}" \
  --label "io.github.chanjdaniel.team.worktree=${TEAM_WORKTREE:-}" \
  --label "io.github.chanjdaniel.team.expires=${TEAM_EXPIRES:-}" \
  --user pwuser --workdir /home/pwuser \
  --shm-size 1g --cpus 2 --memory 2g \
  --publish 127.0.0.1::3000 \
  "$IMAGE" timeout "$LONGEST_RUN_SECONDS" \
  npx -y "playwright@$PLAYWRIGHT_VERSION" run-server --port 3000 --host 0.0.0.0 --path "/$SECRET")" ||
  fail "the container did not start; $NAME runs one at a time, so another run may hold the name."

trap 'docker rm --force "$CONTAINER" >/dev/null 2>&1 || true' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

PUBLISHED="$(docker port "$CONTAINER" 3000/tcp)"
PORT="${PUBLISHED##*:}"
[[ "$PORT" =~ ^[0-9]+$ ]] || fail "Docker published no port for $NAME (it said: $PUBLISHED)."

READY=false
for _ in $(seq 1 120); do
  if docker logs "$CONTAINER" 2>&1 | grep -q 'Listening on'; then
    READY=true
    break
  fi
  sleep 1
done
[ "$READY" = true ] || {
  docker logs --tail 20 "$CONTAINER" >&2 || true
  fail "Playwright's server did not start within 120 seconds."
}
say "Playwright's server answered in $((SECONDS - STARTED))s on 127.0.0.1:$PORT"

cd "$FRONT_END"
STARTED=$SECONDS
STATUS=0
PW_TEST_CONNECT_WS_ENDPOINT="ws://127.0.0.1:$PORT/$SECRET" \
  PW_TEST_CONNECT_EXPOSE_NETWORK='<loopback>' \
  npx playwright test --config playwright.screenshots.config.ts "$@" || STATUS=$?
say "the screenshots took $((SECONDS - STARTED))s and ended $STATUS"
exit "$STATUS"
