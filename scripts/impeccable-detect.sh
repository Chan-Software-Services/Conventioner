#!/usr/bin/env bash
#
# Impeccable's `detect` CLI (https://github.com/pbakaus/impeccable), run against the front end's Vite
# dev server and its source: a deterministic detector of slop and quality rules, with no model behind
# it. Rules that read a rendered page (contrast, tiny text, a layout that overflows) need a browser,
# so it scans URLs; front-end/src it also reads as text, which puts a finding on its file and line.
# It reports, then judges. A report never fails on a finding, only on what stops it or makes it
# untrustworthy: no front-end packages, no pinned engine for the platform, an install that fails or is
# not the pinned build, or a dev server that does not start. A scan it could not make only warns, and
# says so. `--judge` then reads a report's directory and fails on a finding of a rule in FAILING_RULES.
#
# CI's `impeccable-detect` job (.github/workflows/test.yml) runs both with --github; run them by hand
# from anywhere in the repository, a report after `npm ci` in front-end/
# (docs/implementation/testing/impeccable-detect.md):
#
#   scripts/impeccable-detect.sh [--github] [--out <directory>]
#   scripts/impeccable-detect.sh [--github] --judge <directory>
#
#   --github         also write each finding as a GitHub Actions annotation to stdout
#   --out <dir>      keep each scan's JSON and the engine's rule list (rules.json) there
#                    (default: a temporary directory that is removed)
#   --judge <dir>    install and start nothing: read the JSON a report kept there, and fail on a
#                    finding of a failing rule, a source scan that was not made, or a rule list that
#                    is not there or lacks a failing rule
#
# What it installs and runs, all of it checked on the first run (the evidence is in the PR that added
# this file): the npm package `impeccable` at the exact version below, a 10 KB Node launcher with no
# install scripts, whose optional dependency `@impeccable/cli-<os>-<arch>` is the engine, a static
# binary. This script installs with --ignore-scripts, runs the binary the launcher would run only
# after its sha256 matches the table below, and sets the launcher's own environment switches so
# that nothing is downloaded, no telemetry is sent and no update is looked up. It also blanks the
# front end's Turnstile site key and Sentry DSN for the dev server, whatever front-end/.env holds, so
# the scan loads only the dev server on 127.0.0.1.
#
# To bump the pin: set IMPECCABLE_VERSION, read the engine version and the digests of the new
# package's `skill/scripts/engine-checksums.txt` (npm pack impeccable@<version>), and replace each
# row of pinned_sha256 below; never take a digest from the package this script installs.

set -euo pipefail

IMPECCABLE_VERSION="4.13.16"
# The engine the package above pins as its optional dependency, and its sha256 per platform.
ENGINE_VERSION="0.1.51"
# A function with a case, not an associative array: macOS's /bin/bash is 3.2, which has none.
pinned_sha256() {
  case "$1" in
    darwin-arm64) echo 4259718ccdbf4152b70dc0fada0e7242479046fc579e5fb3f8f7841db373e1f4 ;;
    darwin-x64) echo a40aac34a2b8bdfc213b93278bd2301a891729c3514c6f35ab03d855ec505ef2 ;;
    linux-arm64) echo 7e46fd579493d0c9c99af8b86c8efde4dacd423d88597fa4db18847a5bf39177 ;;
    linux-x64) echo 0354725e3ddf16801514decb27d0a21d41c2451b524608065f07689cfa57c3d8 ;;
  esac
}

# The pages a signed-out visitor and the component library show without a back end, each scanned at
# a desktop and a phone width.
PAGES=(/login /reset-password-request /dev/components)
VIEWPORTS=(1280x800 390x844)
PORT="${IMPECCABLE_PORT:-5199}"

FAILING_RULES=(
  side-tab
  border-accent-on-rounded
  gradient-text
  radial-halo
  radial-spotlight-glow
  repeating-stripes-gradient
  design-system-font
  kicker-above-heading
  hero-eyebrow-chip
  all-caps-body
  nested-cards
  em-dash-overuse
  marketing-buzzword
)

