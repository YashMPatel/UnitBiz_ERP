#!/usr/bin/env bash
# Pull-based CD for UnitBiz ERP, run every 3 minutes by unitbiz-pull.timer.
# Checks origin/main; if new commits exist, fast-forwards, rebuilds containers,
# prunes dangling images, and verifies no service is crash-looping.
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$DEPLOY_DIR/.." && pwd)"
cd "$REPO_DIR"

ENV_FILE="$DEPLOY_DIR/.env"
COMPOSE_FILE="$DEPLOY_DIR/docker-compose.yml"

if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: $ENV_FILE not found. Copy deploy/.env.example to deploy/.env first." >&2
  exit 1
fi

BRANCH="${UNITBIZ_BRANCH:-main}"
git fetch --quiet origin "$BRANCH"

LOCAL_SHA="$(git rev-parse HEAD)"
REMOTE_SHA="$(git rev-parse "origin/$BRANCH")"

if [ "$LOCAL_SHA" = "$REMOTE_SHA" ]; then
  exit 0
fi

echo "UnitBiz update detected: ${LOCAL_SHA:0:7} -> ${REMOTE_SHA:0:7}. Pulling and rebuilding..."
git merge --ff-only --quiet "origin/$BRANCH"

docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" up -d --build --remove-orphans
docker image prune -f >/dev/null || true

sleep 5
RESTARTING="$(docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" ps --status restarting --format '{{.Service}}' || true)"
if [ -n "$RESTARTING" ]; then
  echo "ERROR: crash-looping service(s): $RESTARTING" >&2
  exit 1
fi

echo "UnitBiz ERP successfully updated to ${REMOTE_SHA:0:7}."

PING_URL="$(sed -n 's/^DEPLOY_PING_URL=//p' "$ENV_FILE" | head -n 1 || true)"
if [ -n "$PING_URL" ]; then
  curl -fsS -m 10 --retry 3 -o /dev/null "$PING_URL" || true
fi
