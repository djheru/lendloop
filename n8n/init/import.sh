#!/bin/sh
# Entrypoint of the one-shot "n8n-init" service in docker-compose.yml.
#
# Creates the credentials from the environment, imports the workflows from
# n8n/workflows, and publishes them. It uses fixed IDs, so a second run updates
# the same credentials and workflows. It does nothing when nothing changed.
#
#   docker compose run --rm n8n-init --force    # import again, replace edits made in the editor
set -eu

LENDLOOP_DIR=/opt/lendloop
WORKFLOWS_DIR="$LENDLOOP_DIR/workflows"
INIT_DIR="$LENDLOOP_DIR/init"
HELPER="$INIT_DIR/lendloop-init.mjs"
# tmpfs mount (see docker-compose.yml). The credentials file never reaches a disk.
WORK_DIR=/run/lendloop
# The state file is in the n8n data volume. "docker compose down -v" removes it.
STATE_FILE=/home/node/.n8n/lendloop-init.state

log() {
  echo "[lendloop-init] $*"
}

cleanup() {
  rm -rf "$WORK_DIR/credentials.json" "$WORK_DIR/workflows"
}
trap cleanup EXIT

node "$HELPER" check-env

desired_state=$(node "$HELPER" state "$WORKFLOWS_DIR" "$INIT_DIR")
if [ "${1:-}" != "--force" ] && [ -f "$STATE_FILE" ] && [ "$(cat "$STATE_FILE")" = "$desired_state" ]; then
  log "Credentials and workflows are up to date. Nothing to do."
  exit 0
fi

umask 077

log "Creating credentials from the environment."
node "$HELPER" credentials "$WORK_DIR/credentials.json"
n8n import:credentials --input="$WORK_DIR/credentials.json"
rm -f "$WORK_DIR/credentials.json"

log "Importing workflows."
node "$HELPER" render "$WORKFLOWS_DIR" "$WORK_DIR/workflows"
n8n import:workflow --separate --input="$WORK_DIR/workflows"

# The import always leaves a workflow unpublished. Publish each one.
# The error workflow must be published too, or n8n does not run it.
workflow_ids=$(node "$HELPER" workflow-ids "$WORKFLOWS_DIR")
for workflow_id in $workflow_ids; do
  n8n publish:workflow --id="$workflow_id"
done

active_ids=$(n8n list:workflow --active=true --onlyId)
for workflow_id in $workflow_ids; do
  if ! echo "$active_ids" | grep -qx "$workflow_id"; then
    log "ERROR: workflow $workflow_id is not active after the import."
    exit 1
  fi
done

echo "$desired_state" > "$STATE_FILE"
log "Done. Active workflows: $(echo "$workflow_ids" | tr '\n' ' ')"
