#!/bin/sh
# Entrypoint of the "n8n-export" tool service in docker-compose.yml.
#
#   docker compose run --rm n8n-export
#
# Writes each workflow that has a file in n8n/workflows back to that file.
# The output has no credentials data, no pinned data, and no values from n8n/.env.
set -eu

LENDLOOP_DIR=/opt/lendloop
WORKFLOWS_DIR="$LENDLOOP_DIR/workflows"
HELPER="$LENDLOOP_DIR/init/lendloop-init.mjs"
WORK_DIR=/run/lendloop

cleanup() {
  rm -rf "$WORK_DIR/export"
}
trap cleanup EXIT

mkdir -p "$WORK_DIR/export"
n8n export:workflow --all --separate --output="$WORK_DIR/export"
node "$HELPER" clean-export "$WORK_DIR/export" "$WORKFLOWS_DIR"
