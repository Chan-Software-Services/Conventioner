#!/usr/bin/env bash
#
# The no-mistakes gate's lint step: comment-check against origin/dev, then Prettier, ESLint and
# Stylelint, as the front end pins them, on the files the branch changes since origin/dev, the back
# end's ruff gate when the branch changes a back-end Python file or the gate's own files
# (docs/implementation/testing/ci-and-the-gate.md), and the check that no commit's Verified: trailer
# names a file that is no knowledge-graph node.
#
# Usage:
#     ./scripts/nm-lint.sh --prepare   # npm ci in front-end/, from the machine's npm cache, and the pinned ruff
#     ./scripts/nm-lint.sh             # lint the branch's changed front-end, docs and root Markdown
#
# The gate's run worktree holds tracked files only, so .no-mistakes.yaml's `prepare` runs this with
# --prepare once a run, before its first configured command, and its `lint` runs it without.
#
# Without a switch it first runs, from the repository root and on every branch, whatever it
# changes, `comment-check check --base origin/dev`, as CI's knowledge-graph job does: a new comment,
# or a file below its baseline line that the baseline does not record, fails it. A comment-check
# missing from PATH fails the run; one whose version is not COMMENT_CHECK_VERSION in
# .github/workflows/test.yml warns and runs on, since CI's pin is the authority.
# It then takes every file changed since the merge base with origin/dev that is still
# there (committed, staged, edited or new and not ignored) and is not a symlink, and runs from
# front-end/:
#   - Prettier's check, as format:check, on those under front-end/ and docs/ and the Markdown files
#     at the root (a file Prettier has no parser for, or .prettierignore names, is skipped);
#   - ESLint, as lint:check, on those under front-end/ it can read (a file its config ignores is
#     skipped);
#   - Stylelint, as lint:css, on the .css and .vue files under front-end/src/;
#   - scripts/ruff_gate.py, on the whole back end (its checks are about the whole file set: a
#     baseline of long lines), when the branch changes a .py file or ruff.toml or the baseline under
#     back-end/, or back-end/requirements-dev.in (which pins ruff), or the script itself, with the
#     ruff back-end/requirements-dev.in pins, through uv (else the ruff the machine's python
#     already has).
#   - scripts/knowledge_graph.py trailers, on every commit since that merge base, always: the same
#     check as the commit-msg hook (.githooks/commit-msg), which the gate's own push does not run.
# A tool whose config, or the front end's package.json or lockfile, the branch changes runs its
# whole npm script instead, as CI's frontend-lint-and-types does, since the change may reach any
# file. Each tool with files to check runs even after another fails (comment-check among them), and
# the run fails after the last when any of them failed.
# This script runs no type-check; CI runs it, and every one of these checks again, on the whole
# front end.
#
# Requires: Node.js 24.22.1 (.nvmrc): the one on PATH, else nvm's, else it fails; and, without
# --prepare, comment-check (agent-team's release; CI runs the version .github/workflows/test.yml
# pins, and another version only warns here); and, for the back end's ruff gate, uv or a python3
# that has the pinned ruff.
#
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: ./scripts/nm-lint.sh [--prepare]

Lints what the branch changed: the front-end, docs and root Markdown files, and
runs comment-check, the ruff gate and the Verified: trailer check.

Options:
  --prepare    only run npm ci in front-end/, from the machine's npm cache, and
               fetch the pinned ruff
  -h, --help   print this help

Requires: the Node.js that .nvmrc pins, the one on PATH, else nvm's; without
--prepare, comment-check; and, for the back end's ruff gate, uv or a python3
that has the pinned ruff.
EOF
}

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
FRONT_END="$REPO_ROOT/front-end"

fail() { echo "nm-lint: ERROR: $*" >&2; exit 1; }

PREPARE=false
case "${1:-}" in
  -h | --help)
    usage
    exit 0
    ;;
  "") ;;
  --prepare) PREPARE=true ;;
  *) fail "unknown argument: $1 (usage: nm-lint.sh [--prepare])" ;;
esac

