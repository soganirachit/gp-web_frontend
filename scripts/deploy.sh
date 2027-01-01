#!/usr/bin/env bash
# =============================================================================
# deploy.sh - build this Vite app and swap it into place for nginx
#
#   Usage:     bash scripts/deploy.sh
#   Rollback:  bash scripts/deploy.sh --rollback
#
# nginx serves dist/ from this repo directly (see nginx/gp.conf in
# genda-phool-backend), so a build that writes into dist/ in place leaves
# users fetching a half-written bundle for the length of the build. Instead
# we build into dist.new and swap directories at the end — two renames, so
# the visible gap is milliseconds rather than ~15 seconds.
#
# The previous release is kept as dist.prev for an instant rollback.
#
# Run as the user that owns the deployment (gp-deploy), not root: npm writes
# into node_modules and dist, and root-owned files there break the next run.
# =============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_DIR"

APP_NAME="$(basename "$REPO_DIR")"

rollback() {
    if [[ ! -d "dist.prev" ]]; then
        echo "ERROR: no dist.prev to roll back to." >&2
        exit 1
    fi
    echo "==> Rolling back $APP_NAME to the previous release..."
    rm -rf dist.rollback-tmp
    mv dist dist.rollback-tmp
    mv dist.prev dist
    mv dist.rollback-tmp dist.prev
    echo "Rollback complete. Run again to swap back."
    exit 0
}

[[ "${1:-}" == "--rollback" ]] && rollback

# Vite inlines VITE_* at build time, so a missing .env does not fail loudly —
# it produces a bundle pointing at nothing. .env is gitignored, so a fresh
# clone or a reset checkout will not have one.
if [[ ! -f "$REPO_DIR/.env" ]]; then
    echo "ERROR: $REPO_DIR/.env is missing." >&2
    echo "       VITE_* values are baked into the bundle at build time, so" >&2
    echo "       building without it ships an app pointed at nowhere." >&2
    echo "       Restore .env before deploying (see .env.example)." >&2
    exit 1
fi

echo "==> Deploying $APP_NAME from $(git rev-parse --short HEAD)"

echo "==> Installing dependencies (npm ci)..."
npm ci

echo "==> Building into dist.new..."
rm -rf dist.new
npm run build -- --outDir dist.new --emptyOutDir

if [[ ! -f "dist.new/index.html" ]]; then
    echo "ERROR: build produced no dist.new/index.html - refusing to swap." >&2
    echo "       The live dist/ has not been touched." >&2
    rm -rf dist.new
    exit 1
fi

echo "==> Swapping dist.new into place..."
rm -rf dist.prev
[[ -d dist ]] && mv dist dist.prev
mv dist.new dist

echo ""
echo "Deployed $APP_NAME @ $(git rev-parse --short HEAD)"
echo "  live:     $REPO_DIR/dist"
echo "  previous: $REPO_DIR/dist.prev  (bash scripts/deploy.sh --rollback)"
