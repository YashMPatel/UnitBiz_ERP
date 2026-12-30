# UnitBiz ERP (Universal Core) — Docker Production Deployment

This deployment stack packages **PostgreSQL 16 + Django REST API (Gunicorn + WhiteNoise) + Nginx SPA** behind a single port (`WEB_PORT`, default `8080`) with automatic migrations on startup and gzipped daily backups.

## Quick Start (Ubuntu / Linux Server)

```bash
cd /opt/unitbiz
cp deploy/.env.example deploy/.env
# Edit deploy/.env with strong POSTGRES_PASSWORD, DJANGO_SECRET_KEY, and your domain
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
```

## Verify
- Health check: `curl http://127.0.0.1:8080/api/health/` → `{"status":"ok"}`
- Open `https://tallybiz.yantresh.com` (via your host reverse proxy / Cloudflare Tunnel / Caddy pointing to `127.0.0.1:8080`).

## Daily Backups (cron)
```bash
chmod +x deploy/backup-db.sh
# Run daily at 02:30 AM:
30 2 * * * /opt/unitbiz/deploy/backup-db.sh >> /var/log/unitbiz-backup.log 2>&1
```

## Upgrade Later
```bash
git pull origin main
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
```
Migrations (`0001`..`0023+`) run automatically on container start.
