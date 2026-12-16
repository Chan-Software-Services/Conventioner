#!/usr/bin/env bash
#
# Pull the e2e stack's registry images, mongodb's and mongo-express's, for CI's e2e action
# (.github/actions/e2e-stack/action.yml), from the repository's top.
#
# A transient registry 500 on one of them once failed one shard outright, so the pull is tried
# 6 times, PULL_RETRY_SECONDS (10 unless set) apart; only this pull is retried, so a stack that
# genuinely fails to start fails the job at once. When every try fails and the last one's output
# carries Docker Hub's refusal for its limit on anonymous pulls (`toomanyrequests` or
# `429 Too Many Requests`, never a bare 429, which a layer's id can hold), it prints a GitHub
# annotation saying so: the daemon asks the mirror (scripts/use-docker-hub-mirror.sh) first and
# Docker Hub only for an image the mirror could not give, so nothing is wrong with the change.
#
# The last try's output is kept in registry-pull.log, under RUNNER_TEMP, else TMPDIR, else /tmp.
#
set -uo pipefail

PULL_RETRY_SECONDS="${PULL_RETRY_SECONDS:-10}"
log="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/registry-pull.log"

for attempt in 1 2 3 4 5 6; do
  docker compose pull mongodb mongo-express 2>&1 | tee "$log" && exit 0
  echo "docker compose pull failed (attempt $attempt of 6); retrying" >&2
  sleep "$PULL_RETRY_SECONDS"
done
if grep -qiE 'toomanyrequests|429 Too Many Requests' "$log"; then
  echo "::error::Docker Hub refused a pull for its limit on anonymous pulls (429 Too Many Requests): the mirror could not give the image, so the daemon asked Docker Hub itself. Nothing is wrong with the change."
fi
exit 1
