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

if [ -d "$app_dir/flask_session" ]; then
    chown -R "$owner:$group" "$app_dir/flask_session" 2>/dev/null || true
    chmod -R 755 "$app_dir/flask_session" 2>/dev/null || true
fi

if [ "$owner" = 0 ]; then
    exec "$@"
fi

getent passwd "$owner" >/dev/null || set -- env HOME=/tmp "$@"
exec gosu "$owner:$group" "$@"