# The pinned Node, from PATH or else from nvm, whose npm is then the pinned npm (engines.npm).
use_pinned_node() {
  local pinned found nvm_bin
  pinned="v$(cat "$REPO_ROOT/.nvmrc")"
  found="$(node --version 2>/dev/null)" || found="no Node"
  [[ "$found" == "$pinned" ]] && return 0
  nvm_bin="${NVM_DIR:-$HOME/.nvm}/versions/node/$pinned/bin"
  [[ -x "$nvm_bin/node" ]] || fail "Node is $found, not $pinned (.nvmrc), and nvm has no $pinned; run nvm install"
  echo "nm-lint: Node on PATH is $found; using nvm's $pinned"
  export PATH="$nvm_bin:$PATH"
}

# The ruff the dev lock pins, from the .in file that names it.
ruff_pin() {
  sed -n 's/^ruff==\([0-9][0-9.]*\)$/\1/p' "$REPO_ROOT/back-end/requirements-dev.in"
}

# Runs scripts/ruff_gate.py with that ruff: uv fetches it into its own cache, else the python3's own.
run_ruff_gate() {
  local pin
  pin="$(ruff_pin)"
  [[ -n "$pin" ]] || fail "back-end/requirements-dev.in pins no ruff"
  if command -v uv >/dev/null 2>&1; then
    uv run --no-project --quiet --with "ruff==$pin" python "$REPO_ROOT/scripts/ruff_gate.py"
  elif python3 -m ruff --version 2>/dev/null | grep -qx "ruff $pin"; then
    python3 "$REPO_ROOT/scripts/ruff_gate.py"
  else
    fail "the back end's ruff gate needs uv, or a python3 with ruff $pin"
  fi
}

if [[ "$PREPARE" == true ]]; then
  use_pinned_node
  cd "$FRONT_END"
  npm ci --engine-strict --prefer-offline --no-audit --no-fund
  # Warm uv's cache with the pinned ruff, so the lint step itself needs no network; a machine with
  # no uv has nothing to warm.
  if command -v uv >/dev/null 2>&1; then
    uv run --no-project --quiet --with "ruff==$(ruff_pin)" python -m ruff --version >/dev/null
  fi
  exit 0
fi

cd "$REPO_ROOT"

FAILED=()

command -v comment-check >/dev/null 2>&1 ||
  fail "comment-check is missing; install the version agent-team's bin/lib/tools.lock pins (team-doctor names it)"
PINNED_COMMENT_CHECK="$(sed -n 's/^[[:space:]]*COMMENT_CHECK_VERSION:[[:space:]]*\([^[:space:]#]*\).*/\1/p' \
  "$REPO_ROOT/.github/workflows/test.yml" | head -n 1)"
[[ -n "$PINNED_COMMENT_CHECK" ]] || fail "COMMENT_CHECK_VERSION is not in .github/workflows/test.yml"
FOUND_COMMENT_CHECK="$({ comment-check --version 2>/dev/null || true; } | sed -n '1s/^comment-check //p')"
if [[ "$FOUND_COMMENT_CHECK" != "$PINNED_COMMENT_CHECK" ]]; then
  echo "nm-lint: warning: comment-check is ${FOUND_COMMENT_CHECK:-of unknown version}, CI runs $PINNED_COMMENT_CHECK" >&2
fi
echo "nm-lint: comment-check check --base origin/dev"
comment-check check --base origin/dev || FAILED+=("comment-check")

BASE="$(git merge-base origin/dev HEAD)"

# A branch's commit whose Verified: trailer names no knowledge-graph node is refused here, as the
# commit-msg hook refuses it, by the one check (scripts/knowledge_graph.py trailers): once pushed,
# only a force-push cures it. It prints the node to name, and the run fails after the last tool.
python3 "$REPO_ROOT/scripts/knowledge_graph.py" trailers --base "$BASE" || FAILED+=("trailers")

# The changed files that are still there, each once, in path order.
CHANGED=()
while IFS= read -r -d '' path; do
  CHANGED+=("$path")
done < <(
  {
    git diff -z --name-only --diff-filter=d "$BASE"
    git ls-files -z --others --exclude-standard
  } | sort -zu
)

