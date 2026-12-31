# UnitBiz ERP (Universal Core) — Docker Production Deployment

This deployment stack packages **PostgreSQL 16 + Django REST API (Gunicorn + WhiteNoise) + Nginx SPA** behind a single port (`WEB_PORT`, default `8080`) with automatic migrations on startup, optional SMTP Email OTP, daily gzipped backups, and **3-minute auto-update from GitHub**.

## Quick Start (Ubuntu / Linux Server)

```bash
git clone https://github.com/YashMPatel/UnitBiz_ERP.git /opt/unitbiz
cd /opt/unitbiz
cp deploy/.env.example deploy/.env
# Edit deploy/.env with strong POSTGRES_PASSWORD, DJANGO_SECRET_KEY, domain, and optional SMTP vars
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
```

## Enable 3-Minute Auto-Update from GitHub (`systemd`)

```bash
chmod +x /opt/unitbiz/deploy/pull-update.sh
# If your Linux username isn't "debian" or path isn't /opt/unitbiz, edit unitbiz-pull.service first
sudo cp /opt/unitbiz/deploy/unitbiz-pull.service /etc/systemd/system/
sudo cp /opt/unitbiz/deploy/unitbiz-pull.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now unitbiz-pull.timer
# Check timer & logs:
systemctl list-timers unitbiz-pull.timer
journalctl -u unitbiz-pull.service -n 50 --no-pager
```

When new commits are pushed to `origin/main`, the server checks every **3 minutes**, fast-forwards git, rebuilds only changed layers, runs pending Django migrations automatically (`0001`..`0025+`), and removes dangling images.

## Optional SMTP (Email OTP Password Reset & Login Reminder)
Fill these keys in `deploy/.env` (Gmail example: `smtp.gmail.com`, port `587`, TLS `True`, 16-char App Password):
- `EMAIL_HOST`
- `EMAIL_PORT`
- `EMAIL_USE_TLS`
- `EMAIL_HOST_USER`
- `EMAIL_HOST_PASSWORD`
- `DEFAULT_FROM_EMAIL`

Leave `EMAIL_HOST` blank to keep Email OTP disabled safely (Admin can still reset passwords from **Users & Roles**).

## Verify
- Health check: `curl http://127.0.0.1:8080/api/health/` → `{"status":"ok"}`
- Open your domain (via host reverse proxy / Cloudflare Tunnel / Caddy pointing to `127.0.0.1:8080`).

## Daily Backups (cron)
```bash
chmod +x /opt/unitbiz/deploy/backup-db.sh
# Run daily at 02:30 AM:
30 2 * * * /opt/unitbiz/deploy/backup-db.sh >> /var/log/unitbiz-backup.log 2>&1
```

## Manual Upgrade (Optional)
```bash
cd /opt/unitbiz
git pull origin main
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
```
Migrations run automatically on container start.
