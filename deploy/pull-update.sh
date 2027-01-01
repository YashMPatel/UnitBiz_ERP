#!/usr/bin/env bash
# Pull-based CD, run every few minutes by unitbiz-pull.timer: fast-forward this
# repo (deploy config changes go live too), pull the images .env points at, and
# recreate only containers whose image or config changed.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

# One updater at a time on this host: another stack's image prune breaks a pull in progress.
exec 9<"$(command -v docker)"
flock -w 900 9

# Git trouble must not block image deploys, but still fail the unit so it shows up.
sync_ok=1
git pull --ff-only --quiet || sync_ok=0

docker compose pull --quiet || { sleep 15; docker compose pull --quiet; }
docker compose up -d --remove-orphans
docker image prune -f >/dev/null

if [ -n "$(docker compose ps --status restarting --quiet)" ]; then
  echo "crash-looping: $(docker compose ps --status restarting --format '{{.Service}}')" >&2
  exit 1
fi
[ "$sync_ok" = 1 ] || { echo "git pull failed; images deployed, config may be stale" >&2; exit 1; }

ping="$(sed -n 's/^DEPLOY_PING_URL=//p' .env)"
[ -z "$ping" ] || curl -fsS -m 10 --retry 3 -o /dev/null "$ping"
