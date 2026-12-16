#!/usr/bin/env bash
#
# Point the Docker daemon at a mirror of Docker Hub, so a CI job's pulls of Docker Hub's public images
# (mongo, mongo-express, and the python and node an image is built FROM) are answered by the mirror
# and not counted against Docker Hub's limit on anonymous pulls, which a GitHub-hosted runner shares
# with every other job on its address and which answered a run's pulls with 429 Too Many Requests.
#
# Usage, on a CI runner, before the job's first pull or build:
#     scripts/use-docker-hub-mirror.sh [mirror-url]          # default https://mirror.gcr.io
#
# The mirror is Google's public pull-through cache of Docker Hub's popular images: it needs no
# account and no secret. The daemon asks it first for every image on Docker Hub, built from or pulled,
# and asks Docker Hub itself only for an image the mirror cannot give. It puts the mirror first in
# /etc/docker/daemon.json's registry-mirrors (DAEMON_JSON), keeping what else is there, restarts the
# daemon with sudo, and fails unless the daemon then reports the mirror, since a daemon that ignored
# it would send every pull to Docker Hub and the run would fail later, with a 429, for a reason that
# is no longer on screen.
#
# Not for a developer's machine: it rewrites the daemon's own settings. Local stacks pull from Docker
# Hub as they always did.
#
# Requires: jq, sudo and systemd, as a GitHub-hosted ubuntu runner has.
#
set -euo pipefail

MIRROR="${1:-https://mirror.gcr.io}"
DAEMON_JSON="${DAEMON_JSON:-/etc/docker/daemon.json}"

fail() {
  echo "use-docker-hub-mirror: ERROR: $*" >&2
  exit 1
}

command -v jq >/dev/null || fail "jq is not on PATH."

held='{}'
if [ -s "$DAEMON_JSON" ]; then
  held="$(cat "$DAEMON_JSON")"
fi

new="$(mktemp)"
trap 'rm -f "$new"' EXIT
jq --arg mirror "$MIRROR" '."registry-mirrors" = ([$mirror] + ((."registry-mirrors" // []) - [$mirror]))' \
  <<<"$held" >"$new"
sudo install -D -m 644 "$new" "$DAEMON_JSON"
sudo systemctl restart docker

reported="$(docker info --format '{{range .RegistryConfig.Mirrors}}{{.}}{{println}}{{end}}')"
case "$reported" in
  *"${MIRROR#*://}"*) ;;
  *) fail "the Docker daemon does not report $MIRROR as a registry mirror (it reports: ${reported:-none}); its pulls of Docker Hub's images would be anonymous." ;;
esac
echo "Docker Hub images are pulled through $MIRROR (the daemon's registry mirrors: $(tr '\n' ' ' <<<"$reported")), and from Docker Hub itself only when the mirror could not give one."
