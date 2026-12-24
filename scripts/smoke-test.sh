#!/usr/bin/env bash
# smoke-test.sh — Pre-release smoke test for @storybook-astro packages
#
# Usage:
#   bash scripts/smoke-test.sh [astro-version] [scenario]
#
#   astro-version : 6 | 7 | both  (default: both)
#   scenario      : fresh | upgrade | both  (default: fresh)
#
# Examples:
#   bash scripts/smoke-test.sh          # all versions, fresh install
#   bash scripts/smoke-test.sh 7 fresh  # astro 7 only, fresh install
#   bash scripts/smoke-test.sh both upgrade
#
# The upgrade scenario installs the current @latest from npm first,
# verifies it works, then upgrades to the local tarball and verifies again.
# It requires the packages to already be published on npm (use after a beta publish).
#
# The `storybook dev` check needs Playwright's Chromium:
#   npx playwright install chromium

set -euo pipefail

export STORYBOOK_DISABLE_TELEMETRY=1

ASTRO_VERSION="${1:-both}"
SCENARIO="${2:-fresh}"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK_ROOT="$(mktemp -d /tmp/sb-smoke-XXXXXX)"
FRAMEWORK_TGZ=""
RENDERER_TGZ=""

# npm 12 doesn't run dependencies' install scripts unless the project allows
# them, so installing with it shows that a new project works without any (#469).
# Node 22 and 24 still bundle an older npm.
npm_install() {
  npx --yes npm@12 install --no-package-lock --no-audit --no-fund "$@"
}

# ── Helpers ────────────────────────────────────────────────────────────────────
# timeout(1) is GNU coreutils — not available on macOS without brew install coreutils.
# Run with a timeout on Linux CI; fall back to a plain run locally.
run_with_timeout() {
  local secs="$1"; shift
  if command -v timeout &>/dev/null; then
    timeout "$secs" "$@"
  else
    "$@"
  fi
}

# ── Colours ────────────────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; CYAN='\033[0;36m'; BOLD='\033[1m'; RESET='\033[0m'
log()  { echo -e "${CYAN}→${RESET} $*"; }
ok()   { echo -e "${GREEN}✓${RESET} $*"; }
fail() { echo -e "${RED}✗${RESET} $*" >&2; }
header() { echo -e "\n${BOLD}━━━ $* ━━━${RESET}"; }

# ── Cleanup ────────────────────────────────────────────────────────────────────
cleanup() {
  local exit_code=$?
  if [ $exit_code -ne 0 ]; then
    fail "Smoke test failed — working directory preserved at: $WORK_ROOT"
  else
    rm -rf "$WORK_ROOT"
  fi
}
trap cleanup EXIT

# ── Step 1: Build ──────────────────────────────────────────────────────────────
build_packages() {
  header "Building packages"
  cd "$REPO_ROOT"
  log "Running yarn build:packages..."
  yarn build:packages
  ok "Build complete"
}

# ── Step 2: Pack ───────────────────────────────────────────────────────────────
pack_packages() {
  header "Packing packages"
  RENDERER_TGZ="$WORK_ROOT/renderer.tgz"
  FRAMEWORK_TGZ="$WORK_ROOT/framework.tgz"

  log "Packing renderer..."
  yarn workspace @storybook-astro/renderer pack --out "$RENDERER_TGZ"

  log "Packing framework..."
  yarn workspace @storybook-astro/framework pack --out "$FRAMEWORK_TGZ"

  local tarball
  for tarball in "$RENDERER_TGZ" "$FRAMEWORK_TGZ"; do
    # Not `grep -q`: it stops reading early, which fails tar under pipefail
    if tar -tzf "$tarball" | grep '\.test\.'; then
      fail "$(basename "$tarball") contains test files"
      exit 1
    fi
  done

  ok "Tarballs written to $WORK_ROOT"
}

# ── Checks ─────────────────────────────────────────────────────────────────────
# Runs in the current directory, a project with its dependencies installed.
check_project() {
  log "Running storybook build..."
  run_with_timeout 180 ./node_modules/.bin/storybook build --quiet --test \
    || { fail "storybook build failed or timed out"; exit 1; }

  log "Running component tests..."
  ./node_modules/.bin/vitest run

  log "Running storybook dev..."
  node "$REPO_ROOT/scripts/smoke-dev.mjs" "$PWD"
}