print_help() {
  cat <<'EOF'
Usage:
  scripts/impeccable-detect.sh [--github] [--out <directory>]
  scripts/impeccable-detect.sh [--github] --judge <directory>

Run Impeccable's detect CLI over front-end/src and against the front end's Vite dev server, from
anywhere in the repository. A report never fails on a finding; --judge does.
A report needs npm ci in front-end/ first; its page scans also need an installed Chrome, Chromium
or Edge.

  --github         also write each finding as a GitHub Actions annotation to stdout
  --out <dir>      keep each scan's JSON and the engine's rule list (rules.json) there
                   (default: a temporary directory that is removed)
  --judge <dir>    install and start nothing: read the JSON a report kept there, and fail on a
                   finding of a failing rule, a source scan that was not made, or a rule list that
                   is not there or lacks a failing rule
  -h, --help       print this and exit

  IMPECCABLE_PORT  the dev server's port (default 5199)
EOF
}

usage() {
  echo "usage: scripts/impeccable-detect.sh [--github] [--out <directory> | --judge <directory>]" >&2
  exit 64
}

github=false
out=""
judge=""
while [ $# -gt 0 ]; do
  case "$1" in
    --github) github=true ;;
    --out)
      out="${2:?--out needs a directory}"
      shift
      ;;
    --judge)
      judge="${2:?--judge needs a directory}"
      shift
      ;;
    -h | --help)
      print_help
      exit 0
      ;;
    *) usage ;;
  esac
  shift
done

if [ -n "$out" ] && [ -n "$judge" ]; then
  usage
fi

if [ -n "$out" ]; then
  mkdir -p "$out"
  out="$(cd "$out" && pwd)"
fi

