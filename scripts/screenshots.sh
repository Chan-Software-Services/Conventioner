#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"
FRONT_END="$PROJECT_DIR/front-end"
PICTURES=front-end/e2e/key-screens.spec.ts-snapshots
PIN=front-end/e2e/pinned-browser.json

usage() {
  echo "screenshots: $*" >&2
  echo "usage: scripts/screenshots.sh [--primary] [--update-snapshots] [--screen <name>]..." >&2
  exit 2
}

refuse() {
  echo "screenshots: $1 - refusing to guess which stack to draw." >&2
  echo "  A team worker: eval \"\$(~/agent-team/bin/team-stack env)\" first." >&2
  echo "  A person: run it from a treehouse slot, export the stack with" >&2
  echo "  eval \"\$(scripts/th-compose.sh ports)\", or pass --primary in the primary checkout." >&2
  exit 2
}

listed_screens() {
  (cd "$FRONT_END" && node --input-type=module -e \
    'import { keyScreens } from "./e2e/helpers/keyScreens.ts";
    for (const screen of keyScreens) console.log(screen.name);')
}

differing_from_the_commit() {
  git -C "$PROJECT_DIR" diff --name-only HEAD -- "$PICTURES" "$PIN" &&
    git -C "$PROJECT_DIR" ls-files --others --exclude-standard -- "$PICTURES"
}

among() {
  local wanted="$1"
  shift
  printf '%s\n' "$@" | grep -qxF -- "$wanted"
}

screen_pattern() {
  local IFS='|'
  echo " ($*)\$"
}

draw() {
  (cd "$FRONT_END" &&
    npx playwright test key-screens.spec.ts --project=chromium-serial --workers=1 "$@")
}

pin_the_installed_browser() {
  local image="mcr.microsoft.com/playwright:v$INSTALLED-noble" digest
  docker pull "$image"
  digest="$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$image" |
    sed -nE 's#^mcr\.microsoft\.com/playwright@(sha256:[0-9a-f]{64})$#\1#p')"
  if [ -z "$digest" ]; then
    echo "screenshots: $image names no digest to pin." >&2
    exit 1
  fi
  printf '{\n  "playwright": "%s",\n  "digest": "%s"\n}\n' "$INSTALLED" "${digest%%$'\n'*}" \
    >"$PROJECT_DIR/$PIN"
}

PRIMARY=false
UPDATE=false
CHOSEN=()
while [ $# -gt 0 ]; do
  case "$1" in
    --screen)
      [ -n "${2:-}" ] || usage "--screen takes a screen's name"
      CHOSEN+=("$2")
      shift 2
      ;;
    --update-snapshots)
      UPDATE=true
      shift
      ;;
    --primary)
      PRIMARY=true
      shift
      ;;
    *) usage "unknown argument: $1" ;;
  esac
done

if [ "$(uname -s)" != Linux ] || [ "$(uname -m)" != x86_64 ]; then
  echo "The key screens' pictures are made and checked on Linux x64 alone; CI checks them." >&2
  exit 1
fi

LISTED="$(listed_screens)"
mapfile -t SCREENS <<<"$LISTED"
for chosen in "${CHOSEN[@]}"; do
  among "$chosen" "${SCREENS[@]}" ||
    usage "unknown screen: $chosen (the screens: ${SCREENS[*]})"
done

PLAYWRIGHT_MOVED=false
if [ "$UPDATE" = true ]; then
  INSTALLED="$(cd "$FRONT_END" && node -p 'require("@playwright/test/package.json").version')"
  PINNED="$(cd "$FRONT_END" && node -p 'require("./e2e/pinned-browser.json").playwright')"
  if [ "$INSTALLED" != "$PINNED" ]; then
    PLAYWRIGHT_MOVED=true
    if [ "${#CHOSEN[@]}" -gt 0 ]; then
      usage "@playwright/test is $INSTALLED and the pictures were made with $PINNED:" \
        "every picture must be drawn again, so run it without --screen"
    fi
  fi
fi

# shellcheck source-path=SCRIPTDIR source=lib/stack-identity.sh
source "$SCRIPT_DIR/lib/stack-identity.sh"
stack_identity "$PROJECT_DIR" "$PRIMARY"

HEALTH="http://127.0.0.1:$FRONTEND_PORT/api/healthz"
if ! curl -fsS -o /dev/null --max-time 10 "$HEALTH"; then
  echo "screenshots: no stack answers $HEALTH, and this script starts none." >&2
  echo "  A team worker starts one with ~/agent-team/bin/team-stack up," >&2
  echo "  a person with scripts/th-compose.sh up -d." >&2
  exit 1
fi

export FRONTEND_PORT
export BACKEND_URL="https://127.0.0.1:$BACKEND_PORT"
if [ "$PRIMARY" = true ]; then
  container_of() { (cd "$PROJECT_DIR" && "${DOCKER_CMD[@]}" ps --format '{{.Name}}' "$1"); }
  E2E_MONGO_CONTAINER="$(container_of mongodb)"
  E2E_BACKEND_CONTAINER="$(container_of backend)"
  export E2E_MONGO_CONTAINER E2E_BACKEND_CONTAINER
else
  unset E2E_MONGO_CONTAINER E2E_BACKEND_CONTAINER
fi

if [ "$PLAYWRIGHT_MOVED" = true ]; then
  OLD_PIN="$(<"$PROJECT_DIR/$PIN")"
  trap 'printf "%s\n" "$OLD_PIN" >"$PROJECT_DIR/$PIN"' EXIT
  pin_the_installed_browser
fi

PICKED=()
if [ "${#CHOSEN[@]}" -gt 0 ]; then
  PICKED=(--grep "$(screen_pattern "${CHOSEN[@]}")")
fi

if [ "$UPDATE" = false ]; then
  draw "${PICKED[@]}"
  exit 0
fi

draw "${PICKED[@]}" --update-snapshots=changed
trap - EXIT

FILES="$(differing_from_the_commit)"
DIFFERING=()
REPEATED=()
PICTURE_DIFFERS=false
while IFS= read -r file; do
  [ -n "$file" ] || continue
  DIFFERING+=("$file")
  [ "$file" != "$PIN" ] || continue
  PICTURE_DIFFERS=true
  name="${file##*/}"
  name="${name%-*}"
  if among "$name" "${SCREENS[@]}" && ! among "$name" "${REPEATED[@]}"; then
    REPEATED+=("$name")
  fi
done <<<"$FILES"

if [ "$PICTURE_DIFFERS" = false ]; then
  echo "Every picture is the one already kept."
fi

if [ "${#REPEATED[@]}" -gt 0 ]; then
  echo "Drawing ${REPEATED[*]} 20 times over, to see the new pictures hold."
  REPEAT_REPORT="$(mktemp)"
  trap 'rm -f "$REPEAT_REPORT"' EXIT
  if ! draw --grep "$(screen_pattern "${REPEATED[@]}")" --repeat-each=20 2>&1 |
    tee "$REPEAT_REPORT"; then
    if grep -qE '\.png changed: [0-9]+ pixels differ' "$REPEAT_REPORT"; then
      echo "screenshots: a picture differed between repeats, so do not commit it." >&2
    else
      echo "screenshots: a repeat failed and no picture was reported as changed," \
        "a timeout for one. Read the failure above, and do not commit until 20 repeats pass." >&2
    fi
    exit 1
  fi
fi

if [ "${#DIFFERING[@]}" -gt 0 ]; then
  echo "Look at each of these before you commit it:"
  printf '  %s\n' "${DIFFERING[@]}"
fi
