#!/usr/bin/env bash
# Daily gzipped PostgreSQL backup for UnitBiz ERP with 14-day retention.
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/opt/unitbiz/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
COMPOSE_FILE="${COMPOSE_FILE:-/opt/unitbiz/deploy/docker-compose.yml}"
DB_USER="${POSTGRES_USER:-unitbiz}"
DB_NAME="${POSTGRES_DB:-unitbiz_erp}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y-%m-%d_%H%M%S)"
OUT="$BACKUP_DIR/unitbiz_${STAMP}.sql.gz"

docker compose -f "$COMPOSE_FILE" exec -T unitbiz-db \
  pg_dump -U "$DB_USER" -d "$DB_NAME" --clean --if-exists | gzip > "$OUT"

find "$BACKUP_DIR" -name 'unitbiz_*.sql.gz' -type f -mtime +"$RETENTION_DAYS" -delete
echo "Backup saved: $OUT"