# ── Scenario: fresh install ────────────────────────────────────────────────────
run_fresh() {
  local astro_ver="$1"
  local work_dir="$WORK_ROOT/fresh-astro${astro_ver}"

  header "Fresh install / Astro $astro_ver"
  mkdir -p "$work_dir"

  log "Copying template files..."
  cp -r "$REPO_ROOT/smoke/templates/common/." "$work_dir/"
  cp -r "$REPO_ROOT/smoke/templates/astro${astro_ver}/." "$work_dir/"

  log "Generating package.json from template..."
  sed \
    -e "s|__FRAMEWORK_TGZ__|$FRAMEWORK_TGZ|g" \
    -e "s|__RENDERER_TGZ__|$RENDERER_TGZ|g" \
    "$work_dir/package.json.tmpl" > "$work_dir/package.json"
  rm "$work_dir/package.json.tmpl"

  log "Installing dependencies..."
  cd "$work_dir"
  npm_install

  check_project

  ok "Fresh install / Astro $astro_ver passed"
}

# ── Scenario: upgrade from npm latest ─────────────────────────────────────────
run_upgrade() {
  local astro_ver="$1"
  local work_dir="$WORK_ROOT/upgrade-astro${astro_ver}"

  header "Upgrade from @latest / Astro $astro_ver"
  mkdir -p "$work_dir"

  log "Copying template files..."
  cp -r "$REPO_ROOT/smoke/templates/common/." "$work_dir/"
  cp -r "$REPO_ROOT/smoke/templates/astro${astro_ver}/." "$work_dir/"

  # Phase 1: install from npm @latest
  log "Generating package.json (npm @latest)..."
  sed \
    -e "s|file:__FRAMEWORK_TGZ__|latest|g" \
    "$work_dir/package.json.tmpl" > "$work_dir/package.json"
  cd "$work_dir"
  # Remove the overrides block — not needed when installing from npm
  node -e "
    const fs = require('fs');
    const p = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    delete p.overrides;
    fs.writeFileSync('package.json', JSON.stringify(p, null, 2));
  "
  rm "$work_dir/package.json.tmpl"

  log "Installing @latest from npm..."
  npm_install

  log "Verifying @latest works..."
  check_project

  ok "@latest verified"

  # Phase 2: upgrade to new tarball
  log "Upgrading to new tarball..."
  npm_install \
    "@storybook-astro/framework@file:$FRAMEWORK_TGZ"

  # Force renderer to the tarball via npm override in place
  node -e "
    const fs = require('fs');
    const p = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    p.overrides = { '@storybook-astro/renderer': 'file:$RENDERER_TGZ' };
    fs.writeFileSync('package.json', JSON.stringify(p, null, 2));
  "
  npm_install

  log "Verifying upgrade works..."
  check_project

  ok "Upgrade / Astro $astro_ver passed"
}

# ── Main ───────────────────────────────────────────────────────────────────────
build_packages
pack_packages

versions=()
if [ "$ASTRO_VERSION" = "both" ]; then
  versions=(6 7)
else
  versions=("$ASTRO_VERSION")
fi

scenarios=()
if [ "$SCENARIO" = "both" ]; then
  scenarios=(fresh upgrade)
else
  scenarios=("$SCENARIO")
fi

failed=()
for ver in "${versions[@]}"; do
  for sc in "${scenarios[@]}"; do
    # Not `if ! run_…`: bash ignores `set -e` in a condition, so a failed
    # install or test run would count as passed.
    set +e
    (set -e; "run_${sc}" "$ver")
    status=$?
    set -e
    if [ $status -ne 0 ]; then
      failed+=("${sc}/astro${ver}")
    fi
  done
done

echo ""
if [ ${#failed[@]} -gt 0 ]; then
  fail "Failed scenarios: ${failed[*]}"
  exit 1
fi

ok "All smoke tests passed"