PRETTIER_FILES=()
ESLINT_FILES=()
STYLELINT_FILES=()
WHOLE_PRETTIER=false
WHOLE_ESLINT=false
WHOLE_STYLELINT=false
RUFF_GATE=false
for path in ${CHANGED[@]+"${CHANGED[@]}"}; do
  # Prettier refuses a symlink named on its command line, and format:check's globs pass over one.
  [[ -L "$path" ]] && continue
  case "$path" in
    front-end/package.json | front-end/package-lock.json)
      WHOLE_PRETTIER=true WHOLE_ESLINT=true WHOLE_STYLELINT=true ;;
    front-end/.prettierrc.json | front-end/.prettierignore) WHOLE_PRETTIER=true ;;
    front-end/eslint.config.ts | front-end/eslint/*) WHOLE_ESLINT=true ;;
    front-end/stylelint.config.js) WHOLE_STYLELINT=true ;;
  esac
  case "$path" in
    back-end/*.py | back-end/ruff.toml | back-end/ruff-e501-baseline.json | back-end/requirements-dev.in \
      | scripts/ruff_gate.py)
      RUFF_GATE=true ;;
  esac
  case "$path" in
    docs/*) PRETTIER_FILES+=("../$path") ;;
    front-end/*)
      local_path="${path#front-end/}"
      PRETTIER_FILES+=("$local_path")
      case "$local_path" in
        *.js | *.mjs | *.cjs | *.ts | *.mts | *.cts | *.tsx | *.vue) ESLINT_FILES+=("$local_path") ;;
      esac
      case "$local_path" in
        src/*.css | src/*.vue) STYLELINT_FILES+=("$local_path") ;;
      esac
      ;;
    */*) ;;
    *.md) PRETTIER_FILES+=("../$path") ;;
  esac
done

if [[ ${#PRETTIER_FILES[@]} -eq 0 && "$RUFF_GATE" == false ]]; then
  echo "nm-lint: no changed front-end, docs, root Markdown or back-end Python file to lint"
  if [[ ${#FAILED[@]} -gt 0 ]]; then
    echo "nm-lint: FAILED: ${FAILED[*]}" >&2
    exit 1
  fi
  exit 0
fi

if [[ "$RUFF_GATE" == true ]]; then
  echo "nm-lint: ruff gate on the back end"
  run_ruff_gate || FAILED+=("ruff")
fi

if [[ ${#PRETTIER_FILES[@]} -eq 0 ]]; then
  if [[ ${#FAILED[@]} -gt 0 ]]; then
    echo "nm-lint: FAILED: ${FAILED[*]}" >&2
    exit 1
  fi
  echo "nm-lint: OK"
  exit 0
fi

[[ -d "$FRONT_END/node_modules" ]] || fail "front-end/node_modules is missing; run scripts/nm-lint.sh --prepare"
use_pinned_node
cd "$FRONT_END"

# Runs one tool: its whole npm script when the branch changes its config, else the binary the front
# end pins on the files after its flags (the first <flag count> arguments), and nothing when there
# are none; a failure is noted, never fatal.
check() {
  local tool="$1" whole="$2" script="$3" flags="$4"
  shift 4
  if [[ "$whole" == true ]]; then
    echo "nm-lint: $tool: the branch changes its config, so npm run $script"
    npm run "$script" || FAILED+=("$tool")
  elif [[ $# -gt "$flags" ]]; then
    echo "nm-lint: $tool on $(($# - flags)) changed file(s)"
    "./node_modules/.bin/$tool" "$@" || FAILED+=("$tool")
  fi
}

check prettier "$WHOLE_PRETTIER" format:check 4 \
  --config .prettierrc.json --check --ignore-unknown "${PRETTIER_FILES[@]}"
check eslint "$WHOLE_ESLINT" lint:check 3 \
  --max-warnings 0 --no-warn-ignored ${ESLINT_FILES[@]+"${ESLINT_FILES[@]}"}
check stylelint "$WHOLE_STYLELINT" lint:css 3 \
  --max-warnings 0 --allow-empty-input ${STYLELINT_FILES[@]+"${STYLELINT_FILES[@]}"}

if [[ ${#FAILED[@]} -gt 0 ]]; then
  echo "nm-lint: FAILED: ${FAILED[*]}" >&2
  exit 1
fi
echo "nm-lint: OK"