case "$judge" in
  "" | /*) ;;
  *) judge="$PWD/$judge" ;;
esac

root="$(git rev-parse --show-toplevel)"
cd "$root"

# A scan's JSON is a list of findings; anything else is a scan not made. Each finding becomes an
# annotation, from that same JSON, so the annotations, the summary and the artifact are one scan. A
# source finding names its file by an absolute path, which an annotation wants from the repository root.
# shellcheck disable=SC2016 # JavaScript's own template literals, not the shell's
shared_js='
const fs = require("fs");
const path = require("path");
const isList = (v) => Array.isArray(v) && v.every((f) => f !== null && typeof f === "object");
const data = (v) => String(v ?? "").replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const prop = (v) => data(v).replace(/:/g, "%3A").replace(/,/g, "%2C");
const sourceFile = (f) => (path.isAbsolute(f.file ?? "") ? path.relative(process.cwd(), f.file) : "");
const selected = (f) => (f.selector ? ` (${f.selector})` : "");
const annotation = (level, f, label) => {
  const place = sourceFile(f) ? `file=${prop(sourceFile(f))},line=${prop(f.line)},` : "";
  return `::${level} ${place}title=${prop(`Impeccable ${f.name ?? f.antipattern}, ${label}`)}::${data(`[${f.antipattern}] ${f.snippet ?? ""}${selected(f)}\n${f.description ?? ""}`)}`;
};
'
# shellcheck disable=SC2016
findings_js="$shared_js"'
const [file, mode, label] = process.argv.slice(1);
const findings = JSON.parse(fs.readFileSync(file, "utf8"));
if (!isList(findings)) process.exit(1);
if (mode === "count") { console.log(findings.length); process.exit(0); }
for (const f of findings) console.log(annotation("notice", f, label));
'
# shellcheck disable=SC2016
judge_js="$shared_js"'
const [dir, github, rules, ...scans] = process.argv.slice(1);
const failing = rules.split(" ");
const read = (name) => {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf8"));
    return isList(value) ? value : null;
  } catch {
    return null;
  }
};
const problems = [];
const catalog = read("rules");
if (!catalog) problems.push("rules.json is missing or not a list of rules: the failing rules cannot be checked against the pinned build");
else
  for (const rule of failing)
    if (!catalog.some((entry) => entry.id === rule)) problems.push(`rules.json lists no rule ${rule}: the pinned build has no such rule, so it could never fail anything`);
if (!read("src")) problems.push("src.json is missing or not a list of findings: the source scan was not made, so front-end/src was not judged");
for (const problem of problems) console.log(github === "true" ? `::error title=Impeccable not judged::${data(problem)}` : problem);
const found = [];
for (let i = 0; i < scans.length; i += 2) {
  const [name, label] = scans.slice(i, i + 2);
  for (const f of read(name) ?? []) {
    if (!failing.includes(f.antipattern)) continue;
    const where = sourceFile(f) ? `${sourceFile(f)}:${f.line}` : label;
    const what = `[${f.antipattern}] ${f.snippet ?? ""}${selected(f)}`.replace(/\s+/g, " ");
    found.push(`${where}: \`${what.replace(/`/g, "\x27")}\``);
    console.log(github === "true" ? annotation("error", f, label) : `${where}: ${what}`);
  }
}
const heading = "Impeccable detect, the rules that fail";
console.log(`${heading}: ${found.length} findings`);
const listed = [...problems, ...found].map((line) => `- ${line}`);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${heading}\n\n${listed.join("\n") || "none"}\n\n`);
process.exitCode = listed.length ? 1 : 0;
'

scan_name() {
  echo "${1#/}-$2" | tr '/' '-'
}

# Each scan's JSON name and what its annotations call it, in pairs.
scans=(src source)
for page in "${PAGES[@]}"; do
  for viewport in "${VIEWPORTS[@]}"; do
    scans+=("$(scan_name "$page" "$viewport")" "$page at $viewport")
  done
done

if [ -n "$judge" ]; then
  exec node -e "$judge_js" "$judge" "$github" "${FAILING_RULES[*]}" "${scans[@]}"
fi

# A report that stops early must not leave the judge an earlier run's scans in a reused directory.
if [ -n "$out" ]; then
  rm -f "$out/rules.json"
  for ((i = 0; i < ${#scans[@]}; i += 2)); do
    rm -f "$out/${scans[i]}.json"
  done
fi

if [ ! -d front-end/node_modules ]; then
  echo "front-end/node_modules is missing: run npm ci in front-end/ first" >&2
  exit 1
fi

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) target=linux-x64 ;;
  Linux-aarch64 | Linux-arm64) target=linux-arm64 ;;
  Darwin-arm64) target=darwin-arm64 ;;
  Darwin-x86_64) target=darwin-x64 ;;
  *)
    echo "no pinned Impeccable engine for $(uname -s) $(uname -m)" >&2
    exit 1
    ;;
esac

work="$(mktemp -d)"
server_pid=""
cleanup() {
  if [ -n "$server_pid" ]; then
    kill "$server_pid" 2>/dev/null || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT

if [ -z "$out" ]; then
  out="$work/reports"
  mkdir -p "$out"
fi

# The install: no lifecycle script runs, and only the pinned launcher and its one engine package
# come, each by the version the launcher's own package.json pins.
npm install --prefix "$work/pkg" --ignore-scripts --no-audit --no-fund --no-package-lock \
  "impeccable@$IMPECCABLE_VERSION" >"$work/npm.log" 2>&1 || {
  cat "$work/npm.log" >&2
  echo "::error::npm could not install impeccable@$IMPECCABLE_VERSION"
  exit 1
}
engine="$work/pkg/node_modules/@impeccable/cli-$target/bin/impeccable"
if [ ! -f "$engine" ]; then
  echo "::error::impeccable@$IMPECCABLE_VERSION installed no engine for $target"
  exit 1
fi
actual="$( (sha256sum "$engine" 2>/dev/null || shasum -a 256 "$engine") | cut -d' ' -f1)"
if [ "$actual" != "$(pinned_sha256 "$target")" ]; then
  echo "::error::The $target engine's sha256 is not the pinned one for $ENGINE_VERSION"
  exit 1
fi
chmod +x "$engine"

# The engine writes only under $HOME (a browser profile per scan), and a download cache it never
# fills here, so both sit in the temporary directory.
export HOME="$work/home"
mkdir -p "$HOME"
export IMPECCABLE_HOME="$HOME/.impeccable"
export IMPECCABLE_OFFLINE=1
export IMPECCABLE_NO_TELEMETRY=1
export IMPECCABLE_NO_UPDATE_CHECK=1
export DO_NOT_TRACK=1

total=0
unscanned=0
summary=""
not_scanned() {
  unscanned=$((unscanned + 1))
  echo "::warning title=Impeccable detect::${1//\`/} could not be scanned ($2)"
  summary="$summary- $1: not scanned ($3)"$'\n'
}
# One scan: $1 names its JSON in $out, $2 is what its annotations call it, $3 what its summary line
# calls it, and the rest is what the engine scans.
scan() {
  local name="$1" label="$2" heading="$3" status=0 count
  shift 3
  "$engine" detect --json "$@" >"$out/$name.json" 2>"$out/$name.err" || status=$?
  if [ "$status" -ne 0 ] && [ "$status" -ne 2 ]; then
    mv "$out/$name.json" "$out/$name.out"
    not_scanned "$heading" "exit $status: $(head -c 300 "$out/$name.err" | tr '\n' ' ')" "exit $status"
    return
  fi
  if ! count="$(node -e "$findings_js" "$out/$name.json" count 2>/dev/null)"; then
    not_scanned "$heading" "exit $status, its output is not a list of findings" "no list of findings"
    return
  fi
  total=$((total + count))
  summary="$summary- $heading: $count findings"$'\n'
  if [ "$github" = true ]; then
    node -e "$findings_js" "$out/$name.json" annotate "$label"
  fi
}

# Every scan runs from the repository root, so DESIGN.md is loaded: the detector reads its rules
# against it. The source needs no browser and no dev server, and a test file holds smells as its
# fixtures, so it is every entry of src but the tests.
"$engine" detect --list-rules --json >"$out/rules.json" 2>"$out/rules.err" ||
  echo "::warning title=Impeccable detect::the engine's rules could not be listed ($(head -c 300 "$out/rules.err" | tr '\n' ' '))"
sources=()
for entry in front-end/src/*; do
  [ "$entry" = front-end/src/__tests__ ] || sources+=("$entry")
done
scan src source "\`front-end/src\`, source" "${sources[@]}"

# The browser: the engine finds an installed Chrome, Chromium or Edge by itself; a runner's Chrome
# cannot start its sandbox, so CI asks (IMPECCABLE_CHROME_NO_SANDBOX=1) for one that does not use it:
# a browser that loads only this repository's own dev server, on 127.0.0.1.
if [ "${IMPECCABLE_CHROME_NO_SANDBOX:-}" = 1 ]; then
  chrome="${IMPECCABLE_BROWSER:-}"
  if [ -z "$chrome" ]; then
    for candidate in google-chrome google-chrome-stable chromium chromium-browser; do
      if command -v "$candidate" >/dev/null 2>&1; then
        chrome="$(command -v "$candidate")"
        break
      fi
    done
  fi
  if [ -n "$chrome" ]; then
    printf '#!/bin/sh\nexec "%s" --no-sandbox "$@"\n' "$chrome" >"$work/chrome"
    chmod +x "$work/chrome"
    export IMPECCABLE_BROWSER="$work/chrome"
  fi
fi

# The dev server, on loopback only. No back end: these pages render without one, and a request that
# would reach it fails fast, which the scan does not read. Vite reads front-end/.env, where a developer
# may keep a Turnstile test site key (a script from Cloudflare on /login) or a Sentry DSN; a variable
# of the process wins over the file, so each is set blank here.
# Vite's own file, exec'd, so the process this script stops is the server, not a launcher above it.
(cd front-end && VITE_TURNSTILE_SITE_KEY='' VITE_SENTRY_DSN='' DEV_SERVER_CACHE_DIR=node_modules/.vite-impeccable exec node node_modules/vite/bin/vite.js --host 127.0.0.1 --port "$PORT" --strictPort >"$work/vite.log" 2>&1) &
server_pid=$!
ready=false
for _ in $(seq 1 120); do
  if curl -fsS -o /dev/null "http://127.0.0.1:$PORT/login" 2>/dev/null; then
    ready=true
    break
  fi
  if ! kill -0 "$server_pid" 2>/dev/null; then
    break
  fi
  sleep 0.5
done
if [ "$ready" != true ]; then
  cat "$work/vite.log" >&2
  echo "::error::The Vite dev server did not answer on 127.0.0.1:$PORT"
  exit 1
fi

for page in "${PAGES[@]}"; do
  for viewport in "${VIEWPORTS[@]}"; do
    scan "$(scan_name "$page" "$viewport")" "$page at $viewport" "\`$page\` at $viewport" \
      --viewport "$viewport" "http://127.0.0.1:$PORT$page"
  done
done

echo "Impeccable detect $IMPECCABLE_VERSION (engine $ENGINE_VERSION): $total findings, $unscanned scans not made"
printf '%s' "$summary"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### Impeccable detect $IMPECCABLE_VERSION, report only"
    echo
    echo "$total findings across front-end/src and ${#PAGES[@]} pages at ${#VIEWPORTS[@]} widths; $unscanned scans not made."
    echo
    printf '%s' "$summary"
  } >>"$GITHUB_STEP_SUMMARY"
fi
