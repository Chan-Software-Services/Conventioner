#!/bin/sh
set -e

app_dir="${APP_DIR:-/app}"
uid_map="${UID_MAP_FILE:-/proc/self/uid_map}"

owner="$(stat -c %u "$app_dir")"
group="$(stat -c %g "$app_dir")"

ordinary_user_behind_root="$(awk '$1 == 0 && $2 ~ /^[0-9]+$/ && $2 > 0 { print $2 }' "$uid_map" 2>/dev/null || true)"
if [ "$owner" = 0 ] && [ -z "$ordinary_user_behind_root" ]; then
    owner="$(id -u appuser)"
    group="$(id -g appuser)"
fi

set -- docker-entrypoint.sh "$@"

if [ "$owner" = 0 ]; then
    exec "$@"
fi

modules="$app_dir/node_modules"
if [ -d "$modules" ] && [ "$(stat -c %u "$modules")" != "$owner" ]; then
    find "$modules" -mindepth 1 -exec chown -h "$owner:$group" {} +
    chown "$owner:$group" "$modules"
fi

getent passwd "$owner" >/dev/null || set -- env HOME=/tmp "$@"
exec su-exec "$owner:$group" "$@"
